import hashlib
import io
import json
import math
import zipfile
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from torch_files import checkpoint_bytes

from segno_engine.audio import model

WEIGHTS = {
    "a.weight": np.arange(6, dtype=np.float32).reshape(2, 3),
    "b.bias": np.array([1.5, -2.5], np.float32),
}


def fake_model(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A wheel holding a small checkpoint, and a manifest that expects it."""
    wheel = tmp_path / "model.whl"
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("pkg/model.pt", checkpoint_bytes({"state_dict": WEIGHTS}))
    wheel.write_bytes(buffer.getvalue())

    tensors: list[dict[str, Any]] = []
    blob = bytearray()
    for name, array in WEIGHTS.items():
        blob += bytes(-len(blob) % 64)
        tensors.append({"name": name, "shape": list(array.shape), "offset": len(blob)})
        blob += array.astype("<f4").tobytes()
    manifest = {
        "wheel": {
            "url": "https://example.invalid/model.whl",
            "sha256": hashlib.sha256(wheel.read_bytes()).hexdigest(),
            "size": wheel.stat().st_size,
            "checkpoint": "pkg/model.pt",
        },
        "weights": {
            "file": "transkun.weights",
            "size": len(blob),
            "sha256": hashlib.sha256(blob).hexdigest(),
            "tensors": tensors,
        },
    }
    monkeypatch.setattr(model, "manifest", lambda: json.loads(json.dumps(manifest)))
    return wheel


def test_installs_the_weights_where_the_graph_expects_them(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    wheel = fake_model(tmp_path, monkeypatch)
    models = tmp_path / "models"
    assert model.installed(models) is None

    folder = model.install(models, wheel=wheel)
    assert folder == models / "transkun" == model.installed(models)
    blob = (folder / "transkun.weights").read_bytes()
    spec = model.manifest()["weights"]["tensors"]
    for tensor, array in zip(spec, WEIGHTS.values(), strict=True):
        found = np.frombuffer(blob, "<f4", array.size, tensor["offset"]).reshape(array.shape)
        np.testing.assert_array_equal(found, array)
    assert (folder / "transkun.onnx").stat().st_size > 0
    assert "MIT License" in (folder / "LICENSE-transkun.txt").read_text(encoding="utf-8")
    # Installing again leaves it as it is.
    assert model.install(models, wheel=tmp_path / "missing.whl") == folder


def test_refuses_a_wheel_that_is_not_the_one_expected(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake_model(tmp_path, monkeypatch)
    other = tmp_path / "other.whl"
    other.write_bytes(b"something else")
    with pytest.raises(model.ModelError, match="SHA-256"):
        model.install(tmp_path / "models", wheel=other)
    assert not (tmp_path / "models" / "transkun").exists()


def test_a_model_with_other_weights_is_not_installed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    wheel = fake_model(tmp_path, monkeypatch)
    folder = model.install(tmp_path / "models", wheel=wheel)
    manifest = json.loads((folder / "transkun.json").read_text(encoding="utf-8"))
    manifest["weights"]["sha256"] = "0" * 64
    (folder / "transkun.json").write_text(json.dumps(manifest), encoding="utf-8")
    assert model.installed(tmp_path / "models") is None


def test_the_models_folder_is_beside_the_engines_environment(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.delenv("SEGNO_MODELS_DIR", raising=False)
    monkeypatch.setattr(model.sys, "prefix", str(tmp_path / "engine" / ".venv"))
    assert model.models_dir() == tmp_path / "engine" / "models"
    monkeypatch.setenv("SEGNO_MODELS_DIR", str(tmp_path / "elsewhere"))
    assert model.models_dir() == tmp_path / "elsewhere"


def test_the_committed_graph_matches_its_manifest() -> None:
    expected = model.manifest()
    assert expected["wheel"]["url"].startswith("https://files.pythonhosted.org/")
    tensors = expected["weights"]["tensors"]
    ends = [t["offset"] + 4 * math.prod(t["shape"]) for t in tensors]
    assert max(ends) == expected["weights"]["size"]
    assert all(t["offset"] % 64 == 0 for t in tensors)
    assert len(expected["symbols"]) == 90
