"""Messages exchanged with the Segno core: JSON Lines, one JSON object per line.

The core starts the worker and writes requests to its stdin; the worker answers on stdout, one
message per line, and logs to stderr. In the cloud, the same messages will travel over a queue.
`segno-engine schemas` writes their JSON Schemas into `schemas/protocol/`.

A worker runs one job at a time: after `job.start` it sends `job.progress` messages, then
`job.result` or `job.failed`, and reads the next request. To cancel a job, the core stops the
worker.
"""

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter

PROTOCOL_VERSION = 1
# The jobs this engine runs, announced in `hello`.
JOB_KINDS = ("transcribe.vision", "transcribe", "analyze")


class Message(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        frozen=True,
        validate_by_name=True,
        validate_by_alias=True,
        serialize_by_alias=True,
    )


# Core → engine


class Ping(Message):
    """Liveness check; answered with a `pong` carrying the same id."""

    type: Literal["ping"] = "ping"
    id: str | None = None


class Shutdown(Message):
    """Asks the worker to exit cleanly."""

    type: Literal["shutdown"] = "shutdown"


class VisionInputs(Message):
    video: str = Field(min_length=1, description="Absolute path of the video file.")


class VisionParams(Message):
    lowest_key: Annotated[int, Field(ge=0, le=127)] | None = Field(
        default=None,
        description="MIDI pitch of the keyboard's leftmost key, when the octave guess is wrong.",
    )


class JobStart(Message):
    """Runs a job. The worker answers with `job.progress` messages, then `job.result` or
    `job.failed`."""

    type: Literal["job.start"] = "job.start"
    job_id: str = Field(min_length=1)
    kind: Literal["transcribe.vision", "transcribe", "analyze"] = Field(
        description="transcribe.vision: the notes of a falling-notes video, from its picture. "
        "transcribe: from its picture and its sound (with the audio model, when installed), "
        "fused; from the sound alone when the picture has no keyboard. analyze: the beats, bars "
        "and sections of a video's sound (with the beat model)."
    )
    inputs: VisionInputs
    params: VisionParams = VisionParams()
    out_dir: str = Field(
        min_length=1, description="Absolute path of a folder for the job's files; made if missing."
    )


type Request = Annotated[Ping | Shutdown | JobStart, Field(discriminator="type")]
REQUESTS: TypeAdapter[Request] = TypeAdapter(Request)


# Engine → core


class Hello(Message):
    """First message of every worker: who is answering, which protocol it speaks and which
    jobs it runs."""

    type: Literal["hello"] = "hello"
    engine_version: str
    protocol_version: int = PROTOCOL_VERSION
    jobs: tuple[str, ...] = JOB_KINDS


class Pong(Message):
    type: Literal["pong"] = "pong"
    id: str | None = None


class ProtocolError(Message):
    """A request the worker could not understand. The worker keeps serving."""

    type: Literal["error"] = "error"
    message: str


class JobProgress(Message):
    """How far the running job is; sent a few times a second at most."""

    type: Literal["job.progress"] = "job.progress"
    job_id: str
    stage: str = Field(
        description="The step running: keyboard, frames, audio (transcribe only), notes; for "
        "analyze, beats then sections."
    )
    progress: Annotated[float, Field(ge=0, le=1, description="The whole job, from 0 to 1.")]


class ArtifactFile(Message):
    """A file the job wrote into its `out_dir`."""

    kind: Literal["keyboard", "notes", "midi", "pedals", "beats", "sections"]
    schema_: str | None = Field(
        default=None, alias="schema", description='Schema of a JSON file, as "notes/v1".'
    )
    path: str = Field(description="File name inside the job's out_dir.")


class AudioSummary(Message):
    """How the notes heard in the sound went with those seen in the picture."""

    heard: int = Field(ge=0, description="Notes the audio model heard.")
    pedals: int = Field(ge=0, description="Times a pedal was held down.")
    trusted: bool = Field(
        description="Whether the sound agreed with the picture (or, the picture having no "
        "keyboard, gave the notes alone); if not, it changed nothing."
    )
    offset: float = Field(description="Seconds the sound runs behind the picture.")
    paired: int = Field(ge=0, description="Notes both seen and heard.")
    seen_only: int = Field(ge=0, description="Notes seen but not heard, left doubtful.")
    heard_only: int = Field(ge=0, description="Notes heard but not seen, added as doubtful.")


class TranscriptionSummary(Message):
    """What a transcription found, for logs and for showing it."""

    notes: int = Field(ge=0)
    keyboard: bool = Field(
        default=True,
        description="Whether the picture has a keyboard; if not, the notes are the sound's "
        "alone, and the keys are a piano's.",
    )
    lowest_key: int = Field(ge=0, le=127, description="MIDI pitch of the leftmost key.")
    highest_key: int = Field(ge=0, le=127, description="MIDI pitch of the rightmost key.")
    falling: int = Field(ge=0, description="Notes found falling towards the keyboard.")
    lit: int = Field(ge=0, description="Times a key lit up.")
    confirmed: int = Field(ge=0, description="Falling notes whose key lit up.")
    hands: bool = Field(description="Whether the notes were told apart by hand.")
    seconds: float = Field(ge=0, description="How long the job took.")
    audio: AudioSummary | None = Field(
        default=None,
        description="What the sound added (transcribe); null when the picture was used alone.",
    )


class AnalysisSummary(Message):
    """What an analysis found."""

    beats: int = Field(ge=0)
    beats_per_bar: int = Field(ge=1)
    sections: int = Field(ge=0)
    seconds: float = Field(ge=0, description="How long the job took.")


class JobResult(Message):
    """The job finished: its files are in its `out_dir`."""

    type: Literal["job.result"] = "job.result"
    job_id: str
    artifacts: tuple[ArtifactFile, ...]
    summary: TranscriptionSummary | AnalysisSummary | None = None


class JobFailed(Message):
    """The job could not finish. The worker keeps serving."""

    type: Literal["job.failed"] = "job.failed"
    job_id: str
    code: Literal["no_keyboard", "unreadable_video", "no_sound", "no_model", "internal"] = Field(
        description="no_keyboard: no piano keyboard in the picture (nor notes in the sound); "
        "unreadable_video: the file is missing or not a video ffmpeg can read; no_sound: the "
        "video has no sound to analyze; no_model: the model the job needs is not installed; "
        "internal: anything else (a bug)."
    )
    message: str


type Reply = Annotated[
    Hello | Pong | ProtocolError | JobProgress | JobResult | JobFailed,
    Field(discriminator="type"),
]
REPLIES: TypeAdapter[Reply] = TypeAdapter(Reply)


def protocol_schemas() -> dict[str, dict[str, Any]]:
    """The JSON Schemas of the messages, by file name: what the core sends and what it reads."""
    return {
        "requests.v1": _schema(REQUESTS, "Requests from the Segno core to the engine"),
        "replies.v1": _schema(REPLIES, "Replies from the Segno engine to the core"),
    }


def _schema(adapter: TypeAdapter[Any], title: str) -> dict[str, Any]:
    return {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "title": title,
        **adapter.json_schema(by_alias=True),
    }
