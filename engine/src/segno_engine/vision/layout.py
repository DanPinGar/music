"""Where to look in each frame: the rows read, and the columns sampled for each key."""

from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray

from segno_engine.artifacts import Keyboard
from segno_engine.media import Image, VideoInfo, scale_width

# Columns sampled per key, spread over the middle of where its notes land (away from the
# outlines and rounded corners of the notes).
COLUMNS_PER_KEY = 5
MIDDLE = 0.4
# Notes on white keys leave a gap and an outline on each side, about this share of the key.
WHITE_INSET = 0.15
# Frames are read at most this wide: about 18 columns per white key on an 88-key keyboard.
ANALYSIS_WIDTH = 960
# The background is what the darkest quarter of the samples shows (see `background_of`).
BACKGROUND_SHARE = 0.25
# How much colour counts against brightness in `neutral_still`.
NEUTRAL_COLOUR_WEIGHT = 4


@dataclass(frozen=True)
class Layout:
    """Rows are the source's (frames are read at full height); columns are the analysis
    width's. `first_row` is the first source row read; the other rows count from it."""

    width: int
    first_row: int
    last_row: int
    hit: int
    """Source row where falling notes start sounding: the keyboard's top."""
    strip: slice
    """Rows where falling notes are followed, a little above the keyboard."""
    black_band: slice
    """Rows through the black keys, below anything drawn where notes are played."""
    white_band: slice
    """Rows through the white keys below the black ones, above any letters."""
    black: NDArray[np.bool_]
    """Which keys are black, lowest pitch first (as `keyboard.keys`)."""
    landing: NDArray[np.intp]
    """(keys, columns): where each key's falling notes are sampled."""
    lit: NDArray[np.intp]
    """(keys, columns): where each key is sampled to see it lit."""

    @property
    def strip_rows(self) -> NDArray[np.float64]:
        """Where each row of the strip is in the source, at the row's centre (row `r` spans
        `r` to `r + 1`, and the keyboard starts at `hit`)."""
        return np.arange(self.strip.start, self.strip.stop, dtype=np.float64) + self.first_row + 0.5


def make_layout(keyboard: Keyboard, info: VideoInfo) -> Layout:
    width = min(info.width, ANALYSIS_WIDTH)
    scale = width / info.width
    keys = keyboard.keys
    white_width = float(np.median([key.right - key.left for key in keys if not key.black]))
    hit = round(keyboard.top)
    # Effects where notes are played (glows, sparks) stay this close to the keyboard.
    margin = round(1.5 * white_width)
    # Tall enough for dozens of looks at every moment of every note.
    rows = max(0, min(round(5 * white_width), hit - margin))
    first_row = max(0, hit - margin - rows)
    last_row = min(info.height, round(keyboard.bottom))
    top, black_bottom, bottom = round(keyboard.top), round(keyboard.black_bottom), last_row
    black_height, white_height = black_bottom - top, bottom - black_bottom
    blacks = [(key.left, key.right) for key in keys if key.black]
    boundaries = [key.right for key in keys if not key.black]

    def spread(start: float, end: float, share: float = MIDDLE) -> list[int]:
        edge = (1 - share) / 2 * (end - start)
        middle = np.linspace(start + edge, end - edge, COLUMNS_PER_KEY)
        return [min(width - 1, max(0, round(x * scale - 0.5))) for x in middle]

    landing: list[list[int]] = []
    lit: list[list[int]] = []
    for key in keys:
        if key.black:
            # A black key sits mostly over one white key, whose wide notes cover most of it
            # too: sample across the boundary between the two white keys, where notes on white
            # keys always leave a gap and only a note on the black key is one flat colour.
            span = key.right - key.left
            centre = (key.left + key.right) / 2
            boundary = min(boundaries, key=lambda x: abs(x - centre))
            middle = min(max(boundary, key.left + 0.35 * span), key.right - 0.35 * span)
            landing.append(spread(middle - 0.15 * span, middle + 0.15 * span, share=1.0))
            lit.append(spread(key.left, key.right))
            continue
        # A white key's notes land on the whole key, a little narrower, but its neighbours'
        # notes on black keys cover its sides: sample the part between them.
        start, end = key.left, key.right
        inset = WHITE_INSET * (end - start)
        free = [(start + inset, end - inset)]
        for left, right in blacks:
            free = [
                piece
                for a, b in free
                for piece in ((a, min(b, left)), (max(a, right), b))
                if piece[1] - piece[0] > 0
            ]
        widest = (
            max(free, key=lambda piece: piece[1] - piece[0])
            if free
            else (start + inset, end - inset)
        )
        landing.append(spread(*widest, share=0.6))
        lit.append(spread(start, end))

    def band(start: float, end: float) -> slice:
        return slice(round(start) - first_row, max(round(start) + 1, round(end)) - first_row)

    return Layout(
        width=width,
        first_row=first_row,
        last_row=last_row,
        hit=hit,
        strip=slice(0, rows),
        black_band=band(top + 0.35 * black_height, top + 0.75 * black_height),
        white_band=band(black_bottom + 0.15 * white_height, black_bottom + 0.6 * white_height),
        black=np.array([key.black for key in keys]),
        landing=np.array(landing, np.intp),
        lit=np.array(lit, np.intp),
    )


def _as_stack(samples: Sequence[Image] | Image) -> Image:
    if isinstance(samples, np.ndarray):
        return samples if samples.ndim == 4 else np.stack([samples])
    return np.stack(samples)


def still_of(samples: Sequence[Image] | Image, share: float = 0.5) -> Image:
    """What stays put across `samples` (a sequence of frames or a stacked 4-D array): their
    median, a few rows at a time to save memory. With `share`, each pixel's value that share
    of the way up from the darkest instead (0.9: what the brighter frames show)."""
    stack = _as_stack(samples)
    still = np.empty(stack.shape[1:], np.uint8)
    for row in range(0, stack.shape[1], 64):
        still[row : row + 64] = np.quantile(
            stack[:, row : row + 64], share, axis=0, method="nearest"
        )
    return still


def neutral_still(samples: Sequence[Image] | Image) -> Image:
    """Each pixel as the sample where it is brightest and least coloured. A key at rest is
    white or black without colour; lit, it takes its notes' colour, and a hand over it is dark
    and coloured. So the keyboard shows at rest even where keys stay lit through most of the
    video (a chord held in a short clip), as long as one sample shows them at rest."""
    stack = _as_stack(samples)
    still = np.empty(stack.shape[1:], np.uint8)
    for row in range(0, stack.shape[1], 64):
        chunk = stack[:, row : row + 64]
        values = chunk.astype(np.int16)
        # Three times the luminance, less four times the spread of the colour.
        score = values.sum(axis=-1) - NEUTRAL_COLOUR_WEIGHT * (
            values.max(axis=-1) - values.min(axis=-1)
        )
        best = score.argmax(axis=0)
        still[row : row + 64] = np.take_along_axis(chunk, best[None, ..., None], axis=0)[0]
    return still


def background_of(samples: list[Image], layout: Layout) -> NDArray[np.int16]:
    """What falling notes fall over where they are sampled: (strip rows, keys, columns, RGB).

    Notes are drawn brighter than what they fall over, and may cover a busy key for most of
    the video: each pixel takes the colour of the sample BACKGROUND_SHARE of the way up from
    the darkest, not the median. Not the darkest itself: glows that flicker where notes are
    played belong to the background.
    """
    first, last = layout.first_row + layout.strip.start, layout.first_row + layout.strip.stop
    stack = np.stack(
        [scale_width(sample[first:last], layout.width)[:, layout.landing] for sample in samples]
    )
    brightness = stack.sum(axis=-1, dtype=np.int16)
    rank = round(BACKGROUND_SHARE * (len(samples) - 1))
    chosen = np.argsort(brightness, axis=0, kind="stable")[rank]
    return np.take_along_axis(stack, chosen[None, ..., None], axis=0)[0].astype(np.int16)
