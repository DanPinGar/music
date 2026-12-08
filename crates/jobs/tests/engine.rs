//! The job protocol against the real Python engine: the repository's `engine/.venv` (made by
//! `uv sync`). The tests are skipped when the engine or ffmpeg is missing, unless
//! `SEGNO_REQUIRE_ENGINE=1` makes them fail instead (as in CI).

use std::path::Path;
use std::sync::Mutex;

use segno_domain::{
    AnalysisRequest, Analyzer, JobErrorCode, JobId, NoteSet, Transcriber, TranscriptionParams,
    TranscriptionRequest,
};
use segno_jobs::{EngineProgram, EngineRunner, dev_engine_root};

async fn engine() -> Option<EngineProgram> {
    let found = EngineProgram::discover(&[dev_engine_root()]).await;
    if found.is_none() {
        assert!(
            std::env::var_os("SEGNO_REQUIRE_ENGINE").is_none(),
            "no engine: run `uv sync --all-groups` in engine/"
        );
        eprintln!("skipped: no engine (run `uv sync --all-groups` in engine/)");
    }
    found
}

/// Draws a falling-notes video with the engine itself; `false` without ffmpeg.
async fn draw(program: &EngineProgram, video: &Path) -> bool {
    let output = tokio::process::Command::new(&program.program)
        .arg("synthetic")
        .arg(video)
        .args(["--seconds", "8", "--seed", "3"])
        .output()
        .await
        .unwrap();
    if !output.status.success() {
        assert!(
            std::env::var_os("SEGNO_REQUIRE_ENGINE").is_none(),
            "could not draw a video: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        eprintln!("skipped: no ffmpeg to draw a video with (run `pnpm tools`)");
    }
    output.status.success()
}

#[tokio::test]
async fn transcribes_a_drawn_video_reporting_progress() {
    let Some(program) = engine().await else {
        return;
    };
    let folder = tempfile::tempdir().unwrap();
    let video = folder.path().join("clip.mp4");
    if !draw(&program, &video).await {
        return;
    }
    let out = folder.path().join("job");
    let heard = Mutex::new(Vec::new());
    let progress = |stage: &str, done: f64| heard.lock().unwrap().push((stage.to_owned(), done));
    let transcriber = EngineRunner::new(program.clone(), None);

    let files = transcriber
        .transcribe(
            TranscriptionRequest {
                job: JobId::new(),
                video_file: &video,
                out_dir: &out,
                params: TranscriptionParams::default(),
            },
            &progress,
        )
        .await
        .unwrap();

    assert_eq!(
        (files.keyboard.as_deref(), files.notes.as_str()),
        (Some("keyboard.json"), "notes.json")
    );
    // The drawn video has no sound: nothing heard, no pedals.
    assert_eq!(files.pedals, None);
    assert_eq!(files.producer, format!("segno-engine {}", program.version));
    let notes: NoteSet =
        serde_json::from_slice(&std::fs::read(out.join("notes.json")).unwrap()).unwrap();
    let notes = notes.validated().unwrap();
    let truth: Vec<serde_json::Value> =
        serde_json::from_slice(&std::fs::read(video.with_extension("json")).unwrap()).unwrap();
    // The plumbing is what is tested here; the engine's own tests measure how well it reads.
    assert!(
        notes.notes.len() * 10 >= truth.len() * 9,
        "{} notes found of {}",
        notes.notes.len(),
        truth.len()
    );
    let heard = heard.lock().unwrap();
    assert!(heard.len() >= 3);
    assert_eq!(heard.last().map(|(_, done)| *done), Some(1.0));
}

#[tokio::test]
async fn a_missing_video_fails_as_unreadable() {
    let Some(program) = engine().await else {
        return;
    };
    let folder = tempfile::tempdir().unwrap();
    let transcriber = EngineRunner::new(program, None);
    let error = transcriber
        .transcribe(
            TranscriptionRequest {
                job: JobId::new(),
                video_file: &folder.path().join("missing.mp4"),
                out_dir: &folder.path().join("job"),
                params: TranscriptionParams::default(),
            },
            &|_, _| {},
        )
        .await
        .unwrap_err();
    assert_eq!(error.code, JobErrorCode::UnreadableVideo);
    assert!(error.message.contains("no such video"), "{}", error.message);
}

#[tokio::test]
async fn a_program_that_is_not_the_engine_fails_to_start() {
    let program = EngineProgram {
        program: "no/such/segno-engine".into(),
        version: "0.0.0".into(),
    };
    let folder = tempfile::tempdir().unwrap();
    let error = EngineRunner::new(program, None)
        .transcribe(
            TranscriptionRequest {
                job: JobId::new(),
                video_file: &folder.path().join("clip.mp4"),
                out_dir: folder.path(),
                params: TranscriptionParams::default(),
            },
            &|_, _| {},
        )
        .await
        .unwrap_err();
    assert_eq!(error.code, JobErrorCode::Engine);
}

#[tokio::test]
async fn analyzing_a_video_without_sound_says_so() {
    let Some(program) = engine().await else {
        return;
    };
    let folder = tempfile::tempdir().unwrap();
    let video = folder.path().join("clip.mp4");
    if !draw(&program, &video).await {
        return;
    }
    let error = EngineRunner::new(program, None)
        .analyze(
            AnalysisRequest {
                job: JobId::new(),
                video_file: &video,
                out_dir: &folder.path().join("job"),
            },
            &|_, _| {},
        )
        .await
        .unwrap_err();
    // Without the beat model installed (`segno-engine model install`), the engine says that
    // first.
    assert!(
        matches!(error.code, JobErrorCode::NoSound | JobErrorCode::NoModel),
        "{error:?}"
    );
}
