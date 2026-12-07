import json
from pathlib import Path

import pytest

from segno_engine import __version__
from segno_engine.artifacts import ARTIFACTS, json_schema
from segno_engine.cli import main
from segno_engine.protocol import protocol_schemas


def test_prints_its_version(capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit) as exit_info:
        main(["--version"])
    assert exit_info.value.code == 0
    assert capsys.readouterr().out.strip() == f"segno-engine {__version__}"


def test_the_worker_needs_a_transport(capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit) as exit_info:
        main(["worker"])
    assert exit_info.value.code == 2
    assert "--stdio" in capsys.readouterr().err


def test_writes_the_artifact_and_protocol_schemas(tmp_path: Path) -> None:
    assert main(["schemas", str(tmp_path)]) == 0
    for name, model in ARTIFACTS.items():
        written = json.loads((tmp_path / "artifacts" / f"{name}.json").read_text("utf-8"))
        assert written == json_schema(model)
    for name, schema in protocol_schemas().items():
        written = json.loads((tmp_path / "protocol" / f"{name}.json").read_text("utf-8"))
        assert written == schema


def test_transcribe_says_what_went_wrong(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert main(["transcribe", str(tmp_path / "missing.mp4")]) == 1
    assert "no such video" in capsys.readouterr().err


def test_transcribe_refuses_a_key_that_is_not_one(capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit) as exit_info:
        main(["transcribe", "video.mp4", "--lowest-key", "H2"])
    assert exit_info.value.code == 2
    assert "not a note" in capsys.readouterr().err
