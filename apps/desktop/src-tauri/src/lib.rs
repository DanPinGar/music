//! Segno desktop shell: opens the library, starts the embedded core API on 127.0.0.1,
//! records daily rotating local logs and sanitized crash dumps, and exposes safe native commands
//! to the UI.

mod diagnostics;
mod updater;

use std::net::{Ipv4Addr, SocketAddr};
use std::path::PathBuf;

use chrono::Utc;
use segno_api::{AppState, EngineState, SecurityConfig};
use serde::Serialize;
use tauri::Manager;
use tauri::ipc::Channel;
use tauri_plugin_dialog::{DialogExt, FilePath};
use tauri_plugin_opener::OpenerExt;
use tracing_appender::non_blocking::WorkerGuard;

use crate::diagnostics::{
    DiagnosticsSummary, ToolDiagnostic, init_logging, install_panic_hook, resolve_sheet_music_path,
    scrub_pii, validate_external_url, write_diagnostics_zip,
};
use crate::updater::{PendingUpdate, UpdateCheckResult, UpdateInstallProgress, UpdaterStatus};

/// Webview origins allowed to call the API: the packaged app on each platform and,
/// in debug builds only, the Vite dev server.
const WEBVIEW_ORIGINS: &[&str] = &[
    "http://tauri.localhost",
    "https://tauri.localhost",
    "tauri://localhost",
];
const DEV_SERVER_ORIGIN: &str = "http://localhost:5173";

/// Where the UI reaches the embedded API, and the session token it must present.
#[derive(Clone, Serialize)]
struct ApiConfig {
    base_url: String,
    token: String,
}

/// Shared paths and core state kept for native desktop commands (diagnostics, PDF opener).
struct DesktopContext {
    library_dir: PathBuf,
    logs_dir: PathBuf,
    sensitive_paths: Vec<PathBuf>,
    core_state: AppState,
    server_handle: tokio::sync::Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
    _log_guard: Option<WorkerGuard>,
}

/// Result returned when the user saves a sanitized diagnostics archive.
#[derive(Serialize)]
struct DiagnosticsExport {
    file_name: String,
    logs_included: usize,
}

#[tauri::command]
fn api_config(config: tauri::State<'_, ApiConfig>) -> ApiConfig {
    config.inner().clone()
}

#[tauri::command]
async fn open_sheet_music(
    app: tauri::AppHandle,
    context: tauri::State<'_, DesktopContext>,
    video_id: String,
) -> Result<(), String> {
    let library_dir = context.library_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let path = resolve_sheet_music_path(&library_dir, &video_id)?;
        app.opener()
            .open_path(path.to_string_lossy().as_ref(), None::<&str>)
            .map_err(|err| err.to_string())
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
async fn open_external_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    validate_external_url(&url)?;
    tauri::async_runtime::spawn_blocking(move || {
        app.opener()
            .open_url(url, None::<&str>)
            .map_err(|err| err.to_string())
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
fn updater_status() -> UpdaterStatus {
    updater::status()
}

#[tauri::command]
async fn check_for_update(
    app: tauri::AppHandle,
    pending: tauri::State<'_, PendingUpdate>,
) -> Result<UpdateCheckResult, String> {
    updater::check(&app, pending.inner()).await
}

#[tauri::command]
async fn install_update(
    pending: tauri::State<'_, PendingUpdate>,
    on_progress: Channel<UpdateInstallProgress>,
) -> Result<(), String> {
    updater::install(pending.inner(), on_progress).await
}

#[tauri::command]
async fn export_diagnostics(
    app: tauri::AppHandle,
    context: tauri::State<'_, DesktopContext>,
) -> Result<Option<DiagnosticsExport>, String> {
    let default_name = format!("segno-diagnostics-{}.zip", Utc::now().format("%Y%m%d"));
    let app_for_dialog = app.clone();
    let chosen = tauri::async_runtime::spawn_blocking(move || {
        app_for_dialog
            .dialog()
            .file()
            .set_file_name(&default_name)
            .add_filter("ZIP archive", &["zip"])
            .blocking_save_file()
    })
    .await
    .map_err(|err| err.to_string())?;

    let Some(FilePath::Path(dest)) = chosen else {
        return Ok(None);
    };

    let summary = build_summary(&context.core_state, &context.sensitive_paths);
    let logs_dir = context.logs_dir.clone();
    let sensitive_paths = context.sensitive_paths.clone();
    let file_name = dest
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "segno-diagnostics.zip".into());

    let logs_included = tauri::async_runtime::spawn_blocking(move || {
        write_diagnostics_zip(&dest, &logs_dir, &summary, &sensitive_paths)
    })
    .await
    .map_err(|err| err.to_string())?
    .map_err(|err| err.to_string())?;

    Ok(Some(DiagnosticsExport {
        file_name,
        logs_included,
    }))
}

fn build_summary(state: &AppState, sensitive_paths: &[PathBuf]) -> DiagnosticsSummary {
    let versions = state.services.get().versions;
    let engine_status = state.engine.status();
    let engine_state = match engine_status.state {
        EngineState::Ready => "ready",
        EngineState::Missing => "missing",
        EngineState::Installing(_) => "installing",
        EngineState::Failed => "failed",
        EngineState::Unavailable => "unavailable",
    }
    .to_owned();
    let tools = state
        .tools
        .as_ref()
        .map(|manager| {
            manager
                .statuses()
                .into_iter()
                .map(|tool| ToolDiagnostic {
                    name: tool.tool.name().to_owned(),
                    state: format!("{:?}", tool.state).to_ascii_lowercase(),
                    version: tool.version,
                    error: tool.error.as_deref().map(|e| scrub_pii(e, sensitive_paths)),
                })
                .collect()
        })
        .unwrap_or_default();

    DiagnosticsSummary {
        app_version: state.system.version.clone(),
        os: std::env::consts::OS,
        arch: std::env::consts::ARCH,
        generated_at: Utc::now().to_rfc3339(),
        schema_version: state.system.schema_version,
        ffmpeg_version: versions.ffmpeg,
        ytdlp_version: versions.ytdlp,
        engine_version: versions.engine,
        engine_state,
        tools,
    }
}

/// Entry point of the desktop app.
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            if updater::current_config().is_some() {
                app.handle()
                    .plugin(tauri_plugin_updater::Builder::new().build())?;
            }
            let (config, context) = tauri::async_runtime::block_on(start_core(app.handle()))?;
            app.manage(config);
            app.manage(context);
            app.manage(PendingUpdate::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            api_config,
            open_sheet_music,
            open_external_url,
            export_diagnostics,
            updater_status,
            check_for_update,
            install_update,
        ])
        .build(tauri::generate_context!())
        .expect("error while building the Segno desktop app")
        .run(|app_handle, event| {
            if let tauri::RunEvent::Exit = event
                && let Some(context) = app_handle.try_state::<DesktopContext>()
            {
                tracing::info!("desktop app exiting, shutting down embedded core");
                context.core_state.signal_shutdown();
                tauri::async_runtime::block_on(async {
                    if let Some(mut handle) = context.server_handle.lock().await.take()
                        && tokio::time::timeout(std::time::Duration::from_secs(2), &mut handle)
                            .await
                            .is_err()
                    {
                        tracing::warn!("timed out draining embedded HTTP server; aborting");
                        handle.abort();
                    }
                    context.core_state.shutdown().await;
                });
            }
        });
}

/// Opens the library, initializes local rotating logs & panic dumps, and serves the API on a
/// random loopback port with a fresh token.
async fn start_core(app: &tauri::AppHandle) -> anyhow::Result<(ApiConfig, DesktopContext)> {
    let app_data = app.path().app_data_dir()?;
    // SEGNO_LIBRARY_DIR points tests and agents at a throwaway library, away from the user's.
    let library_dir = std::env::var_os("SEGNO_LIBRARY_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| app_data.join("library"));
    let logs_dir = std::env::var_os("SEGNO_LOGS_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| app_data.join("logs"));
    // The core installs its tools (ffmpeg, yt-dlp, Deno) in the app's data folder and keeps
    // them up to date. While developing it uses the repository's `.tools` instead, unless
    // SEGNO_TOOLS_DIR points it at a throwaway folder to try installing them.
    let tools_dir = std::env::var_os("SEGNO_TOOLS_DIR").map(PathBuf::from);
    let mut sensitive_paths = vec![app_data.clone(), library_dir.clone(), logs_dir.clone()];
    if let Some(dir) = &tools_dir {
        sensitive_paths.push(dir.clone());
    }

    let log_guard = init_logging(&logs_dir);
    install_panic_hook(logs_dir.clone(), sensitive_paths.clone());

    let trying_installs = tools_dir.is_some();
    let mut roots = Vec::new();
    if cfg!(debug_assertions) && tools_dir.is_none() {
        roots.push(segno_media::dev_tools_root());
    }
    let tools = segno_api::ToolsSetup {
        managed: Some(tools_dir.unwrap_or_else(|| app_data.join("tools"))),
        roots,
    };
    // The analysis engine: installed on demand from the bundle the installer carries. While
    // developing, the repository's (made by `uv sync` in engine/), unless SEGNO_TOOLS_DIR is
    // set: then the bundle `pnpm engine:bundle` makes, to try installing it.
    let engine = if !cfg!(debug_assertions) {
        segno_api::EngineSetup {
            roots: Vec::new(),
            bundle: Some(app.path().resource_dir()?.join("engine")),
        }
    } else if trying_installs {
        segno_api::EngineSetup {
            roots: Vec::new(),
            bundle: Some(segno_jobs::dev_engine_bundle()),
        }
    } else {
        segno_api::EngineSetup {
            roots: vec![segno_jobs::dev_engine_root()],
            bundle: Some(segno_jobs::dev_engine_bundle()),
        }
    };
    let state = segno_api::local_state(&library_dir, tools, engine).await?;

    let listener =
        tokio::net::TcpListener::bind(SocketAddr::from((Ipv4Addr::LOCALHOST, 0))).await?;
    let port = listener.local_addr()?.port();
    let token = session_token();

    let mut origins = WEBVIEW_ORIGINS.to_vec();
    if cfg!(debug_assertions) {
        origins.push(DEV_SERVER_ORIGIN);
    }
    let security = SecurityConfig::local(token.clone(), port, &origins);
    let core_state = state.clone();

    let server_handle = tauri::async_runtime::spawn(async move {
        if let Err(err) = segno_api::serve(listener, state, security).await {
            tracing::error!(error = %err, "the core API stopped");
        }
    });
    tracing::info!(port, "core API listening on 127.0.0.1");

    let config = ApiConfig {
        base_url: format!("http://127.0.0.1:{port}"),
        token,
    };
    let context = DesktopContext {
        library_dir,
        logs_dir,
        sensitive_paths,
        core_state,
        server_handle: tokio::sync::Mutex::new(Some(server_handle)),
        _log_guard: log_guard,
    };
    Ok((config, context))
}

/// 244 random bits from the operating system, as hex.
fn session_token() -> String {
    format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    )
}
