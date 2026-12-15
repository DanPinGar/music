import json
import os
import shutil
import subprocess
import sys
import threading
import wave
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from segno_engine import media
from segno_engine.media import (
    DEVELOPMENT_TOOLS,
    MediaError,
    VideoFile,
    VideoInfo,
    find_tool,
    read_audio,
    scale_width,
)
from segno_engine.synthetic import Renderer, Style, encode, random_piece
from segno_engine.vision.transcribe import transcribe


def test_scales_columns_by_their_average() -> None:
    row = np.array([[[0, 0, 0], [100, 100, 100], [200, 200, 200], [255, 255, 255]]], np.uint8)
    assert scale_width(row, 2)[0, :, 0].tolist() == [50, 228]
    three = np.array([[[0] * 3, [90] * 3, [180] * 3]], np.uint8)
    # Two columns of 1.5: the middle one shared between them.
    assert scale_width(three, 2)[0, :, 0].tolist() == [30, 150]
    assert scale_width(row, 4) is row


def test_says_when_ffmpeg_is_missing(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv("SEGNO_FFMPEG_DIR", str(tmp_path))
    monkeypatch.setenv("PATH", str(tmp_path))
    monkeypatch.setattr("segno_engine.media.DEVELOPMENT_TOOLS", tmp_path / "none")
    with pytest.raises(MediaError, match="ffmpeg not found"):
        find_tool("ffmpeg")


def test_refuses_a_missing_video(tmp_path: Path) -> None:
    with pytest.raises(MediaError, match="no such video"):
        VideoFile(tmp_path / "missing.mp4")


def has_ffmpeg() -> bool:
    executable = "ffmpeg.exe" if os.name == "nt" else "ffmpeg"
    folder = os.environ.get("SEGNO_FFMPEG_DIR")
    return bool(
        (folder and (Path(folder) / executable).is_file())
        or (DEVELOPMENT_TOOLS / executable).is_file()
        or shutil.which("ffmpeg")
    )


@pytest.mark.skipif(not has_ffmpeg(), reason="needs ffmpeg (`pnpm tools`)")
def test_transcribes_an_encoded_video(tmp_path: Path) -> None:
    style = Style(width=640, height=360, fps=30)
    truth = random_piece(2, 5)
    path = tmp_path / "video.mp4"
    encode(Renderer(truth, style, 5), path, bitrate="1500k")

    video = VideoFile(path)
    assert (video.info.width, video.info.height, video.info.fps) == (640, 360, 30)
    assert abs(video.info.duration - 5) < 0.1
    band = next(video.bands(100, 151, 320, 4))
    assert band.shape == (4, 51, 320, 3)

    notes = transcribe(video).notes.notes
    found = {(note.pitch, round(note.onset, 1)) for note in notes}
    expected = {(note.pitch, round(note.onset, 1)) for note in truth}
    assert len(found & expected) >= 0.9 * len(expected)
    assert abs(len(notes) - len(truth)) <= 0.05 * len(truth)


@pytest.mark.skipif(not has_ffmpeg(), reason="needs ffmpeg (`pnpm tools`)")
def test_reads_the_sound_resampled_one_row_per_channel(tmp_path: Path) -> None:
    rate, seconds = 22050, 0.5
    t = np.arange(int(rate * seconds)) / rate
    left = 0.5 * np.sin(2 * np.pi * 440 * t)
    samples = np.stack([left, np.zeros_like(left)], axis=1)
    path = tmp_path / "a.wav"
    with wave.open(str(path), "wb") as file:
        file.setnchannels(2)
        file.setsampwidth(2)
        file.setframerate(rate)
        file.writeframes((samples * 32767).astype("<i2").tobytes())

    audio = read_audio(path, 44100)
    assert audio.dtype == np.float32
    assert audio.shape[0] == 2
    assert abs(audio.shape[1] - 44100 * seconds) <= 64
    assert np.abs(audio[0]).max() == pytest.approx(0.5, abs=0.02)
    assert np.abs(audio[1]).max() < 0.01
    assert read_audio(path, 44100, channels=1).shape[0] == 1


@pytest.mark.skipif(not has_ffmpeg(), reason="needs ffmpeg (`pnpm tools`)")
def test_a_video_without_sound_has_no_samples(tmp_path: Path) -> None:
    path = tmp_path / "video.mp4"
    encode(Renderer(random_piece(2, 1), Style(width=320, height=180, fps=30), 1), path)
    assert read_audio(path, 44100).shape == (2, 0)


def test_refuses_to_hear_a_missing_file(tmp_path: Path) -> None:
    with pytest.raises(MediaError, match="no such file"):
        read_audio(tmp_path / "missing.mp4", 44100)


def test_probe_uses_stream_duration_fallback_and_wraps_malformed_facts(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    dummy = tmp_path / "video.mp4"
    dummy.write_bytes(b"")

    def fake_tool(name: str) -> Path:
        return Path(name)

    monkeypatch.setattr(media, "find_tool", fake_tool)

    def fake_run(payload: str) -> Any:
        def runner(*_: Any, **__: Any) -> subprocess.CompletedProcess[str]:
            return subprocess.CompletedProcess(["ffprobe"], 0, stdout=payload, stderr="")

        return runner

    # Format duration missing/N/A falls back to stream duration.
    valid = json.dumps(
        {
            "streams": [
                {"width": 640, "height": 360, "avg_frame_rate": "30000/1001", "duration": "12.5"}
            ],
            "format": {"duration": "N/A"},
        }
    )
    monkeypatch.setattr(media.subprocess, "run", fake_run(valid))
    video = VideoFile(dummy)
    assert (video.info.width, video.info.height) == (640, 360)
    assert video.info.duration == pytest.approx(12.5)
    assert video.info.fps == pytest.approx(30000 / 1001)

    bad_payloads = [
        "not json",
        json.dumps({"streams": [{"width": 640, "height": 360, "avg_frame_rate": "30/0"}]}),
        json.dumps({"streams": [{"width": 640, "height": 360, "avg_frame_rate": "N/A"}]}),
        json.dumps({"streams": [{"width": 640, "avg_frame_rate": "30/1"}]}),
        json.dumps(
            {
                "streams": [{"width": 640, "height": 360, "avg_frame_rate": "30/1"}],
                "format": {"duration": "-1.0"},
            }
        ),
        json.dumps(
            {
                "streams": [{"width": 640, "height": 360, "avg_frame_rate": "30/1"}],
                "format": {"duration": "0"},
            }
        ),
    ]
    for payload in bad_payloads:
        monkeypatch.setattr(media.subprocess, "run", fake_run(payload))
        with pytest.raises(MediaError):
            VideoFile(dummy)


def test_bands_drains_large_stderr_without_deadlock(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    dummy = tmp_path / "video.mp4"
    dummy.write_bytes(b"")
    video = VideoFile.__new__(VideoFile)
    video.path = dummy
    video._ffmpeg = Path("ffmpeg")  # pyright: ignore[reportPrivateUsage]
    video._info = VideoInfo(width=8, height=4, fps=30.0, duration=1.0)  # pyright: ignore[reportPrivateUsage]

    # Child script emits >128 KiB to stderr while writing two 4x4 RGB frames to stdout.
    script = (
        "import sys;"
        "sys.stderr.buffer.write(b'w' * (160 * 1024)); sys.stderr.buffer.flush();"
        "sys.stdout.buffer.write(bytes([7]) * (2 * 4 * 4 * 3)); sys.stdout.buffer.flush()"
    )
    real_popen = subprocess.Popen

    def fake_popen(_cmd: list[str], **kwargs: Any) -> Any:
        return real_popen([sys.executable, "-c", script], **kwargs)

    monkeypatch.setattr(media.subprocess, "Popen", fake_popen)
    batches = list(video.bands(0, 4, 4, batch=2))
    assert len(batches) == 1
    assert batches[0].shape == (2, 4, 4, 3)
    assert int(batches[0][0, 0, 0, 0]) == 7


def test_bands_propagates_reader_thread_exception(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    dummy = tmp_path / "video.mp4"
    dummy.write_bytes(b"")
    video = VideoFile.__new__(VideoFile)
    video.path = dummy
    video._ffmpeg = Path("ffmpeg")  # pyright: ignore[reportPrivateUsage]
    video._info = VideoInfo(width=8, height=4, fps=30.0, duration=1.0)  # pyright: ignore[reportPrivateUsage]

    class BrokenStdout:
        def readinto(self, _buf: memoryview) -> int:
            raise RuntimeError("reader boom")

        def close(self) -> None:
            return None

    class EmptyStderr:
        def read(self, _n: int = -1) -> bytes:
            return b""

        def close(self) -> None:
            return None

    class FakeProcess:
        stdout = BrokenStdout()
        stderr = EmptyStderr()
        returncode = 0

        def kill(self) -> None:
            return None

        def wait(self) -> int:
            return 0

    def broken_popen(*_args: Any, **_kwargs: Any) -> FakeProcess:
        return FakeProcess()

    monkeypatch.setattr(media.subprocess, "Popen", broken_popen)
    with pytest.raises(RuntimeError, match="reader boom"):
        list(video.bands(0, 4, 4, batch=2))


def test_read_audio_streams_partial_chunks_and_respects_cancel(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    dummy = tmp_path / "audio.wav"
    dummy.write_bytes(b"")

    def fake_tool(name: str) -> Path:
        return Path(name)

    monkeypatch.setattr(media, "find_tool", fake_tool)

    # Already-cancelled event returns empty immediately without spawning ffmpeg.
    cancelled = threading.Event()
    cancelled.set()

    def forbid_popen(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("should not spawn")

    monkeypatch.setattr(media.subprocess, "Popen", forbid_popen)
    empty = read_audio(dummy, 44100, channels=2, cancel=cancelled)
    assert empty.shape == (2, 0)
    assert empty.dtype == np.float32

    # Unaligned chunk boundaries (5 bytes at a time) still de-interleave stereo cleanly.
    expected = np.array([[0.25, -0.5, 0.75, 1.0], [-0.25, 0.5, -0.75, -1.0]], dtype=np.float32)
    raw_bytes = np.ascontiguousarray(expected.T, dtype="<f4").tobytes()

    class TrickleStdout:
        def __init__(self, data: bytes) -> None:
            self._data = data
            self._pos = 0

        def readinto(self, buf: memoryview) -> int:
            if self._pos >= len(self._data):
                return 0
            chunk = self._data[self._pos : self._pos + 5]
            buf[: len(chunk)] = chunk
            self._pos += len(chunk)
            return len(chunk)

        def close(self) -> None:
            return None

    class EmptyStderr:
        def read(self, _n: int = -1) -> bytes:
            return b""

        def close(self) -> None:
            return None

    class FakeProc:
        def __init__(self, data: bytes) -> None:
            self.stdout = TrickleStdout(data)
            self.stderr = EmptyStderr()
            self.returncode = 0
            self.killed = False

        def kill(self) -> None:
            self.killed = True

        def wait(self) -> int:
            return self.returncode

    def popen_trickle(*_args: Any, **_kwargs: Any) -> FakeProc:
        return FakeProc(raw_bytes)

    monkeypatch.setattr(media.subprocess, "Popen", popen_trickle)
    got = read_audio(dummy, 44100, channels=2)
    np.testing.assert_array_equal(got, expected)

    # Cancelling mid-stream kills the subprocess and returns empty.
    cancel_mid = threading.Event()
    proc = FakeProc(raw_bytes * 10)
    real_readinto = proc.stdout.readinto

    def cancelling_readinto(buf: memoryview) -> int:
        n = real_readinto(buf)
        cancel_mid.set()
        return n

    proc.stdout.readinto = cancelling_readinto  # type: ignore[method-assign]

    def popen_cancel(*_args: Any, **_kwargs: Any) -> FakeProc:
        return proc

    monkeypatch.setattr(media.subprocess, "Popen", popen_cancel)
    aborted = read_audio(dummy, 44100, channels=2, cancel=cancel_mid)
    assert aborted.shape == (2, 0)
    assert proc.killed
