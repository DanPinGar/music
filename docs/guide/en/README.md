# Segno User Guide

Segno is a desktop application for studying Synthesia-style piano videos and piano repertoire: import or download videos, jump anywhere instantly by bar, beat, frame or note attack, build loops and Ableton-style locators, transcribe notes locally with AI, study harmonic analyses, theory, music history and glossary terms, and review everything in interactive exams.

All your videos, notes, comments and analyses stay **100 % local** on your computer — no accounts and no telemetry.

---

## 1. Installation & getting started

Every Segno release ships with a `SHA256SUMS.txt` file so you can verify each installer before running it. Current installers do not use paid Windows/Apple OS code-signing certificates, so your operating system asks for a one-time confirmation the first time you open Segno.

### Windows (`Segno_*_x64-setup.exe`)

1. Download the `.exe` (NSIS) installer. To verify its checksum in PowerShell:

   ```powershell
   Get-FileHash .\Segno_0.1.0_x64-setup.exe -Algorithm SHA256
   ```

   and compare the digest with `SHA256SUMS.txt`.
2. When you launch the installer, Windows SmartScreen displays _"Windows protected your PC"_. Click **More info**, then **Run anyway**.
3. Follow the installer wizard; Segno will appear in your Start menu.

### macOS (`Segno_*_aarch64.dmg` for Apple Silicon · `Segno_*_x64.dmg` for Intel)

1. Open the `.dmg` file and drag **Segno** into **Applications**.
2. On first launch, macOS Gatekeeper warns that the app is not notarised:
   - **Right-click** (or `Control + click`) **Segno** in Applications and choose **Open** → **Open**.
   - On macOS Sequoia or later, if only a close button appears, open **System Settings → Privacy & Security**, scroll to the Segno notice, and click **Open Anyway**.
3. **FFmpeg on macOS:** Segno downloads `yt-dlp`, `Deno` and `uv` automatically, while using the system `ffmpeg` on macOS (Homebrew paths are detected automatically even when launched from Finder). Install it once in Terminal:

   ```bash
   brew install ffmpeg
   ```

### Linux (`.AppImage` and `.deb`)

- **AppImage** (recommended for automatic in-place updates):

  ```bash
  chmod +x Segno_*.AppImage
  ./Segno_*.AppImage
  ```
- **`.deb` package** (Ubuntu / Debian):

  ```bash
  sudo apt install ./Segno_*.deb
  ```
- **Sheet music PDF viewer:** if your Linux distribution's embedded WebKitGTK viewer cannot render a PDF inline, click **Open in system viewer** inside the sheet music dialog to open the PDF in your default desktop reader.

### External tools & analysis engine

- On first launch, Segno installs the required external tools automatically inside its data folder (`ffmpeg` on Windows and Linux, plus `yt-dlp` and `Deno`), verifying each download's official SHA-256 digest. Inspect or update them anytime via `Ctrl+K` → **Show the external tools**.
- The **Python analysis engine** (transcription and beat/section detection) is installed on demand the first time you click **Transcribe** or **Detect bars** (~250 MB once; updated automatically whenever a newer Segno release updates the engine bundle).

### Where your library lives & how to back it up

Your entire library (`library.db`, videos, seek proxies, PDF scores, note transcriptions and harmonic analyses) lives in a single folder:

| Operating system | Library folder                                                    |
| ---------------- | ----------------------------------------------------------------- |
| **Windows**      | `%APPDATA%\io.github.danpingar.segno\library`                     |
| **macOS**        | `~/Library/Application Support/io.github.danpingar.segno/library` |
| **Linux**        | `~/.local/share/io.github.danpingar.segno/library`                |

You can view the exact path by hovering over or clicking **Segno** in the top bar (**About Segno & licences**). To back up your library, close Segno and copy that folder to another drive; to restore, place it back before launching Segno.

---

## 2. Library (`Ctrl+1`)

- **Import local videos:** click **Import video** (`Ctrl+O`) or drag and drop video files (`.mp4`, `.mkv`, `.webm`, `.mov`, `.avi`) anywhere onto the window.
- **Download from YouTube:** click **Download from YouTube** (`Ctrl+D`) or paste a URL to download up to 1080p, automatically importing chapters as sections.
- **Metadata, collections & study progress:** open **Edit…** on any song to set its title, artist, publication year, period/movement, style, tags, primary key and modulations. Organise repertoire into **collections** from the library bar or row menu; each thumbnail displays a subtle bar showing how far you have studied.
- **Sheet music PDFs & MIDI / MusicXML import:** from any song's menu you can attach a PDF edition or import a `.mid` / `.musicxml` file directly as an editable note revision without transcribing.

---

## 3. Studying in the player (`Ctrl+2`)

Segno prepares a seek-optimised proxy in the background (keyframes ≤ 15 frames apart), along with a waveform and detected note attacks.

### Fast, precise navigation

- **Play / pause:** `Space` (with optional return-to-start on pause).
- **Speed:** `-` / `+` in 5 % steps and `0` to reset to 100 %; remembered per song.
- **Fine stepping & chord changes:** `←` / `→` by seconds, beat or bar; `,` / `.` frame by frame; `Shift+←` / `Shift+→` by detected note attack; `Alt+Shift+←` / `Alt+Shift+→` by chord change when the song has both a harmonic analysis and a beat grid. The current chord appears in the player header and links to that bar in **Analysis**.
- **Audible scrubbing:** dragging the timeline playhead plays short audio grains so you can locate note attacks by ear (toggleable from `Ctrl+K`).
- **Go to (`Ctrl+G`):** type a timestamp (`1:23.5`), bar (`b32` or `b32.3`), frame (`f740`), locator name or comment text.
- **Jump history:** `Alt+←` and `Alt+→` step back and forward through recent jumps.
- **Trim:** focus on a middle section without altering the original file; the clock starts at `0:00` at the trim start.

### Beat grid, locators, loops & comments

- **Beat grid:** tap the beat with `T` (_tap tempo_) or run **Detect the beats, bars and sections** with the analysis engine.
- **Ableton-style locators:** press `M` (even while playing) or right-click the timeline to add locators and sections. Keys `1–9` jump to them (honouring **pre-roll** when enabled); with **quantisation** on, jumps wait for the next beat, bar or phrase so you stay in time.
- **A-B loops & speed trainer:** mark loop bounds with `A` and `B` (and nudge loop edges with `Alt+A`/`Shift+A` and `Alt+B`/`Shift+B`), enable **pre-roll** or **count-in**, and turn on the **speed trainer** to increase tempo gradually on every pass.
- **Timestamped & bar-anchored comments:** press `C` to write Markdown notes anchored to a moment or loop; when a beat grid exists, comments display their bar/beat anchor (`b12.1`) and can be filtered by bar, while timestamps like `1:23.5` become clickable links.
- **Focus mode, custom shortcuts & hands-free control:** press `F` to hide all bars. Press `?` to browse and **customise any keyboard shortcut** or configure **MIDI learn** (bind any key or pedal on your MIDI keyboard to any Segno command). On macOS, `Ctrl` shortcuts are displayed and triggered with `⌘`.

---

## 4. Transcription, note editor & piano mixer

- **Transcribe:** combines vision analysis of the on-screen keyboard (falling bars and automatic left/right hand split) with the local **Transkun** ONNX audio model for dynamics, sustain pedal, and videos without a visible keyboard.
- **Piano roll & note editor:** expand the piano roll beneath the timeline to inspect and edit pitches, durations and hands (`L`/`R`), split or merge notes, jump across doubtful notes, and save new note revisions with full undo/redo.
- **Sampled piano mixer:** play your transcribed notes through the **Salamander Grand Piano** in tight sync with the video (crisp even at slow speeds, without time-stretching artefacts). Mute or solo left/right hands and toggle the metronome.
- **MIDI export:** export any revision of the notes as a standard `.mid` file.

---

## 5. Music study (Analysis, Theory, History, Glossary & Exams)

- **Analysis (`Ctrl+3`):** view each song's hand-written harmonic analysis bar by bar, toggle analytical layers, click chords to hear them, jump straight from any bar into the player, read the score PDF alongside, and practise **the scales of its keys with Hanon No. 39 fingering**.
- **Theory (`Ctrl+4`):** structured lessons explaining every concept used in the analyses, complete with playable examples and links to exact bars in your songs.
- **Exams (`Ctrl+5`):** dynamically generated quizzes by topic (theory, ear training, your repertoire, music history and **your own custom questions**) with a local **SM-2 spaced-repetition** review schedule and per-topic accuracy tracking.
- **Glossary (`Ctrl+6`):** interactive musical dictionary (_vamp_, _stride_, _stretto_, _morendo_…) with audio examples and occurrences across your analyses.
- **History (`Ctrl+7`):** overview index with a zoomable chronological timeline (periods, composer lifespans with public-domain portraits, and your dated songs) plus dedicated pages for each period, style and musician.
- **Collapsible sidebars:** every study tab lets you collapse its sidebar to give content maximum horizontal space.

---

## 6. Updates, local diagnostics & troubleshooting

### Updates

- When an update channel is configured in a release build, Segno checks quietly once a day and verifies every update cryptographically with a **minisign** signature.
- You can also check manually via `Ctrl+K` → **Check for updates** or from **About Segno & licences**.
- Windows (NSIS) and Linux (AppImage) update in place and prompt to restart. Unsigned macOS builds notify you and open the downloads page for the new `.dmg`.

### Local diagnostics (zero telemetry) & reporting issues

If something goes wrong:

1. Run `Ctrl+K` → **Export diagnostics bundle (ZIP)** (or click the button in **About Segno & licences** or on the error recovery screen).
2. Choose where to save the ZIP. It contains recent daily logs (up to 7 days), any sanitized crash dump, and `system-info.json` (Segno version, OS/arch, SQLite schema version, and tool/engine states).
3. **Privacy by design:** user profile paths (`<USER>`), loopback session tokens (`<REDACTED>`) and YouTube URLs (`<URL_REDACTED>`) are automatically scrubbed. The bundle **never includes** `library.db`, song titles, sheet music, comments or harmonic analyses.
4. Run `Ctrl+K` → **Report an issue** to open a pre-filled GitHub issue draft that you review before submitting (and attach the ZIP if helpful).

### Common issues

- **"Windows protected your PC" or "macOS cannot verify the developer":** expected for installers without paid OS certificates; follow Section 1 and verify the file hash against `SHA256SUMS.txt`.
- **Cannot import videos on macOS:** install `ffmpeg` via `brew install ffmpeg` and restart Segno.
- **YouTube download errors:** YouTube changes frequently. Open `Ctrl+K` → **Show the external tools** and click **Check for updates** to update `yt-dlp`.
- **Transcription engine install failed:** make sure you have internet access during the first-time engine install, or export a diagnostics ZIP to inspect the error details.
