"""The beats and downbeats of a recording, with Beat This! (Foscarin, Schlüter and Widmer, "Beat
this! Accurate beat tracking without DBN postprocessing", ISMIR 2024; MIT licence).

1. A log-magnitude mel spectrogram: 128 bands from 30 Hz to 11 kHz, 50 frames a second of the
   sound at 22 050 Hz, mono.
2. The network (`beat_this.onnx`, run by ONNX Runtime) gives each frame the logit of a beat and
   of a downbeat. It reads 30 s at a time, the pieces overlapping by a few frames.
3. A frame is a beat where its logit is positive and the largest within 70 ms; downbeats move
   onto the nearest beat.

This follows Beat This!'s own inference ("minimal" postprocessing), ported from PyTorch to
NumPy. Then the beats the network missed are put back (where one gap is two to four beats long
at the tempo around it: in swing and stride, it often hears only every other beat for a while,
so the grid keeps one level of beats), and the meter is found: how many beats a bar has, and
which beat starts bar 1.
"""

import itertools
import json
import math
import os
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

import numpy as np
from numpy.typing import NDArray

from segno_engine.audio.model import BEAT_THIS

type Floats = NDArray[np.float32]

SAMPLE_RATE = 22050
FFT = 1024
HOP = 441
FPS = SAMPLE_RATE / HOP
BANDS = 128
LOWEST = 30.0
HIGHEST = 11000.0
# Frames at each end of a piece the network was not trained to judge (its loss max-pools).
BORDER = 6
# Frames whose spectrum is computed at once: about 16 MB of float32.
BLOCK = 4096
# A beat is the largest logit within this many frames each way (70 ms).
PEAK = 3
# Bars from 2 to 12 beats; anything else is a misreading.
METERS = range(2, 13)
# Downbeats that place bar 1.
OPENING = 8
# A gap of 2 to MOST_MISSED beats, each within TOLERANCE of the local beat, lacks beats. The
# local beat is the shortest common gap around: the LOCAL_PERCENTILE of NEIGHBOURS gaps each way
# (where the network hears every other beat for a while, the median would follow it).
MOST_MISSED = 4
TOLERANCE = 0.12
NEIGHBOURS = 16
LOCAL_PERCENTILE = 25


class _Session(Protocol):
    def run(self, output_names: None, input_feed: dict[str, Floats]) -> list[NDArray[Any]]: ...


@dataclass(frozen=True)
class Beats:
    beats: tuple[float, ...]
    """Seconds, in order."""
    downbeats: tuple[float, ...]
    """The beats that start a bar, as the network heard them."""
    beats_per_bar: int
    """The most common bar length."""
    first_bar: int
    """Index in `beats` of the beat that starts bar 1, the bars every `beats_per_bar` beats."""


class BeatThis:
    """The model, loaded from a folder the model installer filled (`model.py`)."""

    def __init__(self, folder: Path, *, threads: int | None = None) -> None:
        import importlib

        ort: Any = importlib.import_module("onnxruntime")  # It has no type stubs.
        manifest: dict[str, Any] = json.loads(
            (folder / BEAT_THIS.manifest).read_text(encoding="utf-8")
        )
        self.chunk: int = manifest["frames"]
        options = ort.SessionOptions()
        options.log_severity_level = 3
        cpus = os.cpu_count() or 1
        options.intra_op_num_threads = (
            max(1, threads) if threads is not None else max(1, min(cpus, 4))
        )
        options.inter_op_num_threads = 1
        options.add_session_config_entry("session.intra_op.allow_spinning", "0")
        self._session: _Session = ort.InferenceSession(
            str(folder / BEAT_THIS.graph), options, providers=["CPUExecutionProvider"]
        )
        self._mels = mel_filters()

    def track(self, audio: Floats, progress: Callable[[float], None] | None = None) -> Beats:
        """The beats of `audio`, mono at SAMPLE_RATE. `progress` hears the share done."""
        beat, downbeat = self.logits(audio, progress)
        beats = fill_gaps(_peaks(beat))
        downbeats = _peaks(downbeat)
        if beats.size:
            nearest = np.abs(beats[None, :] - downbeats[:, None]).argmin(axis=1)
            downbeats = np.unique(beats[nearest])
        return meter(beats, downbeats)

    def logits(
        self, audio: Floats, progress: Callable[[float], None] | None = None
    ) -> tuple[Floats, Floats]:
        """The logits of a beat and of a downbeat at each frame (FPS a second)."""
        report: Callable[[float], None] = progress or (lambda done: None)
        spectrogram = log_mel(audio)
        frames = spectrogram.shape[0]
        beat = np.full(frames, -1000, np.float32)
        downbeat = np.full(frames, -1000, np.float32)
        starts = _chunk_starts(frames, self.chunk)
        report(0.0)
        # Earlier pieces win where they overlap: run them last.
        for number, start in enumerate(reversed(starts)):
            piece = _piece(spectrogram, start, self.chunk)
            found_beat, found_downbeat = self._session.run(None, {"spectrogram": piece[None]})
            first = start + BORDER
            last = min(start + self.chunk - BORDER, frames)
            if last > first:
                keep = slice(BORDER, BORDER + last - first)
                beat[first:last] = found_beat[0, keep]
                downbeat[first:last] = found_downbeat[0, keep]
            report((number + 1) / len(starts))
        return beat, downbeat


def fill_gaps(beats: NDArray[np.float64]) -> NDArray[np.float64]:
    """The beats with those the network missed put back, evenly, in gaps two to MOST_MISSED
    beats long at the tempo around them; longer gaps (a pause, a held chord) stay."""
    gaps = np.diff(beats)
    if gaps.size < 3:
        return beats
    filled: list[float] = []
    for number, gap in enumerate(gaps.tolist()):
        start = float(beats[number])
        filled.append(start)
        around = gaps[max(0, number - NEIGHBOURS) : number + NEIGHBOURS + 1]
        local = float(np.percentile(around, LOCAL_PERCENTILE))
        missing = round(gap / local) if local > 0 else 1
        if 2 <= missing <= MOST_MISSED and abs(gap / missing - local) <= TOLERANCE * local:
            filled.extend(start + gap * part / missing for part in range(1, missing))
    filled.append(float(beats[-1]))
    return np.array(filled, np.float64)


def meter(beats: NDArray[np.float64], downbeats: NDArray[np.float64]) -> Beats:
    """The bar length the downbeats most often mark, and the beat that starts bar 1.

    The grid has a single meter, so a beat the network missed or added shifts the bars after
    it; bar 1 is placed by the opening downbeats, where bar numbers matter most, as the earliest
    beat in step with most of them (the beats before it are a pickup)."""
    index = {round(time, 6): number for number, time in enumerate(beats.tolist())}
    marks = [index[round(time, 6)] for time in downbeats.tolist() if round(time, 6) in index]
    lengths = Counter(b - a for a, b in itertools.pairwise(marks) if b - a in METERS)
    per_bar = lengths.most_common(1)[0][0] if lengths else 4
    phases = Counter(mark % per_bar for mark in marks[:OPENING])
    first_bar = phases.most_common(1)[0][0] if phases else 0
    return Beats(
        beats=tuple(round(time, 4) for time in beats.tolist()),
        downbeats=tuple(round(time, 4) for time in downbeats.tolist()),
        beats_per_bar=per_bar,
        first_bar=min(first_bar, max(len(beats) - 1, 0)),
    )


def log_mel(audio: Floats) -> Floats:
    """log(1 + 1000 * mel magnitude): (frames, BANDS), as Beat This!'s `LogMelSpect` (torchaudio's
    `MelSpectrogram`, Slaney mel scale, magnitudes scaled by the frame length)."""
    pad = FFT // 2
    signal = np.pad(audio.astype(np.float32, copy=False), (pad, pad), mode="reflect")
    count = 1 + audio.size // HOP
    window = (0.5 - 0.5 * np.cos(2 * np.pi * np.arange(FFT) / FFT)).astype(np.float32)
    filters = mel_filters()
    out = np.empty((count, BANDS), np.float32)
    stride = signal.strides[0]
    for first in range(0, count, BLOCK):
        frames = min(BLOCK, count - first)
        view = np.lib.stride_tricks.as_strided(
            signal[first * HOP :], shape=(frames, FFT), strides=(HOP * stride, stride)
        )
        spectrum: NDArray[np.complex64] = np.fft.rfft(view * window, axis=1)
        magnitude = np.abs(spectrum).astype(np.float32) / math.sqrt(FFT)
        out[first : first + frames] = magnitude @ filters
    return np.log1p(1000 * out).astype(np.float32)


def mel_filters() -> Floats:
    """Triangular filters on the Slaney mel scale, unnormalized: (FFT // 2 + 1, BANDS)."""
    frequencies = np.linspace(0, SAMPLE_RATE // 2, FFT // 2 + 1)
    points = _mel_to_hz(np.linspace(_hz_to_mel(LOWEST), _hz_to_mel(HIGHEST), BANDS + 2))
    widths = np.diff(points)
    slopes = points[None, :] - frequencies[:, None]
    down = -slopes[:, :-2] / widths[:-1]
    up = slopes[:, 2:] / widths[1:]
    return np.maximum(0, np.minimum(down, up)).astype(np.float32)


_LINEAR = 200 / 3  # Hz a mel, below 1 kHz
_KNEE = 1000.0
_LOG_STEP = math.log(6.4) / 27


def _hz_to_mel(hz: float) -> float:
    if hz < _KNEE:
        return hz / _LINEAR
    return _KNEE / _LINEAR + math.log(hz / _KNEE) / _LOG_STEP


def _mel_to_hz(mels: NDArray[np.float64]) -> NDArray[np.float64]:
    knee = _KNEE / _LINEAR
    return np.where(mels < knee, mels * _LINEAR, _KNEE * np.exp(_LOG_STEP * (mels - knee)))


def _chunk_starts(frames: int, chunk: int) -> list[int]:
    """Where each piece the network reads starts (before the first frame for the first one),
    as Beat This!'s `split_piece`: they overlap by BORDER, and the last one ends with the
    recording."""
    starts = list(range(-BORDER, frames - BORDER, chunk - 2 * BORDER))
    if frames > chunk - 2 * BORDER:
        starts[-1] = frames - (chunk - BORDER)
    return starts


def _piece(spectrogram: Floats, start: int, chunk: int) -> Floats:
    """`chunk` frames from `start`, silence (zeros) where the recording does not reach."""
    frames = spectrogram.shape[0]
    piece = spectrogram[max(start, 0) : min(start + chunk, frames)]
    before = max(0, -start)
    return np.pad(piece, ((before, chunk - before - piece.shape[0]), (0, 0)))


def _peaks(logits: Floats) -> NDArray[np.float64]:
    """Seconds of the frames whose logit is positive and the largest within PEAK frames, runs of
    adjacent ones counting once (at their mean)."""
    padded = np.pad(logits, PEAK, constant_values=-np.inf)
    windows = np.lib.stride_tricks.sliding_window_view(padded, 2 * PEAK + 1)
    frames = np.flatnonzero((logits == windows.max(axis=1)) & (logits > 0))
    # As Beat This!'s `deduplicate_peaks`: a frame within one of the run's mean joins it.
    merged: list[float] = []
    count = 0
    for frame in frames.tolist():
        if merged and frame - merged[-1] <= 1:
            count += 1
            merged[-1] += (frame - merged[-1]) / count
        else:
            merged.append(float(frame))
            count = 1
    return np.array(merged, np.float64) / FPS
