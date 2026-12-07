use axum::Json;
use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::header::{CONTENT_DISPOSITION, CONTENT_TYPE};
use axum::http::{HeaderValue, StatusCode};
use axum::response::Response;
use chrono::{DateTime, Utc};
use segno_domain::transcription;
use segno_domain::{
    Author, Hand, Job, JobErrorCode, JobId, JobKind, JobStatus, KeyRange, Note, NoteRevision,
    NoteSet, NoteSource, TranscriptionParams, Video, VideoId,
};
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};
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
    /// notes); null while the job waits or once it has ended.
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
    /// The notes of a video, from its picture.
    Transcription,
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

/// no_keyboard: no piano keyboard in the picture; unreadable_video: the file is missing or
/// cannot be decoded; engine: the analysis engine is missing, would not start or stopped
/// halfway; internal: anything else (a bug).
#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum JobErrorCodeDto {
    NoKeyboard,
    UnreadableVideo,
    Engine,
    Internal,
}

impl AppState {
    /// The job as the UI sees it, with the progress of a running one.
    pub(crate) fn job_dto(&self, job: Job) -> JobDto {
        let progress = self
            .transcriptions()
            .and_then(|transcriptions| transcriptions.progress(job.id));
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

/// Starts a pipeline on a video: for now, transcribing it into notes. The job runs in the
/// background; follow it in the video's `transcription` or at `/jobs/{id}`.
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
        (status = 409, description = "The video is being transcribed already", body = Problem),
        (status = 503, description = "The analysis engine is not installed", body = Problem)
    )
)]
pub async fn start_pipeline(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
    Json(request): Json<PipelineRequest>,
) -> Result<(StatusCode, Json<JobDto>), ApiError> {
    let transcriptions = state.transcriptions().ok_or_else(|| {
        ApiError::Unavailable(
            "transcribing needs the analysis engine, which is not installed".into(),
        )
    })?;
    let JobKindDto::Transcription = request.pipeline;
    let params = TranscriptionParams {
        lowest_key: request.lowest_key,
    };
    let job = transcription::queue_transcription(
        state.videos.as_ref(),
        state.jobs.as_ref(),
        VideoId::from_uuid(id),
        params,
    )
    .await?;
    transcriptions.enqueue(job.id);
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
        .transcriptions()
        .map_or(Stopped::Unknown, |transcriptions| transcriptions.stop(id));
    if stopped != Stopped::Running {
        transcription::cancel_transcription(state.jobs.as_ref(), state.media_files.as_ref(), id)
            .await?;
    }
    Ok(())
}

/// Which revision of the notes to read.
#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct RevisionQuery {
    /// Its number; the newest when left out.
    pub revision: Option<u32>,
}

/// A video's notes, as one revision has them.
#[derive(Debug, Serialize, ToSchema)]
pub struct NotesDto {
    pub revision: RevisionDto,
    /// The keyboard the notes were read from, lowest and highest key; null when unknown.
    pub keys: Option<KeyRangeDto>,
    /// By onset, then pitch.
    pub notes: Vec<NoteDto>,
}

/// One version of a video's notes.
#[derive(Debug, Serialize, ToSchema)]
pub struct RevisionDto {
    pub id: Uuid,
    /// 1 for the first, then up by one with each transcription or saved correction.
    pub number: u32,
    pub author: AuthorDto,
    /// What made the notes, with its version (`segno-engine 0.1.0`), or `user`.
    pub producer: String,
    pub created_at: DateTime<Utc>,
}

/// auto: a transcription; user: the user, correcting the notes.
#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum AuthorDto {
    Auto,
    User,
}

/// MIDI pitches of the keyboard's lowest and highest keys.
#[derive(Debug, Serialize, ToSchema)]
pub struct KeyRangeDto {
    pub lowest: u8,
    pub highest: u8,
}

/// One note (`notes/v1`). Times are seconds from the start of the video.
#[derive(Debug, Serialize, ToSchema)]
pub struct NoteDto {
    /// Unique within the revision, as `n_0412`.
    pub id: String,
    /// MIDI note number (60 is middle C).
    pub pitch: u8,
    pub onset: f64,
    pub offset: f64,
    /// 1 to 127; null when unknown (vision alone).
    pub velocity: Option<u8>,
    /// null when the hands are not told apart.
    pub hand: Option<HandDto>,
    /// The colour the video drew the note in, numbered from the lowest-pitched one.
    pub track: Option<u32>,
    /// 0 for a guess, 1 for certain.
    pub confidence: f64,
    pub sources: Vec<NoteSourceDto>,
}

#[derive(Debug, Serialize, ToSchema)]
pub enum HandDto {
    L,
    R,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum NoteSourceDto {
    Vision,
    Audio,
}

impl From<Note> for NoteDto {
    fn from(note: Note) -> Self {
        Self {
            id: note.id,
            pitch: note.pitch,
            onset: note.onset,
            offset: note.offset,
            velocity: note.velocity,
            hand: note.hand.map(|hand| match hand {
                Hand::Left => HandDto::L,
                Hand::Right => HandDto::R,
            }),
            track: note.track,
            confidence: note.confidence,
            sources: note
                .sources
                .into_iter()
                .map(|source| match source {
                    NoteSource::Vision => NoteSourceDto::Vision,
                    NoteSource::Audio => NoteSourceDto::Audio,
                })
                .collect(),
        }
    }
}

/// The notes of a video: the newest revision, or the one asked for.
#[utoipa::path(
    get,
    path = "/videos/{id}/notes",
    tag = "transcription",
    security(("token" = [])),
    params(("id" = Uuid, Path, description = "Video id"), RevisionQuery),
    responses(
        (status = 200, description = "The notes", body = NotesDto),
        (status = 401, description = "Missing or invalid token", body = Problem),
        (status = 404, description = "No such video, or no notes yet", body = Problem)
    )
)]
pub async fn get_notes(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
    Query(query): Query<RevisionQuery>,
) -> Result<Json<NotesDto>, ApiError> {
    let (_, revision) = revision_of(&state, id, query.revision).await?;
    let (notes, producer) = read_notes(&state, &revision).await?;
    let keys = match revision.keyboard {
        Some(keyboard) => read_keys(&state, keyboard).await?,
        None => None,
    };
    Ok(Json(NotesDto {
        revision: RevisionDto {
            id: revision.id.as_uuid(),
            number: revision.number,
            author: match revision.author {
                Author::Auto => AuthorDto::Auto,
                Author::User => AuthorDto::User,
            },
            producer,
            created_at: revision.created_at,
        },
        keys: keys.map(|keys| KeyRangeDto {
            lowest: keys.lowest,
            highest: keys.highest,
        }),
        notes: notes.notes.into_iter().map(NoteDto::from).collect(),
    }))
}

/// The notes of a video as a standard MIDI file: a track per hand, at 120 beats per minute so
/// the notes keep their times in the video. Pass the token as the `token` query parameter to
/// download it with a link.
#[utoipa::path(
    get,
    path = "/videos/{id}/notes/midi",
    tag = "transcription",
    security(("token" = [])),
    params(("id" = Uuid, Path, description = "Video id"), RevisionQuery),
    responses(
        (status = 200, description = "The MIDI file", content_type = "audio/midi"),
        (status = 401, description = "Missing or invalid token", body = Problem),
        (status = 404, description = "No such video, or no notes yet", body = Problem)
    )
)]
pub async fn get_notes_midi(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
    Query(query): Query<RevisionQuery>,
) -> Result<Response, ApiError> {
    let (video, revision) = revision_of(&state, id, query.revision).await?;
    let (notes, _) = read_notes(&state, &revision).await?;
    let bytes = segno_midi::smf_bytes(&notes.notes);
    let name = file_name(&video);
    let disposition = format!(
        "attachment; filename=\"{}.mid\"; filename*=UTF-8''{}.mid",
        ascii_name(&name),
        percent_encoded(&name)
    );
    let mut response = Response::new(Body::from(bytes));
    let headers = response.headers_mut();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("audio/midi"));
    if let Ok(value) = HeaderValue::from_str(&disposition) {
        headers.insert(CONTENT_DISPOSITION, value);
    }
    Ok(response)
}

/// The video and its revision: the one numbered `number`, or the newest.
async fn revision_of(
    state: &AppState,
    id: Uuid,
    number: Option<u32>,
) -> Result<(Video, NoteRevision), ApiError> {
    let video = state.videos.get(VideoId::from_uuid(id)).await?;
    let revision = match number {
        Some(number) => state.revisions.get_revision(video.id, number).await?,
        None => state
            .revisions
            .latest_revision(video.id)
            .await?
            .ok_or_else(|| ApiError::NotFound(format!("video {id} has no notes yet")))?,
    };
    Ok((video, revision))
}

/// A revision's notes, and what made them.
async fn read_notes(
    state: &AppState,
    revision: &NoteRevision,
) -> Result<(NoteSet, String), ApiError> {
    let artifact = state.artifacts.get_artifact(revision.notes).await?;
    let file = state.media_files.resolve(&artifact.path)?;
    let bytes = tokio::fs::read(&file)
        .await
        .map_err(|err| ApiError::Internal(format!("reading {}: {err}", file.display()).into()))?;
    let notes: NoteSet = serde_json::from_slice(&bytes)
        .map_err(|err| ApiError::Internal(format!("{}: {err}", file.display()).into()))?;
    let notes = notes
        .validated()
        .map_err(|err| ApiError::Internal(format!("{}: {err}", file.display()).into()))?;
    Ok((notes, artifact.producer))
}

/// The lowest and highest key of a `keyboard/v1` document.
async fn read_keys(
    state: &AppState,
    keyboard: segno_domain::ArtifactId,
) -> Result<Option<KeyRange>, ApiError> {
    #[derive(Deserialize)]
    struct Keyboard {
        keys: Vec<Key>,
    }
    #[derive(Deserialize)]
    struct Key {
        pitch: u8,
    }
    let artifact = state.artifacts.get_artifact(keyboard).await?;
    let file = state.media_files.resolve(&artifact.path)?;
    let Ok(bytes) = tokio::fs::read(&file).await else {
        return Ok(None);
    };
    let Ok(document) = serde_json::from_slice::<Keyboard>(&bytes) else {
        return Ok(None);
    };
    let pitches = document.keys.iter().map(|key| key.pitch);
    Ok(pitches
        .clone()
        .min()
        .zip(pitches.max())
        .map(|(lowest, highest)| KeyRange { lowest, highest }))
}

/// "Passwonky · Thomas Fats Waller": what the file is called, without characters file
/// systems refuse.
fn file_name(video: &Video) -> String {
    let mut name = video.title.clone();
    if let Some(artist) = &video.artist {
        name.push_str(" - ");
        name.push_str(artist);
    }
    let clean: String = name
        .chars()
        .map(|c| {
            if c.is_control() || "\\/:*?\"<>|".contains(c) {
                ' '
            } else {
                c
            }
        })
        .collect();
    let clean = clean.split_whitespace().collect::<Vec<_>>().join(" ");
    if clean.is_empty() {
        "notes".into()
    } else {
        clean
    }
}

/// The name for clients that only read `filename`: ASCII, accents dropped.
fn ascii_name(name: &str) -> String {
    name.chars()
        .filter_map(|c| match c {
            'á' | 'à' | 'â' | 'ä' | 'ã' => Some('a'),
            'é' | 'è' | 'ê' | 'ë' => Some('e'),
            'í' | 'ì' | 'î' | 'ï' => Some('i'),
            'ó' | 'ò' | 'ô' | 'ö' | 'õ' => Some('o'),
            'ú' | 'ù' | 'û' | 'ü' => Some('u'),
            'ñ' => Some('n'),
            'ç' => Some('c'),
            'Á' | 'À' | 'Â' | 'Ä' => Some('A'),
            'É' | 'È' | 'Ê' | 'Ë' => Some('E'),
            'Í' | 'Ì' | 'Î' | 'Ï' => Some('I'),
            'Ó' | 'Ò' | 'Ô' | 'Ö' => Some('O'),
            'Ú' | 'Ù' | 'Û' | 'Ü' => Some('U'),
            'Ñ' => Some('N'),
            c if c.is_ascii() && c != '"' => Some(c),
            _ => None,
        })
        .collect()
}

/// RFC 8187 percent-encoding of the name, for `filename*`.
fn percent_encoded(name: &str) -> String {
    let mut encoded = String::new();
    for byte in name.bytes() {
        if byte.is_ascii_alphanumeric() || b"!#$&+-.^_`|~".contains(&byte) {
            encoded.push(byte as char);
        } else {
            encoded.push_str(&format!("%{byte:02X}"));
        }
    }
    encoded
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_names_keep_accents_where_they_can() {
        assert_eq!(ascii_name("Für Elise - Ludwig"), "Fur Elise - Ludwig");
        assert_eq!(percent_encoded("Für Elise"), "F%C3%BCr%20Elise");
    }
}
