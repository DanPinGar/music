import numpy as np
import pytest

from segno_engine.synthetic import Renderer, Style, is_black
from segno_engine.vision.keyboard import (
    BLACK_AFTER,
    KeyboardNotFound,
    Span,
    _name_keys,  # pyright: ignore[reportPrivateUsage]
    find_keyboard,
)

KEYBOARDS = [
    pytest.param(Style(width=1280, height=720, lowest=21, highest=108), id="88 keys"),
    pytest.param(
        Style(width=1280, height=720, lowest=36, highest=96, margin=0.06, background="gradient"),
        id="61 keys with margins",
    ),
    pytest.param(Style(width=854, height=480, lowest=36, highest=84), id="49 keys, 480p"),
    pytest.param(
        Style(width=1920, height=1080, lowest=28, highest=103, background="painting"),
        id="76 keys on a painting",
    ),
]


@pytest.mark.parametrize("style", KEYBOARDS)
def test_finds_every_key_where_it_is(style: Style) -> None:
    renderer = Renderer([], style, 1.0)
    keyboard = find_keyboard(renderer.frame(0))

    assert [key.pitch for key in keyboard.keys] == list(range(style.lowest, style.highest + 1))
    assert keyboard.top == renderer.geometry.hit
    assert (keyboard.width, keyboard.height) == (style.width, style.height)
    for key in keyboard.keys:
        start, end = renderer.geometry.spans[key.pitch]
        assert key.black == is_black(key.pitch)
        assert abs(key.left - start) <= 1.5, key
        assert abs(key.right - end) <= 1.5, key


def test_takes_the_lowest_key_when_given() -> None:
    renderer = Renderer([], Style(lowest=21, highest=108), 1.0)
    keyboard = find_keyboard(renderer.frame(0), lowest=33)
    assert keyboard.keys[0].pitch == 33
    assert keyboard.keys[-1].pitch == 120


def test_refuses_a_lowest_key_of_another_name() -> None:
    renderer = Renderer([], Style(lowest=21, highest=108), 1.0)
    with pytest.raises(KeyboardNotFound):
        find_keyboard(renderer.frame(0), lowest=22)


def test_finds_nothing_without_a_keyboard() -> None:
    with pytest.raises(KeyboardNotFound):
        find_keyboard(np.full((360, 640, 3), 40, np.uint8))
    stripes = np.zeros((360, 640, 3), np.uint8)
    stripes[:, ::8] = 255
    with pytest.raises(KeyboardNotFound):
        find_keyboard(stripes)


def test_refuses_lowest_key_that_shifts_pitches_outside_midi_bounds() -> None:
    renderer = Renderer([], Style(lowest=21, highest=108), 1.0)
    frame = renderer.frame(0)
    # 69 (A4) has the right pitch class for A0 (21), but pushes the top key to 156 > 127.
    with pytest.raises(KeyboardNotFound):
        find_keyboard(frame, lowest=69)
    # -3 has the right pitch class for A0, but pushes the bottom key below 0.
    with pytest.raises(KeyboardNotFound):
        find_keyboard(frame, lowest=-3)

    # Also verify _name_keys itself rejects out-of-range shifted pitches directly.
    key_width = 10.0
    whites = [Span(i * (key_width + 2.0), i * (key_width + 2.0) + key_width) for i in range(52)]
    blacks = [
        Span(whites[i].end - 2.0, whites[i + 1].start + 2.0)
        for i in range(len(whites) - 1)
        if BLACK_AFTER[(5 + i) % 7]
    ]
    with pytest.raises(KeyboardNotFound, match=r"MIDI pitches 0\.\.127"):
        _name_keys(whites, blacks, key_width, width=1000, lowest=69)
    with pytest.raises(KeyboardNotFound, match=r"MIDI pitches 0\.\.127"):
        _name_keys(whites, blacks, key_width, width=1000, lowest=-3)


def test_refuses_keyboard_wider_than_midi_range() -> None:
    # 80 white keys span 137 semitones (> 128), so no octave shift fits in 0..127.
    key_width = 10.0
    whites = [Span(i * (key_width + 2.0), i * (key_width + 2.0) + key_width) for i in range(80)]
    blacks = [
        Span(whites[i].end - 2.0, whites[i + 1].start + 2.0)
        for i in range(len(whites) - 1)
        if BLACK_AFTER[i % 7]
    ]
    with pytest.raises(KeyboardNotFound, match=r"MIDI pitches 0\.\.127"):
        _name_keys(whites, blacks, key_width, width=1000, lowest=None)
