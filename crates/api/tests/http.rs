//! End-to-end tests of the router: authentication, Host checks, the video routes, importing
//! and serving media.

use std::any::Any;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use async_trait::async_trait;
use axum::Router;
use axum::body::{Body, Bytes, to_bytes};
use axum::http::header::{
    AUTHORIZATION, CONTENT_RANGE, CONTENT_TYPE, HOST, ORIGIN, RANGE, X_CONTENT_TYPE_OPTIONS,
};
use axum::http::{HeaderMap, Request, StatusCode};
use futures_util::StreamExt;
use segno_api::{
    AppState, DownloadServices, Downloads, EngineJobServices, EngineJobs, Preparations,
    SecurityConfig, SharedServices, SystemInfo, ToolServices, ToolVersions,
};
use segno_domain::download::{Chapter, RemoteVideo, VideoDownloader};
use segno_domain::{
    AnalysisFiles, AnalysisRequest, Analyzer, ArtifactRepository, CommentRepository,
    HarmonyRepository, JobError, JobErrorCode, JobRepository, MarkerRepository, MediaInfo,
    MediaPreparer, MediaProbe, MediaStore, NoteRevisionRepository, PreparationInput,
    ThumbnailSprite, Transcriber, TranscriptionFiles, TranscriptionRequest, Video, VideoRepository,
    VideoSource, VideoStateRepository,
};
use segno_midi::{Deliver, MidiInputs, MidiPorts, Port};
use segno_storage::{LibraryFiles, SqliteStore};
use serde_json::{Value, json};
use tempfile::TempDir;
use tower::ServiceExt;

const PORT: u16 = 7700;
const TOKEN: &str = "test-token";

/// Answers like ffprobe would for a 1080p60 video, whatever the file.
struct FakeProbe;

#[async_trait]
impl MediaProbe for FakeProbe {
    async fn probe(&self, _: &Path) -> segno_domain::Result<MediaInfo> {
        Ok(MediaInfo {
            duration_ms: 141_154,
            fps: Some(60.0),
            width: Some(1920),
            height: Some(1080),
            video_codec: Some("h264".into()),
            audio_codec: Some("aac".into()),
        })
    }
}

struct Harness {
    app: Router,
    /// For serving on a real socket (WebSockets).
    state: AppState,
    store: SqliteStore,
    library: TempDir,
    midi: Arc<FakeMidi>,
}

/// One MIDI keyboard, played by the tests.
#[derive(Default)]
struct FakeMidi {
    deliver: Mutex<Option<Deliver>>,
}

impl FakeMidi {
    fn play(&self, data: &[u8]) {
        let mut deliver = self.deliver.lock().unwrap();
        deliver.as_mut().expect("the keyboard is open")(data);
    }
}

impl MidiPorts for FakeMidi {
    fn ports(&self) -> Vec<Port> {
        vec![Port {
            id: "1".into(),
            name: "Test keyboard".into(),
        }]
    }

    fn open(&self, _: &Port, deliver: Deliver) -> Result<Box<dyn Any>, String> {
        *self.deliver.lock().unwrap() = Some(deliver);
        Ok(Box::new(()))
    }
}

/// Writes tiny stand-ins for the derived files, so the routes have something to serve.
struct FakePreparer;

#[async_trait]
impl MediaPreparer for FakePreparer {
    async fn make_seek_proxy(
        &self,
        _: &Path,
        target: &Path,
        _: PreparationInput,
        progress: &(dyn Fn(f64) + Send + Sync),
    ) -> segno_domain::Result<()> {
        progress(0.5);
        std::fs::write(target, b"PROXY").unwrap();
        Ok(())
    }
    async fn make_thumbnails(
        &self,
        _: &Path,
        target: &Path,
        _: ThumbnailSprite,
    ) -> segno_domain::Result<()> {
        std::fs::write(target, b"JPEG").unwrap();
        Ok(())
    }
    async fn make_peaks(&self, _: &Path, target: &Path) -> segno_domain::Result<()> {
        std::fs::write(
            target,
            br#"{"version":1,"peaks_per_second":100,"peaks":[]}"#,
        )
        .unwrap();
        Ok(())
    }
    async fn make_attacks(&self, _: &Path, target: &Path) -> segno_domain::Result<()> {
        std::fs::write(
            target,
            br#"{"version":1,"times":[0.5,1.25],"strengths":[1.0,0.4]}"#,
        )
        .unwrap();
        Ok(())
    }
}

/// Answers like YouTube for a video with two chapters and "downloads" a few bytes. It can
/// fail, or hold the download until `release` is notified.
#[derive(Default)]
struct FakeDownloader {
    fail: bool,
    hold: bool,
    release: tokio::sync::Notify,
}

#[async_trait]
impl VideoDownloader for FakeDownloader {
    async fn fetch_info(&self, _: &str) -> segno_domain::Result<RemoteVideo> {
        Ok(RemoteVideo {
            title: "Monk - I'm Confessin'".into(),
            channel: Some("itsRemco".into()),
            track: None,
            artist: None,
            duration_ms: Some(141_000),
            chapters: vec![
                Chapter {
                    start_ms: 0,
                    end_ms: 60_000,
                    title: "Theme".into(),
                },
                Chapter {
                    start_ms: 60_000,
                    end_ms: 141_000,
                    title: "Solo".into(),
                },
            ],
        })
    }
    async fn download(
        &self,
        _: &str,
        target: &Path,
        progress: &(dyn Fn(f64) + Send + Sync),
    ) -> segno_domain::Result<()> {
        progress(0.5);
        if self.hold {
            self.release.notified().await;
        }
        if self.fail {
            return Err(segno_domain::DomainError::Unavailable(
                "Video unavailable".into(),
            ));
        }
        std::fs::write(target, b"DOWNLOADED").unwrap();
        Ok(())
    }
}

/// Writes a keyboard and two notes as the engine would, after reporting some progress. It can
/// fail, or hold until `release` is notified.
#[derive(Default)]
struct FakeEngine {
    fail: Option<JobError>,
    hold: bool,
    release: tokio::sync::Notify,
}

#[async_trait]
impl Transcriber for FakeEngine {
    async fn transcribe(
        &self,
        request: TranscriptionRequest<'_>,
        progress: &(dyn for<'s> Fn(&'s str, f64) + Send + Sync),
    ) -> Result<TranscriptionFiles, JobError> {
        progress("frames", 0.5);
        if self.hold {
            self.release.notified().await;
        }
        if let Some(error) = &self.fail {
            return Err(error.clone());
        }
        let note = |id: &str, pitch: u8, onset: f64, hand: &str| {
            json!({"id": id, "pitch": pitch, "onset": onset, "offset": onset + 0.5,
                   "velocity": null, "hand": hand, "track": 0, "confidence": 0.95,
                   "sources": ["vision"]})
        };
        let notes = json!({"schema": "notes/v1", "notes": [
            note("n_0001", 48, 0.5, "L"), note("n_0002", 64, 1.0, "R")]});
        std::fs::write(request.out_dir.join("notes.json"), notes.to_string()).unwrap();
        let keyboard = json!({"schema": "keyboard/v1", "width": 1920, "height": 1080,
            "top": 900.0, "black_bottom": 1000.0, "bottom": 1080.0,
            "keys": [{"pitch": 21, "black": false, "left": 0.0, "right": 37.0},
                     {"pitch": 108, "black": false, "left": 1883.0, "right": 1920.0}]});
        std::fs::write(request.out_dir.join("keyboard.json"), keyboard.to_string()).unwrap();
        let pedals = json!({"schema": "pedals/v1", "pedals": [
            {"pedal": "sustain", "onset": 0.4, "offset": 1.6}]});
        std::fs::write(request.out_dir.join("pedals.json"), pedals.to_string()).unwrap();
        Ok(TranscriptionFiles {
            keyboard: Some("keyboard.json".into()),
            notes: "notes.json".into(),
            pedals: Some("pedals.json".into()),
            producer: "segno-engine 9.9.9".into(),
        })
    }
}

/// Hears a beat every half second, four to the bar from the second beat, and two sections.
#[async_trait]
impl Analyzer for FakeEngine {
    async fn analyze(
        &self,
        request: AnalysisRequest<'_>,
        progress: &(dyn for<'s> Fn(&'s str, f64) + Send + Sync),
    ) -> Result<AnalysisFiles, JobError> {
        progress("beats", 0.5);
        if self.hold {
            self.release.notified().await;
        }
        if let Some(error) = &self.fail {
            return Err(error.clone());
        }
        let beats: Vec<f64> = (0..17).map(|beat| 0.5 * f64::from(beat)).collect();
        let grid = json!({"schema": "beats/v1", "beats": beats,
            "downbeats": [0.5, 2.5, 4.5, 6.5], "beats_per_bar": 4, "first_bar": 1});
        std::fs::write(request.out_dir.join("beats.json"), grid.to_string()).unwrap();
        let sections = json!({"schema": "sections/v1", "sections": [
            {"start": 0.5, "end": 4.5, "label": "A"}, {"start": 4.5, "end": 8.0, "label": "B"}]});
        std::fs::write(request.out_dir.join("sections.json"), sections.to_string()).unwrap();
        Ok(AnalysisFiles {
            beats: "beats.json".into(),
            sections: "sections.json".into(),
            producer: "segno-engine 9.9.9".into(),
        })
    }
}

async fn harness_with(probe: Option<Arc<dyn MediaProbe>>, prepare: bool) -> Harness {
    harness_full(probe, prepare, None).await
}

async fn harness_full(
    probe: Option<Arc<dyn MediaProbe>>,
    prepare: bool,
    downloader: Option<Arc<FakeDownloader>>,
) -> Harness {
    harness_all(probe, prepare, downloader, None).await
}

/// Imports work, and the engine transcribes.
async fn harness_with_engine(engine: Arc<FakeEngine>) -> Harness {
    harness_all(Some(Arc::new(FakeProbe)), false, None, Some(engine)).await
}

async fn harness_all(
    probe: Option<Arc<dyn MediaProbe>>,
    prepare: bool,
    downloader: Option<Arc<FakeDownloader>>,
    engine: Option<Arc<FakeEngine>>,
) -> Harness {
    let store = SqliteStore::in_memory().await.unwrap();
    let library = tempfile::tempdir().unwrap();
    let videos: Arc<dyn VideoRepository> = Arc::new(store.clone());
    let media_files: Arc<dyn MediaStore> = Arc::new(LibraryFiles::new(library.path()));
    let markers: Arc<dyn MarkerRepository> = Arc::new(store.clone());
    let (shutdown_tx, _) = tokio::sync::watch::channel(false);
    let shutdown = Arc::new(shutdown_tx);
    let preparations = (prepare || downloader.is_some()).then(|| {
        Preparations::start(
            videos.clone(),
            media_files.clone(),
            Arc::new(FakePreparer),
            shutdown.subscribe(),
        )
    });
    let downloads = match (&downloader, &probe, &preparations) {
        (Some(downloader), Some(probe), Some(preparations)) => {
            Some(Downloads::start(DownloadServices {
                videos: videos.clone(),
                markers: markers.clone(),
                probe: probe.clone(),
                store: media_files.clone(),
                downloader: downloader.clone() as Arc<dyn VideoDownloader>,
                preparations: preparations.clone(),
                shutdown: shutdown.subscribe(),
            }))
        }
        _ => None,
    };
    let jobs: Arc<dyn JobRepository> = Arc::new(store.clone());
    let artifacts: Arc<dyn ArtifactRepository> = Arc::new(store.clone());
    let revisions: Arc<dyn NoteRevisionRepository> = Arc::new(store.clone());
    let engine_jobs = engine.map(|engine| {
        EngineJobs::start(
            EngineJobServices {
                videos: videos.clone(),
                jobs: jobs.clone(),
                artifacts: artifacts.clone(),
                revisions: revisions.clone(),
                store: media_files.clone(),
                transcriber: engine.clone() as Arc<dyn Transcriber>,
                analyzer: engine as Arc<dyn Analyzer>,
                shutdown: shutdown.subscribe(),
            },
            "9.9.9".into(),
        )
    });
    let midi = Arc::new(FakeMidi::default());
    let state = AppState {
        system: Arc::new(SystemInfo {
            version: "test".into(),
            library_id: store.library_id().await.unwrap(),
            library_path: None,
            schema_version: store.schema_version().await.unwrap(),
            ffmpeg_version: None,
            ytdlp_version: None,
            engine_version: None,
        }),
        videos,
        states: Arc::new(store.clone()) as Arc<dyn VideoStateRepository>,
        markers,
        comments: Arc::new(store.clone()) as Arc<dyn CommentRepository>,
        jobs,
        artifacts,
        revisions,
        harmonies: Arc::new(store.clone()) as Arc<dyn HarmonyRepository>,
        media_files,
        services: Arc::new(SharedServices::new(ToolServices {
            probe,
            preparations,
            downloads,
            engine_jobs,
            versions: ToolVersions::default(),
        })),
        tools: None,
        engine: segno_api::Engine::unavailable(),
        midi: Arc::new(MidiInputs::new(midi.clone())),
        shutdown,
        db: Some(store.clone()),
    };
    let app = segno_api::router(
        state.clone(),
        SecurityConfig::local(TOKEN, PORT, &["http://tauri.localhost"]),
    );
    Harness {
        app,
        state,
        store,
        library,
        midi,
    }
}

/// Imports work; nothing is prepared, so `/media` keeps serving the original.
async fn harness() -> Harness {
    harness_with(Some(Arc::new(FakeProbe)), false).await
}

fn get(uri: &str) -> axum::http::request::Builder {
    Request::get(uri).header(HOST, format!("127.0.0.1:{PORT}"))
}

fn authorized(builder: axum::http::request::Builder) -> axum::http::request::Builder {
    builder.header(AUTHORIZATION, format!("Bearer {TOKEN}"))
}

fn import(path: &Path) -> Request<Body> {
    authorized(Request::post("/videos/import").header(HOST, format!("127.0.0.1:{PORT}")))
        .header(CONTENT_TYPE, "application/json")
        .body(Body::from(
            json!({ "path": path.to_str().unwrap() }).to_string(),
        ))
        .unwrap()
}

async fn raw(app: &Router, request: Request<Body>) -> (StatusCode, HeaderMap, Bytes) {
    let response = app.clone().oneshot(request).await.unwrap();
    let status = response.status();
    let headers = response.headers().clone();
    let bytes = to_bytes(response.into_body(), usize::MAX).await.unwrap();
    (status, headers, bytes)
}

async fn send(app: &Router, request: Request<Body>) -> (StatusCode, Option<String>, Value) {
    let (status, headers, bytes) = raw(app, request).await;
    let content_type = headers
        .get(CONTENT_TYPE)
        .map(|value| value.to_str().unwrap().to_owned());
    let body = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes).unwrap()
    };
    (status, content_type, body)
}

fn empty(builder: axum::http::request::Builder) -> Request<Body> {
    builder.body(Body::empty()).unwrap()
}

#[tokio::test]
async fn health_needs_no_token() {
    let h = harness().await;
    let (status, _, body) = send(&h.app, empty(get("/health"))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["status"], "ok");
}

#[tokio::test]
async fn protected_routes_reject_missing_tokens_with_a_problem() {
    let h = harness().await;
    let (status, content_type, body) = send(&h.app, empty(get("/system"))).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(content_type.as_deref(), Some("application/problem+json"));
    assert_eq!(body["status"], 401);
}

#[tokio::test]
async fn the_bearer_token_opens_protected_routes() {
    let h = harness().await;
    let (status, _, body) = send(&h.app, empty(authorized(get("/system")))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["version"], "test");
    assert_eq!(body["library_id"].as_str().unwrap().len(), 32);
    assert!(body["schema_version"].as_i64().unwrap() > 0);
}

#[tokio::test]
async fn tools_report_what_is_in_use_and_a_core_without_a_tools_folder_does_not_update_them() {
    let h = harness().await;
    let (status, _, body) = send(&h.app, empty(authorized(get("/tools")))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["managed"], false);
    let names: Vec<&str> = body["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|tool| tool["name"].as_str().unwrap())
        .collect();
    assert_eq!(names, ["ffmpeg", "yt-dlp", "deno", "uv"]);
    assert!(
        body["tools"]
            .as_array()
            .unwrap()
            .iter()
            .all(|tool| tool["state"] == "missing")
    );

    let check = authorized(Request::post("/tools/check").header(HOST, format!("127.0.0.1:{PORT}")));
    let (status, _, body) = send(&h.app, empty(check)).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(body["status"], 503);
}

#[tokio::test]
async fn query_tokens_are_limited_to_get_media_routes_and_rejected_elsewhere() {
    let h = harness().await;
    let file = h.library.path().join("clip.mp4");
    std::fs::write(&file, b"VIDEO").unwrap();
    let (_, _, video) = send(&h.app, import(&file)).await;
    let id = video["id"].as_str().unwrap();

    // Non-media routes and mutating routes must reject `?token=`.
    let (status, _, _) = send(&h.app, empty(get(&format!("/system?token={TOKEN}")))).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, _, _) = send(&h.app, empty(get(&format!("/videos?token={TOKEN}")))).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let del = Request::delete(format!("/videos/{id}?token={TOKEN}"))
        .header(HOST, format!("127.0.0.1:{PORT}"));
    let (status, _, _) = send(&h.app, empty(del)).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let put_sheet = Request::put(format!("/videos/{id}/sheet-music?token={TOKEN}"))
        .header(HOST, format!("127.0.0.1:{PORT}"))
        .header(CONTENT_TYPE, "application/json")
        .body(Body::from(r#"{"path":"x.pdf"}"#))
        .unwrap();
    let (status, _, _) = send(&h.app, put_sheet).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    // Media GET accepts `?token=` and sets `X-Content-Type-Options: nosniff`.
    let (status, headers, _) = raw(
        &h.app,
        empty(get(&format!("/videos/{id}/media?token={TOKEN}"))),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(headers[X_CONTENT_TYPE_OPTIONS], "nosniff");
}

#[tokio::test]
async fn unexpected_hosts_are_rejected() {
    let h = harness().await;
    let request = empty(Request::get("/health").header(HOST, "evil.example"));
    let (status, _, _) = send(&h.app, request).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn videos_are_listed() {
    let h = harness().await;
    let video = Video::new_importing(VideoSource::File, "Clair de lune", None).unwrap();
    h.store.insert(&video).await.unwrap();

    let (status, _, body) = send(&h.app, empty(authorized(get("/videos")))).await;
    assert_eq!(status, StatusCode::OK);
    let videos = body.as_array().unwrap();
    assert_eq!(videos.len(), 1);
    assert_eq!(videos[0]["title"], "Clair de lune");
    assert_eq!(videos[0]["source"], "file");
    assert_eq!(videos[0]["status"], "importing");
    assert_eq!(videos[0]["id"], video.id.to_string());
}

#[tokio::test]
async fn unknown_videos_are_404_problems() {
    let h = harness().await;
    let uri = format!("/videos/{}", uuid::Uuid::now_v7());
    let (status, content_type, _) = send(&h.app, empty(authorized(get(&uri)))).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(content_type.as_deref(), Some("application/problem+json"));
}

#[tokio::test]
async fn imported_videos_can_be_played_with_range_requests() {
    let h = harness().await;
    let file = h.library.path().join("Monk - I'm Confessin'.mp4");
    std::fs::write(&file, b"0123456789").unwrap();

    let (status, _, video) = send(&h.app, import(&file)).await;
    assert_eq!(status, StatusCode::CREATED, "{video}");
    // The song comes from the file name.
    assert_eq!(video["title"], "I'm Confessin'");
    assert_eq!(video["artist"], "Monk");
    assert_eq!(video["status"], "ready");
    assert_eq!(video["fps"], 60.0);
    assert_eq!(video["duration_ms"], 141_154);

    let media = format!(
        "/videos/{}/media?token={TOKEN}",
        video["id"].as_str().unwrap()
    );
    let (status, headers, bytes) = raw(&h.app, empty(get(&media))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(headers[CONTENT_TYPE], "video/mp4");
    assert_eq!(&bytes[..], b"0123456789");

    let (status, headers, bytes) = raw(&h.app, empty(get(&media).header(RANGE, "bytes=2-5"))).await;
    assert_eq!(status, StatusCode::PARTIAL_CONTENT);
    assert_eq!(headers[CONTENT_RANGE], "bytes 2-5/10");
    assert_eq!(&bytes[..], b"2345");
}

#[tokio::test]
async fn media_needs_the_token() {
    let h = harness().await;
    let file = h.library.path().join("clip.mp4");
    std::fs::write(&file, b"x").unwrap();
    let (_, _, video) = send(&h.app, import(&file)).await;
    let media = format!("/videos/{}/media", video["id"].as_str().unwrap());
    let (status, _, _) = send(&h.app, empty(get(&media))).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn importing_a_missing_file_is_a_400_problem() {
    let h = harness().await;
    let (status, content_type, body) = send(&h.app, import(Path::new("C:/nope/missing.mp4"))).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(content_type.as_deref(), Some("application/problem+json"));
    assert!(body["detail"].as_str().unwrap().contains("not a file"));
}

#[tokio::test]
async fn importing_without_ffmpeg_is_a_503_problem() {
    let h = harness_with(None, false).await;
    let file = h.library.path().join("clip.mp4");
    std::fs::write(&file, b"x").unwrap();
    let (status, _, body) = send(&h.app, import(&file)).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    assert!(body["detail"].as_str().unwrap().contains("ffmpeg"));
}

#[tokio::test]
async fn videos_without_media_have_no_media_route() {
    let h = harness().await;
    let video = Video::new_importing(VideoSource::File, "Downloading", None).unwrap();
    h.store.insert(&video).await.unwrap();
    let uri = format!("/videos/{}/media?token={TOKEN}", video.id);
    let (status, _, _) = send(&h.app, empty(get(&uri))).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn imported_videos_are_prepared_in_the_background() {
    let h = harness_with(Some(Arc::new(FakeProbe)), true).await;
    let file = h.library.path().join("clip.mp4");
    std::fs::write(&file, b"ORIGINAL").unwrap();

    let (status, _, video) = send(&h.app, import(&file)).await;
    assert_eq!(status, StatusCode::CREATED);
    let id = video["id"].as_str().unwrap().to_owned();

    let mut prepared = Value::Null;
    for _ in 0..100 {
        let (_, _, current) = send(&h.app, empty(authorized(get(&format!("/videos/{id}"))))).await;
        if current["seek_proxy"] == true && current["preparation"].is_null() {
            prepared = current;
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
    assert_eq!(prepared["has_peaks"], true, "{prepared}");
    assert_eq!(prepared["has_attacks"], true);
    assert_eq!(prepared["thumbnails"]["count"], 142);
    assert_eq!(prepared["thumbnails"]["tile_height"], 90);
    assert!(prepared["preparation_error"].is_null());

    let (status, _, bytes) = raw(
        &h.app,
        empty(get(&format!("/videos/{id}/media?token={TOKEN}"))),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(&bytes[..], b"PROXY", "the player gets the seek proxy");
    let (status, headers, _) = raw(
        &h.app,
        empty(get(&format!("/videos/{id}/thumbnails?token={TOKEN}"))),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(headers[CONTENT_TYPE], "image/jpeg");
    let (status, _, peaks) = send(
        &h.app,
        empty(authorized(get(&format!("/videos/{id}/peaks")))),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(peaks["peaks_per_second"], 100);
    let (status, _, attacks) = send(
        &h.app,
        empty(authorized(get(&format!("/videos/{id}/attacks")))),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(attacks["times"], json!([0.5, 1.25]));
}

#[tokio::test]
async fn unprepared_videos_have_no_navigation_files_yet() {
    let h = harness().await;
    let file = h.library.path().join("clip.mp4");
    std::fs::write(&file, b"x").unwrap();
    let (_, _, video) = send(&h.app, import(&file)).await;
    assert_eq!(video["seek_proxy"], false);
    assert_eq!(video["has_attacks"], false);
    let id = video["id"].as_str().unwrap();
    for route in ["thumbnails", "peaks", "attacks"] {
        let uri = format!("/videos/{id}/{route}?token={TOKEN}");
        let (status, _, _) = send(&h.app, empty(get(&uri))).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{route}");
    }
}

fn json_request(method: &str, uri: &str, body: Value) -> Request<Body> {
    authorized(
        Request::builder()
            .method(method)
            .uri(uri)
            .header(HOST, format!("127.0.0.1:{PORT}")),
    )
    .header(CONTENT_TYPE, "application/json")
    .body(Body::from(body.to_string()))
    .unwrap()
}

async fn stored_video(h: &Harness) -> Video {
    let video = Video::new_importing(VideoSource::File, "Monk", None).unwrap();
    h.store.insert(&video).await.unwrap();
    video
}

#[tokio::test]
async fn a_video_never_opened_has_the_default_state() {
    let h = harness().await;
    let video = stored_video(&h).await;
    let (status, _, body) = send(
        &h.app,
        empty(authorized(get(&format!("/videos/{}/state", video.id)))),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["position_ms"], 0);
    assert_eq!(body["speed"], 1.0);
    assert_eq!(body["step_unit"], "seconds");
    assert_eq!(body["step_seconds"], serde_json::Value::Null);
}

#[tokio::test]
async fn the_state_is_saved_whole_and_validated() {
    let h = harness().await;
    let video = stored_video(&h).await;
    let uri = format!("/videos/{}/state", video.id);
    let state = json!({
        "position_ms": 30_200,
        "speed": 0.75,
        "step_unit": "bar",
        "step_seconds": 1.5,
        "view": { "start_ms": 28_000, "span_ms": 10_000 },
        "beat_grid": { "beats_ms": [500, 1100, 1700], "beats_per_bar": 3, "downbeat": 0 },
        "loop": { "start_ms": 1000, "end_ms": 9000, "enabled": true },
        "practice": { "pre_roll_beats": 2, "count_in": true,
                      "trainer": { "from": 0.6, "step": 0.05, "to": 1.0 } },
        "trim": { "start_ms": 3840, "end_ms": 135_000 },
        "song_start": "019af0c2-5b7e-7c3a-9d41-6f2e8a1b3c4d"
    });
    let (status, _, saved) = send(&h.app, json_request("PUT", &uri, state.clone())).await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    let (_, _, loaded) = send(&h.app, empty(authorized(get(&uri)))).await;
    assert_eq!(loaded, state);

    let mut bad = state.clone();
    bad["loop"]["end_ms"] = json!(500);
    let (status, content_type, problem) = send(&h.app, json_request("PUT", &uri, bad)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(content_type.as_deref(), Some("application/problem+json"));
    assert!(problem["detail"].as_str().unwrap().contains("loop"));

    let mut bad = state.clone();
    bad["step_seconds"] = json!(0);
    let (status, _, problem) = send(&h.app, json_request("PUT", &uri, bad)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(problem["detail"].as_str().unwrap().contains("step"));

    let mut bad = state;
    bad["trim"]["end_ms"] = json!(4000);
    let (status, _, problem) = send(&h.app, json_request("PUT", &uri, bad)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(problem["detail"].as_str().unwrap().contains("trim"));
}

#[tokio::test]
async fn state_of_an_unknown_video_is_404() {
    let h = harness().await;
    let uri = format!("/videos/{}/state", uuid::Uuid::now_v7());
    let (status, _, _) = send(&h.app, empty(authorized(get(&uri)))).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn markers_are_created_listed_changed_and_deleted() {
    let h = harness().await;
    let video = stored_video(&h).await;
    let markers = format!("/videos/{}/markers", video.id);

    let (status, _, chorus) = send(
        &h.app,
        json_request(
            "POST",
            &markers,
            json!({ "kind": "section", "start_ms": 20_000, "end_ms": 45_000, "label": "Chorus" }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{chorus}");
    let (status, _, point) = send(
        &h.app,
        json_request(
            "POST",
            &markers,
            json!({ "kind": "point", "start_ms": 5_000 }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(point["label"], "");

    let (_, _, listed) = send(&h.app, empty(authorized(get(&markers)))).await;
    let starts: Vec<i64> = listed
        .as_array()
        .unwrap()
        .iter()
        .map(|m| m["start_ms"].as_i64().unwrap())
        .collect();
    assert_eq!(starts, [5_000, 20_000]);

    let one = format!("{markers}/{}", chorus["id"].as_str().unwrap());
    let (status, _, changed) = send(
        &h.app,
        json_request(
            "PUT",
            &one,
            json!({ "start_ms": 21_000, "end_ms": 46_000, "label": "Coro", "color": "#22AA88" }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{changed}");
    assert_eq!(changed["label"], "Coro");
    assert_eq!(changed["color"], "#22aa88");
    assert_eq!(changed["kind"], "section");

    let delete = authorized(Request::delete(&one).header(HOST, format!("127.0.0.1:{PORT}")));
    let (status, _, _) = raw(&h.app, empty(delete)).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (_, _, listed) = send(&h.app, empty(authorized(get(&markers)))).await;
    assert_eq!(listed.as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn invalid_markers_are_400_problems() {
    let h = harness().await;
    let video = stored_video(&h).await;
    let markers = format!("/videos/{}/markers", video.id);
    for body in [
        json!({ "kind": "point", "start_ms": 5_000, "end_ms": 6_000 }),
        json!({ "kind": "loop", "start_ms": 5_000 }),
        json!({ "kind": "section", "start_ms": 5_000, "end_ms": 4_000 }),
        json!({ "kind": "point", "start_ms": 5_000, "color": "red" }),
    ] {
        let (status, _, problem) = send(&h.app, json_request("POST", &markers, body)).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{problem}");
    }
}

#[tokio::test]
async fn comments_are_written_rewritten_and_deleted() {
    let h = harness().await;
    let video = stored_video(&h).await;
    let comments = format!("/videos/{}/comments", video.id);

    let (status, _, moment) = send(
        &h.app,
        json_request(
            "POST",
            &comments,
            json!({ "start_ms": 83_500, "body": "  Pedal **here**, see 1:12  " }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{moment}");
    assert_eq!(moment["body"], "Pedal **here**, see 1:12");
    let (status, _, stretch) = send(
        &h.app,
        json_request(
            "POST",
            &comments,
            json!({ "start_ms": 10_000, "end_ms": 20_000, "body": "Left hand alone" }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);

    let (_, _, listed) = send(&h.app, empty(authorized(get(&comments)))).await;
    let starts: Vec<i64> = listed
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["start_ms"].as_i64().unwrap())
        .collect();
    assert_eq!(starts, [10_000, 83_500]);

    let one = format!("{comments}/{}", stretch["id"].as_str().unwrap());
    let (status, _, changed) = send(
        &h.app,
        json_request(
            "PUT",
            &one,
            json!({ "start_ms": 12_000, "body": "Both hands" }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{changed}");
    assert!(changed["end_ms"].is_null());

    let (status, _, problem) = send(
        &h.app,
        json_request("PUT", &one, json!({ "start_ms": 12_000, "body": "   " })),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{problem}");

    let delete = authorized(Request::delete(&one).header(HOST, format!("127.0.0.1:{PORT}")));
    let (status, _, _) = raw(&h.app, empty(delete)).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (_, _, listed) = send(&h.app, empty(authorized(get(&comments)))).await;
    assert_eq!(listed.as_array().unwrap().len(), 1);
}

/// Polls a video until `done` holds (the background workers are asynchronous).
async fn wait_for(app: &Router, id: &str, done: impl Fn(&Value) -> bool) -> Value {
    let mut current = Value::Null;
    for _ in 0..200 {
        let (_, _, video) = send(app, empty(authorized(get(&format!("/videos/{id}"))))).await;
        current = video;
        if done(&current) {
            return current;
        }
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    panic!("never happened: {current}");
}

fn download_request(url: &str) -> Request<Body> {
    json_request("POST", "/videos/download", json!({ "url": url }))
}

const MONK: &str = "https://www.youtube.com/watch?v=7A12z9S4F8U&list=RD7A12z9S4F8U";

#[tokio::test]
async fn youtube_videos_download_with_their_chapters_then_get_prepared() {
    let downloader = Arc::new(FakeDownloader::default());
    let h = harness_full(Some(Arc::new(FakeProbe)), true, Some(downloader)).await;

    let (status, _, video) = send(&h.app, download_request(MONK)).await;
    assert_eq!(status, StatusCode::CREATED, "{video}");
    assert_eq!(video["source"], "youtube");
    assert_eq!(
        video["source_url"],
        "https://www.youtube.com/watch?v=7A12z9S4F8U"
    );
    let id = video["id"].as_str().unwrap().to_owned();

    let ready = wait_for(&h.app, &id, |v| {
        v["status"] == "ready" && v["download"].is_null()
    })
    .await;
    assert_eq!(ready["title"], "I'm Confessin'");
    assert_eq!(ready["artist"], "Monk");
    assert_eq!(ready["channel"], "itsRemco");
    let prepared = wait_for(&h.app, &id, |v| v["seek_proxy"] == true).await;
    assert!(prepared["import_error"].is_null());

    let (_, _, markers) = send(
        &h.app,
        empty(authorized(get(&format!("/videos/{id}/markers")))),
    )
    .await;
    let labels: Vec<&str> = markers
        .as_array()
        .unwrap()
        .iter()
        .map(|m| m["label"].as_str().unwrap())
        .collect();
    assert_eq!(labels, ["Theme", "Solo"]);

    // The same video again (another kind of link) is the one already there.
    let (status, _, again) = send(&h.app, download_request("https://youtu.be/7A12z9S4F8U")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(again["id"], id.as_str());
}

#[tokio::test]
async fn failed_downloads_say_why_and_can_be_retried() {
    let downloader = Arc::new(FakeDownloader {
        fail: true,
        ..FakeDownloader::default()
    });
    let h = harness_full(Some(Arc::new(FakeProbe)), true, Some(downloader)).await;
    let (_, _, video) = send(&h.app, download_request(MONK)).await;
    let id = video["id"].as_str().unwrap().to_owned();

    let failed = wait_for(&h.app, &id, |v| v["status"] == "failed").await;
    assert!(
        failed["import_error"]
            .as_str()
            .unwrap()
            .contains("Video unavailable")
    );

    let retry = json_request("POST", &format!("/videos/{id}/retry"), json!({}));
    let (status, _, retried) = send(&h.app, retry).await;
    assert_eq!(status, StatusCode::OK, "{retried}");
    assert!(retried["import_error"].is_null());
    wait_for(&h.app, &id, |v| v["status"] == "failed").await;
}

#[tokio::test]
async fn deleting_a_downloading_video_stops_its_download() {
    let downloader = Arc::new(FakeDownloader {
        hold: true,
        ..FakeDownloader::default()
    });
    let h = harness_full(Some(Arc::new(FakeProbe)), true, Some(downloader.clone())).await;
    let (_, _, video) = send(&h.app, download_request(MONK)).await;
    let id = video["id"].as_str().unwrap().to_owned();
    let downloading = wait_for(&h.app, &id, |v| v["download"]["stage"] == "downloading").await;
    assert!(downloading["download"]["progress"].as_f64().unwrap() > 0.05);

    let delete = authorized(
        Request::delete(format!("/videos/{id}")).header(HOST, format!("127.0.0.1:{PORT}")),
    );
    let (status, _, _) = raw(&h.app, empty(delete)).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    downloader.release.notify_waiters();
    let (status, _, _) = send(&h.app, empty(authorized(get(&format!("/videos/{id}"))))).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (_, _, videos) = send(&h.app, empty(authorized(get("/videos")))).await;
    assert_eq!(videos.as_array().unwrap().len(), 0);
}

#[tokio::test]
async fn bad_youtube_addresses_and_missing_ytdlp_are_problems() {
    let h = harness_full(
        Some(Arc::new(FakeProbe)),
        true,
        Some(Arc::new(FakeDownloader::default())),
    )
    .await;
    let (status, _, problem) = send(&h.app, download_request("https://vimeo.com/123")).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{problem}");

    let without = harness().await;
    let (status, _, problem) = send(&without.app, download_request(MONK)).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    assert!(problem["detail"].as_str().unwrap().contains("yt-dlp"));
}

#[tokio::test]
async fn videos_are_renamed_tagged_and_show_how_far_they_were_studied() {
    let h = harness().await;
    let video = stored_video(&h).await;
    let uri = format!("/videos/{}", video.id);

    let (status, _, edited) = send(
        &h.app,
        json_request(
            "PATCH",
            &uri,
            json!({
                "title": " Monk ballad ",
                "artist": " Thelonious Monk ",
                "year": 1965,
                "movement": " Jazz ",
                "style": "Stride",
                "tags": ["Jazz", " jazz ", "To learn"]
            }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{edited}");
    assert_eq!(edited["title"], "Monk ballad");
    assert_eq!(edited["artist"], "Thelonious Monk");
    assert_eq!(edited["year"], 1965);
    assert_eq!(
        (&edited["movement"], &edited["style"]),
        (&json!("Jazz"), &json!("Stride"))
    );
    assert_eq!(edited["tags"], json!(["Jazz", "To learn"]));

    // Left out, a field stays; null clears it.
    let (_, _, cleared) = send(
        &h.app,
        json_request("PATCH", &uri, json!({ "year": null, "style": null })),
    )
    .await;
    assert_eq!(
        (&cleared["artist"], &cleared["year"]),
        (&json!("Thelonious Monk"), &json!(null))
    );
    assert_eq!(
        (&cleared["movement"], &cleared["style"]),
        (&json!("Jazz"), &json!(null))
    );
    assert!(edited["position_ms"].is_null());

    assert!(edited["trim"].is_null());

    let state = json!({
        "position_ms": 61_500, "speed": 1.0, "step_unit": "seconds",
        "practice": { "pre_roll_beats": 0, "count_in": false },
        "trim": { "start_ms": 3840, "end_ms": 20_000 }
    });
    send(&h.app, json_request("PUT", &format!("{uri}/state"), state)).await;
    let (_, _, listed) = send(&h.app, empty(authorized(get("/videos")))).await;
    assert_eq!(listed[0]["position_ms"], 61_500);
    assert!(listed[0]["studied_at"].is_string());
    // The library shows the trimmed length.
    assert_eq!(
        listed[0]["trim"],
        json!({ "start_ms": 3840, "end_ms": 20_000 })
    );
    assert_eq!(listed[0]["tags"], json!(["Jazz", "To learn"]));

    let (status, _, _) = send(
        &h.app,
        json_request("PATCH", &uri, json!({ "title": "  " })),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _, _) = send(&h.app, json_request("PATCH", &uri, json!({ "year": 0 }))).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn songs_get_their_keys_and_their_sheet_music() {
    let h = harness().await;
    let file = h.library.path().join("clip.mp4");
    std::fs::write(&file, b"x").unwrap();
    let (_, _, video) = send(&h.app, import(&file)).await;
    let id = video["id"].as_str().unwrap();
    let uri = format!("/videos/{id}");
    assert_eq!(
        (
            &video["key"],
            &video["other_keys"],
            &video["has_sheet_music"]
        ),
        (&json!(null), &json!([]), &json!(false))
    );

    let (status, _, edited) = send(
        &h.app,
        json_request(
            "PATCH",
            &uri,
            json!({ "key": "e♭ major", "other_keys": ["C minor", "Eb major", "ab MAJOR"] }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{edited}");
    assert_eq!(edited["key"], "Eb major");
    assert_eq!(edited["other_keys"], json!(["C minor", "Ab major"]));
    let (status, _, problem) = send(
        &h.app,
        json_request("PATCH", &uri, json!({ "key": "C dorian" })),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{problem}");

    let sheet_music = format!("{uri}/sheet-music");
    let (status, _, _) = send(&h.app, empty(get(&format!("{sheet_music}?token={TOKEN}")))).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let not_pdf = h.library.path().join("score.html");
    std::fs::write(&not_pdf, b"<html>").unwrap();
    let (status, _, _) = send(
        &h.app,
        json_request(
            "PUT",
            &sheet_music,
            json!({ "path": not_pdf.to_str().unwrap() }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let pdf = h.library.path().join("Nocturne.pdf");
    std::fs::write(&pdf, b"%PDF-1.4 a score").unwrap();
    let (status, _, attached) = send(
        &h.app,
        json_request(
            "PUT",
            &sheet_music,
            json!({ "path": pdf.to_str().unwrap(), "source_url": "https://www.mutopiaproject.org/" }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{attached}");
    assert_eq!(attached["has_sheet_music"], true);
    assert_eq!(
        attached["sheet_music_source"],
        "https://www.mutopiaproject.org/"
    );
    let (status, headers, bytes) =
        raw(&h.app, empty(get(&format!("{sheet_music}?token={TOKEN}")))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(headers[CONTENT_TYPE], "application/pdf");
    assert_eq!(headers[X_CONTENT_TYPE_OPTIONS], "nosniff");
    assert_eq!(&bytes[..], b"%PDF-1.4 a score");
    let (status, _, _) = send(&h.app, empty(get(&sheet_music))).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    let delete =
        authorized(Request::delete(&sheet_music).header(HOST, format!("127.0.0.1:{PORT}")));
    let (status, _, removed) = send(&h.app, empty(delete)).await;
    assert_eq!(status, StatusCode::OK, "{removed}");
    assert_eq!(
        (&removed["has_sheet_music"], &removed["sheet_music_source"]),
        (&json!(false), &json!(null))
    );
    assert!(
        !h.library
            .path()
            .join("media")
            .join(id)
            .join("sheet-music.pdf")
            .exists()
    );
}

#[tokio::test]
async fn songs_get_their_harmonic_analysis_by_hand() {
    let h = harness().await;
    let file = h.library.path().join("clip.mp4");
    std::fs::write(&file, b"x").unwrap();
    let (_, _, video) = send(&h.app, import(&file)).await;
    let id = video["id"].as_str().unwrap();
    assert_eq!(video["has_harmony"], false);
    let harmony = format!("/videos/{id}/harmony");
    let (status, _, _) = send(&h.app, empty(authorized(get(&harmony)))).await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    let section = |chords: Value| {
        json!({
            "label": "A", "first_bar": 1, "last_bar": 4, "key": "a minor", "page": 1,
            "summary": "Pregunta y respuesta.", "chords": chords,
            "cadences": [{ "bar": 4, "kind": "perfect_authentic" }],
            "modulations": [],
            "non_chord_tones": [{ "bar": 2, "beat": 2, "kind": "suspension", "pitch": "D",
                "voice": "soprano", "note": "4–3" }],
            "voice_leading": [{ "bar": 3, "kind": "leading_tone", "note": "G# sube a A." }]
        })
    };
    let analysis = |chords: Value| {
        json!({
            "summary": "  Una frase en la menor.  ",
            "time_signature": "3/8",
            "sources": [{ "title": "Partitura", "url": "https://www.mutopiaproject.org/" }],
            "sections": [section(chords)],
            "updated_at": "2000-01-01T00:00:00Z"
        })
    };
    let (status, _, problem) = send(
        &h.app,
        json_request(
            "PUT",
            &harmony,
            analysis(json!([
                { "bar": 2, "beat": 1, "symbol": "E7", "numeral": "V7" },
                { "bar": 1, "beat": 1, "symbol": "Am", "numeral": "i" }
            ])),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{problem}");

    let chords = json!([
        { "bar": 1, "beat": 1, "symbol": "Am", "numeral": "i", "function": "tonic" },
        { "bar": 2, "beat": 1, "symbol": "E7/G#", "numeral": "V65", "function": "dominant",
            "note": "Dominante con la sensible en el bajo." },
        { "bar": 4, "beat": 1, "symbol": "Am", "numeral": "i", "function": "tonic" }
    ]);
    let (status, _, saved) = send(&h.app, json_request("PUT", &harmony, analysis(chords))).await;
    assert_eq!(status, StatusCode::OK, "{saved}");
    assert_eq!(saved["summary"], "Una frase en la menor.");
    assert_eq!(saved["sections"][0]["key"], "A minor");
    assert_ne!(saved["updated_at"], "2000-01-01T00:00:00Z");
    let (status, _, loaded) = send(&h.app, empty(authorized(get(&harmony)))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(loaded, saved);
    assert_eq!(
        loaded["sections"][0]["non_chord_tones"][0]["kind"],
        "suspension"
    );
    let (_, _, listed) = send(&h.app, empty(authorized(get("/videos")))).await;
    assert_eq!(listed[0]["has_harmony"], true);

    let delete = || authorized(Request::delete(&harmony).header(HOST, format!("127.0.0.1:{PORT}")));
    let (status, _, _) = raw(&h.app, empty(delete())).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (status, _, _) = raw(&h.app, empty(delete())).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (_, _, video) = send(&h.app, empty(authorized(get(&format!("/videos/{id}"))))).await;
    assert_eq!(video["has_harmony"], false);
}

#[tokio::test]
async fn deleted_videos_take_their_media_with_them() {
    let h = harness().await;
    let file = h.library.path().join("clip.mp4");
    std::fs::write(&file, b"ORIGINAL").unwrap();
    let (_, _, video) = send(&h.app, import(&file)).await;
    let id = video["id"].as_str().unwrap();
    assert!(h.library.path().join("media").join(id).exists());

    let delete = authorized(
        Request::delete(format!("/videos/{id}")).header(HOST, format!("127.0.0.1:{PORT}")),
    );
    let (status, _, _) = raw(&h.app, empty(delete)).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert!(!h.library.path().join("media").join(id).exists());
    let delete_again = authorized(
        Request::delete(format!("/videos/{id}")).header(HOST, format!("127.0.0.1:{PORT}")),
    );
    let (status, _, _) = raw(&h.app, empty(delete_again)).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[test]
fn the_openapi_document_describes_every_route() {
    let doc = serde_json::to_value(segno_api::openapi()).unwrap();
    let paths = doc["paths"].as_object().unwrap();
    for path in [
        "/health",
        "/system",
        "/videos",
        "/videos/{id}",
        "/videos/import",
        "/videos/{id}/media",
        "/videos/{id}/thumbnails",
        "/videos/{id}/peaks",
        "/videos/{id}/attacks",
        "/videos/{id}/sheet-music",
        "/videos/{id}/harmony",
        "/videos/{id}/state",
        "/videos/{id}/markers",
        "/videos/{id}/markers/{marker_id}",
        "/videos/{id}/comments",
        "/videos/{id}/comments/{comment_id}",
        "/videos/download",
        "/videos/{id}/retry",
        "/videos/{id}/pipelines",
        "/videos/{id}/notes",
        "/videos/{id}/pedals",
        "/videos/{id}/analysis",
        "/midi/input",
        "/tools",
        "/tools/check",
    ] {
        assert!(paths.contains_key(path), "missing {path}");
    }
    assert!(doc["components"]["securitySchemes"]["token"].is_object());
}

#[tokio::test]
async fn the_midi_socket_relays_the_inputs_and_what_they_play() {
    let h = harness().await;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(segno_api::serve(
        listener,
        h.state.clone(),
        SecurityConfig::local(TOKEN, port, &[]),
    ));
    let url = format!("ws://127.0.0.1:{port}/midi/input");

    let refused = tokio_tungstenite::connect_async(url.as_str()).await;
    assert!(
        matches!(&refused, Err(tokio_tungstenite::tungstenite::Error::Http(response)) if response.status() == 401),
        "{refused:?}"
    );

    let (mut socket, _) = tokio_tungstenite::connect_async(format!("{url}?token={TOKEN}"))
        .await
        .unwrap();
    let mut receive = async || loop {
        let message = tokio::time::timeout(Duration::from_secs(5), socket.next())
            .await
            .expect("a message")
            .unwrap()
            .unwrap();
        if let tokio_tungstenite::tungstenite::Message::Text(text) = message {
            return serde_json::from_str::<Value>(&text).unwrap();
        }
    };
    // Its first message may tell of no input yet: the keyboard opens just after.
    let mut inputs = receive().await;
    if inputs["names"] == json!([]) {
        inputs = receive().await;
    }
    assert_eq!(
        inputs,
        json!({"type": "inputs", "names": ["Test keyboard"]})
    );

    h.midi.play(&[0x90, 21, 100]);
    assert_eq!(
        receive().await,
        json!({"type": "message", "input": "Test keyboard", "data": [0x90, 21, 100]})
    );
}

/// Imports a video for transcription tests; its id.
async fn imported_video(h: &Harness) -> String {
    let file = h.library.path().join("Passwonky.mp4");
    std::fs::write(&file, b"VIDEO").unwrap();
    let (status, _, video) = send(&h.app, import(&file)).await;
    assert_eq!(status, StatusCode::CREATED, "{video}");
    video["id"].as_str().unwrap().to_owned()
}

fn start_transcription(video: &str) -> Request<Body> {
    json_request(
        "POST",
        &format!("/videos/{video}/pipelines"),
        json!({ "pipeline": "transcription" }),
    )
}

fn start_analysis(video: &str) -> Request<Body> {
    json_request(
        "POST",
        &format!("/videos/{video}/pipelines"),
        json!({ "pipeline": "analysis" }),
    )
}

/// Polls a job until it has `status`; the job.
async fn job_reaching(h: &Harness, job: &str, status: &str) -> Value {
    let mut last = Value::Null;
    for _ in 0..200 {
        let (_, _, current) = send(&h.app, empty(authorized(get(&format!("/jobs/{job}"))))).await;
        if current["status"] == status {
            return current;
        }
        last = current;
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    panic!("the job never reached {status}: {last}");
}

#[tokio::test]
async fn transcribing_makes_notes_that_the_api_serves() {
    let h = harness_with_engine(Arc::new(FakeEngine::default())).await;
    let video = imported_video(&h).await;

    let (status, _, job) = send(&h.app, start_transcription(&video)).await;
    assert_eq!(status, StatusCode::ACCEPTED, "{job}");
    assert_eq!(job["kind"], "transcription");
    let id = job["id"].as_str().unwrap();
    let done = job_reaching(&h, id, "done").await;
    assert_eq!(done["progress"], 1.0);
    assert!(done["finished_at"].is_string());

    let (status, _, notes) = send(
        &h.app,
        empty(authorized(get(&format!("/videos/{video}/notes")))),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{notes}");
    assert_eq!(notes["revision"]["number"], 1);
    assert_eq!(notes["revision"]["author"], "auto");
    assert_eq!(notes["revision"]["producer"], "segno-engine 9.9.9");
    assert_eq!(notes["keys"], json!({"lowest": 21, "highest": 108}));
    assert_eq!(notes["notes"].as_array().unwrap().len(), 2);
    assert_eq!(notes["notes"][0]["hand"], "L");

    let (_, _, listed) = send(&h.app, empty(authorized(get("/videos")))).await;
    assert_eq!(listed[0]["notes_revision"], 1);
    assert_eq!(listed[0]["transcription"]["status"], "done");
    let (_, _, jobs) = send(
        &h.app,
        empty(authorized(get(&format!("/videos/{video}/jobs")))),
    )
    .await;
    assert_eq!(jobs.as_array().unwrap().len(), 1);

    let (status, headers, midi) = raw(
        &h.app,
        empty(get(&format!("/videos/{video}/notes/midi?token={TOKEN}"))),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(headers[CONTENT_TYPE], "audio/midi");
    let disposition = headers["content-disposition"].to_str().unwrap();
    assert!(disposition.contains("Passwonky.mid"), "{disposition}");
    assert!(midi.starts_with(b"MThd"));
    assert!(
        midi.windows(3).any(|event| event == [0xB0, 64, 127]),
        "the sustain pedal goes down in the MIDI file"
    );
    let (status, _, pedals) = send(
        &h.app,
        empty(authorized(get(&format!("/videos/{video}/pedals")))),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        pedals,
        json!({"pedals": [{"pedal": "sustain", "onset": 0.4, "offset": 1.6}]})
    );

    // A second transcription makes the next revision.
    let (_, _, again) = send(&h.app, start_transcription(&video)).await;
    job_reaching(&h, again["id"].as_str().unwrap(), "done").await;
    let (_, _, notes) = send(
        &h.app,
        empty(authorized(get(&format!("/videos/{video}/notes")))),
    )
    .await;
    assert_eq!(notes["revision"]["number"], 2);
    let (status, _, first) = send(
        &h.app,
        empty(authorized(get(&format!(
            "/videos/{video}/notes?revision=1"
        )))),
    )
    .await;
    assert_eq!(
        (status, &first["revision"]["number"]),
        (StatusCode::OK, &json!(1))
    );
}

#[tokio::test]
async fn analyzing_finds_a_grid_and_sections_that_the_api_serves() {
    let h = harness_with_engine(Arc::new(FakeEngine::default())).await;
    let video = imported_video(&h).await;
    let analysis_uri = format!("/videos/{video}/analysis");
    let (status, _, _) = send(&h.app, empty(authorized(get(&analysis_uri)))).await;
    assert_eq!(status, StatusCode::NOT_FOUND, "not analyzed yet");
    let (status, _, pedals) = send(
        &h.app,
        empty(authorized(get(&format!("/videos/{video}/pedals")))),
    )
    .await;
    assert_eq!((status, pedals), (StatusCode::OK, json!({"pedals": []})));

    let (status, _, job) = send(&h.app, start_analysis(&video)).await;
    assert_eq!(status, StatusCode::ACCEPTED, "{job}");
    assert_eq!(job["kind"], "analysis");
    let id = job["id"].as_str().unwrap();
    // One analysis at a time, but a transcription may run beside it.
    let (status, _, _) = send(&h.app, start_analysis(&video)).await;
    assert!(
        status == StatusCode::CONFLICT || status == StatusCode::ACCEPTED,
        "{status}"
    );
    job_reaching(&h, id, "done").await;

    let (status, _, analysis) = send(&h.app, empty(authorized(get(&analysis_uri)))).await;
    assert_eq!(status, StatusCode::OK, "{analysis}");
    assert_eq!(analysis["grid"]["beats_per_bar"], 4);
    assert_eq!(analysis["grid"]["downbeat"], 1);
    let beats = analysis["grid"]["beats_ms"].as_array().unwrap();
    assert_eq!((beats.len(), &beats[1]), (17, &json!(500)));
    assert_eq!(analysis["downbeats_ms"], json!([500, 2500, 4500, 6500]));
    assert_eq!(
        analysis["sections"],
        json!([{"start_ms": 500, "end_ms": 4500, "label": "A"},
               {"start_ms": 4500, "end_ms": 8000, "label": "B"}])
    );
    let (_, _, listed) = send(&h.app, empty(authorized(get(&format!("/videos/{video}"))))).await;
    assert_eq!(listed["analysis"]["status"], "done");
    assert!(listed["transcription"].is_null());
    assert!(
        listed["notes_revision"].is_null(),
        "analyzing makes no notes"
    );
}

#[tokio::test]
async fn a_failed_analysis_says_why() {
    let engine = Arc::new(FakeEngine {
        fail: Some(JobError::new(
            JobErrorCode::NoSound,
            "the video has no sound",
        )),
        ..FakeEngine::default()
    });
    let h = harness_with_engine(engine).await;
    let video = imported_video(&h).await;
    let (_, _, job) = send(&h.app, start_analysis(&video)).await;
    let failed = job_reaching(&h, job["id"].as_str().unwrap(), "failed").await;
    assert_eq!(failed["error"]["code"], "no_sound");
    let (_, _, listed) = send(&h.app, empty(authorized(get(&format!("/videos/{video}"))))).await;
    assert_eq!(listed["analysis"]["status"], "failed");
    let (status, _, _) = send(
        &h.app,
        empty(authorized(get(&format!("/videos/{video}/analysis")))),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn the_users_corrections_are_saved_as_new_revisions() {
    let h = harness_with_engine(Arc::new(FakeEngine::default())).await;
    let video = imported_video(&h).await;
    let (_, _, job) = send(&h.app, start_transcription(&video)).await;
    job_reaching(&h, job["id"].as_str().unwrap(), "done").await;
    let notes_uri = format!("/videos/{video}/notes");
    let (_, _, transcribed) = send(&h.app, empty(authorized(get(&notes_uri)))).await;

    // The first note moved up a tone and confirmed, the second deleted, one added.
    let mut moved = transcribed["notes"][0].clone();
    moved["pitch"] = json!(moved["pitch"].as_u64().unwrap() + 2);
    moved["confidence"] = json!(1.0);
    moved["sources"] = json!(["vision", "user"]);
    let added = json!({"id": "n_0100", "pitch": 72, "onset": 0.1, "offset": 0.4,
        "velocity": 90, "hand": "R", "track": null, "confidence": 1.0, "sources": ["user"]});
    let edit = |parent: Value| json!({"parent": parent, "notes": [moved.clone(), added.clone()]});

    let (status, _, saved) = send(&h.app, json_request("POST", &notes_uri, edit(json!(1)))).await;
    assert_eq!(status, StatusCode::CREATED, "{saved}");
    assert_eq!(saved["revision"]["number"], 2);
    assert_eq!(saved["revision"]["author"], "user");
    assert_eq!(saved["revision"]["producer"], "user");
    assert_eq!(saved["keys"], transcribed["keys"], "the keyboard is kept");
    assert_eq!(saved["notes"][0]["id"], "n_0100", "in order");
    assert_eq!(saved["notes"][1]["sources"], json!(["vision", "user"]));

    let (_, _, newest) = send(&h.app, empty(authorized(get(&notes_uri)))).await;
    assert_eq!(newest, saved);
    let (_, _, listed) = send(&h.app, empty(authorized(get(&format!("/videos/{video}"))))).await;
    assert_eq!(listed["notes_revision"], 2);
    let (status, _, revisions) = send(
        &h.app,
        empty(authorized(get(&format!("{notes_uri}/revisions")))),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let summary: Vec<(Value, Value)> = revisions
        .as_array()
        .unwrap()
        .iter()
        .map(|revision| (revision["number"].clone(), revision["author"].clone()))
        .collect();
    assert_eq!(
        summary,
        [(json!(2), json!("user")), (json!(1), json!("auto"))]
    );
    let (_, _, midi) = raw(
        &h.app,
        empty(get(&format!("{notes_uri}/midi?token={TOKEN}"))),
    )
    .await;
    assert!(midi.starts_with(b"MThd"));

    // Saved again from revision 1: revision 2 is newer.
    let (status, _, problem) = send(&h.app, json_request("POST", &notes_uri, edit(json!(1)))).await;
    assert_eq!(status, StatusCode::CONFLICT, "{problem}");
    let mut twice = edit(json!(2));
    twice["notes"][1]["id"] = moved["id"].clone();
    let (status, _, problem) = send(&h.app, json_request("POST", &notes_uri, twice)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(problem["detail"].as_str().unwrap().contains("twice"));
    let (status, _, _) = send(
        &h.app,
        json_request(
            "POST",
            "/videos/00000000-0000-7000-8000-000000000000/notes",
            edit(json!(null)),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn without_an_engine_transcribing_is_unavailable() {
    let h = harness().await;
    let video = imported_video(&h).await;
    let (status, _, problem) = send(&h.app, start_transcription(&video)).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    assert!(problem["detail"].as_str().unwrap().contains("engine"));
    let (status, _, _) = send(
        &h.app,
        empty(authorized(get(&format!("/videos/{video}/notes")))),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "no notes yet");

    // Nor can this core install it.
    let (status, _, engine) = send(&h.app, empty(authorized(get("/engine")))).await;
    assert_eq!(
        (status, &engine["state"]),
        (StatusCode::OK, &json!("unavailable"))
    );
    let install =
        authorized(Request::post("/engine/install").header(HOST, format!("127.0.0.1:{PORT}")));
    let (status, _, _) = send(&h.app, empty(install)).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn a_running_transcription_can_be_cancelled_and_only_one_runs_per_video() {
    let engine = Arc::new(FakeEngine {
        hold: true,
        ..FakeEngine::default()
    });
    let h = harness_with_engine(engine.clone()).await;
    let video = imported_video(&h).await;
    let (_, _, job) = send(&h.app, start_transcription(&video)).await;
    let id = job["id"].as_str().unwrap();
    let running = job_reaching(&h, id, "running").await;
    for _ in 0..100 {
        let (_, _, current) = send(&h.app, empty(authorized(get(&format!("/jobs/{id}"))))).await;
        if current["stage"] == "frames" {
            assert_eq!(current["progress"], 0.5);
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    assert_eq!(running["status"], "running");

    let (status, _, problem) = send(&h.app, start_transcription(&video)).await;
    assert_eq!(status, StatusCode::CONFLICT, "{problem}");

    let cancel = authorized(
        Request::delete(format!("/jobs/{id}")).header(HOST, format!("127.0.0.1:{PORT}")),
    );
    let (status, _, _) = send(&h.app, empty(cancel)).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let cancelled = job_reaching(&h, id, "cancelled").await;
    assert!(cancelled["error"].is_null());
    let job_dir = h.library.path().join("artifacts").join(&video).join(id);
    assert!(!job_dir.exists(), "nothing of the run is kept");

    let again = authorized(
        Request::delete(format!("/jobs/{id}")).header(HOST, format!("127.0.0.1:{PORT}")),
    );
    let (status, _, _) = send(&h.app, empty(again)).await;
    assert_eq!(status, StatusCode::CONFLICT);
}

#[tokio::test]
async fn a_failed_transcription_says_why() {
    let engine = Arc::new(FakeEngine {
        fail: Some(JobError::new(
            JobErrorCode::NoKeyboard,
            "no rows of white keys with black keys above them",
        )),
        ..FakeEngine::default()
    });
    let h = harness_with_engine(engine).await;
    let video = imported_video(&h).await;
    let (_, _, job) = send(&h.app, start_transcription(&video)).await;
    let failed = job_reaching(&h, job["id"].as_str().unwrap(), "failed").await;
    assert_eq!(failed["error"]["code"], "no_keyboard");
    let (_, _, listed) = send(&h.app, empty(authorized(get(&format!("/videos/{video}"))))).await;
    assert_eq!(listed["transcription"]["status"], "failed");
    assert!(listed["notes_revision"].is_null());
}

#[tokio::test]
async fn deleting_a_video_stops_its_transcription_and_removes_its_notes() {
    let engine = Arc::new(FakeEngine {
        hold: true,
        ..FakeEngine::default()
    });
    let h = harness_with_engine(engine).await;
    let video = imported_video(&h).await;
    let (_, _, job) = send(&h.app, start_transcription(&video)).await;
    let id = job["id"].as_str().unwrap();
    job_reaching(&h, id, "running").await;

    let delete = authorized(
        Request::delete(format!("/videos/{video}")).header(HOST, format!("127.0.0.1:{PORT}")),
    );
    let (status, _, _) = send(&h.app, empty(delete)).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    job_reaching(&h, id, "cancelled").await;
    assert!(!h.library.path().join("artifacts").join(&video).exists());
}

#[tokio::test]
async fn midi_websocket_checks_origin_header_against_allowed_origins() {
    use tokio_tungstenite::tungstenite::client::IntoClientRequest;

    let h = harness().await;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(segno_api::serve(
        listener,
        h.state.clone(),
        SecurityConfig::local(TOKEN, port, &["http://tauri.localhost"]),
    ));
    let url = format!("ws://127.0.0.1:{port}/midi/input?token={TOKEN}");

    let mut evil = url.as_str().into_client_request().unwrap();
    evil.headers_mut()
        .insert(ORIGIN, "https://evil.example".parse().unwrap());
    let refused = tokio_tungstenite::connect_async(evil).await;
    assert!(
        matches!(&refused, Err(tokio_tungstenite::tungstenite::Error::Http(response)) if response.status() == 403),
        "{refused:?}"
    );

    let mut allowed = url.as_str().into_client_request().unwrap();
    allowed
        .headers_mut()
        .insert(ORIGIN, "http://tauri.localhost".parse().unwrap());
    let (mut socket, _) = tokio_tungstenite::connect_async(allowed).await.unwrap();
    let _ = socket.close(None).await;
    h.state.signal_shutdown();
}

#[tokio::test]
async fn markers_and_comments_of_deleted_videos_return_404_on_put_and_delete() {
    let h = harness().await;
    let video = stored_video(&h).await;
    let markers = format!("/videos/{}/markers", video.id);
    let (_, _, marker) = send(
        &h.app,
        json_request(
            "POST",
            &markers,
            json!({ "kind": "point", "start_ms": 1_000 }),
        ),
    )
    .await;
    let marker_uri = format!("{markers}/{}", marker["id"].as_str().unwrap());

    let comments = format!("/videos/{}/comments", video.id);
    let (_, _, comment) = send(
        &h.app,
        json_request(
            "POST",
            &comments,
            json!({ "start_ms": 1_000, "body": "note" }),
        ),
    )
    .await;
    let comment_uri = format!("{comments}/{}", comment["id"].as_str().unwrap());

    let del_video = authorized(
        Request::delete(format!("/videos/{}", video.id)).header(HOST, format!("127.0.0.1:{PORT}")),
    );
    let (status, _, _) = raw(&h.app, empty(del_video)).await;
    assert_eq!(status, StatusCode::NO_CONTENT);

    let (status, _, _) = send(
        &h.app,
        json_request("PUT", &marker_uri, json!({ "start_ms": 2_000 })),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let del_marker =
        authorized(Request::delete(&marker_uri).header(HOST, format!("127.0.0.1:{PORT}")));
    let (status, _, _) = raw(&h.app, empty(del_marker)).await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    let (status, _, _) = send(
        &h.app,
        json_request(
            "PUT",
            &comment_uri,
            json!({ "start_ms": 2_000, "body": "edited" }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let del_comment =
        authorized(Request::delete(&comment_uri).header(HOST, format!("127.0.0.1:{PORT}")));
    let (status, _, _) = raw(&h.app, empty(del_comment)).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn deleting_a_video_cancels_running_preparation_and_awaits_teardown() {
    use std::sync::atomic::{AtomicBool, Ordering};

    struct HoldingPreparer {
        started: tokio::sync::Notify,
        dropped: Arc<AtomicBool>,
    }

    struct DropFlag(Arc<AtomicBool>);
    impl Drop for DropFlag {
        fn drop(&mut self) {
            self.0.store(true, Ordering::SeqCst);
        }
    }

    #[async_trait]
    impl MediaPreparer for HoldingPreparer {
        async fn make_peaks(&self, _: &Path, _: &Path) -> segno_domain::Result<()> {
            let _flag = DropFlag(self.dropped.clone());
            self.started.notify_one();
            std::future::pending::<()>().await;
            Ok(())
        }
        async fn make_attacks(&self, _: &Path, _: &Path) -> segno_domain::Result<()> {
            Ok(())
        }
        async fn make_seek_proxy(
            &self,
            _: &Path,
            _: &Path,
            _: PreparationInput,
            _: &(dyn Fn(f64) + Send + Sync),
        ) -> segno_domain::Result<()> {
            Ok(())
        }
        async fn make_thumbnails(
            &self,
            _: &Path,
            _: &Path,
            _: ThumbnailSprite,
        ) -> segno_domain::Result<()> {
            Ok(())
        }
    }

    let store = SqliteStore::in_memory().await.unwrap();
    let library = tempfile::tempdir().unwrap();
    let videos: Arc<dyn VideoRepository> = Arc::new(store.clone());
    let media_files: Arc<dyn MediaStore> = Arc::new(LibraryFiles::new(library.path()));
    let dropped = Arc::new(AtomicBool::new(false));
    let preparer = Arc::new(HoldingPreparer {
        started: tokio::sync::Notify::new(),
        dropped: dropped.clone(),
    });
    let (shutdown_tx, _) = tokio::sync::watch::channel(false);
    let shutdown = Arc::new(shutdown_tx);
    let preparations = Preparations::start(
        videos.clone(),
        media_files.clone(),
        preparer.clone(),
        shutdown.subscribe(),
    );
    let state = AppState {
        system: Arc::new(SystemInfo {
            version: "test".into(),
            library_id: store.library_id().await.unwrap(),
            library_path: None,
            schema_version: store.schema_version().await.unwrap(),
            ffmpeg_version: None,
            ytdlp_version: None,
            engine_version: None,
        }),
        videos,
        states: Arc::new(store.clone()) as Arc<dyn VideoStateRepository>,
        markers: Arc::new(store.clone()) as Arc<dyn MarkerRepository>,
        comments: Arc::new(store.clone()) as Arc<dyn CommentRepository>,
        jobs: Arc::new(store.clone()) as Arc<dyn JobRepository>,
        artifacts: Arc::new(store.clone()) as Arc<dyn ArtifactRepository>,
        revisions: Arc::new(store.clone()) as Arc<dyn NoteRevisionRepository>,
        harmonies: Arc::new(store.clone()) as Arc<dyn HarmonyRepository>,
        media_files,
        services: Arc::new(SharedServices::new(ToolServices {
            probe: Some(Arc::new(FakeProbe)),
            preparations: Some(preparations),
            downloads: None,
            engine_jobs: None,
            versions: ToolVersions::default(),
        })),
        tools: None,
        engine: segno_api::Engine::unavailable(),
        midi: Arc::new(MidiInputs::new(Arc::new(FakeMidi::default()))),
        shutdown,
        db: Some(store),
    };
    let app = segno_api::router(
        state,
        SecurityConfig::local(TOKEN, PORT, &["http://tauri.localhost"]),
    );

    let file = library.path().join("clip.mp4");
    std::fs::write(&file, b"ORIGINAL").unwrap();
    let (_, _, video) = send(&app, import(&file)).await;
    let id = video["id"].as_str().unwrap();

    tokio::time::timeout(Duration::from_secs(2), preparer.started.notified())
        .await
        .expect("preparation started");

    let delete = authorized(
        Request::delete(format!("/videos/{id}")).header(HOST, format!("127.0.0.1:{PORT}")),
    );
    let (status, _, _) = raw(&app, empty(delete)).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert!(
        dropped.load(Ordering::SeqCst),
        "delete_video must cancel and await preparation teardown before returning"
    );
    assert!(!library.path().join("media").join(id).exists());
}

#[tokio::test]
async fn swapping_the_downloader_mid_download_applies_to_the_next_download() {
    let first = Arc::new(FakeDownloader {
        hold: true,
        ..FakeDownloader::default()
    });
    let h = harness_full(Some(Arc::new(FakeProbe)), true, Some(first.clone())).await;

    let (_, _, v1) = send(&h.app, download_request(MONK)).await;
    let id1 = v1["id"].as_str().unwrap().to_owned();
    wait_for(&h.app, &id1, |v| v["download"]["stage"] == "downloading").await;

    // Swap in a failing replacement while the first download is still active (not idle).
    let replacement = Arc::new(FakeDownloader {
        fail: true,
        ..FakeDownloader::default()
    });
    h.state
        .downloads()
        .unwrap()
        .set_downloader(replacement as Arc<dyn VideoDownloader>);

    // Queue a second video before releasing the first.
    let (_, _, v2) = send(
        &h.app,
        download_request("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
    )
    .await;
    let id2 = v2["id"].as_str().unwrap().to_owned();

    first.release.notify_waiters();
    wait_for(&h.app, &id1, |v| v["status"] == "ready").await;
    let second = wait_for(&h.app, &id2, |v| v["status"] == "failed").await;
    assert!(
        second["import_error"]
            .as_str()
            .unwrap()
            .contains("Video unavailable"),
        "second download must use the swapped downloader: {second}"
    );
    h.state.shutdown().await;
}
