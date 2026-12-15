use std::path::{Path, PathBuf};
use std::sync::Arc;

use anyhow::Context;
use async_trait::async_trait;
use segno_domain::download::VideoDownloader;
use segno_domain::{
    ArtifactRepository, CommentRepository, HarmonyRepository, JobRepository, MarkerRepository,
    MediaPreparer, MediaProbe, MediaStore, NoteRevisionRepository, VideoRepository, VideoSource,
    VideoStateRepository, VideoStatus,
};
use segno_jobs::{EngineBundle, EngineInstall, EngineProgram, EngineRunner};
use segno_media::{FfmpegPreparer, FfprobeProbe, MediaTools, YtDlpDownloader};
use segno_midi::MidiInputs;
use segno_storage::{LibraryFiles, SqliteStore};
use segno_tools::{Tool, ToolManager, ToolsConfig};
use tokio::sync::watch;

use crate::{
    AppState, DownloadServices, Downloads, Engine, EngineInstaller, EngineJobServices, EngineJobs,
    InstallStep, Preparations, SharedServices, SystemInfo, ToolVersions,
};

/// Where the core finds its tools: ffmpeg in `<root>/ffmpeg/bin`, yt-dlp in `<root>/yt-dlp`,
/// Deno in `<root>/deno`.
#[derive(Debug, Clone, Default)]
pub struct ToolsSetup {
    /// The folder where the core installs the missing tools and keeps them up to date by
    /// itself; `None` to use only the tools it finds.
    pub managed: Option<PathBuf>,
    /// Other folders with tools, looked in first (the repository's `.tools` while developing).
    /// The core leaves the tools found there alone.
    pub roots: Vec<PathBuf>,
}

/// Where the core looks for the analysis engine (`segno-engine`): `$SEGNO_ENGINE`, then the
/// environment (`.venv`) of each root (the repository's `engine/` while developing), then the
/// one it installed in the managed tools folder (`engine/`), then the PATH. Without it the API
/// serves everything but transcription and analysis, which the user can install from the
/// bundle.
#[derive(Debug, Clone, Default)]
pub struct EngineSetup {
    pub roots: Vec<PathBuf>,
    /// The folder with the engine the app ships ([`EngineBundle`]), installed on demand into
    /// the managed tools folder.
    pub bundle: Option<PathBuf>,
}

/// State for serving a library on this computer: `library.db` and the media folder inside
/// `library_dir`. Each tool comes from `$SEGNO_<TOOL>_DIR`, the first folder of `tools` that
/// has it, or the PATH. Without ffmpeg the API serves the library but refuses imports; without
/// yt-dlp it refuses YouTube downloads. With a managed folder, the missing tools are installed
/// in the background, and what they make possible starts as soon as each one is ready.
pub async fn local_state(
    library_dir: &Path,
    tools: ToolsSetup,
    engine: EngineSetup,
) -> anyhow::Result<AppState> {
    tokio::fs::create_dir_all(library_dir)
        .await
        .with_context(|| format!("creating {}", library_dir.display()))?;
    let db = library_dir.join("library.db");
    let store = SqliteStore::open(&db)
        .await
        .with_context(|| format!("opening {}", db.display()))?;

    if let Some(managed) = tools.managed.clone() {
        let applied = tokio::task::spawn_blocking(move || segno_tools::apply_staged(&managed))
            .await
            .context("applying staged tool updates")?;
        for tool in applied {
            tracing::info!(tool = tool.name(), "update applied");
        }
    }
    let mut roots = tools.roots.clone();
    roots.extend(tools.managed.clone());

    // Libraries made before videos had an artist get it guessed, once; the year is the user's.
    if store.pending("guess_songs").await? {
        let changed = segno_domain::library::guess_missing_songs(&store).await?;
        tracing::info!(
            changed,
            "guessed the songs of the videos in the library from their titles"
        );
        store.done("guess_songs").await?;
    }

    let system = Arc::new(SystemInfo {
        version: env!("CARGO_PKG_VERSION").into(),
        library_id: store.library_id().await?,
        library_path: Some(library_dir.display().to_string()),
        schema_version: store.schema_version().await?,
        ffmpeg_version: None,
        ytdlp_version: None,
        engine_version: None,
    });
    let states: Arc<dyn VideoStateRepository> = Arc::new(store.clone());
    let markers: Arc<dyn MarkerRepository> = Arc::new(store.clone());
    let comments: Arc<dyn CommentRepository> = Arc::new(store.clone());
    let jobs: Arc<dyn JobRepository> = Arc::new(store.clone());
    let artifacts: Arc<dyn ArtifactRepository> = Arc::new(store.clone());
    let revisions: Arc<dyn NoteRevisionRepository> = Arc::new(store.clone());
    let harmonies: Arc<dyn HarmonyRepository> = Arc::new(store.clone());
    let videos: Arc<dyn VideoRepository> = Arc::new(store.clone());
    let media_files: Arc<dyn MediaStore> = Arc::new(LibraryFiles::new(library_dir));
    let (shutdown_tx, _) = watch::channel(false);
    let shutdown = Arc::new(shutdown_tx);

    // The engine installed from the bundle counts only while it is the bundle's: an app update
    // brings a new one, installed again.
    let install = match (&engine.bundle, &tools.managed) {
        (Some(bundle), Some(managed)) => EngineBundle::find(bundle).map(|bundle| EngineInstall {
            root: managed.join("engine"),
            bundle,
        }),
        _ => None,
    };
    let mut engine_roots = engine.roots.clone();
    let mut outdated = false;
    if let Some(install) = &install {
        if install.is_installed() {
            engine_roots.push(install.root.clone());
        } else {
            outdated = install.was_installed();
        }
    }
    let engine = EngineProgram::discover(&engine_roots).await;
    match &engine {
        Some(engine) => {
            tracing::info!(program = %engine.program.display(), version = %engine.version, "analysis engine found")
        }
        None => {
            tracing::warn!("analysis engine not found: transcription and analysis are disabled")
        }
    }
    let wiring = Arc::new(Wiring {
        videos: videos.clone(),
        markers: markers.clone(),
        jobs: jobs.clone(),
        artifacts: artifacts.clone(),
        revisions: revisions.clone(),
        media_files: media_files.clone(),
        roots: roots.clone(),
        engine: std::sync::Mutex::new(engine.clone()),
        services: Arc::default(),
        downloads_have_deno: tokio::sync::Mutex::new(false),
        shutdown: shutdown.clone(),
    });
    let found = wiring.refresh().await?;

    let manager = match &tools.managed {
        Some(managed) => {
            let mut external = found.outside(managed);
            for root in &tools.roots {
                if tokio::fs::metadata(Tool::Uv.executable(root))
                    .await
                    .is_ok_and(|meta| meta.is_file())
                {
                    external.push(Tool::Uv);
                    break;
                }
            }
            let config = ToolsConfig {
                external,
                ..ToolsConfig::new(managed)
            };
            let changed = wiring.clone();
            let manager = ToolManager::new(config, move |tool| {
                let wiring = changed.clone();
                async move {
                    tracing::info!(
                        tool = tool.name(),
                        "tool installed: looking for the tools again"
                    );
                    if let Err(err) = wiring.refresh().await {
                        tracing::error!(error = %err, "could not start what the new tool allows");
                    }
                }
            })?;
            manager.start();
            Some(manager)
        }
        None => None,
    };

    let installer = install.map(|install| {
        Arc::new(LocalInstaller {
            install,
            tools: manager.clone(),
            uv_roots: roots.clone(),
        }) as Arc<dyn EngineInstaller>
    });
    let installed = wiring.clone();
    let engine = Engine::with_shutdown(
        engine.as_ref(),
        installer,
        shutdown.subscribe(),
        move |program| {
            let wiring = installed.clone();
            async move {
                *wiring
                    .engine
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner) = Some(program);
                if let Err(err) = wiring.refresh().await {
                    tracing::error!(error = %err, "could not start the engine's jobs");
                }
            }
        },
    );
    if outdated {
        tracing::info!("the app brings a new analysis engine: installing it");
        engine.install();
    }

    Ok(AppState {
        engine,
        videos,
        states,
        markers,
        comments,
        jobs,
        artifacts,
        revisions,
        harmonies,
        media_files,
        services: wiring.services.clone(),
        tools: manager,
        midi: Arc::new(MidiInputs::system()),
        system,
        shutdown,
        db: Some(store),
    })
}

/// Starts the services the tools make possible, at start-up and whenever a tool is installed.
struct Wiring {
    videos: Arc<dyn VideoRepository>,
    markers: Arc<dyn MarkerRepository>,
    jobs: Arc<dyn JobRepository>,
    artifacts: Arc<dyn ArtifactRepository>,
    revisions: Arc<dyn NoteRevisionRepository>,
    media_files: Arc<dyn MediaStore>,
    roots: Vec<PathBuf>,
    /// The analysis engine, found at start-up or installed since.
    engine: std::sync::Mutex<Option<EngineProgram>>,
    services: Arc<SharedServices>,
    /// Whether the running downloads have Deno; also makes refreshes run one at a time.
    downloads_have_deno: tokio::sync::Mutex<bool>,
    shutdown: Arc<watch::Sender<bool>>,
}

/// Where each tool was found.
struct Found {
    ffmpeg: Option<PathBuf>,
    ytdlp: Option<PathBuf>,
    deno: Option<PathBuf>,
}

impl Found {
    /// The tools found in a folder other than `managed` (not on the PATH): the core leaves
    /// them alone.
    fn outside(&self, managed: &Path) -> Vec<Tool> {
        [
            (Tool::Ffmpeg, &self.ffmpeg),
            (Tool::YtDlp, &self.ytdlp),
            (Tool::Deno, &self.deno),
        ]
        .into_iter()
        .filter(|(_, path)| {
            path.as_deref().is_some_and(|path| {
                path.parent().is_some_and(|dir| dir != Path::new("")) && !path.starts_with(managed)
            })
        })
        .map(|(tool, _)| tool)
        .collect()
    }
}

impl Wiring {
    fn in_roots(&self, folder: &[&str]) -> Vec<PathBuf> {
        self.roots
            .iter()
            .map(|root| {
                folder
                    .iter()
                    .fold(root.clone(), |path, part| path.join(part))
            })
            .collect()
    }

    /// Looks for the tools and starts what they newly allow: imports and preparations once
    /// there is ffmpeg, downloads once there are yt-dlp and ffmpeg. What runs keeps running:
    /// updates of yt-dlp and Deno replace their files in place.
    async fn refresh(&self) -> anyhow::Result<Found> {
        let mut downloads_have_deno = self.downloads_have_deno.lock().await;
        let engine = self
            .engine
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .clone();
        let tools = MediaTools::discover(&self.in_roots(&["ffmpeg", "bin"])).await;
        let downloader = YtDlpDownloader::discover(
            &self.in_roots(&["yt-dlp"]),
            &self.in_roots(&["deno"]),
            tools.as_ref(),
        )
        .await;
        match &tools {
            Some(tools) => {
                tracing::info!(ffmpeg = %tools.ffmpeg.display(), version = %tools.version, "ffmpeg found")
            }
            None => tracing::warn!("ffmpeg not found: importing videos is disabled"),
        }
        match &downloader {
            Some(downloader) if !downloader.has_javascript_runtime() => {
                tracing::warn!(version = %downloader.version, "yt-dlp found without Deno: YouTube downloads will fail")
            }
            Some(downloader) => tracing::info!(version = %downloader.version, "yt-dlp found"),
            None => tracing::warn!("yt-dlp not found: YouTube downloads are disabled"),
        }

        let mut services = self.services.get();
        let mut started_preparations = false;
        if services.probe.is_none()
            && let Some(tools) = &tools
        {
            let preparer: Arc<dyn MediaPreparer> = Arc::new(FfmpegPreparer::new(tools.clone()));
            services.preparations = Some(Preparations::start(
                self.videos.clone(),
                self.media_files.clone(),
                preparer,
                self.shutdown.subscribe(),
            ));
            services.probe =
                Some(Arc::new(FfprobeProbe::new(tools.clone())) as Arc<dyn MediaProbe>);
            started_preparations = true;
        }
        let mut started_downloads = false;
        if let (Some(downloader), Some(probe), Some(preparations)) =
            (&downloader, &services.probe, &services.preparations)
        {
            match &services.downloads {
                None => {
                    services.downloads = Some(Downloads::start(DownloadServices {
                        videos: self.videos.clone(),
                        markers: self.markers.clone(),
                        probe: probe.clone(),
                        store: self.media_files.clone(),
                        downloader: Arc::new(downloader.clone()) as Arc<dyn VideoDownloader>,
                        preparations: preparations.clone(),
                        shutdown: self.shutdown.subscribe(),
                    }));
                    *downloads_have_deno = downloader.has_javascript_runtime();
                    started_downloads = true;
                }
                // Deno arrived after yt-dlp: swap the downloader in place so subsequent
                // downloads pick it up immediately even if one is currently running.
                Some(downloads) if !*downloads_have_deno && downloader.has_javascript_runtime() => {
                    downloads
                        .set_downloader(Arc::new(downloader.clone()) as Arc<dyn VideoDownloader>);
                    *downloads_have_deno = true;
                    tracing::info!("download worker updated with Deno JS runtime");
                }
                Some(_) => {}
            }
        }
        // Transcription and analysis once there are the engine and ffmpeg, which the engine
        // reads videos with: the same one as the core.
        let mut started_engine_jobs = false;
        if services.engine_jobs.is_none()
            && let (Some(engine), Some(tools)) = (&engine, &tools)
        {
            let runner = Arc::new(EngineRunner::new(
                engine.clone(),
                tools.ffmpeg.parent().map(Path::to_owned),
            ));
            services.engine_jobs = Some(EngineJobs::start(
                EngineJobServices {
                    videos: self.videos.clone(),
                    jobs: self.jobs.clone(),
                    artifacts: self.artifacts.clone(),
                    revisions: self.revisions.clone(),
                    store: self.media_files.clone(),
                    transcriber: runner.clone(),
                    analyzer: runner,
                    shutdown: self.shutdown.subscribe(),
                },
                engine.version.clone(),
            ));
            started_engine_jobs = true;
        }
        services.versions = ToolVersions {
            ffmpeg: tools.as_ref().map(|tools| tools.version.clone()),
            ytdlp: downloader.as_ref().map(|d| d.version.clone()),
            deno: downloader.as_ref().and_then(|d| d.deno_version.clone()),
            engine: engine.as_ref().map(|engine| engine.version.clone()),
        };
        let (preparations, downloads) = (services.preparations.clone(), services.downloads.clone());
        let engine_jobs = services.engine_jobs.clone();
        self.services.set(services);

        // The engine's jobs queued or running when the app closed run again.
        if let Some(engine_jobs) = engine_jobs.filter(|_| started_engine_jobs) {
            for job in segno_domain::resume_jobs(self.jobs.as_ref()).await? {
                engine_jobs.enqueue(job.id);
            }
        }

        // Finish what an earlier run left half done.
        if started_preparations || started_downloads {
            for video in self.videos.list().await? {
                let interrupted_download =
                    video.source == VideoSource::Youtube && video.status == VideoStatus::Importing;
                if interrupted_download {
                    if let Some(downloads) = downloads.as_ref().filter(|_| started_downloads) {
                        downloads.enqueue(video.id);
                    }
                } else if let Some(preparations) =
                    preparations.as_ref().filter(|_| started_preparations)
                    && video.needs_preparation()
                {
                    preparations.enqueue(video.id);
                }
            }
        }

        Ok(Found {
            ffmpeg: tools.map(|tools| tools.ffmpeg),
            ytdlp: downloader.as_ref().map(|d| d.program().to_owned()),
            deno: downloader
                .as_ref()
                .and_then(|d| d.javascript_runtime().map(Path::to_owned)),
        })
    }
}

/// Installs the engine from the bundle with uv: the tools folder's (installed now if missing),
/// one in the other tools folders, or the PATH's.
struct LocalInstaller {
    install: EngineInstall,
    tools: Option<Arc<ToolManager>>,
    uv_roots: Vec<PathBuf>,
}

#[async_trait]
impl EngineInstaller for LocalInstaller {
    async fn install(
        &self,
        step: &(dyn Fn(InstallStep) + Send + Sync),
    ) -> Result<EngineProgram, String> {
        step(InstallStep::Tools);
        let ensured = match &self.tools {
            Some(manager) => manager.ensure(Tool::Uv).await,
            None => Ok(()),
        };
        let uv = match find_uv(&self.uv_roots).await {
            Some(uv) => uv,
            None => {
                return Err(ensured.err().unwrap_or_else(|| {
                    "uv, which installs the analysis engine, was not found".into()
                }));
            }
        };
        self.install.install(&uv, &|stage| step(stage.into())).await
    }
}

/// uv in one of the tools folders, or on the PATH.
async fn find_uv(roots: &[PathBuf]) -> Option<PathBuf> {
    for root in roots {
        let uv = Tool::Uv.executable(root);
        if tokio::fs::metadata(&uv)
            .await
            .is_ok_and(|meta| meta.is_file())
        {
            return Some(uv);
        }
    }
    let on_path = PathBuf::from("uv");
    let mut command = tokio::process::Command::new(&on_path);
    command
        .arg("--version")
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    #[cfg(windows)]
    command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    let status = command.status().await.ok()?;
    status.success().then_some(on_path)
}
