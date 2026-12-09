use axum::Json;
use axum::extract::{Path, Request, State};
use axum::response::Response;
use segno_domain::VideoId;
use segno_domain::library;
use serde::Deserialize;
use utoipa::ToSchema;
use uuid::Uuid;

use crate::routes::videos::{VideoDto, serve};
use crate::{ApiError, AppState, Problem};

/// Sheet music on this computer to give a video.
#[derive(Debug, Deserialize, ToSchema)]
pub struct SheetMusicRequest {
    /// Absolute path of a PDF file; the library keeps a copy.
    pub path: String,
    /// The web address it came from, if any.
    pub source_url: Option<String>,
}

/// Gives a video its song's sheet music: a copy of a PDF file from this computer, in place of
/// the one it had.
#[utoipa::path(
    put,
    path = "/videos/{id}/sheet-music",
    tag = "videos",
    security(("token" = [])),
    params(("id" = Uuid, Path, description = "Video id")),
    request_body = SheetMusicRequest,
    responses(
        (status = 200, description = "The video, with its sheet music", body = VideoDto),
        (status = 400, description = "Not a PDF file, too big, or a source that is not a web address", body = Problem),
        (status = 401, description = "Missing or invalid token", body = Problem),
        (status = 404, description = "No such video", body = Problem)
    )
)]
pub async fn put_sheet_music(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
    Json(request): Json<SheetMusicRequest>,
) -> Result<Json<VideoDto>, ApiError> {
    let video = library::attach_sheet_music(
        state.videos.as_ref(),
        state.media_files.as_ref(),
        VideoId::from_uuid(id),
        std::path::Path::new(&request.path),
        request.source_url.as_deref(),
    )
    .await?;
    Ok(Json(state.video_dto(video).await?))
}

/// The song's sheet music, a PDF. Frames cannot send headers: pass the token as the `token`
/// query parameter.
#[utoipa::path(
    get,
    path = "/videos/{id}/sheet-music",
    tag = "videos",
    security(("token" = [])),
    params(("id" = Uuid, Path, description = "Video id")),
    responses(
        (status = 200, description = "The sheet music, as a PDF file"),
        (status = 401, description = "Missing or invalid token", body = Problem),
        (status = 404, description = "No such video, or it has no sheet music", body = Problem)
    )
)]
pub async fn get_sheet_music(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
    request: Request,
) -> Result<Response, ApiError> {
    let video = state.videos.get(VideoId::from_uuid(id)).await?;
    serve(&state, video.sheet_music_file, "sheet music", id, request).await
}

/// Takes a video's sheet music away.
#[utoipa::path(
    delete,
    path = "/videos/{id}/sheet-music",
    tag = "videos",
    security(("token" = [])),
    params(("id" = Uuid, Path, description = "Video id")),
    responses(
        (status = 200, description = "The video, without sheet music", body = VideoDto),
        (status = 401, description = "Missing or invalid token", body = Problem),
        (status = 404, description = "No such video", body = Problem)
    )
)]
pub async fn delete_sheet_music(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
) -> Result<Json<VideoDto>, ApiError> {
    let video = library::remove_sheet_music(
        state.videos.as_ref(),
        state.media_files.as_ref(),
        VideoId::from_uuid(id),
    )
    .await?;
    Ok(Json(state.video_dto(video).await?))
}
