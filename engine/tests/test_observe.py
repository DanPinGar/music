import numpy as np

from segno_engine.vision.observe import flat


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
