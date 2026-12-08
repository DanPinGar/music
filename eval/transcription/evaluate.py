"""Scores the transcription from the picture (`segno-engine transcribe`), and on real videos
from the sound and the two fused, as a `transcribe` job of the app does.

Synthetic videos are drawn from known notes in varied styles and encoded as H.264, like a
download, then scored against those notes with mir_eval: note F1 by onset (within 50 ms), by
onset and offset, and the share of matched notes given the right hand. Phase 1B aims at an
onset F1 of at least 0.95 on clean falling-notes videos.

For a real video, it reports how far the picture's two clues agree: falling notes whose key lit
up, and keys that lit up without a falling note. Given the MIDI file the video was drawn from
(many channels say which), it also scores the notes against it like a synthetic video, once
the file's time is lined up with the video's: the video starts later, and may play it at
another tempo.

With the audio model installed (`segno-engine model install`), a real video is also heard: the
notes of the sound alone and the notes fused are scored the same way, each lined up with the
reference on its own (the sound may run behind the picture), with how the fusion went. A video
without a keyboard is scored by ear, as the app transcribes it. `--no-sound` leaves it out.

    uv run --project engine --group eval python eval/transcription/evaluate.py
    uv run --project engine --group eval python eval/transcription/evaluate.py --only fast-720p60
    uv run --project engine --group eval python eval/transcription/evaluate.py --video a.mp4
    uv run --project engine --group eval python eval/transcription/evaluate.py \\
        --reference a.mp4 a.mid --reference b.mp4 b.mid
    uv run --project engine --group eval python eval/transcription/evaluate.py \\
        --reference a.mp4 a.mid --no-sound

The synthetic videos are drawn once into eval/data/transcription/ (not committed), named after
what they are made from, so changing a case draws it again.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import statistics
import sys
import time
from collections import Counter
from collections.abc import Sequence
from dataclasses import asdict, dataclass
from pathlib import Path

import mido
import mir_eval
import numpy as np

from segno_engine.artifacts import Note
from segno_engine.audio.listen import listen, notes_of
from segno_engine.fusion import fuse
from segno_engine.media import VideoFile
from segno_engine.midi import pitch_name
from segno_engine.synthetic import Renderer, Style, SynthNote, encode, random_piece
from segno_engine.vision.keyboard import KeyboardNotFound
from segno_engine.vision.transcribe import Transcription, transcribe

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "eval" / "data" / "transcription"
GOAL = 0.95
# Below this confidence the note editor marks a note doubtful (apps/ui, piano-roll/edits.ts).
DOUBTFUL = 0.7
ORANGE = ((250, 165, 40), (200, 110, 10))
GREEN = ((150, 225, 60), (80, 150, 20))


@dataclass(frozen=True)
class Case:
    style: Style
    seed: int
    seconds: float = 30.0
    bitrate: str = "3M"


CASES = {
    # Like the itsRemco videos: a photo behind, outlines, rounded notes, sparks, 60 fps.
    "photo-1080p60": Case(Style(1920, 1080, 60, speed=0.236), 11, bitrate="8M"),
    "dark-720p30": Case(
        Style(
            background="dark",
            outline=None,
            rounded=False,
            glow=False,
            top_line=None,
            left=ORANGE,
            right=GREEN,
        ),
        12,
    ),
    "painting-1080p30": Case(
        Style(1920, 1080, 30, background="painting", speed=0.3, left=ORANGE, right=GREEN),
        13,
        bitrate="5M",
    ),
    "61-keys-720p30": Case(
        Style(
            lowest=36,
            highest=96,
            margin=0.05,
            background="gradient",
            left=((190, 120, 230), (120, 60, 170)),
            right=((240, 210, 80), (190, 150, 30)),
        ),
        14,
    ),
    "49-keys-720p30": Case(
        Style(
            lowest=36,
            highest=84,
            left=((230, 90, 90), (170, 40, 40)),
            right=((90, 150, 240), (40, 90, 190)),
        ),
        19,
    ),
    "fast-720p60": Case(Style(fps=60, speed=0.7), 15, bitrate="4M"),
    "small-480p30": Case(Style(854, 480, 30), 18, bitrate="1M"),
    "falling-only-720p30": Case(Style(lit_keys=False), 16),
    "lit-only-720p30": Case(Style(falling=False), 17),
    # Like pianoREADER: notes lit from one side, without outlines but a little apart.
    "shaded-720p60": Case(
        Style(
            fps=60,
            background="dark",
            outline=None,
            top_line=None,
            shading=0.5,
            gap=2,
            left=((170, 140, 250), (120, 90, 210)),
            right=((50, 215, 160), (20, 160, 110)),
        ),
        20,
        bitrate="4M",
    ),
    # Like a filmed piano (Rousseau): one colour, the keyboard lit from one side, hands over it.
    "filmed-1080p25": Case(
        Style(
            1920,
            1080,
            25,
            speed=0.25,
            background="dark",
            outline=None,
            top_line=None,
            light=0.35,
            hands=True,
            left=GREEN,
            right=GREEN,
        ),
        21,
        bitrate="6M",
    ),
}


def synthetic_video(name: str, case: Case) -> tuple[Path, list[SynthNote]]:
    """The case's video and notes, drawn the first time."""
    recipe = json.dumps(asdict(case), sort_keys=True, default=str)
    digest = hashlib.sha256(recipe.encode()).hexdigest()[:8]
    video = DATA / f"{name}-{digest}.mp4"
    truth_file = video.with_suffix(".json")
    style = case.style
    if not (video.is_file() and truth_file.is_file()):
        DATA.mkdir(parents=True, exist_ok=True)
        truth = random_piece(case.seed, case.seconds, style.lowest, style.highest)
        started = time.perf_counter()
        encode(Renderer(truth, style, case.seconds), video, case.bitrate)
        print(f"  drew {video.name} in {time.perf_counter() - started:.0f} s", file=sys.stderr)
        truth_file.write_text(json.dumps([asdict(note) for note in truth]), encoding="utf-8")
    truth = [SynthNote(**note) for note in json.loads(truth_file.read_text(encoding="utf-8"))]
    return video, truth


@dataclass(frozen=True)
class Reference:
    """A note of a reference MIDI file, in seconds."""

    pitch: int
    onset: float
    offset: float
    hand: str | None = None


type Truth = SynthNote | Reference


def reference_notes(path: Path) -> list[Reference]:
    """The notes of a MIDI file, in seconds from its start (through its tempo changes)."""
    notes: list[Reference] = []
    playing: dict[tuple[int, int], list[float]] = {}
    now = 0.0
    for message in mido.MidiFile(path):
        now += message.time
        if message.type not in ("note_on", "note_off"):
            continue
        key = (message.channel, message.note)
        if message.type == "note_on" and message.velocity > 0:
            playing.setdefault(key, []).append(now)
        elif playing.get(key):
            notes.append(Reference(message.note, playing[key].pop(0), now))
    return sorted(notes, key=lambda note: (note.onset, note.pitch))


def line_up(reference: Sequence[Reference], notes: Sequence[Note]) -> tuple[list[Reference], str]:
    """`reference` moved to the video's time, and how: first by the offset most onsets of the
    same pitch agree on (to 10 ms), then along the line through the onsets that match, loosely
    and again within 50 ms (a video may play the file a little faster or slower)."""
    by_pitch: dict[int, list[float]] = {}
    for note in reference:
        by_pitch.setdefault(note.pitch, []).append(note.onset)
    votes: Counter[int] = Counter()
    for note in notes:
        for onset in by_pitch.get(note.pitch, []):
            votes[round((note.onset - onset) * 100)] += 1
    if not votes:
        return list(reference), "no notes in common"
    offset = votes.most_common(1)[0][0] / 100
    rate, shift = 1.0, offset
    for within in (0.15, 0.05):
        moved = [_moved(note, rate, shift) for note in reference]
        pairs = _pairs(moved, notes, within)
        if len(pairs) < 2:
            break
        x = np.array([reference[i].onset for i, _ in pairs])
        y = np.array([notes[j].onset for _, j in pairs])
        rate, shift = (float(value) for value in np.polyfit(x, y, 1))
    how = f"reference starts {shift:+.2f} s into the video, at {rate:.4f} times its speed"
    return [_moved(note, rate, shift) for note in reference], how


def _moved(note: Reference, rate: float, shift: float) -> Reference:
    return Reference(note.pitch, rate * note.onset + shift, rate * note.offset + shift, note.hand)


def _arrays(items: Sequence[Truth] | Sequence[Note]) -> tuple[np.ndarray, np.ndarray]:
    intervals = np.array([[note.onset, max(note.offset, note.onset + 0.001)] for note in items])
    pitches = np.array([440.0 * 2 ** ((note.pitch - 69) / 12) for note in items])
    return intervals.reshape(-1, 2), pitches


def _pairs(
    truth: Sequence[Truth], notes: Sequence[Note], within: float = 0.05
) -> list[tuple[int, int]]:
    """Indices of the notes of `truth` and `notes` that match by pitch and onset."""
    reference, reference_pitches = _arrays(truth)
    estimate, estimate_pitches = _arrays(notes)
    return mir_eval.transcription.match_notes(
        reference,
        reference_pitches,
        estimate,
        estimate_pitches,
        onset_tolerance=within,
        offset_ratio=None,
    )


def score(truth: Sequence[Truth], notes: Sequence[Note]) -> dict[str, float]:
    if not notes:
        return {"onset_f1": 0.0, "precision": 0.0, "recall": 0.0, "offset_f1": 0.0, "hands": 0.0}
    reference, reference_pitches = _arrays(truth)
    estimate, estimate_pitches = _arrays(notes)
    precision, recall, onset_f1, _ = mir_eval.transcription.precision_recall_f1_overlap(
        reference, reference_pitches, estimate, estimate_pitches, offset_ratio=None
    )
    *_, offset_f1, _ = mir_eval.transcription.precision_recall_f1_overlap(
        reference, reference_pitches, estimate, estimate_pitches
    )
    pairs = _pairs(truth, notes)
    errors = sorted(abs(notes[j].onset - truth[i].onset) * 1000 for i, j in pairs)
    # Only notes whose hand both know: a video in one colour leaves the hands open.
    handed = [(i, j) for i, j in pairs if truth[i].hand is not None and notes[j].hand is not None]
    return {
        "onset_f1": float(onset_f1),
        "precision": float(precision),
        "recall": float(recall),
        "offset_f1": float(offset_f1),
        "hands": (
            statistics.mean(truth[i].hand == notes[j].hand for i, j in handed)
            if handed
            else float("nan")
        ),
        "error_median_ms": statistics.median(errors) if errors else 0,
        "error_p95_ms": errors[int(0.95 * (len(errors) - 1))] if errors else 0,
    }


def evaluate_synthetic(names: Sequence[str]) -> list[float]:
    print(
        f"{'case':22} {'notes':>6} {'found':>6} {'onset F1':>9} {'+offset':>8} {'hands':>6}"
        f" {'error ms (median, p95)':>23} {'time':>6}"
    )
    scores: list[float] = []
    for name in names:
        video, truth = synthetic_video(name, CASES[name])
        started = time.perf_counter()
        notes = transcribe(VideoFile(video)).notes.notes
        took = time.perf_counter() - started
        result = score(truth, notes)
        scores.append(result["onset_f1"])
        print(
            f"{name:22} {len(truth):6} {len(notes):6} {result['onset_f1']:9.3f}"
            f" {result['offset_f1']:8.3f} {result['hands']:6.3f}"
            f" {result['error_median_ms']:11.1f} {result['error_p95_ms']:11.1f} {took:5.0f}s",
            flush=True,
        )
    return scores


def evaluate_real(
    videos: Sequence[Path], references: dict[Path, Path], *, sound: bool = True
) -> list[float]:
    """Reports on each video; returns the onset F1 of those with a reference, for the notes the
    app keeps: fused when the sound agrees with the picture, the picture's otherwise, the
    sound's without a keyboard."""
    scores: list[float] = []
    for path in videos:
        started = time.perf_counter()
        try:
            result: Transcription | None = transcribe(VideoFile(path))
        except KeyboardNotFound as error:
            result = None
            print(f"{path}: no keyboard ({error})", flush=True)
        took = time.perf_counter() - started
        sets: dict[str, Sequence[Note]] = {}
        if result is not None:
            sets["picture"] = result.notes.notes
            _report_picture(path, result, took)
        heard = None
        if sound:
            started = time.perf_counter()
            heard = listen(path)
            if heard is None:
                print("  sound: the audio model is not installed, or the video is silent")
            else:
                print(
                    f"  sound: {len(heard.notes)} notes and {len(heard.pedals)} pedals heard"
                    f" in {time.perf_counter() - started:.0f} s",
                    flush=True,
                )
                sets["sound"] = notes_of(heard).notes
        kept = "picture" if result is not None else "sound"
        if result is not None and heard is not None:
            fusion = fuse(result.notes, heard.notes, result.keyboard)
            doubtful = sum(note.confidence < DOUBTFUL for note in fusion.notes.notes)
            print(
                f"  fused: {'trusted' if fusion.trusted else 'NOT trusted (picture kept)'},"
                f" sound {fusion.offset * 1000:+.0f} ms behind the picture; {fusion.paired}"
                f" paired, {fusion.seen_only} seen only, {fusion.heard_only} heard only;"
                f" {len(fusion.notes.notes)} notes, {doubtful} doubtful"
            )
            if fusion.trusted:
                sets["fused"] = fusion.notes.notes
                kept = "fused"
        midi = references.get(path)
        if midi is None or not sets:
            continue
        reference = reference_notes(midi)
        for name, notes in sets.items():
            truth, how = line_up(reference, notes)
            found = score(truth, notes)
            if name == kept:
                scores.append(found["onset_f1"])
            print(
                f"  {name:8} against {midi.name} ({len(truth)} notes; {how}):"
                f" onset F1 {found['onset_f1']:.3f} (precision {found['precision']:.3f},"
                f" recall {found['recall']:.3f}), +offset {found['offset_f1']:.3f};"
                f" onset error median {found['error_median_ms']:.1f} ms,"
                f" p95 {found['error_p95_ms']:.1f} ms",
                flush=True,
            )
    return scores


def _report_picture(path: Path, result: Transcription, took: float) -> None:
    """How the picture's two clues agree: falling notes and keys lighting up."""
    details, keys = result.details, result.keyboard.keys
    notes = result.notes.notes
    lowest, highest = pitch_name(keys[0].pitch), pitch_name(keys[-1].pitch)
    print(f"{path}: {lowest} to {highest}, {took:.0f} s", flush=True)
    if details.speed is not None and details.falling:
        share = details.confirmed / details.falling
        print(
            f"  falling notes {details.falling} at {details.speed:.1f} px/s;"
            f" {details.confirmed} ({share:.1%}) confirmed by their key lighting up"
        )
    lit_only = len(notes) - details.falling
    print(f"  lit keys {details.lit}; notes {len(notes)}, of which lit only {lit_only}")
    hands = {hand: sum(note.hand == hand for note in notes) for hand in ("L", "R")}
    one_colour = "  hands: one colour"
    print(f"  hands: {hands['L']} left, {hands['R']} right" if details.hands else one_colour)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--only", nargs="+", choices=sorted(CASES), help="synthetic cases to run")
    parser.add_argument("--video", nargs="+", type=Path, default=[], help="real videos to check")
    parser.add_argument(
        "--reference",
        nargs=2,
        action="append",
        type=Path,
        default=[],
        metavar=("VIDEO", "MIDI"),
        help="a real video and the MIDI file it was drawn from (repeatable)",
    )
    parser.add_argument(
        "--no-sound",
        action="store_true",
        help="score real videos from the picture alone, without hearing them",
    )
    args = parser.parse_args()

    references = {Path(video): Path(midi) for video, midi in args.reference}
    if args.video or references:
        scores = evaluate_real([*args.video, *references], references, sound=not args.no_sound)
        if scores:
            verdict = "met" if min(scores) >= GOAL else "not met"
            print(f"real videos: lowest onset F1 {min(scores):.3f}: goal of {GOAL} {verdict}")
        if not args.only:
            return 0
    scores = evaluate_synthetic(args.only or list(CASES))
    mean = statistics.mean(scores)
    verdict = "met" if min(scores) >= GOAL else "not met"
    print(f"mean onset F1 {mean:.3f}, lowest {min(scores):.3f}: goal of {GOAL} {verdict}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
