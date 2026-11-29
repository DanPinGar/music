"""Notes from the falling bars, timed better than a frame.

Every note falls at the same speed, so each row of a frame tells when what covers it will reach
the keyboard: `time of the frame + distance to the keyboard / speed`. Counting, for every key
and every millisecond, how many of the rows that will arrive then are covered gives a note's
start and end from hundreds of looks at it instead of the one frame where a key lights up.
"""

from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray

from segno_engine.vision.keyboard import runs
from segno_engine.vision.observe import Observations

# Shorter stretches are not notes (lines across the picture, numbers, noise).
MIN_NOTE = 0.03
# In any one look, what covers fewer rows than this share of the shortest note's is a speck
# (glitter, sparks), not a note.
SPECK = 0.5
# Frames compared to measure the speed, at most.
SPEED_FRAMES = 400
# Moments nobody looked at take the last share seen, up to this many steps after it.
MAX_GAP = 8
# Gaussian weights (sigma 1.5 rows) to blur the edges of notes before comparing frames.
EDGE_BLUR = tuple(float(np.exp(-(offset**2) / (2 * 1.5**2))) for offset in range(-3, 4))


@dataclass(frozen=True)
class BarNote:
    key: int
    onset: float
    offset: float
    clarity: float
    """Average share of the rows that saw the note: 1 when every look agreed."""


def fall_speed(observations: Observations, fps: float, usual: NDArray[np.bool_]) -> float | None:
    """Rows per second the notes fall, or None when nothing falls. `usual` tells the looks
    that show the video as usual (not a title or an end screen).

    Compares the edges of the notes in frames a little apart: the shift that lines them up is
    the distance travelled. First between neighbouring frames, then over about a third of the
    strip, which measures it a hundred times more finely.
    """
    rows = observations.rows
    rate = fps / observations.step
    if observations.looks < 3 or rows < 16:
        return None
    first = _best_shift(observations, usual, 1, 0, rows // 2)
    if first is None or first < 0.25:
        return None
    apart = max(1, round(rows / 3 / first))
    if apart == 1:
        return float(first * rate)
    expected = first * apart
    high = min(rows - 2, int(1.2 * expected) + 2)
    refined = _best_shift(observations, usual, apart, int(0.8 * expected), high)
    return float((refined if refined is not None else expected) * rate / apart)


def _best_shift(
    observations: Observations, usual: NDArray[np.bool_], apart: int, low: int, high: int
) -> float | None:
    """The shift, in rows, that best lines up the edges of looks `apart` looks away."""
    pairs = (
        np.flatnonzero(usual[:-apart] & usual[apart:])
        if apart < usual.size
        else np.zeros(0, np.int64)
    )
    if pairs.size == 0 or high <= low:
        return None
    frames = pairs[
        np.unique(np.linspace(0, pairs.size - 1, min(SPEED_FRAMES, pairs.size)).astype(np.int64))
    ]
    rows = observations.rows
    size = 2 * rows
    across = np.zeros(size, np.float64)
    itself = np.zeros(size, np.float64)
    for start in range(0, len(frames), 50):
        chosen = frames[start : start + 50]
        before = np.fft.rfft(_edges(observations, chosen), size)
        after = np.fft.rfft(_edges(observations, chosen + apart), size)
        across += np.fft.irfft((np.conj(before) * after).sum(axis=(0, 1)), size)
        itself += np.fft.irfft((np.conj(before) * before).sum(axis=(0, 1)), size)
    # What stays put (glitter drifting, a glow, a logo) lines up with the earlier look as well
    # as with itself: only what lines up beyond that has moved.
    total = across - np.maximum(itself, 0)
    window = total[low : high + 1]
    if window.size == 0 or window.max() <= 0:
        return None
    peak = int(np.argmax(window))
    shift = float(low + peak)
    if 0 < peak < window.size - 1:
        left, centre, right = window[peak - 1], window[peak], window[peak + 1]
        curvature = left - 2 * centre + right
        if curvature < 0:
            shift += 0.5 * (left - right) / curvature
    return shift


def _edges(observations: Observations, frames: NDArray[np.int64]) -> NDArray[np.float32]:
    """Where notes begin and end along the strip, blurred over a few rows: the peak of their
    correlation is then smooth, and a parabola finds its top between rows without bias."""
    covered = np.unpackbits(observations.covered[frames], axis=-1, count=observations.rows)
    edges = np.diff(covered.astype(np.float32), axis=-1)
    blurred = np.zeros_like(edges)
    for offset, weight in zip(range(-3, 4), EDGE_BLUR, strict=True):
        if offset < 0:
            blurred[..., :offset] += weight * edges[..., -offset:]
        elif offset > 0:
            blurred[..., offset:] += weight * edges[..., :-offset]
        else:
            blurred += weight * edges
    return blurred


def bar_notes(
    observations: Observations,
    usual: NDArray[np.bool_],
    strip_rows: NDArray[np.float64],
    hit: float,
    fps: float,
    speed: float,
) -> list[BarNote]:
    """The notes falling on each key, timed by when they reach row `hit`, from the looks that
    show the video as usual."""
    step = max(0.001, 0.5 / speed)
    ahead = (hit - strip_rows) / speed
    looks = np.flatnonzero(usual)
    times = looks.astype(np.float64) * observations.step / fps
    arrival = times[:, None] + ahead[None, :]
    bins = np.floor(arrival / step).astype(np.int64).ravel()
    if bins.size == 0:
        return []
    seen = np.bincount(bins)
    shortest = int(SPECK * MIN_NOTE * speed)
    notes: list[BarNote] = []
    for key in range(observations.covered.shape[1]):
        covered = _without_specks(observations.covered_rows(key)[looks], shortest).ravel()
        if not covered.any():
            continue
        hits = np.bincount(bins, weights=covered, minlength=seen.size)
        share = _fill_gaps(hits, seen)
        for span in runs(share >= 0.5):
            onset, offset = span.start * step, span.end * step
            if offset - onset >= MIN_NOTE:
                clarity = float(share[int(span.start) : int(span.end)].mean())
                notes.append(BarNote(key, onset, offset, clarity))
    return notes


def _without_specks(covered: NDArray[np.bool_], shortest: int) -> NDArray[np.bool_]:
    """`covered` (looks, rows) without the stretches of rows shorter than `shortest` that do
    not reach an end of the strip: glitter, not the notes that enter and leave it."""
    rows = covered.shape[1]
    if shortest <= 1 or covered.size == 0:
        return covered
    changes = np.diff(np.pad(covered, ((0, 0), (1, 1))).astype(np.int8), axis=1)
    starts, ends = np.argwhere(changes == 1), np.argwhere(changes == -1)
    lengths = ends[:, 1] - starts[:, 1]
    specks = (lengths < shortest) & (starts[:, 1] > 0) & (ends[:, 1] < rows)
    if not specks.any():
        return covered
    marks = np.zeros((covered.shape[0], rows + 1), np.int32)
    np.add.at(marks, (starts[specks, 0], starts[specks, 1]), 1)
    np.add.at(marks, (ends[specks, 0], ends[specks, 1]), -1)
    return covered & ~(np.cumsum(marks, axis=1)[:, :rows] > 0)


def _fill_gaps(hits: NDArray[np.float64], seen: NDArray[np.int64]) -> NDArray[np.float64]:
    """Share of looks that saw a note, carrying the last value over moments nobody looked at."""
    share = np.zeros(seen.size, np.float64)
    looked = seen > 0
    share[looked] = hits[looked] / seen[looked]
    positions = np.arange(seen.size)
    last_look = np.where(looked, positions, -1)
    np.maximum.accumulate(last_look, out=last_look)
    # Only over short gaps: nobody looking for long (an end screen) is not a note.
    near = (last_look >= 0) & (positions - last_look <= MAX_GAP)
    return np.where(near, share[np.maximum(last_look, 0)], 0.0)
