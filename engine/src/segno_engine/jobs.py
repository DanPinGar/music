"""The jobs the worker runs for the core, one at a time."""

import contextlib
import os
import sys
import threading
import time
import traceback
from collections.abc import Callable
from pathlib import Path
from typing import TYPE_CHECKING

from segno_engine.media import FrameSource, MediaError, VideoFile
from segno_engine.protocol import (
    AnalysisSummary,
    ArtifactFile,
    AudioSummary,
    JobFailed,
    JobProgress,
    JobResult,
    JobStart,
    Message,
    TranscriptionSummary,
)

if TYPE_CHECKING:
    from segno_engine.artifacts import Notes, Pedals
    from segno_engine.audio.analyze import Analysis
    from segno_engine.audio.listen import Heard
    from segno_engine.vision.transcribe import Transcription

type Send = Callable[[Message], None]
type OpenVideo = Callable[[Path], FrameSource]
type Hear = Callable[[Path, Callable[[float], None]], "Heard | None"]
type Analyze = Callable[[Path, Callable[[str, float], None]], "Analysis | None"]

# Where each stage of the picture's work sits in it: (start, share). Reading every frame is
# most of it; seeking the frames the keyboard is found in takes a good part of a short video's
# time too.
STAGES = {"keyboard": (0.0, 0.2), "frames": (0.2, 0.77), "notes": (0.97, 0.03)}
# The same for an analysis: the beat model takes nearly all of it.
ANALYSIS_STAGES = {"beats": (0.0, 0.92), "sections": (0.92, 0.08)}
# The audio model runs alongside the picture (each leaves the processor idle at times: the two
# together take about 60 % of their sum) and takes about as long: half the job each.
SOUND_SHARE = 0.5
# Progress is sent at most this often (seconds), and whenever a stage starts or ends.
PROGRESS_EVERY = 0.25


def run_job(
    job: JobStart,
    send: Send,
    open_video: OpenVideo = VideoFile,
    hear: Hear | None = None,
    analyze: Analyze | None = None,
) -> None:
    """Runs `job`, sending its progress and then its result or failure. `hear` runs the audio
    model on a video's sound, `analyze` the beat model (the installed models by default)."""
    progress = _Progress(job.job_id, send, sound=job.kind == "transcribe")
    try:
        if job.kind == "analyze":
            reply = _analyze(job, progress, analyze or _analyze_sound)
        else:
            reply = _transcribe(job, progress, open_video, hear or _listen)
    except Exception as error:  # Whatever the bug, the core gets an answer.
        traceback.print_exc(file=sys.stderr)
        reply = JobFailed(
            job_id=job.job_id, code="internal", message=str(error) or type(error).__name__
        )
    # Nothing more of this job may be sent after its answer: should the sound still be
    # listened to, that stops at the model's next report.
    progress.close()
    send(reply)


def _listen(
    path: Path,
    progress: Callable[[float], None],
    cancel: threading.Event | None = None,
) -> "Heard | None":
    from segno_engine.audio.listen import listen

    # Runs concurrently with vision/ffmpeg: cap ORT threads so the two do not starve each other.
    threads = max(1, min((os.cpu_count() or 2) // 2, 4))
    return listen(path, progress, cancel=cancel, threads=threads)


def _analyze_sound(path: Path, progress: Callable[[str, float], None]) -> "Analysis | None":
    from segno_engine.audio.analyze import analyze

    return analyze(path, progress)


class _Stopped(Exception):
    """The job has been answered: whatever still runs for it should stop."""


class _Progress:
    """Turns the picture's stages and the sound's progress into the whole job's, sent a few
    times a second at most. The stage shown is the picture's, or audio while only the sound
    is left."""

    def __init__(self, job_id: str, send: Send, sound: bool) -> None:
        self.job_id = job_id
        self.send = send
        self.sound_share = SOUND_SHARE if sound else 0.0
        self.picture = 0.0
        self.sound = 0.0
        self.stage = "keyboard"
        self.shown: str | None = None
        self.sent_at = 0.0
        self.closed = False
        self.lock = threading.Lock()

    def __call__(self, stage: str, fraction: float) -> None:
        """The picture's progress (or the analysis's): `fraction` of `stage` done."""
        start, share = STAGES.get(stage) or ANALYSIS_STAGES.get(stage, (0.0, 1.0))
        with self.lock:
            self.stage = stage
            self.picture = max(self.picture, min(1.0, start + share * fraction))
            self._report(fraction <= 0 or fraction >= 1)

    def heard(self, fraction: float) -> None:
        """The sound's progress. Raises _Stopped once the job has been answered."""
        with self.lock:
            if self.closed:
                raise _Stopped
            self.sound = max(self.sound, min(1.0, fraction))
            self._report(fraction <= 0 or fraction >= 1)

    def picture_done(self) -> None:
        """The picture has nothing more to give: what is left is the sound's."""
        with self.lock:
            self.picture = 1.0
            self.stage = "audio"
            self._report(True)

    def close(self) -> None:
        with self.lock:
            self.closed = True

    def _report(self, edge: bool) -> None:
        if self.closed:
            return
        now = time.monotonic()
        listening = self.sound_share and self.picture >= 1.0 and self.sound < 1.0
        stage = "audio" if listening else self.stage
        if stage == self.shown and not edge and now - self.sent_at < PROGRESS_EVERY:
            return
        self.shown, self.sent_at = stage, now
        done = (1 - self.sound_share) * self.picture + self.sound_share * self.sound
        self.send(JobProgress(job_id=self.job_id, stage=stage, progress=round(done, 4)))


class _Listening:
    """The audio model on a video's sound, in a thread of its own. A failure only leaves the
    sound out: the picture's notes are worth having without it."""

    def __init__(
        self,
        hear: Hear,
        video: Path,
        progress: _Progress,
        *,
        cancel: threading.Event | None = None,
    ) -> None:
        self.heard: Heard | None = None
        self._progress = progress
        self.cancel = cancel or threading.Event()
        self._joined = False
        # A daemon: if the picture fails, stop() cancels and joins it cleanly.
        self.thread = threading.Thread(target=self._run, args=(hear, video, progress), daemon=True)
        self.thread.start()

    def _run(self, hear: Hear, video: Path, progress: _Progress) -> None:
        try:
            if hear is _listen:
                self.heard = _listen(video, progress.heard, cancel=self.cancel)
            else:
                self.heard = hear(video, progress.heard)
            if not self.cancel.is_set():
                progress.heard(1.0)
        except _Stopped:
            pass
        except Exception:
            if self.cancel.is_set():
                return
            print("the audio model failed; using the picture alone", file=sys.stderr)
            traceback.print_exc(file=sys.stderr)
            with contextlib.suppress(_Stopped):
                progress.heard(1.0)

    def result(self) -> "Heard | None":
        if not self._joined:
            self.thread.join()
            self._joined = True
        return self.heard

    def stop(self) -> None:
        self.cancel.set()
        self._progress.close()
        if not self._joined:
            self.thread.join(timeout=10.0)
            self._joined = True


def _transcribe(
    job: JobStart, progress: _Progress, open_video: OpenVideo, hear: Hear
) -> JobResult | JobFailed:
    # Imported here: the vision code is only needed once there is a job.
    from segno_engine.vision.keyboard import KeyboardNotFound
    from segno_engine.vision.transcribe import transcribe

    started = time.perf_counter()
    video = Path(job.inputs.video)
    listening: _Listening | None = None
    try:
        source = open_video(video)
        listening = _Listening(hear, video, progress) if progress.sound_share else None
        result = transcribe(source, job.params.lowest_key, progress)
    except KeyboardNotFound as error:
        # No keyboard to read the notes from: the sound alone may still give them.
        progress.picture_done()
        heard = listening.result() if listening is not None else None
        if heard is None or not heard.notes:
            return JobFailed(job_id=job.job_id, code="no_keyboard", message=str(error))
        return _by_ear(job, heard, started)
    except MediaError as error:
        if listening is not None:
            listening.stop()
        return JobFailed(job_id=job.job_id, code="unreadable_video", message=str(error))
    except BaseException:
        if listening is not None:
            listening.stop()
        raise

    audio: AudioSummary | None = None
    pedals: Pedals | None = None
    if listening is not None and (heard := listening.result()) is not None:
        try:
            result, audio, pedals = _fused(result, heard)
        except Exception:  # As when the model fails: the picture's notes still stand.
            print("fusing the sound failed; using the picture alone", file=sys.stderr)
            traceback.print_exc(file=sys.stderr)

    # The core writes MIDI files itself, from whichever revision of the notes is asked for.
    files = save_transcription(result, Path(job.out_dir), midi=False, pedals=pedals)
    keys, details = result.keyboard.keys, result.details
    summary = TranscriptionSummary(
        notes=len(result.notes.notes),
        lowest_key=keys[0].pitch,
        highest_key=keys[-1].pitch,
        falling=details.falling,
        lit=details.lit,
        confirmed=details.confirmed,
        hands=details.hands,
        seconds=round(time.perf_counter() - started, 3),
        audio=audio,
    )
    return JobResult(job_id=job.job_id, artifacts=files, summary=summary)


def _fused(
    result: "Transcription", heard: "Heard"
) -> tuple["Transcription", AudioSummary, "Pedals | None"]:
    """`result` with the notes heard in the sound fused in, how that went, and the pedals
    heard (when the sound agrees with the picture)."""
    from dataclasses import replace

    from segno_engine.audio.listen import pedals_of
    from segno_engine.fusion import fuse

    fusion = fuse(result.notes, heard.notes, result.keyboard)
    summary = AudioSummary(
        heard=len(heard.notes),
        pedals=len(heard.pedals),
        trusted=fusion.trusted,
        offset=fusion.offset,
        paired=fusion.paired,
        seen_only=fusion.seen_only,
        heard_only=fusion.heard_only,
    )
    # Fused notes are on the sound's time, as the pedals.
    pedals = pedals_of(heard) if fusion.trusted else None
    return replace(result, notes=fusion.notes), summary, pedals


def _by_ear(job: JobStart, heard: "Heard", started: float) -> JobResult:
    """The notes and pedals of the sound alone, for a video without a keyboard."""
    from segno_engine.audio.listen import notes_of, pedals_of
    from segno_engine.audio.transkun import HIGHEST, LOWEST

    notes = notes_of(heard)
    files = save_notes(notes, Path(job.out_dir), pedals=pedals_of(heard))
    summary = TranscriptionSummary(
        notes=len(notes.notes),
        keyboard=False,
        lowest_key=LOWEST,
        highest_key=HIGHEST,
        falling=0,
        lit=0,
        confirmed=0,
        hands=False,
        seconds=round(time.perf_counter() - started, 3),
        audio=AudioSummary(
            heard=len(heard.notes),
            pedals=len(heard.pedals),
            trusted=True,
            offset=0.0,
            paired=0,
            seen_only=0,
            heard_only=len(heard.notes),
        ),
    )
    return JobResult(job_id=job.job_id, artifacts=files, summary=summary)


def _analyze(job: JobStart, progress: _Progress, analyze: Analyze) -> JobResult | JobFailed:
    from segno_engine.audio.analyze import NoModel

    started = time.perf_counter()
    try:
        analysis = analyze(Path(job.inputs.video), progress)
    except NoModel as error:
        return JobFailed(job_id=job.job_id, code="no_model", message=str(error))
    except MediaError as error:
        return JobFailed(job_id=job.job_id, code="unreadable_video", message=str(error))
    if analysis is None:
        return JobFailed(job_id=job.job_id, code="no_sound", message="the video has no sound")
    files = save_analysis(analysis, Path(job.out_dir))
    summary = AnalysisSummary(
        beats=len(analysis.beats.beats),
        beats_per_bar=analysis.beats.beats_per_bar,
        sections=len(analysis.sections),
        seconds=round(time.perf_counter() - started, 3),
    )
    return JobResult(job_id=job.job_id, artifacts=files, summary=summary)


def save_transcription(
    result: "Transcription",
    folder: Path,
    *,
    midi: bool = True,
    pedals: "Pedals | None" = None,
) -> tuple[ArtifactFile, ...]:
    """Writes a transcription into `folder`: keyboard.json, notes.json, pedals.json with
    `pedals` and, with `midi`, notes.mid."""
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "keyboard.json").write_text(
        result.keyboard.model_dump_json(indent=1), encoding="utf-8"
    )
    keyboard = ArtifactFile(kind="keyboard", schema="keyboard/v1", path="keyboard.json")
    return (keyboard, *save_notes(result.notes, folder, midi=midi, pedals=pedals))


def save_notes(
    notes: "Notes", folder: Path, *, midi: bool = False, pedals: "Pedals | None" = None
) -> tuple[ArtifactFile, ...]:
    """Writes notes.json, pedals.json with `pedals` and, with `midi`, notes.mid into
    `folder`."""
    from segno_engine.midi import write_midi

    folder.mkdir(parents=True, exist_ok=True)
    (folder / "notes.json").write_text(notes.model_dump_json(indent=1), encoding="utf-8")
    files = [ArtifactFile(kind="notes", schema="notes/v1", path="notes.json")]
    if pedals is not None:
        (folder / "pedals.json").write_text(pedals.model_dump_json(indent=1), encoding="utf-8")
        files.append(ArtifactFile(kind="pedals", schema="pedals/v1", path="pedals.json"))
    if midi:
        write_midi(notes, folder / "notes.mid", pedals)
        files.append(ArtifactFile(kind="midi", path="notes.mid"))
    return tuple(files)


def save_analysis(analysis: "Analysis", folder: Path) -> tuple[ArtifactFile, ...]:
    """Writes beats.json and sections.json into `folder`."""
    from segno_engine.artifacts import BeatGrid, Section, Sections

    beats = analysis.beats
    grid = BeatGrid(
        beats=beats.beats,
        downbeats=beats.downbeats,
        beats_per_bar=beats.beats_per_bar,
        first_bar=beats.first_bar,
    )
    sections = Sections(
        sections=tuple(
            Section(start=part.start, end=part.end, label=part.label) for part in analysis.sections
        )
    )
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "beats.json").write_text(grid.model_dump_json(indent=1), encoding="utf-8")
    (folder / "sections.json").write_text(sections.model_dump_json(indent=1), encoding="utf-8")
    return (
        ArtifactFile(kind="beats", schema="beats/v1", path="beats.json"),
        ArtifactFile(kind="sections", schema="sections/v1", path="sections.json"),
    )
