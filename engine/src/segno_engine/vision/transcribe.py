"""Transcription from the picture alone: the keyboard, then the falling notes and the lit keys
of every frame, then the hands.

Falling notes give the times (better than a frame) and keep apart repeated notes that a lit
key would merge; lit keys confirm them and fill in what the strip above the keyboard could not
see, such as the notes that start the video. Videos with only one of the two still work.
"""

from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray

from segno_engine.artifacts import Keyboard, Note, Notes
from segno_engine.media import FrameSource, Image, MediaError
from segno_engine.vision.bars import BarNote, bar_notes, fall_speed
from segno_engine.vision.colour import lab
from segno_engine.vision.hands import MIN_CHROMA, split_hands
from segno_engine.vision.keyboard import KeyboardNotFound, find_keyboard
from segno_engine.vision.keys import LitNote, key_states, lit_notes
from segno_engine.vision.layout import (
    Layout,
    background_of,
    make_layout,
    neutral_still,
    still_of,
)
from segno_engine.vision.observe import Observations, observe

# Frames looked at to find the keyboard and the background.
SAMPLES = 31
# The share of finding the keyboard spent reading those frames (seeking is slow).
SAMPLING = 0.8
# White keys are also looked for in each pixel's value this share of the way up the samples.
UNCOVERED = 0.9
# A lit key and a falling note start together when this close (before correcting the offset).
SAME_START = 0.1
# A falling note is confirmed when its key lights up this soon after it starts.
CONFIRM_WITHIN = 0.1
# A falling note fewer looks saw than this share of those at it (glitter drifting where notes
# were played, rather than a note falling) counts only if its key lights up.
CLEAR = 0.85
# A key lit up without a falling note counts when its hue is within this many degrees of a
# falling note's, and when lit keys confirm at least this share of the falling notes.
SAME_HUE = 35.0
AGREEMENT = 0.9
# Below this many falling notes, too few to judge how far lit keys agree with them: lit keys
# are trusted.
TRUSTED_FEW = 20
# Confidence of each kind of note.
CONFIRMED = 0.95
FALLING_ONLY = 0.6
LIT_ONLY = 0.5
SINGLE_SOURCE = 0.85

type Progress = Callable[[str, float], None]


@dataclass(frozen=True)
class Details:
    """How the transcription went, for logs and the evaluation."""

    frames: int
    speed: float | None
    """Rows per second the notes fall; None without falling notes."""
    shift: float
    """Seconds added to the falling notes' times so they start when their keys light up."""
    falling: int
    lit: int
    confirmed: int
    """Falling notes whose key lit up."""
    hands: bool


@dataclass(frozen=True)
class Transcription:
    keyboard: Keyboard
    notes: Notes
    details: Details


@dataclass(frozen=True)
class _Found:
    key: int
    onset: float
    offset: float
    confidence: float
    colour: NDArray[np.float32] | None


def transcribe(
    source: FrameSource, lowest: int | None = None, progress: Progress | None = None
) -> Transcription:
    """The notes in a falling-notes video. `lowest` is the pitch of the keyboard's leftmost key
    when known. `progress` hears the stage and how much of it is done."""
    report: Progress = progress or (lambda stage, fraction: None)
    info = source.info
    report("keyboard", 0.0)
    samples = source.samples(SAMPLES, lambda done: report("keyboard", SAMPLING * done))
    if not samples:
        raise MediaError("the video has no frames")
    keyboard = _keyboard(samples, lowest)
    layout = make_layout(keyboard, info)
    observations = observe(
        source, layout, background_of(samples, layout), lambda done: report("frames", done)
    )

    report("notes", 0.0)
    fps = info.fps
    states = key_states(observations.keys, layout.black, fps)
    lit = states.lit
    lits = lit_notes(lit)
    usual = states.usual[:: observations.step][: observations.looks]
    speed = fall_speed(observations, fps, usual)
    falling = (
        bar_notes(observations, usual, layout.strip_rows, layout.hit, fps, speed) if speed else []
    )
    shift = _shift(falling, lits, fps)

    found: list[_Found] = []
    confirmed = 0
    lights_keys = len(lits) >= 5
    if falling and speed:
        colours = _falling_colours(observations, layout, falling, fps, speed)
        kept: list[BarNote] = []
        for note, colour in zip(falling, colours, strict=True):
            onset, offset = note.onset + shift, note.offset + shift
            # Renderers may leave a repeated note's key dark for a few frames before lighting
            # it again, so its new start is visible.
            first = max(0, int(np.ceil(onset * fps)))
            last = max(
                first + 1, int(np.floor((onset + min(CONFIRM_WITHIN, offset - onset)) * fps)) + 1
            )
            lit_then = first < lit.shape[0] and bool(lit[first:last, note.key].any())
            if note.clarity < CLEAR and not lit_then:
                continue
            kept.append(note)
            confirmed += lit_then
            confidence = (CONFIRMED if lit_then else FALLING_ONLY) if lights_keys else SINGLE_SOURCE
            found.append(_Found(note.key, onset, offset, confidence, colour))
        falling = kept
        # Lit keys add notes of their own only where they agree with the falling notes: some
        # renderers' glow lights the neighbouring keys as well.
        if len(falling) < TRUSTED_FEW or confirmed >= AGREEMENT * len(falling):
            palette = _hues([note.colour for note in found])
            found += _unexplained(lits, falling, shift, observations, fps, palette)
    else:
        for note in lits:
            onset, offset = (note.first - 0.5) / fps, (note.last - 0.5) / fps
            found.append(
                _Found(note.key, onset, offset, SINGLE_SOURCE, _lit_colour(observations, note))
            )

    pitches = [keyboard.keys[note.key].pitch for note in found]
    tracks, hands = split_hands([note.colour for note in found], pitches)
    ordered = sorted(range(len(found)), key=lambda index: (found[index].onset, pitches[index]))
    notes = [
        Note(
            id=f"n_{number:04d}",
            pitch=pitches[index],
            onset=round(max(0.0, found[index].onset), 4),
            offset=round(max(found[index].offset, found[index].onset, 0.0), 4),
            hand=hands[index],
            track=tracks[index],
            confidence=found[index].confidence,
            sources=("vision",),
        )
        for number, index in enumerate(ordered, start=1)
    ]
    details = Details(
        frames=observations.frames,
        speed=speed,
        shift=shift,
        falling=len(falling),
        lit=len(lits),
        confirmed=confirmed,
        hands=any(hand is not None for hand in hands),
    )
    report("notes", 1.0)
    return Transcription(keyboard, Notes(notes=tuple(notes)), details)


def _keyboard(samples: list[Image], lowest: int | None) -> Keyboard:
    """The keyboard in the median of `samples`, unless another still finds more keys: one with
    the white keys as the brighter samples show them (hands over a filmed keyboard hide some
    in most frames), or one with every key at rest (a chord held through most of a short clip
    stays lit in the median)."""
    stack = np.stack(samples)
    still = still_of(stack)
    found: list[Keyboard] = []
    errors: list[KeyboardNotFound] = []
    candidates: tuple[Callable[[], tuple[Image, Image | None]], ...] = (
        lambda: (still, None),
        lambda: (still, still_of(stack, UNCOVERED)),
        lambda: (neutral_still(stack), None),
    )
    for make_still in candidates:
        keys, whites = make_still()
        try:
            keyboard = find_keyboard(keys, lowest, whites)
        except KeyboardNotFound as error:
            errors.append(error)
            continue
        if len(keyboard.keys) >= 88:
            return keyboard
        found.append(keyboard)
    if not found:
        raise errors[0]
    return max(found, key=lambda keyboard: len(keyboard.keys))


def _shift(falling: list[BarNote], lits: list[LitNote], fps: float) -> float:
    """What to add to falling notes' times so they start with their keys lighting up.

    Renderers light a key on the first frame at or after its note starts, half a frame late
    on average. A few rows of difference between the keyboard's top and where notes really
    start sounding would otherwise delay or advance every note.
    """
    starts: dict[int, list[float]] = defaultdict(list)
    for note in lits:
        starts[note.key].append((note.first - 0.5) / fps)
    differences = [
        start - note.onset
        for note in falling
        for start in starts.get(note.key, [])
        if abs(start - note.onset) < SAME_START
    ]
    return float(np.median(differences)) if len(differences) >= 5 else 0.0


def _unexplained(
    lits: list[LitNote],
    falling: list[BarNote],
    shift: float,
    observations: Observations,
    fps: float,
    palette: NDArray[np.float64],
) -> list[_Found]:
    """Keys that lit up without a falling note to explain it (the start of the video, or a
    note the strip missed). A key held through repeated notes stays lit across them: the first
    of them explains it. Renderers light keys in their notes' colours (`palette`, hues as unit
    vectors): a key changing to another colour has a hand over it, on a filmed piano."""
    by_key: dict[int, list[BarNote]] = defaultdict(list)
    for note in falling:
        by_key[note.key].append(note)
    extra: list[_Found] = []
    for note in lits:
        if note.last - note.first < 2:
            continue
        onset, offset = (note.first - 0.5) / fps, (note.last - 0.5) / fps
        explained = any(
            bar.onset + shift - SAME_START <= onset <= bar.offset + shift
            for bar in by_key[note.key]
        )
        colour = _lit_colour(observations, note)
        if not explained and _in_palette(colour, palette):
            extra.append(_Found(note.key, onset, offset, LIT_ONLY, colour))
    return extra


def _hues(colours: list[NDArray[np.float32] | None]) -> NDArray[np.float64]:
    """The hues of the CIELAB `colours` that have one, as unit vectors: (count, 2)."""
    hues = [
        (float(colour[1]) / chroma, float(colour[2]) / chroma)
        for colour in colours
        if colour is not None and (chroma := float(np.hypot(colour[1], colour[2]))) >= MIN_CHROMA
    ]
    return np.array(hues, np.float64).reshape(-1, 2)


def _in_palette(colour: NDArray[np.float32] | None, palette: NDArray[np.float64]) -> bool:
    """Whether `colour` has about the hue of one in `palette` (always, without a palette)."""
    if palette.size == 0:
        return True
    hue = _hues([colour])
    return bool(hue.size) and float((palette @ hue[0]).max()) >= np.cos(np.radians(SAME_HUE))


def _falling_colours(
    observations: Observations, layout: Layout, falling: list[BarNote], fps: float, speed: float
) -> list[NDArray[np.float32] | None]:
    """Each falling note's colour, where it crossed the middle of the strip."""
    middle = observations.rows // 2
    ahead = (layout.hit - layout.strip_rows[middle]) / speed
    colours: list[NDArray[np.float32] | None] = [None] * len(falling)
    by_key: dict[int, list[int]] = defaultdict(list)
    for index, note in enumerate(falling):
        by_key[note.key].append(index)
    rate = fps / observations.step
    for key, indices in by_key.items():
        covered = observations.covered_rows(key)[:, middle]
        for index in indices:
            note = falling[index]
            length = note.offset - note.onset
            start = int(np.ceil((note.onset + 0.25 * length - ahead) * rate))
            end = int(np.floor((note.offset - 0.25 * length - ahead) * rate))
            if end < start:
                start = end = round(((note.onset + note.offset) / 2 - ahead) * rate)
            looks = np.arange(max(0, start), min(observations.looks - 1, end) + 1)
            seen = looks[covered[looks]] if looks.size else looks
            if seen.size:
                colours[index] = lab(np.median(observations.middle[seen, key], axis=0))
    return colours


def _lit_colour(observations: Observations, note: LitNote) -> NDArray[np.float32] | None:
    frames = observations.keys[note.first + 1 : note.last, note.key]
    if frames.size == 0:
        frames = observations.keys[note.first : note.last, note.key]
    return lab(np.median(frames, axis=0)) if frames.size else None
