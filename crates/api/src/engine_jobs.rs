use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use segno_domain::analysis::{self, AnalysisContext};
use segno_domain::transcription::{self, TranscriptionContext};
use segno_domain::{
    AnalysisFiles, AnalysisRequest, Analyzer, ArtifactRepository, Job, JobError, JobErrorCode,
    JobId, JobKind, JobRepository, JobStatus, MediaStore, NoteRevisionRepository, Transcriber,
    TranscriptionFiles, TranscriptionRequest, VideoRepository,
};
use tokio::sync::{mpsc, oneshot};

/// How an engine job is going.
#[derive(Debug, Clone, PartialEq)]
pub struct JobProgress {
    /// The step running, as the engine names it (`frames`); `None` while it waits its turn.
    pub stage: Option<String>,
    /// The whole job, from 0 to 1.
    pub done: f64,
}

/// What the engine's jobs need.
pub struct EngineJobServices {
    pub videos: Arc<dyn VideoRepository>,
    pub jobs: Arc<dyn JobRepository>,
    pub artifacts: Arc<dyn ArtifactRepository>,
    pub revisions: Arc<dyn NoteRevisionRepository>,
    pub store: Arc<dyn MediaStore>,
    pub transcriber: Arc<dyn Transcriber>,
    pub analyzer: Arc<dyn Analyzer>,
}

/// What [`EngineJobs::stop`] found.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stopped {
    /// The job was waiting: it will not run (the caller marks it cancelled).
    Queued,
    /// The job was running: the engine is stopped, and the job ends cancelled.
    Running,
    /// The queue does not have the job.
    Unknown,
}

struct Entry {
    progress: JobProgress,
    running: bool,
    /// Dropping it (with the entry) stops the job.
    _stop: oneshot::Sender<()>,
    /// Taken by the worker when the job starts.
    stopped: Option<oneshot::Receiver<()>>,
}

/// Background queue of the engine's jobs (transcriptions and analyses), run one at a time (the
/// engine uses every core); it remembers the progress of the jobs queued or running.
pub struct EngineJobs {
    queue: mpsc::UnboundedSender<JobId>,
    entries: Arc<Mutex<HashMap<JobId, Entry>>>,
    engine_version: String,
}

impl EngineJobs {
    /// Starts the worker on the current Tokio runtime.
    pub fn start(services: EngineJobServices, engine_version: String) -> Arc<Self> {
        let (queue, mut pending) = mpsc::unbounded_channel::<JobId>();
        let entries: Arc<Mutex<HashMap<JobId, Entry>>> = Arc::new(Mutex::new(HashMap::new()));
        let worker_entries = entries.clone();
        tokio::spawn(async move {
            while let Some(id) = pending.recv().await {
                let Some(stopped) = lock(&worker_entries).get_mut(&id).and_then(|entry| {
                    entry.running = true;
                    entry.stopped.take()
                }) else {
                    continue; // Stopped while queued.
                };
                let reporter = worker_entries.clone();
                let report = move |stage: &str, done: f64| {
                    if let Some(entry) = lock(&reporter).get_mut(&id) {
                        entry.progress = JobProgress {
                            stage: Some(stage.to_owned()),
                            done,
                        };
                    }
                };
                let stoppable = Stoppable {
                    transcriber: services.transcriber.as_ref(),
                    analyzer: services.analyzer.as_ref(),
                    stopped: tokio::sync::Mutex::new(Some(stopped)),
                };
                let started = std::time::Instant::now();
                let kind = services.jobs.get_job(id).await.map(|job| job.kind);
                let ended = match kind {
                    Ok(JobKind::Transcription) => {
                        let context = TranscriptionContext {
                            videos: services.videos.as_ref(),
                            jobs: services.jobs.as_ref(),
                            artifacts: services.artifacts.as_ref(),
                            revisions: services.revisions.as_ref(),
                            store: services.store.as_ref(),
                            transcriber: &stoppable,
                        };
                        transcription::run_transcription(context, id, &report).await
                    }
                    Ok(JobKind::Analysis) => {
                        let context = AnalysisContext {
                            videos: services.videos.as_ref(),
                            jobs: services.jobs.as_ref(),
                            artifacts: services.artifacts.as_ref(),
                            store: services.store.as_ref(),
                            analyzer: &stoppable,
                        };
                        analysis::run_analysis(context, id, &report).await
                    }
                    Err(err) => Err(err),
                };
                log_end(id, started, ended);
                lock(&worker_entries).remove(&id);
            }
        });
        Arc::new(Self {
            queue,
            entries,
            engine_version,
        })
    }

    /// Queues a job unless it is queued or running already.
    pub fn enqueue(&self, id: JobId) {
        let mut entries = lock(&self.entries);
        if entries.contains_key(&id) {
            return;
        }
        let (stop, stopped) = oneshot::channel();
        entries.insert(
            id,
            Entry {
                progress: JobProgress {
                    stage: None,
                    done: 0.0,
                },
                running: false,
                _stop: stop,
                stopped: Some(stopped),
            },
        );
        if self.queue.send(id).is_err() {
            entries.remove(&id);
            tracing::error!(%id, "the engine's job worker has stopped");
        }
    }

    /// Stops a job, queued or running.
    pub fn stop(&self, id: JobId) -> Stopped {
        // Dropping the entry drops its sender, which wakes the running job's `stopped`.
        match lock(&self.entries).remove(&id) {
            Some(entry) if entry.running => Stopped::Running,
            Some(_) => Stopped::Queued,
            None => Stopped::Unknown,
        }
    }

    /// Progress of a job queued or running; `None` otherwise.
    pub fn progress(&self, id: JobId) -> Option<JobProgress> {
        lock(&self.entries)
            .get(&id)
            .map(|entry| entry.progress.clone())
    }

    /// The version of the engine that runs the jobs, as `0.1.0`.
    pub fn engine_version(&self) -> &str {
        &self.engine_version
    }
}

fn log_end(id: JobId, started: std::time::Instant, ended: segno_domain::Result<Job>) {
    let seconds = started.elapsed().as_secs_f64();
    match ended {
        Ok(job) if job.status == JobStatus::Done => {
            tracing::info!(%id, kind = job.kind.as_str(), seconds, "engine job done")
        }
        Ok(job) if job.status == JobStatus::Failed => {
            let error = job.error.map(|error| error.message).unwrap_or_default();
            tracing::warn!(%id, kind = job.kind.as_str(), %error, "engine job failed")
        }
        Ok(job) => tracing::info!(%id, kind = job.kind.as_str(), "engine job cancelled"),
        Err(err) => tracing::error!(%id, error = %err, "could not run the engine job"),
    }
}

/// The engine, stopped as soon as the job's stop signal comes: the job then ends cancelled,
/// after the engine and before anything is saved, so nothing is left half done.
struct Stoppable<'a> {
    transcriber: &'a dyn Transcriber,
    analyzer: &'a dyn Analyzer,
    stopped: tokio::sync::Mutex<Option<oneshot::Receiver<()>>>,
}

impl Stoppable<'_> {
    /// Runs `work` until it ends or the job is stopped.
    async fn run<T>(&self, work: impl Future<Output = Result<T, JobError>>) -> Result<T, JobError> {
        let Some(stopped) = self.stopped.lock().await.take() else {
            return work.await;
        };
        tokio::select! {
            result = work => result,
            // Dropping the engine's run stops its process.
            _ = stopped => Err(JobError::new(JobErrorCode::Cancelled, "stopped")),
        }
    }
}

#[async_trait]
impl Transcriber for Stoppable<'_> {
    async fn transcribe(
        &self,
        request: TranscriptionRequest<'_>,
        progress: &(dyn for<'s> Fn(&'s str, f64) + Send + Sync),
    ) -> Result<TranscriptionFiles, JobError> {
        self.run(self.transcriber.transcribe(request, progress))
            .await
    }
}

#[async_trait]
impl Analyzer for Stoppable<'_> {
    async fn analyze(
        &self,
        request: AnalysisRequest<'_>,
        progress: &(dyn for<'s> Fn(&'s str, f64) + Send + Sync),
    ) -> Result<AnalysisFiles, JobError> {
        self.run(self.analyzer.analyze(request, progress)).await
    }
}

/// The map only holds plain values, so a panic elsewhere cannot leave it inconsistent.
fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}
