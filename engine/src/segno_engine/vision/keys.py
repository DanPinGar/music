"""Notes from the keys lighting up: a key is lit while its colour is far from its colour at
rest (in CIELAB, with hysteresis so noise does not flicker it), in a colour rather than grey.

Frames where many keys change at once are not music (titles, fades, end screens over the
keyboard): they are set aside, for the falling notes too.
"""

from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray

from segno_engine.vision.colour import lab
from segno_engine.vision.keyboard import runs

# A key lights up beyond this colour difference from rest, and goes out below the second.
LIT_ON = 22.0
LIT_OFF = 14.0
# Lit keys take a hand's colour: greys (shadows, overlays) are not notes.
LIT_CHROMA = 15.0
# A key whose usual colour is this far from its kind's (held down most of the video) is
# compared with the usual colour of its kind instead.
UNUSUAL_REST = 15.0
# A frame where this share of the keys looks different is not showing the keyboard as usual.
SCENE_CHANGE = 0.3
# Seconds set aside around those, for fades and crossfades.
SCENE_MARGIN = 0.5


@dataclass(frozen=True)
class LitNote:
    key: int
    first: int
    """First frame lit."""
    last: int
    """First frame no longer lit."""


@dataclass(frozen=True)
class KeyStates:
    lit: NDArray[np.bool_]
    """(frames, keys): which keys are lit in each frame."""
    usual: NDArray[np.bool_]
    """(frames,): which frames show the keyboard as usual."""


def key_states(colours: NDArray[np.uint8], black: NDArray[np.bool_], fps: float) -> KeyStates:
    frames = colours.shape[0]
    if frames == 0:
        return KeyStates(np.zeros(colours.shape[:2], bool), np.zeros(0, bool))
    values = lab(colours)
    rest = np.median(values, axis=0)
    for kind in (black, ~black):
        if kind.any():
            usual = np.median(rest[kind], axis=0)
            unusual = kind & (np.linalg.norm(rest - usual, axis=-1) > UNUSUAL_REST)
            rest[unusual] = usual
    distance = np.asarray(np.linalg.norm(values - rest, axis=-1), np.float32)
    coloured: NDArray[np.bool_] = np.hypot(values[..., 1], values[..., 2]) >= LIT_CHROMA

    changed = (distance > LIT_ON).mean(axis=1) > SCENE_CHANGE
    # Every frame within the margin of a changed one: a running count over the window.
    margin = round(SCENE_MARGIN * fps)
    counts = np.concatenate([[0], np.cumsum(changed)])
    positions = np.arange(frames, dtype=np.int64)
    starts = np.clip(positions - margin, 0, frames)
    ends = np.clip(positions + margin + 1, 0, frames)
    unusual_frames = counts[ends] - counts[starts] > 0

    lit = np.zeros(distance.shape, bool)
    state: NDArray[np.bool_] = np.zeros(distance.shape[1], bool)
    for frame in range(frames):
        if unusual_frames[frame]:
            state[:] = False
            continue
        stays = distance[frame] > LIT_OFF
        starts_now = (distance[frame] > LIT_ON) & coloured[frame]
        state = (state & stays) | (~state & starts_now)
        lit[frame] = state
    return KeyStates(lit, ~unusual_frames)


def lit_notes(lit: NDArray[np.bool_]) -> list[LitNote]:
    return [
        LitNote(key, int(span.start), int(span.end))
        for key in range(lit.shape[1])
        for span in runs(lit[:, key])
    ]
