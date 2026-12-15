import io
import json
import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from segno_engine import __version__
from segno_engine.artifacts import BeatGrid, Keyboard, Notes, Pedals, Sections
from segno_engine.audio.analyze import Analysis, NoModel
from segno_engine.audio.beats import Beats
from segno_engine.audio.listen import Heard
from segno_engine.audio.sections import Section
from segno_engine.audio.transkun import SUSTAIN, Event
from segno_engine.jobs import Analyze, Hear
from segno_engine.media import FrameSource, Image, MediaError
from segno_engine.protocol import REPLIES, protocol_schemas
from segno_engine.synthetic import Renderer, Style, SyntheticVideo, SynthNote, random_piece
from segno_engine.worker import run_stdio_worker

SCHEMAS = Path(__file__).resolve().parents[2] / "schemas" / "protocol"
SMALL = Style(width=640, height=360, fps=30)


def run(
    *lines: str,
    open_video: Callable[[Path], FrameSource] | None = None,
    hear: Hear | None = None,
    analyze: Analyze | None = None,
) -> tuple[int, list[dict[str, Any]]]:
    stdin = io.StringIO("".join(f"{line}\n" for line in lines))
    stdout = io.StringIO()
    code = run_stdio_worker(stdin, stdout, open_video, hear, analyze)
    messages = [json.loads(line) for line in stdout.getvalue().splitlines()]
    for message in messages:
        REPLIES.validate_python(message)  # every reply follows the protocol
    return code, messages


def job(
    out_dir: Path, video: str = "song.mp4", kind: str = "transcribe.vision", **params: Any
) -> str:
    return json.dumps(
        {
            "type": "job.start",
            "job_id": "job-1",
            "kind": kind,
            "inputs": {"video": video},
            "params": params,
            "out_dir": str(out_dir),
        }
    )


def piece(seconds: float) -> list[SynthNote]:
    return random_piece(2, seconds, SMALL.lowest, SMALL.highest)


def drawn(
    seconds: float = 4.0, notes: list[SynthNote] | None = None
) -> Callable[[Path], FrameSource]:
    """Opens any path as a falling-notes video drawn from `notes` (a random piece)."""
    drawing = piece(seconds) if notes is None else notes
    return lambda _: SyntheticVideo(Renderer(drawing, SMALL, seconds))


def played(notes: list[SynthNote], seconds: float, late: float) -> Hear:
    """Hears `notes` as the audio model would in a recording `late` seconds behind the
    picture, every note played at velocity 70, the sustain pedal held for the first second."""

    def hear(_: Path, progress: Callable[[float], None]) -> Heard:
        progress(0.5)
        events = (Event(n.pitch, n.onset + late, n.offset + late, 70) for n in notes)
        pedal = Event(SUSTAIN, 0.2, 1.2, 0)
        return Heard(notes=tuple(events), pedals=(pedal,), seconds=seconds)

    return hear


class Dark:
    """A video of black frames: no keyboard to find."""

    def __init__(self) -> None:
        self.inner = SyntheticVideo(Renderer([], SMALL, 1.0))
        self.info = self.inner.info

    def samples(self, count: int, progress: Callable[[float], None] | None = None) -> list[Image]:
        return [np.zeros((360, 640, 3), np.uint8) for _ in range(count)]

    def bands(self, top: int, bottom: int, width: int, batch: int) -> Any:
        return self.inner.bands(top, bottom, width, batch)


class Broken(Dark):
    """A video that cannot be read past its first bytes."""

    def samples(self, count: int, progress: Callable[[float], None] | None = None) -> list[Image]:
        raise MediaError("the file ends early")


def test_says_hello_first() -> None:
    _, messages = run()
    assert messages == [
        {
            "type": "hello",
            "engine_version": __version__,
            "protocol_version": 1,
            "jobs": ["transcribe.vision", "transcribe", "analyze"],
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


def test_transcribes_a_video_with_its_sound(tmp_path: Path) -> None:
    seconds, notes = 6.0, piece(6.0)
    out = tmp_path / "job-1"
    hear = played(notes, seconds, late=0.03)
    _, messages = run(job(out, kind="transcribe"), open_video=drawn(seconds, notes), hear=hear)

    progress = [m for m in messages if m["type"] == "job.progress"]
    assert [m["progress"] for m in progress] == sorted(m["progress"] for m in progress)
    assert progress[-1]["progress"] == 1.0
    assert {m["stage"] for m in progress} <= {"keyboard", "frames", "notes", "audio"}

    result = messages[-1]
    assert result["type"] == "job.result"
    audio = result["summary"]["audio"]
    assert audio["heard"] == len(notes)
    assert audio["trusted"]
    assert audio["offset"] == pytest.approx(0.03, abs=0.01)
    assert audio["paired"] >= 0.9 * len(notes)
    found = Notes.model_validate_json((out / "notes.json").read_text(encoding="utf-8")).notes
    assert result["summary"]["notes"] == len(found)
    both = [note for note in found if note.sources == ("vision", "audio")]
    assert len(both) == audio["paired"]
    # A note both seen and heard starts when it is heard, at the velocity heard.
    assert all(note.velocity == 70 for note in both)
    heard = {(n.pitch, round(n.onset + 0.03, 2)) for n in notes}
    assert sum((note.pitch, round(note.onset, 2)) in heard for note in both) >= 0.9 * len(both)
    # The pedals heard come too, on the notes' time (the sound's).
    assert result["artifacts"][-1] == {
        "kind": "pedals",
        "schema": "pedals/v1",
        "path": "pedals.json",
    }
    pedals = Pedals.model_validate_json((out / "pedals.json").read_text(encoding="utf-8"))
    assert [(p.pedal, p.onset, p.offset) for p in pedals.pedals] == [("sustain", 0.2, 1.2)]


def test_without_a_keyboard_the_notes_are_the_sound_s(tmp_path: Path) -> None:
    out = tmp_path / "job-1"
    notes = piece(4.0)
    hear = played(notes, 4.0, late=0.0)
    _, messages = run(job(out, kind="transcribe"), open_video=lambda _: Dark(), hear=hear)

    result = messages[-1]
    assert result["type"] == "job.result"
    assert [a["kind"] for a in result["artifacts"]] == ["notes", "pedals"]
    assert not (out / "keyboard.json").exists()
    summary = result["summary"]
    assert summary["keyboard"] is False
    assert (summary["lowest_key"], summary["highest_key"]) == (21, 108)
    found = Notes.model_validate_json((out / "notes.json").read_text(encoding="utf-8")).notes
    assert len(found) == summary["notes"] == len(notes)
    assert all(note.sources == ("audio",) and note.hand is None for note in found)
    progress = [m for m in messages if m["type"] == "job.progress"]
    assert progress[-1] == {
        "type": "job.progress",
        "job_id": "job-1",
        "stage": "audio",
        "progress": 1.0,
    }


def test_without_a_keyboard_nor_sound_the_job_fails(tmp_path: Path) -> None:
    _, messages = run(job(tmp_path, kind="transcribe"), open_video=lambda _: Dark(), hear=silent)
    assert messages[-1]["code"] == "no_keyboard"


def failing(_: Path, progress: Callable[[float], None]) -> Heard:
    raise RuntimeError("no sound card in the cloud")


def silent(_: Path, progress: Callable[[float], None]) -> None:
    return None


@pytest.mark.parametrize("hear", [failing, silent])
def test_without_the_sound_a_job_keeps_the_picture_s_notes(
    tmp_path: Path, hear: Hear, capsys: pytest.CaptureFixture[str]
) -> None:
    out = tmp_path / "job-1"
    _, messages = run(job(out, kind="transcribe"), open_video=drawn(), hear=hear)
    result = messages[-1]
    assert result["type"] == "job.result"
    assert result["summary"]["audio"] is None
    assert result["summary"]["notes"] > 0
    notes = Notes.model_validate_json((out / "notes.json").read_text(encoding="utf-8")).notes
    assert all(note.sources == ("vision",) for note in notes)
    if hear is failing:
        assert "no sound card in the cloud" in capsys.readouterr().err


def test_a_failed_fusion_keeps_the_picture_s_notes(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    def broken(*_: Any) -> None:
        raise ValueError("nothing lines up")

    monkeypatch.setattr("segno_engine.fusion.fuse", broken)
    notes = piece(4.0)
    hear = played(notes, 4.0, late=0.0)
    _, messages = run(job(tmp_path, kind="transcribe"), open_video=drawn(4.0, notes), hear=hear)
    assert messages[-1]["type"] == "job.result"
    assert messages[-1]["summary"]["audio"] is None
    assert "nothing lines up" in capsys.readouterr().err


def test_the_sound_stops_being_listened_to_when_the_job_fails(tmp_path: Path) -> None:
    stopped = threading.Event()

    def endless(_: Path, progress: Callable[[float], None]) -> None:
        try:
            while True:  # Until the job is answered, which stops it.
                progress(0.1)
                time.sleep(0.002)
        finally:
            stopped.set()

    _, messages = run(
        job(tmp_path, kind="transcribe"),
        '{"type": "ping"}',
        open_video=lambda _: Broken(),
        hear=endless,
    )
    assert [m["type"] for m in messages][-2:] == ["job.failed", "pong"]
    assert stopped.wait(timeout=5)


def test_early_video_failure_cancels_and_joins_default_listener(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    started = threading.Event()
    saw_cancel = threading.Event()
    exited = threading.Event()

    def fake_listen(
        _path: Path,
        _progress: Callable[[float], None] | None = None,
        _folder: Path | None = None,
        *,
        cancel: threading.Event | None = None,
        threads: int | None = None,
    ) -> None:
        assert cancel is not None
        assert threads is not None
        assert threads >= 1
        started.set()
        if cancel.wait(timeout=5):
            saw_cancel.set()
        exited.set()
        return None

    monkeypatch.setattr("segno_engine.audio.listen.listen", fake_listen)
    _, messages = run(
        job(tmp_path, kind="transcribe"),
        '{"type": "ping"}',
        open_video=lambda _: Broken(),
    )
    assert [m["type"] for m in messages][-2:] == ["job.failed", "pong"]
    assert started.is_set()
    assert saw_cancel.is_set()
    assert exited.is_set()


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


def analyzed(_: Path, progress: Callable[[str, float], None]) -> Analysis:
    progress("beats", 0.0)
    progress("beats", 0.5)
    progress("sections", 1.0)
    beats = Beats(
        beats=(0.5, 1.0, 1.5, 2.0, 2.5),
        downbeats=(1.0, 2.5),
        beats_per_bar=3,
        first_bar=1,
    )
    sections = (Section(0.0, 2.0, "A"), Section(2.0, 3.0, "B"))
    return Analysis(beats, sections, 3.0)


def test_analyzes_the_sound_of_a_video(tmp_path: Path) -> None:
    out = tmp_path / "job-1"
    _, messages = run(job(out, kind="analyze"), analyze=analyzed)

    progress = [m for m in messages if m["type"] == "job.progress"]
    assert {m["stage"] for m in progress} == {"beats", "sections"}
    assert [m["progress"] for m in progress] == sorted(m["progress"] for m in progress)
    assert progress[-1]["progress"] == 1.0
    result = messages[-1]
    assert result["artifacts"] == [
        {"kind": "beats", "schema": "beats/v1", "path": "beats.json"},
        {"kind": "sections", "schema": "sections/v1", "path": "sections.json"},
    ]
    summary = result["summary"]
    assert (summary["beats"], summary["beats_per_bar"], summary["sections"]) == (5, 3, 2)
    grid = BeatGrid.model_validate_json((out / "beats.json").read_text(encoding="utf-8"))
    assert (grid.beats[1], grid.downbeats, grid.first_bar) == (1.0, (1.0, 2.5), 1)
    sections = Sections.model_validate_json((out / "sections.json").read_text(encoding="utf-8"))
    assert [(s.start, s.end, s.label) for s in sections.sections] == [
        (0.0, 2.0, "A"),
        (2.0, 3.0, "B"),
    ]


def no_model(_: Path, progress: Callable[[str, float], None]) -> Analysis:
    raise NoModel("the beat model is not installed")


def no_sound(_: Path, progress: Callable[[str, float], None]) -> None:
    return None


def unreadable(_: Path, progress: Callable[[str, float], None]) -> None:
    raise MediaError("not a video")


@pytest.mark.parametrize(
    ("analyze", "code"),
    [(no_model, "no_model"), (no_sound, "no_sound"), (unreadable, "unreadable_video")],
)
def test_an_analysis_says_why_it_failed(tmp_path: Path, analyze: Analyze, code: str) -> None:
    _, messages = run(job(tmp_path, kind="analyze"), '{"type": "ping"}', analyze=analyze)
    assert messages[-2]["type"] == "job.failed"
    assert messages[-2]["code"] == code
    assert messages[-1]["type"] == "pong"


@pytest.mark.parametrize("name", sorted(protocol_schemas()))
def test_the_committed_protocol_schemas_are_up_to_date(name: str) -> None:
    committed = json.loads((SCHEMAS / f"{name}.json").read_text(encoding="utf-8"))
    assert committed == protocol_schemas()[name], (
        "run `uv run segno-engine schemas ../schemas` in engine/"
    )
