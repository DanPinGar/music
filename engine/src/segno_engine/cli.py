"""Command line: `segno-engine`."""

import argparse
import io
import json
import sys
import time
from collections.abc import Callable, Sequence
from dataclasses import replace
from pathlib import Path
from typing import TYPE_CHECKING

from segno_engine import __version__
from segno_engine.artifacts import ARTIFACTS, json_schema
from segno_engine.protocol import protocol_schemas
from segno_engine.worker import run_stdio_worker

if TYPE_CHECKING:
    from segno_engine.fusion import Fusion
    from segno_engine.vision.transcribe import Transcription


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="segno-engine", description="Segno analysis engine.")
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    commands = parser.add_subparsers(dest="command", required=True)

    worker = commands.add_parser("worker", help="Serve requests from the Segno core.")
    worker.add_argument(
        "--stdio", action="store_true", help="Exchange JSON Lines over stdin and stdout."
    )

    transcribe = commands.add_parser(
        "transcribe",
        help="Find the notes of a falling-notes piano video from its picture and its sound.",
    )
    transcribe.add_argument("video", type=Path)
    transcribe.add_argument(
        "--out",
        type=Path,
        help="Folder for keyboard.json, notes.json and notes.mid (default: next to the video).",
    )
    transcribe.add_argument(
        "--lowest-key",
        help="The keyboard's leftmost key (A0, C2, or a MIDI number) when the guess is wrong.",
    )
    transcribe.add_argument(
        "--picture-only", action="store_true", help="Leave the sound (the audio model) out."
    )

    listen = commands.add_parser(
        "listen", help="Find the notes of a piano recording (or a video's sound) by ear alone."
    )
    listen.add_argument("file", type=Path, help="Any audio or video file ffmpeg reads.")
    listen.add_argument(
        "--out", type=Path, help="The MIDI file to write (default: <file>.mid next to it)."
    )

    analyze = commands.add_parser(
        "analyze", help="Find the beats, bars and sections of a recording (or a video's sound)."
    )
    analyze.add_argument("file", type=Path, help="Any audio or video file ffmpeg reads.")
    analyze.add_argument(
        "--out",
        type=Path,
        help="Folder for beats.json and sections.json (default: <file>.analysis next to it).",
    )

    model = commands.add_parser(
        "model", help="The audio models (notes, beats): install them, or say where they are."
    )
    model.add_argument("action", choices=("install", "status"))
    model.add_argument(
        "--file",
        type=Path,
        action="append",
        default=[],
        help="A copy of what would be downloaded (a model's wheel or checkpoint); repeatable.",
    )

    schemas = commands.add_parser(
        "schemas",
        help="Write the JSON Schemas of the artifacts and of the protocol messages.",
    )
    schemas.add_argument(
        "folder", type=Path, help="The repository's schemas/ (gets artifacts/ and protocol/)."
    )

    synthetic = commands.add_parser(
        "synthetic",
        help="Draw a falling-notes video of random notes, for tests and trying the app.",
    )
    synthetic.add_argument("out", type=Path, help="The video to write (.mp4).")
    synthetic.add_argument("--seconds", type=float, default=6.0)
    synthetic.add_argument("--seed", type=int, default=1)

    args = parser.parse_args(argv)
    if args.command == "worker":
        if not args.stdio:
            parser.error("worker needs a transport: --stdio")
        _use_utf8_stdio()
        return run_stdio_worker(sys.stdin, sys.stdout)
    if args.command == "transcribe":
        return _transcribe(parser, args.video, args.out, args.lowest_key, args.picture_only)
    if args.command == "listen":
        return _listen(args.file, args.out)
    if args.command == "analyze":
        return _analyze(args.file, args.out)
    if args.command == "model":
        return _model(args.action, args.file)
    if args.command == "schemas":
        write_schemas(args.folder)
        return 0
    if args.command == "synthetic":
        return _synthetic(args.out, args.seconds, args.seed)
    parser.error(f"unknown command: {args.command}")


def write_schemas(folder: Path) -> None:
    """Writes `artifacts/<name>.json` and `protocol/<name>.json` into `folder`."""
    documents = {
        **{f"artifacts/{name}": json_schema(model) for name, model in ARTIFACTS.items()},
        **{f"protocol/{name}": schema for name, schema in protocol_schemas().items()},
    }
    for name, schema in documents.items():
        path = folder / f"{name}.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        text = json.dumps(schema, indent=2, ensure_ascii=False) + "\n"
        path.write_text(text, encoding="utf-8", newline="\n")


def _synthetic(out: Path, seconds: float, seed: int) -> int:
    """Draws a 640 by 360, 30 fps falling-notes video of a random piece, and its notes next to it
    as `<video>.json` (pitch, onset, offset and hand of each)."""
    from dataclasses import asdict

    from segno_engine.media import MediaError
    from segno_engine.synthetic import Renderer, Style, encode, random_piece

    style = Style(width=640, height=360, fps=30)
    notes = random_piece(seed, seconds, style.lowest, style.highest)
    out.parent.mkdir(parents=True, exist_ok=True)
    try:
        encode(Renderer(notes, style, seconds), out, "1M")
    except MediaError as error:
        print(f"segno-engine: {error}", file=sys.stderr)
        return 1
    truth = json.dumps([asdict(note) for note in notes])
    out.with_suffix(".json").write_text(truth, encoding="utf-8")
    print(f"{len(notes)} notes in {out}")
    return 0


def _model(action: str, files: list[Path]) -> int:
    from segno_engine.audio import model

    if action == "status":
        missing = 0
        for each in model.MODELS:
            found = model.installed(each)
            missing += found is None
            where = found or f"not installed (it would go in {model.models_dir() / each.name})"
            print(f"{each.name}: {where}")
        return 1 if missing else 0
    try:
        for folder in model.install(files=files, progress=_percent("model")):
            print(folder)
    except (OSError, model.ModelError) as error:
        print(f"segno-engine: {error}", file=sys.stderr)
        return 1
    return 0


def _listen(file: Path, out: Path | None) -> int:
    from segno_engine.audio.listen import listen, notes_of, pedals_of
    from segno_engine.media import MediaError
    from segno_engine.midi import write_midi

    started = time.perf_counter()
    try:
        heard = listen(file, _percent("audio"))
    except MediaError as error:
        print(f"segno-engine: {error}", file=sys.stderr)
        return 1
    if heard is None:
        print(
            "segno-engine: no sound, or the audio model is not installed"
            " (segno-engine model install)",
            file=sys.stderr,
        )
        return 1
    notes = notes_of(heard)
    target = out or file.with_suffix(".mid")
    write_midi(notes, target, pedals_of(heard))
    took = time.perf_counter() - started
    print(f"{len(notes.notes)} notes and {len(heard.pedals)} pedal presses in {took:.1f} s")
    print(f"written to {target}")
    return 0


def _analyze(file: Path, out: Path | None) -> int:
    from segno_engine.audio.analyze import NoModel, analyze
    from segno_engine.jobs import save_analysis
    from segno_engine.media import MediaError

    started = time.perf_counter()
    shown: dict[str, int] = {}

    def progress(stage: str, fraction: float) -> None:
        tenth = int(fraction * 10)
        if shown.get(stage) != tenth:
            shown[stage] = tenth
            print(f"{stage}: {tenth * 10}%", file=sys.stderr, flush=True)

    try:
        analysis = analyze(file, progress)
    except (NoModel, MediaError) as error:
        print(f"segno-engine: {error}", file=sys.stderr)
        return 1
    if analysis is None:
        print("segno-engine: the file has no sound", file=sys.stderr)
        return 1
    folder = out or file.with_name(f"{file.stem}.analysis")
    save_analysis(analysis, folder)
    beats = analysis.beats
    bar_one = beats.beats[beats.first_bar] if beats.beats else 0.0
    print(f"beats: {len(beats.beats)}, {beats.beats_per_bar} a bar, bar 1 at {_clock(bar_one)}")
    parts = " | ".join(f"{part.label} {_clock(part.start)}" for part in analysis.sections)
    print(f"sections: {parts}")
    print(f"in {time.perf_counter() - started:.1f} s, written to {folder}")
    return 0


def _clock(seconds: float) -> str:
    return f"{int(seconds // 60)}:{seconds % 60:04.1f}"


def _percent(stage: str) -> Callable[[float], None]:
    """Prints a stage's progress to stderr, every 10 %."""
    shown: set[int] = set()

    def progress(done: float) -> None:
        tenth = int(done * 10)
        if tenth not in shown:
            shown.add(tenth)
            print(f"{stage}: {tenth * 10}%", file=sys.stderr, flush=True)

    return progress


def _transcribe(
    parser: argparse.ArgumentParser,
    video: Path,
    out: Path | None,
    lowest_key: str | None,
    picture_only: bool,
) -> int:
    # Imported here: NumPy is only needed by this command.
    from segno_engine.jobs import save_transcription
    from segno_engine.media import MediaError, VideoFile
    from segno_engine.midi import parse_pitch, pitch_name
    from segno_engine.vision.keyboard import KeyboardNotFound
    from segno_engine.vision.transcribe import transcribe

    lowest = None
    if lowest_key is not None:
        try:
            lowest = parse_pitch(lowest_key)
        except ValueError as error:
            parser.error(str(error))
    folder = out or video.with_name(f"{video.stem}.notes")
    started = time.perf_counter()
    shown: dict[str, int] = {}

    def progress(stage: str, fraction: float) -> None:
        tenth = int(fraction * 10)
        if shown.get(stage) != tenth:
            shown[stage] = tenth
            print(f"{stage}: {tenth * 10}%", file=sys.stderr, flush=True)

    try:
        result = transcribe(VideoFile(video), lowest, progress)
    except (MediaError, KeyboardNotFound) as error:
        print(f"segno-engine: {error}", file=sys.stderr)
        return 1
    fusion = None if picture_only else _with_sound(result, video)
    if fusion is not None:
        result = replace(result, notes=fusion.notes)
    save_transcription(result, folder)

    keys = result.keyboard.keys
    details = result.details
    notes = result.notes.notes
    hands = {hand: sum(note.hand == hand for note in notes) for hand in ("L", "R")}
    print(
        f"keyboard: {len(keys)} keys, {pitch_name(keys[0].pitch)} to {pitch_name(keys[-1].pitch)}"
    )
    if details.speed is not None:
        speed, shift = details.speed, details.shift * 1000
        print(f"falling notes: {details.falling}, at {speed:.1f} px/s, {shift:+.1f} ms")
    print(f"lit keys: {details.lit}, confirming {details.confirmed} falling notes")
    hand_text = (
        f"{hands['L']} left, {hands['R']} right" if details.hands else "hands not told apart"
    )
    if fusion is not None:
        print(
            f"sound: {fusion.offset * 1000:+.0f} ms from the picture;"
            f" {fusion.paired} notes heard and seen, {fusion.seen_only} only seen,"
            f" {fusion.heard_only} only heard"
            + ("" if fusion.trusted else " (it disagrees with the picture: left out)")
        )
    print(f"notes: {len(notes)} ({hand_text}) in {time.perf_counter() - started:.1f} s")
    print(f"written to {folder}")
    return 0


def _with_sound(result: "Transcription", video: Path) -> "Fusion | None":
    """The picture's notes fused with the sound's, if the audio model is installed."""
    from segno_engine.audio.listen import listen
    from segno_engine.fusion import fuse

    heard = listen(video, _percent("audio"))
    if heard is None:
        print("sound: no sound, or no audio model (segno-engine model install)", file=sys.stderr)
        return None
    return fuse(result.notes, heard.notes, result.keyboard)


def _use_utf8_stdio() -> None:
    """The protocol is UTF-8 with LF line endings, whatever the console code page."""
    for stream in (sys.stdin, sys.stdout):
        if isinstance(stream, io.TextIOWrapper):
            stream.reconfigure(encoding="utf-8", newline="\n")
