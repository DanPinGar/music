"""The beats, bars and sections of a video's sound, with the installed beat model."""

from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from segno_engine.audio import model
from segno_engine.audio.beats import SAMPLE_RATE, Beats, BeatThis
from segno_engine.audio.sections import Section, sections
from segno_engine.media import read_audio

# Less sound than this (seconds) has no beat worth finding.
SHORTEST = 2.0


class NoModel(Exception):
    """The beat model is not installed."""


@dataclass(frozen=True)
class Analysis:
    beats: Beats
    sections: tuple[Section, ...]
    seconds: float
    """How long the sound lasts."""


def analyze(
    path: Path,
    progress: Callable[[str, float], None] | None = None,
    folder: Path | None = None,
) -> Analysis | None:
    """The beats and sections of the sound of the file at `path`; None when it has (almost) no
    sound. `progress` hears each stage (beats, then sections) and its share done. Raises
    NoModel when the beat model is not installed (in `folder`, or the models folder), and
    MediaError when the file cannot be read."""
    where = model.installed(model.BEAT_THIS, folder)
    if where is None:
        raise NoModel("the beat model is not installed: run `segno-engine model install`")
    report: Callable[[str, float], None] = progress or (lambda stage, done: None)
    audio = read_audio(path, SAMPLE_RATE, channels=1)[0]
    if audio.size < SHORTEST * SAMPLE_RATE or not np.any(audio):
        return None
    report("beats", 0.0)
    beats = BeatThis(where).track(audio, lambda done: report("beats", done))
    report("sections", 0.0)
    found = sections(audio, beats)
    report("sections", 1.0)
    return Analysis(beats, tuple(found), audio.size / SAMPLE_RATE)
