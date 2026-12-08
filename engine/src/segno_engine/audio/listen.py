"""The notes and pedals of a video's sound, with the installed audio model."""

from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from segno_engine.artifacts import Note, Notes, Pedal, Pedals
from segno_engine.audio import model
from segno_engine.audio.transkun import SAMPLE_RATE, SOFT, SUSTAIN, Event, Transkun
from segno_engine.media import read_audio

BY_EAR = 0.8
"""Confidence of a note the sound alone gives: the model is right about most notes of a clear
piano recording, but nothing else vouches for them."""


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
    where = model.installed(model.TRANSKUN, folder)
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


def notes_of(heard: Heard) -> Notes:
    """The notes heard, as a document of their own."""
    return Notes(
        notes=tuple(
            Note(
                id=f"n_{number:04d}",
                pitch=event.pitch,
                onset=round(event.onset, 4),
                offset=round(max(event.offset, event.onset), 4),
                velocity=max(1, min(127, event.velocity)),
                confidence=BY_EAR,
                sources=("audio",),
            )
            for number, event in enumerate(heard.notes, start=1)
        )
    )


def pedals_of(heard: Heard) -> Pedals:
    """The pedals heard, as a document of their own."""
    return Pedals(
        pedals=tuple(
            Pedal(
                pedal="sustain" if event.pitch == SUSTAIN else "soft",
                onset=round(event.onset, 4),
                offset=round(max(event.offset, event.onset), 4),
            )
            for event in heard.pedals
            if event.pitch in (SUSTAIN, SOFT)
        )
    )
