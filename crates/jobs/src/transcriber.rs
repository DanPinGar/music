use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use async_trait::async_trait;
use segno_domain::{JobError, JobErrorCode, Transcriber, TranscriptionFiles, TranscriptionRequest};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines};
use tokio::process::{Child, ChildStdin, ChildStdout};

use crate::EngineProgram;
use crate::program::command;
use crate::protocol::{
    PROTOCOL_VERSION, Reply, Request, TRANSCRIPTION, VISION_TRANSCRIPTION, VisionInputs,
    VisionParams,
};

/// How long a worker may take to say hello: starting Python and its libraries can take a few
/// seconds, much more the first time or under an antivirus scan.
const STARTUP_TIMEOUT: Duration = Duration::from_secs(120);
/// How long a worker may take to exit once asked to.
const SHUTDOWN_TIMEOUT: Duration = Duration::from_secs(5);
/// Lines of the worker's log kept to explain a crash.
const LOG_LINES: usize = 40;

/// Transcribes videos with the Python engine, each job in a worker process of its own.
#[derive(Debug, Clone)]
pub struct EngineTranscriber {
    program: EngineProgram,
    /// Where the core's ffmpeg is, so the engine reads videos with the same one.
    ffmpeg_dir: Option<PathBuf>,
}

impl EngineTranscriber {
    pub fn new(program: EngineProgram, ffmpeg_dir: Option<PathBuf>) -> Self {
        Self {
            program,
            ffmpeg_dir,
        }
    }

    /// The engine's version, as `0.1.0`.
    pub fn version(&self) -> &str {
        &self.program.version
    }
}

#[async_trait]
impl Transcriber for EngineTranscriber {
    async fn transcribe(
        &self,
        request: TranscriptionRequest<'_>,
        progress: &(dyn for<'s> Fn(&'s str, f64) + Send + Sync),
    ) -> Result<TranscriptionFiles, JobError> {
        let job_id = request.job.to_string();
        let video = path_text(request.video_file)?;
        let out_dir = path_text(request.out_dir)?;
        let mut worker = Worker::start(&self.program, self.ffmpeg_dir.as_deref()).await?;
        worker
            .send(&Request::JobStart {
                job_id: job_id.clone(),
                kind: worker.kind,
                inputs: VisionInputs { video },
                params: VisionParams {
                    lowest_key: request.params.lowest_key,
                },
                out_dir,
            })
            .await?;

        let outcome = loop {
            match worker.next().await? {
                Reply::Progress {
                    job_id: of,
                    stage,
                    progress: done,
                } if of == job_id => progress(&stage, done.clamp(0.0, 1.0)),
                Reply::Result {
                    job_id: of,
                    artifacts,
                } if of == job_id => {
                    let file = |kind: &str| {
                        artifacts
                            .iter()
                            .find(|artifact| artifact.kind == kind)
                            .map(|artifact| artifact.path.clone())
                            .ok_or_else(|| {
                                JobError::new(
                                    JobErrorCode::Engine,
                                    format!("the engine wrote no {kind} file"),
                                )
                            })
                    };
                    break file("keyboard").and_then(|keyboard| {
                        Ok(TranscriptionFiles {
                            keyboard,
                            notes: file("notes")?,
                            producer: self.program.producer(),
                        })
                    });
                }
                Reply::Failed {
                    job_id: of,
                    code,
                    message,
                } if of == job_id => {
                    let code = match code.as_str() {
                        "no_keyboard" => JobErrorCode::NoKeyboard,
                        "unreadable_video" => JobErrorCode::UnreadableVideo,
                        _ => JobErrorCode::Internal,
                    };
                    break Err(JobError::new(code, message));
                }
                Reply::Error { message } => {
                    break Err(JobError::new(
                        JobErrorCode::Engine,
                        format!("the analysis engine refused the job: {message}"),
                    ));
                }
                // Hellos, pongs and messages about other jobs.
                _ => {}
            }
        };
        worker.stop().await;
        outcome
    }
}

/// A worker process speaking the job protocol.
struct Worker {
    child: Child,
    stdin: ChildStdin,
    lines: Lines<BufReader<ChildStdout>>,
    /// The latest lines it logged, to explain a crash.
    log: Arc<Mutex<VecDeque<String>>>,
    /// The transcription job it runs: with the sound when it can.
    kind: &'static str,
}

impl Worker {
    /// Starts a worker and waits for its hello.
    async fn start(program: &EngineProgram, ffmpeg_dir: Option<&Path>) -> Result<Self, JobError> {
        let mut command = command(&program.program);
        command
            .args(["worker", "--stdio"])
            .stdin(Stdio::piped())
            .env("PYTHONUNBUFFERED", "1");
        if let Some(dir) = ffmpeg_dir {
            command.env("SEGNO_FFMPEG_DIR", dir);
        }
        let mut child = command.spawn().map_err(|err| {
            JobError::new(
                JobErrorCode::Engine,
                format!(
                    "could not start the analysis engine ({}): {err}",
                    program.program.display()
                ),
            )
        })?;
        let (Some(stdin), Some(stdout), Some(stderr)) =
            (child.stdin.take(), child.stdout.take(), child.stderr.take())
        else {
            return Err(JobError::new(
                JobErrorCode::Engine,
                "the analysis engine has no pipes to talk through",
            ));
        };
        let log = Arc::new(Mutex::new(VecDeque::new()));
        let kept = log.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                tracing::debug!(target: "segno::engine", "{line}");
                let mut kept = kept.lock().unwrap_or_else(PoisonError::into_inner);
                if kept.len() == LOG_LINES {
                    kept.pop_front();
                }
                kept.push_back(line);
            }
        });
        let mut worker = Self {
            child,
            stdin,
            lines: BufReader::new(stdout).lines(),
            log,
            kind: TRANSCRIPTION,
        };

        let hello = tokio::time::timeout(STARTUP_TIMEOUT, worker.next())
            .await
            .map_err(|_| {
                JobError::new(JobErrorCode::Engine, "the analysis engine did not start")
            })??;
        match hello {
            Reply::Hello {
                protocol_version: PROTOCOL_VERSION,
                jobs,
                engine_version,
            } if jobs
                .iter()
                .any(|job| job == TRANSCRIPTION || job == VISION_TRANSCRIPTION) =>
            {
                tracing::debug!(version = %engine_version, "analysis engine worker started");
                if !jobs.iter().any(|job| job == TRANSCRIPTION) {
                    worker.kind = VISION_TRANSCRIPTION;
                }
                Ok(worker)
            }
            Reply::Hello {
                protocol_version,
                engine_version,
                ..
            } => Err(JobError::new(
                JobErrorCode::Engine,
                format!(
                    "the analysis engine {engine_version} (protocol {protocol_version}) cannot \
                     transcribe for this version of the app: update it"
                ),
            )),
            _ => Err(JobError::new(
                JobErrorCode::Engine,
                "the analysis engine did not say hello",
            )),
        }
    }

    async fn send(&mut self, request: &Request<'_>) -> Result<(), JobError> {
        let mut line = serde_json::to_string(request)
            .map_err(|err| JobError::new(JobErrorCode::Internal, err.to_string()))?;
        line.push('\n');
        let written = async {
            self.stdin.write_all(line.as_bytes()).await?;
            self.stdin.flush().await
        }
        .await;
        written.map_err(|_| self.stopped())
    }

    /// The next message, or why there is none.
    async fn next(&mut self) -> Result<Reply, JobError> {
        loop {
            let line = match self.lines.next_line().await {
                Ok(Some(line)) => line,
                Ok(None) | Err(_) => return Err(self.stopped()),
            };
            if line.trim().is_empty() {
                continue;
            }
            return serde_json::from_str(&line).map_err(|err| {
                JobError::new(
                    JobErrorCode::Engine,
                    format!("the analysis engine said something unreadable ({err}): {line}"),
                )
            });
        }
    }

    /// The worker went away: why, from the end of its log.
    fn stopped(&self) -> JobError {
        let log = self.log.lock().unwrap_or_else(PoisonError::into_inner);
        let tail: Vec<&str> = log.iter().rev().take(6).rev().map(String::as_str).collect();
        let mut message = "the analysis engine stopped unexpectedly".to_owned();
        if !tail.is_empty() {
            message.push_str(": ");
            message.push_str(&tail.join("\n"));
        }
        JobError::new(JobErrorCode::Engine, message)
    }

    /// Asks the worker to exit, and stops it if it does not.
    async fn stop(mut self) {
        let _ = self.send(&Request::Shutdown).await;
        if tokio::time::timeout(SHUTDOWN_TIMEOUT, self.child.wait())
            .await
            .is_err()
        {
            let _ = self.child.kill().await;
        }
    }
}

fn path_text(path: &Path) -> Result<&str, JobError> {
    path.to_str().ok_or_else(|| {
        JobError::new(
            JobErrorCode::Internal,
            format!("the path {} is not valid Unicode", path.display()),
        )
    })
}
