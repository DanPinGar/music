"""Command line: `segno-engine`."""

import argparse
import io
import json
import sys
import time
from collections.abc import Sequence
from pathlib import Path

from segno_engine import __version__
from segno_engine.artifacts import ARTIFACTS, json_schema
from segno_engine.worker import run_stdio_worker


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="segno-engine", description="Segno analysis engine.")
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    commands = parser.add_subparsers(dest="command", required=True)

    worker = commands.add_parser("worker", help="Serve requests from the Segno core.")
    worker.add_argument(
        "--stdio", action="store_true", help="Exchange JSON Lines over stdin and stdout."
    )

    transcribe = commands.add_parser(
        "transcribe", help="Find the notes of a falling-notes piano video from its picture."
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

    schemas = commands.add_parser("schemas", help="Write the JSON Schemas of the artifacts.")
    schemas.add_argument("folder", type=Path)

    args = parser.parse_args(argv)
    if args.command == "worker":
        if not args.stdio:
            parser.error("worker needs a transport: --stdio")
        _use_utf8_stdio()
        return run_stdio_worker(sys.stdin, sys.stdout)
    if args.command == "transcribe":
        return _transcribe(parser, args.video, args.out, args.lowest_key)
    if args.command == "schemas":
        write_schemas(args.folder)
        return 0
    parser.error(f"unknown command: {args.command}")


def write_schemas(folder: Path) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    for name, model in ARTIFACTS.items():
        text = json.dumps(json_schema(model), indent=2, ensure_ascii=False) + "\n"
        (folder / f"{name}.json").write_text(text, encoding="utf-8", newline="\n")


def _transcribe(
    parser: argparse.ArgumentParser, video: Path, out: Path | None, lowest_key: str | None
) -> int:
    # Imported here: NumPy is only needed by this command.
    from segno_engine.media import MediaError, VideoFile
    from segno_engine.midi import parse_pitch, pitch_name, write_midi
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
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "keyboard.json").write_text(
        result.keyboard.model_dump_json(indent=1), encoding="utf-8"
    )
    (folder / "notes.json").write_text(result.notes.model_dump_json(indent=1), encoding="utf-8")
    write_midi(result.notes, folder / "notes.mid")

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
    print(f"notes: {len(notes)} ({hand_text}) in {time.perf_counter() - started:.1f} s")
    print(f"written to {folder}")
    return 0


def _use_utf8_stdio() -> None:
    """The protocol is UTF-8 with LF line endings, whatever the console code page."""
    for stream in (sys.stdin, sys.stdout):
        if isinstance(stream, io.TextIOWrapper):
            stream.reconfigure(encoding="utf-8", newline="\n")
