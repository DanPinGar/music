use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use segno_domain::transcription::{self, TranscriptionContext};
use segno_domain::{
    ArtifactRepository, JobError, JobErrorCode, JobId, JobRepository, JobStatus, MediaStore,
    NoteRevisionRepository, Transcriber, TranscriptionFiles, TranscriptionRequest, VideoRepository,
};
use tokio::sync::{mpsc, oneshot};

/// How a transcription job is going.
#[derive(Debug, Clone, PartialEq)]
pub struct JobProgress {
    /// The step running, as the engine names it (`frames`); `None` while it waits its turn.
    pub stage: Option<String>,
    /// The whole job, from 0 to 1.
    pub done: f64,
}

/// What transcribing needs.
pub struct TranscriptionServices {
    pub videos: Arc<dyn VideoRepository>,
    pub jobs: Arc<dyn JobRepository>,
    pub artifacts: Arc<dyn ArtifactRepository>,
    pub revisions: Arc<dyn NoteRevisionRepository>,
    pub store: Arc<dyn MediaStore>,
    pub transcriber: Arc<dyn Transcriber>,
}

/// What [`Transcriptions::stop`] found.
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

/// Background queue that transcribes videos one at a time (the engine uses every core) and
/// remembers the progress of the jobs queued or running.
pub struct Transcriptions {
    queue: mpsc::UnboundedSender<JobId>,
    entries: Arc<Mutex<HashMap<JobId, Entry>>>,
    engine_version: String,
}

impl Transcriptions {
    /// Starts the worker on the current Tokio runtime.
    pub fn start(services: TranscriptionServices, engine_version: String) -> Arc<Self> {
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
                let transcriber = Stoppable {
                    inner: services.transcriber.as_ref(),
                    stopped: tokio::sync::Mutex::new(Some(stopped)),
                };
                let context = TranscriptionContext {
                    videos: services.videos.as_ref(),
                    jobs: services.jobs.as_ref(),
                    artifacts: services.artifacts.as_ref(),
                    revisions: services.revisions.as_ref(),
                    store: services.store.as_ref(),
                    transcriber: &transcriber,
                };
                let started = std::time::Instant::now();
                match transcription::run_transcription(context, id, &report).await {
                    Ok(job) if job.status == JobStatus::Done => {
                        tracing::info!(%id, seconds = started.elapsed().as_secs_f64(), "video transcribed")
                    }
                    Ok(job) if job.status == JobStatus::Failed => {
                        let error = job.error.map(|error| error.message).unwrap_or_default();
                        tracing::warn!(%id, %error, "transcribing the video failed")
                    }
                    Ok(_) => tracing::info!(%id, "transcription cancelled"),
                    Err(err) => {
                        tracing::error!(%id, error = %err, "could not run the transcription")
                    }
                }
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
            tracing::error!(%id, "the transcription worker has stopped");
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

    /// The version of the engine that transcribes, as `0.1.0`.
    pub fn engine_version(&self) -> &str {
        &self.engine_version
    }
}

/// The engine, stopped as soon as the job's stop signal comes: the job then ends cancelled,
/// after the engine and before anything is saved, so nothing is left half done.
struct Stoppable<'a> {
    inner: &'a dyn Transcriber,
    stopped: tokio::sync::Mutex<Option<oneshot::Receiver<()>>>,
}

#[async_trait]
impl Transcriber for Stoppable<'_> {
    async fn transcribe(
        &self,
        request: TranscriptionRequest<'_>,
        progress: &(dyn for<'s> Fn(&'s str, f64) + Send + Sync),
    ) -> Result<TranscriptionFiles, JobError> {
        let Some(stopped) = self.stopped.lock().await.take() else {
            return self.inner.transcribe(request, progress).await;
        };
        tokio::select! {
            result = self.inner.transcribe(request, progress) => result,
            // Dropping the engine's run stops its process.
            _ = stopped => Err(JobError::new(JobErrorCode::Cancelled, "stopped")),
        }
    }
}

/// The map only holds plain values, so a panic elsewhere cannot leave it inconsistent.
fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}
