use std::collections::VecDeque;
use std::path::{Component, Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use async_trait::async_trait;
use segno_domain::{
    AnalysisFiles, AnalysisRequest, Analyzer, JobError, JobErrorCode, JobId, Transcriber,
    TranscriptionFiles, TranscriptionRequest,
};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines};
use tokio::process::{ChildStdin, ChildStdout};
use tokio::task::JoinHandle;

use crate::EngineProgram;
use crate::process::KillTreeGuard;
use crate::program::command;
use crate::protocol::{
    ANALYSIS, ArtifactFile, PROTOCOL_VERSION, Reply, Request, TRANSCRIPTION, VISION_TRANSCRIPTION,
    VisionInputs, VisionParams,
};

/// How long a worker may take to say hello: starting Python and its libraries can take a few
/// seconds, much more the first time or under an antivirus scan.
const STARTUP_TIMEOUT: Duration = Duration::from_secs(120);
/// How long a worker may take to exit once asked to.
const SHUTDOWN_TIMEOUT: Duration = Duration::from_secs(5);
/// How long `stopped()` waits for the stderr collector to finish draining a crash traceback.
const STDERR_FLUSH_TIMEOUT: Duration = Duration::from_millis(500);
/// Lines of the worker's log kept to explain a crash.
const LOG_LINES: usize = 40;

/// Runs jobs on the Python engine (transcriptions and analyses), each in a worker process of
/// its own.
#[derive(Debug, Clone)]
pub struct EngineRunner {
    program: EngineProgram,
    /// Where the core's ffmpeg is, so the engine reads videos with the same one.
    ffmpeg_dir: Option<PathBuf>,
}

/// What a worker is asked to do.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Work {
    Transcription,
    Analysis,
}

impl EngineRunner {
    pub fn new(program: EngineProgram, ffmpeg_dir: Option<PathBuf>) -> Self {
        Self {
            program,
            ffmpeg_dir: ffmpeg_dir.filter(|dir| !dir.as_os_str().is_empty()),
        }
    }

    /// The engine's version, as `0.1.0`.
    pub fn version(&self) -> &str {
        &self.program.version
    }

    /// Runs a job in a new worker and returns the files it wrote.
    async fn run(
        &self,
        work: Work,
        job: JobId,
        video_file: &Path,
        out_dir: &Path,
        params: VisionParams,
        progress: &(dyn for<'s> Fn(&'s str, f64) + Send + Sync),
    ) -> Result<Vec<ArtifactFile>, JobError> {
        let job_id = job.to_string();
        let video = path_text(video_file)?;
        let out_dir = path_text(out_dir)?;
        let mut worker = Worker::start(&self.program, self.ffmpeg_dir.as_deref(), work).await?;
        worker
            .send(&Request::JobStart {
                job_id: job_id.clone(),
                kind: worker.kind,
                inputs: VisionInputs { video },
                params,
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
                } if of == job_id => match validate_artifacts(&artifacts) {
                    Ok(()) => break Ok(artifacts),
                    Err(err) => break Err(err),
                },
                Reply::Failed {
                    job_id: of,
                    code,
                    message,
                } if of == job_id => {
                    let code = match code.as_str() {
                        "no_keyboard" => JobErrorCode::NoKeyboard,
                        "unreadable_video" => JobErrorCode::UnreadableVideo,
                        "no_sound" => JobErrorCode::NoSound,
                        "no_model" => JobErrorCode::NoModel,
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

/// Verifies that every artifact path reported by the engine is a single plain filename
/// (rejecting traversal, subdirectories, or absolute paths).
fn validate_artifacts(artifacts: &[ArtifactFile]) -> Result<(), JobError> {
    for artifact in artifacts {
        if !is_single_filename(&artifact.path) {
            return Err(JobError::new(
                JobErrorCode::Engine,
                format!(
                    "the analysis engine reported an invalid artifact path: {}",
                    artifact.path
                ),
            ));
        }
    }
    Ok(())
}

fn is_single_filename(path: &str) -> bool {
    if path.is_empty() || path.contains('/') || path.contains('\\') {
        return false;
    }
    let mut components = Path::new(path).components();
    matches!(
        (components.next(), components.next()),
        (Some(Component::Normal(_)), None)
    )
}

/// The file of `kind` a job wrote, if it wrote one.
fn file(artifacts: &[ArtifactFile], kind: &str) -> Option<String> {
    artifacts
        .iter()
        .find(|artifact| artifact.kind == kind)
        .map(|artifact| artifact.path.clone())
}

/// The file of `kind` a job must have written.
fn required(artifacts: &[ArtifactFile], kind: &str) -> Result<String, JobError> {
    file(artifacts, kind).ok_or_else(|| {
        JobError::new(
            JobErrorCode::Engine,
            format!("the engine wrote no {kind} file"),
        )
    })
}

#[async_trait]
impl Transcriber for EngineRunner {
    async fn transcribe(
        &self,
        request: TranscriptionRequest<'_>,
        progress: &(dyn for<'s> Fn(&'s str, f64) + Send + Sync),
    ) -> Result<TranscriptionFiles, JobError> {
        let params = VisionParams {
            lowest_key: request.params.lowest_key,
        };
        let artifacts = self
            .run(
                Work::Transcription,
                request.job,
                request.video_file,
                request.out_dir,
                params,
                progress,
            )
            .await?;
        Ok(TranscriptionFiles {
            // None when the picture has no keyboard and the notes are the sound's.
            keyboard: file(&artifacts, "keyboard"),
            notes: required(&artifacts, "notes")?,
            pedals: file(&artifacts, "pedals"),
            producer: self.program.producer(),
        })
    }
}

#[async_trait]
impl Analyzer for EngineRunner {
    async fn analyze(
        &self,
        request: AnalysisRequest<'_>,
        progress: &(dyn for<'s> Fn(&'s str, f64) + Send + Sync),
    ) -> Result<AnalysisFiles, JobError> {
        let params = VisionParams { lowest_key: None };
        let artifacts = self
            .run(
                Work::Analysis,
                request.job,
                request.video_file,
                request.out_dir,
                params,
                progress,
            )
            .await?;
        Ok(AnalysisFiles {
            beats: required(&artifacts, "beats")?,
            sections: required(&artifacts, "sections")?,
            producer: self.program.producer(),
        })
    }
}

/// A worker process speaking the job protocol.
struct Worker {
    child: KillTreeGuard,
    stdin: Option<ChildStdin>,
    lines: Lines<BufReader<ChildStdout>>,
    /// The latest lines it logged, to explain a crash.
    log: Arc<Mutex<VecDeque<String>>>,
    /// Collector reading stderr into `log`, awaited briefly on crash so tracebacks are not lost.
    stderr_task: Option<JoinHandle<()>>,
    /// The job it runs: for a transcription, with the sound when it can.
    kind: &'static str,
}

impl Worker {
    /// Starts a worker for `work` and waits for its hello.
    async fn start(
        program: &EngineProgram,
        ffmpeg_dir: Option<&Path>,
        work: Work,
    ) -> Result<Self, JobError> {
        let mut command = command(&program.program);
        command
            .args(["worker", "--stdio"])
            .stdin(Stdio::piped())
            .env("PYTHONUNBUFFERED", "1");
        if let Some(dir) = ffmpeg_dir.filter(|dir| !dir.as_os_str().is_empty()) {
            command.env("SEGNO_FFMPEG_DIR", dir);
        }
        let mut child = KillTreeGuard::new(command.spawn().map_err(|err| {
            JobError::new(
                JobErrorCode::Engine,
                format!(
                    "could not start the analysis engine ({}): {err}",
                    program.program.display()
                ),
            )
        })?);
        let (Some(stdin), Some(stdout), Some(stderr)) =
            (child.take_stdin(), child.take_stdout(), child.take_stderr())
        else {
            return Err(JobError::new(
                JobErrorCode::Engine,
                "the analysis engine has no pipes to talk through",
            ));
        };
        let log = Arc::new(Mutex::new(VecDeque::new()));
        let kept = log.clone();
        let stderr_task = tokio::spawn(async move {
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
            stdin: Some(stdin),
            lines: BufReader::new(stdout).lines(),
            log,
            stderr_task: Some(stderr_task),
            kind: TRANSCRIPTION,
        };

        let hello = tokio::time::timeout(STARTUP_TIMEOUT, worker.next())
            .await
            .map_err(|_| {
                JobError::new(JobErrorCode::Engine, "the analysis engine did not start")
            })??;
        // The job it runs for `work`, best first.
        let wanted: &[&'static str] = match work {
            Work::Transcription => &[TRANSCRIPTION, VISION_TRANSCRIPTION],
            Work::Analysis => &[ANALYSIS],
        };
        let runs = |jobs: &[String]| {
            wanted
                .iter()
                .copied()
                .find(|kind| jobs.iter().any(|job| job == kind))
        };
        match hello {
            Reply::Hello {
                protocol_version: PROTOCOL_VERSION,
                jobs,
                engine_version,
            } if runs(&jobs).is_some() => {
                tracing::debug!(version = %engine_version, "analysis engine worker started");
                worker.kind = runs(&jobs).unwrap_or(worker.kind);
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
                     {} for this version of the app: update it",
                    match work {
                        Work::Transcription => "transcribe",
                        Work::Analysis => "analyze",
                    }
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
        let Some(stdin) = self.stdin.as_mut() else {
            return Err(self.stopped().await);
        };
        let written = async {
            stdin.write_all(line.as_bytes()).await?;
            stdin.flush().await
        }
        .await;
        match written {
            Ok(()) => Ok(()),
            Err(_) => Err(self.stopped().await),
        }
    }

    /// The next message, or why there is none.
    async fn next(&mut self) -> Result<Reply, JobError> {
        loop {
            let line = match self.lines.next_line().await {
                Ok(Some(line)) => line,
                Ok(None) | Err(_) => return Err(self.stopped().await),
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
    async fn stopped(&mut self) -> JobError {
        if let Some(task) = self.stderr_task.take() {
            let _ = tokio::time::timeout(STDERR_FLUSH_TIMEOUT, task).await;
        }
        let log = self.log.lock().unwrap_or_else(PoisonError::into_inner);
        let tail: Vec<&str> = log.iter().rev().take(6).rev().map(String::as_str).collect();
        let mut message = "the analysis engine stopped unexpectedly".to_owned();
        if !tail.is_empty() {
            message.push_str(": ");
            message.push_str(&tail.join("\n"));
        }
        JobError::new(JobErrorCode::Engine, message)
    }

    /// Asks the worker to exit, and kills its whole process tree if it does not.
    async fn stop(mut self) {
        let shutdown_line = serde_json::to_string(&Request::Shutdown).ok();
        let exited = tokio::time::timeout(SHUTDOWN_TIMEOUT, async {
            if let (Some(mut stdin), Some(mut line)) = (self.stdin.take(), shutdown_line) {
                line.push('\n');
                let _ = stdin.write_all(line.as_bytes()).await;
                let _ = stdin.flush().await;
                drop(stdin);
            }
            self.child.wait().await
        })
        .await;
        if !matches!(exited, Ok(Ok(_))) {
            self.child.kill_tree().await;
        }
        if let Some(task) = self.stderr_task.take() {
            let _ = tokio::time::timeout(Duration::from_millis(250), task).await;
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn artifact_paths_must_be_single_normal_filenames() {
        assert!(is_single_filename("notes.json"));
        assert!(is_single_filename("keyboard.json"));
        assert!(!is_single_filename(""));
        assert!(!is_single_filename("."));
        assert!(!is_single_filename(".."));
        assert!(!is_single_filename("../notes.json"));
        assert!(!is_single_filename("sub/notes.json"));
        assert!(!is_single_filename("sub\\notes.json"));
        assert!(!is_single_filename("/etc/passwd"));
    }

    #[test]
    fn empty_ffmpeg_dir_is_ignored() {
        let program = EngineProgram {
            program: PathBuf::from("segno-engine"),
            version: "0.1.0".into(),
        };
        let runner = EngineRunner::new(program.clone(), Some(PathBuf::from("")));
        assert_eq!(runner.ffmpeg_dir, None);

        let runner = EngineRunner::new(program, Some(PathBuf::from("/usr/bin")));
        assert_eq!(runner.ffmpeg_dir, Some(PathBuf::from("/usr/bin")));
    }
}
