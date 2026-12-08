"""The notes and pedals of a video's sound, with the installed audio model."""

from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from segno_engine.audio import model
from segno_engine.audio.transkun import SAMPLE_RATE, Event, Transkun
from segno_engine.media import read_audio


@dataclass(frozen=True)
class Heard:
    notes: tuple[Event, ...]
    """Notes from A0 to C8, by onset."""
    pedals: tuple[Event, ...]
    """The sustain and soft pedals held down, by onset."""
    seconds: float
    """How long the sound lasts."""


def listen(
    path: Path,
    progress: Callable[[float], None] | None = None,
    folder: Path | None = None,
) -> Heard | None:
    """What the audio model hears in the file at `path`; None when the model is not installed
    (in `folder`, or the models folder) or the file has no sound."""
    where = model.installed(folder)
    if where is None:
        return None
    audio = read_audio(path, SAMPLE_RATE)
    if audio.shape[1] == 0:
        return None
    events = Transkun(where).transcribe(audio, progress)
    return Heard(
        notes=tuple(event for event in events if event.pitch > 0),
        pedals=tuple(event for event in events if event.pitch < 0),
        seconds=audio.shape[1] / SAMPLE_RATE,
    )
