//! The jobs that run the analysis engine: transcribing videos into notes, and analyzing their
//! sound.

use axum::Json;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use chrono::{DateTime, Utc};
use segno_domain::{
    Job, JobErrorCode, JobId, JobKind, JobStatus, TranscriptionParams, VideoId, analysis,
    transcription,
};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use uuid::Uuid;

use crate::{ApiError, AppState, Problem, Stopped};

/// Work handed to the analysis engine.
#[derive(Debug, Serialize, ToSchema)]
pub struct JobDto {
    pub id: Uuid,
    pub video_id: Uuid,
    pub kind: JobKindDto,
    pub status: JobStatusDto,
    /// The step running, as the engine names it (for a transcription: keyboard, frames,
    /// audio, notes; for an analysis: beats, sections); null while the job waits or once it
    /// has ended.
    pub stage: Option<String>,
    /// The whole job, from 0 to 1.
    pub progress: f64,
    /// Why it failed (status failed).
    pub error: Option<JobErrorDto>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub finished_at: Option<DateTime<Utc>>,
}

/// What a job does.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum JobKindDto {
    /// The notes of a video, from its picture and its sound.
    Transcription,
    /// The beats, bars and sections of a video's sound.
    Analysis,
}

/// Where a job is: queued, running, then done, failed or cancelled.
#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum JobStatusDto {
    Queued,
    Running,
    Done,
    Failed,
    Cancelled,
}

/// Why a job failed.
#[derive(Debug, Serialize, ToSchema)]
pub struct JobErrorDto {
    pub code: JobErrorCodeDto,
    /// The details, in English.
    pub message: String,
}

/// no_keyboard: no piano keyboard in the picture (nor notes in the sound); unreadable_video:
/// the file is missing or cannot be decoded; no_sound: the video has no sound to analyze;
/// no_model: the model the job needs is not installed with the engine; engine: the analysis
/// engine is missing, would not start or stopped halfway; internal: anything else (a bug).
#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum JobErrorCodeDto {
    NoKeyboard,
    UnreadableVideo,
    NoSound,
    NoModel,
    Engine,
    Internal,
}

impl AppState {
    /// The job as the UI sees it, with the progress of a running one.
    pub(crate) fn job_dto(&self, job: Job) -> JobDto {
        let progress = self
            .engine_jobs()
            .and_then(|engine_jobs| engine_jobs.progress(job.id));
        let (stage, done) = match (job.status, progress) {
            (JobStatus::Running, Some(progress)) => (progress.stage, progress.done),
            (JobStatus::Done, _) => (None, 1.0),
            _ => (None, 0.0),
        };
        JobDto {
            id: job.id.as_uuid(),
            video_id: job.video.as_uuid(),
            kind: match job.kind {
                JobKind::Transcription => JobKindDto::Transcription,
                JobKind::Analysis => JobKindDto::Analysis,
            },
            status: match job.status {
                JobStatus::Queued => JobStatusDto::Queued,
                JobStatus::Running => JobStatusDto::Running,
                JobStatus::Done => JobStatusDto::Done,
                JobStatus::Failed => JobStatusDto::Failed,
                JobStatus::Cancelled => JobStatusDto::Cancelled,
            },
            stage,
            progress: done,
            error: job.error.map(|error| JobErrorDto {
                code: match error.code {
                    JobErrorCode::NoKeyboard => JobErrorCodeDto::NoKeyboard,
                    JobErrorCode::UnreadableVideo => JobErrorCodeDto::UnreadableVideo,
                    JobErrorCode::NoSound => JobErrorCodeDto::NoSound,
                    JobErrorCode::NoModel => JobErrorCodeDto::NoModel,
                    JobErrorCode::Engine => JobErrorCodeDto::Engine,
                    JobErrorCode::Internal | JobErrorCode::Cancelled => JobErrorCodeDto::Internal,
                },
                message: error.message,
            }),
            created_at: job.created_at,
            updated_at: job.updated_at,
            finished_at: job.finished_at,
        }
    }
}

/// A pipeline to run on a video.
#[derive(Debug, Deserialize, ToSchema)]
pub struct PipelineRequest {
    pub pipeline: JobKindDto,
    /// For a transcription: the MIDI pitch of the keyboard's leftmost key (21 for an 88-key
    /// piano's A0), when the engine guesses the octave wrong.
    #[serde(default)]
    pub lowest_key: Option<u8>,
}

/// Starts a pipeline on a video: transcribing it into notes, or analyzing its sound (its
/// beats, bars and sections). The job runs in the background; follow it in the video's
/// `transcription` or `analysis`, or at `/jobs/{id}`.
#[utoipa::path(
    post,
    path = "/videos/{id}/pipelines",
    tag = "transcription",
    security(("token" = [])),
    params(("id" = Uuid, Path, description = "Video id")),
    request_body = PipelineRequest,
    responses(
        (status = 202, description = "The job, queued", body = JobDto),
        (status = 400, description = "The video is not ready yet, or a parameter is wrong", body = Problem),
        (status = 401, description = "Missing or invalid token", body = Problem),
        (status = 404, description = "No such video", body = Problem),
        (status = 409, description = "The video is being transcribed (or analyzed) already", body = Problem),
        (status = 503, description = "The analysis engine is not installed", body = Problem)
    )
)]
pub async fn start_pipeline(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
    Json(request): Json<PipelineRequest>,
) -> Result<(StatusCode, Json<JobDto>), ApiError> {
    let engine_jobs = state.engine_jobs().ok_or_else(|| {
        ApiError::Unavailable("this needs the analysis engine, which is not installed".into())
    })?;
    let video = VideoId::from_uuid(id);
    let (videos, jobs) = (state.videos.as_ref(), state.jobs.as_ref());
    let job = match request.pipeline {
        JobKindDto::Transcription => {
            let params = TranscriptionParams {
                lowest_key: request.lowest_key,
            };
            transcription::queue_transcription(videos, jobs, video, params).await?
        }
        JobKindDto::Analysis => analysis::queue_analysis(videos, jobs, video).await?,
    };
    engine_jobs.enqueue(job.id);
    Ok((StatusCode::ACCEPTED, Json(state.job_dto(job))))
}

/// A video's jobs, newest first.
#[utoipa::path(
    get,
    path = "/videos/{id}/jobs",
    tag = "transcription",
    security(("token" = [])),
    params(("id" = Uuid, Path, description = "Video id")),
    responses(
        (status = 200, description = "The video's jobs", body = [JobDto]),
        (status = 401, description = "Missing or invalid token", body = Problem),
        (status = 404, description = "No such video", body = Problem)
    )
)]
pub async fn list_jobs(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
) -> Result<Json<Vec<JobDto>>, ApiError> {
    let video = state.videos.get(VideoId::from_uuid(id)).await?;
    let jobs = state.jobs.jobs_of(video.id).await?;
    Ok(Json(
        jobs.into_iter().map(|job| state.job_dto(job)).collect(),
    ))
}

/// One job.
#[utoipa::path(
    get,
    path = "/jobs/{id}",
    tag = "transcription",
    security(("token" = [])),
    params(("id" = Uuid, Path, description = "Job id")),
    responses(
        (status = 200, description = "The job", body = JobDto),
        (status = 401, description = "Missing or invalid token", body = Problem),
        (status = 404, description = "No such job", body = Problem)
    )
)]
pub async fn get_job(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
) -> Result<Json<JobDto>, ApiError> {
    let job = state.jobs.get_job(JobId::from_uuid(id)).await?;
    Ok(Json(state.job_dto(job)))
}

/// Cancels a job queued or running. A running one stops within a moment and ends cancelled.
#[utoipa::path(
    delete,
    path = "/jobs/{id}",
    tag = "transcription",
    security(("token" = [])),
    params(("id" = Uuid, Path, description = "Job id")),
    responses(
        (status = 204, description = "The job is cancelled, or stopping"),
        (status = 401, description = "Missing or invalid token", body = Problem),
        (status = 404, description = "No such job", body = Problem),
        (status = 409, description = "The job has ended already", body = Problem)
    )
)]
pub async fn cancel_job(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    stop_job(&state, JobId::from_uuid(id)).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Stops a job: the queue stops a running one, which then ends cancelled; one waiting is
/// marked cancelled here.
pub(crate) async fn stop_job(state: &AppState, id: JobId) -> Result<(), ApiError> {
    let job = state.jobs.get_job(id).await?;
    if job.status.is_finished() {
        return Err(ApiError::Conflict("the job has ended already".into()));
    }
    let stopped = state
        .engine_jobs()
        .map_or(Stopped::Unknown, |engine_jobs| engine_jobs.stop(id));
    if stopped != Stopped::Running {
        segno_domain::cancel_job(state.jobs.as_ref(), state.media_files.as_ref(), id).await?;
    }
    Ok(())
}
