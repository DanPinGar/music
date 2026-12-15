"""One pass over every frame: where falling notes are, and the colour of every key.

Per frame and key, it keeps which rows of the strip a note covers (one bit each), the colour
there halfway up the strip, and the key's own colour; everything else is decided afterwards.
"""

from collections.abc import Callable
from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray

from segno_engine.media import FrameSource, Image
from segno_engine.vision.layout import Layout

# A pixel is part of a note when it is this far from the still background (sum of the RGB
# differences)...
FAR = 70
# ...on at least this share of a key's columns, whose colour changes by no more than UNIFORM
# across them, or no more than SHADED but evenly, straying no more than EVEN from a straight
# line (a note is flat colour, or lit gently from one side; the gap or the step between two
# notes on neighbouring white keys, or a note's edge, is neither).
FAR_SHARE = 0.8
UNIFORM = 45
SHADED = 90
EVEN = 20
# Outlines between notes that touch: rows this much darker than the notes DARK_REACH rows above
# and below.
DARK = 25
DARK_REACH = 3
BATCH = 16
# Falling notes are looked at this many times a second at most: more adds work, not precision
# (every moment of a note is already seen in dozens of frames).
LOOKS_PER_SECOND = 30


@dataclass(frozen=True)
class Observations:
    covered: NDArray[np.uint8]
    """(looks, keys, strip rows packed in bits): rows a falling note covers."""
    rows: int
    """Rows in the strip (bits used per key and look)."""
    step: int
    """Frames from one look at the falling notes to the next: look `i` is frame `i * step`."""
    middle: NDArray[np.uint8]
    """(looks, keys, RGB): the colour halfway up the strip."""
    keys: NDArray[np.uint8]
    """(frames, keys, RGB): each key's colour, in every frame."""

    @property
    def looks(self) -> int:
        return self.covered.shape[0]

    @property
    def frames(self) -> int:
        return self.keys.shape[0]

    def covered_rows(self, key: int) -> NDArray[np.bool_]:
        """(frames, strip rows): where falling notes cover `key`'s columns."""
        return np.unpackbits(self.covered[:, key], axis=-1, count=self.rows).astype(bool)


def observe(
    source: FrameSource,
    layout: Layout,
    background: NDArray[np.int16],
    progress: Callable[[float], None] | None = None,
) -> Observations:
    covered: list[NDArray[np.uint8]] = []
    middle: list[NDArray[np.uint8]] = []
    keys: list[NDArray[np.uint8]] = []
    info = source.info
    # A divisor of the batch, so every batch starts on a look.
    step = max(
        divisor for divisor in (1, 2, 4, 8) if divisor <= max(1, info.fps / LOOKS_PER_SECOND)
    )
    expected = max(1, info.frame_count)
    done = 0
    for batch in source.bands(layout.first_row, layout.last_row, layout.width, BATCH):
        bits, colours = _falling_notes(batch[::step], layout, background)
        covered.append(bits)
        middle.append(colours)
        keys.append(_key_colours(batch, layout))
        done += len(batch)
        if progress is not None:
            progress(min(1.0, done / expected))
    rows = layout.strip.stop - layout.strip.start
    if not covered:
        empty = np.zeros((0, len(layout.black), 3), np.uint8)
        bits = np.zeros((0, len(layout.black), (rows + 7) // 8), np.uint8)
        return Observations(bits, rows, step, empty, empty)
    return Observations(
        np.concatenate(covered), rows, step, np.concatenate(middle), np.concatenate(keys)
    )


def _falling_notes(
    batch: Image, layout: Layout, background: NDArray[np.int16]
) -> tuple[NDArray[np.uint8], NDArray[np.uint8]]:
    samples = batch[:, layout.strip][:, :, layout.landing]  # (frames, rows, keys, columns, RGB)
    if samples.shape[1] == 0:
        frames, keys = batch.shape[0], len(layout.black)
        return np.zeros((frames, keys, 0), np.uint8), np.zeros((frames, keys, 3), np.uint8)
    values = samples.astype(np.int16)
    far = np.abs(values - background).sum(axis=-1, dtype=np.int16) > FAR
    columns = far.shape[-1]
    wide = far.sum(axis=-1, dtype=np.int16) >= FAR_SHARE * columns
    note = flat(values, wide)
    brightness = values.sum(axis=(3, 4), dtype=np.int32) / (3 * columns)
    reach = DARK_REACH
    outline = np.zeros_like(note)
    if note.shape[1] > 2 * reach:
        around = np.minimum(brightness[:, : -2 * reach], brightness[:, 2 * reach :])
        outline[:, reach:-reach] = (
            (brightness[:, reach:-reach] < around - DARK)
            & note[:, : -2 * reach]
            & note[:, 2 * reach :]
        )
    covered = note & ~outline
    bits = np.packbits(covered.transpose(0, 2, 1), axis=-1)
    halfway = samples[:, samples.shape[1] // 2].mean(axis=2)
    return bits, np.rint(halfway).astype(np.uint8)


def flat(values: NDArray[np.int16], where: NDArray[np.bool_]) -> NDArray[np.bool_]:
    """Where, among `where`, the colours across a key's columns (the second-last axis of
    `values`) could be a note's: flat, or shaded evenly from one side."""
    change = _change(values)
    flat = where & (change <= UNIFORM)
    shaded = where & (change > UNIFORM) & (change <= SHADED)
    if shaded.any():
        flat[shaded] = _uneven(values[shaded]) <= EVEN
    return flat


def _change(values: NDArray[np.int16]) -> NDArray[np.int16]:
    """How much the colour changes across each key's columns (the second-last axis), at most
    over RGB. Column by column: numpy reduces a short middle axis slowly."""
    high = values[..., 0, :].copy()
    low = high.copy()
    for column in range(1, values.shape[-2]):
        np.maximum(high, values[..., column, :], out=high)
        np.minimum(low, values[..., column, :], out=low)
    spread = high - low
    return np.maximum(np.maximum(spread[..., 0], spread[..., 1]), spread[..., 2])


def _uneven(values: NDArray[np.int16]) -> NDArray[np.float32]:
    """How far the colours across each key's columns (the second-last axis) stray from a
    straight line through them, at most over RGB: 0 for flat or evenly shaded colour."""
    columns = values.shape[-2]
    x = np.arange(columns, dtype=np.float32)[:, None] - (columns - 1) / 2
    level = values.mean(axis=-2, keepdims=True, dtype=np.float32)
    slope = (values * x).sum(axis=-2, keepdims=True, dtype=np.float32) / float((x**2).sum())
    residual = values - level - slope * x
    return (residual.max(axis=-2) - residual.min(axis=-2)).max(axis=-1)


def _key_colours(batch: Image, layout: Layout) -> NDArray[np.uint8]:
    black = batch[:, layout.black_band].mean(axis=1)[:, layout.lit].mean(axis=2)
    white = batch[:, layout.white_band].mean(axis=1)[:, layout.lit].mean(axis=2)
    colours = np.where(layout.black[None, :, None], black, white)
    return np.rint(colours).astype(np.uint8)
