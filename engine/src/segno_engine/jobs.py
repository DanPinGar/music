"""The jobs the worker runs for the core, one at a time."""

import sys
import time
import traceback
from collections.abc import Callable
from pathlib import Path
from typing import TYPE_CHECKING

from segno_engine.media import FrameSource, MediaError, VideoFile
from segno_engine.protocol import (
    ArtifactFile,
    JobFailed,
    JobProgress,
    JobResult,
    JobStart,
    Message,
    TranscriptionSummary,
)

if TYPE_CHECKING:
    from segno_engine.vision.transcribe import Transcription

type Send = Callable[[Message], None]
type OpenVideo = Callable[[Path], FrameSource]

# Where each stage of the transcription sits in the whole job: (start, share). Reading every
# frame is most of it; seeking the frames the keyboard is found in takes a good part of a short
# video's time too.
STAGES = {"keyboard": (0.0, 0.2), "frames": (0.2, 0.77), "notes": (0.97, 0.03)}
# Progress is sent at most this often (seconds), and whenever a stage starts or ends.
PROGRESS_EVERY = 0.25


def run_job(job: JobStart, send: Send, open_video: OpenVideo = VideoFile) -> None:
    """Runs `job`, sending its progress and then its result or failure."""
    try:
        reply = _transcribe(job, send, open_video)
    except Exception as error:  # Whatever the bug, the core gets an answer.
        traceback.print_exc(file=sys.stderr)
        reply = JobFailed(
            job_id=job.job_id, code="internal", message=str(error) or type(error).__name__
        )
    send(reply)


class _Progress:
    """Turns the stages' progress into the whole job's, sent a few times a second at most."""

    def __init__(self, job_id: str, send: Send) -> None:
        self.job_id = job_id
        self.send = send
        self.stage: str | None = None
        self.sent_at = 0.0

    def __call__(self, stage: str, fraction: float) -> None:
        now = time.monotonic()
        edge = fraction <= 0 or fraction >= 1
        if stage == self.stage and not edge and now - self.sent_at < PROGRESS_EVERY:
            return
        self.stage, self.sent_at = stage, now
        start, share = STAGES.get(stage, (0.0, 1.0))
        done = min(1.0, max(0.0, start + share * fraction))
        self.send(JobProgress(job_id=self.job_id, stage=stage, progress=round(done, 4)))


def _transcribe(job: JobStart, send: Send, open_video: OpenVideo) -> JobResult | JobFailed:
    # Imported here: the vision code is only needed once there is a job.
    from segno_engine.vision.keyboard import KeyboardNotFound
    from segno_engine.vision.transcribe import transcribe

    started = time.perf_counter()
    try:
        source = open_video(Path(job.inputs.video))
        result = transcribe(source, job.params.lowest_key, _Progress(job.job_id, send))
    except KeyboardNotFound as error:
        return JobFailed(job_id=job.job_id, code="no_keyboard", message=str(error))
    except MediaError as error:
        return JobFailed(job_id=job.job_id, code="unreadable_video", message=str(error))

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
    )
    return JobResult(job_id=job.job_id, artifacts=files, summary=summary)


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
