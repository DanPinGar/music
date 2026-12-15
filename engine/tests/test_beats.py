# pyright: reportPrivateUsage=false
import importlib
import json
import types
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from segno_engine.audio import model
from segno_engine.audio.beats import (
    BANDS,
    BORDER,
    FFT,
    FPS,
    SAMPLE_RATE,
    BeatThis,
    _chunk_starts,
    _hz_to_mel,
    _mel_to_hz,
    _peaks,
    fill_gaps,
    log_mel,
    mel_filters,
    meter,
)


def test_the_mel_scale_is_slaneys() -> None:
    # Linear below 1 kHz (3 mels every 200 Hz), logarithmic above.
    assert _hz_to_mel(200.0) == pytest.approx(3.0)
    assert _hz_to_mel(1000.0) == pytest.approx(15.0)
    assert _hz_to_mel(6400.0) == pytest.approx(42.0)
    mels = np.array([3.0, 15.0, 42.0])
    np.testing.assert_allclose(_mel_to_hz(mels), [200.0, 1000.0, 6400.0])


def test_mel_filters_are_triangles_rising_in_frequency() -> None:
    filters = mel_filters()
    assert filters.shape == (FFT // 2 + 1, BANDS)
    assert filters.min() == 0.0
    assert filters.max() <= 1.0
    peaks = filters.argmax(axis=0)
    assert (np.diff(peaks) >= 0).all()
    hz = SAMPLE_RATE / FFT
    assert peaks[0] * hz < 100
    assert 10000 < peaks[-1] * hz < 11000


def test_the_spectrogram_has_a_frame_every_hop() -> None:
    seconds = 2.0
    time = np.arange(int(seconds * SAMPLE_RATE)) / SAMPLE_RATE
    tone = (0.5 * np.sin(2 * np.pi * 440 * time)).astype(np.float32)
    spectrogram = log_mel(tone)
    assert spectrogram.shape == (int(seconds * FPS) + 1, BANDS)
    assert spectrogram.dtype == np.float32
    # The band holding 440 Hz is the loudest.
    loudest = int(spectrogram[50].argmax())
    assert mel_filters()[round(440 / (SAMPLE_RATE / FFT)), loudest] > 0


@pytest.mark.parametrize("frames", [1, 100, 1488, 1489, 3000, 10_000])
def test_pieces_cover_every_frame(frames: int) -> None:
    chunk = 1500
    starts = _chunk_starts(frames, chunk)
    assert starts[0] == -BORDER
    covered = np.zeros(frames, bool)
    for start in starts:
        covered[max(start + BORDER, 0) : start + chunk - BORDER] = True
    assert covered.all()
    if frames > chunk:
        assert starts[-1] + chunk == frames + BORDER


def test_pieces_are_stitched_where_each_was_judged() -> None:
    class Echo:
        """A network that hears a beat as loud as the first band, a downbeat as the second."""

        def run(self, output_names: None, input_feed: dict[str, Any]) -> list[Any]:
            piece = input_feed["spectrogram"]
            return [piece[:, :, 0], piece[:, :, 1]]

    tracker = BeatThis.__new__(BeatThis)
    tracker.chunk = 40
    tracker._session = Echo()
    rng = np.random.default_rng(1)
    audio = rng.standard_normal(SAMPLE_RATE * 3).astype(np.float32)
    seen: list[float] = []
    beat, downbeat = tracker.logits(audio, seen.append)
    spectrogram = log_mel(audio)
    np.testing.assert_array_equal(beat, spectrogram[:, 0])
    np.testing.assert_array_equal(downbeat, spectrogram[:, 1])
    assert seen[0] == 0.0
    assert seen[-1] == 1.0


def test_a_beat_is_the_largest_positive_logit_nearby() -> None:
    logits = np.full(200, -5.0, np.float32)
    logits[10] = 3.0
    logits[12] = 2.0  # Within three frames of a larger one.
    logits[50] = logits[51] = 1.0  # A plateau counts once, at its middle.
    logits[100] = -0.5  # Below zero.
    logits[150] = 0.5
    assert _peaks(logits) * FPS == pytest.approx([10.0, 50.5, 150.0])


def test_missed_beats_are_put_back_but_pauses_stay() -> None:
    # Swing at 120 beats a minute heard as 1, 2, 3 (+4 missed), then a gap of two, a gap of
    # three, and a pause of five beats; a little off the tempo still counts.
    beats = np.array([0.0, 0.5, 1.0, 2.0, 2.5, 3.0, 4.0, 5.55, 6.0, 6.5, 9.0, 9.5, 10.0])
    filled = fill_gaps(beats)
    assert filled.tolist() == pytest.approx(
        [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5167, 5.0333, 5.55, 6, 6.5, 9, 9.5, 10], abs=1e-3
    )
    assert fill_gaps(np.array([0.0, 1.0])).tolist() == [0.0, 1.0]


def test_meter_counts_bars_from_the_opening_downbeats() -> None:
    beats = np.arange(60, dtype=np.float64) * 0.5
    # A pickup beat, then bars of three; later the network loses a beat and the bars shift.
    marks = [1, 4, 7, 10, 13, 16, 19, 22, 25, 27, 30, 33, 36, 39, 42, 45, 48, 51, 54, 57]
    found = meter(beats, beats[marks])
    assert found.beats_per_bar == 3
    assert found.first_bar == 1
    assert found.beats[:3] == (0.0, 0.5, 1.0)
    assert found.downbeats[0] == 0.5


def test_meter_without_downbeats_is_four_from_the_first_beat() -> None:
    beats = np.arange(10, dtype=np.float64) * 0.5
    assert (meter(beats, np.array([])).beats_per_bar, meter(beats, np.array([])).first_bar) == (
        4,
        0,
    )
    none = meter(np.array([]), np.array([]))
    assert (none.beats, none.first_bar) == ((), 0)


@pytest.mark.skipif(
    model.installed(model.BEAT_THIS) is None, reason="the beat model is not installed"
)
def test_tracks_a_metronome() -> None:
    folder = model.installed(model.BEAT_THIS)
    assert folder is not None
    period = 0.5
    seconds = 20
    audio = np.zeros(seconds * SAMPLE_RATE, np.float32)
    ring = np.arange(400)
    click = np.exp(-ring / 60) * np.sin(2 * np.pi * 1000 * ring / SAMPLE_RATE)
    for number in range(int((seconds - 2) / period)):
        start = int((1 + number * period) * SAMPLE_RATE)
        loud = 1.0 if number % 4 == 0 else 0.4
        audio[start : start + click.size] += (loud * click).astype(np.float32)
    found = BeatThis(folder).track(audio)
    steps = np.diff(found.beats)
    assert len(found.beats) > 30
    assert np.median(steps) == pytest.approx(period, abs=0.03)


def test_beat_this_configures_ort_session_options(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    captured: list[Any] = []

    class FakeSessionOptions:
        def __init__(self) -> None:
            self.log_severity_level = 0
            self.intra_op_num_threads = 0
            self.inter_op_num_threads = 0
            self.entries: dict[str, str] = {}

        def add_session_config_entry(self, key: str, value: str) -> None:
            self.entries[key] = value

    class FakeSession:
        def __init__(self, _path: str, options: Any, providers: list[str]) -> None:
            captured.append((options, providers))

    fake_ort = types.SimpleNamespace(
        SessionOptions=FakeSessionOptions,
        InferenceSession=FakeSession,
    )

    def fake_import(_name: str) -> Any:
        return fake_ort

    monkeypatch.setattr(importlib, "import_module", fake_import)
    (tmp_path / "beat_this.json").write_text(json.dumps({"frames": 1500}), encoding="utf-8")
    (tmp_path / "beat_this.onnx").write_bytes(b"")

    BeatThis(tmp_path, threads=3)
    assert len(captured) == 1
    opts, providers = captured[0]
    assert providers == ["CPUExecutionProvider"]
    assert opts.intra_op_num_threads == 3
    assert opts.inter_op_num_threads == 1
    assert opts.entries["session.intra_op.allow_spinning"] == "0"
