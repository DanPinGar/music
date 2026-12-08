# segno-engine

The analysis engine of Segno: a stateless Python worker that turns input files into
artifacts (notes, scores, harmonic analysis). The Rust core starts it and talks to it with
JSON Lines over stdin/stdout (see `src/segno_engine/protocol.py`).

```sh
uv sync --all-groups                      # .venv: engine, dev tools, evaluation, yt-dlp and Deno
uv run segno-engine model install         # the audio models (notes, beats), into models/ (about 135 MB, once)
uv run segno-engine worker --stdio        # serve the core: jobs over JSON Lines (try {"type": "ping"})
uv run segno-engine transcribe video.mp4  # notes from the picture and the sound: keyboard.json, notes.json, notes.mid
uv run segno-engine listen song.mp3       # notes from the sound alone, as MIDI
uv run segno-engine analyze song.mp3      # beats, bars and sections: beats.json, sections.json
uv run segno-engine schemas ../schemas    # after changing artifacts.py or protocol.py
uv run segno-engine synthetic clip.mp4    # a falling-notes video of random notes (and clip.json)
uv run pytest                             # tests
uv run ruff check . && uv run pyright     # lint and types
```

`uv sync` makes `.venv` match the selected groups exactly; without `--all-groups` it removes
the `tools` group (yt-dlp and Deno, used to download test videos) and the `eval` group
(mir_eval and mido). `uv add` and `uv remove` sync like that too, so run
`uv sync --all-groups` after them. `uv run` never removes packages.

## Installed by the app

The packaged app carries the engine as a bundle (`pnpm engine:bundle`: the wheel and
`requirements.txt` exported from `uv.lock` with hashes) and installs it with uv when the user
first asks to transcribe or detect bars ([ADR 0004](../docs/adr/0004-engine-install.md)), then
runs `segno-engine model install` to fetch the audio models. Dependencies added here reach users
through `uv.lock`.

## Jobs for the core

The core starts `segno-engine worker --stdio` for each job and speaks the job protocol with it
(`src/segno_engine/protocol.py`, schemas in `schemas/protocol/`, [ADR 0003](../docs/adr/0003-job-protocol.md)):
a `job.start` of kind `transcribe` (picture and sound) or `transcribe.vision` (picture alone)
writes `keyboard.json`, `notes.json` and `pedals.json` into the job's folder, and one of kind
`analyze` writes `beats.json` and `sections.json`. A job reports `job.progress` on the way and
ends with `job.result` or `job.failed`.
To cancel a job, the core stops the worker.

## Transcription from the picture

`segno-engine transcribe` reads a falling-notes video (Synthesia and the like) with ffmpeg
(`$SEGNO_FFMPEG_DIR`, the repository's `.tools/`, or the PATH) and writes, into
`<video>.notes/` or `--out`:

- `keyboard.json` (`keyboard/v1`): where each key is in the frame;
- `notes.json` (`notes/v1`): every note with its times in seconds, hand and confidence;
- `notes.mid`: the same notes, one track per hand.

The app's note editor saves corrected notes in `notes/v2`: `notes/v1` with `user` among the
sources of the notes added or corrected by hand. Its schema is generated from
`artifacts.py` like the others.

The octave is guessed from the keyboard's size; `--lowest-key A0` sets it when the guess is
wrong. The code is in `src/segno_engine/vision/`:

| Module          | Does                                                                      |
| --------------- | ------------------------------------------------------------------------- |
| `keyboard.py`   | finds the keyboard in a still of the video and names its keys             |
| `layout.py`     | decides which rows and columns to look at for each key                    |
| `observe.py`    | one pass over every frame: where falling notes are, and each key's colour |
| `bars.py`       | the falling speed, then each note's start and end from every look at it   |
| `keys.py`       | lit keys, and frames that are not music (titles, fades, end screens)      |
| `hands.py`      | the hands, from the notes' hues                                           |
| `transcribe.py` | puts it together: falling notes confirmed by lit keys, then the hands     |

`src/segno_engine/synthetic.py` draws falling-notes videos from known notes, in styles like
those of real channels (shaded notes, a filmed keyboard with hands over it, and so on), for
the tests and for `eval/transcription/evaluate.py`, which scores the transcription. A real
video drawn from a known MIDI file (many channels name theirs) is scored against that file:

```sh
uv run --project engine --group eval python eval/transcription/evaluate.py          # from the repository root
uv run --project engine --group eval python eval/transcription/evaluate.py --video video.mp4
uv run --project engine --group eval python eval/transcription/evaluate.py --reference video.mp4 song.mid
```

With the audio model installed, a real video is also scored by ear and fused, as the app
transcribes it; `--no-sound` leaves the sound out.

## Transcription from the sound

The audio model is Transkun V2 (Yan and Duan, ISMIR 2024; MIT), run without PyTorch
([ADR 0005](../docs/adr/0005-audio-model.md)). The code is in `src/segno_engine/audio/`:

| Module          | Does                                                                                    |
| --------------- | --------------------------------------------------------------------------------------- |
| `model.py`      | where the model lives (`$SEGNO_MODELS_DIR`, or `models/` beside `.venv`), installing it |
| `checkpoint.py` | reads a PyTorch checkpoint's tensors without PyTorch (nothing else is unpickled)        |
| `transkun.py`   | features, the network's backbone on ONNX Runtime, decoding and the velocity heads       |
| `listen.py`     | a file's sound through the model: notes and pedals                                      |
| `transkun.onnx` | the backbone's graph, exported by `scripts/export_transkun.py`; its weights are apart   |
| `transkun.json` | the model's wheel on PyPI, where each weight goes, and the weights' SHA-256             |

`segno-engine model install` downloads Transkun's wheel from PyPI, checks it and writes the
weights next to the graph (`models/transkun/`). Without the model, `transcribe` and the worker
use the picture alone; a video without a keyboard is then not transcribed.

`src/segno_engine/fusion.py` puts the two together: it finds how far the sound is from the
picture, pairs the notes both found (onset and velocity heard; pitch, hand and end seen), and
gives the notes only one of them found a lower confidence. `transcribe --picture-only` leaves
the sound out.

## Beats, bars and sections

`segno-engine analyze` (and the worker's `analyze` jobs) finds where the beats and bars fall
in a recording, and which passages sound alike ([ADR 0006](../docs/adr/0006-beats-and-sections.md)):

| Module           | Does                                                                                   |
| ---------------- | -------------------------------------------------------------------------------------- |
| `beats.py`       | Beat This! (Foscarin et al., ISMIR 2024; MIT) on ONNX Runtime: beats, downbeats, meter |
| `sections.py`    | sections from beat-synchronous features by spectral clustering, labelled A, B, C…      |
| `analyze.py`     | puts them together for a file's sound                                                  |
| `beat_this.onnx` | the network's graph, exported by `scripts/export_beat_this.py`; its weights are apart  |
| `beat_this.json` | the checkpoint's address, where each weight goes, and the weights' SHA-256             |

`segno-engine model install` also fetches the beat model's checkpoint from its authors and
writes its weights to `models/beat_this/`; without it, `analyze` fails.

See [docs/PLAN.md](../docs/PLAN.md) for the transcription and analysis pipeline.
