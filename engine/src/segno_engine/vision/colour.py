"""Colour helpers: brightness and CIELAB, where distances match how different colours look."""

import numpy as np
from numpy.typing import ArrayLike, NDArray

type Floats = NDArray[np.float32]


def luminance(rgb: ArrayLike) -> Floats:
    """Perceived brightness, 0 to 255 (Rec. 709 weights on the gamma-encoded values)."""
    values = np.asarray(rgb, np.float32)
    return values @ np.array([0.2126, 0.7152, 0.0722], np.float32)


def lab(rgb: ArrayLike) -> Floats:
    """sRGB (0 to 255, last axis) to CIELAB (D65): L 0 to 100, a and b about -128 to 127."""
    values = np.asarray(rgb, np.float32) / 255.0
    linear = np.where(values <= 0.04045, values / 12.92, ((values + 0.055) / 1.055) ** 2.4)
    to_xyz = np.array(
        [
            [0.4124564, 0.3575761, 0.1804375],
            [0.2126729, 0.7151522, 0.0721750],
            [0.0193339, 0.1191920, 0.9503041],
        ],
        np.float32,
    )
    xyz = linear @ to_xyz.T / np.array([0.95047, 1.0, 1.08883], np.float32)
    f = np.where(xyz > (6 / 29) ** 3, np.cbrt(xyz), xyz / (3 * (6 / 29) ** 2) + 4 / 29)
    lightness = 116 * f[..., 1] - 16
    a = 500 * (f[..., 0] - f[..., 1])
    b = 200 * (f[..., 1] - f[..., 2])
    return np.stack([lightness, a, b], axis=-1).astype(np.float32)
