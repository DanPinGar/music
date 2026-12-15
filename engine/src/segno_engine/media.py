"""Reading videos with ffmpeg: their size and frame rate, a few whole frames, every frame of a
band of rows, and their sound, as NumPy arrays.

ffmpeg and ffprobe come from `$SEGNO_FFMPEG_DIR`, the repository's `.tools/ffmpeg/bin` while
developing (installed by `pnpm tools`), or the PATH: the same order as the Rust core.
"""

import contextlib
import io
import json
import math
import os
import queue
import shutil
import subprocess
import threading
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol, cast

import numpy as np
from numpy.typing import NDArray

type Image = NDArray[np.uint8]
"""Pixels as (rows, columns, RGB), or (frames, rows, columns, RGB) for a batch."""

DEVELOPMENT_TOOLS = Path(__file__).resolve().parents[3] / ".tools" / "ffmpeg" / "bin"
_STDERR_LIMIT = 64 * 1024


def _start_stderr_drain(stream: io.BufferedReader) -> tuple[threading.Thread, bytearray]:
    """Drains `stream` on a daemon thread until EOF, keeping at most `_STDERR_LIMIT` bytes."""
    collected = bytearray()

    def drain() -> None:
        try:
            while chunk := stream.read(4096):
                remaining = _STDERR_LIMIT - len(collected)
                if remaining > 0:
                    collected.extend(chunk[:remaining])
        except OSError:
            pass
        finally:
            with contextlib.suppress(OSError):
                stream.close()

    thread = threading.Thread(target=drain, daemon=True)
    thread.start()
    return thread, collected


def _parse_positive_float(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return None
    return parsed if math.isfinite(parsed) and parsed > 0 else None


class MediaError(Exception):
    """A video that cannot be read, or no ffmpeg to read it with."""


@dataclass(frozen=True)
class VideoInfo:
    width: int
    height: int
    fps: float
    duration: float

    @property
    def frame_count(self) -> int:
        return round(self.duration * self.fps)


class FrameSource(Protocol):
    """A video to analyse: from a file through ffmpeg, or drawn in memory by tests."""

    @property
    def info(self) -> VideoInfo: ...

    def samples(self, count: int, progress: Callable[[float], None] | None = None) -> list[Image]:
        """About `count` whole frames, spread evenly over the video. `progress` hears the
        share read so far."""
        ...

    def bands(self, top: int, bottom: int, width: int, batch: int) -> Iterator[Image]:
        """Every frame's rows `top..bottom`, scaled to `width` columns, `batch` frames at a time.

        Frame `i` of the stream is shown at `i / fps` seconds.
        """
        ...


def find_tool(name: str) -> Path:
    """The path of `ffmpeg` or `ffprobe`."""
    executable = f"{name}.exe" if os.name == "nt" else name
    folders = [os.environ.get("SEGNO_FFMPEG_DIR"), str(DEVELOPMENT_TOOLS)]
    for folder in folders:
        if folder and (Path(folder) / executable).is_file():
            return Path(folder) / executable
    found = shutil.which(name)
    if found is None:
        raise MediaError(f"{name} not found: set SEGNO_FFMPEG_DIR or run `pnpm tools`")
    return Path(found)


class VideoFile:
    """A video file read with ffmpeg."""

    def __init__(self, path: Path) -> None:
        if not path.is_file():
            raise MediaError(f"no such video: {path}")
        self.path = path
        self._ffmpeg = find_tool("ffmpeg")
        self._info = self._probe(find_tool("ffprobe"))

    @property
    def info(self) -> VideoInfo:
        return self._info

    def _probe(self, ffprobe: Path) -> VideoInfo:
        command = [
            str(ffprobe),
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height,avg_frame_rate,duration:format=duration",
            "-of",
            "json",
            str(self.path),
        ]
        result = subprocess.run(command, capture_output=True, text=True, check=False)
        if result.returncode != 0:
            raise MediaError(f"ffprobe could not read {self.path}: {result.stderr.strip()}")
        try:
            facts_raw: Any = json.loads(result.stdout)
            if not isinstance(facts_raw, dict):
                raise ValueError("ffprobe output is not a JSON object")
            facts = cast(dict[str, Any], facts_raw)
            streams_raw: Any = facts.get("streams")
            if not isinstance(streams_raw, list) or not streams_raw:
                raise MediaError(f"{self.path} has no video")
            streams_list = cast(list[Any], streams_raw)
            first_stream: Any = streams_list[0]
            if not isinstance(first_stream, dict):
                raise ValueError("video stream entry is not an object")
            stream = cast(dict[str, Any], first_stream)

            numerator_text, _, denominator_text = str(stream["avg_frame_rate"]).partition("/")
            numerator = float(numerator_text)
            denominator = float(denominator_text) if denominator_text else 1.0
            if denominator <= 0:
                raise ValueError(f"invalid frame rate denominator: {denominator_text!r}")
            fps = numerator / denominator
            if not math.isfinite(fps) or fps <= 0:
                raise MediaError(f"{self.path} has no frame rate")

            width = int(stream["width"])
            height = int(stream["height"])
            if width <= 0 or height <= 0:
                raise ValueError(f"invalid dimensions: {width}x{height}")

            fmt_raw: Any = facts.get("format")
            fmt = cast(dict[str, Any], fmt_raw) if isinstance(fmt_raw, dict) else {}
            duration = _parse_positive_float(fmt.get("duration"))
            if duration is None:
                duration = _parse_positive_float(stream.get("duration"))
            if duration is None:
                raise MediaError(f"{self.path} has no duration")
        except MediaError:
            raise
        except (KeyError, TypeError, ValueError, ZeroDivisionError) as error:
            raise MediaError(
                f"ffprobe could not parse metadata for {self.path}: {error}"
            ) from error
        return VideoInfo(width=width, height=height, fps=fps, duration=duration)

    def samples(self, count: int, progress: Callable[[float], None] | None = None) -> list[Image]:
        info = self.info
        times = [(index + 0.5) * info.duration / count for index in range(count)]
        frames: list[Image | None] = []
        with ThreadPoolExecutor(max_workers=4) as pool:
            # Seeking a long-GOP video takes a while per frame: say how far it got.
            for frame in pool.map(self._frame_at, times):
                frames.append(frame)
                if progress is not None:
                    progress(len(frames) / count)
        return [frame for frame in frames if frame is not None]

    def _frame_at(self, seconds: float) -> Image | None:
        info = self.info
        command = [
            str(self._ffmpeg),
            "-v",
            "error",
            "-ss",
            f"{seconds:.3f}",
            "-i",
            str(self.path),
            "-frames:v",
            "1",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "pipe:1",
        ]
        result = subprocess.run(command, capture_output=True, check=False)
        size = info.width * info.height * 3
        if result.returncode != 0 or len(result.stdout) < size:
            return None
        return np.frombuffer(result.stdout[:size], np.uint8).reshape(info.height, info.width, 3)

    def bands(self, top: int, bottom: int, width: int, batch: int) -> Iterator[Image]:
        info = self.info
        # 4:2:0 video is cropped by whole chroma rows: an even top and an even height.
        crop_top = top - top % 2
        crop_bottom = min(info.height, bottom + bottom % 2)
        height = crop_bottom - crop_top
        skip = top - crop_top
        rows = bottom - top
        command = [
            str(self._ffmpeg),
            "-v",
            "error",
            "-i",
            str(self.path),
            "-vf",
            f"crop={info.width}:{height}:0:{crop_top},scale={width}:{height}:flags=area",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "pipe:1",
        ]
        process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        stdout = cast(io.BufferedReader, process.stdout)
        stderr = cast(io.BufferedReader, process.stderr)
        stderr_thread, stderr_buffer = _start_stderr_drain(stderr)
        frame_bytes = height * width * 3
        # A thread reads ahead, so ffmpeg decodes while the caller works on the last batch.
        ready: queue.Queue[Image | BaseException | None] = queue.Queue(maxsize=3)
        stop = threading.Event()

        def read_all() -> None:
            error: BaseException | None = None
            try:
                while not stop.is_set():
                    buffer = np.empty((batch, height, width, 3), np.uint8)
                    view = memoryview(buffer.reshape(-1))
                    filled = 0
                    while filled < batch * frame_bytes:
                        read = stdout.readinto(view[filled:])
                        if not read:
                            break
                        filled += read
                    frames = filled // frame_bytes
                    if frames and not stop.is_set():
                        ready.put(buffer[:frames, skip : skip + rows])
                    if frames < batch:
                        break
            except BaseException as exc:
                error = exc
            finally:
                with contextlib.suppress(OSError):
                    stdout.close()
                ready.put(error if error is not None else None)

        reader = threading.Thread(target=read_all, daemon=True)
        reader.start()
        finished = False
        drained = False
        try:
            while (item := ready.get()) is not None:
                if isinstance(item, BaseException):
                    drained = True
                    raise item
                yield item
            finished = True
            drained = True
        finally:
            if not finished:
                stop.set()
                with contextlib.suppress(OSError):
                    process.kill()
            if not drained:
                while True:
                    tail = ready.get()
                    if tail is None or isinstance(tail, BaseException):
                        break
            reader.join()
            stderr_thread.join()
            process.wait()
        if process.returncode != 0:
            message = stderr_buffer.decode(errors="replace").strip()
            raise MediaError(f"ffmpeg could not read {self.path}: {message}")


def read_audio(
    path: Path,
    rate: int,
    channels: int = 2,
    cancel: threading.Event | None = None,
) -> NDArray[np.float32]:
    """The sound of `path`, resampled to `rate` samples a second, as (channels, samples) from -1
    to 1: (channels, 0) when it has none or `cancel` is set."""
    if not path.is_file():
        raise MediaError(f"no such file: {path}")
    if cancel is not None and cancel.is_set():
        return np.zeros((channels, 0), np.float32)
    command = [
        str(find_tool("ffmpeg")),
        "-v",
        "error",
        "-i",
        str(path),
        "-map",
        "0:a:0?",
        "-ac",
        str(channels),
        "-ar",
        str(rate),
        "-f",
        "f32le",
        "pipe:1",
    ]
    process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    stdout = cast(io.BufferedReader, process.stdout)
    stderr = cast(io.BufferedReader, process.stderr)
    stderr_thread, stderr_buffer = _start_stderr_drain(stderr)

    frame_bytes = channels * 4
    chunk_bytes = 65536 * frame_bytes
    raw = bytearray(chunk_bytes)
    raw_view = memoryview(raw)
    channel_bufs = [bytearray() for _ in range(channels)]
    carry = 0
    total_frames = 0
    cancelled = False
    completed = False
    try:
        while True:
            if cancel is not None and cancel.is_set():
                cancelled = True
                break
            read = stdout.readinto(raw_view[carry:])
            if not read:
                break
            total = carry + read
            complete_frames = total // frame_bytes
            used = complete_frames * frame_bytes
            if complete_frames:
                if channels == 1:
                    channel_bufs[0].extend(raw_view[:used])
                else:
                    interleaved = np.frombuffer(raw_view[:used], "<f4").reshape(
                        complete_frames, channels
                    )
                    for channel in range(channels):
                        plane = np.ascontiguousarray(interleaved[:, channel], dtype="<f4")
                        channel_bufs[channel].extend(memoryview(plane).cast("B"))
                    del interleaved
                total_frames += complete_frames
            carry = total - used
            if carry:
                raw[:carry] = raw[used:total]
        completed = not cancelled
    finally:
        raw_view.release()
        if not completed:
            with contextlib.suppress(OSError):
                process.kill()
        with contextlib.suppress(OSError):
            stdout.close()
        stderr_thread.join()
        process.wait()

    if cancelled:
        return np.zeros((channels, 0), np.float32)
    if process.returncode != 0:
        message = stderr_buffer.decode(errors="replace").strip()
        if "does not contain any stream" in message:
            return np.zeros((channels, 0), np.float32)
        raise MediaError(f"ffmpeg could not read the sound of {path}: {message}")
    if total_frames == 0:
        return np.zeros((channels, 0), np.float32)
    combined = channel_bufs[0]
    for channel in range(1, channels):
        combined.extend(channel_bufs[channel])
        channel_bufs[channel].clear()
    samples = np.frombuffer(combined, dtype="<f4").reshape(channels, total_frames)
    return samples.astype(np.float32, copy=False)


def scale_width(image: Image, width: int) -> Image:
    """`image` with `width` columns, each the average of the columns it covers (like ffmpeg's
    area scaling)."""
    source = image.shape[-2]
    if source == width:
        return image
    edges: NDArray[np.float64] = np.linspace(0, source, width + 1, dtype=np.float64)
    totals = np.concatenate(
        [np.zeros((*image.shape[:-2], 1, 3)), np.cumsum(image, axis=-2, dtype=np.float64)], axis=-2
    )
    columns = np.arange(source + 1, dtype=np.float64)

    def cumulative(at: NDArray[np.float64]) -> NDArray[np.float64]:
        lower = np.clip(np.floor(at).astype(np.int64), 0, source - 1)
        fraction = (at - columns[lower])[:, None]
        return (
            totals[..., lower, :] + (totals[..., lower + 1, :] - totals[..., lower, :]) * fraction
        )

    means = (cumulative(edges[1:]) - cumulative(edges[:-1])) / np.diff(edges)[:, None]
    return np.clip(np.rint(means), 0, 255).astype(np.uint8)
