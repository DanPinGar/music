import numpy as np
import pytest

from segno_engine.synthetic import Renderer, Style, is_black
from segno_engine.vision.keyboard import KeyboardNotFound, find_keyboard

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
