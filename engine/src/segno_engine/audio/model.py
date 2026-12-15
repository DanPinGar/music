"""Where the audio models live, and installing them there.

The graph of each network (`<name>.onnx`) comes with the engine; its weights come from where
its authors publish them, downloaded once and checked against their SHA-256: Transkun's from its
wheel on PyPI (ADR 0005), Beat This!'s from its authors' cloud (ADR 0006). They are read from
the PyTorch checkpoint, without PyTorch, and written into `<name>.weights` where the graph
expects them; the SHA-256 of that file, recorded when the graph was exported, proves the result
is the model that was tested.

The models folder is `$SEGNO_MODELS_DIR`, or `models/` beside the engine's environment: in the
app, `tools/engine/models/`; while developing, `engine/models/`. Each model has a folder of its
own in it.
"""

import contextlib
import hashlib
import json
import os
import shutil
import sys
import tempfile
import urllib.request
import zipfile
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from importlib import resources
from pathlib import Path
from typing import Any, cast

import numpy as np
from numpy.typing import NDArray

from segno_engine.audio.checkpoint import CheckpointError, read_checkpoint

_CHUNK = 1 << 20


@dataclass(frozen=True)
class Model:
    name: str
    """Its folder in the models folder, and the stem of its files."""
    licence: str
    """Its authors' licence, which goes wherever its weights go."""

    @property
    def graph(self) -> str:
        return f"{self.name}.onnx"

    @property
    def manifest(self) -> str:
        return f"{self.name}.json"


TRANSKUN = Model("transkun", "LICENSE-transkun.txt")
"""Piano transcription: the notes and pedals heard (ADR 0005)."""
BEAT_THIS = Model("beat_this", "LICENSE-beat-this.txt")
"""Beat tracking: the beats and downbeats of any music (ADR 0006)."""
MODELS = (TRANSKUN, BEAT_THIS)


class ModelError(Exception):
    """A model is not installed, or could not be."""


def models_dir() -> Path:
    configured = os.environ.get("SEGNO_MODELS_DIR")
    return Path(configured) if configured else Path(sys.prefix).parent / "models"


def manifest(model: Model) -> dict[str, Any]:
    """What the engine expects of `model`: where its weights come from, and where each goes."""
    text = resources.files("segno_engine.audio").joinpath(model.manifest).read_text("utf-8")
    return json.loads(text)


def installed(model: Model, folder: Path | None = None) -> Path | None:
    """The folder of `model`, if the one installed is the one this engine expects."""
    where = (folder or models_dir()) / model.name
    try:
        found = json.loads((where / model.manifest).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    expected = manifest(model)["weights"]
    weights = where / expected["file"]
    same = found.get("weights", {}).get("sha256") == expected["sha256"]
    if not same or not weights.is_file() or weights.stat().st_size != expected["size"]:
        return None
    return where


def install(
    models: Sequence[Model] = MODELS,
    folder: Path | None = None,
    files: Sequence[Path] = (),
    progress: Callable[[float], None] | None = None,
) -> list[Path]:
    """Installs `models` into `folder` (the models folder by default) and returns their
    folders. Their weights are downloaded, unless one of `files` is what would be (matched by
    its SHA-256). A model already there stays as it is."""
    root = folder or models_dir()
    report: Callable[[float], None] = progress or (lambda done: None)
    given = {_sha256_file(path): path for path in files}
    missing = [model for model in models if installed(model, root) is None]
    sizes = [int(manifest(model)["source"]["size"]) for model in missing]
    total = sum(sizes) or 1
    done = 0
    for model, size in zip(missing, sizes, strict=True):
        start = done / total

        def part(fraction: float, start: float = start, size: int = size) -> None:
            report(start + fraction * size / total)

        _install(model, root, given, part)
        done += size
    report(1.0)
    return [root / model.name for model in models]


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        while chunk := file.read(_CHUNK):
            digest.update(chunk)
    return digest.hexdigest()


def _install(
    model: Model, root: Path, given: dict[str, Path], report: Callable[[float], None]
) -> None:
    expected = manifest(model)
    source = expected["source"]
    path = given.get(source["sha256"])
    with tempfile.TemporaryDirectory(prefix=f"segno-{model.name}-") as dl_dir:
        if path is not None:
            source_path = path
            digest = _sha256_file(path)
        else:
            source_path = Path(dl_dir) / "download"
            digest = _download(source, source_path, report)
        if digest != source["sha256"]:
            raise ModelError(f"the downloaded {model.name} model does not match its SHA-256")
        weights = _weights(model, source_path, expected)

    root.mkdir(parents=True, exist_ok=True)
    target = root / model.name
    staging = Path(tempfile.mkdtemp(prefix=f".{model.name}-", dir=root))
    backup: Path | None = None
    try:
        with (staging / expected["weights"]["file"]).open("wb") as file:
            file.write(weights)
        package = resources.files("segno_engine.audio")
        for name in (model.graph, model.licence):
            (staging / name).write_bytes(package.joinpath(name).read_bytes())
        (staging / model.manifest).write_text(json.dumps(expected, indent=1), encoding="utf-8")
        if target.exists():
            backup = staging.with_name(f"{staging.name}.backup")
            target.rename(backup)
        try:
            staging.rename(target)
        except OSError:
            if backup is not None and backup.exists() and not target.exists():
                with contextlib.suppress(OSError):
                    backup.rename(target)
            raise
        if backup is not None and backup.exists():
            shutil.rmtree(backup, ignore_errors=True)
    finally:
        if staging.exists():
            shutil.rmtree(staging, ignore_errors=True)


def _download(source: dict[str, Any], destination: Path, report: Callable[[float], None]) -> str:
    size = int(source["size"])
    request = urllib.request.Request(source["url"], headers={"User-Agent": "segno-engine"})
    digest = hashlib.sha256()
    written = 0
    try:
        with (
            urllib.request.urlopen(request, timeout=60) as response,
            destination.open("wb") as file,
        ):
            while chunk := response.read(_CHUNK):
                written += len(chunk)
                if written > size:
                    raise ModelError(
                        f"the downloaded model exceeds its expected size ({size} bytes)"
                    )
                file.write(chunk)
                digest.update(chunk)
                report(0.9 * min(1.0, written / max(size, 1)))
    except OSError as error:
        raise ModelError(f"could not download the model: {error}") from error
    return digest.hexdigest()


def _weights(model: Model, source_path: Path, expected: dict[str, Any]) -> bytearray:
    """The bytes of `<name>.weights`, from the downloaded checkpoint (or the archive it is
    in)."""
    member = expected["source"].get("member")
    try:
        if member:
            with zipfile.ZipFile(source_path) as archive:
                raw_checkpoint = archive.read(member)
        else:
            raw_checkpoint = source_path.read_bytes()
        checkpoint = read_checkpoint(raw_checkpoint)
    except (KeyError, zipfile.BadZipFile, CheckpointError) as error:
        raise ModelError(f"the {model.name} model is not what was expected: {error}") from error
    state: object = checkpoint.get("state_dict")
    if not isinstance(state, dict):
        raise ModelError(f"the {model.name} checkpoint has no weights")
    arrays = cast(dict[str, object], state)
    spec = expected["weights"]
    blob = bytearray(spec["size"])
    for tensor in spec["tensors"]:
        found = arrays.get(tensor["name"])
        array = cast(NDArray[Any], found) if isinstance(found, np.ndarray) else None
        if array is None or list(array.shape) != tensor["shape"]:
            raise ModelError(f"the {model.name} checkpoint lacks {tensor['name']}")
        contiguous = np.ascontiguousarray(array, dtype="<f4")
        raw = memoryview(contiguous).cast("B")
        blob[tensor["offset"] : tensor["offset"] + len(raw)] = raw
    if hashlib.sha256(blob).hexdigest() != spec["sha256"]:
        raise ModelError(f"the {model.name} weights are not the ones the engine was tested with")
    return blob
