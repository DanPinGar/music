# 0005. The audio model: Transkun on ONNX Runtime, fused with the picture

- Status: accepted
- Date: 2026-12-08

## Context

Phase 2 adds the notes heard in a video's sound to the notes seen in its picture (PLAN §4.4,
steps 3 and 4). The picture gives pitch, hand and timing, but no velocity or pedalling. It also
misses notes nothing draws, and it stays unsure on filmed pianos: on Rondo alla turca only 63 %
of the falling notes were confirmed by a key lighting up.

The constraints:

- **CPU only.** Users' laptops often have no NVIDIA GPU.
- **Permissive licences** for the code and the weights (PLAN §11).
- **A small download.** The engine is installed on demand (ADR 0004), and PyTorch would make
  that download several times larger.

PLAN §5 listed ByteDance Piano Transcription, Transkun, hFT-Transformer and Basic Pitch.

**How the candidates were measured.**

- Two of them were run with their authors' code (PyTorch, CPU).
- The input was the sound of two real videos that were made from known MIDI files: Bernd
  Krueger's Bach Prelude and Fugue in C, BWV 846 (4:00), and Für Elise (2:53). These are the
  same two videos used to measure the picture in Phase 1.
- `eval/transcription/evaluate.py` scored the results against those files. An onset counts if
  it is within 50 ms of the reference; "with ends" also requires mir_eval's offset tolerance.

**Onset F1, then with ends:**

| Model                                       | Bach          | Für Elise     |
| ------------------------------------------- | ------------- | ------------- |
| Kong et al. 2021 (ByteDance, high-res.)     | 0.970 / 0.561 | 0.963 / 0.331 |
| Transkun V2 (Yan and Duan, ISMIR 2024; MIT) | 0.998 / 0.724 | 0.999 / 0.641 |

Kong's model added about 6 % extra notes (precision 0.94 and 0.93), and it was also the slower
of the two. Transkun matched the reference to within one or two notes in a thousand, which left
nothing for another model to gain. So hFT-Transformer and Basic Pitch, a lighter model for any
instrument that has no pedals, were not measured.

## Decision

### Model

We use **Transkun V2** (`transkun` 2.0.1 on PyPI, MIT for its code and weights), run without
PyTorch.

**The graph.** The network's backbone (a transformer with 14 M parameters) was exported once to
ONNX by `engine/scripts/export_transkun.py`, which runs in a throwaway environment. Two files
from that export are committed:

- `engine/src/segno_engine/audio/transkun.onnx`: the graph, 400 KB, with no weights in it;
- `transkun.json`: the wheel's URL, size and SHA-256, where each weight goes, and the SHA-256 of
  the weights file.

ONNX Runtime (MIT, its CPU provider) runs the graph. It becomes a dependency of the engine: a
17 MB wheel.

**The rest, ported to NumPy** (`audio/transkun.py`):

- the features: six windows and 229 mel bands;
- each interval's score, and the semi-Markov Viterbi decoding of every pitch and pedal;
- the velocity heads and the heads that refine onsets and ends;
- segments of 16 s every 8 s, joined as Transkun joins them.

It gives the same notes as Transkun on PyTorch: 1043 of 1043 on Für Elise.

**The weights are not redistributed.** `segno-engine model install`:

1. downloads Transkun's wheel from PyPI (51 MB) and checks its SHA-256;
2. reads the PyTorch checkpoint inside it without PyTorch, with an unpickler that accepts
   tensors and dictionaries only;
3. writes `transkun.weights` (56 MB) where the graph expects each weight;
4. checks that file's SHA-256 against the one recorded at export.

**Where the model lives.** In `models/` beside the engine's environment: `tools/engine/models/`
in the app, `engine/models/` while developing, or `$SEGNO_MODELS_DIR`.

- The engine install (ADR 0004) gains a `model` step after checking the engine.
- The models folder is kept when the engine is reinstalled.
- The model is downloaded again only if the manifest changes.

### The job

The worker offers a new job kind, `transcribe` (picture and sound), alongside
`transcribe.vision`, and the core uses `transcribe` when the worker offers it.

- **Running.** The sound runs in a thread alongside the picture. Passwonky (1:15 at 1080p60)
  takes 57 s this way, against 93 s one after the other.
- **Progress.** The job's progress is the average of the two halves. While only the sound is
  left, the stage shown is `audio`.
- **The summary.** `job.result`'s summary gains `audio`: how many notes and pedal presses were
  heard, the offset, and how many notes were paired, seen only and heard only.
- **Without the sound.** If the model is missing or fails, or the video has no sound, the job
  gives the picture's notes alone.

### Fusion

Fusion is in `engine/src/segno_engine/fusion.py`.

- **Offset.** The offset is how far the sound is behind the picture. It is the peak of a
  histogram (5 ms bins) of the differences between onsets of the same pitch within ±0.5 s,
  refined by the median of the differences near the peak.
- **Pairs.** Each seen note is paired with the heard note of the same pitch whose onset is
  closest to its own once the offset is added, within 50 ms, one to one.
- **Trust.** The sound is trusted when there are at least 10 pairs and they cover at least 70 %
  of the seen notes. Otherwise the picture's notes are kept unchanged; this covers a video whose
  sound is not what it shows.
- **Paired notes:**
  - onset and velocity come from the sound;
  - pitch, hand and colour come from the picture;
  - the end is the picture's, moved by the offset, because the picture shows when a key is let
    go while the sound fades or is held by the pedal;
  - confidence is 0.98, and the sources are `vision` and `audio`.
- **Notes only seen** are moved by the offset, and their confidence is multiplied by 0.65.
  Under 0.7 the editor marks a note as doubtful.
- **Notes only heard** that fall within the keyboard get confidence 0.5. Their hand and colour
  are those of the seen note nearest in pitch within 0.5 s.
- **Timing.** All times are on the sound's clock: the notes sound when they are heard.

## Consequences

### Results

Onset F1, then with ends:

| Video     | Picture       | Sound         | Fused         |
| --------- | ------------- | ------------- | ------------- |
| Bach      | 0.999 / 0.996 | 0.998 / 0.717 | 0.998 / 0.995 |
| Für Elise | 0.996 / 0.958 | 1.000 / 0.568 | 0.999 / 0.958 |

- On Rondo alla turca, 2454 notes were paired, and the doubtful notes fell from 975 to 349.
- On Passwonky, 1219 notes were paired, 26 were seen only and 1 was heard only.
- The offset between sound and picture was +47 to +161 ms on the four videos.

### What changes

- **Notes.** They have velocities, they are timed as they are heard, and filmed pianos leave
  about a third as many doubtful notes.
- **Install size.** The first install grows to about 170 MB downloaded and 230 MB on disk; the
  model is 55 MB of that. It still takes about 40 s. (The beat model of
  [ADR 0006](0006-beats-and-sections.md) adds 81 MB more.)
- **Speed.** The sound costs about 0.45 s of CPU per second of audio, running alongside the
  picture. Decoding could be made faster later, for example by scoring more pitches at once.
- **A pinned wheel.** If PyPI ever removed `transkun` 2.0.1, the model could not be installed.
  The MIT licence would let us host the weights ourselves.
- **A new Transkun version** means exporting the graph again and writing a new manifest. The
  export script records the environment it needs.

### Done since

Both were finished later in Phase 2:

- **Pedals.** They are stored in an artifact of their own, `pedals/v1`: which pedal (sustain or
  soft), and when it is pressed and let go, on the sound's time.
  - They are written only when the sound is trusted (or the notes are heard alone), since only
    then are the notes on the sound's time too.
  - The core's MIDI export writes them as controllers 64 and 67, on the first track of each
    channel.
  - The piano holds a note released under the sustain pedal until the pedal comes up, or the key
    is struck again.
  - The piano roll draws them along its bottom.
- **The sound alone.** When the picture has no keyboard, a `transcribe` job waits for the sound
  and keeps the notes heard.
  - The notes get confidence 0.8 (`audio` source) and no hand.
  - The pedals are kept, and there is no `keyboard.json`: the core makes a revision without a
    keyboard (`TranscriptionFiles.keyboard` is optional).
  - A video with neither a keyboard nor notes heard still fails with `no_keyboard`.
- **The evaluation.** `eval/transcription/evaluate.py` now scores the sound and the
  fused notes of real videos too, with how the fusion went. The table above is its output.
