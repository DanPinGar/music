import numpy as np

from segno_engine.vision.bars import fall_speed
from segno_engine.vision.observe import Observations

ROWS, KEYS, LOOKS = 120, 12, 240


def observations(covered: np.ndarray) -> Observations:
    """Observations of `covered` (looks, keys, rows), one look per frame."""
    looks, keys, _ = covered.shape
    colours = np.zeros((looks, keys, 3), np.uint8)
    return Observations(np.packbits(covered, axis=-1), ROWS, 1, colours, colours)


def test_measures_the_speed_past_glitter_that_hardly_moves() -> None:
    rng = np.random.default_rng(7)
    rows = np.arange(ROWS)
    covered = np.zeros((LOOKS, KEYS, ROWS), bool)
    # A note now and then on every key, falling 7 rows a look...
    for key in range(KEYS):
        phase = rng.integers(0, 100)
        for look in range(LOOKS):
            covered[look, key] = (rows - 7 * look + phase) % 100 < 30
    # ...under dense glitter drifting a fifth of a row a look, which has many more edges.
    for key in range(KEYS):
        for _ in range(40):
            born, row, length = rng.integers(0, LOOKS), rng.integers(0, ROWS), rng.integers(2, 6)
            for look in range(born, min(LOOKS, born + 60)):
                start = int(row + 0.2 * (look - born)) % ROWS
                covered[look, key, start : start + length] = True

    speed = fall_speed(observations(covered), 30.0, np.ones(LOOKS, bool))
    assert speed is not None
    assert abs(speed - 7 * 30) < 2


def test_finds_no_speed_when_nothing_falls() -> None:
    rng = np.random.default_rng(8)
    covered = np.zeros((LOOKS, KEYS, ROWS), bool)
    for key in range(KEYS):
        for _ in range(30):
            row, length = rng.integers(0, ROWS - 6), rng.integers(2, 6)
            covered[:, key, row : row + length] = True
    assert fall_speed(observations(covered), 30.0, np.ones(LOOKS, bool)) is None
