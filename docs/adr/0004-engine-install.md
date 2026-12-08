# 0004. Installing the analysis engine on demand

- Status: accepted
- Date: 2026-12-07

## Context

Transcription runs in the Python engine (ADR 0003). While developing, it lives in the
repository's `engine/.venv`; the packaged app needs another way to get it onto a computer that
has only Segno. The engine is NumPy and Pydantic code (about 100 MB with Python), and the audio
model in Phase 2 will add ONNX Runtime and a model file. Not every user transcribes: playing
and navigating need no Python at all (PLAN §2, principle 4).

Options considered:

- **A frozen engine in the installer** (PyInstaller or similar): no network needed, but every
  installer grows by about 60 MB whether or not the user transcribes, and freezing NumPy and
  ONNX Runtime is fragile.
- **The user's Python**: nothing to download, but versions, packages and permissions vary from
  one computer to the next, and installing into it is intrusive.
- **On demand with uv**: the installer carries only the engine's wheel and its dependencies
  pinned with hashes; uv (one executable, MIT/Apache) downloads a standalone Python and the
  packages when the user first asks to transcribe.

## Decision

- **The bundle.** `pnpm engine:bundle` (run by `pnpm build`) builds the engine's wheel and
  exports `requirements.txt` from `engine/uv.lock` with every file's hash, into
  `apps/desktop/src-tauri/engine-bundle/`, which the installer carries as a resource (`engine/`).
- **uv** is a tool like ffmpeg (PLAN §4.1), from its GitHub releases checked against
  their SHA-256, but **on demand**: the tool manager installs it only when asked
  (`ToolManager::ensure`), then keeps it up to date.
- **The install** (`segno_jobs::EngineInstall`) makes `tools/engine/.venv` with Python 3.13
  downloaded into `tools/engine/python/`, installs the requirements with `--require-hashes` and
  then the wheel, runs `segno-engine --version`, and records the bundle's fingerprint in
  `tools/engine/engine.json`. uv runs isolated: no user configuration, only Python it manages,
  its cache in the engine's folder and removed afterwards.
- **The API**: `GET /engine` (ready, missing, installing with its step, failed, unavailable) and
  `POST /engine/install`. When the install ends, the core starts transcription without a restart.
  The player offers "Install transcription" while the engine is missing.
- **Updates**: when the app brings a bundle whose fingerprint differs from the installed one, the
  old engine is not used and the new one is installed at start-up, by itself.

## Consequences

- The installer stays small; the first transcription costs about 100 MB and 40 s once (about
  170 MB with the audio model, [ADR 0005](0005-audio-model.md), and 250 MB with the beat model,
  [ADR 0006](0006-beats-and-sections.md)).
- The packaged app installs exactly the versions development and CI test, from `uv.lock`.
- Installing needs the network (PyPI, GitHub and python-build-standalone); a failure is shown with
  uv's last words and can be retried.
- uv's Windows build is a zip; on macOS and Linux (tar.gz) the system's uv is used until the tools
  installer reads tar archives.
- The audio model's packages will come the same way; its model file may need a download of its own
  (it does: [ADR 0005](0005-audio-model.md)).
