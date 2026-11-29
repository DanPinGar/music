# segno-engine

The analysis engine of Segno: a stateless Python worker that turns input files into
artifacts (notes, scores, harmonic analysis). The Rust core starts it and talks to it with
JSON Lines over stdin/stdout (see `src/segno_engine/protocol.py`).

```sh
uv sync --all-groups                      # .venv: engine, dev tools, evaluation, yt-dlp and Deno
uv run segno-engine worker --stdio        # serve the core (try typing {"type": "ping"})
uv run segno-engine transcribe video.mp4  # notes from the picture: keyboard.json, notes.json, notes.mid
uv run segno-engine schemas ../schemas/artifacts   # after changing src/segno_engine/artifacts.py
uv run pytest                             # tests
uv run ruff check . && uv run pyright     # lint and types
```

`uv sync` makes `.venv` match the selected groups exactly; without `--all-groups` it removes
the `tools` group (yt-dlp and Deno, used to download test videos) and the `eval` group
(mir_eval and mido). `uv add` and `uv remove` sync like that too, so run
`uv sync --all-groups` after them. `uv run` never removes packages.

## Transcription from the picture

`segno-engine transcribe` reads a falling-notes video (Synthesia and the like) with ffmpeg
(`$SEGNO_FFMPEG_DIR`, the repository's `.tools/`, or the PATH) and writes, into
`<video>.notes/` or `--out`:

- `keyboard.json` (`keyboard/v1`): where each key is in the frame;
- `notes.json` (`notes/v1`): every note with its times in seconds, hand and confidence;
- `notes.mid`: the same notes, one track per hand.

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

See [docs/PLAN.md](../docs/PLAN.md) for the transcription and analysis pipeline.
