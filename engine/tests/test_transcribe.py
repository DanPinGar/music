from collections.abc import Sequence
from dataclasses import replace

import numpy as np

from segno_engine.artifacts import Note
from segno_engine.media import Image
from segno_engine.synthetic import Renderer, Style, SyntheticVideo, SynthNote, random_piece
from segno_engine.vision.keyboard import find_keyboard
from segno_engine.vision.layout import still_of
from segno_engine.vision.transcribe import Transcription, transcribe

SMALL = Style(width=640, height=360, fps=30)


def transcribed(
    style: Style = SMALL, seconds: float = 8, seed: int = 3
) -> tuple[list[SynthNote], Transcription]:
    truth = random_piece(seed, seconds, style.lowest, style.highest)
    return truth, transcribe(SyntheticVideo(Renderer(truth, style, seconds)))


def matched(
    truth: Sequence[SynthNote], found: Sequence[Note], within: float
) -> list[tuple[SynthNote, Note]]:
    """Pairs of the same pitch starting within `within` seconds, each note used once."""
    pairs: list[tuple[SynthNote, Note]] = []
    free = list(found)
    for note in truth:
        candidates = [
            other
            for other in free
            if other.pitch == note.pitch and abs(other.onset - note.onset) <= within
        ]
        if candidates:
            best = min(candidates, key=lambda other: abs(other.onset - note.onset))
            free.remove(best)
            pairs.append((note, best))
    return pairs


def test_finds_every_note_with_its_hand_better_than_a_frame() -> None:
    truth, result = transcribed()
    notes = result.notes.notes

    pairs = matched(truth, notes, within=0.025)
    assert len(pairs) == len(truth) == len(notes)
    assert all(note.hand == found.hand for note, found in pairs)
    errors = [abs(found.onset - note.onset) for note, found in pairs]
    assert float(np.median(errors)) < 0.01  # a frame lasts 0.033 s
    assert all(abs(found.offset - note.offset) < 0.05 for note, found in pairs)
    assert result.details.speed is not None
    assert abs(result.details.speed - SMALL.speed * SMALL.height) < 1
    assert all(found.confidence >= 0.9 and found.sources == ("vision",) for found in notes)
    assert [note.id for note in notes] == [f"n_{index:04d}" for index in range(1, len(notes) + 1)]


def test_reads_falling_notes_without_lit_keys() -> None:
    truth, result = transcribed(replace(SMALL, lit_keys=False, background="dark", outline=None))
    assert len(matched(truth, result.notes.notes, within=0.025)) == len(truth)
    assert len(result.notes.notes) == len(truth)
    assert result.details.lit == 0


def test_reads_lit_keys_without_falling_notes() -> None:
    truth, result = transcribed(replace(SMALL, falling=False))
    # A lit key tells the frame a note started in: within half a frame.
    assert len(matched(truth, result.notes.notes, within=0.5 / SMALL.fps + 0.002)) >= 0.95 * len(
        truth
    )
    assert result.details.falling == 0


def test_leaves_the_hands_open_with_one_colour() -> None:
    one = ((110, 170, 230), (30, 100, 190))
    _, result = transcribed(replace(SMALL, left=one, right=one))
    assert all(note.hand is None and note.track == 0 for note in result.notes.notes)
    assert not result.details.hands


def test_reads_notes_lit_from_one_side() -> None:
    # As pianoREADER draws them: the colour fades across each note, on many keys by more than
    # flat colour would allow where its notes are sampled. No lit keys to make up for notes
    # the strip misses.
    style = replace(SMALL, shading=0.65, outline=None, background="dark", lit_keys=False)
    truth, result = transcribed(style)
    assert len(matched(truth, result.notes.notes, within=0.025)) == len(truth)
    assert len(result.notes.notes) == len(truth)


def test_sees_the_background_of_a_key_its_notes_cover_most_of_the_time() -> None:
    # A key held down two thirds of the video: the median of the samples is its note.
    seconds = 8.0
    held = [SynthNote(72, start + 0.3, start + 0.95, "R") for start in np.arange(0, 7, 1.0)]
    others = [note for note in random_piece(6, seconds) if note.pitch != 72]
    truth = sorted([*held, *others], key=lambda note: note.onset)
    result = transcribe(SyntheticVideo(Renderer(truth, SMALL, seconds)))
    notes = result.notes.notes
    assert len(matched(held, [note for note in notes if note.pitch == 72], within=0.025)) == 7
    assert len(matched(truth, notes, within=0.025)) == len(truth) == len(notes)


def test_finds_the_keyboard_under_a_chord_held_through_a_short_clip() -> None:
    # Lit through nearly every frame, the chord's keys are coloured in the median of the frames.
    held = [SynthNote(pitch, 0.3, 3.7, "L") for pitch in (45, 52, 61)]
    melody = [SynthNote(65, 0.3, 1.5, "R"), SynthNote(62, 1.6, 2.4, "R")]
    video = SyntheticVideo(Renderer([*held, *melody], SMALL, 4))
    assert len(find_keyboard(still_of(video.samples(31))).keys) < 88
    result = transcribe(video)
    assert [key.pitch for key in result.keyboard.keys] == list(range(21, 109))


def test_finds_a_filmed_keyboard_with_hands_over_it() -> None:
    style = replace(SMALL, light=0.4, hands=True, background="dark", glow=False)
    truth = random_piece(9, 8)
    video = SyntheticVideo(Renderer(truth, style, 8))
    # The hands rest over some keys in most frames: the median of the frames shows only the
    # keys between them.
    assert len(find_keyboard(still_of(video.samples(31))).keys) < 88
    result = transcribe(video)
    assert [key.pitch for key in result.keyboard.keys] == list(range(21, 109))
    assert len(matched(truth, result.notes.notes, within=0.025)) == len(truth)


def test_finds_a_smaller_keyboard_and_its_octave() -> None:
    style = replace(SMALL, lowest=36, highest=96, margin=0.05, background="painting")
    truth, result = transcribed(style, seed=5)
    assert result.keyboard.keys[0].pitch == 36
    assert len(matched(truth, result.notes.notes, within=0.025)) == len(truth)


class TitledRenderer(Renderer):
    """A video that opens on a title over a dark screen, as many do."""

    def frame(self, index: int) -> Image:
        if index / self.style.fps < 0.5:
            frame = np.full((self.style.height, self.style.width, 3), 30, np.uint8)
            frame[150:200, 200:440] = (240, 200, 60)
            return frame
        return super().frame(index)


def test_sets_titles_aside() -> None:
    truth = [
        SynthNote(note.pitch, note.onset + 1.5, note.offset + 1.5, note.hand)
        for note in random_piece(4, 6)
    ]
    result = transcribe(SyntheticVideo(TitledRenderer(truth, SMALL, 8)))
    notes = result.notes.notes
    assert len(matched(truth, notes, within=0.025)) == len(truth) == len(notes)


def test_reports_its_progress() -> None:
    truth = random_piece(1, 3)
    heard: list[tuple[str, float]] = []
    transcribe(
        SyntheticVideo(Renderer(truth, SMALL, 3)),
        progress=lambda stage, done: heard.append((stage, done)),
    )
    stages = [stage for stage, _ in heard]
    assert (stages[0], stages[-1]) == ("keyboard", "notes")
    frames = [done for stage, done in heard if stage == "frames"]
    assert frames == sorted(frames)
    assert frames[-1] == 1.0
