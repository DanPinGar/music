import io
import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from segno_engine import __version__
from segno_engine.artifacts import Keyboard, Notes
from segno_engine.media import FrameSource, Image
from segno_engine.protocol import REPLIES, protocol_schemas
from segno_engine.synthetic import Renderer, Style, SyntheticVideo, random_piece
from segno_engine.worker import run_stdio_worker

SCHEMAS = Path(__file__).resolve().parents[2] / "schemas" / "protocol"
SMALL = Style(width=640, height=360, fps=30)


def run(
    *lines: str, open_video: Callable[[Path], FrameSource] | None = None
) -> tuple[int, list[dict[str, Any]]]:
    stdin = io.StringIO("".join(f"{line}\n" for line in lines))
    stdout = io.StringIO()
    code = run_stdio_worker(stdin, stdout, open_video)
    messages = [json.loads(line) for line in stdout.getvalue().splitlines()]
    for message in messages:
        REPLIES.validate_python(message)  # every reply follows the protocol
    return code, messages


def job(out_dir: Path, video: str = "song.mp4", **params: Any) -> str:
    return json.dumps(
        {
            "type": "job.start",
            "job_id": "job-1",
            "kind": "transcribe.vision",
            "inputs": {"video": video},
            "params": params,
            "out_dir": str(out_dir),
        }
    )


def drawn(seconds: float = 4.0) -> Callable[[Path], FrameSource]:
    """Opens any path as a falling-notes video drawn from a random piece."""
    notes = random_piece(2, seconds, SMALL.lowest, SMALL.highest)
    return lambda _: SyntheticVideo(Renderer(notes, SMALL, seconds))


class Dark:
    """A video of black frames: no keyboard to find."""

    def __init__(self) -> None:
        self.inner = SyntheticVideo(Renderer([], SMALL, 1.0))
        self.info = self.inner.info

    def samples(self, count: int, progress: Callable[[float], None] | None = None) -> list[Image]:
        return [np.zeros((360, 640, 3), np.uint8) for _ in range(count)]

    def bands(self, top: int, bottom: int, width: int, batch: int) -> Any:
        return self.inner.bands(top, bottom, width, batch)


def test_says_hello_first() -> None:
    _, messages = run()
    assert messages == [
        {
            "type": "hello",
            "engine_version": __version__,
            "protocol_version": 1,
            "jobs": ["transcribe.vision"],
        }
    ]


def test_answers_a_ping_with_the_same_id() -> None:
    _, messages = run('{"type": "ping", "id": "42"}')
    assert messages[1] == {"type": "pong", "id": "42"}


def test_reports_invalid_requests_and_keeps_serving() -> None:
    _, messages = run("not json", '{"type": "dance"}', '{"type": "ping"}')
    assert [m["type"] for m in messages] == ["hello", "error", "error", "pong"]


def test_says_which_field_of_a_job_is_wrong(tmp_path: Path) -> None:
    request = json.loads(job(tmp_path))
    del request["out_dir"]
    _, messages = run(json.dumps(request))
    assert messages[1]["type"] == "error"
    assert "out_dir" in messages[1]["message"]


def test_ignores_blank_lines() -> None:
    _, messages = run("", "   ", '{"type": "ping"}')
    assert [m["type"] for m in messages] == ["hello", "pong"]


def test_stops_on_shutdown() -> None:
    code, messages = run('{"type": "shutdown"}', '{"type": "ping"}')
    assert code == 0
    assert [m["type"] for m in messages] == ["hello"]


def test_transcribes_a_video_reporting_its_progress(tmp_path: Path) -> None:
    out = tmp_path / "job-1"
    _, messages = run(job(out), '{"type": "ping"}', open_video=drawn())

    kinds = [m["type"] for m in messages]
    assert kinds[0] == "hello"
    assert kinds[-2:] == ["job.result", "pong"]
    progress = [m for m in messages if m["type"] == "job.progress"]
    assert len(progress) >= 3
    assert [m["progress"] for m in progress] == sorted(m["progress"] for m in progress)
    assert progress[-1]["progress"] == 1.0
    assert {m["stage"] for m in progress} == {"keyboard", "frames", "notes"}

    result = messages[-2]
    assert result["job_id"] == "job-1"
    assert result["artifacts"] == [
        {"kind": "keyboard", "schema": "keyboard/v1", "path": "keyboard.json"},
        {"kind": "notes", "schema": "notes/v1", "path": "notes.json"},
    ]
    notes = Notes.model_validate_json((out / "notes.json").read_text(encoding="utf-8"))
    keyboard = Keyboard.model_validate_json((out / "keyboard.json").read_text(encoding="utf-8"))
    assert result["summary"]["notes"] == len(notes.notes) > 0
    assert result["summary"]["lowest_key"] == keyboard.keys[0].pitch == 21
    # The core writes MIDI files itself, from the revision asked for.
    assert not (out / "notes.mid").exists()


def test_a_job_without_a_keyboard_fails_and_the_worker_keeps_serving(tmp_path: Path) -> None:
    _, messages = run(job(tmp_path), '{"type": "ping"}', open_video=lambda _: Dark())
    failed = next(m for m in messages if m["type"] == "job.failed")
    assert failed["code"] == "no_keyboard"
    assert messages[-1]["type"] == "pong"


def test_a_missing_video_fails_saying_so(tmp_path: Path) -> None:
    _, messages = run(job(tmp_path, video=str(tmp_path / "missing.mp4")))
    assert messages[-1]["type"] == "job.failed"
    assert messages[-1]["code"] == "unreadable_video"
    assert "no such video" in messages[-1]["message"]


def test_a_bug_fails_the_job_but_not_the_worker(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    def broken(_: Path) -> FrameSource:
        raise RuntimeError("something broke")

    stdin = io.StringIO(f"{job(tmp_path)}\n" + '{"type": "ping"}\n')
    stdout = io.StringIO()
    run_stdio_worker(stdin, stdout, broken)
    messages = [json.loads(line) for line in stdout.getvalue().splitlines()]
    assert messages[1] == {
        "type": "job.failed",
        "job_id": "job-1",
        "code": "internal",
        "message": "something broke",
    }
    assert messages[2]["type"] == "pong"
    assert "RuntimeError" in capsys.readouterr().err  # the traceback goes to the core's log


@pytest.mark.parametrize("name", sorted(protocol_schemas()))
def test_the_committed_protocol_schemas_are_up_to_date(name: str) -> None:
    committed = json.loads((SCHEMAS / f"{name}.json").read_text(encoding="utf-8"))
    assert committed == protocol_schemas()[name], (
        "run `uv run segno-engine schemas ../schemas` in engine/"
    )
