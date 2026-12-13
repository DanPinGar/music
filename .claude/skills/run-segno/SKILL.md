---
name: run-segno
description: Build, run, launch, drive, screenshot or smoke-test the Segno desktop app (Tauri 2 + React UI in WebView2 + embedded Rust API) on Windows, or run its core API and Python engine on their own. Use when asked to start Segno, check a UI or API change in the real app, import or play a video in it, take a screenshot of it, or poke the running app or its API.
---

Segno is a Tauri 2 desktop app: a React UI in WebView2 that talks to a Rust core API embedded
in the same process (random port and token on every run), plus a Python engine. Drive it with
`.claude/skills/run-segno/driver.mjs`: it launches the real app with WebView2's DevTools port
open, attaches Playwright over CDP and runs commands read from stdin. Every launch uses a fresh
test library in `target/run-segno/library`, never the user's own. Verified on Windows 11, the
only platform set up so far.

All paths are relative to the repository root.

## Prerequisites

Windows 11 with Node 22.12+ and pnpm 11. The rest was installed with:

```powershell
winget install --id Microsoft.VisualStudio.2022.BuildTools --exact --source winget --accept-source-agreements --accept-package-agreements --override "--passive --wait --norestart --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
winget install --id Rustlang.Rustup --exact --source winget --accept-source-agreements --accept-package-agreements
winget install --id astral-sh.uv --exact --source winget --accept-source-agreements --accept-package-agreements
```

The Build Tools install asks for administrator rights once (UAC). `rust-toolchain.toml` pins
Rust; rustup installs that version on first use. Restart VS Code and terminals afterwards
(see Gotchas).

## Setup

```bash
pnpm install                              # JS dependencies, playwright-core for the driver, git hooks
uv sync --directory engine --all-groups   # engine/.venv with dev tools, yt-dlp and Deno
pnpm tools                                # ffmpeg, yt-dlp and Deno into .tools/ (`pnpm tools --update` updates them)
```

## Run (agent path)

One-shot check, the first thing to run after a change:

```bash
node .claude/skills/run-segno/driver.mjs --smoke        # dev mode: Vite + cargo run, ~25 s once Rust is built
node .claude/skills/run-segno/driver.mjs --smoke prod   # built app: real CSP and origin, ~25 s
```

It prints `PASS`/`FAIL` for 66 checks:

- the app bar knowing the core's version (fed by the API), the `Ctrl+K` palette running a command, the `?` dialog (where
  MIDI learn opens the core's MIDI socket, then closes it), `Ctrl+2`/`Ctrl+1` and the language
  toggle;
- `GET /videos` with the session token and importing a 5-second 60 fps clip made with ffmpeg,
  with a plucked note every half second from 0.5 s to 4.5 s;
- the core preparing it in the background (waveform peaks, attacks, seek proxy, thumbnail
  sprite) and serving the thumbnails and peaks;
- the player switching to the seek proxy and loading it;
- `Space` playing and pausing, `.` stepping exactly one frame, `→` jumping the 2 s chosen in
  the step menu and `-` slowing to 95 % (the speed chip marked as changed) until `=` brings back
  100 %;
- the timeline: waveform drawn and 9 attacks for the 9 notes, `Shift+→`/`Shift+←` landing on
  the notes, a click on it (showing the whole clip) jumping there, `Ctrl` + wheel zooming and
  `Ctrl+0` showing the whole clip, and the hover preview showing the exact frame;
- studying:
  - tapping `T` builds a beat grid, and `S` then `→` steps by beat;
  - `G` goes to a typed time;
  - `Alt+←`/`Alt+→` move through the history;
  - `M` adds a locator and `1` jumps to it;
  - `A`/`B` set a loop that wraps round (its wrap gaps are printed);
  - after a reload the video reopens with its loop, grid and markers;
- timeline gestures: Shift + drag makes a loop whose edges drag and snap to the attacks (`Alt`:
  free), a double-click adds a marker, and return-on-pause goes back to where playback started;
- the trim: `Shift+Home`/`Shift+End` cut the clip at the playhead, then `Ctrl+0`, `Home` and
  playback stay inside it and the clock reads `0:00.0 / 0:02`; after a reload the video keeps
  it, `GET /videos` lists it (the library shows its length), and the palette removes it;
- locators, as in Ableton Live: with the quantization at a bar, `1` while playing waits for the
  next bar line of a tapped grid before jumping; a click in the timeline's ruler plays from
  there; the right-click menu adds a locator, makes it the song start (Play from elsewhere
  starts there, `Shift+Space` plays from where it is) and deletes it;
- `F` hides every bar (app bar, player header, timeline, transport) for only the video, and
  brings them back;
- comments: `C` writes one in Markdown at the playhead, `Ctrl+Enter` saves it and gives the keys
  back, a time written in it jumps there, and the hover preview shows it;
- the library, back from the player: the clip is a row (name on one line, duration, small
  picture at the end), its `···` menu edits its song (title, artist, year, movement and style, shown as "song · artist · year · movement · style") and tags, `/` searches by title and tags, `Ctrl+D` opens the download dialog
  and refuses a link that is not YouTube's but takes one from a YouTube mix (with uv missing:
  downloads never wait for it), and deleting the clip removes it and its files;
- keys and sheet music: the edit dialog sets the song's key (E♭ major) and another key it
  passes through (C minor); the row shows "Mi♭ mayor · 3♭: Si♭ Mi♭ La♭ · +1 tonalidad", and a
  click on it the key signature drawn on a staff (`data-signature` -3) and the scale; a one-page
  PDF given through `PUT /videos/{id}/sheet-music` opens from the row in a dialog, in the
  webview's PDF viewer, served with the token; and in the player the header shows the key and
  the sheet music opens and closes in a pane beside the video;
- harmonic analysis: a four-bar analysis given through `PUT /videos/{id}/harmony` shows in the
  Analysis tab (`Ctrl+3`) bar by bar, its chords with their numerals (`V65/V`), a bar's four
  remarks listed when it is clicked, the numerals hidden and shown again by their layer button,
  and the library's row then links to it;
- hearing the analysis: the section's play button plays its chords in turn on the piano, each
  lit while it sounds, and stops when clicked again; a chord's own button (shown once its bar is
  selected) plays it; and the chords and progressions its text names ("Si♭7", "I – IV – V65/V –
  V7 – I") get a button that plays them;
- scales: the Analysis tab's Scales tab shows the clip's three scales (E♭ major, then C minor
  harmonic and melodic) with Hanon's fingering (E♭ major's right hand
  `2 1 2 3 4 1 2 3 2 1 4 3 2 1 2`), and its play button loads the piano samples, plays it,
  lights its notes one by one and stops when clicked again;
- theory: the book icon on the analysis's cadence opens its topic in the Theory tab, whose first
  example plays on the piano with its chord lit, and which lists the clip's cadence under "In
  your songs", a link back to bar 4 of the analysis, selected; `Ctrl+4` opens the tab;
- glossary: the icon after "vamp" in the analysis's summary opens its entry in the Glossary tab,
  which lists the clip under "In your songs", a link back to bar 1, selected; `Ctrl+6` opens
  the tab;
- history: `Ctrl+7` opens the History tab, showing chronological periods, styles, musician
  biographies and the clip listed under Jazz;
- exams: `Ctrl+5` opens the Exams tab, and a five-question exam on the basics, the glossary,
  history and the clip's analysis, answered with `1` and `Enter`, marks each answer, ends with
  its score and review, and goes into the history;
- the tools dialog, opened from the palette, lists ffmpeg, yt-dlp, Deno and uv, and the core
  reports them as external (it leaves the repository's `.tools` alone and installs nothing; uv,
  installed only for the engine, may be missing);
- clicking the Segno title opens the About & third-party licences dialog (`[data-testid=about-dialog]`),
  its guide button (and `F1`) opens the built-in offline bilingual user guide
  (`[data-testid=guide-dialog]`), and daily rotating logs are written under `SEGNO_LOGS_DIR`
  (`SEGNO_NO_UPDATES=1` keeps update checks silent during smoke runs);
- transcription, when the core found the analysis engine (`engine/.venv`, made by
  `uv sync --all-groups`): the engine draws an 8-second falling-notes clip of 32 known notes
  (`target/run-segno/synth-notes.mp4`), "Transcribe" in the player reads all 32 into the piano
  roll, and the MIDI file is served; then the note editor: `E` edits, `Ctrl+A`, `Delete` and
  `Ctrl+Z` select, delete and bring back every note, a double click on the empty top row adds
  one, and `Shift+↑` then `Ctrl+S` save them all as revision 2, the user's; and `I` loads the
  piano samples and plays the notes started in two seconds of playback; without the engine it
  prints `SKIP`;
- no console errors or HTTP errors.

The smoke never downloads from YouTube or GitHub, so it passes offline.

### Try the tools installer

The installed app downloads ffmpeg, yt-dlp and Deno into its data folder on first start and
keeps them up to date. In development it uses `.tools/` instead; `SEGNO_TOOLS_DIR` points it at
another folder, which it fills itself (about 145 MB, some 15 s):

```bash
rm -rf target/run-segno/tools-app
printf 'launch\nsleep 1500\ntext [data-testid=app-bar]\nclick [data-testid=tools-status]\nwait [data-testid=tools]\nss tools\npress Escape\nsleep 30000\nget /tools\nimport test-clip\nquit\n' | SEGNO_TOOLS_DIR="$(pwd)/target/run-segno/tools-app" node .claude/skills/run-segno/driver.mjs
```

The app bar shows `Instalando herramientas: ffmpeg 31 % · yt-dlp ✓ · Deno 58 %` (in the UI
language), then nothing once all are ready; `GET /tools` gives each tool's state and version,
and the import works without a restart. The tools dialog's items are
`[data-testid=tool-ffmpeg]`, `[data-testid=tool-yt-dlp]`, `[data-testid=tool-deno]` and
`[data-testid=tool-uv]`; its "check for updates" button is `[data-testid=tools-check]`.

`cargo run -p segno-tools -- --dir <folder> [--update] [ffmpeg] [yt-dlp] [deno] [uv]` (what
`pnpm tools` runs) installs into any folder from the command line.

### Try the engine install

With `SEGNO_TOOLS_DIR`, the app also leaves the repository's engine aside and offers to install
the bundle `pnpm engine:bundle` puts in `apps/desktop/src-tauri/engine-bundle/` (run it first).
Copy `.tools/` into the folder, with a `tools.json` whose `checked` dates are today, so only uv
and the engine, with its audio models, are downloaded (about 250 MB, about a minute):

```bash
T=target/run-segno/tools-engine; rm -rf $T; mkdir -p $T; cp -r .tools/ffmpeg .tools/yt-dlp .tools/deno $T/
NOW=$(date -u +%Y-%m-%dT%H:%M:%SZ); printf '{"checked": {"ffmpeg": "%s", "yt-dlp": "%s", "deno": "%s"}}' $NOW $NOW $NOW > $T/tools.json
printf 'launch
import notes-clip
wait [data-testid=engine-install]
click [data-testid=engine-install]
sleep 40000
get /engine
wait [data-testid=transcribe]
click [data-testid=transcribe]
sleep 15000
wait [data-testid=piano-roll]
quit
' | SEGNO_TOOLS_DIR="$(pwd)/$T" node .claude/skills/run-segno/driver.mjs
```

The player's header shows `[data-testid=engine-install]` (or, after a failure,
`[data-testid=engine-error]` and the same button to retry), then
`[data-testid=engine-installing]` with the step; `GET /engine` gives the state and step. A
changed bundle (an app update) is installed again at the next start, by itself.

The timeline's detail canvas exposes its state for tests: `data-start`, `data-span`,
`data-follow`, `data-waveform` (`ready` or `none`), `data-attacks` (how many), `data-grid` (the
beats, in seconds, comma-separated) and `data-loop` (`start-end`). The player video keeps the
last loop wraps' gaps in `data-loop-gaps` (milliseconds). The timeline is a single 64 px strip
(there is no overview any more); with a trim, its view and `aria-valuemin`/`aria-valuemax`
keep inside the trim, and its ruler, like every time shown, counts from the trim's start.

Locators: the canvas also exposes `data-selected` (the selected marker's id), `data-song-start`
(the song start's marker id) and `data-pending` (`at>to` while a jump waits for its beat or
bar); the player video keeps in `data-launched-at` the time the last such jump happened. A
click in the top 18 px (the ruler) plays from there; a right click opens
`[data-testid=timeline-menu]`: on a locator's flag `menu-play-from`, `menu-song-start`,
`menu-loop-to-next`, `menu-rename` and `menu-delete`, elsewhere `menu-add-locator` and
`menu-play-from`. `Ctrl+R` renames the selected locator in `[data-testid=timeline-rename]`.
The transport bar's `[data-testid=locator-controls]` has `locator-previous`, `locator-set`
(`data-mode`: `add` or `delete`), `locator-next` and the quantization menu
`[data-testid=quantize]` (`data-value`; its items `quantize-none`, `-4bars`, `-2bars`,
`-bar`, `-beat`). Marker rows in the panel have `data-selected`, and the song start shows
`[data-testid=song-start]`.

Trim and bars: the transport bar `[data-testid=transport]` has the trim chip
`[data-testid=trim-state]` ("0:01.0–0:03.0", or "Vídeo entero"/"Whole video"), whose popover
has the time fields `trim-start` and `trim-end` (typed like `G`, applied on `Enter` or on
leaving the field). The bars are `[data-testid=app-bar]` (its name `[data-testid=app-name]` carries
`data-core-version`; there is no status bar any more), `[data-testid=player-header]`,
`[data-testid=timeline-detail]` and `[data-testid=transport]`; hidden bars stay mounted (CSS
`hidden`), so their commands keep working. The "View" menu is
`[data-testid=view-menu]` at the end of the player's header, or `[data-testid=view-menu-overlay]`
over the video's top right corner (on hover) when the header is hidden; it has a checkbox
`view-<bar>` per bar (`view-appBar`, `view-header`, `view-timeline`, `view-transport`) and
`view-all`.

Transcription: the player's header has `[data-testid=transcribe]` (start or retry),
`[data-testid=transcription]` (its progress, `[data-testid=transcription-cancel]`, or
`[data-testid=export-midi]`) and `[data-testid=piano-roll-toggle]` (with the note count in
`[data-testid=note-count]`). The header's buttons show only their symbols: their names are
in `aria-label` and `title`, and `markers-toggle` / `comments-toggle` read just the count. The piano
roll canvas `[data-testid=piano-roll]` exposes `data-notes` (how many), `data-range` (the
pitches shown, `low-high`) and `data-sounding` (the pitches sounding at the playhead); its
panel is `[data-testid=piano-roll-panel]` and hovering shows `[data-testid=piano-roll-tip]`.
In the note editor (`E`, or `[data-testid=note-edit]` on the piano roll) the canvas also
exposes `data-editing` (`true` or `false`) and `data-selected` (how many notes are selected),
and the editor's bar `[data-testid=note-editor-bar]` has a `note-command-<id>` button for each
command (`note-command-save`, `note-command-undo`…), `note-hand-L`/`R`/`none`,
`note-velocity`, `note-doubtful` and `note-revisions`. The timeline detail canvas's
`data-start`/`data-span` and the roll's `data-range` place a note on the canvas, for
`drag [data-testid=piano-roll] fx,fy fx,fy`.

The mixer button `[data-testid=mixer]` (in the transport bar) has `data-piano`: `off`, or the
samples' state while the piano is on (`loading`, `ready`, `failed`); its popover has
`mixer-original`, `mixer-piano`, `mixer-metronome` (each with a `-volume` slider) and
`mixer-hand-L`/`R`/`none`. The player video counts the notes the piano has scheduled in
`data-piano-notes`. The samples are in `apps/ui/public/piano/`.
A real transcription of the 1:15 1080p60 Passwonky video took about 45 s in the app.

Beats, bars and sections: the player's header has `[data-testid=analyze]` ("Detect bars": start
or retry) and `[data-testid=analysis]` (its stage and `[data-testid=analysis-cancel]`, or
`[data-testid=analysis-error]`), gone once the analysis is done; `GET /videos/{id}/analysis`
gives the grid and the sections found. The sections suggested head the markers panel,
`[data-testid=suggested-sections]`, with `suggested-accept-all`, `suggested-dismiss-all` and a
`suggested-section` row each (`suggested-accept`, `suggested-dismiss`). An analysis takes
7–17 s for 1–4 minutes of sound. The piano roll canvas counts the pedals heard in `data-pedals`.

MIDI learn: the shortcuts dialog (`?`) has `[data-testid=midi-status]`, whose `data-access` is
`off`, `connecting`, `ready` (with the inputs open in its text) or `lost`; each row has a
`midi-learn-<command id>` button, which waits for a MIDI message, and its bindings as
`midi-binding`. Waiting opens the core's MIDI socket (`ws://127.0.0.1:<port>/midi/input?token=…`),
which opens the computer's MIDI inputs (the app log says `listening to a MIDI input`). No
MIDI device or virtual port was at hand when this was written, so the messages themselves are
covered only by `crates/api/tests/http.rs` and `use-midi-input.test.ts`.

It saves screenshots, closes the app and exits 0 only if everything passed.

### Measure navigation

`bench` times what the navigation budget in `docs/PLAN.md` (4.2) measures, on the video open in
the player: 10 jumps, 30 frame steps each way and 3 play starts after a jump. It first waits for
the preparation (36 s for the 2:21 1080p60 video below). `bench original` measures the original
file instead, which the driver serves itself (the API serves the proxy once it exists), then
gives the player its source back:

```bash
printf 'launch prod\nimport eval/data/videos/7A12z9S4F8U.mp4\nbench\nbench original\nquit\n' | node .claude/skills/run-segno/driver.mjs
```

```
{"source":"seek proxy","jumps":{"median":18,"p95":35,"max":35},"frameBack":{"median":18,"p95":26,"max":28},"frameForward":{"median":19,"p95":26,"max":27},"playStart":{"median":66,"p95":70,"max":70}}
{"source":"original","jumps":{"median":201,"p95":260,"max":260},"frameBack":{"median":250,"p95":262,"max":263},"frameForward":{"median":249,"p95":263,"max":264},"playStart":{"median":79,"p95":279,"max":279}}
```

Milliseconds; the budget is p95 under 100 ms for jumps and under 50 ms for frame steps. The video
is the reference one, git-ignored; download it once with:

```bash
mkdir -p eval/data/videos
uv run --directory engine yt-dlp --ffmpeg-location ../.tools/ffmpeg/bin -f "bv*[vcodec^=avc1][height<=1080][fps>30]+ba[ext=m4a]/bv*[vcodec^=avc1][height<=1080]+ba[ext=m4a]/b" --merge-output-format mp4 -o "../eval/data/videos/%(id)s.%(ext)s" "https://www.youtube.com/watch?v=7A12z9S4F8U"
```

To drive the app step by step, pipe a script of commands. There is no tmux on Windows; each
line runs after the previous one finishes, and the app is closed when the input ends:

```bash
printf 'launch\napi\nimport test-clip\nwait video\nsleep 1500\npress Space\nsleep 1500\npress Space\ntext [data-testid=player-time]\npress Home\npress .\ntext [data-testid=player-time]\nss player\nget /videos\nconsole\nquit\n' | node .claude/skills/run-segno/driver.mjs
```

Running `node .claude/skills/run-segno/driver.mjs` in a terminal gives a `segno>` prompt for
the same commands. To try a real YouTube download (it needs the network and `pnpm tools`),
open the dialog, paste the link and follow its row; this one takes about 15 s plus 30 s of
preparation:

```bash
printf 'launch\npress Control+d\nwait [data-testid=download-url]\ntype https://youtu.be/7A12z9S4F8U\nclick [data-testid=download-start]\nsleep 5000\ntext [data-testid=video-row]\nsleep 15000\ntext [data-testid=video-row]\nss downloaded\nquit\n' | node .claude/skills/run-segno/driver.mjs
```

Library rows are `[data-testid=video-row]` (with `data-video-id`); their menu is
`[data-testid=video-menu]`, with `[data-testid=video-edit]` and `[data-testid=video-delete]`
(confirmed by `[data-testid=delete-confirm]`). The search box is `[data-testid=library-search]`
and the download dialog has `[data-testid=download-url]` and `[data-testid=download-start]`.

Keys: the row's and the player header's key is `[data-testid=video-key]` (with `data-key`, e.g.
`Eb major`); a click opens `[data-testid=key-details]`, whose staves are
`[data-testid=key-signature]` (with `data-signature`: -7 to 7) and whose lists are
`[data-testid=key-accidentals]` and `[data-testid=key-scale]`. The edit dialog has the select
`[data-testid=edit-key]` (options valued `Eb major`, `C# minor`…), the select
`[data-testid=edit-other-keys]` that adds another key, and the chips
`[data-testid=edit-other-keys-list]`. Sheet music: the row's `[data-testid=sheet-music-open]`
button (only when the video has some) opens `[data-testid=sheet-music-dialog]`; the menu has
`[data-testid=sheet-music-show]`, `[data-testid=sheet-music-pick]` (a file dialog) and
`[data-testid=sheet-music-remove]`; the player's `[data-testid=sheet-music-toggle]` opens
`[data-testid=sheet-music-pane]`. Both show the PDF in `[data-testid=sheet-music-frame]`, an
iframe that the webview's PDF viewer fills a moment later.

Harmonic analysis: the Analysis tab (`Ctrl+3`, `[data-testid=nav-harmony]`, route
`/harmony/<video id>`) is `[data-testid=harmony-page]`; its song list has
`[data-testid=harmony-song]` (with `data-video-id`), and a song without an analysis shows
`[data-testid=harmony-missing]`. The analysis is `[data-testid=harmony-view]`: the layer buttons
`[data-testid=harmony-layer]` (`data-layer`: `chords`, `numerals`, `functions`, `cadences`,
`modulations`, `tones`, `voiceLeading`), the sections `[data-testid=harmony-section]` with their
`[data-testid=harmony-page-link]`, the bars `[data-testid=harmony-bar]` (with `data-bar`), their
chords `[data-testid=harmony-chord]` (with `data-numeral`), the remarks of the bar clicked
`[data-testid=harmony-remark]` (with `data-layer` and `data-bar`) and the sources
`[data-testid=harmony-sources]`. `[data-testid=harmony-score-open]` opens the score in
`[data-testid=harmony-score-pane]`, closed by `[data-testid=harmony-score-close]`. Library rows
of analysed songs have `[data-testid=harmony-open]`, and their menu `[data-testid=harmony-show]`.
The song's header (with `[data-testid=harmony-score-open]`) sits over two tabs,
`[data-testid=harmony-tab]` with `data-tab` `harmony` or `scales`. The scales are
`[data-testid=scales]`: the tempo `[data-testid=scales-tempo]` (a select), the hands
`[data-testid=scales-hands]` (`data-hands`: `both`, `right`, `left`), each key
`[data-testid=scales-key]` (`data-key`) holding its scales `[data-testid=scale]` (`data-key`,
`data-form`: `major`, `harmonic`, `melodic`; `data-right` and `data-left`, the 15 fingers up and
down), each with `[data-testid=scale-play]` (`data-state`: `idle`, `loading`, `playing`,
`failed`) and `[data-testid=scale-staff]` (`data-step`: the note sounding, -1 for none) made of
`[data-testid=scale-note]` (`data-index`, `data-midi`). Hanon's 24 keys are
`[data-testid=scales-pick]` (`data-key`) in `[data-testid=scales-all]`.
A bar of an analysis opens selected from `/harmony/<video id>?section=<index>&bar=<bar>` (each
section has `data-section-index`), and `?view=scales` opens the scales. Each remark has
`[data-testid=harmony-theory-link]` (`data-topic`) to the theory, and the layers bar
`[data-testid=harmony-help]`.
Each bar's `[data-testid=harmony-bar]` is a button over the whole cell; a chord's
`[data-testid=harmony-chord]` has `data-symbol` and `data-sounding` (while it plays) and holds
`[data-testid=harmony-chord-play]`, hidden until the pointer is over the bar or the bar is
selected (click the bar at `{ position: { x: 4, y: 4 } }`, clear of these buttons). A section
plays with `[data-testid=harmony-section-play]`, a chord remark with
`[data-testid=harmony-chord-play]`, a cadence with `[data-testid=harmony-cadence-play]`, and
chords or progressions written in the text with `[data-testid=prose-play]`; all have
`data-state` (`idle`, `loading`, `playing`, `failed`). The glossary's words in the text are
followed by `[data-testid=glossary-link]` (`data-term`).
To look at real analyses, copy the library and point `SEGNO_LIBRARY_DIR` at the copy.

Theory: the Theory tab (`Ctrl+4`, `[data-testid=nav-theory]`, route
`/theory/<section>?topic=<topic id>`) is `[data-testid=theory-page]`, with
`[data-testid=theory-search]`, the sections `[data-testid=theory-section-link]` (`data-section`)
or the topics found `[data-testid=theory-found]` (`data-topic`), and
`[data-testid=theory-previous]`/`[data-testid=theory-next]`. The section shown is
`[data-testid=theory-section]` (`data-section`) and its topics `[data-testid=theory-topic]`
(`data-topic`, like `cadences.plagal`), with links to others `[data-testid=theory-link]`, the
examples `[data-testid=theory-example]` (each a `[data-testid=grand-staff]` with `data-step`,
the column sounding, and `data-columns`, made of `[data-testid=staff-note]` with
`data-column`, `data-midi` and `data-mark`, and an `[data-testid=example-play]` with
`data-state`), `[data-testid=theory-scales-link]`, and `[data-testid=theory-occurrences]`
holding `[data-testid=theory-occurrence]` (`data-video-id`, `data-bar`). The glossary's words in
the text are followed by `[data-testid=glossary-link]` (`data-term`), and links written to it
are `[data-testid=glossary-word]`.

Glossary: the Glossary tab (`Ctrl+6`, `[data-testid=nav-glossary]`, route
`/glossary?term=<term id>`) is `[data-testid=glossary-page]`, with `[data-testid=glossary-search]`,
the terms `[data-testid=glossary-term-link]` (`data-term`) and the categories
`[data-testid=glossary-category]` (`data-category`: `jazz`, `form`, `texture`, `melody`,
`rhythm`, `tempo`, `dynamics`; `aria-pressed`). The entries of the category shown are
`[data-testid=glossary-entry]` (`data-term`, `data-current` for the one in the address), with
`[data-testid=glossary-theory-link]`, `[data-testid=glossary-see]` (`data-term`), an example
like the theory's, and `[data-testid=glossary-mentions]` holding
`[data-testid=glossary-mention]` (`data-video-id`, `data-bar`).

History: the History tab (`Ctrl+7`, `[data-testid=nav-history]`, routes `/history` and
`/history/<period>?style=<id>&musician=<id>`) is `[data-testid=history-page]`, with a collapsible
sidebar `[data-testid=sidebar]` (`data-open`, toggled by `[data-testid=sidebar-toggle]`, shared
with Analysis, Theory and Glossary), `[data-testid=history-search]`, `[data-testid=history-index-link]`,
the periods `[data-testid=history-period-link]` (`data-period`) and the musicians
`[data-testid=history-musician-link]` (`data-musician`). `/history` opens `[data-testid=history-index]`
with the chronological timeline `[data-testid=history-timeline]` (`[data-testid=timeline-period]`,
`[data-testid=timeline-musician]`, `[data-testid=timeline-song]` with `data-video-id` and
`data-year`, plus `[data-testid=musician-portrait]`) and the period/musician index grids. A period
route shows `[data-testid=history-period]` (`data-period`), with `[data-testid=history-back-index]`,
its context `[data-testid=history-context]`, its styles `[data-testid=history-style]` (`data-style`,
`data-current`), its musicians `[data-testid=history-musician]` (`data-musician`, `data-current`),
matching library songs `[data-testid=history-song]` (`data-video-id`), and
`[data-testid=history-previous]`/`-next`. The Analysis tab header links here via
`[data-testid=harmony-history-link]`, and exam questions via `[data-testid=exam-history-link]`.

Exams: the Exams tab (`Ctrl+5`, `[data-testid=nav-exams]`, route `/exams`) is
`[data-testid=exam-page]`. Its setup has the areas `[data-testid=exam-area]` (`data-area`: a
theory section's id, `glossary`, `history` or `songs`; `aria-pressed`), `[data-testid=exam-areas-all]`,
`[data-testid=exam-areas-none]`, `[data-testid=exam-count]` (`data-count`: 5, 10, 20, 40),
`[data-testid=exam-ear]` (a checkbox), `[data-testid=exam-start]` and the history
`[data-testid=exam-history]`. A question is `[data-testid=exam-question]` (`data-index`,
`data-area`, `data-answered`) with its options `[data-testid=exam-option]` (`data-index`; once
answered `data-result`: `right`, `wrong` or `other`), then `[data-testid=exam-feedback]`
(`data-correct`), `[data-testid=exam-theory-link]`, `[data-testid=exam-analysis-link]`,
`[data-testid=exam-glossary-link]` and
`[data-testid=exam-next]`; `[data-testid=exam-quit]` leaves. The results are
`[data-testid=exam-results]` (`data-correct`, `data-total`) with `[data-testid=exam-review]`
(`data-correct`), `[data-testid=exam-repeat]` and `[data-testid=exam-new]`. Keys `1`–`4`
answer, `Enter` or `N` goes on, `P` plays the example. The settings are kept in
`localStorage` as `segno.exams.settings` and the history as `segno.exams`; the Theory tab
remembers its last section as `segno.theory.last`.

Palette items carry their command id in `data-value` (e.g.
`[data-value="nav.player"]`), which works whatever the UI language; text labels follow the
language the app is set to.

Screenshots go to `target/run-segno/shots/`, the app's output to `target/run-segno/app.log`
and the production build's output to `target/run-segno/build.log`.

| command | what it does |
|---|---|
| `launch [dev\|prod\|release]` | start the app with a fresh test library and attach. `dev` runs `pnpm dev`; `prod` builds with the UI embedded and runs `target/debug/segno-desktop.exe`; `release` runs what `pnpm build` made (`target/release/segno-desktop.exe`, its resources next to it), only with `SEGNO_TOOLS_DIR` |
| `import <path\|test-clip\|notes-clip>` | import a video through the API and open it in the player; `test-clip` makes a 5 s 1280×720 60 fps clip with ffmpeg, `notes-clip` an 8 s falling-notes clip drawn by the engine |
| `ss [name]` | screenshot of the window: `target/run-segno/shots/<name>.png` |
| `press <key>` | one key press, with Playwright names: `Space`, `Control+k`, `?`, `.`, `ArrowRight`, `Home` |
| `type <text>` | type into the focused element |
| `click <css>` / `click-text <text>` | click through the DOM (buttons, links, palette items) |
| `click-at <css> [fx] [fy]` / `dblclick-at …` | a real mouse click or double-click at fractions of an element's size; unlike `click`, it moves the focus |
| `drag <css> <from> <to> [Shift\|Alt]` | drag across an element between two fractions of its width (at mid height), or between `fx,fy` points, holding a modifier: `drag [data-testid=timeline-detail] 0.2 0.4 Shift` makes a loop, `drag [data-testid=piano-roll] 0.3,0.5 0.4,0.3` moves a note in the note editor |
| `move <css> [fx] [fy]` | move the mouse over an element, at fractions of its size (default the centre), e.g. `move [data-testid=timeline-detail] 0.7 0.5` to hover the timeline |
| `wait <css>` | wait up to 10 s for an element |
| `text [css]` | visible text of an element, or of the whole page; the player's clock is `[data-testid=player-time]` |
| `eval <js>` | evaluate an expression in the page and print it as JSON |
| `goto <route>` | change the hash route, e.g. `goto /player` |
| `api` | `{base_url, token}` of the embedded API, read through Tauri IPC |
| `get <path>` | `GET` the embedded API with the token and print status and body |
| `console` | console errors and warnings, HTTP errors and failed requests since `launch` |
| `smoke` | the `--smoke` checks on the running app |
| `bench [now\|original]` | navigation timings of the open video, as JSON, after its preparation; `now` measures whatever is loaded without waiting, `original` the original file |
| `sleep <ms>` | pause a piped script |
| `cleanup` | stop app and Vite processes left from earlier runs (also `--cleanup`) |
| `quit` | close the window, stop everything and exit |

## Direct invocation (no desktop app)

For changes that only touch the core API: serve a library folder on `127.0.0.1:7700` with the
token `dev`. The clip below is the one `import test-clip` or `--smoke` makes.

```bash
cargo build -p segno-api
./target/debug/segno-api.exe serve --library target/run-segno/api-library &
curl -s --retry 30 --retry-connrefused --retry-delay 1 http://127.0.0.1:7700/health
curl -s -H "Authorization: Bearer dev" -H "Content-Type: application/json" -d "{\"path\": \"$(pwd -W)/target/run-segno/test-clip-v2.mp4\"}" http://127.0.0.1:7700/videos/import
curl -s -H "Authorization: Bearer dev" http://127.0.0.1:7700/videos
kill %1
```

For the Python engine, talk to the worker over stdin (JSON Lines):

```bash
printf '{"type":"ping","id":"1"}\n{"type":"shutdown"}\n' | uv run --directory engine segno-engine worker --stdio
```

## Run (human path)

```bash
pnpm dev   # builds and opens the window with hot reload; closing the window stops everything
```

## Test

```bash
pnpm check
```

Biome, both type checks, Vitest (441 tests), the UI build, rustfmt, clippy with warnings as
errors, cargo test (212 tests, including real ffmpeg runs, the installer against a fake GitHub
and the job protocol against the real engine), Ruff, Pyright in strict mode and pytest (123
tests). All pass. Set `SEGNO_REQUIRE_FFMPEG=1` to make the ffmpeg tests fail, instead of
skipping, when `.tools/ffmpeg` is missing (CI does); `SEGNO_REQUIRE_ENGINE=1` does the same
for the engine tests of `segno-jobs`.

## Gotchas

- **Stopping `pnpm dev` from outside leaves the app running.** Killing its shell (or a
  background task) left `segno-desktop.exe`, its WebView2 (DevTools on port 9222) and Vite
  (port 5173) alive. The driver closes the window instead, which stops the whole tree, and
  `--cleanup` stops leftovers started from this repository.
- **Force-killing the app loses its latest `localStorage` writes.** A language change made just
  before a hard kill was gone on the next launch: WebView2 writes storage lazily. That is why
  `quit` closes the window and only kills what is still running 8 s later.
- **Each `launch` wipes and recreates `target/run-segno/library`.** Set `SEGNO_LIBRARY_DIR` to
  drive the app with another library; the driver then leaves it as it is.
- **DevTools opens only with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`
  in the app's environment.** It passes unchanged through pnpm, the Tauri CLI and `cargo run`.
  `SEGNO_CDP_PORT` changes the port; a second driver refuses to launch while one is running.
- **Dev mode does not reproduce the production CSP.** In the built app Tauri adds nonces to the
  CSP, and with a nonce present browsers ignore `'unsafe-inline'`: inline styles (sonner's
  toasts) were blocked only under `--smoke prod`. `tauri.conf.json` sets
  `dangerousDisableAssetCspModification` for `style-src` because of it. Use `--smoke prod` for
  changes to CSP, CORS, assets or `tauri.conf.json`.
- **The first play after opening a video starts about 0.85 s late** (audio device and decoder
  warming up). The smoke test waits for `readyState` 4 and for the clock to advance instead of
  sleeping a fixed time.
- **Seeking cancels the video's in-flight range requests** (`net::ERR_ABORTED`). That is normal;
  the driver ignores it for media requests and reports every other failed request.
- **`bench` varies between runs, and the first run after a preparation is the slowest.** Jumps on
  the same proxy measured a p95 of 47 ms in the first run and 26 ms in the next. Run it at least
  twice before drawing conclusions, and compare files in the same session (`bench` then
  `bench original`).
- **The player page has two `<video>` elements**: the player and the hidden one behind the
  timeline's exact-frame preview. Select the player with `[data-testid=player-video]`, never
  with a bare `video`.
- **Zoom and follow mode outlive the test library.** The timeline keeps them in `localStorage`
  (`segno.timeline`), which `launch` does not wipe, so a new session may open zoomed in. Press
  `Control+0` first when a check depends on the zoom. Each smoke run zoomed in a little more
  until a zoom check failed at the 0.5 s minimum. The side panel (`segno.player.panel`),
  return-on-pause and the quantization (`segno.player`) and the bars shown
  (`segno.player.layout`) persist the same way, and so do the piano roll shown or hidden
  (`segno.player.pianoRoll`) and the Analysis tab's view (`segno.harmony.view`), which hid the
  roll and the analysis from a smoke run after a session left them so; the smoke now shows them
  itself. Dev (`localhost:5173`) and prod
  (`tauri.localhost`) are different origins with separate storage. A check passing in one mode
  and failing in the other can come down to this, for example a panel open in one and closed in
  the other.
- **The timeline's width changes what snaps.** Snapping reaches 8 px. The window is 1280 CSS px
  (screenshots are 1600 px at 125 % scaling), and the side panel takes 320 px. So the same drag
  reaches 0.042 s with the panel open and 0.031 s without, on a 5 s view. Place test drags well
  inside that reach (the smoke test presses 15 ms from an attack). A locator moves only once the
  pointer has gone 3 px (less is a click, which selects it and jumps); loop edges follow at once.
- **Shortcuts are ignored while a dialog is open, opening or closing.** Keys pressed then belong
  to the dialog. A second `G` pressed while the first go-to dialog was still closing once
  swallowed every key that followed, failing six checks at random. Wait for
  `[cmdk-input]:focus` before typing, and for `[data-slot=dialog-content]` to be detached before
  the next key, as the smoke test's `goTo` does.
- **`click` does not move the focus; `click-at` does.** `click` calls `element.click()`, which
  is what most checks want. For focus-related bugs, reproduce with real mouse events.
- **The sheet music's PDF viewer takes the keyboard.** Once the frame has the focus, keys go to
  the viewer, not to the app's shortcuts. Press `Escape` with the dialog's focus or close the
  pane first; the smoke test presses `Escape` right after its screenshot.
- **Right after an import, `/media` serves the original.** The player switches to the proxy when
  the preparation finishes (its URL gains `copy=seek-proxy`), keeping the position, speed and play
  state. Anything that measures or screenshots playback should wait for that, as `bench` does.
- **A console 404 without a URL is usually the favicon.** Chromium fetches it outside the page's
  network events, so Playwright never sees the response. A missing favicon failed the smoke
  test until `apps/ui/public/favicon.svg` was added.
- **Shells opened before the installs do not find `cargo` or `uv`.** They live in
  `%USERPROFILE%\.cargo\bin` and
  `%LOCALAPPDATA%\Microsoft\WinGet\Packages\astral-sh.uv_Microsoft.Winget.Source_8wekyb3d8bbwe`.
  The driver adds both to the PATH of what it starts; your own terminals need a restart.
- **A plain `uv sync` uninstalls yt-dlp and Deno.** `uv sync` makes the environment match the
  selected groups exactly, and only `dev` is selected by default; it removed the `tools` group.
  Use `--all-groups`. `uv run` never removes packages.
- **The embedded API's port and token change on every launch.** Use `api` or `get` instead of
  hard-coding them.
- **The first `pnpm dev` compiles the whole Rust workspace** (4 min 13 s on this laptop); later
  launches compile in about 5 s. Building for `launch prod` after `dev` took about 30 s.

## Troubleshooting

- **`ERROR: port 9222 already serves DevTools (an earlier run?)`**: another driver or a leftover
  app is running. Quit that driver, or run `node .claude/skills/run-segno/driver.mjs --cleanup`.
- **`the app process exited (code 4294967295)`** in a driver's output: something else killed the
  app (for example a `--cleanup`). Run `launch` again.
- **`pnpm tools` says `download failed: … connection closed`**: GitHub dropped the download.
  `segno-tools` retries three times; run it again if it still fails.
- **`uv: command not found` or `cargo: command not found` in Git Bash**: see the PATH gotcha.
- **`pnpm peers check` reports `unmet peer typescript` for `openapi-typescript`**: the client
  generator needs TypeScript 5, so `packages/api-client` pins `typescript@~5.9.3` while the UI
  uses TypeScript 7. Keep that pin until openapi-typescript supports TypeScript 7.
