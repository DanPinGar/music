"""Finding the keyboard drawn in a falling-notes video, and which key is which.

Works on a still of the video without lit keys or notes (the median of frames spread over it),
and may take the white keys from another (hands over a filmed keyboard hide some of them in
most frames). Rows through the white keys alone are bright runs of the same width with thin
dark gaps; the
rows above them cross the black keys. The black keys come in groups of two and three, which
names every white key; the octave is the one that centres the keyboard near middle C, as real
keyboards are (88 keys: A0 to C8, 61: C2 to C7), unless the caller knows the lowest key.
"""

from dataclasses import dataclass
from itertools import pairwise

import numpy as np
from numpy.typing import NDArray

from segno_engine.artifacts import Key, Keyboard
from segno_engine.media import Image
from segno_engine.vision.colour import luminance

# White keys from C to B: is there a black key between each one and the next?
BLACK_AFTER = (True, True, False, True, True, True, False)
WHITE_SEMITONES = (0, 2, 4, 5, 7, 9, 11)
# The pitch real keyboards are centred around (88 keys: 64.5; 61 keys: 66; 49 keys: 60).
CENTRE_PITCH = 63
MIN_WHITE_KEYS = 12
# White keys are at least this share as bright as the brightest near them...
WHITE = 0.72
# ...which is at least this share as bright as the brightest in the picture.
DIMMEST = 0.5


class KeyboardNotFound(Exception):
    """No piano keyboard in the picture."""


@dataclass(frozen=True)
class Span:
    start: float
    end: float

    @property
    def width(self) -> float:
        return self.end - self.start

    @property
    def centre(self) -> float:
        return (self.start + self.end) / 2


def runs(mask: NDArray[np.bool_]) -> list[Span]:
    """The stretches of `True` in a row of booleans."""
    padded = np.concatenate([[False], mask, [False]])
    changes = np.flatnonzero(padded[1:] != padded[:-1])
    return [
        Span(float(start), float(end))
        for start, end in zip(changes[::2], changes[1::2], strict=True)
    ]


def white_chain(bright: NDArray[np.bool_]) -> list[Span]:
    """The longest series of bright runs that look like white keys side by side: about the same
    width, with thin gaps. Its first and last runs may be cut short by the frame."""
    spans = [span for span in runs(bright) if span.width >= 3]
    if len(spans) < MIN_WHITE_KEYS:
        return []
    typical = float(np.median([span.width for span in spans]))
    best: list[Span] = []
    chain: list[Span] = []
    for span in spans:
        regular = abs(span.width - typical) <= 0.25 * typical
        cut = (span.start == 0 or span.end == len(bright)) and span.width >= 0.4 * typical
        joined = bool(chain) and span.start - chain[-1].end <= 0.35 * typical
        if (regular or cut) and joined:
            chain.append(span)
        else:
            if len(chain) > len(best):
                best = chain
            chain = [span] if regular or cut else []
    if len(chain) > len(best):
        best = chain
    return best if len(best) >= MIN_WHITE_KEYS else []


def black_runs(dark: NDArray[np.bool_], white_width: float, start: float, end: float) -> list[Span]:
    """Dark runs between `start` and `end` as wide as black keys."""
    return [
        span
        for span in runs(dark)
        if start <= span.start
        and span.end <= end
        and 0.3 * white_width <= span.width <= 0.95 * white_width
    ]


@dataclass(frozen=True)
class _Lightness:
    """A still's luminance, and how bright a pixel must be there to be part of a white key."""

    gray: NDArray[np.float32]
    threshold: NDArray[np.float32]
    bright: NDArray[np.bool_]


def _lightness(still: Image) -> _Lightness:
    gray = luminance(still)
    level = float(np.percentile(gray, 99.5))
    if level < 100:
        raise KeyboardNotFound("nothing bright enough to be white keys")
    # White keys are bright for where they are: the light may fall off across a filmed
    # keyboard. What is not half as bright as the brightest in the picture is never white.
    threshold = (WHITE * np.maximum(_nearby_level(gray), DIMMEST * level)).astype(np.float32)
    return _Lightness(gray, threshold, gray > threshold)


def find_keyboard(
    still: Image, lowest: int | None = None, uncovered: Image | None = None
) -> Keyboard:
    """The keyboard in `still`, a frame without lit keys. `lowest` is the pitch of its leftmost
    key when known; otherwise the octave is guessed. `uncovered`, when given, is a still where
    hands hide fewer white keys (made of the brighter frames), used for the white keys alone:
    lit black keys may show in it."""
    keys = _lightness(still)
    whites = _lightness(uncovered) if uncovered is not None else keys
    height = keys.gray.shape[0]

    # Rows through the white keys only, bottom-most block first.
    chains = [white_chain(whites.bright[row]) for row in range(height)]
    white_rows = np.array([len(chain) > 0 for chain in chains])
    blocks = [span for span in runs(white_rows) if span.width >= max(4, 0.015 * height)]
    for block in reversed(blocks):
        try:
            return _keyboard_above(whites, keys, block, lowest)
        except KeyboardNotFound:
            continue
    raise KeyboardNotFound("no rows of white keys with black keys above them")


def _nearby_level(gray: NDArray[np.float32]) -> NDArray[np.float32]:
    """How bright each row gets around each pixel: the brightest within about a thirtieth of
    the width either side (a few white keys)."""
    height, width = gray.shape
    block = max(1, width // 64)
    padded = np.pad(gray, ((0, 0), (0, (-width) % block)), mode="edge")
    blocks = padded.reshape(height, -1, block).max(axis=2)
    count = blocks.shape[1]
    wide = np.pad(blocks, ((0, 0), (2, 2)), mode="edge")
    nearby = np.max([wide[:, offset : offset + count] for offset in range(5)], axis=0)
    return np.repeat(nearby, block, axis=1)[:, :width]


def _keyboard_above(
    white: _Lightness, black: _Lightness, block: Span, lowest: int | None
) -> Keyboard:
    """The keyboard whose rows of white keys alone are `block`: its white keys as `white`
    shows them, its black keys as `black` does."""
    height, width = black.gray.shape
    first, last = int(block.start), int(block.end)
    rows = slice(first + (last - first) // 4, last - (last - first) // 4 or last)
    middle = np.median(white.gray[rows], axis=0)
    whites = white_chain(middle > np.median(white.threshold[rows], axis=0))
    if not whites:
        raise KeyboardNotFound("white keys too irregular")
    key_width = float(np.median([span.width for span in whites]))
    left_end, right_end = whites[0].start, whites[-1].end
    wanted = max(3, int(0.4 * len(whites) * 5 / 7))

    def crosses_black_keys(row: int) -> bool:
        dark = ~black.bright[row]
        return len(black_runs(dark, key_width, left_end, right_end)) >= wanted

    # Black keys: the rows above the white block that cross them, allowing a few rows of
    # bevel in between and a glitch or two along the way.
    row = first - 1
    allowance = max(3, int(0.3 * (last - first)))
    while row >= 0 and allowance > 0 and not crosses_black_keys(row):
        row -= 1
        allowance -= 1
    if row < 0 or allowance == 0:
        raise KeyboardNotFound("no black keys above the white keys")
    black_bottom = row + 1
    misses = 0
    top = row
    while row >= 0 and misses <= 2:
        if crosses_black_keys(row):
            top = row
            misses = 0
        else:
            misses += 1
        row -= 1
    black_height = black_bottom - top
    if black_height < 0.3 * (last - first):
        raise KeyboardNotFound("black keys too short")

    # The keyboard ends where the rows stop being mostly white (letters on keys are fine).
    bottom = last
    span = slice(int(left_end), int(right_end))
    while bottom < height and white.bright[bottom, span].mean() >= 0.6:
        bottom += 1

    band = slice(top + black_height * 3 // 10, top + black_height * 7 // 10)
    dark = np.median(black.gray[band], axis=0) <= np.median(black.threshold[band], axis=0)
    blacks = black_runs(dark, key_width, left_end, right_end)
    keys = _name_keys(whites, blacks, key_width, width, lowest)
    return Keyboard(
        width=width,
        height=height,
        top=float(top),
        black_bottom=float(black_bottom),
        bottom=float(bottom),
        keys=tuple(keys),
    )


def _name_keys(
    whites: list[Span], blacks: list[Span], key_width: float, width: int, lowest: int | None
) -> list[Key]:
    gaps = [after.start - before.end for before, after in pairwise(whites)]
    half_gap = float(np.median(gaps)) / 2
    boundaries = [(before.end + after.start) / 2 for before, after in pairwise(whites)]
    black_at: list[Span | None] = []
    for boundary in boundaries:
        near = [span for span in blacks if abs(span.centre - boundary) <= 0.45 * key_width]
        black_at.append(min(near, key=lambda span: abs(span.centre - boundary)) if near else None)

    # Which white key the leftmost one is: the phase of the 2 + 3 pattern that fits best.
    def mismatches(phase: int) -> int:
        return sum(
            (black is not None) != BLACK_AFTER[(phase + index) % 7]
            for index, black in enumerate(black_at)
        )

    phase = min(range(7), key=mismatches)
    if mismatches(phase) > max(1, len(black_at) // 20):
        raise KeyboardNotFound("the black keys do not follow a piano's pattern")

    # Pitches relative to the C at or below the leftmost white key.
    raw_keys: list[tuple[int, bool, float, float]] = []
    pitch = WHITE_SEMITONES[phase]
    for index, white in enumerate(whites):
        name = (phase + index) % 7
        if index:
            previous = WHITE_SEMITONES[(name - 1) % 7]
            pitch += (WHITE_SEMITONES[name] - previous) % 12
        left = max(0.0, white.start - half_gap)
        right = min(float(width), white.end + half_gap)
        raw_keys.append((pitch, False, left, right))
        black = black_at[index] if index < len(black_at) else None
        if black is not None and BLACK_AFTER[name]:
            raw_keys.append((pitch + 1, True, black.start, black.end))

    low = min(key_pitch for key_pitch, _, _, _ in raw_keys)
    high = max(key_pitch for key_pitch, _, _, _ in raw_keys)
    if lowest is not None:
        shift = lowest - low
        if shift % 12:
            raise KeyboardNotFound(f"the leftmost key cannot be pitch {lowest}")
        if low + shift < 0 or high + shift > 127:
            raise KeyboardNotFound(
                f"a keyboard starting at pitch {lowest} does not fit in MIDI pitches 0..127"
            )
    else:
        shifts = [
            12 * octave
            for octave in range(-1, 11)
            if low + 12 * octave >= 0 and high + 12 * octave <= 127
        ]
        if not shifts:
            raise KeyboardNotFound("the detected keys span more than MIDI pitches 0..127")
        centre = (low + high) / 2
        shift = min(shifts, key=lambda candidate: abs(centre + candidate - CENTRE_PITCH))
    return sorted(
        (
            Key(pitch=key_pitch + shift, black=black, left=left, right=right)
            for key_pitch, black, left, right in raw_keys
        ),
        key=lambda key: key.pitch,
    )
