"""The sections of a piece (A, B, A, C…), from its sound and its beats.

Spectral clustering of the beats, after McFee and Ellis ("Analyzing song structure with spectral
clustering", ISMIR 2014), in NumPy:

1. Each beat gets two descriptions: its harmony (the energy of each semitone from A1 to G♯7,
   in decibels) and its timbre (13 mel-frequency cepstral coefficients).
2. Two beats are linked when their harmony is among the closest the other has (a repetition,
   wherever it is in the piece), and each beat to the next as much as their timbre is alike
   (continuity). Repetitions that last are kept: a link is the median of its diagonal around it.
3. The first eigenvectors of that graph's Laplacian give each beat coordinates in which beats
   of the same section are close; k-means groups them into k kinds.
4. A section starts where the kind of beat changes, at the nearest bar line; a run of beats
   of a kind shorter than MIN_BARS bars joins the run beside it it sounds most like.
5. Two sections are the same (the same letter) when most beats of each repeat in the other:
   linked to one of its beats in step 2. Sections named alike one after the other are one.
   Letters go in order of appearance: A, B, A, C…

More kinds usually split a piece finer, down to its phrases, though naming can join them
again. Of k from 2 to 8, the one that gives the most sections, at most one every SECONDS_EACH
on average (or MIN_SECTIONS), is kept: what a musician would mark to practise a piece part by
part. When every k gives more, the fewest are kept; one section is kept only if that is all
there is.
"""

import itertools
import math
from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray

from segno_engine.audio.beats import SAMPLE_RATE, Beats

type Floats = NDArray[np.float64]

FFT = 4096
HOP = 1024
LOWEST_PITCH = 33  # A1, 55 Hz
PITCHES = 72  # to G♯7, 3.3 kHz
MFCCS = 13
# Links between beats: they must be this many beats apart at least.
WIDTH = 3
# Repetitions shorter than this many beats are left out (the diagonal median filter).
PATH = 7
# Eigenvector smoothing over this many beats.
SMOOTH = 9
KINDS = range(2, 9)
MIN_BARS = 4
SECONDS_EACH = 20.0
MIN_SECTIONS = 4
# Share of a section's beats that repeat in another for the two to be the same.
SAME = 0.55


@dataclass(frozen=True)
class Section:
    start: float
    """Seconds."""
    end: float
    label: str
    """A, B, C…: sections with the same label sound alike."""


def sections(audio: NDArray[np.float32], beats: Beats) -> list[Section]:
    """The sections of `audio` (mono at SAMPLE_RATE), whose beats are `beats`."""
    times = np.array(beats.beats, np.float64)
    duration = audio.size / SAMPLE_RATE
    if times.size < 4 * WIDTH + PATH:
        return [Section(0.0, round(duration, 3), "A")] if duration > 0 else []
    harmony, timbre = beat_features(audio, times)
    recurrence = _median_diagonals(_recurrence(harmony), PATH)
    points = embedding(recurrence, timbre)
    bars = _bar_lines(beats)
    most = max(MIN_SECTIONS, duration / SECONDS_EACH)
    candidates: list[list[Section]] = []
    for kinds in KINDS:
        coordinates = _coordinates(points, kinds)
        runs = _runs(_kmeans(coordinates, kinds), coordinates, MIN_BARS * beats.beats_per_bar)
        candidates.append(_named(runs, recurrence > 0, times, bars, beats, duration))
    return choose(candidates, most)


def choose(candidates: list[list[Section]], most: float) -> list[Section]:
    """The candidate (one for each k, in order) with the most sections, at most `most` of them;
    when all have more, the one with the fewest. Ties go to the smallest k, and a single section
    is kept only if no candidate has more."""
    several = [found for found in candidates if len(found) > 1]
    fitting = [found for found in several if len(found) <= most]
    if fitting:
        return max(fitting, key=len)
    if several:
        return min(several, key=len)
    return candidates[0] if candidates else []


def beat_features(audio: NDArray[np.float32], times: Floats) -> tuple[Floats, Floats]:
    """(beats, PITCHES) decibels of each semitone and (beats, MFCCS) cepstral coefficients, the
    median over each beat (from one beat to the next; the last to the end)."""
    semitone_power, mel_power = _power_spectrogram(audio)
    harmony = 10 * np.log10(semitone_power.astype(np.float64) + 1e-10)
    harmony = np.maximum(harmony, harmony.max() - 80)
    mel = np.log(mel_power.astype(np.float64) + 1e-10)
    timbre = mel @ _dct(mel.shape[1], MFCCS)
    count = semitone_power.shape[0]
    frames = np.clip(np.round(times * SAMPLE_RATE / HOP).astype(int), 0, count - 1)
    bounds = [*frames.tolist(), count]
    pieces = list(itertools.pairwise(bounds))
    return (
        np.array([np.median(harmony[a : max(b, a + 1)], axis=0) for a, b in pieces]),
        np.array([np.median(timbre[a : max(b, a + 1)], axis=0) for a, b in pieces]),
    )


def embedding(recurrence: Floats, timbre: Floats) -> Floats:
    """(beats, max(KINDS)): the first eigenvectors of the Laplacian of the beats' graph (their
    repetitions, `recurrence`, and their continuity, from `timbre`), by eigenvalue, smoothed
    over SMOOTH beats."""
    steps = np.sum(np.diff(timbre, axis=0) ** 2, axis=1)
    sigma = float(np.median(steps)) or 1.0
    path = np.exp(-steps / sigma)
    sequence = np.diag(path, 1) + np.diag(path, -1)
    # Balance the two so that a beat's repetitions and its neighbours weigh alike.
    degree_path = sequence.sum(axis=1)
    degree_repeat = recurrence.sum(axis=1)
    both = degree_path + degree_repeat
    mu = float(degree_path @ both / max(float(np.sum(both**2)), 1e-12))
    affinity = mu * recurrence + (1 - mu) * sequence

    degree = affinity.sum(axis=1)
    scale = np.where(degree > 0, 1 / np.sqrt(np.maximum(degree, 1e-12)), 0.0)
    laplacian = np.eye(len(degree)) - scale[:, None] * affinity * scale[None, :]
    _, vectors = np.linalg.eigh(laplacian)
    return _median_rows(vectors[:, : max(KINDS)], SMOOTH)


def _coordinates(vectors: Floats, kinds: int) -> Floats:
    """Each beat's place among `kinds` kinds of section: the first eigenvectors, normalized."""
    norm = np.sqrt(np.cumsum(vectors[:, :kinds] ** 2, axis=1))[:, -1:]
    return vectors[:, :kinds] / np.maximum(norm, 1e-12)


def _named(
    runs: list[tuple[int, int, int]],
    links: NDArray[np.bool_],
    times: Floats,
    bars: Floats,
    beats: Beats,
    duration: float,
) -> list[Section]:
    """The sections the runs of beats make: each starting at the bar line nearest its first
    beat, named after the sections it repeats (`links` between beats)."""
    count = len(runs)
    same = list(range(count))

    def group(index: int) -> int:
        while same[index] != index:
            index = same[index]
        return index

    for one, other in itertools.combinations(range(count), 2):
        a = slice(runs[one][0], runs[one][1])
        b = slice(runs[other][0], runs[other][1])
        both = min(links[a, b].any(axis=1).mean(), links[b, a].any(axis=1).mean())
        if both >= SAME:
            same[group(other)] = group(one)

    beat = float(np.median(np.diff(times)))
    bar = beats.beats_per_bar * beat
    names: dict[int, str] = {}
    found: list[Section] = []
    for index, (first, _, _) in enumerate(runs):
        name = names.setdefault(group(index), _letter(len(names)))
        time = float(times[first])
        nearest = float(bars[np.abs(bars - time).argmin()]) if bars.size else time
        start = 0.0 if index == 0 else nearest if abs(nearest - time) <= bar / 2 else time
        if found and found[-1].label == name:
            continue
        if found:
            found[-1] = Section(found[-1].start, round(start, 3), found[-1].label)
        found.append(Section(round(start, 3), round(duration, 3), name))
    return found


def _runs(labels: NDArray[np.int64], points: Floats, shortest: int) -> list[tuple[int, int, int]]:
    """(first beat, beat after the last, kind) of each run of beats of one kind. Runs shorter
    than `shortest` beats join, shortest first, the run beside them whose beats are nearest
    theirs on average among `points`."""
    runs: list[list[int]] = []
    for index, kind in enumerate(labels.tolist()):
        if runs and runs[-1][2] == kind:
            runs[-1][1] = index + 1
        else:
            runs.append([index, index + 1, kind])

    def distance(one: list[int], other: list[int]) -> float:
        centre = points[one[0] : one[1]].mean(axis=0)
        return float(np.sum((points[other[0] : other[1]].mean(axis=0) - centre) ** 2))

    while len(runs) > 1:
        index = min(range(len(runs)), key=lambda each: runs[each][1] - runs[each][0])
        run = runs[index]
        if run[1] - run[0] >= shortest:
            break
        neighbours = [runs[each] for each in (index - 1, index + 1) if 0 <= each < len(runs)]
        nearest = min(neighbours, key=lambda neighbour: distance(run, neighbour))
        nearest[0], nearest[1] = min(nearest[0], run[0]), max(nearest[1], run[1])
        del runs[index]
        # Its neighbours may now be one run.
        if 0 < index < len(runs) and runs[index - 1][2] == runs[index][2]:
            runs[index - 1][1] = runs[index][1]
            del runs[index]
    return [(first, last, kind) for first, last, kind in runs]


def _bar_lines(beats: Beats) -> Floats:
    """The downbeats the network heard, and the grid's bar lines."""
    times = np.array(beats.beats, np.float64)
    grid = times[beats.first_bar % beats.beats_per_bar :: beats.beats_per_bar]
    return np.union1d(np.array(beats.downbeats, np.float64), grid)


def _letter(number: int) -> str:
    letters = ""
    number += 1
    while number:
        number, rest = divmod(number - 1, 26)
        letters = chr(ord("A") + rest) + letters
    return letters


def _recurrence(features: Floats) -> Floats:
    """Affinity of each beat with its nearest neighbours, both ways, as librosa's
    `recurrence_matrix(width=WIDTH, mode="affinity", sym=True)`."""
    count = int(features.shape[0])
    squares = np.sum(features**2, axis=1)
    distances = np.sqrt(
        np.maximum(squares[:, None] + squares[None, :] - 2 * features @ features.T, 0)
    )
    near = np.abs(np.arange(count)[:, None] - np.arange(count)[None, :]) < WIDTH
    distances[near] = np.inf
    k = min(2 * math.ceil(math.sqrt(count - 2 * WIDTH + 1)), count - 2 * WIDTH)
    if k <= 0:
        return np.zeros((count, count), np.float64)
    top_k = np.argpartition(distances, k - 1, axis=1)[:, :k]
    links = np.zeros((count, count), bool)
    np.put_along_axis(links, top_k, True, axis=1)
    links &= np.isfinite(distances)
    links &= links.T
    kth = np.take_along_axis(distances, top_k[:, -1:], axis=1)
    bandwidth = float(np.median(kth[np.isfinite(kth)])) or 1.0
    return np.where(links, np.exp(-distances / bandwidth), 0.0)


def _median_diagonals(matrix: Floats, size: int) -> Floats:
    """Each diagonal median-filtered over `size` cells (edges repeated)."""
    count = int(matrix.shape[0])
    out = np.zeros_like(matrix)
    rows = np.arange(count)
    for offset in range(-(count - 1), count):
        diagonal = np.diagonal(matrix, offset)
        if not diagonal.any():
            continue
        filtered = _median_rows(diagonal[:, None], size)[:, 0]
        first = rows[: diagonal.size] + max(-offset, 0)
        out[first, first + offset] = filtered
    return out


def _median_rows(values: Floats, size: int) -> Floats:
    """The median over `size` consecutive rows, around each row (edges repeated)."""
    half = size // 2
    padded = np.pad(values, ((half, half), (0, 0)), mode="edge")
    windows = np.lib.stride_tricks.sliding_window_view(padded, size, axis=0)
    return np.median(windows, axis=-1)


def _kmeans(points: Floats, k: int, restarts: int = 10) -> NDArray[np.int64]:
    """Lloyd's k-means from k-means++ starts, the best of `restarts`; the same every run."""
    rng = np.random.default_rng(0)
    best: tuple[float, NDArray[np.int64]] | None = None
    for _ in range(restarts):
        centres = points[[int(rng.integers(len(points)))]]
        while len(centres) < k:
            nearest = np.min(((points[:, None] - centres[None]) ** 2).sum(axis=2), axis=1)
            total = float(nearest.sum())
            pick = int(rng.choice(len(points), p=nearest / total)) if total > 0 else 0
            centres = np.vstack([centres, points[pick]])
        labels = np.zeros(len(points), np.int64)
        for _ in range(100):
            distances = ((points[:, None] - centres[None]) ** 2).sum(axis=2)
            new = distances.argmin(axis=1)
            if (new == labels).all() and _ > 0:
                break
            labels = new
            for cluster in range(k):
                members = points[labels == cluster]
                if len(members):
                    centres[cluster] = members.mean(axis=0)
        inertia = float(((points - centres[labels]) ** 2).sum())
        if best is None or inertia < best[0]:
            best = (inertia, labels)
    assert best is not None
    return best[1]


def _power_spectrogram(
    audio: NDArray[np.float32],
) -> tuple[NDArray[np.float32], NDArray[np.float32]]:
    """((frames, PITCHES) semitone power, (frames, 40) mel power), projected per FFT chunk in
    float32 so the full (frames, FFT // 2 + 1) spectrogram is never materialized."""
    signal = np.pad(audio.astype(np.float32, copy=False), (FFT // 2, FFT // 2))
    count = 1 + audio.size // HOP
    window = (0.5 - 0.5 * np.cos(2 * np.pi * np.arange(FFT) / FFT)).astype(np.float32)
    semitone_filters = _semitone_filters().astype(np.float32)
    mel_filters = _mel_filters().astype(np.float32)
    semitone_power = np.empty((count, semitone_filters.shape[1]), np.float32)
    mel_power = np.empty((count, mel_filters.shape[1]), np.float32)
    stride = signal.strides[0]
    for first in range(0, count, 1024):
        frames = min(1024, count - first)
        view = np.lib.stride_tricks.as_strided(
            signal[first * HOP :], shape=(frames, FFT), strides=(HOP * stride, stride)
        )
        spectrum: NDArray[np.complex64] = np.fft.rfft(view * window, axis=1)
        power = (spectrum.real**2 + spectrum.imag**2).astype(np.float32, copy=False)
        semitone_power[first : first + frames] = power @ semitone_filters
        mel_power[first : first + frames] = power @ mel_filters
    return semitone_power, mel_power


def _frequencies() -> Floats:
    return np.arange(FFT // 2 + 1) * SAMPLE_RATE / FFT


def _semitone_filters() -> Floats:
    """(FFT // 2 + 1, PITCHES): triangles one semitone wide each way, in log frequency."""
    hz = np.maximum(_frequencies(), 1e-6)
    centres = 440 * 2 ** ((np.arange(PITCHES) + LOWEST_PITCH - 69) / 12)
    semitones = 12 * np.log2(hz[:, None] / centres[None, :])
    return np.maximum(0, 1 - np.abs(semitones))


def _mel_filters(bands: int = 40) -> Floats:
    """(FFT // 2 + 1, bands) triangular filters on the HTK mel scale up to 8 kHz."""
    mel = 2595 * np.log10(1 + np.array([30.0, 8000.0]) / 700)
    points: Floats = 700 * (10 ** (np.linspace(float(mel[0]), float(mel[1]), bands + 2) / 2595) - 1)
    hz = _frequencies()[:, None]
    down = (hz - points[None, :-2]) / np.diff(points)[None, :-1]
    up = (points[None, 2:] - hz) / np.diff(points)[None, 1:]
    return np.maximum(0, np.minimum(down, up))


def _dct(size: int, count: int) -> Floats:
    """(size, count) orthonormal DCT-II."""
    n = np.arange(size)[:, None]
    k = np.arange(count)[None, :]
    basis = np.cos(np.pi * (n + 0.5) * k / size) * math.sqrt(2 / size)
    basis[:, 0] /= math.sqrt(2)
    return basis
