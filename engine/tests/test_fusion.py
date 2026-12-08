import random

import pytest

from segno_engine.artifacts import Key, Keyboard, Note, Notes
from segno_engine.audio.transkun import Event
from segno_engine.fusion import BOTH, HEARD_ONLY, UNHEARD, fuse

KEYBOARD = Keyboard(
    width=880,
    height=100,
    top=50,
    black_bottom=80,
    bottom=100,
    keys=tuple(
        Key(pitch=pitch, black=pitch % 12 in (1, 3, 6, 8, 10), left=i * 10, right=i * 10 + 10)
        for i, pitch in enumerate(range(36, 85))
    ),
)


def seen_notes(count: int = 40, seed: int = 1) -> list[Note]:
    rng = random.Random(seed)
    notes: list[Note] = []
    for number in range(count):
        onset = 0.5 + 0.25 * number
        pitch = rng.randrange(48, 72)
        notes.append(
            Note(
                id=f"n_{number + 1:04d}",
                pitch=pitch,
                onset=onset,
                offset=onset + 0.2,
                hand="L" if pitch < 60 else "R",
                track=0 if pitch < 60 else 1,
                confidence=0.95,
                sources=("vision",),
            )
        )
    return notes


def heard_of(notes: list[Note], delay: float, seed: int = 2) -> list[Event]:
    """What the sound would give: the same notes `delay` later, a few ms apart, with a
    velocity."""
    rng = random.Random(seed)
    return [
        Event(
            note.pitch,
            note.onset + delay + rng.uniform(-0.004, 0.004),
            note.offset + delay + 0.05,
            60 + note.pitch % 20,
        )
        for note in notes
    ]


def test_pairs_the_same_notes_once_the_sounds_delay_is_known() -> None:
    seen = seen_notes()
    heard = heard_of(seen, 0.057)
    fusion = fuse(Notes(notes=tuple(seen)), heard, KEYBOARD)

    assert fusion.trusted
    assert fusion.offset == pytest.approx(0.057, abs=0.003)
    assert (fusion.paired, fusion.seen_only, fusion.heard_only) == (40, 0, 0)
    for note, event, original in zip(fusion.notes.notes, heard, seen, strict=True):
        # The sound's times and velocity; the picture's hand and colour.
        assert (note.pitch, note.onset, note.velocity) == (
            event.pitch,
            round(event.onset, 4),
            event.velocity,
        )
        assert (note.hand, note.track) == (original.hand, original.track)
        assert note.sources == ("vision", "audio")
        assert note.confidence == BOTH


def test_notes_only_seen_or_only_heard_are_doubtful() -> None:
    seen = seen_notes()
    heard = heard_of(seen, -0.03)
    missed = heard.pop(10)
    extra = Event(seen[20].pitch + 1, seen[20].onset - 0.03, seen[20].offset, 70)
    outside = Event(100, 3.0, 3.5, 70)  # above the keyboard drawn: not the picture's piano
    heard += [extra, outside]
    fusion = fuse(Notes(notes=tuple(seen)), heard, KEYBOARD)

    assert (fusion.paired, fusion.seen_only, fusion.heard_only) == (39, 1, 1)
    only_seen = next(note for note in fusion.notes.notes if note.sources == ("vision",))
    assert only_seen.pitch == missed.pitch
    assert only_seen.onset == pytest.approx(seen[10].onset - 0.03, abs=0.005)
    assert only_seen.confidence == pytest.approx(0.95 * UNHEARD, abs=0.001)
    assert only_seen.velocity is None
    only_heard = next(note for note in fusion.notes.notes if note.sources == ("audio",))
    assert (only_heard.pitch, only_heard.confidence) == (extra.pitch, HEARD_ONLY)
    # The hand of the seen note nearest in pitch at that time.
    assert only_heard.hand == seen[20].hand
    ids = [note.id for note in fusion.notes.notes]
    assert ids == [f"n_{number:04d}" for number in range(1, 42)]
    onsets = [note.onset for note in fusion.notes.notes]
    assert onsets == sorted(onsets)


def test_a_sound_that_is_not_the_pictures_changes_nothing() -> None:
    seen = Notes(notes=tuple(seen_notes()))
    other = heard_of(seen_notes(seed=7), 0.0)
    fusion = fuse(seen, other, KEYBOARD)
    assert not fusion.trusted
    assert fusion.notes == seen
    assert fusion.heard_only == 0


def test_without_notes_heard_the_picture_stands() -> None:
    seen = Notes(notes=tuple(seen_notes()))
    fusion = fuse(seen, [], KEYBOARD)
    assert (fusion.trusted, fusion.offset, fusion.notes) == (False, 0.0, seen)
