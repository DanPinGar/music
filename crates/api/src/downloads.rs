use std::collections::HashMap;
use std::sync::{Arc, Mutex, RwLock};
use std::time::Duration;

use segno_domain::download::{self, DownloadContext, DownloadStage, VideoDownloader};
use segno_domain::{MarkerRepository, MediaProbe, MediaStore, VideoId, VideoRepository};
use tokio::sync::{mpsc, oneshot, watch};

use crate::{Preparations, wait_shutdown};

/// Maximum time `cancel()` waits for a running download (yt-dlp) to tear down before returning.
const CANCEL_TEARDOWN_TIMEOUT: Duration = Duration::from_secs(5);

/// Where a video is in its download.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DownloadProgress {
    /// `None` while the video waits for its turn.
    pub stage: Option<DownloadStage>,
    /// Progress of the whole download, 0.0 to 1.0.
    pub done: f64,
}

impl DownloadProgress {
    const QUEUED: Self = Self {
        stage: None,
        done: 0.0,
    };

    /// Reading the details takes seconds; downloading is nearly all of it.
    fn of(stage: DownloadStage, stage_done: f64) -> Self {
        let (start, weight) = match stage {
            DownloadStage::Fetching => (0.0, 0.05),
            DownloadStage::Downloading => (0.05, 0.9),
            DownloadStage::Finishing => (0.95, 0.05),
        };
        Self {
            stage: Some(stage),
            done: start + weight * stage_done.clamp(0.0, 1.0),
        }
    }
}

/// What a download job needs.
pub struct DownloadServices {
    pub videos: Arc<dyn VideoRepository>,
    pub markers: Arc<dyn MarkerRepository>,
    pub probe: Arc<dyn MediaProbe>,
    pub store: Arc<dyn MediaStore>,
    pub downloader: Arc<dyn VideoDownloader>,
    /// Prepares each video for navigation once downloaded.
    pub preparations: Arc<Preparations>,
    /// Signalled on core shutdown so active downloads unwind cleanly.
    pub shutdown: watch::Receiver<bool>,
}

struct Job {
    progress: DownloadProgress,
    /// Dropping it (with the job) cancels the download.
    _cancel: oneshot::Sender<()>,
    /// Taken by the worker when the download starts.
    cancelled: Option<oneshot::Receiver<()>>,
    /// Taken by the worker when the download starts; flips to `true` once torn down.
    done_tx: Option<watch::Sender<bool>>,
    done_rx: watch::Receiver<bool>,
}

struct FinishGuard(watch::Sender<bool>);

impl Drop for FinishGuard {
    fn drop(&mut self) {
        let _ = self.0.send(true);
    }
}

/// Background queue that downloads videos one at a time and remembers the progress of the
/// ones queued or downloading. A download can be cancelled at any point: yt-dlp is stopped.
pub struct Downloads {
    queue: mpsc::UnboundedSender<VideoId>,
    jobs: Arc<Mutex<HashMap<VideoId, Job>>>,
    downloader: Arc<RwLock<Arc<dyn VideoDownloader>>>,
    stopped: watch::Receiver<bool>,
}

impl Downloads {
    /// Starts the worker on the current Tokio runtime.
    pub fn start(services: DownloadServices) -> Arc<Self> {
        let (queue, mut pending) = mpsc::unbounded_channel::<VideoId>();
        let jobs: Arc<Mutex<HashMap<VideoId, Job>>> = Arc::new(Mutex::new(HashMap::new()));
        let downloader = Arc::new(RwLock::new(services.downloader));
        let (stopped_tx, stopped) = watch::channel(false);
        let worker_jobs = jobs.clone();
        let worker_downloader = downloader.clone();
        let mut shutdown = services.shutdown;
        let videos = services.videos;
        let markers = services.markers;
        let probe = services.probe;
        let store = services.store;
        let preparations = services.preparations;
        tokio::spawn(async move {
            let _worker_done = FinishGuard(stopped_tx);
            loop {
                let id = tokio::select! {
                    biased;
                    _ = wait_shutdown(&mut shutdown) => break,
                    next = pending.recv() => match next {
                        Some(id) => id,
                        None => break,
                    },
                };
                let Some((cancelled, done_tx)) = lock(&worker_jobs)
                    .get_mut(&id)
                    .and_then(|job| job.cancelled.take().zip(job.done_tx.take()))
                else {
                    continue; // Cancelled while queued.
                };
                let _job_done = FinishGuard(done_tx);
                let current_downloader = worker_downloader
                    .read()
                    .unwrap_or_else(std::sync::PoisonError::into_inner)
                    .clone();
                let reporter = worker_jobs.clone();
                let report = move |stage: DownloadStage, done: f64| {
                    if let Some(job) = lock(&reporter).get_mut(&id) {
                        job.progress = DownloadProgress::of(stage, done);
                    }
                };
                let context = DownloadContext {
                    videos: videos.as_ref(),
                    markers: markers.as_ref(),
                    probe: probe.as_ref(),
                    store: store.as_ref(),
                    downloader: current_downloader.as_ref(),
                };
                let started = std::time::Instant::now();
                let interrupted = tokio::select! {
                    result = download::download_video(&context, id, &report) => {
                        match result {
                            Ok(_) => {
                                tracing::info!(%id, seconds = started.elapsed().as_secs_f64(), "video downloaded");
                                preparations.enqueue(id);
                            }
                            Err(err) => tracing::warn!(%id, error = %err, "downloading the video failed"),
                        }
                        false
                    }
                    // Dropping the download stops yt-dlp (its process is killed on drop).
                    _ = cancelled => {
                        tracing::info!(%id, "download cancelled");
                        let _ = store.remove_all(id).await;
                        false
                    }
                    _ = wait_shutdown(&mut shutdown) => {
                        tracing::info!(%id, "download interrupted by shutdown");
                        true
                    }
                };
                lock(&worker_jobs).remove(&id);
                if interrupted {
                    break;
                }
            }
        });
        Arc::new(Self {
            queue,
            jobs,
            downloader,
            stopped,
        })
    }

    /// Replaces the downloader used for subsequent downloads (e.g. once Deno arrives).
    pub fn set_downloader(&self, downloader: Arc<dyn VideoDownloader>) {
        *self
            .downloader
            .write()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = downloader;
    }

    /// Queues a video unless it is already queued or downloading.
    pub fn enqueue(&self, id: VideoId) {
        let mut jobs = lock(&self.jobs);
        if jobs.contains_key(&id) {
            return;
        }
        let (cancel, cancelled) = oneshot::channel();
        let (done_tx, done_rx) = watch::channel(false);
        jobs.insert(
            id,
            Job {
                progress: DownloadProgress::QUEUED,
                _cancel: cancel,
                cancelled: Some(cancelled),
                done_tx: Some(done_tx),
                done_rx,
            },
        );
        if self.queue.send(id).is_err() {
            jobs.remove(&id);
            tracing::error!(%id, "the download worker has stopped");
        }
    }

    /// Stops a video's download, queued or running, and waits briefly for a running worker to
    /// finish tearing down yt-dlp before returning; `false` if it had none.
    pub async fn cancel(&self, id: VideoId) -> bool {
        let Some(job) = lock(&self.jobs).remove(&id) else {
            return false;
        };
        let was_running = job.done_tx.is_none();
        let mut done_rx = job.done_rx;
        // Dropping `_cancel` wakes the worker's `cancelled` receiver immediately.
        drop(job._cancel);
        drop(job.cancelled);
        drop(job.done_tx);
        if was_running
            && tokio::time::timeout(CANCEL_TEARDOWN_TIMEOUT, async move {
                let _ = done_rx.wait_for(|&done| done).await;
            })
            .await
            .is_err()
        {
            tracing::warn!(%id, "timed out waiting for download teardown");
        }
        true
    }

    /// Waits for the background worker task to finish exiting after shutdown is signalled.
    pub async fn wait_stopped(&self) {
        let mut stopped = self.stopped.clone();
        let _ = stopped.wait_for(|&done| done).await;
    }

    /// Whether no video is queued or downloading.
    pub fn is_idle(&self) -> bool {
        lock(&self.jobs).is_empty()
    }

    /// Progress of a video that is queued or downloading; `None` otherwise.
    pub fn progress(&self, id: VideoId) -> Option<DownloadProgress> {
        lock(&self.jobs).get(&id).map(|job| job.progress)
    }
}

/// The map only holds plain values, so a panic elsewhere cannot leave it inconsistent.
fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn overall_progress_is_mostly_the_download() {
        assert_eq!(DownloadProgress::of(DownloadStage::Fetching, 0.0).done, 0.0);
        assert!((DownloadProgress::of(DownloadStage::Downloading, 0.5).done - 0.5).abs() < 1e-9);
        assert!((DownloadProgress::of(DownloadStage::Finishing, 1.0).done - 1.0).abs() < 1e-9);
    }
}
