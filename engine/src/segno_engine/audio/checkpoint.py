"""Reads the tensors of a PyTorch checkpoint (the zip format `torch.save` writes) into NumPy
arrays, without PyTorch.

Such a file is a zip archive: `<name>/data.pkl` pickles the objects, with each tensor's storage
replaced by a reference to a raw file `<name>/data/<key>`. Unpickling only allows the few
classes a dictionary of tensors needs, so nothing else in the file can run.
"""

import io
import pickle
import zipfile
from collections import OrderedDict
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import numpy as np
from numpy.typing import NDArray

# Storage classes of the tensors the reader understands, by their dtype.
_STORAGES = {
    "FloatStorage": np.dtype("<f4"),
    "DoubleStorage": np.dtype("<f8"),
    "HalfStorage": np.dtype("<f2"),
    "LongStorage": np.dtype("<i8"),
    "IntStorage": np.dtype("<i4"),
    "ShortStorage": np.dtype("<i2"),
    "CharStorage": np.dtype("i1"),
    "ByteStorage": np.dtype("u1"),
    "BoolStorage": np.dtype("?"),
}


class CheckpointError(Exception):
    """The file is not a checkpoint this reader understands."""


@dataclass(frozen=True)
class _Storage:
    dtype: np.dtype[Any]


@dataclass(frozen=True)
class _StorageRef:
    key: str
    dtype: np.dtype[Any]


def read_checkpoint(data: bytes) -> dict[str, Any]:
    """The objects in a checkpoint's bytes, its tensors as NumPy arrays."""
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as error:
        raise CheckpointError("not a PyTorch checkpoint in zip format") from error
    with archive:
        pickles = [name for name in archive.namelist() if name.endswith("/data.pkl")]
        if len(pickles) != 1:
            raise CheckpointError("the checkpoint has no data.pkl")
        root = pickles[0].removesuffix("data.pkl")
        byteorder = root + "byteorder"
        if byteorder in archive.namelist() and archive.read(byteorder).strip() != b"little":
            raise CheckpointError("the checkpoint is not little-endian")

        def storage(reference: _StorageRef) -> NDArray[Any]:
            raw = archive.read(f"{root}data/{reference.key}")
            return np.frombuffer(raw, dtype=reference.dtype)

        result = _Unpickler(io.BytesIO(archive.read(pickles[0])), storage).load()
    if not isinstance(result, dict):
        raise CheckpointError("the checkpoint does not hold a dictionary")
    return result  # type: ignore[return-value]


def _rebuild_parameter(tensor: NDArray[Any], *_: Any) -> NDArray[Any]:
    """A parameter is its tensor (and whether it needs a gradient, which does not matter)."""
    return tensor


class _Unpickler(pickle.Unpickler):
    def __init__(self, file: io.BytesIO, storage: Callable[[_StorageRef], NDArray[Any]]) -> None:
        super().__init__(file)
        self._storage = storage

    def find_class(self, module: str, name: str) -> Any:
        if (module, name) == ("collections", "OrderedDict"):
            return OrderedDict
        if (module, name) == ("torch._utils", "_rebuild_tensor_v2"):
            return self._rebuild_tensor
        if (module, name) == ("torch._utils", "_rebuild_parameter"):
            return _rebuild_parameter
        if module == "torch" and name in _STORAGES:
            return _Storage(_STORAGES[name])
        raise CheckpointError(f"the checkpoint holds {module}.{name}, which is not allowed")

    def persistent_load(self, pid: Any) -> _StorageRef:
        match pid:
            case ("storage", _Storage(dtype=dtype), str(key), _location, _size):
                return _StorageRef(key, dtype)
            case _:
                raise CheckpointError(f"unknown reference in the checkpoint: {pid!r}")

    def _rebuild_tensor(
        self,
        reference: _StorageRef,
        offset: int,
        size: tuple[int, ...],
        stride: tuple[int, ...],
        *_: Any,
    ) -> NDArray[Any]:
        if offset < 0:
            raise CheckpointError("a tensor has a negative offset")
        if len(size) != len(stride):
            raise CheckpointError("a tensor's size and stride do not match")
        if any(length < 0 for length in size):
            raise CheckpointError("a tensor has a negative dimension")
        if any(step < 0 for step in stride):
            raise CheckpointError("a tensor has a negative stride")
        flat = self._storage(reference)
        itemsize = flat.dtype.itemsize
        if not size:
            if offset >= flat.size:
                raise CheckpointError("a tensor reaches past its storage")
            return flat[offset : offset + 1].reshape(()).copy()
        if any(length == 0 for length in size):
            if offset > flat.size:
                raise CheckpointError("a tensor reaches past its storage")
            return np.empty(size, dtype=flat.dtype)
        end = (
            offset + 1 + sum((length - 1) * step for length, step in zip(size, stride, strict=True))
        )
        if end > flat.size:
            raise CheckpointError("a tensor reaches past its storage")
        view = np.lib.stride_tricks.as_strided(
            flat[offset:],
            shape=size,
            strides=tuple(step * itemsize for step in stride),
            writeable=False,
        )
        return np.ascontiguousarray(view)
