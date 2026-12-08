"""Stdio worker: serves requests from the Segno core until told to stop."""

from collections.abc import Callable
from pathlib import Path
from typing import TYPE_CHECKING, TextIO

from pydantic import BaseModel, ValidationError

from segno_engine import __version__
from segno_engine.protocol import (
    REQUESTS,
    Hello,
    JobStart,
    Ping,
    Pong,
    ProtocolError,
    Shutdown,
)

if TYPE_CHECKING:
    from segno_engine.jobs import Analyze, Hear
    from segno_engine.media import FrameSource


def run_stdio_worker(
    stdin: TextIO,
    stdout: TextIO,
    open_video: Callable[[Path], "FrameSource"] | None = None,
    hear: "Hear | None" = None,
    analyze: "Analyze | None" = None,
) -> int:
    """Answer requests read from `stdin` until `shutdown` or end of input, running jobs one at
    a time. `open_video` reads the videos of jobs (ffmpeg by default; tests draw them), `hear`
    runs the audio model on their sound and `analyze` the beat model (the installed models by
    default).

    Returns the process exit code.
    """
    _send(stdout, Hello(engine_version=__version__))
    for line in stdin:
        if not line.strip():
            continue
        try:
            request = REQUESTS.validate_json(line)
        except ValidationError as error:
            first = error.errors(include_url=False)[0]
            where = ".".join(str(part) for part in first["loc"])
            detail = f"{where}: {first['msg']}" if where else first["msg"]
            _send(stdout, ProtocolError(message=f"invalid request: {detail}"))
            continue
        match request:
            case Ping(id=request_id):
                _send(stdout, Pong(id=request_id))
            case Shutdown():
                return 0
            case JobStart():
                # Imported here: jobs need NumPy and ffmpeg; pings and schemas do not.
                from segno_engine.jobs import run_job
                from segno_engine.media import VideoFile

                run_job(
                    request,
                    lambda message: _send(stdout, message),
                    open_video or VideoFile,
                    hear,
                    analyze,
                )
    return 0


def _send(stdout: TextIO, message: BaseModel) -> None:
    stdout.write(message.model_dump_json() + "\n")
    stdout.flush()
