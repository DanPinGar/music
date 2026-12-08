//! The analysis engine: where it stands, and installing it on demand.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::Serialize;
use utoipa::ToSchema;

use crate::{ApiError, AppState, EngineState, EngineStatus, InstallStep, Problem};

/// Where the analysis engine stands.
#[derive(Debug, Clone, Copy, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum EngineStateDto {
    /// Installed and working: transcription is available.
    Ready,
    /// Not installed; `POST /engine/install` installs it.
    Missing,
    Installing,
    /// The last install failed (`error` says why); it can be tried again.
    Failed,
    /// Not installed, and this core cannot install it.
    Unavailable,
}

/// A step of the install: tools (getting uv, the installer), python (downloading Python),
/// packages (downloading the engine's packages), checking (running the engine once), model
/// (downloading the audio models: notes and beats).
#[derive(Debug, Clone, Copy, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum InstallStepDto {
    Tools,
    Python,
    Packages,
    Checking,
    Model,
}

/// The analysis engine, which transcribes videos and finds their beats: a Python program the
/// core installs when the user first asks for it (about 250 MB downloaded once, with the audio
/// models).
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct EngineDto {
    pub state: EngineStateDto,
    /// What the install is doing, while installing.
    pub step: Option<InstallStepDto>,
    /// The version in use, once ready.
    pub version: Option<String>,
    /// Why the last install failed.
    pub error: Option<String>,
}

impl From<EngineStatus> for EngineDto {
    fn from(status: EngineStatus) -> Self {
        let (state, step) = match status.state {
            EngineState::Ready => (EngineStateDto::Ready, None),
            EngineState::Missing => (EngineStateDto::Missing, None),
            EngineState::Failed => (EngineStateDto::Failed, None),
            EngineState::Unavailable => (EngineStateDto::Unavailable, None),
            EngineState::Installing(step) => (
                EngineStateDto::Installing,
                Some(match step {
                    InstallStep::Tools => InstallStepDto::Tools,
                    InstallStep::Python => InstallStepDto::Python,
                    InstallStep::Packages => InstallStepDto::Packages,
                    InstallStep::Checking => InstallStepDto::Checking,
                    InstallStep::Model => InstallStepDto::Model,
                }),
            ),
        };
        Self {
            state,
            step,
            version: status.version,
            error: status.error,
        }
    }
}

/// The analysis engine: installed, missing, or being installed.
#[utoipa::path(
    get,
    path = "/engine",
    tag = "tools",
    security(("token" = [])),
    responses(
        (status = 200, description = "The engine", body = EngineDto),
        (status = 401, description = "Missing or invalid token", body = Problem)
    )
)]
pub async fn get_engine(State(state): State<AppState>) -> Json<EngineDto> {
    Json(state.engine.status().into())
}

/// Installs the analysis engine in the background (downloading uv, Python and the engine's
/// packages), unless it is installed already; follow it with `GET /engine`. Transcription
/// becomes available when it is ready.
#[utoipa::path(
    post,
    path = "/engine/install",
    tag = "tools",
    security(("token" = [])),
    responses(
        (status = 202, description = "Installing, or already installed", body = EngineDto),
        (status = 401, description = "Missing or invalid token", body = Problem),
        (status = 503, description = "This core cannot install the engine", body = Problem)
    )
)]
pub async fn install_engine(
    State(state): State<AppState>,
) -> Result<(StatusCode, Json<EngineDto>), ApiError> {
    let status = state.engine.install();
    if status.state == EngineState::Unavailable {
        return Err(ApiError::Unavailable(
            "this core has no analysis engine to install".into(),
        ));
    }
    Ok((StatusCode::ACCEPTED, Json(status.into())))
}
