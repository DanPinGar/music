//! Work the core hands to the analysis engine (transcription first). Jobs are kept so their
//! state survives a restart: a job queued or running when the app closed runs again.

use std::str::FromStr;

use async_trait::async_trait;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

use crate::ids::entity_id;
use crate::{DomainError, Result, VideoId};

entity_id!(
    /// Identifier of a job.
    JobId,
    "job"
);

/// What a job does.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum JobKind {
    /// The notes of a video, from its picture (and, later, its sound).
    Transcription,
}

impl JobKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Transcription => "transcription",
        }
    }
}

impl FromStr for JobKind {
    type Err = DomainError;

    fn from_str(s: &str) -> Result<Self> {
        match s {
            "transcription" => Ok(Self::Transcription),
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
    /// No piano keyboard in the picture.
    NoKeyboard,
    /// The video file is missing or cannot be decoded.
    UnreadableVideo,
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
            JobErrorCode::Engine,
            JobErrorCode::Internal,
            JobErrorCode::Cancelled,
        ] {
            assert_eq!(code.as_str().parse::<JobErrorCode>().unwrap(), code);
        }
        assert_eq!(
            "transcription".parse::<JobKind>().unwrap(),
            JobKind::Transcription
        );
    }

    #[test]
    fn ids_round_trip_through_text() {
        let id = JobId::new();
        assert_eq!(id.to_string().parse::<JobId>().unwrap(), id);
        assert!("nope".parse::<JobId>().is_err());
    }
}
