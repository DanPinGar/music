# pyright: reportPrivateUsage=false
import numpy as np
import pytest

from segno_engine.audio.beats import SAMPLE_RATE, Beats
from segno_engine.audio.sections import (
    KINDS,
    MIN_BARS,
    PITCHES,
    Section,
    _kmeans,
    _letter,
    _median_diagonals,
    _named,
    _power_spectrogram,
    _runs,
    choose,
    embedding,
    sections,
)

BEAT = 0.5


def grid(count: int, per_bar: int = 4, first_bar: int = 0) -> Beats:
    beats = tuple(round(BEAT * number, 4) for number in range(count))
    return Beats(beats, beats[first_bar::per_bar], per_bar, first_bar)


def chords(*parts: tuple[tuple[float, ...], int]) -> np.ndarray:
    """Each part a chord (its frequencies) struck on every beat for some bars of four."""
    pieces: list[np.ndarray] = []
    ring = np.arange(int(BEAT * SAMPLE_RATE)) / SAMPLE_RATE
    for frequencies, bars in parts:
        tone = sum(np.sin(2 * np.pi * f * ring) for f in frequencies) * np.exp(-3 * ring)
        pieces.extend([tone] * (4 * bars))
    return (0.2 * np.concatenate(pieces)).astype(np.float32)


C_MAJOR = (261.63, 329.63, 392.0)
F_SHARP = (369.99, 466.16, 554.37)
A_MINOR = (220.0, 261.63, 329.63, 440.0)


def test_finds_a_repeated_part_and_names_it_again() -> None:
    audio = chords((C_MAJOR, 8), (F_SHARP, 8), (C_MAJOR, 8))
    found = sections(audio, grid(96))
    assert [part.label for part in found] == ["A", "B", "A"]
    assert [part.start for part in found] == pytest.approx([0.0, 16.0, 32.0], abs=2 * BEAT)
    assert found[-1].end == pytest.approx(48.0)


def test_parts_that_all_differ_get_letters_of_their_own() -> None:
    audio = chords((C_MAJOR, 8), (F_SHARP, 8), (A_MINOR, 8))
    labels = [part.label for part in sections(audio, grid(96))]
    assert labels == ["A", "B", "C"]


def test_too_few_beats_make_one_section() -> None:
    audio = np.zeros(SAMPLE_RATE * 3, np.float32)
    assert sections(audio, grid(4)) == [Section(0.0, 3.0, "A")]


def test_sections_start_on_bar_lines_and_last_a_few_bars() -> None:
    beats = grid(64)
    times = np.array(beats.beats)
    bars = times[::4]
    # Kinds change a beat after bar 4, briefly at beat 37 and a beat before bar 12; the last
    # bar is of a kind of its own.
    labels = np.zeros(64, np.int64)
    labels[17:] = 1
    labels[37:39] = 0
    labels[47:] = 2
    labels[60:] = 3
    runs = _runs(labels, np.eye(4)[labels], MIN_BARS * 4)
    assert [(first, last) for first, last, _ in runs] == [(0, 17), (17, 47), (47, 64)]
    found = _named(runs, np.zeros((64, 64), bool), times, bars, beats, 32.0)
    assert [(part.start, part.end, part.label) for part in found] == [
        (0.0, 8.0, "A"),
        (8.0, 24.0, "B"),
        (24.0, 32.0, "C"),
    ]


def test_sections_that_repeat_each_other_are_named_alike() -> None:
    beats = grid(64)
    times = np.array(beats.beats)
    links = np.zeros((64, 64), bool)
    links[0:16, 48:64] = links[48:64, 0:16] = True  # The first bars come back at the end...
    links[16:32, 32:48] = links[32:48, 16:32] = True  # ...the second goes on...
    links[2:6, 16:32] = True  # ...and a few beats of the first sound like it.
    runs = [(0, 16, 0), (16, 32, 1), (32, 48, 2), (48, 64, 3)]
    found = _named(runs, links, times, times[::4], beats, 32.0)
    assert [(part.start, part.label) for part in found] == [(0.0, "A"), (8.0, "B"), (24.0, "A")]


def test_short_runs_join_the_run_beside_them_they_sound_most_like() -> None:
    labels = np.array([0] * 20 + [1] * 3 + [2] * 30 + [1] * 2 + [0] * 5)
    # Kind 1 is much like kind 0, and unlike kind 2.
    places = np.array([[0.0, 0.0], [0.1, 0.0], [5.0, 5.0]])
    assert _runs(labels, places[labels], 16) == [(0, 23, 0), (23, 60, 2)]


def test_the_k_with_the_most_sections_that_fit_is_chosen() -> None:
    def found(labels: str) -> list[Section]:
        return [Section(float(at), float(at + 1), label) for at, label in enumerate(labels)]

    one, five, six, sixteen = found("A"), found("ABABA"), found("ABACDA"), found("AB" * 8)
    # Naming can join a finer split back into one section: that is no answer.
    assert choose([one, sixteen, five, sixteen], 7) == five
    assert choose([five, six, sixteen], 7) == six
    assert choose([five, six], 5) == five
    assert choose([sixteen, found("AB" * 6)], 4) == found("AB" * 6)
    assert choose([one, one], 4) == one
    assert choose([], 4) == []


def test_letters_go_on_past_z() -> None:
    assert [_letter(number) for number in (0, 1, 25, 26, 27)] == ["A", "B", "Z", "AA", "AB"]


def test_kmeans_is_the_same_every_run() -> None:
    rng = np.random.default_rng(3)
    points = np.vstack([rng.normal(0, 0.1, (20, 2)), rng.normal(5, 0.1, (20, 2))])
    first = _kmeans(points, 2)
    assert (first == _kmeans(points, 2)).all()
    assert len(set(first[:20].tolist())) == len(set(first[20:].tolist())) == 1
    assert first[0] != first[-1]


def test_diagonal_median_keeps_lasting_repetitions() -> None:
    matrix = np.zeros((20, 20))
    for step in range(8):  # A repetition eight beats long...
        matrix[step, step + 3] = 1.0
    matrix[5, 12] = 1.0  # ...and a coincidence.
    filtered = _median_diagonals(matrix, 3)
    assert filtered[4, 7] == 1.0
    assert filtered[5, 12] == 0.0


def test_spectrogram_projects_in_float32_and_embedding_slices_before_smoothing() -> None:
    audio = np.zeros(SAMPLE_RATE * 2, np.float32)
    semitones, mels = _power_spectrogram(audio)
    assert semitones.dtype == np.float32
    assert mels.dtype == np.float32
    assert semitones.shape[1] == PITCHES
    assert mels.shape[1] == 40

    beats = 40
    recurrence = np.eye(beats, dtype=np.float64)
    timbre = np.linspace(0.0, 1.0, beats * 13, dtype=np.float64).reshape(beats, 13)
    points = embedding(recurrence, timbre)
    assert points.shape == (beats, max(KINDS))
