# Project plan: piano video study app

> **Status:** Phases 0, 1A, 1B, 2, 3, 4 and 5 built; Phase 6 (cloud) only when needed · **Updated:** 13 December 2026 · **App name:** Segno (`io.github.danpingar.segno`)

## 0. Summary

A desktop app for studying Synthesia-style piano videos (falling notes over a keyboard): download or import them, play them with controls designed for practice, move around the song quickly and precisely, mark sections, take notes, transcribe them into notes, see each song's key signature, scales and accidentals in the library, read its sheet music, and read an academic-level harmonic analysis of each song, written by hand from its score, beside the scales of its keys with Hanon's fingering, to listen to.

Key decisions:

- **Navigation comes first.** Moving around the song must be instant and comfortable: it is the core of the experience ([§4.2](#42-song-navigation-top-priority)).
- **Local-first, cloud-ready.** Everything runs on the user's computer, with no servers. The architecture lets the API and the processing move to the cloud without a rewrite.
- **Tauri 2 + React/TypeScript** for the app, a **Rust core** (API, database, downloads, job queue, media preparation, MIDI) and a stateless **Python engine** for heavy processing.
- **Hybrid transcription:** computer vision on the video (lit keys and falling bars) plus audio AI to refine rhythm, dynamics and pedalling.
- **Harmonic analysis written by hand, not computed (9 December 2026):** Claude writes each song's analysis from its score and published analyses (chords and their symbols, Roman numerals and functions, cadences, modulations, non-chord tones and voice leading) and loads it through the API; the app shows it in a tab of its own and computes nothing.
- **Designed in from the start:** note editor and MIDI playback.
- **Keys and sheet music are looked up, not made (9 December 2026):** each song's key and the other keys it passes through come from published sources, looked up online by Claude, and the library shows the key signature, scales and accidentals they give. When a free edition of the score exists, its PDF is saved with the song and read in the app. The app neither computes keys nor engraves or exports scores.
- **No keyboard practice:** the user dropped grading playing on a MIDI keyboard on 9 December 2026.
- **Work order:** the base app (features 1–4) and, in parallel, a vision transcription prototype.
- **Language:** code, comments, commits and documentation in English; the user interface in Spanish and English.

## 1. Scope

| #   | Feature                     | Includes                                                                                                                                                                   | Phase             |
| --- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| 1   | Library and downloads       | Download from YouTube, import local files, queue with progress, search, tags                                                                                               | 1A                |
| 2   | Study player and navigation | Instant jumps, musical stepping (frame, attack, beat, bar, section), zoomable timeline, go-to, navigation history, hands-free control, speed 0.25×–2× with pitch preserved | 1A, extended in 2 |
| 3   | Markers and loops           | Points, sections and A-B loops on the timeline, speed trainer, pre-roll and count-in, YouTube chapters as markers                                                          | 1A                |
| 4   | Comments                    | Anchored to a moment or a range (later also to bars or notes), in Markdown                                                                                                 | 1A                |
| 5   | Transcription               | Video → notes (piano roll) and MIDI                                                                                                                                        | 1B, 2             |
| 6   | Harmonic analysis           | Each song's analysis, written by hand from its score: keys and modulations, chords, Roman numerals, functions, cadences, non-chord tones, voice leading, in its own tab    | 4                 |
| 7   | Key and sheet music         | Each song's key signature, scales and accidentals in the library, looked up in published sources; a free edition of its score, read in the app                             | 3                 |
| 8   | Theory and exams            | What it takes to read the analyses, section by section, with examples to see and hear; exams to review it and the user's analyses                                          | 4                 |
| 9   | Glossary                    | The words and concepts of the analyses (vamp, stride, stretto, morendo…), linked from wherever they are used and asked in the exams                                        | 4                 |
| 10  | History                     | Chronological musical periods and styles, historical context and musician biographies linked to the library's songs and reviewed in the exams                              | 4                 |
| E1  | Note editor                 | Correct the transcription                                                                                                                                                  | 2                 |
| E2  | MIDI playback               | Synthesised piano in sync with the video, mute hands, metronome                                                                                                            | 2                 |

**Out of scope for now** (the architecture allows it, but it is not built): user accounts, multi-device sync, sharing, web and mobile versions.

## 2. Architecture principles

1. **Navigation first.** Every musical view (timeline, piano roll, harmony lane, markers, comments) is also a way to move through the song, and every move responds instantly. Navigation performance budgets are requirements, not wishes.
2. **Local-first.** The app is complete without internet access, except for downloading videos and models.
3. **The cloud is another deployment, not a rewrite.** The UI always talks HTTP + WebSocket to an API. On the desktop that API runs inside the app; in the cloud, on servers.
4. **Separate control plane and compute plane.** Rust owns state and orchestration. Python only turns input files into output artifacts, with no state and no database, so its workers can be scaled, replaced or moved to GPUs.
5. **Notes are the musical source of truth.** The analysis and MIDI playback are derived from the note set. A correction creates a new revision, and only what depends on it is recomputed.
6. **Immutable, versioned artifacts.** Each pipeline stage stores its output with the algorithm version and a hash of its parameters, so results are reproducible and cacheable.
7. **Typed contracts across languages.** OpenAPI for the API (the TypeScript client is generated from Rust) and JSON Schema for jobs and artifacts (the source for Rust, Python and TypeScript types).
8. **Permissive licences only.** MIT, BSD, Apache or similar, and LGPL only as a separate module. Nothing GPL or "non-commercial" inside the app, to keep the commercial route open. Checked in CI.
9. **Quality is measured, not assumed.** Transcription and analysis are evaluated against reference data on every change, and navigation latency is measured against its budget.

## 3. Architecture

### 3.1 Overview

```
Desktop app (Tauri 2)
│
├── UI · React + TypeScript (WebView2)
│     Library · Player · Markers · Comments
│     Piano roll · Sheet music (PDF) · Harmony · Mixer
│        │
│        │  HTTP + WebSocket (127.0.0.1, random port + token)
│        ▼
└── CORE · Rust
      Axum API · SQLite · On-disk library · Job queue
      Media preparation · MIDI input/output
         │                                 │
         │ helper processes                │ JSON Lines over stdio
         ▼                                 ▼
      yt-dlp · ffmpeg                   ENGINE · Python (stateless worker)
                                        Vision · Audio AI · Fusion
                                        Beats
```

### 3.2 User interface (`apps/ui`)

- **React + TypeScript + Vite.** Routing with TanStack Router, server data with TanStack Query and local player state with Zustand.
- **Design:** Tailwind + shadcn/ui (accessible components built on Base UI), dark theme by default, i18n with i18next (Spanish and English).
- **Video:** native `<video>` element with custom controls. `requestVideoFrameCallback` keeps the timeline, piano roll and synthesiser in sync with frame accuracy.
- **Timeline:** custom component drawn on Canvas 2D (WebGL only if it ever falls short): one zoomable strip ([§4.2](#timeline)).
- **Piano roll:** Canvas 2D drawn outside React, like the timeline, on the same stretch of the song (thousands of notes at 60 fps: only those in view are drawn); WebGL with PixiJS if editing ever needs more.
- **Sheet music:** a saved PDF shown in an `<iframe>` by the webview's own PDF viewer (zoom, pages, search), fed by the core with the session token; the CSP allows frames from the core's address.
- **Audio:** Web Audio, with a sampled piano (Tone.js or smplr) for MIDI playback.
- **Commands:** a single command registry drives keyboard shortcuts, the command palette, menus, page-turner pedals and MIDI-learn bindings. Every action is reachable in every way, and user keymaps are just data.
- **Platform-independent:** everything native (file dialogs, window, updates) goes through a `PlatformAdapter`, so the same UI runs on the web unchanged.

### 3.3 Core (Rust: `crates/` and `apps/desktop`)

A Cargo workspace split by responsibility, with a hexagonal architecture: the domain knows nothing about SQLite, Axum or Tauri.

| Component                | Responsibility                                                                                                                                        |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `domain`                 | Entities (Video, Marker, Comment, Job, Artifact, NoteSet…), rules and ports (traits)                                                                  |
| `storage`                | Repositories on SQLite (sqlx) and files (`object_store`: local disk today, S3 tomorrow). PostgreSQL will be another implementation of the same traits |
| `jobs`                   | The Python engine: finds it, starts a worker process per job and speaks the job protocol (the queues, persisted in SQLite, live in `api`)             |
| `media`                  | yt-dlp and ffmpeg: downloads, seek proxy, thumbnails, audio extraction, waveform peaks and attack detection                                           |
| `tools`                  | Installs and updates ffmpeg, yt-dlp and Deno from their GitHub releases, checking each download; also the `pnpm tools` command                        |
| `midi`                   | Standard MIDI files from the notes (written directly); the computer's MIDI inputs (midir), for MIDI learn; output arrives with practice               |
| `api`                    | Axum router: REST + WebSocket, OpenAPI (utoipa), RFC 9457 errors (problem+json)                                                                       |
| `apps/desktop`           | Tauri 2: window, startup of the embedded API, dialogs, updates                                                                                        |
| `apps/server` _(future)_ | The same `api` with PostgreSQL, S3 and an external queue                                                                                              |

Foundations: Tokio (async), `tracing` (logs and traces) and `thiserror` (errors).

### 3.4 Engine (Python: `engine/`)

- **Python 3.13 in a project-local environment** (`engine/.venv`) managed by uv; package `segno_engine`.
- Two entry points over the same code:
  - `segno-engine worker --stdio`: used by the core; runs jobs and reports their progress as JSON Lines (one job at a time; the core starts a worker per job and stops it to cancel).
  - `segno-engine transcribe video.mp4 --out dir/` (Phase 1B): CLI for development, tests and the evaluation. The Phase 1B prototype is born inside this package, so it is not thrown away.
- Each stage is a pure function `inputs + parameters → artifact` with its own version.
- **AI models run on ONNX Runtime**: CPU first, optional GPU acceleration. Models are downloaded on demand and verified by SHA-256.
- **Installed on demand** ("Enable AI features"): the app installer stays small, and features 1–4 never depend on Python.

### 3.5 Contracts

**API (UI ↔ core).** REST + WebSocket, described by an OpenAPI document generated from Rust; the TypeScript client is generated with openapi-typescript + openapi-fetch.

```
GET  POST        /videos                 library (POST: import a file or a URL)
GET  PATCH  DEL  /videos/{id}            (PATCH: the song's details, tags, key and other keys)
GET              /videos/{id}/media      seek-optimised proxy (the original until it is made), with Range support
GET              /videos/{id}/thumbnails thumbnail sprite, one tile a second
GET              /videos/{id}/peaks      waveform peaks
GET              /videos/{id}/attacks    attacks (note onsets) found in the audio
GET  PUT  DEL    /videos/{id}/sheet-music  the song's sheet music, a PDF (PUT: copies a file in, with the address it came from)
GET  PUT         /videos/{id}/state      remembered position, speed, loop, zoom, beat grid
CRUD             /videos/{id}/markers    (PUT replaces a marker's editable fields)
CRUD             /videos/{id}/comments   (PUT replaces a comment's text and anchor)
POST             /videos/{id}/pipelines  start transcription (later the harmonic analysis)
GET              /videos/{id}/jobs       the video's jobs, newest first
GET  POST        /videos/{id}/notes      the notes of a revision, the newest by default (POST: the editor's revisions)
GET              /videos/{id}/notes/revisions  every revision of the notes, newest first
GET              /videos/{id}/notes/midi the notes as a standard MIDI file
GET  PUT  DEL    /videos/{id}/harmony    the song's harmonic analysis, written by hand (PUT replaces it)
GET  DEL         /jobs/{id}              status / cancel
WS               /events                 progress, library changes, MIDI input
```

**Jobs (core ↔ engine).** JSON Lines messages defined in JSON Schema (`schemas/protocol/`, generated from the engine's models). In the cloud, the same messages travel over a queue. A worker says `hello` first (its version, protocol and jobs), then runs one job at a time; the core starts a worker per job and stops it to cancel the job ([ADR 0003](adr/0003-job-protocol.md)).

```jsonc
// core → engine
{"type":"job.start","job_id":"018f…","kind":"transcribe.vision",
 "inputs":{"video":"…/original.mp4"},"params":{"lowest_key":21},"out_dir":"…/artifacts/<video>/018f…"}
// engine → core
{"type":"job.progress","job_id":"018f…","stage":"frames","progress":0.42}
{"type":"job.result","job_id":"018f…","artifacts":[{"kind":"notes","schema":"notes/v1","path":"notes.json"}, …]}
{"type":"job.failed","job_id":"018f…","code":"no_keyboard","message":"…"}
```

**Artifacts.** Also JSON Schema, versioned: `keyboard/v1`, `notes/v1`, `notes/v2`, `tempo/v1`. The harmonic analysis is not an artifact: it is written by hand, not made by a job, and kept as a document in the `harmonies` table (4.6). The engine writes `notes/v1`; the note editor saves `notes/v2`, the same with `"user"` among the sources of the notes added or corrected by hand. One note:

```jsonc
{
  "id": "n_0412",
  "pitch": 63,
  "onset": 12.345,
  "offset": 12.89,
  "velocity": 72,
  "hand": "R",
  "track": 1,
  "confidence": 0.98,
  "sources": ["vision", "audio"]
}
```

### 3.6 Data

**On-disk library**, in a folder chosen by the user:

```
Library/
├─ library.db                         SQLite (WAL mode)
├─ media/<video_id>/                  original.mp4 · proxy.mp4 · thumbnails.jpg · peaks.json · attacks.json · sheet-music.pdf
├─ artifacts/<video_id>/<job_id>/     keyboard.json · notes.json · beats.json · sections.json
└─ artifacts/<video_id>/<artifact_id>/ notes.json saved by the note editor (`notes/v2`)
```

**Main tables:**

| Table                       | Key fields                                                                                                                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `videos`                    | id, source (youtube/file), source_url, title, channel, duration_ms, fps, width, height, status, import_error, song details, musical_key, other_keys (JSON), sheet_music_file, sheet_music_source |
| `video_states`              | video_id, state (JSON: position, speed, step unit, zoom, beat grid, loop, practice)                                                                                                              |
| `video_tags`, `collections` | library organisation: a video's tags in order (names, compared ignoring case); collections stored locally in the UI                                                                              |
| `markers`                   | id, video_id, kind (point/section/loop), start_ms, end_ms, label, color                                                                                                                          |
| `comments`                  | id, video_id, start_ms, end_ms, body (Markdown); displays and filters by bar/beat anchor when a beat grid exists                                                                                 |
| `jobs`                      | id, video_id, kind, status, params (JSON), error (code and message), timestamps; progress lives in memory                                                                                        |
| `artifacts`                 | id, video_id, kind, schema, producer (with its version), job_id, path                                                                                                                            |
| `note_revisions`            | id, video_id, number, parent, author (auto/user), notes and keyboard artifacts                                                                                                                   |
| `harmonies`                 | video_id, analysis (JSON: summary, time signature, sources, and sections with their chords, cadences, modulations, non-chord tones and voice-leading remarks), updated_at                        |
| `practice_sessions`         | id, video_id, range, speed, hits, timing deviation                                                                                                                                               |
| `settings`                  | preferences and keymaps (keys, pedals and MIDI messages → commands)                                                                                                                              |

Conventions ready for future sync: **UUIDv7** IDs, `created_at` and `updated_at` on every row, soft deletes (`deleted_at`) and immutable artifacts.

### 3.7 Local security

- The API listens only on 127.0.0.1, on a random port, with a per-session token known only to the UI. CORS is limited to the Tauri origin and the Host header is checked (against DNS rebinding).
- Minimal Tauri capabilities and a strict CSP.
- The Python engine needs no network: the core downloads the models.
- yt-dlp, Deno and ffmpeg are kept up to date, since they process external content. Each download comes over HTTPS (the system's TLS) from the project's GitHub releases and is installed only if its SHA-256 matches the checksum the project publishes and the digest GitHub computed on upload.

### 3.8 Path to the cloud (when needed)

```
Browser (same React UI)
   │  HTTPS + WebSocket
   ▼
Axum API (same api crate) ──► PostgreSQL
   │                      ──► S3 / R2 (object_store)
   ▼
Queue (Redis Streams, NATS or SQS)
   │
   ▼
Python workers with GPU × N (same engine) ──► S3 / R2
```

Configuration and adapters change (PostgreSQL repositories, S3 storage, external queue, OIDC authentication); the domain and the engine do not. In the cloud, **the server will not download from YouTube**: users would upload their own videos, or the desktop app would upload only results (notes and analysis).

## 4. Design of the key features

### 4.1 Library and downloads

- **yt-dlp** + **ffmpeg** + the JavaScript runtime that yt-dlp now needs for YouTube (**Deno**), as standalone executables that the core runs. **The app installs and updates them itself** in its data folder (`tools/`), because YouTube changes often:
  - on the first start it downloads the three at once (about 145 MB, some 15 s on a fast connection) while the app is already usable; the app bar shows the progress, and imports and downloads start working as soon as their tools are ready, without a restart;
  - it looks for new releases every day for yt-dlp and every week for Deno and ffmpeg. ffmpeg's LGPL builds are rebuilt daily under the same name, so a new build is installed only once it is a month newer, or on a new FFmpeg branch;
  - a newer yt-dlp or Deno replaces the old one at once, even while it runs (the old file is renamed aside and removed at the next start); a newer ffmpeg, whose libraries running ffmpegs keep open, is unpacked next to it and swapped in at the next start;
  - of ffmpeg's build it keeps only `bin/` (without ffplay) and the licence: 151 MB instead of 184;
  - the tools dialog (command palette, or the progress in the app bar) shows each tool's version and state, the last check, errors, and a button to look for updates now;
  - while developing, the tools in the repository's `.tools/` (filled by `pnpm tools`, the same installer) are used and left alone; `SEGNO_TOOLS_DIR` points the app at a throwaway folder to try the installation;
  - ffmpeg has LGPL builds for Windows only: elsewhere the system's ffmpeg is used;
  - **uv** (which installs the analysis engine) is installed only when transcription is first wanted, then kept up to date weekly like the others.
- Preferred format: H.264/AAC in MP4 up to 1080p, **favouring 60 fps** when available: it doubles the time resolution of vision transcription.
- A download first reads the video's details (title, channel, duration, chapters), which the library shows at once, then downloads. yt-dlp loads the details it already read instead of extracting them again: YouTube's JavaScript challenges are solved once, and the Monk video downloads in about 7 s instead of 16 s.
- Metadata and thumbnail are stored, and **YouTube chapters become initial sections** (only on a video without markers, so a retry never repeats them).
- A link already in the library is not downloaded twice. Links are pasted into the `Ctrl+D` dialog, or anywhere in the library.
- Local files (MP4, MKV, WebM, MOV) import via drag-and-drop or `Ctrl+O`. Standard **MIDI (`.mid`/`.midi`) or MusicXML (`.musicxml`/`.xml`)** files can also be imported onto any video (from the row menu or `Ctrl+K`) to attach exact notes as a new `"user"` `notes/v2` revision without transcribing.
- After a download or import, the video is **prepared for navigation** in the background ([§4.2](#media-prepared-for-instant-seeking)); it can be played straight away while that runs.
- Background queue with progress by stage (waiting, reading the details, downloading, finishing), cancellation (deleting a video stops its download and removes its files) and retries. Downloads interrupted by closing the app start again on the next launch. The app reminds users that they are responsible for how they use downloads.
- Each video names the song it plays: title, artist and the year the song or its album was published, shown as "song · artist · year". The title and artist are guessed from the video's title ("Artist - Song 1936 (Piano Tutorial)", "Song - Genre // ARTIST"), or taken from YouTube's music details when it has them; libraries made before this get them guessed once, at the next start. The year is only ever the user's: a year in the video's title is left out of the song's name, and neither YouTube's dates nor any lookup fill it in. The row's menu edits all three.
- Since 9 December 2026 each song also has its **artistic movement** or period ("Barroco", "Romanticismo", "Jazz") and its **style** or form within it ("Preludio y fuga", "Nocturno", "Stride"), free text in the user's words, shown after the year in quieter grey: "Passwonky · Fats Waller · 1936 · Jazz · Stride". The edit dialog suggests the ones already in the library, the search finds them, and, like the year, nothing fills them in by itself.
- The library searches songs, artists, years, channels and tags (ignoring case and accents), filters by tag or user **collections** (create, rename, delete and toggle membership from the row's menu), and sorts by year published (oldest first, songs without a year last; the default), date added, last studied or title. It lists the videos one under another: each row has the name on one line ("…" when too long, whole on hover), the duration and how a download or preparation goes under it, and a small picture at the end with a subtle study-progress bar along its bottom edge; its menu edits the song's details, collections and tags, imports notes or scores, or deletes the video.

### 4.2 Song navigation (top priority)

Getting to any point of the song, and back, must take one key or one gesture, respond instantly, and land exactly where the musician means: on the beat, on the attack, at the start of the phrase, not "somewhere around there".

Main screen sketch:

```
+--------------------------------------------------+------------------+
|                                                  | Markers          |
|                      VIDEO                       |  * Intro   0:00  |
|                                                  |  * Bridge  1:05  |
|                                                  |------------------|
+--------------------------------------------------+ Comments         |
| [Piano roll]                                     |  1:12 Pedal here |
|   ==   ===    =   ====    ==   ===   =    ==     |  2:40 Fingering  |
+--------------------------------------------------+------------------+
| Chords:   Ebmaj7    Cm7      Ab       Bb7                           |
| Numerals: Imaj7     vi7      IV       V7                            |
| Timeline: | . . . | . ^ . [ o . . ] . . . | . . . | . . . |         |
| |>  ||   Loop x3   Speed 75%   Step: 1 bar   Bar 23.2   1:12 / 4:30 |
+---------------------------------------------------------------------+
```

`o` playhead · `[ ]` loop · `^` marker · `|` bar line · `.` beat

#### Performance budget

Measured with a built-in diagnostics overlay and treated as release criteria:

| Interaction                                        | Target (p95)            |
| -------------------------------------------------- | ----------------------- |
| Jump to any point until the new frame is on screen | < 100 ms                |
| Step one frame forward or back                     | < 50 ms                 |
| Keyboard shortcut until visible response           | < 16 ms (next frame)    |
| Timeline scrolling, zooming and scrubbing          | 60 fps                  |
| Audible gap when a loop wraps around               | < 30 ms (aim: seamless) |

Measured on 25 November 2026 in the app on the development laptop, with [the Monk video](https://www.youtube.com/watch?v=7A12z9S4F8U) (1080p60, 2:21): the original YouTube download, with a keyframe every 5.07 s, against the seek proxy the app makes, with a keyframe every 15 frames (0.25 s at 60 fps). The `bench` command of the run-segno skill takes the p95 of 10 jumps, 30 frame steps each way and 3 play starts. Each cell gives the range over three runs:

| Interaction             | Original   | Seek proxy | Budget   |
| ----------------------- | ---------- | ---------- | -------- |
| Jump to a random point  | 253–260 ms | 29–35 ms   | < 100 ms |
| One frame back          | 261–262 ms | 15–27 ms   | < 50 ms  |
| One frame forward       | 262–263 ms | 16–26 ms   | < 50 ms  |
| Play after a jump (max) | 279–344 ms | 64–74 ms   | —        |

Every seek decodes again from the keyframe before its target, even one frame forward. The cost therefore grows with the distance to that keyframe, at about 1.6 ms a frame. A proxy with a keyframe every 0.5 s (30 frames at 60 fps) measured 25–52 ms per frame step, too close to the budget. Hence the proxy below allows at most 15 frames between keyframes.

#### Navigation units

The same gestures work at every scale:

| Unit                  | From       | Source                                                                       |
| --------------------- | ---------- | ---------------------------------------------------------------------------- |
| Frame                 | Phase 1A   | Video                                                                        |
| Attack (note onset)   | Phase 1A ✔ | Onset detection on the audio, in the core; transcribed notes from Phase 2    |
| Beat and bar          | Phase 1A ✔ | Tap-tempo grid; beats and bars found in the sound from Phase 2 ✔             |
| Step of N seconds     | Phase 1A ✔ | Chosen per video, 0.1–60 s (2 s by default; new videos take the last one)    |
| Marker, section, loop | Phase 1A ✔ | The user and YouTube chapters; sections suggested from Phase 2 ✔             |
| Chord change          | Built ✔    | The hand-written analysis (4.6), mapped onto the beat grid (`Alt+Shift+←/→`) |

#### Timeline

- **One strip**, 64 px high, zoomable from half a second to the whole song: sections as coloured bands, markers, loop, comments, waveform, beat and bar grid, attacks and, later, notes and chords. It follows the playhead by page, continuously, or not at all.
- **Hover** shows a frame preview, the time, the bar, the section and any comment at that point.
- **Click** jumps. **Drag** scrubs with sound (short audio grains, as in video editors). **Shift + drag** creates a loop. Dragging a loop edge adjusts it, **snapping** to beats, attacks and markers (hold `Alt` to disable snapping). **Double-click** adds a marker. **Right-click** opens a context menu.
- **Ctrl + wheel** (or pinch) zooms; the **wheel** (or a two-finger swipe) pans.

Built on 26 November 2026:

- The timeline was first built on two levels, an overview of the whole song above the zoomable detail view. Both were drawn on canvases, outside React, from an animation-frame loop that reads the playhead from the video. The overview shows the waveform, the stretch the detail view shows, and the playhead. The detail view shows a ruler (with frame boundaries once frames are 6 px wide), the waveform and the attacks.
- The detail view zooms from half a second to the whole song (`Ctrl` + wheel, `Ctrl` `+`/`-`/`0`) and follows playback by page, continuously or not at all. The mode and the zoom are remembered. A manual pan pauses following until the next jump or play, and jumps always bring the playhead into view.
- Click jumps and drag scrubs, silently for now. Hovering the overview shows that second's thumbnail. Hovering the detail view shows the exact frame, from a second hidden video that only runs the latest seek.
- With the timeline running, jumps and frame steps on the Monk video stay within the budget (p95 26–47 ms and 26–38 ms).
- Since then, also built:
  - the beat grid (bar lines and numbers), sections as coloured bands, numbered markers and the loop, on both levels;
  - **Shift + drag** makes a loop; loop edges and markers drag, snapping to beats, attacks and markers (`Alt` for no snapping);
  - a **double-click** adds a marker.
- Comments appear as violet bubbles (a line along a stretch), and the hover preview shows the comment for that moment.
- On 8 December 2026 the overview was removed: it was of little use and took room from the video, and `Ctrl+0` shows the whole song in the strip. The strip went from 96 to 64 px, and its hover preview always shows the exact frame.
- On 8 December 2026 markers became **locators**, as in Ableton Live, and the right-click menu arrived (see 4.3):
  - a click in the ruler (the strip's top 18 px) plays from there, and a click below it still only jumps;
  - a right click on the strip opens a menu: "Add locator" and "Play from here", or, on a locator's flag, play from it, make it the song start, loop to the next locator, rename it and delete it;
  - the selected locator is outlined, the song start's flag carries a ▶, and a jump waiting for its beat or bar is a blinking dashed line;
  - the ruler, like every time shown, counts from the trim's start.
- Built on 13 December 2026: **audible scrubbing** (short 65 ms video audio grains while dragging the playhead when unmuted, toggleable from the command palette).

#### Keyboard

All shortcuts are configurable and none needs AltGr on a Spanish keyboard. The step grows with the modifier:

| Keys               | Action                                                                                                                                  |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `Space` / `K`      | Play / pause (optionally returning to where playback started, as in a DAW)                                                              |
| `Backspace`        | Replay the last few seconds (3 s by default)                                                                                            |
| `,` `.`            | Previous / next frame                                                                                                                   |
| `Shift + ←/→`      | Previous / next attack                                                                                                                  |
| `←` `→`            | Back / forward one step: N seconds, 1 beat or 1 bar (`S` cycles the step unit, always shown on screen)                                  |
| `↑` `↓`            | Longer / shorter step in seconds (0.5, 1, 2, 3, 5 or 10 s; any other from the step's menu)                                              |
| `Ctrl + ←/→`       | Previous / next locator or section                                                                                                      |
| `J` `L`            | −/+ 10 s                                                                                                                                |
| `Alt + ←/→`        | Navigation history back / forward, as in a browser                                                                                      |
| `Home` / `End`     | Start / end of the song (or of its trim), or of the loop while looping                                                                  |
| `Shift + Home/End` | Trim the video here: cut off what comes before / after the playhead (also `[` / `]`)                                                    |
| `1` … `9`          | Jump to locator 1–9                                                                                                                     |
| `G`                | Go to a time (`1:23.5`), a bar (`b32`), a marker, a section or a comment                                                                |
| `Ctrl + K`         | Command palette                                                                                                                         |
| `A` / `B`          | Set loop start / end at the playhead (also while playing); `Alt+A`/`Shift+A` and `Alt+B`/`Shift+B` nudge loop edges by the current step |
| `Alt+Shift + ←/→`  | Previous / next chord change (when the song has a harmonic analysis and beat grid)                                                      |
| `R`                | Loop on / off (loops the current section if no loop is set)                                                                             |
| `-` `+` / `=`      | Speed −/+ 5 % / back to 100 %                                                                                                           |
| `M` / `C`          | Add a locator / a comment here                                                                                                          |
| `Shift + Space`    | Play from the playhead, even when the video has a song start                                                                            |
| `Q`                | Cycle the launch quantization (none, 4 bars, 2 bars, 1 bar, 1 beat)                                                                     |
| `Ctrl + R`         | Rename the selected locator                                                                                                             |
| `Delete`           | Delete the selected locator                                                                                                             |
| `T`                | Tap tempo (builds the beat grid)                                                                                                        |
| `F`                | Hide every bar for only the video, and bring them back                                                                                  |
| `?`                | Show all shortcuts                                                                                                                      |

`Esc` always returns focus to the player, for example after typing a comment.

Built on 26 November 2026: every key in the table. Also:

- `Shift + R` removes the loop.
- `1`–`9` count points and sections in time order.
- `G` also takes a frame (`f740`) and Spanish bar names (`c32`, `compás 32`).
- History keeps one entry per jump of 4 s or more, and a burst of seeks (scrubbing, a held key) is one jump.
- Shortcuts wait while a dialog is open or closing, so keys typed into it never reach the player.
- Built on 13 December 2026: **customisable keyboard shortcuts** in the `?` dialog (press any key combination to rebind a command, automatically displacing conflicts, with per-command and global reset, stored in `segno.keymap.overrides`).

The beat grid is built from the taps:

- A run of taps on `T` replaces the grid's beats where it was tapped, so a rubato performance keeps its own grid. Beyond the tapped beats the grid continues at the tempo of its ends.
- Taps within 70 ms of an attack move onto it, which removes the wobble of human taps.
- The first tap starts bar 1; "start a bar on this beat" and the beats per bar fix the bar lines afterwards.

#### Trim and room for the video

Many videos open with an intro or close with credits that are never studied. Built on 8 December 2026:

- **Trim:** `Shift+Home` / `Shift+End` (or `[` / `]`) cut the video before / after the playhead, and the scissors chip in the transport bar shows the trim, takes typed times and removes it. Nothing is cut from the file: the trim is part of the video's state in the core, so it comes back every time the video opens. Playback, jumps, `Home` / `End` and the timeline stay inside it: playback pauses at its end, and play from there starts again at its start. A trim keeps at least one second.
  - The clock starts at 0:00 at the trim's start: the transport bar, the ruler, the markers and comments panels, `G`, the piano roll and the times written in comments all count from there. Only the scissors chip shows the trim's ends in the original video's time.
  - The library shows the trimmed length (`GET /videos` lists each video's trim).
- **Bars on demand:** the app bar, the player's header, the timeline and the transport bar can each be hidden from the "View" menu (at the end of the player's header, or over the video's corner when the header is hidden) or the palette; `F` hides them all for only the video and brings back the ones that were shown. The choice is kept across videos and sessions. Hidden bars keep their shortcuts.
- **Symbols, not words** (9 December 2026): the player header's buttons (piano roll, markers, comments, transcribe, detect bars, MIDI, view) and the side panel's tabs show only their symbols, with the counts next to them; their names are in the tooltips.
- **The speed stands out** when it is not 100 %: it is kept with each video, so a speed changed by mistake (`+` pressed for zooming, say) made a song sound wrong the next time. The percentage turns amber, and a click on it or `=` brings back 100 %. The speed buttons are a tortoise and a hare, so they are not taken for the zoom's.
- **No status bar** since 8 December 2026: the core's version and the library's folder are in the tooltip of the app's name, a lost connection to the core shows next to it, and the tools' installation progress shows in the app bar.

#### Every view is a navigation surface

Clicking a note in the piano roll, a comment or a marker jumps there (and a chord of the analysis, once its bars are tied to the beat grid); selecting a range in any of them creates a loop.

#### Practice-oriented navigation

- **Pre-roll and count-in:** when jumping to a marker or a loop start, playback can start a few beats earlier, optionally with a metronome count-in, to enter the passage in tempo.
- **Loops** with a repetition counter, a **speed trainer** (for example, start at 60 % and add 5 % per repetition up to 100 %) and edges that can be nudged by frame, attack or beat.
- **Return to start on pause** and **replay the last seconds** turn "listen → try → listen again" into a single key.

Built on 26 November 2026:

- Loops count their repetitions.
- The pre-roll (1, 2 or 4 beats) is played on every repetition and when playback starts at the loop start.
- The count-in plays a bar of Web Audio clicks at the grid's tempo and starts the video 65 ms early, so that its sound lands on the beat.
- The speed trainer steps the speed up on each pass.
- Return-on-pause is a toggle (a button and a palette command), kept for every video.
- Measured gap at the loop wrap: 7–18 ms on the test clip and 13–16 ms on the 1080p60 Monk proxy, within the 30 ms budget.
  - The wrap is timed with a timer in the last 60 ms, since a 16 ms frame is too coarse.
- Built on 13 December 2026: pre-roll on locator jumps (`1`–`9`, `Ctrl+←/→`, clicking a locator) and keyboard nudging of loop edges (`Alt+A`/`Shift+A` for A, `Alt+B`/`Shift+B` for B).

#### Hands-free control

A pianist's hands are on the keys:

- **Bluetooth page-turner pedals** work out of the box (they send keystrokes). By default, left pedal = replay or back to loop start, right pedal = play/pause.
- **MIDI learn** (Phase 2): any key, pedal or controller of a MIDI keyboard (for example the lowest key, or the soft pedal) can be bound to any navigation command. _(Done:_
  - _"MIDI" next to each command in the shortcuts dialog (`?`) waits for a key struck, a pedal or controller pushed past half way, or a program change, on any channel; a binding runs its command as a shortcut would, and the bindings are kept in the browser;_
  - _the core opens the MIDI inputs (midir) and relays them over a WebSocket (`GET /midi/input`), so it will work the same on macOS, whose webview has no Web MIDI; they are open only while something is bound, since on Windows an input usually serves one program at a time;_
  - _no MIDI device was at hand: the path from an input to a command is covered by tests, not tried with a keyboard yet._)

#### Media prepared for instant seeking

Done in the background after a download or import:

- YouTube files have a keyframe only every few seconds, so jumping backwards or stepping frames means decoding seconds of video. The core creates a **seek-optimised proxy**: H.264 with no B-frames and a keyframe at most every 15 frames and every 0.5 s, at most 1080p.
  - It is encoded on the GPU: Quick Sync, or Media Foundation with any vendor's GPU, on Windows; VideoToolbox on macOS. Without a GPU encoder, OpenH264 encodes in software. All of these keep ffmpeg within the LGPL.
  - For 1080p60 it takes about 0.32 MB per second of video, twice the YouTube download, with SSIM 0.997 against it. Quick Sync makes it at about 4× real time.
  - The player switches to it as soon as it is ready, keeping the position, speed and play state. Playback uses the proxy; analysis uses the original.
- **Thumbnail sprite** for hover previews: one JPEG with a 160-pixel-wide tile per second, taken from the proxy's keyframes in about half a second. When zoomed in, a hidden second video element shows the exact frame under the cursor.
- **Waveform peaks**: the minimum and maximum of every 10 ms of mono audio, with coarser levels derived in the UI.
- **Attacks** (note onsets), for stepping and snapping, found in Rust on the audio decoded at 24 kHz (`crates/media/src/onsets.rs`). The method is the logarithmic filtered spectral flux, with SuperFlux's peak picking and attacks at least 50 ms apart. About 0.4 s for the 2:21 Monk video.
  - Measured against the notes lit on that video's Synthesia keyboard (`eval/attacks/evaluate.py`): precision 0.98, recall 0.92, F 0.95 within 50 ms, median timing error 3 ms.
  - SuperFlux as published scored F 0.83, with recall 0.71. Its maximum filter, meant to ignore vibrato, hid melodies moving by semitones, and its 30 ms gap counted some chords twice.
  - The same evaluation showed that this video's sound runs 57 ms behind its picture.
- Planned: **decoded audio** for audible scrubbing.
- The audio parts come first, since they take a second or two: the waveform and the attacks reach the timeline almost at once, before the seek proxy.
- Preparation runs one video at a time, reports its progress in the library and the player, and resumes after a restart. A failure is shown on the video, which still plays from the original.

#### Playback engine

- **v1:** the native `<video>` element is the clock, with its built-in pitch-preserving speed change. Simple and robust.
- **v2**, if the measurements call for it (loop gaps or audio quality at slow speeds): audio plays through Web Audio with a high-quality time-stretcher (Signalsmith Stretch) as the clock, and the video follows it. This gives seamless loops and much better sound at 50 % speed. _(Not needed so far: loop wraps measured 7–18 ms on the test clip and 13–16 ms on the 1080p60 Monk proxy, within the 30 ms budget (4.2), and the piano plays the notes cleanly at any speed (4.8). It stays an option if the video's own sound slowed down proves too poor to practise with.)_

#### Orientation and memory

- Always visible: time (with tenths of a second and frame number when paused), bar and beat when the grid exists, current section, loop state and speed.
- Each video reopens where you left it: position, speed, loop, step unit, zoom and panel layout. The library shows how far you got in each video.
- _Built on 26 November 2026:_
  - The transport bar always shows the time (with tenths of a second since 8 December 2026, and the frame number when paused), bar and beat with the local tempo, the step unit, the loop and its repetitions, the current section and the speed.
  - Each video reopens with its position, speed, step unit, zoom, beat grid, loop and practice settings, saved at most once a second. The core keeps them as one JSON document per video.
  - The markers panel stays open or closed for every video.
  - Built on 13 December 2026: subtle studied-progress bar along the bottom edge of each library thumbnail (`state.position / duration`).
- **Suggested sections** (Phase 2): repeated passages detected in the audio (and later in the notes) are proposed as sections ("A", "B", "A′") to accept or rename. _(Done in the sound: "Detect bars" finds the beats, bars and sections; the sections appear at the top of the markers panel to accept (one or all) or dismiss, and an accepted one becomes a section marker named by its letter, alike sections sharing a colour ([ADR 0006](adr/0006-beats-and-sections.md)). In the notes, later.)_

### 4.3 Markers, loops and comments

- Three kinds on the timeline: **point** (start here), **section** (named, coloured range: "Intro", "Chorus") and **loop**.
- Markers can be added while playing (tap `M` along with the music) and renamed or moved later, with snapping.
- **Locators, as in Ableton Live** (8 December 2026). Point markers are called locators and behave like Live's ([its manual](https://www.ableton.com/en/live-manual/12/arrangement-view/)):
  - **Launch quantization:** while playing, a jump to a locator (`1`–`9`, `Ctrl + ←/→`, a click on it) and a click in the ruler wait for the next bar line (by default; also none, 4 bars, 2 bars or a beat), so the music never stumbles. The chip in the transport bar and `Q` choose it, and it is kept for every video. Without a beat grid, jumps happen at once. A jump waiting for its bar is drawn as a blinking line, and a loop wrap due before it gives way to it.
  - **Creating:** the right-click menu's "Add locator" on the timeline, `M`, a double-click below the ruler, or the Set button (⚑) in the transport bar, which deletes the selected locator instead. While playing with quantization on, a new locator lands on the nearest beat or bar.
  - **Song start:** "Set song start here" in a locator's menu makes Play start from it, wherever the playhead is; `Shift + Space` plays from the playhead. The core keeps it in the video's state (`song_start`), and the panel marks it with ▶.
  - **Selecting:** a click on a locator (on its flag, or its row in the panel) selects it and jumps there; a double-click on its flag, while paused, plays from it. `Ctrl + R` renames it in place, `Delete` deletes it and `Esc` deselects it.
  - **Loop to next locator** loops from a locator to the next one (or the end).
  - Previous / next buttons (◀ ▶) next to Set, as in Live; previous goes to the start before the first locator.
- _Built on 26 November 2026:_
  - Points, sections and saved loops are stored in the core (`markers` table, CRUD API).
  - The UI shows changes at once and rolls them back with a message if the core refuses them.
  - The side panel lists them in time order. Click jumps, double-click renames, the dot changes the colour (8 colours), and sections and saved loops can be looped over.
  - A loop becomes a section ("make a section from the loop") or a saved loop.
- Markdown comments anchored to a moment or a range and, later, to a bar (from the beat grid) or a note. Filterable side panel; clicking a comment jumps there.
- _Comments built on 26 November 2026:_
  - **Writing:** `C` starts a comment at the playhead, even while playing. It can be moved over the loop instead. `Ctrl + Enter` saves and `Esc` cancels; either way the keys go back to the player.
  - **Display:** Markdown via react-markdown, which never renders raw HTML. Times written in a comment ("repeat from 1:12.5") become links that jump there. Other links are shown but not followed, so the app's window never navigates away.
  - **Side panel:** a tab next to the markers' one. Comments can be filtered by text, ignoring accents. The ones about the moment playing are highlighted. Each one can be rewritten, deleted, or looped over when it covers a stretch.
  - **Bar anchors:** when a beat grid exists, comments show their bar/beat anchor (`c12.1` / `b12.1`) in the composer and list and can be filtered by bar.

### 4.4 Hybrid transcription

```
video ──► keyboard ──► notes from vision ──┐
  │                                        ├──► fusion ──► notes (editable)
  └─────► audio ─────► notes from audio ───┘                │
                                                            ▼
                                      harmonic analysis ◄── beats and bars
```

1. **Keyboard detection.** Locates the keyboard strip (periodic gaps between white keys, groups of 2 and 3 black keys), its geometry and its range. White keys are judged against what is near them, so a filmed keyboard lit from one side is found too, and they are also looked for in the brighter frames, where hands over a filmed keyboard hide fewer of them. The absolute octave is fixed by comparing with the notes detected in the audio; if that fails, the user calibrates it with two clicks.
2. **Notes from vision.** The **falling bars** just above the keyboard give the times. They all fall at the same speed (measured by lining up what changes between frames a little apart, so glitter and glows that stay put do not count), so every row of every frame tells when what covers it will reach the keyboard; adding up those looks gives each note's start and end **better than a frame** (a few milliseconds) and keeps repeated notes apart. A bar is flat colour or shaded evenly from one side, over a background taken from the darker frames (a key may be covered most of the video); specks and what few looks agree on (glitter) are not notes. Each key's colour is also compared with its colour at rest (Lab colour space, with hysteresis): a key lighting up confirms a falling note, calibrates where notes start sounding, and is enough for videos without falling bars; a key changing to a colour no note has is a hand over it. Frames where many keys change at once (titles, fades, end screens) are set aside. Notes are grouped by hue (k-means) to separate the **left and right hands**, which the user can reassign.
3. **Notes from audio.** A piano transcription model on ONNX provides velocity (dynamics), pedalling and notes that are not visible on screen.
4. **Fusion.** The offset between picture and sound is estimated, notes are paired, and the best of each source is combined: pitch and hand from vision; precise onset, velocity and pedal from audio. Each note carries a **confidence**, and the editor flags doubtful ones.
5. **Fallback.** If the video shows no notes, audio alone is used (without reliable hand separation).

Performance on a laptop without a dedicated GPU: vision is cheap, because only the keyboard strip is processed (cropped by ffmpeg), and the audio AI runs on the CPU (or on the integrated GPU through ONNX Runtime) in the background, with progress and cancellation.

### 4.5 Key, scales, accidentals and sheet music

What a pianist wants to know before reading a piece: its key signature, the scales it is built on and the accidentals they carry, and, when a free edition exists, the score itself. Chosen by you on 9 December 2026 in place of sheet music made from the notes: no rhythm or quantisation, no staves or voices, no score in sync with the video and no export.

1. **Looked up, not computed.** Each song's key and the other keys it passes through come from published sources: the key signature of an edition of the score and its changes, the publisher, reference works. Claude looks them up when songs are added and sets them through the API (`PATCH /videos/{id}`, after backing up the library); the user can set or correct them in the song's edit dialog. The app never guesses a key from the notes, so a song with no published key shows none.
2. **What is stored:** the main key, one of the 30 keys from 7♭ to 7♯ ("Eb major", "C# minor"), and up to 12 other keys, never repeating the main one (`videos.musical_key`, `videos.other_keys`). The core accepts the names in any case and with ♭ or ♯.
3. **What the UI derives from a key** (`musical-keys.ts`): the key signature and the accidentals it carries, in order (B♭ E♭ A♭); the scale, spelt for the key (F♯ or G♭); the relative key; and, for minor keys, the raised leading tone the music writes as an accidental (♮, or 𝄪 where the key signature already sharpens the note). Note names are in solfège in Spanish (Do, Re, Mi♭) and in letters in English (C, D, E♭).
4. **Where it shows:**
   - **In the library**, on each video's row, after the duration: "Mi♭ mayor · 3♭: Si♭ Mi♭ La♭ · +1 tonalidad" ("sin alteraciones" for C major and A minor). Clicking it opens the details: the key signature drawn on a grand staff, the relative key, the accidentals, the scale and the leading tone, and the same for each other key.
   - In the player's header, the same.
5. **Sheet music.** When a free edition of the score exists (in the public domain or under a free licence: Mutopia, Wikimedia Commons, mfiles; IMSLP asks for a captcha, so it is not used), Claude saves its PDF with the song through `PUT /videos/{id}/sheet-music`, with the address it came from; the user can also attach or replace one from the row's menu. The core takes only PDF files (a `%PDF-` header, at most 100 MB) and web addresses as sources, and keeps the file as `media/<id>/sheet-music.pdf`. It opens from the row's button in a dialog, and in the player in a pane beside the video, with its source above it. Scores under copyright are not saved.

### 4.6 Harmonic analysis (academic level)

Written by hand, not computed: chosen by you on 9 December 2026, like the key (4.5). Claude writes each song's analysis from its score (the edition saved with it) and from published analyses, and loads it through the API after backing up the library; the app keeps it and shows it, and never derives a chord from the notes or the sound. A song without a score has no analysis.

1. **Layers**, the three you chose:
   - **Chords and symbols:** a chord at each change, placed by bar and beat, with its symbol (`G7/B`, `F#ø7`, `Bb7`), inversions as slash chords.
   - **Numerals and functions:** its Roman numeral in the local key (`V65`, `viio7/V`, `N6`, `Ger`, `Cad64`) and its function (tonic, subdominant, dominant); applied dominants, mixture, the Neapolitan and augmented sixths are written as such.
   - **Cadences and non-chord tones:** perfect and imperfect authentic, half, plagal, deceptive and Phrygian cadences; modulations (by a pivot chord, direct, chromatic, enharmonic, sequential); passing and neighbour tones, suspensions, retardations, appoggiaturas, escape tones, anticipations, pedals and chromatic tones; voice-leading remarks (parallels, the leading tone, sevenths).

   Jazz harmony and scales for improvisation were dropped with it.
2. **What is stored:** one document per song (`harmonies` table, `GET`/`PUT`/`DELETE /videos/{id}/harmony`): a summary in Markdown, the time signature, the sources, and the sections in the order of the score, each with its bars, key, page of the score, summary in Markdown, and its chords, cadences, modulations, non-chord tones and voice-leading remarks, each with an optional note. Bars are the score's, pickups included as it counts them, and may start again within a document (a fugue after its prelude). The core refuses one that does not hold together (an unknown key, chords out of order, a chord or remark outside its section).
3. **Where it shows:** the **Analysis** tab (`Ctrl+3`): the songs on the left, analysed or not; for the one chosen, its summary, then each section as a card with its bars, key and a link to its page of the score, and its bars as cells holding their chords (symbol, numeral coloured by function, cadence, how many remarks). Clicking a bar lists its chords' notes, cadences, modulations and remarks. Each layer is shown or hidden, and the choice and the last song are remembered; numerals are typeset (`V⁶₅`, `viiø⁷/V`) and keys named in solfège in Spanish and in letters in English. The score opens in a pane beside it, at a section's page. The library's rows of analysed songs, and their menu, open it.
4. **Hearing it** (asked for on 12 December 2026): every chord plays on the piano samples (4.8) from a small button beside it in its bar (shown while the pointer is over the bar or the bar is selected) and in its remark; a cadence plays the chords leading to it (from a bar before, at most four); a section plays all its chords in turn, each until the next (at most a bar), lighting the one sounding. A chord sounds as its symbol, or its numeral in its key when the symbol is missing, voiced with the bass between E2 and D♯3 and the rest close together from F3. The chords and progressions written in the text ("La7", "Rem6", "Mi♭7/Sol", "ii – V⁷ – I") get a button too: names as they are, numerals in the key the text names right after them ("de Mi menor") or else the key in force where the text is.
5. **Scales** (asked for on 11 December 2026), a second tab beside the analysis: the scales of the song's keys (its main key, the others it passes through and those of its analysed sections), each major key with its major scale and each minor key with Hanon's two forms, harmonic (his "1") and melodic (his "2", up with the raised sixth and seventh, down as the natural minor). Each is drawn on a treble staff with its key signature, one octave up and back down, the right hand's fingers over the notes, the left hand's under them and the note names below, with the fingering of Hanon's _The Virtuoso Pianist_, No. 39 (G. Schirmer, 1928, in the public domain): read by hand off his pages, the top note taking the finger he gives it where the scale turns, the six keys he spells the other way (F♯ major as G♭ major) with his fingers for them. A test checks the fingering holds together: no thumb on a black key, and only a finger crossing over the thumb or the thumb passing under. A button plays the scale on the piano samples (4.8), both hands an octave apart or one, in sixteenths at ♩ = 40 to 120 (Hanon asks for 60 to 120), lighting the note sounding; tempo and hands are remembered. Any of Hanon's 24 keys can be opened below the song's.
6. **Connected to the player** (13 December 2026): when a song has both a harmonic analysis and a beat grid, the player shows the live current chord in its header (clicking it jumps to that bar in Analysis), `Alt+Shift+←/→` step between chord changes, and each section in Analysis has a button to open the player directly at the selected bar (`/videos/$videoId?bar=<n>`). Still not built: computed analysis, alternatives with confidence, jazz harmony and chord scales.

### 4.7 Note editor

- On the piano roll: select, move, lengthen, split, merge, delete and add notes, and change their hand or velocity. With undo and redo.
- Saving creates a **new revision** of the note set (history is kept).
- Low-confidence notes are highlighted so they can be reviewed first.

### 4.8 MIDI playback

- Sampled piano in the UI (Web Audio), synchronised with the playback clock: notes are scheduled about 100 ms ahead and re-synchronised on jumps and speed changes.
- Mixer: original audio and synthesised piano, mute or solo each hand, metronome with count-in from the tempo map.
- At slow speeds the synthesised piano sounds perfect, without the artefacts of stretched audio.

### 4.9 MIDI keyboard practice

- MIDI input is handled by the Rust core (midir), not Web MIDI, which WebKit on macOS does not support. Events reach the UI over WebSocket (`GET /midi/input`, built for MIDI learn in Phase 2).
- Modes: **wait** (the video stops until you play the right notes), **play along** with tolerance windows, hands-separate practice, and loops that speed up when you get them right.
- Per-section statistics: accuracy, timing deviation and progress over time. Latency calibration.

### 4.10 Theory and exams

Asked for on 11 December 2026: a tab with everything needed to understand the analyses (4.6), section by section, and a tab of questions to review it all.

1. **Theory** (`Ctrl+4`): eleven sections, to read in order: reading an analysis, the basics (notes, intervals, metre), scales and keys (with Hanon's fingering), chords, Roman numerals and functions, chromatic harmony, cadences, modulation, non-chord tones, voice leading, and form and texture. Each topic is written by hand in both languages, in Markdown kept in the UI's code (`features/theory/content`), with links to other topics and chords and numerals typeset in the text. Its examples are short passages written as text (`C3 E4 G4 C5 =I ^C, …`), drawn on a grand staff with the key signature, accidentals as a score writes them, the notes they point out, chord symbols and numerals, and played on the piano samples (4.8) with the chord sounding lit. A test checks every example against a small theory engine (`features/music/theory.ts`): each column's chord symbol and numeral give the same notes in its key, the notes sounding belong to that chord (or are pointed out as non-chord tones), and the bass is its bass. Under each topic, "In your songs" lists where it shows up in the user's analyses, each a link to that bar of the Analysis tab; and each remark of an analysis links back to the topic that explains it. A search box finds topics in either language.
2. **Exams** (`Ctrl+5`): an exam of 5 to 40 questions on the areas chosen (the theory's sections and the user's songs), with four options each, answered with the mouse or keys 1–4, each answer explained with links to the theory and to the bar of the song; then the score per area, a review, the mistakes to try again, and a history of past exams with the share of right answers per area (kept in the webview's storage). Questions come from three places: generators that make them up from the theory engine in random keys and chords (key signatures, relative keys, degrees, intervals, triads and sevenths, symbols, inversions and figures, numerals both ways, functions, applied dominants, mixture, the Neapolitan, augmented sixths, cadences, closely related keys, pivot chords, Hanon's fingering); the questions written by hand with each section; and the user's analyses (the key, the time signature, a cadence, a modulation, a non-chord tone or a chord's numeral at a bar; only chords whose symbol and numeral agree). Questions by ear (intervals, triads, scales, cadences moved to another key) play an example to name before showing it.
3. **Spaced repetition & custom questions** (13 December 2026): every answered exam question updates a local **SM-2 spaced-repetition** schedule (`segno.exams.srs`) so missed and due cards can be reviewed in dedicated sessions from the Exams tab, and users can author, edit and delete their own multiple-choice questions (`custom` area, `segno.exams.custom`). Still not built: grading user-written harmonic analyses.

### 4.11 Glossary

Asked for on 12 December 2026: a tab of words and concepts like _vamp_, reached from a small icon beside them wherever they are used, and asked in the exams.

1. **The tab** (`Ctrl+6`, `/glossary?term=<id>`): about 95 terms in seven categories (jazz and popular music, form and genres, texture and accompaniment, melody and ornaments, rhythm, tempo and character, dynamics and articulation), written by hand in both languages in the UI's code (`features/glossary/terms.ts`). Each has its headword in both languages, a one-line meaning that never names it, more in Markdown when it needs it, an example drawn and played like the theory's when sound explains it best, related terms, the theory topic that goes further, and "In your songs": the places in the user's analyses whose text uses it, each a link to its bar. A search box finds terms by headword, form or meaning in either language.
2. **Links:** each term lists the ways it is written in either language ("puente", "bridge"; "line cliché"), and the analyses' text, the theory and the exam explanations show a small book icon after the first one in each text, which opens its entry. A test checks every form belongs to one term, that no term is in a quarter of the theory's topics or more (a word used for something else), and every example sounds the chords it names. Questions and options leave them out, not to give the answer away.
3. **Exams:** a "Glossary" area with what a term means, which term a meaning describes, and, by ear, which of a dozen textures and rhythms (stride, walking bass, Alberti bass, habanera, trill…) an example plays; and, among the songs' questions, what a word the user's analysis uses means, with a link to that bar. Each links to its entry.

### 4.12 History

Asked for on 12 December 2026: a History tab (`Ctrl+7`, `/history/<period>?style=<id>&musician=<id>`) with the musical periods, styles, historical context and musician biographies behind the library's songs, linked with the songs, Theory, Glossary and Exams.

1. **The tab** (`features/history/`): opens on an initial index with an interactive chronological timeline showing the seven periods (Baroque, Pre-Classical, Classical, Romantic, Impressionism, Tango and Jazz), the eleven musicians' lifespans with public-domain portraits (`apps/ui/public/musicians/`, credited in `LICENSE.txt`), and the library's dated songs pinned by year, followed by period/style and musician index grids. Each period opens its historical and instrumental context, key traits, styles and full musician biographies, automatically listing matching songs from the user's library (`movement`, `style`, `artist`) with links to their analysis and player. The sidebar (collapsible, as in Analysis, Theory and Glossary) searches across periods, styles, musicians and songs in either language; the Analysis tab header links directly to the song's period or musician.
2. **Exams:** a "History" area (`history`) covering periods, dates, styles, musician portraits, chronology and curated context questions, plus personalised artist, movement and style questions inside "Your songs" (`songs`) for any song in the library with those details (skipping styles already named in the song's title). Each question links directly back to its entry in History.

## 5. Tech stack

| Layer          | Technology                                                                                                          | Licence                                   |
| -------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| App            | Tauri 2                                                                                                             | MIT / Apache-2.0                          |
| UI             | React, TypeScript, Vite                                                                                             | MIT                                       |
|                | TanStack Router and Query, Zustand, i18next                                                                         | MIT                                       |
|                | Tailwind CSS, shadcn/ui (Base UI)                                                                                   | MIT                                       |
|                | openapi-typescript + openapi-fetch (generated API client; TypeScript 5.9 until the generator supports TypeScript 7) | MIT                                       |
|                | PixiJS (if the piano roll ever outgrows Canvas 2D)                                                                  | MIT                                       |
|                | The webview's own PDF viewer (sheet music)                                                                          | Part of the system webview                |
|                | Tone.js or smplr, with piano samples (e.g. Salamander Grand Piano, CC BY 3.0)                                       | MIT                                       |
|                | Signalsmith Stretch (time-stretching, playback engine v2, if ever needed)                                           | MIT, to be confirmed                      |
| Core           | Rust, Tokio, Axum, sqlx (SQLite), utoipa, tracing                                                                   | MIT / Apache-2.0                          |
|                | object_store, midir, midly, rustfft                                                                                 | Permissive (MIT / Apache-2.0 / Unlicense) |
| External tools | yt-dlp                                                                                                              | Unlicense                                 |
|                | ffmpeg 9 (LGPL shared build from FFmpeg-Builds, OS hardware encoders)                                               | LGPL-2.1                                  |
|                | Deno (JavaScript runtime for yt-dlp)                                                                                | MIT                                       |
| Engine         | Python 3.13, uv, Pydantic                                                                                           | PSF / MIT / Apache-2.0                    |
|                | OpenCV (headless), NumPy, SciPy                                                                                     | Apache-2.0 / BSD                          |
|                | ONNX Runtime                                                                                                        | MIT                                       |
|                | mido, pretty_midi, mir_eval                                                                                         | MIT                                       |
|                | Beat This! (beats and bars, on ONNX Runtime; [ADR 0006](adr/0006-beats-and-sections.md))                            | MIT (code and weights)                    |
| Audio model    | Transkun V2 (on ONNX Runtime, weights from its PyPI wheel; [ADR 0005](adr/0005-audio-model.md))                     | MIT (code and weights)                    |

**Ruled out for licensing reasons**, unless the business model changes: madmom's models (CC BY-NC-SA), Rubber Band (GPL) and any GPL build of ffmpeg (which also rules out x264, hence the OS encoders for the seek proxy).

## 6. Repository layout

```
music/
├─ apps/
│  ├─ desktop/          Tauri 2 (src-tauri): window, startup, packaging
│  ├─ ui/               React UI (reusable on the web)
│  └─ server/           (future) cloud API
├─ crates/              Rust core: domain · storage · jobs · media · midi · api
├─ engine/              Python engine (uv)
│  ├─ src/segno_engine/ protocol · vision · audio · fusion · beats
│  ├─ notebooks/        prototypes and exploration
│  └─ tests/
├─ packages/
│  ├─ api-client/       TypeScript client generated from OpenAPI
│  └─ schemas-ts/       TypeScript types generated from schemas/
├─ schemas/             JSON Schema for jobs and artifacts (generated from the engine's models)
├─ eval/                evaluation harness (test videos are not committed)
├─ scripts/             developer scripts (git hook environment)
├─ docs/                PLAN.md and adr/ (decision records)
└─ .github/workflows/   CI
```

Phase 0 created `apps/ui`, `apps/desktop`, `crates/{domain,storage,api}`, `packages/api-client`, `engine` and `scripts`; Phase 1B added `schemas/` and `eval/transcription/`; Phase 2 added `crates/{jobs,midi}`; the other folders arrive with their phase.

Monorepo tooling: pnpm workspaces (plus Turborepo once there are enough packages to benefit), Cargo workspace (Rust), uv (Python), Biome (TypeScript lint and format) and lefthook for git hooks. Developer tools stay inside the repository: `node_modules`, `engine/.venv` and `.tools/`.

## 7. Quality: tests, evaluation and CI

- **Tests:** Rust with cargo-nextest (unit tests, and integration tests on a temporary SQLite); Python with pytest; UI with Vitest and Testing Library; Playwright for the UI in a browser and WebDriver (tauri-driver) for the packaged app.
- **Navigation performance:** the diagnostics overlay records jump, frame-step and shortcut latencies; a scripted benchmark on reference videos checks the budget before each release.
- **Attack evaluation:** `eval/attacks/evaluate.py` reads the note starts off a Synthesia keyboard (the keys that light up) and scores the attacks found in the audio against them. It is the first use of the Synthesia picture as reference data.
- **Transcription evaluation:** videos with reference MIDI and standard metrics computed with mir_eval: note F1 by onset, note F1 by onset and offset, and hand accuracy. Part of the set is **generated synthetically** by rendering known notes as Synthesia-style videos in varied styles (colours, speeds, backgrounds, effects, partial keyboards, frame rates and compression), which gives perfect reference data in unlimited quantity. Real videos drawn from a known MIDI file (many channels credit theirs, such as Bernd Krueger's piano-midi.de) are scored against it once its time is lined up with the video's; other real videos are checked by how far their falling bars and lit keys agree. `eval/transcription/evaluate.py` runs all three; metrics are compared on every change to catch regressions.
- **Harmonic analyses:** written by hand, so they are checked by hand: bar numbers and pages read off the score's PDF, chords against the notes and against published analyses (DCML, When in Rome). The core refuses a document that does not hold together: an unknown key, chords out of order, a chord or remark outside its section's bars.
- **CI (GitHub Actions):** formatting and linting (rustfmt, clippy, ruff, Biome), type checks (tsc, pyright), tests, a check that code generated from the contracts is up to date, a **licence audit** (cargo-deny, pip-licenses, pnpm licenses) and a Windows installer for each release.
- **Conventions:** English everywhere in the repository, Conventional Commits, SemVer, short-lived branches with PRs, and important decisions recorded as ADRs in `docs/adr/`.

## 8. Roadmap

Each phase ends with something usable and a verifiable exit criterion.

**Phase 0: Foundations** ✔ built on 24 November 2026

- Monorepo, toolchains, CI, linting, conventions and the first ADRs.
- End-to-end skeleton: Tauri starts the embedded Axum API, SQLite with migrations, OpenAPI → TypeScript client, and one screen showing real data.
- UI shell: layout, theme, i18n and the command registry (shortcuts and command palette).
- _Exit criterion:_ one command starts the whole app in development, and CI produces a Windows installer. (`pnpm dev` works locally; the CI workflow runs on the first push.)

**Phase 1A: Base app (features 1–4), navigation first**

1. Local file import and media preparation: seek proxy, thumbnails, waveform peaks and attacks. _(Done. Import: ffprobe, hard link or copy into the library, media served with Range requests. Preparation runs in the background with progress: waveform peaks, attacks, seek proxy, thumbnail sprite. Jumps and frame steps are within the budget; see 4.2.)_
2. The player with the full navigation layer: timeline, shortcuts, frame and attack stepping, tap-tempo grid, go-to, navigation history, return to start, replay and speed. _(Done:_
   - _play/pause, ±2 s, ±10 s, frame and attack stepping, start/end, speed and replay;_
   - _the switch to the proxy once it is ready;_
   - _the timeline (on two levels at first, one since 8 December 2026) with waveform, ruler, attacks, zoom, follow modes and hover previews;_
   - _the tap-tempo beat grid snapped to attacks, stepping by beat and bar, go-to, history, return-on-pause, and each video reopening as it was left._

   _See 4.2.)_
3. Markers, sections, A-B loops, pre-roll, count-in and speed trainer. _(Done:_
   - _points, sections and saved loops with a side panel;_
   - _A-B loops by key or Shift + drag, with snapping edges and a repetition counter;_
   - _pre-roll, count-in and speed trainer;_
   - _a wrap gap of 7–18 ms._

   _See 4.2 and 4.3.)_
4. Comments anchored to time. _(Done: Markdown, on a moment or a stretch, with time links, a filterable panel, on the timeline and in its hover preview; see 4.3.)_
5. YouTube downloads, chapters as markers, and the library (search, tags, remembered state). _(Done:_
   - _downloads with yt-dlp and Deno in a background queue, with progress by stage, retries, and cancellation by deleting;_
   - _chapters as sections;_
   - _search, tag filter, sorting, renaming, tags and deletion, in a list of one row per video;_
   - _ffmpeg, yt-dlp and Deno installed and kept up to date by the app itself._

   _See 4.1.)_

- Navigation is tried with real videos from the first build, then adjusted and measured.
- _Exit criterion:_ the navigation budget is met on your laptop, and you use the app daily to study.

**Phase 1B (in parallel): Vision transcription prototype** ✔ built on 29 November 2026

- Python CLI and notebooks: keyboard detection, key activation, falling bars, hand separation and MIDI output. _(Done as `segno-engine transcribe`:_
  - _the keyboard found in a still of the video, its keys named by the black keys' pattern and the octave guessed from its size (or given), filmed keyboards included;_
  - _falling bars timed to a few milliseconds, lit keys confirming them, and titles, fades, end screens, glitter and hands set aside;_
  - _hands by hue; `keyboard.json`, `notes.json` and a MIDI file with a track per hand._

  _The evaluation script and the synthetic videos took the notebooks' place. See 4.4.)_
- Tested on 3–5 real videos in different styles (starting with [this one](https://www.youtube.com/watch?v=7A12z9S4F8U)) and on synthetic videos with reference MIDI. _(Done:_
  - _eleven synthetic styles (480p to 1080p, 25 to 60 fps, 49 to 88 keys, photo, painting and plain backgrounds, shaded notes, a filmed keyboard with hands over it, falling bars or lit keys alone): onset F1 0.998 on average and 0.981 at worst (lit keys alone merge repeated notes), onsets 1–7 ms from the truth;_
  - _two real videos drawn from Bernd Krueger's MIDI files, scored against them: Bach's first Prelude and Fugue (pianoREADER, notes shaded from one side) onset F1 0.999, Für Elise (Piano Music Bros., Synthesia) 0.996, onsets 2–3 ms from the files' (median);_
  - _four itsRemco videos: 99.8 to 100 % of the falling notes confirmed by their keys lighting up;_
  - _the Wedding March (Piano Music Community: silver notes in glitter, keys lit white) is read from the falling notes alone;_
  - _Rondo alla turca (Rousseau, a filmed piano whose glow lights the neighbouring keys too): the keyboard is found under the hands, but only 63 % of the falling notes are confirmed, so its notes stay doubtful until the audio can check them (Phase 2)._

  _About four times faster than real time.)_
- _Exit criterion:_ onset F1 ≥ 95 % on clean Synthesia-style videos, and the `keyboard/v1` and `notes/v1` contracts frozen. _(Met on 29 November 2026: onset F1 0.999 and 0.996 on the real videos with reference MIDI. The contracts in `schemas/artifacts/` are frozen: any change to them takes a new version.)_

**Phase 2: Transcription inside the app** ✔ built on 8 December 2026

- On-demand engine install, job protocol and worker pool. _(Done:_
  - _`schemas/protocol/`: `job.start`, `job.progress`, `job.result`, `job.failed`; a worker per job, stopped to cancel it;_
  - _jobs, artifacts and revisions of the notes in SQLite; jobs left queued or running when the app closed run again;_
  - _the installer carries the engine as a bundle (its wheel and `requirements.txt` pinned with hashes, 60 KB); "Install transcription" in the player downloads uv (a tool installed on demand, then kept up to date), Python and the packages into `tools/engine/` and starts transcription, about 40 s and 100 MB the first time ([ADR 0004](adr/0004-engine-install.md)); an app update with a new engine installs it again by itself;_
  - _while developing, the repository's `engine/.venv`; with `SEGNO_TOOLS_DIR`, the bundle `pnpm engine:bundle` makes, to try the install._)
- Integrated vision and a piano roll in sync with the video. _(Done:_
  - _"Transcribe" in the player and the palette, with progress by stage, cancel and the reason of a failure;_
  - _the piano roll under the video, on the timeline's stretch and zoom, hands coloured, doubtful notes dashed, the keys sounding lit; click a note to play from it, `P` to show or hide it, drag its edge to resize it;_
  - _each transcription is a new revision of the notes, and MIDI export writes any revision._

  _A real video (Passwonky, 1:15 at 1080p60) transcribes in the app in about 45 s.)_
- Audio model (chosen after evaluating accuracy, CPU speed and licence), fusion and confidence. _(Done:_
  - _Transkun V2 (MIT) against Kong's high-resolution model on the sound of the Bach and Für Elise videos: onset F1 0.998 and 0.999 against 0.970 and 0.963;_
  - _run without PyTorch: the network's backbone on ONNX Runtime, the rest ported to NumPy, the same notes as PyTorch; its weights come from Transkun's wheel on PyPI, checked against their SHA-256, in a `model` step of the engine install (about 170 MB in all then, 250 MB with the beat model);_
  - _a `transcribe` job reads the picture and the sound at once (Passwonky: 57 s instead of 93 s), finds how far apart they are, and pairs their notes: onset and velocity heard, pitch, hand and end seen; notes found only once are less certain;_
  - _fused, the Bach and Für Elise videos score onset F1 0.998 and 0.999, ends 0.995 and 0.958; Rondo alla turca's doubtful notes fall from 975 to 349;_
  - _the pedals heard are stored (`pedals/v1`), drawn under the piano roll, held by the piano and written to the MIDI file; a video with no keyboard on screen is transcribed from its sound alone; the evaluation scores picture, sound and fusion on real videos ([ADR 0005](adr/0005-audio-model.md))._)
- Note editor with revisions and undo. _(Done:_
  - _`E` edits on the piano roll: click, Shift/Ctrl + click or a rectangle select; dragging moves notes in time and pitch and their ends lengthen them, snapping to beats, attacks, markers, other notes and the playhead (Alt: free); a double click adds a note;_
  - _`Delete`, `H` (hand), `Shift+↑/↓` (a semitone), `X` (split at the playhead), `Ctrl+J` (merge), `V` (mark right), velocity typed in; `Ctrl+Z` / `Ctrl+Shift+Z` undo and redo;_
  - _`N` / `Shift+N` walk the doubtful notes; a note the user touches becomes certain and theirs (`"user"` source);_
  - _`Ctrl+S` saves a new revision (`notes/v2`); a newer one made meanwhile (a transcription) is a conflict, saved over only if asked; earlier revisions load back into the editor; unsaved edits survive closing the app._)
- MIDI playback, per-hand mixer and MIDI export. _(Done:_
  - _`I` plays the notes, as edited, on a sampled grand piano (Salamander, CC BY 3.0) in time with the video: scheduled 150 ms ahead on the audio clock, mapped onto the video's and allowing for the output's latency, started again on every jump, pause and speed change;_
  - _the mixer under the timeline: the video's audio (`O`), the piano and each hand (Alt + click or the palette: one alone), and a metronome on the beat grid (`Shift+T`), each with its volume, remembered;_
  - _MIDI export writes any revision._)
- Navigation upgrades: automatic beats and bars, note-by-note stepping, suggested sections, MIDI input for MIDI learn, and playback engine v2 if the measurements call for it. _(Done:_
  - _"Detect bars" (header, grid menu, palette) runs an `analysis` job: Beat This! finds the beats and downbeats, missed beats are put back, and the meter and bar 1 come from the downbeats; spectral clustering on beat-synchronous features suggests the sections. 7–17 s for 1–4 minutes of sound; beat F 0.98–0.99 against the MIDI of two videos ([ADR 0006](adr/0006-beats-and-sections.md));_
  - _the grid is applied if the video has none, otherwise offered; the sections are suggested in the markers panel;_
  - _once a video has notes, `Shift+←/→` step through their onsets, a chord counting once;_
  - _MIDI learn through the core's MIDI inputs (4.2, hands-free control);_
  - _playback engine v2 is not needed (4.2, playback engine)._)
- _Exit criterion:_ from a downloaded video to a corrected MIDI file without leaving the app. _(Met on 8 December 2026: download, transcription, the note editor and MIDI export all run in the app.)_

**Phase 3: Key, scales, accidentals and sheet music** (instead of sheet music made from the notes, chosen on 9 December 2026)

- Each song's key and other keys, looked up in published sources and set by hand or through the API. The library's rows and the player show the key signature, the scale, the accidentals and the relative key, with the key signature drawn on a staff (4.5).
- A free edition's PDF saved with the song, read in a dialog from the library and in a pane beside the video.
- Not built: keys computed from the notes, rhythm and quantisation, staves and voices, a score in sync with the video, and MusicXML or PDF export.
- _Exit criterion:_ the library shows the right key signature and scale for every song whose key is published, and the score of those with a free edition opens in the app. _(Met on 9 December 2026: 12 of the library's 13 songs have their key, taken from their scores or from reference works, and 10 have their sheet music. Passwonky has no published key, and the scores of the Monk and Dinah videos are under copyright.)_

**Phase 4: Harmonic analysis, written by hand** ✔ built on 9 December 2026 (instead of computing it, chosen on 9 December 2026)

- Each song's analysis written from its score and published analyses, in three groups of layers: chords and symbols; numerals and functions; cadences, modulations, non-chord tones and voice leading (4.6).
- Kept in the core (`harmonies`), loaded through the API, and read in the Analysis tab beside the score.
- Added on 11 December 2026: the scales of each song's keys with Hanon's fingering, played on the piano, in a second tab (4.6).
- Added on 11 December 2026: a Theory tab with everything needed to read the analyses, its examples drawn and played, linked both ways with the analyses; and an Exams tab with questions made up from the theory, written by hand and taken from the user's analyses (4.10).
- Added on 12 December 2026: a Glossary tab of the words the analyses use, linked from wherever they appear and asked in the exams (4.11); the analyses' chords, cadences, sections and the progressions their text names played on the piano (4.6); and a History tab with chronological periods, styles, historical context and musician biographies linked to the library and included in the exams (4.12).
- Not built: analysis computed from the notes, the harmony lane under the video and chords as a navigation unit, jazz harmony and scales for improvisation.
- _Exit criterion:_ every song with a score has its analysis, checked against the score, and it reads well in the app. _(Met on 9 December 2026: the 10 songs with sheet music have theirs, 4 to 11 sections and 43 to 180 chords each, sourced from their editions, the DCML and When in Rome corpora and reference works. Dinah and I'm Confessin' (Monk) have no free score, so no analysis. Passwonky (Fats Waller) got its key and analysis on 11 December 2026 from a transcription of the 1936 recording that you provided, and Dinah (Monk) its score and analysis on 12 December 2026 from a transcription you found.)_

**Phase 5: Professional distribution** ✔ built on 13 December 2026 ([ADR 0007](adr/0007-distribution-and-updates.md))

- Proprietary licence (`LICENSE`), automated third-party permissive licence auditing (`deny.toml`, `scripts/check-licenses.mjs`, CI steps) and an in-app **About Segno & licences** dialog.
- Cross-platform support for Windows, macOS and Linux: `.tar.gz` (`uv` on macOS/Linux) and `.tar.xz` (`ffmpeg` LGPL shared on Linux) archive installation with Unix executable permissions and path/symlink traversal guards, macOS Homebrew `ffmpeg` discovery, `h264_videotoolbox` (macOS) and `h264_vaapi` (Linux) seek-proxy encoders, multi-platform Tauri bundle targets (`nsis`, `dmg`, `app`, `appimage`, `deb`), macOS `⌘` shortcut display/matching, external system PDF viewer button for Linux/macOS/Windows, and multi-platform CI.
- Configurable automatic updates (`tauri-plugin-updater` + `tauri-plugin-process`, free minisign verification, `SEGNO_NO_UPDATES=1` override, `.github/workflows/release.yml` creating draft multi-platform releases with `SHA256SUMS.txt` and `latest.json`, unsigned OS installers without paid certificates).
- 100 % local, zero-telemetry diagnostics: daily rotating logs (`tracing-appender`, 7 days max), sanitized Rust panic hook, React `ErrorBoundary`, offline diagnostics ZIP exporter (PII/token/URL scrubbing verified by unit tests, never reading `library.db`), and pre-filled GitHub issue launcher.
- Bilingual user guide (`docs/guide/es/README.md`, `docs/guide/en/README.md`) readable offline inside the app (`F1`, `Ctrl+K`, and About dialog).

Practice with a MIDI keyboard (wait mode, play-along, scoring) was Phase 5 until 9 December 2026, when the user dropped it. A MIDI keyboard still serves for MIDI learn (4.2).

**Phase 6: Cloud** (when needed)

- `apps/server`, PostgreSQL, S3, queue, GPU workers, accounts, sync and the web version.

## 9. Risks and mitigations

| Risk                                                                                                    | Mitigation                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| YouTube changes and breaks downloads                                                                    | yt-dlp with automatic updates; importing local files always works                                                                                                                       |
| Jumps and frame stepping feel slow on YouTube files (sparse keyframes)                                  | Seek-optimised proxy: within the navigation budget on the development laptop (4.2); the `bench` command checks it                                                                       |
| Loop gaps or poor sound at slow speeds                                                                  | Playback engine v2 (Web Audio + time-stretching)                                                                                                                                        |
| Shortcuts clash with the webview or with typing                                                         | Central command registry, WebView2 default shortcuts disabled, clear focus rules (`Esc` returns to the player)                                                                          |
| Wide visual variety (Synthesia, renders with effects, filmed pianos, partial keyboards, overlaid logos) | Manual calibration as a fallback, style profiles, a varied synthetic set and audio as a fallback                                                                                        |
| The key is ambiguous (relative keys, modal and blues pieces, frequent modulations, chromaticism)        | Taken from published sources (an edition's key signature and its changes, reference works), never guessed; other keys listed, not forced into one; left blank when nothing is published |
| Sheet music under copyright                                                                             | Only editions in the public domain or under a free licence are saved, with the address they came from; none for the rest                                                                |
| Harmonic analysis is ambiguous                                                                          | Written by hand from the score and published analyses, with the other readings in its notes where a passage allows several; its sources listed with it                                  |
| Packaging Python on Windows (size, antivirus false positives)                                           | Engine installed on demand with uv and a standalone Python, plus code signing; validated at the start of Phase 2                                                                        |
| AI model licences (many are "non-commercial")                                                           | Audit before adopting any model, and licence checks in CI                                                                                                                               |
| Performance without a dedicated GPU                                                                     | Crop to the keyboard strip, vectorised NumPy, light ONNX models and background jobs                                                                                                     |
| Audio/picture offset in some videos                                                                     | Automatic offset estimation and manual adjustment in the UI                                                                                                                             |
| Very large scope                                                                                        | Short phases with exit criteria; 1A and 1B are the only parallel tracks                                                                                                                 |

## 10. Development environment

Checked on your laptop (Windows 11, Intel i7-1255U, 16 GB RAM, Intel Iris Xe integrated GPU):

| Tool                                                          | Where                                                                   |
| ------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Git 2.42, Node 22.17, pnpm 11.10, Python 3.13.5, WebView2     | System (already present)                                                |
| Visual Studio Build Tools 2022 (C++) + Windows SDK 10.0.26100 | System: the only system-wide install, required by Rust and Tauri        |
| Rust 1.100.0 (rustup)                                         | User profile; the version is pinned in `rust-toolchain.toml`            |
| uv 0.13.9                                                     | User profile (winget)                                                   |
| Python packages                                               | `engine/.venv` (yt-dlp and Deno also in its `tools` group, for scripts) |
| ffmpeg 9.0 (LGPL), yt-dlp 2026.11.23, Deno 2.9.8              | `.tools/`, installed by `pnpm tools` (the app's own installer)          |

Without an NVIDIA GPU, everything is designed to run well on the CPU, with optional acceleration; the Intel GPU's Quick Sync encoder speeds up proxy creation.

## 11. Decision log

| Decision                       | Chosen                                                                                                                                   | Alternatives                                                            | Reason                                                                                                                            |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Goal                           | Local, cloud-ready                                                                                                                       | Personal use only; SaaS from the start                                  | No server costs or YouTube blocking, without closing the door to scaling                                                          |
| Top priority                   | Instant, comfortable navigation                                                                                                          | —                                                                       | Chosen by you: moving around the song is the core of studying it                                                                  |
| App                            | Tauri 2 + React/TypeScript                                                                                                               | Electron; web SaaS; PySide6                                             | Light, secure, cross-platform, mobile possible, UI reusable on the web                                                            |
| Local backend                  | Rust core + Python engine                                                                                                                | Everything in Python (FastAPI)                                          | Instant start-up, features 1–4 without Python, engine on demand, scalable workers                                                 |
| UI ↔ core                      | HTTP + WebSocket on localhost with a token                                                                                               | Tauri IPC (commands)                                                    | The same API will serve the web version; the local port is protected with a token and a Host check                                |
| Playback media                 | Seek-optimised proxy (keyframe ≤ 15 frames apart, GPU encoder or OpenH264)                                                               | Playing the downloaded file directly                                    | Jumps and frame steps about 10× faster (measured, 4.2); keeps ffmpeg within the LGPL                                              |
| Attack detection               | Log filtered spectral flux, attacks ≥ 50 ms apart                                                                                        | SuperFlux as published                                                  | F 0.95 against 0.83 on real piano (measured, 4.2): a piano has no vibrato to filter out                                           |
| Timeline drawing               | Canvas drawn outside React, every animation frame                                                                                        | SVG or DOM elements per tick                                            | 60 fps while playing and zooming, with thousands of attacks                                                                       |
| Player state                   | A runtime class outside React plus a Zustand store per video                                                                             | React state and effects                                                 | Commands, timeline and loop engine share it without re-renders; seeks feed the history in one place                               |
| Saved study state              | One validated JSON document per video, every field with a default                                                                        | A column per setting                                                    | Grows with the player without migrations; older documents still load                                                              |
| Beat grid                      | Tapped beats snapped to attacks, extrapolated at the ends                                                                                | A single tempo and offset                                               | Keeps rubato (jazz ballads), and tapping only a few bars still gives a whole grid                                                 |
| Playback engine                | Native `<video>` first; Web Audio + time-stretching if measurements require it                                                           | Web Audio from day one                                                  | Start simple, upgrade on evidence                                                                                                 |
| Beat grid before transcription | Tap tempo                                                                                                                                | Wait until Phase 2                                                      | Musical navigation from the first version                                                                                         |
| Transcription                  | Hybrid vision + audio                                                                                                                    | Vision only; audio only                                                 | Precision and hands from vision, plus dynamics, pedal and fallback from audio                                                     |
| Sheet music                    | A free edition's PDF, found online and saved with the song, read in the webview's PDF viewer (9 December 2026)                           | Verovio from the notes, in sync with the video; MusicXML and PDF export | Chosen by you: a published edition, and its key and accidentals, rather than a score engraved from a transcription                |
| Key                            | Looked up in published sources and set by hand or through the API (9 December 2026)                                                      | Computed by the engine from the notes                                   | Chosen by you: a published key is right; a computed one is a guess                                                                |
| MIDI keyboard practice         | Dropped (9 December 2026)                                                                                                                | Wait mode, play-along and scoring (old Phase 5)                         | Chosen by you                                                                                                                     |
| AI inference                   | ONNX Runtime                                                                                                                             | PyTorch in production                                                   | Small package, good CPU performance, GPUs from any vendor                                                                         |
| MIDI input                     | Rust core (midir)                                                                                                                        | Web MIDI                                                                | Works the same on Windows and macOS (WebKit has no Web MIDI)                                                                      |
| Harmony in v1                  | Academic level, written by hand from each song's score and published analyses (9 December 2026)                                          | Computed from the notes (music21, rules, AugmentedNet); functional only | Chosen by you: a reading checked against the score is right; a computed one is a guess, as with the key                           |
| Showing the analysis           | A tab of its own: each section's bars as cells, layers shown or hidden, the score beside it (9 December 2026)                            | A harmony lane under the video                                          | Chosen by you; the analysis counts bars of the score, not seconds of the video                                                    |
| Storing the analysis           | One JSON document per song in a `harmonies` table, checked by the core when saved                                                        | An artifact file; a table per layer                                     | Written and replaced whole, read whole; no job makes it                                                                           |
| Scale fingering                | Hanon's, _The Virtuoso Pianist_ No. 39, one octave up and down, kept in the UI's code (11 December 2026)                                 | Computed fingering; another method's; stored per song                   | Asked by you; Hanon's is in the public domain and the usual reference; the same 24 keys for any song: data, not a document        |
| Theory content                 | Written by hand in both languages in the UI's code; examples as text, checked by a test against a small theory engine (11 December 2026) | Markdown files; a theory library (Tonal, music21)                       | Typed, versioned with the app and translated side by side; a few hundred lines of theory are all the checks need                  |
| Exam questions                 | Made up from the theory engine with a seed, plus hand-written ones and the user's analyses (11 December 2026)                            | A fixed bank of questions                                               | Every exam is different, in any key; the analyses make the questions personal; a seed makes them testable                         |
| Priority                       | Base app + vision prototype                                                                                                              | Base first; transcription first                                         | A useful app early, and the most uncertain part validated early                                                                   |
| Licences                       | Proprietary (all rights reserved); permissive third-party dependencies only (13 December 2026)                                           | Open source (MIT, Apache, GPL)                                          | Keeps distribution under the author's control while third-party dependencies and assets stay audited in CI                        |
| Language                       | English for code, comments, commits and docs; UI in Spanish and English                                                                  | Spanish documentation                                                   | Chosen by you                                                                                                                     |
| Name                           | Segno (`io.github.danpingar.segno`)                                                                                                      | Rubato; Leggio                                                          | Chosen by you: the score's "jump back here" sign suits a navigation-first app                                                     |
| UI components                  | shadcn/ui on Base UI                                                                                                                     | shadcn/ui on Radix; React Aria                                          | shadcn's current default, maintained by the original Radix authors                                                                |
| JSON naming                    | `snake_case` ([ADR 0002](adr/0002-http-api-conventions.md))                                                                              | camelCase                                                               | One naming scheme across Rust, Python and TypeScript                                                                              |
| Developer tools                | Project-local (`node_modules`, `engine/.venv`, `.tools/`)                                                                                | Global installs                                                         | Chosen by you: reproducible, nothing leaks into the system except the C++ build tools                                             |
| YouTube downloads              | yt-dlp's standalone executable + Deno, run by the core                                                                                   | yt-dlp as a library in the Python engine                                | Features 1–4 without Python, as planned; the executables update without a new app release                                         |
| Tags                           | A `video_tags` table                                                                                                                     | A JSON column in `videos`                                               | Tag filters and counts in SQL, and renaming a tag everywhere in one statement                                                     |
| Installing the tools           | The core downloads them from GitHub releases, checking SHA-256; `pnpm tools` runs the same code                                          | Bundling them in the installer; yt-dlp's `-U`                           | A small installer, yt-dlp updated within a day of a YouTube change, one source of truth for the app, CI and development           |
| HTTP client for the installer  | reqwest with the system's TLS (SChannel on Windows)                                                                                      | rustls with aws-lc-rs                                                   | The system's certificates and proxies, and no C toolchain beyond what Tauri already needs                                         |
| Note times from the picture    | Falling bars timed by when each row reaches the keyboard, every look added up; lit keys confirm                                          | Lit keys alone; following each bar                                      | Times within a few milliseconds instead of a frame, repeated notes kept apart, noise averaged away                                |
| Vision libraries               | NumPy on frames decoded by ffmpeg                                                                                                        | OpenCV                                                                  | Array arithmetic is all it needs: smaller, permissive licence, nothing to compile                                                 |
| Artifact schemas               | Pydantic models in the engine generate `schemas/artifacts/`; a test keeps them current                                                   | JSON Schema written by hand                                             | One definition, validated when read and written, that cannot drift from the files                                                 |
| MIDI files                     | Written directly (a few dozen lines), in the engine and the core; mido only reads references                                             | mido; midly                                                             | A small, stable format; any revision of the notes exports, not only what the engine wrote                                         |
| Engine workers                 | A worker process per job, stopped to cancel it; one job at a time                                                                        | A long-lived pool; cancel messages                                      | Cancelling is instant and certain, nothing leaks between jobs; starting Python costs a second against minutes of work             |
| Cancelling a job               | Only the engine's run is stopped; saving its result is never interrupted                                                                 | Stopping the whole job wherever it is                                   | A cancel never leaves a revision whose files are gone                                                                             |
| Installing the engine          | On demand with uv: the installer's wheel and hashed requirements, Python downloaded by uv                                                | PyInstaller in the installer; the system's Python                       | A small installer, the same pinned packages as development, nothing in the user's Python ([ADR 0004](adr/0004-engine-install.md)) |
| Piano roll                     | Canvas 2D sharing the timeline's view                                                                                                    | PixiJS (WebGL); a vertical, Synthesia-like roll                         | The timeline proved Canvas 2D fast enough; one horizontal axis for waveform, attacks, markers and notes                           |
| The user's notes               | `notes/v2`: `notes/v1` plus a `"user"` source; the core reads both and writes v2                                                         | Adding the source to the frozen `notes/v1`                              | Frozen contracts stay frozen (readers refuse what they do not know); reviewed notes stay told apart from guesses                  |
| Saving edits                   | The whole note set as a new revision, its parent required to be the newest (else 409)                                                    | Patches of changed notes; last save wins                                | Revisions stay whole files any tool can read; a transcription ending mid-edit is never silently overwritten                       |
| Undo in the editor             | Snapshots of the immutable note array, up to 200; drafts kept in the browser                                                             | Command objects with inverses                                           | Simpler and exact: edits share unchanged notes, so a snapshot costs one array                                                     |
| Piano sound                    | Salamander Grand Piano, a sample every minor third (2 MB of MP3), shipped with the UI                                                    | A SoundFont synth; samples downloaded on demand                         | Real piano sound offline at once; CC BY only asks for credit; more velocity layers can come later                                 |
| Piano timing                   | Video clock mapped onto the audio clock, re-anchored past 40 ms of drift; 150 ms look-ahead                                              | Starting each note from a timer when it is due                          | Timers jitter by tens of milliseconds; the audio clock places every note to the sample                                            |

## 12. Open questions

1. **More test videos.** Phase 1B tried eight videos in five styles (itsRemco, pianoREADER, Piano Music Bros., Piano Music Community, Rousseau). Still untried: a keyboard shown only in part. Videos drawn from a MIDI file that can be found (many credit piano-midi.de) are the most useful, because they can be scored.
2. **Hands-free hardware.** Do you have a MIDI keyboard (MIDI learn, built in Phase 2 but not tried with a device yet) or a Bluetooth page-turner pedal? Nothing is blocked until then.
3. **Repository licence.** Decided (13 December 2026): **proprietary (all rights reserved)**; see `LICENSE` and `deny.toml`. Third-party dependencies and assets remain strictly permissive (LGPL only as separate runtime tools such as `ffmpeg`), audited automatically in CI.
