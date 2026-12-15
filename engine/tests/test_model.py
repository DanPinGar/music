import hashlib
import io
import json
import math
import zipfile
from collections.abc import Callable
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


def _manifest(source: bytes, file: str, member: str | None) -> dict[str, Any]:
    tensors: list[dict[str, Any]] = []
    blob = bytearray()
    for name, array in WEIGHTS.items():
        blob += bytes(-len(blob) % 64)
        tensors.append({"name": name, "shape": list(array.shape), "offset": len(blob)})
        blob += array.astype("<f4").tobytes()
    origin: dict[str, Any] = {
        "url": "https://example.invalid/model",
        "sha256": hashlib.sha256(source).hexdigest(),
        "size": len(source),
    }
    if member:
        origin["member"] = member
    return {
        "source": origin,
        "weights": {
            "file": file,
            "size": len(blob),
            "sha256": hashlib.sha256(blob).hexdigest(),
            "tensors": tensors,
        },
    }


def fake_models(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> list[Path]:
    """Transkun's weights in a wheel (a zip holding the checkpoint) and Beat This!'s in a bare
    checkpoint, both small, and manifests that expect them."""
    checkpoint = checkpoint_bytes({"state_dict": WEIGHTS})
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("pkg/model.pt", checkpoint)
    wheel = tmp_path / "model.whl"
    wheel.write_bytes(buffer.getvalue())
    bare = tmp_path / "final0.ckpt"
    bare.write_bytes(checkpoint)
    manifests = {
        model.TRANSKUN: _manifest(wheel.read_bytes(), "transkun.weights", "pkg/model.pt"),
        model.BEAT_THIS: _manifest(bare.read_bytes(), "beat_this.weights", None),
    }

    def fake(which: model.Model) -> dict[str, Any]:
        return json.loads(json.dumps(manifests[which]))

    monkeypatch.setattr(model, "manifest", fake)
    return [wheel, bare]


def test_installs_the_weights_where_the_graphs_expect_them(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    files = fake_models(tmp_path, monkeypatch)
    models = tmp_path / "models"
    assert model.installed(model.TRANSKUN, models) is None
    seen: list[float] = []

    folders = model.install(folder=models, files=files, progress=seen.append)
    assert folders == [models / "transkun", models / "beat_this"]
    assert seen[-1] == 1.0
    assert seen == sorted(seen)
    for which, folder in zip(model.MODELS, folders, strict=True):
        assert model.installed(which, models) == folder
        spec = model.manifest(which)["weights"]
        blob = (folder / spec["file"]).read_bytes()
        for tensor, array in zip(spec["tensors"], WEIGHTS.values(), strict=True):
            found = np.frombuffer(blob, "<f4", array.size, tensor["offset"])
            np.testing.assert_array_equal(found.reshape(array.shape), array)
        assert (folder / which.graph).stat().st_size > 0
        assert "MIT License" in (folder / which.licence).read_text(encoding="utf-8")
    # Installing again leaves them as they are, without looking for their weights.
    assert model.install(folder=models) == folders


def test_installs_only_the_models_asked_for(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    files = fake_models(tmp_path, monkeypatch)
    models = tmp_path / "models"
    model.install([model.BEAT_THIS], models, files)
    assert model.installed(model.BEAT_THIS, models) == models / "beat_this"
    assert model.installed(model.TRANSKUN, models) is None


def test_refuses_weights_that_are_not_the_ones_expected(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake_models(tmp_path, monkeypatch)
    other = tmp_path / "other.whl"
    other.write_bytes(b"something else")

    # A file given that is not the one expected is left aside, and the download checked.
    def download(source: dict[str, Any], destination: Path, report: Callable[[float], None]) -> str:
        payload = b"something else"
        destination.write_bytes(payload)
        return hashlib.sha256(payload).hexdigest()

    monkeypatch.setattr(model, "_download", download)
    with pytest.raises(model.ModelError, match="SHA-256"):
        model.install([model.TRANSKUN], tmp_path / "models", [other])
    assert not (tmp_path / "models" / "transkun").exists()


def test_download_aborts_immediately_when_stream_exceeds_expected_size(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake_models(tmp_path, monkeypatch)
    expected_size = int(model.manifest(model.BEAT_THIS)["source"]["size"])
    reads = 0

    class OversizedResponse:
        def __enter__(self) -> "OversizedResponse":
            return self

        def __exit__(self, *_: object) -> None:
            return None

        def read(self, _: int) -> bytes:
            nonlocal reads
            reads += 1
            return b"x" * (expected_size + 1)

    def fake_urlopen(*_args: Any, **_kwargs: Any) -> OversizedResponse:
        return OversizedResponse()

    monkeypatch.setattr(model.urllib.request, "urlopen", fake_urlopen)
    with pytest.raises(model.ModelError, match="exceeds its expected size"):
        model.install([model.BEAT_THIS], tmp_path / "models")
    assert reads == 1
    assert not (tmp_path / "models" / "beat_this").exists()


def test_download_streams_chunks_and_verifies_incremental_sha256(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    [_, bare] = fake_models(tmp_path, monkeypatch)
    payload = bare.read_bytes()
    chunks = [payload[i : i + 64] for i in range(0, len(payload), 64)]

    class ChunkedResponse:
        def __init__(self) -> None:
            self._index = 0

        def __enter__(self) -> "ChunkedResponse":
            return self

        def __exit__(self, *_: object) -> None:
            return None

        def read(self, _: int) -> bytes:
            if self._index >= len(chunks):
                return b""
            chunk = chunks[self._index]
            self._index += 1
            return chunk

    def fake_urlopen(*_args: Any, **_kwargs: Any) -> ChunkedResponse:
        return ChunkedResponse()

    monkeypatch.setattr(model.urllib.request, "urlopen", fake_urlopen)
    seen: list[float] = []
    model.install([model.BEAT_THIS], tmp_path / "models", progress=seen.append)
    assert (
        model.installed(model.BEAT_THIS, tmp_path / "models") == tmp_path / "models" / "beat_this"
    )
    assert seen[-1] == 1.0


def test_install_rolls_back_existing_model_if_swap_fails(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    files = fake_models(tmp_path, monkeypatch)
    models_root = tmp_path / "models"
    existing = models_root / "beat_this"
    existing.mkdir(parents=True)
    sentinel = existing / "sentinel.txt"
    sentinel.write_text("keep-me", encoding="utf-8")

    real_rename = Path.rename

    def flaky_rename(self: Path, target: Path) -> Path:
        if (
            target == existing
            and self.name.startswith(".beat_this-")
            and not self.name.endswith(".backup")
        ):
            raise OSError("simulated rename failure")
        return real_rename(self, target)

    monkeypatch.setattr(Path, "rename", flaky_rename)
    with pytest.raises(OSError, match="simulated rename failure"):
        model.install([model.BEAT_THIS], models_root, files)
    assert existing.is_dir()
    assert sentinel.read_text(encoding="utf-8") == "keep-me"
    assert list(models_root.iterdir()) == [existing]


def test_refuses_a_checkpoint_without_the_weights(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    empty = tmp_path / "empty.ckpt"
    empty.write_bytes(checkpoint_bytes({"state_dict": {"a.weight": WEIGHTS["a.weight"]}}))
    expected = _manifest(empty.read_bytes(), "beat_this.weights", None)

    def fake(which: model.Model) -> dict[str, Any]:
        return expected

    monkeypatch.setattr(model, "manifest", fake)
    with pytest.raises(model.ModelError, match=r"lacks b\.bias"):
        model.install([model.BEAT_THIS], tmp_path / "models", [empty])
    assert not (tmp_path / "models" / "beat_this").exists()


def test_a_model_with_other_weights_is_not_installed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    files = fake_models(tmp_path, monkeypatch)
    [folder, _] = model.install(folder=tmp_path / "models", files=files)
    manifest = json.loads((folder / "transkun.json").read_text(encoding="utf-8"))
    manifest["weights"]["sha256"] = "0" * 64
    (folder / "transkun.json").write_text(json.dumps(manifest), encoding="utf-8")
    assert model.installed(model.TRANSKUN, tmp_path / "models") is None
    assert model.installed(model.BEAT_THIS, tmp_path / "models") is not None


def test_the_models_folder_is_beside_the_engines_environment(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.delenv("SEGNO_MODELS_DIR", raising=False)
    monkeypatch.setattr(model.sys, "prefix", str(tmp_path / "engine" / ".venv"))
    assert model.models_dir() == tmp_path / "engine" / "models"
    monkeypatch.setenv("SEGNO_MODELS_DIR", str(tmp_path / "elsewhere"))
    assert model.models_dir() == tmp_path / "elsewhere"


@pytest.mark.parametrize(
    ("which", "origin"),
    [
        (model.TRANSKUN, "https://files.pythonhosted.org/"),
        (model.BEAT_THIS, "https://cloud.cp.jku.at/"),
    ],
)
def test_the_committed_graphs_match_their_manifests(which: model.Model, origin: str) -> None:
    expected = model.manifest(which)
    assert expected["source"]["url"].startswith(origin)
    assert expected["weights"]["file"] == f"{which.name}.weights"
    tensors = expected["weights"]["tensors"]
    ends = [t["offset"] + 4 * math.prod(t["shape"]) for t in tensors]
    assert max(ends) == expected["weights"]["size"]
    assert all(t["offset"] % 64 == 0 for t in tensors)


def test_transkun_knows_its_symbols() -> None:
    assert len(model.manifest(model.TRANSKUN)["symbols"]) == 90
