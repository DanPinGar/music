# 0006. Beats, bars and sections from the sound: Beat This! and spectral clustering

- Status: accepted
- Date: 2026-12-08

## Context

Phase 2 replaces tapping as the only way to get a beat grid, and suggests sections to mark
(PLAN §4.2 and §4.4, step 1). Until now:

- the bar grid came from tapping `T`;
- sections came from the user or from YouTube chapters.

The constraints are those of [ADR 0005](0005-audio-model.md):

- the CPU only;
- permissive licences for the code and the weights;
- no PyTorch in the engine.

The grid is a single list of beats with one bar length and the index of bar 1 (`BeatGrid` in the
video state). A rubato performance keeps its beats where they are heard.

**Beat trackers.** Beat This! (Foscarin, Schlüter and Widmer, ISMIR 2024; MIT for code and
weights) needs no dynamic Bayesian network after the network, so its whole inference can be
ported. madmom's RNN and DBN were left aside: its models are CC BY-NC-SA, and it needs Cython.

**Which Beat This! checkpoint.** Two of its checkpoints were run with their authors' code on the
sound of the same two videos as ADR 0005. Both videos were drawn from known MIDI files, so the
beats and bars of those files, lined up with the video, are the reference. They were scored with
mir_eval: beat F-measure, then CMLt (continuity at the right metrical level), and downbeat
F-measure.

| Checkpoint       | Bach beats    | Für Elise beats | Bach downbeats | Für Elise downbeats |
| ---------------- | ------------- | --------------- | -------------- | ------------------- |
| `final0` (81 MB) | 0.986 / 0.968 | 0.984 / 0.965   | 0.622          | 0.976               |
| `small0` (8 MB)  | 0.947 / 0.850 | 0.991 / 0.979   | 0.671          | 0.992               |

On Bach, both checkpoints hear bars of two beats where the file has four, so their downbeat
scores are low there.

## Decision

### Beats and bars

We use **Beat This! `final0`**, run without PyTorch, as Transkun is (ADR 0005). `small0` is ten
times smaller, but on Bach it lost the beat for stretches (CMLt 0.850).

- **The graph.** `engine/scripts/export_beat_this.py` exported it to ONNX once (opset 17). Two
  files are committed:
  - `engine/src/segno_engine/audio/beat_this.onnx`: the graph, 938 KB, with no weights;
  - `beat_this.json`: the checkpoint's URL, size and SHA-256, where each weight goes, and the
    SHA-256 of the weights file.
- **The weights.** `segno-engine model install` downloads the checkpoint from its authors'
  server (81 MB) and checks it. It reads the weights without PyTorch, with the restricted reader
  Transkun uses, and writes `beat_this.weights`, checked against the export.
- **Ported to NumPy** (`audio/beats.py`):
  - the input: a log-magnitude mel spectrogram of the sound at 22 050 Hz, 128 bands from 30 Hz to
    11 kHz, 50 frames a second;
  - pieces of 30 s that overlap by 6 frames at each end;
  - Beat This!'s "minimal" postprocessing. A beat is a frame whose logit is positive and the
    largest within 70 ms. Each downbeat moves onto the nearest beat.
- **Missed beats are put back.** In swing and stride the network hears only every other beat for
  a while (on a Thelonious Monk video, 62 gaps of a whole second among half-second beats). A gap
  that lasts 2 to 4 beats gets them back, evenly spaced, when each would be within 12 % of the
  local beat. The local beat is the 25th percentile of the 16 gaps on each side: the shortest
  common one. Longer gaps, such as a pause or a held chord, are left as they are.
  - On the Monk video this gives 240 beats instead of 189.
  - On Bach and Für Elise it changes almost nothing: Für Elise goes from F 0.981 to 0.983.
- **The meter.**
  - The bar length is the most common number of beats between downbeats, from 2 to 12.
  - Bar 1 starts at the beat whose phase most of the first 8 downbeats share; earlier beats are
    a pickup.
  - With one bar length for the whole piece, a beat the network adds or misses shifts the bars
    after it. Bar numbers are placed by the opening, where they matter most, and the user can
    change the bar length or the first beat in the bar grid's menu.

### Sections

Sections use **spectral clustering of the beats** (McFee and Ellis, "Analyzing song structure
with spectral clustering", ISMIR 2014). The method is ported to NumPy in `audio/sections.py`, so
it adds no dependency: librosa would bring numba and SciPy.

1. Each beat gets two descriptions:
   - its harmony: the energy of each semitone, A1 to G♯7, in decibels;
   - its timbre: 13 MFCCs.
2. A graph links the beats in two ways, balanced as the paper does:
   - **repetition:** two beats whose harmony is among each other's 3 nearest are linked, kept
     only where the link lasts along its diagonal (a median over 7 beats);
   - **continuity:** each beat links to the next as much as their timbre is alike.
3. The graph Laplacian's first eigenvectors give each beat coordinates, and k-means groups them
   into k kinds (k from 2 to 8, with a fixed seed).
4. A section starts where the kind changes, at the nearest bar line. A run shorter than 4 bars
   joins whichever neighbour it sounds most like.
5. Two sections get the same letter when at least 55 % of the beats of each are linked to beats
   of the other. Sections with the same letter next to each other become one, and letters go in
   order of appearance.
6. The chosen k is the one with the most sections, but at most one every 20 s on average (at
   least 4). A k whose sections all merge back into one is not chosen while another gives
   more.

Results on the five videos measured:

| Video                       | Sections suggested |
| --------------------------- | ------------------ |
| Für Elise (2:53)            | A B A C D A        |
| Bach, BWV 846 (4:00)        | A B C D E          |
| Rondo alla turca (3:32)     | A B C D C D A E    |
| Passwonky (1:15)            | A B A B A          |
| Monk, I'm Confessin' (2:21) | A B A B A          |

### In the app

- **Engine and core.**
  - A new job kind, `analyze`, writes the artifacts `beats/v1` and `sections/v1`.
  - The core runs it as an `analysis` job, in the same queue as transcriptions, one at a time.
  - It is started with `POST /videos/{id}/pipelines` (`analysis`) and read with
    `GET /videos/{id}/analysis`. The core turns the beats into the video state's grid
    (milliseconds, strictly increasing, at most 20 000 beats).
- **Player.**
  - "Detect bars" is in the header and in the bar grid's menu, and runs from the palette.
  - When it finishes, the grid is applied if the video has none. Otherwise a message offers to
    replace the user's grid.
  - Suggested sections appear at the top of the markers panel, to accept (one or all) or
    dismiss. An accepted section becomes a section marker named by its letter, and sections
    with the same letter share a colour.
  - The player remembers which analysis it has offered and what was dismissed. It does not
    apply the same analysis twice, so a grid the user deletes stays deleted.

## Consequences

- **Time.** An analysis takes 7 to 17 s for 1 to 4 minutes of sound, 10 to 15 times faster
  than real time, most of it in the network.
- **Install size.** The beat model adds 81 MB to the engine's first install: about 250 MB
  downloaded and 310 MB on disk in all.
- **Hosting.** The checkpoint comes from the authors' university server, not PyPI. If it moved,
  the model could not be installed. The MIT licence would let us host the weights ourselves.
- **Downbeats are the weak part.** Bach is heard in 2/4, and on the Monk video the network
  switches level in places. The grid's bar length is one click to change.
- **Sections depend on the beats.** On the Monk video, putting the missed beats back changed the
  suggestion from 12 sections to 5. That is why sections are only suggested, never marked
  without the user.
- **Later.** Sections could also be found in the notes once there are notes (PLAN §4.2), and
  bars could be cross-checked with the notes' onsets (PLAN §4.4, step 1).
