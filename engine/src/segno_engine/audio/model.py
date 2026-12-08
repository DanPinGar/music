"""Where the audio model lives, and installing it there.

The graph of the network (`transkun.onnx`) comes with the engine; its weights come from
Transkun's wheel on PyPI (MIT licence), downloaded once and checked against its SHA-256. They
are read from the PyTorch checkpoint inside it and written into `transkun.weights` where the
graph expects them; the SHA-256 of that file, recorded when the graph was exported, proves the
result is the model that was tested (ADR 0005).

The models folder is `$SEGNO_MODELS_DIR`, or `models/` beside the engine's environment: in the
app, `tools/engine/models/`; while developing, `engine/models/`.
"""

import hashlib
import io
import json
import os
import shutil
import sys
import tempfile
import urllib.request
import zipfile
from collections.abc import Callable
from importlib import resources
from pathlib import Path
from typing import Any, cast

import numpy as np
from numpy.typing import NDArray

from segno_engine.audio.checkpoint import CheckpointError, read_checkpoint

NAME = "transkun"
GRAPH = "transkun.onnx"
MANIFEST = "transkun.json"
# Transkun's MIT licence, which goes wherever its weights go.
LICENCE = "LICENSE-transkun.txt"
_CHUNK = 1 << 20


class ModelError(Exception):
    """The model is not installed, or could not be."""


def models_dir() -> Path:
    configured = os.environ.get("SEGNO_MODELS_DIR")
    return Path(configured) if configured else Path(sys.prefix).parent / "models"


def manifest() -> dict[str, Any]:
    """What the engine expects of the model: the wheel, and where each weight goes."""
    text = resources.files("segno_engine.audio").joinpath(MANIFEST).read_text("utf-8")
    return json.loads(text)


def installed(folder: Path | None = None) -> Path | None:
    """The folder of the installed model, if it is the one this engine expects."""
    where = (folder or models_dir()) / NAME
    try:
        found = json.loads((where / MANIFEST).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    expected = manifest()
    weights = where / expected["weights"]["file"]
    same = found.get("weights", {}).get("sha256") == expected["weights"]["sha256"]
    if not same or not weights.is_file() or weights.stat().st_size != expected["weights"]["size"]:
        return None
    return where


def install(
    folder: Path | None = None,
    wheel: Path | None = None,
    progress: Callable[[float], None] | None = None,
) -> Path:
    """Installs the model into `folder` (the models folder by default), downloading the wheel
    unless given; returns the model's folder. Nothing changes if it is already there."""
    root = folder or models_dir()
    if (done := installed(root)) is not None:
        return done
    expected = manifest()
    report: Callable[[float], None] = progress or (lambda done: None)
    data = wheel.read_bytes() if wheel else _download(expected["wheel"], report)
    if hashlib.sha256(data).hexdigest() != expected["wheel"]["sha256"]:
        raise ModelError("the downloaded model does not match its SHA-256")
    weights = _weights(data, expected)

    root.mkdir(parents=True, exist_ok=True)
    target = root / NAME
    staging = Path(tempfile.mkdtemp(prefix=f".{NAME}-", dir=root))
    try:
        (staging / expected["weights"]["file"]).write_bytes(weights)
        package = resources.files("segno_engine.audio")
        for name in (GRAPH, LICENCE):
            (staging / name).write_bytes(package.joinpath(name).read_bytes())
        (staging / MANIFEST).write_text(json.dumps(expected, indent=1), encoding="utf-8")
        if target.exists():
            shutil.rmtree(target)
        staging.rename(target)
    finally:
        if staging.exists():
            shutil.rmtree(staging, ignore_errors=True)
    report(1.0)
    return target


def _download(wheel: dict[str, Any], report: Callable[[float], None]) -> bytes:
    size = int(wheel["size"])
    request = urllib.request.Request(wheel["url"], headers={"User-Agent": "segno-engine"})
    buffer = io.BytesIO()
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            while chunk := response.read(_CHUNK):
                buffer.write(chunk)
                report(0.9 * min(1.0, buffer.tell() / size))
    except OSError as error:
        raise ModelError(f"could not download the model: {error}") from error
    return buffer.getvalue()


def _weights(wheel: bytes, expected: dict[str, Any]) -> bytes:
    """The bytes of `transkun.weights`, from the wheel's checkpoint."""
    try:
        with zipfile.ZipFile(io.BytesIO(wheel)) as archive:
            checkpoint = read_checkpoint(archive.read(expected["wheel"]["checkpoint"]))
    except (KeyError, zipfile.BadZipFile, CheckpointError) as error:
        raise ModelError(f"the model's wheel is not what was expected: {error}") from error
    state: object = checkpoint.get("state_dict")
    if not isinstance(state, dict):
        raise ModelError("the model's checkpoint has no weights")
    arrays = cast(dict[str, object], state)
    spec = expected["weights"]
    blob = bytearray(spec["size"])
    for tensor in spec["tensors"]:
        found = arrays.get(tensor["name"])
        array = cast(NDArray[Any], found) if isinstance(found, np.ndarray) else None
        if array is None or list(array.shape) != tensor["shape"]:
            raise ModelError(f"the model's checkpoint lacks {tensor['name']}")
        data = np.ascontiguousarray(array, dtype="<f4").tobytes()
        blob[tensor["offset"] : tensor["offset"] + len(data)] = data
    if hashlib.sha256(blob).hexdigest() != spec["sha256"]:
        raise ModelError("the model's weights are not the ones the engine was tested with")
    return bytes(blob)
