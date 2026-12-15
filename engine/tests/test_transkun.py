# pyright: reportPrivateUsage=false
# The decoder's pieces are tested on their own, against small cases worked by hand.
import json
import math
import threading
import types
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from segno_engine.audio import model
from segno_engine.audio.transkun import (
    HOP,
    SAMPLE_RATE,
    WINDOW,
    Event,
    Transkun,
    _continuous_bernoulli_mean,
    _frames,
    _gelu,
    _join,
    _resolve_overlaps,
    _session_options,
    _viterbi,
)


def scores_for(count: int, intervals: dict[tuple[int, int], float]) -> np.ndarray:
    """One symbol's (begin, end) scores: slightly negative everywhere but `intervals`."""
    scores = np.full((1, count, count), -1.0, np.float32)
    for (begin, end), score in intervals.items():
        scores[0, begin, end] = score
    return scores


def test_decodes_the_best_intervals_from_the_start_given() -> None:
    scores = scores_for(10, {(1, 4): 5.0, (4, 7): 3.0, (2, 8): 6.0, (6, 6): 2.0})
    # 1→4 then 4→7 (8 in all) beat 2→8 (6), and 4→7 beats the single frame 6 (2).
    assert _viterbi(scores, [0]) == [[(1, 4), (4, 7)]]
    # Starting later, those intervals are out of reach: frame 6 is a note of its own.
    assert _viterbi(scores, [5]) == [[(6, 6)]]


def test_decodes_each_symbol_on_its_own() -> None:
    scores = np.concatenate(
        [scores_for(6, {(0, 3): 1.0}), scores_for(6, {(2, 5): 2.0}), scores_for(6, {})]
    )
    assert _viterbi(scores, [0, 0, 0]) == [[(0, 3)], [(2, 5)], []]


def test_a_segment_continues_a_note_cut_by_the_one_before() -> None:
    events: list[Event] = []
    _join(events, Event(60, 1.0, 8.0, 70, has_onset=True, has_offset=False))
    _join(events, Event(60, 0.0, 9.5, 64, has_onset=False, has_offset=True))
    assert [(e.onset, e.offset, e.velocity, e.has_offset) for e in events] == [(1.0, 9.5, 70, True)]
    # A note that starts again replaces the cut one; without an onset, nothing is added.
    _join(events, Event(60, 9.0, 12.0, 50))
    _join(events, Event(62, 3.0, 4.0, 50, has_onset=False))
    assert [(e.pitch, e.onset) for e in events] == [(60, 9.0)]


def test_notes_of_a_pitch_end_where_the_next_starts() -> None:
    found = _resolve_overlaps(
        [Event(60, 1.0, 3.0, 80), Event(60, 2.0, 2.5, 80), Event(64, 1.5, 4.0, 80)]
    )
    assert [(e.pitch, e.onset, e.offset) for e in found] == [
        (60, 1.0, 2.0),
        (64, 1.5, 4.0),
        (60, 2.0, 2.5),
    ]


def test_continuous_bernoulli_mean_is_pytorchs() -> None:
    logits = np.array([-50.0, -2.0, -1e-4, 0.0, 1e-4, 2.0, 50.0], np.float32)
    means = _continuous_bernoulli_mean(logits)
    assert means[3] == pytest.approx(0.5)
    assert means[2] < 0.5 < means[4]
    p = 1 / (1 + math.exp(-2.0))
    assert means[5] == pytest.approx(p / (2 * p - 1) + 1 / (math.log(1 - p) - math.log(p)), 1e-5)
    assert means[0] == pytest.approx(0.0, abs=0.03)
    assert means[-1] == pytest.approx(1.0, abs=0.03)


def test_gelu_uses_the_error_function() -> None:
    x = np.linspace(-6, 6, 101, dtype=np.float32)
    expected = [0.5 * v * (1 + math.erf(v / math.sqrt(2))) for v in x.tolist()]
    np.testing.assert_allclose(_gelu(x), expected, atol=1e-6)


def test_frames_are_centred_windows_every_hop() -> None:
    piece = np.arange(3 * HOP, dtype=np.float32)[None]
    frames = _frames(piece, 4)
    assert frames.shape == (1, 4, WINDOW)
    # The first frame is centred on sample 0, padded with zeros before it.
    assert frames[0, 0, WINDOW // 2] == 0
    assert frames[0, 0, WINDOW // 2 + 5] == 5
    assert frames[0, 1, WINDOW // 2] == HOP
    assert frames[0, 0, : WINDOW // 2].sum() == 0


def piano_note(pitch: int, seconds: float) -> np.ndarray:
    """A plucked string: harmonics that fade, a little inharmonic, like a piano's."""
    t = np.arange(int(seconds * SAMPLE_RATE)) / SAMPLE_RATE
    f0 = 440.0 * 2 ** ((pitch - 69) / 12)
    tone = sum(
        np.sin(2 * np.pi * f0 * k * math.sqrt(1 + 0.0004 * k * k) * t) * np.exp(-t * (2 + k)) / k
        for k in range(1, 9)
    )
    attack = np.minimum(1.0, t / 0.002)
    return (attack * tone).astype(np.float32)


@pytest.mark.skipif(
    model.installed(model.TRANSKUN) is None, reason="the audio model is not installed"
)
def test_hears_the_notes_of_a_chord_and_a_melody() -> None:
    audio = np.zeros(int(4.0 * SAMPLE_RATE), np.float32)
    played = [(60, 0.5), (64, 0.5), (67, 0.5), (72, 2.0), (71, 2.5), (69, 3.0)]
    for pitch, onset in played:
        note = piano_note(pitch, 1.0)
        start = int(onset * SAMPLE_RATE)
        audio[start : start + note.size] += 0.2 * note
    folder = model.installed(model.TRANSKUN)
    assert folder is not None
    with Transkun(folder) as transkun:
        events = transkun.transcribe(np.stack([audio, audio]))
    heard = {(event.pitch, round(event.onset, 1)) for event in events if event.pitch > 0}
    assert {(pitch, onset) for pitch, onset in played} <= heard


def test_transkun_context_manager_closes_memmap_and_configures_ort(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    captured_options: list[Any] = []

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
            captured_options.append((options, providers))

        def run(self, output_names: None, input_feed: dict[str, Any]) -> list[Any]:
            return []

    fake_ort = types.SimpleNamespace(
        SessionOptions=FakeSessionOptions,
        InferenceSession=FakeSession,
    )

    def fake_import(_name: str) -> Any:
        return fake_ort

    monkeypatch.setattr("segno_engine.audio.transkun.importlib.import_module", fake_import)

    tensors = {
        "framewiseFeatureExtractor.spectrogramExtractor.winGen.sigma": np.zeros((1, 5), np.float32),
        "framewiseFeatureExtractor.spectrogramExtractor.winGen.center": np.zeros(
            (1, 5), np.float32
        ),
        "framewiseFeatureExtractor.spectrogramExtractor.win": np.ones(WINDOW, np.float32),
        "framewiseFeatureExtractor.freq2mels": np.zeros((WINDOW // 2 + 1, 229), np.float32),
    }
    blob = bytearray()
    specs: list[dict[str, Any]] = []
    for name, arr in tensors.items():
        specs.append({"name": name, "shape": list(arr.shape), "offset": len(blob)})
        blob += arr.astype("<f4").tobytes()
    weights_file = tmp_path / "transkun.weights"
    weights_file.write_bytes(blob)
    (tmp_path / "transkun.onnx").write_bytes(b"")
    (tmp_path / "transkun.json").write_text(
        json.dumps(
            {
                "symbols": [60],
                "frames": 4,
                "weights": {"file": "transkun.weights", "tensors": specs},
            }
        ),
        encoding="utf-8",
    )

    with Transkun(tmp_path, threads=2) as transkun:
        assert transkun._blob is not None
        cancel = threading.Event()
        cancel.set()
        assert transkun.transcribe(np.zeros((2, SAMPLE_RATE), np.float32), cancel=cancel) == []

    # On Windows, unlinking succeeds only when the memmap handle has been closed cleanly.
    weights_file.unlink()
    assert len(captured_options) == 1
    opts, providers = captured_options[0]
    assert providers == ["CPUExecutionProvider"]
    assert opts.intra_op_num_threads == 2
    assert opts.inter_op_num_threads == 1
    assert opts.entries["session.intra_op.allow_spinning"] == "0"

    default_opts = _session_options(fake_ort, None)
    assert 1 <= default_opts.intra_op_num_threads <= 4
    assert default_opts.entries["session.intra_op.allow_spinning"] == "0"
