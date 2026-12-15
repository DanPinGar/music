"""Notes and pedals from a piano recording, with Transkun (Yan and Duan, "Scoring Intervals
Using Non-Hierarchical Transformer for Automatic Piano Transcription", ISMIR 2024; MIT licence).

The sound is cut into segments of 16 s, every 8 s. For each segment:

1. the spectrum of each frame (4096 samples every 1024, at 44.1 kHz) through six windows, on
   229 mel bands;
2. the network's backbone (`transkun.onnx`, run by ONNX Runtime) gives a vector for each pitch
   and pedal at each frame;
3. every interval between two frames gets a score from the vectors at its ends, and the best
   set of intervals that do not overlap, per pitch, is the notes (a semi-Markov CRF);
4. two small heads give each note its velocity and refine its start and end within a frame.

Segments overlap by half: each starts its decoding where the notes of the one before ended,
and notes cut by a segment's end are joined with their continuation. This follows Transkun's
own `transcribe`, ported from PyTorch to NumPy.
"""

import importlib
import json
import math
import os
import threading
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol, Self

import numpy as np
from numpy.typing import NDArray

from segno_engine.audio.model import TRANSKUN

type Floats = NDArray[np.float32]

SAMPLE_RATE = 44100
HOP = 1024
WINDOW = 4096
SEGMENT = 16.0
STEP = 8.0
# Log-mel features: log(mel + EPS), scaled so silence is 0.
EPS = 1e-5
# Pitches (and pedals) whose interval scores are computed at once: a (count, frames, frames)
# array of float32, about 28 MB for 15.
CHUNK = 15
# Transkun's symbols for the sustain and soft pedals (MIDI controllers 64 and 67).
SUSTAIN = -64
SOFT = -67
# The notes it hears: a piano's, A0 to C8.
LOWEST = 21
HIGHEST = 108


class _Session(Protocol):
    """What is used of an ONNX Runtime session (the package has no type stubs)."""

    def run(self, output_names: None, input_feed: dict[str, Floats]) -> list[NDArray[Any]]: ...


@dataclass
class Event:
    """A note (`pitch` from 21 to 108) or a pedal held down (`pitch` SUSTAIN or SOFT)."""

    pitch: int
    onset: float
    offset: float
    velocity: int
    has_onset: bool = True
    has_offset: bool = True


def _session_options(ort: Any, threads: int | None) -> Any:
    options = ort.SessionOptions()
    options.log_severity_level = 3
    cpus = os.cpu_count() or 1
    options.intra_op_num_threads = max(1, threads) if threads is not None else max(1, min(cpus, 4))
    options.inter_op_num_threads = 1
    options.add_session_config_entry("session.intra_op.allow_spinning", "0")
    return options


class Transkun:
    """The model, loaded from a folder the model installer filled (`model.py`)."""

    def __init__(self, folder: Path, *, threads: int | None = None) -> None:
        # Imported here: only transcription needs it.
        ort: Any = importlib.import_module("onnxruntime")

        self._blob: np.memmap[Any, np.dtype[np.uint8]] | None = None
        self._weights: dict[str, Floats] = {}
        self._mels: Floats = np.empty((0, 0), np.float32)
        try:
            text = (folder / TRANSKUN.manifest).read_text(encoding="utf-8")
            manifest: dict[str, Any] = json.loads(text)
            weights = manifest["weights"]
            blob = np.memmap(folder / weights["file"], dtype=np.uint8, mode="r")
            self._blob = blob
            self._weights = {
                tensor["name"]: np.frombuffer(
                    blob, "<f4", count=math.prod(tensor["shape"]), offset=tensor["offset"]
                ).reshape(tensor["shape"])
                for tensor in weights["tensors"]
            }
            self.symbols: list[int] = manifest["symbols"]
            self.frames: int = manifest["frames"]
            options = _session_options(ort, threads)
            self._session: _Session = ort.InferenceSession(
                str(folder / TRANSKUN.graph), options, providers=["CPUExecutionProvider"]
            )
            self._windows = self._make_windows()
            mels = self._weights["framewiseFeatureExtractor.freq2mels"]
            self._mels = np.ascontiguousarray(mels)
            frames = np.arange(self.frames, dtype=np.float32)
            self._distance = np.abs(frames[None, :] - frames[:, None])
        except BaseException:
            self.close()
            raise

    def close(self) -> None:
        """Releases the memory-mapped weights file."""
        blob = self._blob
        self._blob = None
        self._weights.clear()
        self._mels = np.empty((0, 0), np.float32)
        if blob is not None:
            mmap_obj = getattr(blob, "_mmap", None)
            del blob
            if mmap_obj is not None:
                mmap_obj.close()

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def _make_windows(self) -> Floats:
        """Hann, then five Gaussian windows the model learnt: (6, WINDOW)."""
        prefix = "framewiseFeatureExtractor.spectrogramExtractor."
        sigma = _sigmoid(self._weights[prefix + "winGen.sigma"].astype(np.float64))
        centre = _sigmoid(self._weights[prefix + "winGen.center"].astype(np.float64))
        x = np.arange(WINDOW, dtype=np.float64)[:, None]
        gaussians = np.exp(-0.5 * ((x - WINDOW * centre) / (sigma * WINDOW / 2)) ** 2)
        hann = self._weights[prefix + "win"].astype(np.float64)
        return np.concatenate([hann[None], gaussians.T]).astype(np.float32)

    def transcribe(
        self,
        audio: Floats,
        progress: Callable[[float], None] | None = None,
        cancel: threading.Event | None = None,
    ) -> list[Event]:
        """The notes and pedals of `audio`, (channels, samples) at SAMPLE_RATE, in seconds from
        its start. `progress` hears the share done; stops early if `cancel` is set."""
        if cancel is not None and cancel.is_set():
            return []
        report: Callable[[float], None] = progress or (lambda done: None)
        lead = SEGMENT - STEP
        # The sound is read as if `pad` samples of silence came before and after it.
        pad = math.ceil(lead * SAMPLE_RATE)
        audio = audio.astype(np.float32, copy=False)
        total = audio.shape[1] + 2 * pad
        step = math.ceil(STEP * SAMPLE_RATE / HOP) * HOP
        size = math.ceil(SEGMENT * SAMPLE_RATE)
        step_frames = step // HOP
        last_frame = round(size / HOP)
        starts = [math.floor(lead * SAMPLE_RATE / HOP)] * len(self.symbols)
        by_pitch: dict[int, list[Event]] = defaultdict(list)
        begins = range(0, total, step)
        report(0.0)
        for number, begin in enumerate(begins):
            if cancel is not None and cancel.is_set():
                return []
            first = begin - pad
            piece = audio[:, max(first, 0) : max(first + size, 0)]
            before = max(-first, 0)
            piece = np.pad(piece, ((0, 0), (before, size - before - piece.shape[1])))
            events, ends = self._segment(piece, starts, last_frame, cancel=cancel)
            if cancel is not None and cancel.is_set():
                return []
            starts = [max(end - step_frames, 0) for end in ends]
            shift = begin / SAMPLE_RATE - lead
            for event in events:
                event.onset = max(event.onset + shift, 0.0)
                event.offset = max(event.offset + shift, event.onset)
                _join(by_pitch[event.pitch], event)
            report((number + 1) / len(begins))
        for events in by_pitch.values():
            if events:
                events[-1].has_offset = True
        found = [event for events in by_pitch.values() for event in events if event.has_offset]
        return _resolve_overlaps(found)

    def _segment(
        self,
        piece: Floats,
        starts: list[int],
        last_frame: int,
        *,
        cancel: threading.Event | None = None,
    ) -> tuple[list[Event], list[int]]:
        """The events of one segment, in seconds from its start, and where each symbol's last
        finished interval ends (a frame)."""
        context = self._context(self._features(piece))
        if cancel is not None and cancel.is_set():
            return [], [0] * len(self.symbols)
        intervals = self._decode(context, starts, cancel=cancel)
        if cancel is not None and cancel.is_set():
            return [], [0] * len(self.symbols)
        frame = HOP / SAMPLE_RATE
        flat = [
            (symbol, start, end) for symbol, found in enumerate(intervals) for start, end in found
        ]
        ends = [0] * len(self.symbols)
        if not flat:
            return [], ends
        symbols = np.array([item[0] for item in flat])
        a = context[symbols, np.array([item[1] for item in flat])]
        b = context[symbols, np.array([item[2] for item in flat])]
        attributes = np.concatenate([a, b, a * b], axis=1)
        velocities = self._head("velocityPredictor", attributes).argmax(axis=1)
        refined = self._head("refinedOFPredictor", attributes)
        shifts = np.clip((_continuous_bernoulli_mean(refined[:, :2]) - 0.5) / 0.99, -0.5, 0.5)
        present = refined[:, 2:] > 0

        events: list[Event] = []
        index = 0
        for symbol, found in enumerate(intervals):
            previous_end = 0.0
            for start, end in found:
                onset = max((start + float(shifts[index, 0])) * frame, previous_end)
                offset = max((end + float(shifts[index, 1])) * frame, onset + 1e-8)
                previous_end = offset
                has_offset = end < last_frame or bool(present[index, 1])
                events.append(
                    Event(
                        pitch=self.symbols[symbol],
                        onset=onset,
                        offset=offset,
                        velocity=int(velocities[index]),
                        has_onset=start > 0 or bool(present[index, 0]),
                        has_offset=has_offset,
                    )
                )
                if has_offset:
                    ends[symbol] = end
                index += 1
        events.sort(key=lambda event: (event.onset, event.offset, event.pitch))
        return events, ends

    def _features(self, piece: Floats) -> Floats:
        """Log-mel features of a segment: (frames, 229 bands, 6 windows)."""
        frames = _frames(piece, self.frames)
        mean = float(frames.mean(dtype=np.float64))
        deviation = float(frames.std(dtype=np.float64, ddof=1))
        frames = ((frames - mean) / (deviation + 1e-8)).astype(np.float32)
        bands: list[Floats] = []
        window: Floats
        for window in self._windows:
            spectrum: NDArray[np.complex64] = np.fft.rfft(frames * window, norm="ortho")
            power = (spectrum.real**2 + spectrum.imag**2).mean(axis=0)
            bands.append(power.astype(np.float32) @ self._mels)
        mel = np.stack(bands, axis=-1)
        return ((np.log(mel + EPS) - math.log(EPS)) / -math.log(EPS)).astype(np.float32)

    def _context(self, features: Floats) -> Floats:
        """The backbone's vector for each symbol at each frame: (symbols, frames, 256)."""
        (context,) = self._session.run(None, {"features": features[None]})
        return np.asarray(context, dtype=np.float32)[0]

    def _decode(
        self,
        context: Floats,
        starts: list[int],
        *,
        cancel: threading.Event | None = None,
    ) -> list[list[tuple[int, int]]]:
        """Each symbol's best intervals (start and end frames, by start), decoding from
        `starts`."""
        weight = self._weights["scorer.map.0.weight"]
        bias = self._weights["scorer.map.0.bias"]
        size = context.shape[-1]
        result: list[list[tuple[int, int]]] = []
        for first in range(0, len(self.symbols), CHUNK):
            if cancel is not None and cancel.is_set():
                return []
            chunk = context[first : first + CHUNK]
            mapped = chunk @ weight.T + bias
            query = mapped[..., :size] / math.sqrt(size)
            key = mapped[..., size : 2 * size]
            diagonal = mapped[..., 2 * size]
            # scores[s, b, e]: the interval from frame b to frame e, of symbol s.
            scores: Floats = np.matmul(key, query.transpose(0, 2, 1)) * self._distance
            frames = np.arange(self.frames)
            scores[:, frames, frames] = diagonal
            result += _viterbi(scores, starts[first : first + CHUNK])
        return result

    def _head(self, name: str, attributes: Floats) -> Floats:
        hidden = _gelu(
            attributes @ self._weights[f"{name}.0.weight"].T + self._weights[f"{name}.0.bias"]
        )
        return hidden @ self._weights[f"{name}.3.weight"].T + self._weights[f"{name}.3.bias"]


def _frames(piece: Floats, count: int) -> Floats:
    """`count` frames of WINDOW samples every HOP, the first centred on sample 0: a view of
    (channels, count, WINDOW)."""
    left = WINDOW // 2
    right = (count - 1) * HOP + WINDOW // 2 - piece.shape[1]
    padded = np.pad(piece, ((0, 0), (left, right)))
    channels = padded.shape[0]
    stride = padded.strides
    return np.lib.stride_tricks.as_strided(
        padded,
        shape=(channels, count, WINDOW),
        strides=(stride[0], HOP * stride[1], stride[1]),
        writeable=False,
    )


def _viterbi(scores: Floats, starts: list[int]) -> list[list[tuple[int, int]]]:
    """The best set of intervals of each symbol, `scores` (symbols, begin, end), going from
    the last frame back; then read from each symbol's start. An interval may end on the frame
    where the next begins, and a single frame is a note of its own when its score is positive."""
    symbols, count = int(scores.shape[0]), int(scores.shape[1])
    single = np.diagonal(scores, axis1=1, axis2=2).copy()
    best = np.zeros((symbols, count), np.float32)
    best[:, -1] = np.maximum(single[:, -1], 0)
    choice = np.full((symbols, count), -1, np.int32)
    rows = np.arange(symbols)
    for frame in range(count - 2, -1, -1):
        candidates = best[:, frame + 1 :] + scores[:, frame, frame + 1 :]
        pick = candidates.argmax(axis=1)
        value = candidates[rows, pick]
        skip = best[:, frame + 1]
        take = value > skip
        choice[:, frame] = np.where(take, pick + frame + 1, -1)
        best[:, frame] = np.where(take, value, skip) + np.maximum(single[:, frame], 0)

    result: list[list[tuple[int, int]]] = []
    for symbol in range(symbols):
        frame = starts[symbol]
        found: list[tuple[int, int]] = []
        while frame < count - 1:
            if single[symbol, frame] > 0:
                found.append((frame, frame))
            end = int(choice[symbol, frame])
            if end < 0:
                frame += 1
            else:
                found.append((frame, end))
                frame = end
        if single[symbol, count - 1] > 0:
            found.append((count - 1, count - 1))
        result.append(found)
    return result


def _join(events: list[Event], event: Event) -> None:
    """Adds a segment's `event` to those of its pitch: one overlapping the last of them either
    replaces it (it starts there) or continues it."""
    if events and event.onset < events[-1].offset:
        last = events[-1]
        if event.has_onset:
            events[-1] = event
        else:
            last.has_offset = event.has_offset
            last.offset = max(event.offset, last.offset)
        return
    if event.has_onset:
        events.append(event)


def _resolve_overlaps(events: list[Event]) -> list[Event]:
    """`events` by onset, each one ended where the next of its pitch starts."""
    events.sort(key=lambda event: (event.onset, event.offset, event.pitch))
    last: dict[int, Event] = {}
    for event in events:
        previous = last.get(event.pitch)
        if previous is not None and previous.offset > event.onset:
            previous.offset = event.onset
        last[event.pitch] = event
    events.sort(key=lambda event: (event.onset, event.offset, event.pitch))
    return [event for event in events if event.onset < event.offset]


def _sigmoid(x: NDArray[np.float64]) -> NDArray[np.float64]:
    return 1 / (1 + np.exp(-x))


def _continuous_bernoulli_mean(logits: Floats) -> Floats:
    """The mean of a continuous Bernoulli distribution with these logits (as PyTorch's)."""
    probability = _sigmoid(logits.astype(np.float64))
    stable = (probability <= 0.499) | (probability > 0.501)
    cut = np.where(stable, probability, 0.499)
    with np.errstate(divide="ignore", invalid="ignore"):
        mean = cut / (2 * cut - 1) + 1 / (np.log1p(-cut) - np.log(cut))
    x = probability - 0.5
    taylor = 0.5 + (1 / 3 + 16 / 45 * x**2) * x
    return np.where(stable, mean, taylor).astype(np.float32)


def _gelu(x: Floats) -> Floats:
    """GELU with the error function (to 1.5e-7: Abramowitz and Stegun 7.1.26)."""
    z = np.abs(x) / math.sqrt(2)
    t = 1 / (1 + 0.3275911 * z)
    poly = t * (
        0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))
    )
    erf = np.sign(x) * (1 - poly * np.exp(-(z**2)))
    return (0.5 * x * (1 + erf)).astype(np.float32)
