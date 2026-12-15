import numpy as np

from segno_engine.artifacts import Key, Keyboard
from segno_engine.media import Image, VideoInfo
from segno_engine.vision.layout import make_layout
from segno_engine.vision.observe import (
    _falling_notes,  # pyright: ignore[reportPrivateUsage]
    flat,
)


def is_flat(*columns: tuple[int, int, int]) -> bool:
    values = np.array([columns], np.int16)
    return bool(flat(values, np.ones(1, bool))[0])


def test_takes_flat_and_evenly_shaded_colour_for_a_note() -> None:
    assert is_flat(*[(40, 200, 140)] * 5)
    # pianoREADER's notes, lit from the left: more change than flat colour allows, but even.
    assert is_flat((58, 207, 151), (42, 205, 150), (40, 202, 146), (26, 198, 138), (13, 198, 136))
    assert is_flat(*[(30 + 17 * step, 150, 90) for step in range(5)])


def test_does_not_take_edges_and_gaps_for_a_note() -> None:
    # Two notes on neighbouring white keys meet under a black key's columns: a step...
    assert not is_flat(
        (127, 185, 48), (116, 173, 37), (152, 230, 48), (151, 229, 47), (151, 229, 47)
    )
    # ...or a gap between them.
    assert not is_flat(
        (150, 225, 60), (150, 225, 60), (90, 120, 50), (150, 225, 60), (150, 225, 60)
    )
    # The edge of a note, darkening into the background.
    assert not is_flat((5, 171, 132), (0, 154, 116), (47, 83, 59), (19, 56, 32), (63, 37, 33))


def test_make_layout_clamps_first_row_and_handles_empty_free_region() -> None:
    # Keyboard at the top edge (top=4 < margin) with overlapping black keys covering a white key.
    keys = (
        Key(pitch=60, black=False, left=0.0, right=40.0),
        Key(pitch=61, black=True, left=0.0, right=45.0),
        Key(pitch=62, black=False, left=40.0, right=80.0),
    )
    keyboard = Keyboard(width=320, height=180, top=4.0, black_bottom=64.0, bottom=120.0, keys=keys)
    info = VideoInfo(width=320, height=180, fps=30.0, duration=1.0)

    layout = make_layout(keyboard, info)
    assert layout.first_row == 0
    assert layout.strip == slice(0, 0)
    assert layout.landing.shape == (3, 5)


def test_falling_notes_guards_zero_row_strip() -> None:
    keys = (
        Key(pitch=60, black=False, left=0.0, right=40.0),
        Key(pitch=62, black=False, left=40.0, right=80.0),
    )
    keyboard = Keyboard(width=320, height=180, top=4.0, black_bottom=64.0, bottom=120.0, keys=keys)
    info = VideoInfo(width=320, height=180, fps=30.0, duration=1.0)
    layout = make_layout(keyboard, info)
    batch: Image = np.zeros((4, layout.last_row - layout.first_row, layout.width, 3), np.uint8)
    background = np.zeros((0, len(keys), 5, 3), np.int16)

    bits, colours = _falling_notes(batch, layout, background)
    assert bits.shape == (4, 2, 0)
    assert colours.shape == (4, 2, 3)
