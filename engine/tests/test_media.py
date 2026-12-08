import os
import shutil
import wave
from pathlib import Path

import numpy as np
import pytest

from segno_engine.media import (
    DEVELOPMENT_TOOLS,
    MediaError,
    VideoFile,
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
