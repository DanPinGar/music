//! What the analysis engine found in a video's sound: its beats and bars, the sections they
//! make, and the pedals heard with its notes.

use axum::Json;
use axum::extract::{Path, State};
use segno_domain::{
    Artifact, ArtifactKind, BeatsDocument, PedalKind, PedalSet, SectionsDocument, VideoId,
};
use serde::Serialize;
use serde::de::DeserializeOwned;
use utoipa::ToSchema;
use uuid::Uuid;

use crate::routes::state::BeatGridDto;
use crate::{ApiError, AppState, Problem};

/// What the newest analysis of a video's sound found.
#[derive(Debug, Serialize, ToSchema)]
pub struct AnalysisDto {
    /// The analysis job that found it.
    pub job_id: Option<Uuid>,
    /// The beats as a grid to apply in the player, bar 1 where the opening downbeats put it.
    pub grid: BeatGridDto,
    /// The beats heard starting a bar, in milliseconds: a bar may be heard longer or shorter
    /// than the grid's.
    pub downbeats_ms: Vec<i64>,
    /// The sections the sound suggests, one after another.
    pub sections: Vec<SuggestedSectionDto>,
}

/// A section the analysis suggests marking.
#[derive(Debug, Serialize, ToSchema)]
pub struct SuggestedSectionDto {
    pub start_ms: i64,
    pub end_ms: i64,
    /// A, B, C…: sections with the same label sound alike.
    pub label: String,
}

/// The pedals heard in a video's sound.
#[derive(Debug, Serialize, ToSchema)]
pub struct PedalsDto {
    /// By onset; empty when nothing was heard (or the sound was not listened to).
    pub pedals: Vec<PedalDto>,
}

/// A pedal held down.
#[derive(Debug, Serialize, ToSchema)]
pub struct PedalDto {
    pub pedal: PedalKindDto,
    /// When it is pressed and let go, in seconds from the start of the video.
    pub onset: f64,
    pub offset: f64,
}

/// sustain: the right pedal, notes go on sounding; soft: the left one.
#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum PedalKindDto {
    Sustain,
    Soft,
}

/// What the newest done analysis of the video's sound found: its beats as a grid, and the
/// sections they make. Start one with `POST /videos/{id}/pipelines` (`analysis`).
#[utoipa::path(
    get,
    path = "/videos/{id}/analysis",
    tag = "analysis",
    security(("token" = [])),
    params(("id" = Uuid, Path, description = "Video id")),
    responses(
        (status = 200, description = "What the analysis found", body = AnalysisDto),
        (status = 401, description = "Missing or invalid token", body = Problem),
        (status = 404, description = "No such video, or not analyzed yet", body = Problem)
    )
)]
pub async fn get_analysis(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
) -> Result<Json<AnalysisDto>, ApiError> {
    let video = state.videos.get(VideoId::from_uuid(id)).await?;
    let not_yet = || ApiError::NotFound(format!("video {id} has not been analyzed yet"));
    let beats_artifact = state
        .artifacts
        .latest_artifact(video.id, ArtifactKind::Beats)
        .await?
        .ok_or_else(not_yet)?;
    let beats: BeatsDocument = read_document(&state, &beats_artifact).await?;
    let grid = beats
        .grid()
        .map_err(|err| ApiError::NotFound(err.to_string()))?;
    let sections = match state
        .artifacts
        .latest_artifact(video.id, ArtifactKind::Sections)
        .await?
    {
        Some(artifact) => read_document::<SectionsDocument>(&state, &artifact)
            .await?
            .suggested()
            .map_err(|err| ApiError::Internal(err.to_string().into()))?,
        None => Vec::new(),
    };
    Ok(Json(AnalysisDto {
        job_id: beats_artifact.job.map(|job| job.as_uuid()),
        grid: BeatGridDto {
            beats_ms: grid.beats_ms,
            beats_per_bar: grid.beats_per_bar,
            downbeat: grid.downbeat,
        },
        downbeats_ms: beats.downbeats_ms(),
        sections: sections
            .into_iter()
            .map(|section| SuggestedSectionDto {
                start_ms: section.start_ms,
                end_ms: section.end_ms,
                label: section.label,
            })
            .collect(),
    }))
}

/// The pedals heard in the video's sound by its newest transcription that listened to it.
#[utoipa::path(
    get,
    path = "/videos/{id}/pedals",
    tag = "transcription",
    security(("token" = [])),
    params(("id" = Uuid, Path, description = "Video id")),
    responses(
        (status = 200, description = "The pedals", body = PedalsDto),
        (status = 401, description = "Missing or invalid token", body = Problem),
        (status = 404, description = "No such video", body = Problem)
    )
)]
pub async fn get_pedals(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
) -> Result<Json<PedalsDto>, ApiError> {
    let video = state.videos.get(VideoId::from_uuid(id)).await?;
    let pedals = latest_pedals(&state, video.id).await?;
    Ok(Json(PedalsDto {
        pedals: pedals
            .map(|set| set.pedals)
            .unwrap_or_default()
            .into_iter()
            .map(|pedal| PedalDto {
                pedal: match pedal.pedal {
                    PedalKind::Sustain => PedalKindDto::Sustain,
                    PedalKind::Soft => PedalKindDto::Soft,
                },
                onset: pedal.onset,
                offset: pedal.offset,
            })
            .collect(),
    }))
}

/// The newest pedals heard in a video's sound, if any were.
pub(crate) async fn latest_pedals(
    state: &AppState,
    video: VideoId,
) -> Result<Option<PedalSet>, ApiError> {
    let Some(artifact) = state
        .artifacts
        .latest_artifact(video, ArtifactKind::Pedals)
        .await?
    else {
        return Ok(None);
    };
    let pedals: PedalSet = read_document(state, &artifact).await?;
    let pedals = pedals
        .validated()
        .map_err(|err| ApiError::Internal(err.to_string().into()))?;
    Ok(Some(pedals))
}

/// An artifact's JSON document.
async fn read_document<T: DeserializeOwned + Send + 'static>(
    state: &AppState,
    artifact: &Artifact,
) -> Result<T, ApiError> {
    let file = state.media_files.resolve(&artifact.path)?;
    let bytes = tokio::fs::read(&file)
        .await
        .map_err(|err| ApiError::Internal(format!("reading {}: {err}", file.display()).into()))?;
    let display = file.display().to_string();
    tokio::task::spawn_blocking(move || {
        serde_json::from_slice(&bytes).map_err(|err| format!("{display}: {err}"))
    })
    .await
    .map_err(|err| ApiError::Internal(err.into()))?
    .map_err(|msg| ApiError::Internal(msg.into()))
}
