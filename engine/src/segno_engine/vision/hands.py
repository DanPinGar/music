"""Telling the hands apart by colour: videos draw each hand (or track) in its own hue, lighter
or darker for black keys, so notes are grouped by hue alone, ignoring lightness."""

from collections.abc import Sequence

import numpy as np
from numpy.typing import NDArray

from segno_engine.artifacts import Hand

# Colours greyer than this have no reliable hue.
MIN_CHROMA = 12.0
# Two groups are two hands when their hues differ by this many degrees or more...
MIN_HUE_DIFFERENCE = 35.0
# ...and the smaller one holds at least this share of the notes.
MIN_SHARE = 0.03


def split_hands(
    colours: Sequence[NDArray[np.float32] | None], pitches: Sequence[int]
) -> tuple[list[int], list[Hand | None]]:
    """A track for each note (its colour group, 0 for the lower-pitched one) and its hand,
    from CIELAB colours (None when unknown). Hands are None when the video uses one colour."""
    count = len(pitches)
    hues = np.zeros((count, 2), np.float64)
    known = np.zeros(count, bool)
    for index, colour in enumerate(colours):
        if colour is None:
            continue
        chroma = float(np.hypot(colour[1], colour[2]))
        if chroma >= MIN_CHROMA:
            hues[index] = (colour[1] / chroma, colour[2] / chroma)
            known[index] = True
    if known.sum() < 2:
        return [0] * count, [None] * count

    groups = _two_groups(hues[known])
    smaller = min(int((groups == 0).sum()), int((groups == 1).sum()))
    if smaller < max(1, MIN_SHARE * known.sum()):
        return [0] * count, [None] * count
    centres = [hues[known][groups == group].mean(axis=0) for group in (0, 1)]
    norms = [float(np.linalg.norm(centre)) for centre in centres]
    if norms[0] < 1e-12 or norms[1] < 1e-12:
        return [0] * count, [None] * count
    cosine = float(np.dot(centres[0], centres[1]) / (norms[0] * norms[1]))
    angle = float(np.degrees(np.arccos(np.clip(cosine, -1, 1))))
    if angle < MIN_HUE_DIFFERENCE:
        return [0] * count, [None] * count

    pitch_array = np.asarray(pitches, np.float64)
    mean_pitch = [float(pitch_array[known][groups == group].mean()) for group in (0, 1)]
    order = np.argsort(mean_pitch)  # track 0 is the lower-pitched group
    track_of_group = {int(group): track for track, group in enumerate(order)}
    tracks: list[int] = []
    for index in range(count):
        if known[index]:
            similarity = [float(np.dot(hues[index], centre)) for centre in centres]
            group = int(np.argmax(similarity))
        else:
            group = int(np.argmin([abs(pitches[index] - mean) for mean in mean_pitch]))
        tracks.append(track_of_group[group])
    hands: list[Hand | None] = ["L" if track == 0 else "R" for track in tracks]
    return tracks, hands


def _two_groups(points: NDArray[np.float64]) -> NDArray[np.int64]:
    """k-means with two groups, started from the two points farthest apart."""

    def farthest_from(point: NDArray[np.float64]) -> NDArray[np.float64]:
        distances: NDArray[np.float64] = np.linalg.norm(points - point, axis=1)
        return points[int(np.argmax(distances))]

    a = farthest_from(points[0])
    b = farthest_from(a)
    centres = np.stack([a, b])
    groups = np.zeros(len(points), np.int64)
    for _ in range(20):
        distances = np.linalg.norm(points[:, None, :] - centres[None, :, :], axis=2)
        groups = np.argmin(distances, axis=1)
        updated = np.stack(
            [
                points[groups == group].mean(axis=0) if (groups == group).any() else centres[group]
                for group in (0, 1)
            ]
        )
        if np.allclose(updated, centres):
            break
        centres = updated
    return groups
