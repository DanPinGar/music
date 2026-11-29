"""Scores the transcription from the picture (`segno-engine transcribe`).

Synthetic videos are drawn from known notes in varied styles and encoded as H.264, like a
download, then scored against those notes with mir_eval: note F1 by onset (within 50 ms), by
onset and offset, and the share of matched notes given the right hand. Phase 1B aims at an
onset F1 of at least 0.95 on clean falling-notes videos.

Real videos have no reference notes, so for them it reports how far the picture's two clues
agree: falling notes whose key lit up, and keys that lit up without a falling note.

    uv run --project engine --group eval python eval/transcription/evaluate.py
    uv run --project engine --group eval python eval/transcription/evaluate.py --only fast-720p60
    uv run --project engine --group eval python eval/transcription/evaluate.py --video a.mp4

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
from collections.abc import Sequence
from dataclasses import asdict, dataclass
from pathlib import Path

import mir_eval
import numpy as np

from segno_engine.artifacts import Note
from segno_engine.media import VideoFile
from segno_engine.midi import pitch_name
from segno_engine.synthetic import Renderer, Style, SynthNote, encode, random_piece
from segno_engine.vision.transcribe import transcribe

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "eval" / "data" / "transcription"
GOAL = 0.95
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


def score(truth: Sequence[SynthNote], notes: Sequence[Note]) -> dict[str, float]:
    def arrays(items: Sequence[SynthNote] | Sequence[Note]) -> tuple[np.ndarray, np.ndarray]:
        intervals = np.array([[note.onset, max(note.offset, note.onset + 0.001)] for note in items])
        pitches = np.array([440.0 * 2 ** ((note.pitch - 69) / 12) for note in items])
        return intervals.reshape(-1, 2), pitches

    if not notes:
        return {"onset_f1": 0.0, "precision": 0.0, "recall": 0.0, "offset_f1": 0.0, "hands": 0.0}
    reference, reference_pitches = arrays(truth)
    estimate, estimate_pitches = arrays(notes)
    precision, recall, onset_f1, _ = mir_eval.transcription.precision_recall_f1_overlap(
        reference, reference_pitches, estimate, estimate_pitches, offset_ratio=None
    )
    *_, offset_f1, _ = mir_eval.transcription.precision_recall_f1_overlap(
        reference, reference_pitches, estimate, estimate_pitches
    )
    pairs = mir_eval.transcription.match_notes(
        reference, reference_pitches, estimate, estimate_pitches, offset_ratio=None
    )
    errors = sorted(abs(notes[j].onset - truth[i].onset) * 1000 for i, j in pairs)
    return {
        "onset_f1": float(onset_f1),
        "precision": float(precision),
        "recall": float(recall),
        "offset_f1": float(offset_f1),
        "hands": statistics.mean(truth[i].hand == notes[j].hand for i, j in pairs) if pairs else 0,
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


def evaluate_real(videos: Sequence[Path]) -> None:
    for path in videos:
        started = time.perf_counter()
        result = transcribe(VideoFile(path))
        took = time.perf_counter() - started
        details, keys = result.details, result.keyboard.keys
        notes = result.notes.notes
        lowest, highest = pitch_name(keys[0].pitch), pitch_name(keys[-1].pitch)
        print(f"{path}: {lowest} to {highest}, {took:.0f} s")
        if details.speed is not None and details.falling:
            share = details.confirmed / details.falling
            print(
                f"  falling notes {details.falling} at {details.speed:.1f} px/s;"
                f" {details.confirmed} ({share:.1%}) confirmed by their key lighting up"
            )
        lit_only = len(notes) - details.falling
        print(f"  lit keys {details.lit}; notes {len(notes)}, of which lit only {lit_only}")
        hands = {hand: sum(note.hand == hand for note in notes) for hand in ("L", "R")}
        print(
            f"  hands: {hands['L']} left, {hands['R']} right"
            if details.hands
            else "  hands: one colour"
        )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--only", nargs="+", choices=sorted(CASES), help="synthetic cases to run")
    parser.add_argument("--video", nargs="+", type=Path, default=[], help="real videos to check")
    args = parser.parse_args()

    if args.video:
        evaluate_real(args.video)
        if not args.only:
            return 0
    scores = evaluate_synthetic(args.only or list(CASES))
    mean = statistics.mean(scores)
    verdict = "met" if min(scores) >= GOAL else "not met"
    print(f"mean onset F1 {mean:.3f}, lowest {min(scores):.3f}: goal of {GOAL} {verdict}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
