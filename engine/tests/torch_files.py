"""Checkpoints in PyTorch's zip format, written without PyTorch, for the tests."""

import io
import pickle
import sys
import types
import zipfile
from collections import OrderedDict
from typing import Any

import numpy as np
from numpy.typing import NDArray


class _Storage:
    def __init__(self, key: str, data: NDArray[np.float32]) -> None:
        self.key = key
        self.data = data


class _Tensor:
    """Pickles as PyTorch pickles a tensor: a call to `_rebuild_tensor_v2` on its storage."""

    def __init__(
        self, storage: _Storage, offset: int, size: tuple[int, ...], stride: tuple[int, ...]
    ):
        # Not `OrderedDict[str, Any]()`: that instance would remember its alias, and pickle it.
        hooks: OrderedDict[str, Any] = OrderedDict()
        self.args = (storage, offset, size, stride, False, hooks)

    def __reduce__(self) -> tuple[Any, ...]:
        return (_FAKE.rebuild, self.args)


class _Fake:
    """Stand-ins for `torch._utils._rebuild_tensor_v2` and `torch.FloatStorage`, registered as
    modules only while pickling, so the pickle names them as PyTorch would."""

    def __init__(self) -> None:
        self.torch = types.ModuleType("torch")
        self.utils = types.ModuleType("torch._utils")

        def _rebuild_tensor_v2(*args: Any) -> None:
            raise AssertionError("only pickled")

        _rebuild_tensor_v2.__module__ = "torch._utils"
        _rebuild_tensor_v2.__qualname__ = "_rebuild_tensor_v2"
        self.utils._rebuild_tensor_v2 = _rebuild_tensor_v2  # type: ignore[attr-defined]
        self.rebuild = _rebuild_tensor_v2
        storage = type("FloatStorage", (), {"__module__": "torch"})
        self.torch.FloatStorage = storage  # type: ignore[attr-defined]
        self.storage = storage


_FAKE = _Fake()


def checkpoint_bytes(objects: dict[str, Any], name: str = "archive") -> bytes:
    """A checkpoint holding `objects`, where NumPy float32 arrays stand for tensors (a
    transposed array keeps its strides, as a transposed tensor would)."""
    storages: dict[str, NDArray[np.float32]] = {}

    def tensor(array: NDArray[np.float32]) -> _Tensor:
        key = str(len(storages))
        if array.flags.c_contiguous:
            flat = array.reshape(-1)
        elif array.flags.f_contiguous:  # A transposed tensor: its storage in the other order.
            flat = array.ravel(order="F")
        else:
            array = np.ascontiguousarray(array)
            flat = array.reshape(-1)
        storages[key] = flat
        stride = tuple(step // array.itemsize for step in array.strides)
        return _Tensor(_Storage(key, flat), 0, array.shape, stride)

    def convert(value: Any) -> Any:
        if isinstance(value, np.ndarray):
            return tensor(value.astype(np.float32, order="K"))  # type: ignore[arg-type]
        if isinstance(value, dict):
            return OrderedDict((key, convert(item)) for key, item in value.items())  # type: ignore[union-attr]
        return value

    class Pickler(pickle.Pickler):
        def persistent_id(self, obj: Any) -> Any:
            if isinstance(obj, _Storage):
                return ("storage", _FAKE.storage, obj.key, "cpu", obj.data.size)
            return None

    converted = convert(objects)
    saved = {name: sys.modules.get(name) for name in ("torch", "torch._utils")}
    sys.modules["torch"], sys.modules["torch._utils"] = _FAKE.torch, _FAKE.utils
    try:
        buffer = io.BytesIO()
        Pickler(buffer, protocol=2).dump(converted)
    finally:
        for module, previous in saved.items():
            if previous is None:
                sys.modules.pop(module, None)
            else:
                sys.modules[module] = previous

    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as archive:
        archive.writestr(f"{name}/data.pkl", buffer.getvalue())
        archive.writestr(f"{name}/byteorder", "little")
        for key, data in storages.items():
            archive.writestr(f"{name}/data/{key}", data.astype("<f4").tobytes())
        archive.writestr(f"{name}/version", "3\n")
    return out.getvalue()
