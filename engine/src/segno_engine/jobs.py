"""The jobs the worker runs for the core, one at a time."""

import contextlib
import sys
import threading
import time
import traceback
from collections.abc import Callable
from pathlib import Path
from typing import TYPE_CHECKING

from segno_engine.media import FrameSource, MediaError, VideoFile
from segno_engine.protocol import (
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
    from segno_engine.audio.listen import Heard
    from segno_engine.vision.transcribe import Transcription

type Send = Callable[[Message], None]
type OpenVideo = Callable[[Path], FrameSource]
type Hear = Callable[[Path, Callable[[float], None]], "Heard | None"]

# Where each stage of the picture's work sits in it: (start, share). Reading every frame is
# most of it; seeking the frames the keyboard is found in takes a good part of a short video's
# time too.
STAGES = {"keyboard": (0.0, 0.2), "frames": (0.2, 0.77), "notes": (0.97, 0.03)}
# The audio model runs alongside the picture (each leaves the processor idle at times: the two
# together take about 60 % of their sum) and takes about as long: half the job each.
SOUND_SHARE = 0.5
# Progress is sent at most this often (seconds), and whenever a stage starts or ends.
PROGRESS_EVERY = 0.25


def run_job(
    job: JobStart, send: Send, open_video: OpenVideo = VideoFile, hear: Hear | None = None
) -> None:
    """Runs `job`, sending its progress and then its result or failure. `hear` runs the audio
    model on a video's sound (the installed model by default)."""
    progress = _Progress(job.job_id, send, sound=job.kind == "transcribe")
    try:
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


def _listen(path: Path, progress: Callable[[float], None]) -> "Heard | None":
    from segno_engine.audio.listen import listen

    return listen(path, progress)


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
        """The picture's progress: `fraction` of `stage` done."""
        start, share = STAGES.get(stage, (0.0, 1.0))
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

    def __init__(self, hear: Hear, video: Path, progress: _Progress) -> None:
        self.heard: Heard | None = None
        # A daemon: if the picture fails, the job is answered at once (and the sound's work
        # stops soon after, see _Progress.close) and the worker may exit.
        self.thread = threading.Thread(target=self._run, args=(hear, video, progress), daemon=True)
        self.thread.start()

    def _run(self, hear: Hear, video: Path, progress: _Progress) -> None:
        try:
            self.heard = hear(video, progress.heard)
            progress.heard(1.0)
        except _Stopped:
            pass
        except Exception:
            print("the audio model failed; using the picture alone", file=sys.stderr)
            traceback.print_exc(file=sys.stderr)
            with contextlib.suppress(_Stopped):
                progress.heard(1.0)

    def result(self) -> "Heard | None":
        self.thread.join()
        return self.heard


def _transcribe(
    job: JobStart, progress: _Progress, open_video: OpenVideo, hear: Hear
) -> JobResult | JobFailed:
    # Imported here: the vision code is only needed once there is a job.
    from segno_engine.vision.keyboard import KeyboardNotFound
    from segno_engine.vision.transcribe import transcribe

    started = time.perf_counter()
    video = Path(job.inputs.video)
    try:
        source = open_video(video)
        listening = _Listening(hear, video, progress) if progress.sound_share else None
        result = transcribe(source, job.params.lowest_key, progress)
    except KeyboardNotFound as error:
        return JobFailed(job_id=job.job_id, code="no_keyboard", message=str(error))
    except MediaError as error:
        return JobFailed(job_id=job.job_id, code="unreadable_video", message=str(error))

    audio: AudioSummary | None = None
    if listening is not None and (heard := listening.result()) is not None:
        try:
            result, audio = _fused(result, heard)
        except Exception:  # As when the model fails: the picture's notes still stand.
            print("fusing the sound failed; using the picture alone", file=sys.stderr)
            traceback.print_exc(file=sys.stderr)

    # The core writes MIDI files itself, from whichever revision of the notes is asked for.
    files = save_transcription(result, Path(job.out_dir), midi=False)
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


def _fused(result: "Transcription", heard: "Heard") -> tuple["Transcription", AudioSummary]:
    """`result` with the notes heard in the sound fused in, and how that went."""
    from dataclasses import replace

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
    return replace(result, notes=fusion.notes), summary


def save_transcription(
    result: "Transcription", folder: Path, *, midi: bool = True
) -> tuple[ArtifactFile, ...]:
    """Writes a transcription into `folder`: keyboard.json, notes.json and, with `midi`,
    notes.mid."""
    from segno_engine.midi import write_midi

    folder.mkdir(parents=True, exist_ok=True)
    (folder / "keyboard.json").write_text(
        result.keyboard.model_dump_json(indent=1), encoding="utf-8"
    )
    (folder / "notes.json").write_text(result.notes.model_dump_json(indent=1), encoding="utf-8")
    files = [
        ArtifactFile(kind="keyboard", schema="keyboard/v1", path="keyboard.json"),
        ArtifactFile(kind="notes", schema="notes/v1", path="notes.json"),
    ]
    if midi:
        write_midi(result.notes, folder / "notes.mid")
        files.append(ArtifactFile(kind="midi", path="notes.mid"))
    return tuple(files)
