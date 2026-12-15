//! HTTP API of the Segno core.
//!
//! The desktop app serves it on `127.0.0.1` for its own webview; the future cloud
//! server will serve the same router. Every route except `/health` requires the
//! session token (see [`SecurityConfig`]).

mod downloads;
mod engine;
mod engine_jobs;
mod error;
mod local;
mod preparations;
mod routes;
mod security;
mod services;

use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use axum::extract::DefaultBodyLimit;
use axum::middleware;
use segno_domain::{
    ArtifactRepository, CommentRepository, HarmonyRepository, JobRepository, MarkerRepository,
    MediaProbe, MediaStore, NoteRevisionRepository, VideoRepository, VideoStateRepository,
};
use segno_midi::MidiInputs;
use segno_storage::SqliteStore;
use segno_tools::ToolManager;
use serde::Serialize;
use tokio::net::TcpListener;
use tokio::sync::watch;
use tower_http::trace::TraceLayer;
use utoipa::openapi::security::{Http, HttpAuthScheme, SecurityScheme};
use utoipa::{Modify, OpenApi, ToSchema};
use utoipa_axum::router::OpenApiRouter;
use utoipa_axum::routes;

pub use downloads::{DownloadProgress, DownloadServices, Downloads};
pub use engine::{Engine, EngineInstaller, EngineState, EngineStatus, InstallStep};
pub use engine_jobs::{EngineJobServices, EngineJobs, JobProgress, Stopped};
pub use error::{ApiError, Problem};
pub use local::{EngineSetup, ToolsSetup, local_state};
pub use preparations::{Preparations, Progress};
pub use security::SecurityConfig;
pub use services::{SharedServices, ToolServices, ToolVersions};

/// Shared state for the handlers.
#[derive(Clone)]
pub struct AppState {
    pub videos: Arc<dyn VideoRepository>,
    /// Where the user left each video.
    pub states: Arc<dyn VideoStateRepository>,
    pub markers: Arc<dyn MarkerRepository>,
    pub comments: Arc<dyn CommentRepository>,
    /// Work handed to the analysis engine, and what it made.
    pub jobs: Arc<dyn JobRepository>,
    pub artifacts: Arc<dyn ArtifactRepository>,
    /// The history of each video's notes.
    pub revisions: Arc<dyn NoteRevisionRepository>,
    /// Each song's harmonic analysis, written by hand.
    pub harmonies: Arc<dyn HarmonyRepository>,
    /// The library's media files.
    pub media_files: Arc<dyn MediaStore>,
    /// What the external tools found so far make possible (imports, preparations, downloads).
    pub services: Arc<SharedServices>,
    /// Installs and updates the tools; `None` when the core only uses the tools it finds.
    pub tools: Option<Arc<ToolManager>>,
    /// The analysis engine, and installing it on demand.
    pub engine: Arc<Engine>,
    /// The computer's MIDI inputs, open while the UI listens.
    pub midi: Arc<MidiInputs>,
    pub system: Arc<SystemInfo>,
    /// Shared shutdown signal broadcast to the HTTP/WS server and all background workers.
    pub shutdown: Arc<watch::Sender<bool>>,
    /// Local SQLite store, closed cleanly on shutdown so WAL checkpoints run.
    pub db: Option<SqliteStore>,
}

impl AppState {
    /// Signals graceful shutdown to the HTTP/WS server and all background workers.
    pub fn signal_shutdown(&self) {
        let _ = self.shutdown.send(true);
    }

    /// Subscribes to the shared shutdown signal.
    pub fn shutdown_signal(&self) -> watch::Receiver<bool> {
        self.shutdown.subscribe()
    }

    /// Signals shutdown, waits briefly for active background workers to tear down, and closes
    /// the SQLite pool if present.
    pub async fn shutdown(&self) {
        self.signal_shutdown();
        let services = self.services.get();
        let engine = self.engine.clone();
        let wait_workers = async {
            let downloads = async {
                if let Some(downloads) = &services.downloads {
                    downloads.wait_stopped().await;
                }
            };
            let preparations = async {
                if let Some(preparations) = &services.preparations {
                    preparations.wait_stopped().await;
                }
            };
            let engine_jobs = async {
                if let Some(engine_jobs) = &services.engine_jobs {
                    engine_jobs.wait_stopped().await;
                }
            };
            let installer = engine.wait_stopped();
            tokio::join!(downloads, preparations, engine_jobs, installer);
        };
        if tokio::time::timeout(Duration::from_secs(3), wait_workers)
            .await
            .is_err()
        {
            tracing::warn!("timed out waiting for background workers to stop");
        }
        if let Some(db) = &self.db {
            db.close().await;
        }
    }

    /// Reads media files; `None` while ffmpeg is missing, so imports are refused.
    pub fn probe(&self) -> Option<Arc<dyn MediaProbe>> {
        self.services.get().probe
    }

    /// Prepares videos for navigation; `None` while ffmpeg is missing.
    pub fn preparations(&self) -> Option<Arc<Preparations>> {
        self.services.get().preparations
    }

    /// Downloads from YouTube; `None` while yt-dlp (or ffmpeg) is missing.
    pub fn downloads(&self) -> Option<Arc<Downloads>> {
        self.services.get().downloads
    }

    /// Transcribes and analyzes videos; `None` while the analysis engine (or ffmpeg) is
    /// missing.
    pub fn engine_jobs(&self) -> Option<Arc<EngineJobs>> {
        self.services.get().engine_jobs
    }
}

/// Facts about the running core, shown in the UI's status bar.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct SystemInfo {
    /// Version of the core.
    pub version: String,
    /// Identity of the library, stable for its whole life (unlike its folder).
    pub library_id: String,
    /// Folder holding the library database and media, when served locally.
    pub library_path: Option<String>,
    /// Latest database migration applied.
    pub schema_version: i64,
    /// Version of the ffmpeg in use; `None` while it is missing (no imports).
    pub ffmpeg_version: Option<String>,
    /// Version of the yt-dlp in use; `None` while it is missing (no YouTube downloads).
    pub ytdlp_version: Option<String>,
    /// Version of the analysis engine; `None` while it is missing (no transcription nor
    /// analysis).
    pub engine_version: Option<String>,
}

#[derive(OpenApi)]
#[openapi(
    info(
        title = "Segno API",
        description = "Core API of Segno: library, navigation data, markers, comments and analysis jobs."
    ),
    modifiers(&TokenScheme),
    tags(
        (name = "system", description = "Health and version of the core"),
        (name = "videos", description = "Videos in the library"),
        (name = "study", description = "Where the user left each video, and its markers"),
        (name = "tools", description = "The external tools the core runs, installed and updated by itself"),
        (name = "transcription", description = "Transcribing videos into notes with the analysis engine, and the notes"),
        (name = "analysis", description = "The beats, bars and sections of a video's sound, found by the analysis engine"),
        (name = "harmony", description = "Each song's harmonic analysis, written by hand from its score and published analyses"),
        (name = "midi", description = "The computer's MIDI inputs, for MIDI learn")
    )
)]
struct ApiDoc;

struct TokenScheme;

impl Modify for TokenScheme {
    fn modify(&self, openapi: &mut utoipa::openapi::OpenApi) {
        let components = openapi.components.get_or_insert_with(Default::default);
        components.add_security_scheme(
            "token",
            SecurityScheme::Http(Http::new(HttpAuthScheme::Bearer)),
        );
    }
}

fn public_routes() -> OpenApiRouter<AppState> {
    OpenApiRouter::new().routes(routes!(routes::system::health))
}

fn bearer_routes() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(routes::system::get_system))
        .routes(routes!(routes::tools::list_tools))
        .routes(routes!(routes::tools::check_tools))
        .routes(routes!(routes::engine::get_engine))
        .routes(routes!(routes::engine::install_engine))
        .routes(routes!(routes::videos::list_videos))
        .routes(routes!(
            routes::videos::get_video,
            routes::videos::edit_video,
            routes::videos::delete_video
        ))
        .routes(routes!(routes::videos::import_video))
        .routes(routes!(routes::videos::download_video))
        .routes(routes!(routes::videos::retry_video))
        .routes(routes!(
            routes::harmony::get_harmony,
            routes::harmony::put_harmony,
            routes::harmony::delete_harmony
        ))
        .routes(routes!(routes::state::get_state, routes::state::put_state))
        .routes(routes!(
            routes::markers::list_markers,
            routes::markers::create_marker
        ))
        .routes(routes!(
            routes::markers::update_marker,
            routes::markers::delete_marker
        ))
        .routes(routes!(
            routes::comments::list_comments,
            routes::comments::create_comment
        ))
        .routes(routes!(
            routes::comments::update_comment,
            routes::comments::delete_comment
        ))
        .routes(routes!(routes::transcription::start_pipeline))
        .routes(routes!(routes::transcription::list_jobs))
        .routes(routes!(
            routes::transcription::get_job,
            routes::transcription::cancel_job
        ))
        .merge(
            OpenApiRouter::new()
                .routes(routes!(routes::notes::get_notes, routes::notes::save_notes))
                // A long piece's notes weigh more than the default 2 MB.
                .layer(DefaultBodyLimit::max(routes::notes::NOTES_BODY_LIMIT)),
        )
        .routes(routes!(routes::notes::list_revisions))
        .routes(routes!(routes::analysis::get_pedals))
        .routes(routes!(routes::analysis::get_analysis))
}

/// Media, sheet-music, and MIDI-export routes where `GET` requests may present `?token=` because
/// browser elements and download links cannot attach `Authorization` headers.
fn query_token_routes() -> OpenApiRouter<AppState> {
    OpenApiRouter::new()
        .routes(routes!(routes::videos::get_media))
        .routes(routes!(routes::videos::get_thumbnails))
        .routes(routes!(routes::videos::get_peaks))
        .routes(routes!(routes::videos::get_attacks))
        .routes(routes!(
            routes::sheet_music::put_sheet_music,
            routes::sheet_music::get_sheet_music,
            routes::sheet_music::delete_sheet_music
        ))
        .routes(routes!(routes::notes::get_notes_midi))
}

fn ws_routes() -> OpenApiRouter<AppState> {
    OpenApiRouter::new().routes(routes!(routes::midi::midi_input))
}

/// The OpenAPI document of the API (source of the generated TypeScript client).
pub fn openapi() -> utoipa::openapi::OpenApi {
    let (_, mut api) = OpenApiRouter::<AppState>::with_openapi(ApiDoc::openapi())
        .merge(public_routes())
        .merge(bearer_routes())
        .merge(query_token_routes())
        .merge(ws_routes())
        .split_for_parts();
    // Segno is proprietary; omit an open-source SPDX licence from the OpenAPI info.
    api.info.license = None;
    api
}

/// Builds the API router with authentication, Host checks, CORS and request tracing.
pub fn router(state: AppState, security: SecurityConfig) -> Router {
    let security = Arc::new(security);
    let (public, _) = public_routes().split_for_parts();
    let (bearer, _) = bearer_routes().split_for_parts();
    let bearer = bearer.route_layer(middleware::from_fn_with_state(
        security.clone(),
        security::require_bearer_token,
    ));
    let (query_token, _) = query_token_routes().split_for_parts();
    let query_token = query_token.route_layer(middleware::from_fn_with_state(
        security.clone(),
        security::require_query_or_bearer_token,
    ));
    let (ws, _) = ws_routes().split_for_parts();
    let ws = ws
        .route_layer(middleware::from_fn_with_state(
            security.clone(),
            security::require_query_or_bearer_token,
        ))
        .route_layer(middleware::from_fn_with_state(
            security.clone(),
            security::check_ws_origin,
        ));

    public
        .merge(bearer)
        .merge(query_token)
        .merge(ws)
        .layer(middleware::from_fn_with_state(
            security.clone(),
            security::check_host,
        ))
        .layer(security.cors_layer())
        .layer(
            TraceLayer::new_for_http().make_span_with(|request: &axum::http::Request<_>| {
                tracing::debug_span!(
                    "http_request",
                    method = %request.method(),
                    path = %request.uri().path(),
                    version = ?request.version(),
                )
            }),
        )
        .with_state(state)
}

/// Waits until the shutdown channel becomes `true` (or its sender is dropped).
pub(crate) async fn wait_shutdown(rx: &mut watch::Receiver<bool>) {
    if *rx.borrow() {
        return;
    }
    let _ = rx.wait_for(|&stopped| stopped).await;
}

/// Serves the API on an already bound listener until shutdown is signalled.
pub async fn serve(
    listener: TcpListener,
    state: AppState,
    security: SecurityConfig,
) -> std::io::Result<()> {
    let mut shutdown = state.shutdown_signal();
    axum::serve(listener, router(state, security))
        .with_graceful_shutdown(async move {
            wait_shutdown(&mut shutdown).await;
        })
        .await
}
