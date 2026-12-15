//! The notes of a video: each revision of them, the note editor's saves, and MIDI files.

use axum::Json;
use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::header::{CONTENT_DISPOSITION, CONTENT_TYPE, X_CONTENT_TYPE_OPTIONS};
use axum::http::{HeaderValue, StatusCode};
use axum::response::Response;
use chrono::{DateTime, Utc};
use segno_domain::editing::{self, EditContext};
use segno_domain::{
    Artifact, Author, Hand, KeyRange, Note, NoteRevision, NoteSet, NoteSource, Video, VideoId,
};
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};
use uuid::Uuid;

use crate::{ApiError, AppState, Problem};

/// The most a save of the note editor may weigh: tens of thousands of notes.
pub(crate) const NOTES_BODY_LIMIT: usize = 32 * 1024 * 1024;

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

/// One note. Times are seconds from the start of the video.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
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
    /// What found it: the picture, the sound, or the user (who added or corrected it).
    pub sources: Vec<NoteSourceDto>,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub enum HandDto {
    L,
    R,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum NoteSourceDto {
    Vision,
    Audio,
    User,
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
                    NoteSource::User => NoteSourceDto::User,
                })
                .collect(),
        }
    }
}

impl From<NoteDto> for Note {
    fn from(note: NoteDto) -> Self {
        Self {
            id: note.id,
            pitch: note.pitch,
            onset: note.onset,
            offset: note.offset,
            velocity: note.velocity,
            hand: note.hand.map(|hand| match hand {
                HandDto::L => Hand::Left,
                HandDto::R => Hand::Right,
            }),
            track: note.track,
            confidence: note.confidence,
            sources: note
                .sources
                .into_iter()
                .map(|source| match source {
                    NoteSourceDto::Vision => NoteSource::Vision,
                    NoteSourceDto::Audio => NoteSource::Audio,
                    NoteSourceDto::User => NoteSource::User,
                })
                .collect(),
        }
    }
}

fn revision_dto(revision: &NoteRevision, producer: String) -> RevisionDto {
    RevisionDto {
        id: revision.id.as_uuid(),
        number: revision.number,
        author: match revision.author {
            Author::Auto => AuthorDto::Auto,
            Author::User => AuthorDto::User,
        },
        producer,
        created_at: revision.created_at,
    }
}

/// A revision with its notes, and the keyboard they were read from.
async fn notes_dto(
    state: &AppState,
    revision: &NoteRevision,
    notes: NoteSet,
    producer: String,
) -> Result<NotesDto, ApiError> {
    let keys = match revision.keyboard {
        Some(keyboard) => read_keys(state, keyboard).await?,
        None => None,
    };
    Ok(NotesDto {
        revision: revision_dto(revision, producer),
        keys: keys.map(|keys| KeyRangeDto {
            lowest: keys.lowest,
            highest: keys.highest,
        }),
        notes: notes.notes.into_iter().map(NoteDto::from).collect(),
    })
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
    Ok(Json(notes_dto(&state, &revision, notes, producer).await?))
}

/// The note editor's notes, to save as a new revision.
#[derive(Debug, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct SaveNotesRequest {
    /// The number of the revision they were edited from, which must still be the newest; null
    /// for notes made from nothing (the video has none yet).
    pub parent: Option<u32>,
    /// Every note of the new revision, in any order.
    pub notes: Vec<NoteDto>,
}

/// Saves the user's notes as the video's newest revision (earlier ones are kept). Fails with
/// 409 when a newer revision appeared since the notes were opened (a transcription ended, or
/// another save): saving again with that one as the parent puts these notes on top of it.
#[utoipa::path(
    post,
    path = "/videos/{id}/notes",
    tag = "transcription",
    security(("token" = [])),
    params(("id" = Uuid, Path, description = "Video id")),
    request_body = SaveNotesRequest,
    responses(
        (status = 201, description = "The new revision, with its notes in order", body = NotesDto),
        (status = 400, description = "A note makes no sense (says which)", body = Problem),
        (status = 401, description = "Missing or invalid token", body = Problem),
        (status = 404, description = "No such video", body = Problem),
        (status = 409, description = "The parent is no longer the newest revision", body = Problem)
    )
)]
pub async fn save_notes(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
    Json(request): Json<SaveNotesRequest>,
) -> Result<(StatusCode, Json<NotesDto>), ApiError> {
    let context = EditContext {
        videos: state.videos.as_ref(),
        artifacts: state.artifacts.as_ref(),
        revisions: state.revisions.as_ref(),
        store: state.media_files.as_ref(),
    };
    let notes = request.notes.into_iter().map(Note::from).collect();
    let (revision, set) =
        editing::save_notes(context, VideoId::from_uuid(id), request.parent, notes).await?;
    let dto = notes_dto(&state, &revision, set, Artifact::USER.to_owned()).await?;
    Ok((StatusCode::CREATED, Json(dto)))
}

/// Every revision of a video's notes, newest first.
#[utoipa::path(
    get,
    path = "/videos/{id}/notes/revisions",
    tag = "transcription",
    security(("token" = [])),
    params(("id" = Uuid, Path, description = "Video id")),
    responses(
        (status = 200, description = "The revisions; empty when the video has no notes", body = [RevisionDto]),
        (status = 401, description = "Missing or invalid token", body = Problem),
        (status = 404, description = "No such video", body = Problem)
    )
)]
pub async fn list_revisions(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
) -> Result<Json<Vec<RevisionDto>>, ApiError> {
    let video = state.videos.get(VideoId::from_uuid(id)).await?;
    let revisions = state
        .revisions
        .revisions_of(video.id)
        .await?
        .into_iter()
        .map(|(revision, producer)| revision_dto(&revision, producer))
        .collect();
    Ok(Json(revisions))
}

/// The notes of a video as a standard MIDI file: a track per hand, at 120 beats per minute so
/// the notes keep their times in the video, with the pedals heard. Pass the token as the
/// `token` query parameter to download it with a link.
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
    let pedals = crate::routes::analysis::latest_pedals(&state, video.id).await?;
    let pedals = pedals.map(|set| set.pedals).unwrap_or_default();
    let bytes = tokio::task::spawn_blocking(move || segno_midi::smf_bytes(&notes.notes, &pedals))
        .await
        .map_err(|err| ApiError::Internal(err.into()))?;
    let name = file_name(&video);
    let disposition = format!(
        "attachment; filename=\"{}.mid\"; filename*=UTF-8''{}.mid",
        ascii_name(&name),
        percent_encoded(&name)
    );
    let mut response = Response::new(Body::from(bytes));
    let headers = response.headers_mut();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("audio/midi"));
    headers.insert(X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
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
    let display = file.display().to_string();
    let notes = tokio::task::spawn_blocking(move || {
        let notes: NoteSet =
            serde_json::from_slice(&bytes).map_err(|err| format!("{display}: {err}"))?;
        notes.validated().map_err(|err| format!("{display}: {err}"))
    })
    .await
    .map_err(|err| ApiError::Internal(err.into()))?
    .map_err(|msg| ApiError::Internal(msg.into()))?;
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
    let ascii: String = name
        .chars()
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
        .collect();
    let trimmed = ascii.trim();
    if trimmed.chars().any(|c| c.is_ascii_alphanumeric()) {
        trimmed.to_owned()
    } else {
        "notes".into()
    }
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
        assert_eq!(ascii_name("夜曲"), "notes");
        assert_eq!(ascii_name("夜曲 - ショパン"), "notes");
        assert_eq!(percent_encoded("Für Elise"), "F%C3%BCr%20Elise");
    }
}
