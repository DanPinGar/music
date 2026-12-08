//! Work the core hands to the analysis engine: transcriptions and analyses. Jobs are kept so
//! their state survives a restart: a job queued or running when the app closed runs again.

use std::future::Future;
use std::str::FromStr;

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

use crate::ids::entity_id;
use crate::{DomainError, MediaStore, Result, VideoId, VideoRepository, VideoStatus};

entity_id!(
    /// Identifier of a job.
    JobId,
    "job"
);

/// What a job does.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum JobKind {
    /// The notes of a video, from its picture and its sound.
    Transcription,
    /// The beats, bars and sections of a video's sound.
    Analysis,
}

impl JobKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Transcription => "transcription",
            Self::Analysis => "analysis",
        }
    }
}

impl FromStr for JobKind {
    type Err = DomainError;

    fn from_str(s: &str) -> Result<Self> {
        match s {
            "transcription" => Ok(Self::Transcription),
            "analysis" => Ok(Self::Analysis),
            other => Err(DomainError::Invalid(format!("unknown job kind: {other}"))),
        }
    }
}

/// Where a job is in its life: queued, running, then done, failed or cancelled.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum JobStatus {
    Queued,
    Running,
    Done,
    Failed,
    Cancelled,
}

impl JobStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Queued => "queued",
            Self::Running => "running",
            Self::Done => "done",
            Self::Failed => "failed",
            Self::Cancelled => "cancelled",
        }
    }

    /// Done, failed or cancelled: nothing more will happen to the job.
    pub fn is_finished(self) -> bool {
        matches!(self, Self::Done | Self::Failed | Self::Cancelled)
    }
}

impl FromStr for JobStatus {
    type Err = DomainError;

    fn from_str(s: &str) -> Result<Self> {
        match s {
            "queued" => Ok(Self::Queued),
            "running" => Ok(Self::Running),
            "done" => Ok(Self::Done),
            "failed" => Ok(Self::Failed),
            "cancelled" => Ok(Self::Cancelled),
            other => Err(DomainError::Invalid(format!("unknown job status: {other}"))),
        }
    }
}

/// Why a job failed, in terms the UI can explain.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum JobErrorCode {
    /// No piano keyboard in the picture (nor notes in the sound).
    NoKeyboard,
    /// The video file is missing or cannot be decoded.
    UnreadableVideo,
    /// The video has no sound to analyze.
    NoSound,
    /// The model the job needs is not installed with the engine.
    NoModel,
    /// The analysis engine is missing, would not start or stopped halfway.
    Engine,
    /// Anything else: a bug.
    Internal,
    /// Not a failure: the job was stopped while the engine ran (the job ends cancelled).
    Cancelled,
}

impl JobErrorCode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::NoKeyboard => "no_keyboard",
            Self::UnreadableVideo => "unreadable_video",
            Self::NoSound => "no_sound",
            Self::NoModel => "no_model",
            Self::Engine => "engine",
            Self::Internal => "internal",
            Self::Cancelled => "cancelled",
        }
    }
}

impl FromStr for JobErrorCode {
    type Err = DomainError;

    fn from_str(s: &str) -> Result<Self> {
        match s {
            "no_keyboard" => Ok(Self::NoKeyboard),
            "unreadable_video" => Ok(Self::UnreadableVideo),
            "no_sound" => Ok(Self::NoSound),
            "no_model" => Ok(Self::NoModel),
            "engine" => Ok(Self::Engine),
            "internal" => Ok(Self::Internal),
            "cancelled" => Ok(Self::Cancelled),
            other => Err(DomainError::Invalid(format!(
                "unknown job error code: {other}"
            ))),
        }
    }
}

/// Why a job failed: a code for the UI and the details, for the curious and for bug reports.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("{message}")]
pub struct JobError {
    pub code: JobErrorCode,
    pub message: String,
}

impl JobError {
    pub fn new(code: JobErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }
}

impl From<DomainError> for JobError {
    fn from(err: DomainError) -> Self {
        let code = match err {
            DomainError::Unavailable(_) => JobErrorCode::Engine,
            _ => JobErrorCode::Internal,
        };
        Self::new(code, err.to_string())
    }
}

/// How to transcribe a video.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct TranscriptionParams {
    /// MIDI pitch of the keyboard's leftmost key, when the engine guesses the octave wrong.
    pub lowest_key: Option<u8>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Job {
    pub id: JobId,
    pub video: VideoId,
    pub kind: JobKind,
    pub status: JobStatus,
    pub params: TranscriptionParams,
    /// Why it failed (status failed).
    pub error: Option<JobError>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub finished_at: Option<DateTime<Utc>>,
}

impl Job {
    /// A transcription of `video`, waiting for its turn.
    pub fn transcription(video: VideoId, params: TranscriptionParams) -> Result<Self> {
        if params.lowest_key.is_some_and(|key| key > 127) {
            return Err(DomainError::Invalid(
                "the lowest key is a MIDI pitch, from 0 to 127".into(),
            ));
        }
        let now = Utc::now();
        Ok(Self {
            id: JobId::new(),
            video,
            kind: JobKind::Transcription,
            status: JobStatus::Queued,
            params,
            error: None,
            created_at: now,
            updated_at: now,
            finished_at: None,
        })
    }

    /// An analysis of `video`'s sound, waiting for its turn.
    pub fn analysis(video: VideoId) -> Self {
        let now = Utc::now();
        Self {
            id: JobId::new(),
            video,
            kind: JobKind::Analysis,
            status: JobStatus::Queued,
            params: TranscriptionParams::default(),
            error: None,
            created_at: now,
            updated_at: now,
            finished_at: None,
        }
    }

    pub fn start(&mut self) {
        self.status = JobStatus::Running;
        self.error = None;
        self.updated_at = Utc::now();
    }

    pub fn finish(&mut self) {
        self.end(JobStatus::Done);
    }

    pub fn fail(&mut self, error: JobError) {
        self.error = Some(error);
        self.end(JobStatus::Failed);
    }

    pub fn cancel(&mut self) {
        self.end(JobStatus::Cancelled);
    }

    /// Back in the queue, after the app closed while it ran.
    pub fn requeue(&mut self) {
        self.status = JobStatus::Queued;
        self.updated_at = Utc::now();
    }

    fn end(&mut self, status: JobStatus) {
        let now = Utc::now();
        self.status = status;
        self.updated_at = now;
        self.finished_at = Some(now);
    }
}

/// Queues a job of `kind` on a video, made by `make`. Fails with [`DomainError::Invalid`] while
/// the video is not ready to play, and with [`DomainError::Conflict`] if a job of that kind is
/// queued or running on it already (`busy` says so).
pub(crate) async fn queue_job(
    videos: &dyn VideoRepository,
    jobs: &dyn JobRepository,
    video: VideoId,
    kind: JobKind,
    busy: &str,
    make: impl FnOnce(VideoId) -> Result<Job>,
) -> Result<Job> {
    let video = videos.get(video).await?;
    if video.status != VideoStatus::Ready || video.media_file.is_none() {
        return Err(DomainError::Invalid(
            "the video is not ready yet: wait for its import to finish".into(),
        ));
    }
    let running = jobs
        .jobs_of(video.id)
        .await?
        .iter()
        .any(|job| job.kind == kind && !job.status.is_finished());
    if running {
        return Err(DomainError::Conflict(busy.into()));
    }
    let job = make(video.id)?;
    jobs.insert_job(&job).await?;
    Ok(job)
}

/// Runs a queued job to its end with `work`, and returns the job as it ended: done, failed (the
/// job says why) or cancelled (its video was deleted meanwhile, or it was stopped while the
/// engine ran). A job already finished, as one cancelled while queued, is returned as it is.
pub(crate) async fn run_job<F, W>(
    videos: &dyn VideoRepository,
    jobs: &dyn JobRepository,
    id: JobId,
    work: W,
) -> Result<Job>
where
    W: FnOnce(Job) -> F,
    F: Future<Output = std::result::Result<(), JobError>>,
{
    let mut job = jobs.get_job(id).await?;
    if job.status.is_finished() {
        return Ok(job);
    }
    match videos.get(job.video).await {
        Ok(_) => {}
        Err(DomainError::NotFound { .. }) => {
            job.cancel();
            jobs.update_job(&job).await?;
            return Ok(job);
        }
        Err(err) => return Err(err),
    }
    job.start();
    jobs.update_job(&job).await?;
    match work(job.clone()).await {
        Ok(()) => job.finish(),
        // Stopped while the engine ran: what it wrote is gone already.
        Err(error) if error.code == JobErrorCode::Cancelled => job.cancel(),
        Err(error) => job.fail(error),
    }
    jobs.update_job(&job).await?;
    Ok(job)
}

/// Marks a job cancelled and removes what it wrote. The caller stops the engine first (by
/// dropping the run). Fails with [`DomainError::Conflict`] if the job had already finished.
pub async fn cancel_job(
    jobs: &dyn JobRepository,
    store: &dyn MediaStore,
    id: JobId,
) -> Result<Job> {
    let mut job = jobs.get_job(id).await?;
    if job.status.is_finished() {
        return Err(DomainError::Conflict(format!(
            "the job has already {}",
            match job.status {
                JobStatus::Done => "finished",
                JobStatus::Failed => "failed",
                _ => "been cancelled",
            }
        )));
    }
    job.cancel();
    jobs.update_job(&job).await?;
    store
        .remove_artifact_dir(job.video, &job.id.to_string())
        .await?;
    Ok(job)
}

/// The jobs to run again after a restart, oldest first: those queued, and those that were
/// running when the app closed (back in the queue).
pub async fn resume_jobs(jobs: &dyn JobRepository) -> Result<Vec<Job>> {
    let mut resumed = Vec::new();
    for mut job in jobs.unfinished_jobs().await? {
        if job.status == JobStatus::Running {
            job.requeue();
            jobs.update_job(&job).await?;
        }
        resumed.push(job);
    }
    Ok(resumed)
}

/// Port: persistence of the jobs.
#[async_trait]
pub trait JobRepository: Send + Sync {
    async fn insert_job(&self, job: &Job) -> Result<()>;

    /// Saves every field of an existing job.
    async fn update_job(&self, job: &Job) -> Result<()>;

    /// One job, or [`DomainError::NotFound`].
    async fn get_job(&self, id: JobId) -> Result<Job>;

    /// A video's jobs, newest first.
    async fn jobs_of(&self, video: VideoId) -> Result<Vec<Job>>;

    /// The newest job of `kind` of every video that has one.
    async fn latest_jobs(&self, kind: JobKind) -> Result<Vec<Job>>;

    /// The jobs queued or running, oldest first.
    async fn unfinished_jobs(&self) -> Result<Vec<Job>>;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_job_goes_from_queued_to_an_end() {
        let mut job = Job::transcription(VideoId::new(), TranscriptionParams::default()).unwrap();
        assert_eq!(job.status, JobStatus::Queued);
        assert!(!job.status.is_finished());
        job.start();
        assert_eq!(job.status, JobStatus::Running);
        job.fail(JobError::new(JobErrorCode::NoKeyboard, "no keyboard"));
        assert_eq!(job.status, JobStatus::Failed);
        assert!(job.status.is_finished() && job.finished_at.is_some());
        assert_eq!(job.error.as_ref().unwrap().code, JobErrorCode::NoKeyboard);
        job.start();
        assert_eq!(job.error, None, "a new run forgets the old failure");
    }

    #[test]
    fn the_lowest_key_is_a_midi_pitch() {
        let params = TranscriptionParams {
            lowest_key: Some(200),
        };
        assert!(Job::transcription(VideoId::new(), params).is_err());
    }

    #[test]
    fn enums_round_trip_through_their_storage_names() {
        for status in [
            JobStatus::Queued,
            JobStatus::Running,
            JobStatus::Done,
            JobStatus::Failed,
            JobStatus::Cancelled,
        ] {
            assert_eq!(status.as_str().parse::<JobStatus>().unwrap(), status);
        }
        for code in [
            JobErrorCode::NoKeyboard,
            JobErrorCode::UnreadableVideo,
            JobErrorCode::NoSound,
            JobErrorCode::NoModel,
            JobErrorCode::Engine,
            JobErrorCode::Internal,
            JobErrorCode::Cancelled,
        ] {
            assert_eq!(code.as_str().parse::<JobErrorCode>().unwrap(), code);
        }
        for kind in [JobKind::Transcription, JobKind::Analysis] {
            assert_eq!(kind.as_str().parse::<JobKind>().unwrap(), kind);
        }
    }

    #[test]
    fn ids_round_trip_through_text() {
        let id = JobId::new();
        assert_eq!(id.to_string().parse::<JobId>().unwrap(), id);
        assert!("nope".parse::<JobId>().is_err());
    }
}
