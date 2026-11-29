import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from segno_engine.artifacts import ARTIFACTS, Notes, json_schema

SCHEMAS = Path(__file__).resolve().parents[2] / "schemas" / "artifacts"


@pytest.mark.parametrize("name", sorted(ARTIFACTS))
def test_the_committed_schemas_are_up_to_date(name: str) -> None:
    committed = json.loads((SCHEMAS / f"{name}.json").read_text(encoding="utf-8"))
    assert committed == json_schema(ARTIFACTS[name]), (
        "run `uv run segno-engine schemas ../schemas/artifacts` in engine/"
    )


def test_notes_read_and_write_their_schema_name() -> None:
    document = {
        "schema": "notes/v1",
        "notes": [
            {
                "id": "n_0001",
                "pitch": 63,
                "onset": 12.345,
                "offset": 12.89,
                "velocity": None,
                "hand": "R",
                "track": 1,
                "confidence": 0.98,
                "sources": ["vision"],
            }
        ],
    }
    notes = Notes.model_validate_json(json.dumps(document))
    assert json.loads(notes.model_dump_json()) == document


@pytest.mark.parametrize(
    "change",
    [{"pitch": 128}, {"confidence": 1.5}, {"hand": "both"}, {"sources": []}, {"colour": "red"}],
)
def test_notes_refuse_what_is_not_a_note(change: dict[str, object]) -> None:
    note = {
        "id": "n_1",
        "pitch": 60,
        "onset": 0,
        "offset": 1,
        "confidence": 1,
        "sources": ["vision"],
    }
    with pytest.raises(ValidationError):
        Notes.model_validate({"schema": "notes/v1", "notes": [{**note, **change}]})
