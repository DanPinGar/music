"""Fusion of the notes seen in the picture with those heard in the sound (PLAN §4.4).

1. **Offset.** The sound of a video may run a little ahead of or behind its picture: the
   difference most onsets of the same pitch agree on.
2. **Pairs.** Each seen note is paired with a heard note of the same pitch that starts within
   50 ms of it, once that offset is allowed for.
3. **Best of each.** A pair takes its hand and colour from the picture, which tells them apart
   without doubt, and its end too: a note drawn ends when its key is let go, while the sound
   fades or is held by the pedal. Its onset and velocity come from the sound, which is what one
   hears. Notes only seen move by the offset onto the sound's time.
4. **Confidence.** When the sound agrees with the picture (most seen notes heard), a note both
   found is certain, a note only seen is doubtful, and a note only heard is added as doubtful;
   otherwise the sound is not the picture's (another recording, or the picture is wrong), and
   the seen notes are kept as they were.
"""

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np

from segno_engine.artifacts import Hand, Keyboard, Note, Notes
from segno_engine.audio.transkun import Event

# Seen and heard onsets of a pitch within this (seconds) are the same note.
SAME_NOTE = 0.05
# The offset is looked for within this (seconds), in steps of BIN.
FARTHEST = 0.5
BIN = 0.005
# Below this many pairs, or this share of the seen notes heard, the sound does not judge the
# picture.
FEWEST_PAIRS = 10
AGREEMENT = 0.7
# Confidence of the notes.
BOTH = 0.98
HEARD_ONLY = 0.5
UNHEARD = 0.65
"""Factor on the picture's confidence of a note the sound did not hear."""
# A note only heard takes the hand of the seen note nearest in pitch sounding within this.
NEIGHBOURHOOD = 0.5


@dataclass(frozen=True)
class Fusion:
    notes: Notes
    trusted: bool
    """Whether the sound agreed with the picture enough to judge it."""
    offset: float
    """Seconds the sound runs behind the picture (negative: ahead)."""
    paired: int
    """Seen notes that were heard."""
    seen_only: int
    heard_only: int


def fuse(seen: Notes, heard: Sequence[Event], keyboard: Keyboard) -> Fusion:
    """The notes of `seen` (from the picture) and `heard` (from the sound) together."""
    notes = seen.notes
    offset = _offset(notes, heard)
    pairs = _pairs(notes, heard, offset)
    trusted = len(pairs) >= FEWEST_PAIRS and len(pairs) >= AGREEMENT * len(notes)
    if not trusted:
        return Fusion(seen, False, offset, len(pairs), len(notes) - len(pairs), 0)

    lowest, highest = keyboard.keys[0].pitch, keyboard.keys[-1].pitch
    by_seen = dict(pairs)
    paired_heard = set(by_seen.values())
    found: list[Note] = []
    for index, note in enumerate(notes):
        match = by_seen.get(index)
        if match is None:
            found.append(
                note.model_copy(
                    update={
                        "onset": max(0.0, note.onset + offset),
                        "offset": max(0.0, note.offset + offset),
                        "confidence": round(note.confidence * UNHEARD, 3),
                    }
                )
            )
            continue
        event = heard[match]
        found.append(
            note.model_copy(
                update={
                    "onset": event.onset,
                    "offset": max(note.offset + offset, event.onset),
                    "velocity": max(1, min(127, event.velocity)),
                    "confidence": BOTH,
                    "sources": ("vision", "audio"),
                }
            )
        )
    sounding = _sounding(notes, offset)
    for index, event in enumerate(heard):
        if index in paired_heard or not lowest <= event.pitch <= highest:
            continue
        hand, track = _neighbour(sounding, event)
        found.append(
            Note(
                id="",
                pitch=event.pitch,
                onset=event.onset,
                offset=max(event.offset, event.onset),
                velocity=max(1, min(127, event.velocity)),
                hand=hand,
                track=track,
                confidence=HEARD_ONLY,
                sources=("audio",),
            )
        )
    heard_only = len(found) - len(notes)
    found.sort(key=lambda note: (note.onset, note.pitch))
    numbered = tuple(
        note.model_copy(
            update={
                "id": f"n_{number:04d}",
                "onset": round(note.onset, 4),
                "offset": round(note.offset, 4),
            }
        )
        for number, note in enumerate(found, start=1)
    )
    return Fusion(
        Notes(notes=numbered), True, offset, len(pairs), len(notes) - len(pairs), heard_only
    )


def _offset(notes: Sequence[Note], heard: Sequence[Event]) -> float:
    """What to add to the picture's times to reach the sound's: the difference between heard
    and seen onsets of the same pitch that most notes agree on, refined by their median."""
    by_pitch: dict[int, list[float]] = defaultdict(list)
    for event in heard:
        by_pitch[event.pitch].append(event.onset)
    differences = np.array(
        [
            onset - note.onset
            for note in notes
            for onset in by_pitch.get(note.pitch, ())
            if abs(onset - note.onset) <= FARTHEST
        ]
    )
    if differences.size == 0:
        return 0.0
    edges = np.arange(-FARTHEST, FARTHEST + BIN, BIN)
    counts, _ = np.histogram(differences, edges)
    # Neighbouring bins together, so a peak split between two still wins.
    smoothed = np.convolve(counts, np.ones(3), mode="same")
    peak = edges[int(smoothed.argmax())] + BIN / 2
    near = differences[np.abs(differences - peak) <= 2 * BIN]
    return round(float(np.median(near)), 4) if near.size else 0.0


def _pairs(notes: Sequence[Note], heard: Sequence[Event], offset: float) -> list[tuple[int, int]]:
    """(seen, heard) indices of the notes that are the same, closest first, each used once."""
    by_pitch: dict[int, list[int]] = defaultdict(list)
    for index, event in enumerate(heard):
        by_pitch[event.pitch].append(index)
    candidates = sorted(
        (abs(heard[other].onset - note.onset - offset), index, other)
        for index, note in enumerate(notes)
        for other in by_pitch.get(note.pitch, ())
        if abs(heard[other].onset - note.onset - offset) <= SAME_NOTE
    )
    taken_seen: set[int] = set()
    taken_heard: set[int] = set()
    pairs: list[tuple[int, int]] = []
    for _, index, other in candidates:
        if index in taken_seen or other in taken_heard:
            continue
        taken_seen.add(index)
        taken_heard.add(other)
        pairs.append((index, other))
    return pairs


@dataclass(frozen=True)
class _Sounding:
    onset: float
    offset: float
    pitch: int
    hand: Hand | None
    track: int | None


def _sounding(notes: Sequence[Note], offset: float) -> list[_Sounding]:
    return [
        _Sounding(note.onset + offset, note.offset + offset, note.pitch, note.hand, note.track)
        for note in notes
        if note.hand is not None or note.track is not None
    ]


def _neighbour(sounding: list[_Sounding], event: Event) -> tuple[Hand | None, int | None]:
    """The hand and colour of the seen note nearest in pitch to `event` around its time."""
    near = [
        note
        for note in sounding
        if note.onset - NEIGHBOURHOOD <= event.onset <= note.offset + NEIGHBOURHOOD
    ]
    if not near:
        return None, None
    nearest = min(near, key=lambda note: abs(note.pitch - event.pitch))
    return nearest.hand, nearest.track
