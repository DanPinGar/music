# pyright: reportPrivateUsage=false
import io
import pickle
import sys
import zipfile
from typing import Any

import numpy as np
import pytest
from torch_files import _FAKE, _Storage, _Tensor, checkpoint_bytes

from segno_engine.audio.checkpoint import CheckpointError, read_checkpoint


def _raw_tensor_checkpoint(
    storage_data: np.ndarray,
    offset: int,
    size: tuple[int, ...],
    stride: tuple[int, ...],
) -> bytes:
    """Builds a checkpoint with arbitrary (possibly malicious) tensor metadata."""
    storage = _Storage("0", storage_data.astype(np.float32))
    tensor = _Tensor(storage, offset, size, stride)

    class Pickler(pickle.Pickler):
        def persistent_id(self, obj: Any) -> Any:
            if isinstance(obj, _Storage):
                return ("storage", _FAKE.storage, obj.key, "cpu", obj.data.size)
            return None

    saved = {name: sys.modules.get(name) for name in ("torch", "torch._utils")}
    sys.modules["torch"], sys.modules["torch._utils"] = _FAKE.torch, _FAKE.utils
    try:
        buffer = io.BytesIO()
        Pickler(buffer, protocol=2).dump({"t": tensor})
    finally:
        for module, previous in saved.items():
            if previous is None:
                sys.modules.pop(module, None)
            else:
                sys.modules[module] = previous

    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as archive:
        archive.writestr("archive/data.pkl", buffer.getvalue())
        archive.writestr("archive/byteorder", "little")
        archive.writestr("archive/data/0", storage.data.astype("<f4").tobytes())
    return out.getvalue()


def test_reads_tensors_as_arrays_with_their_layout() -> None:
    weight = np.arange(12, dtype=np.float32).reshape(3, 4)
    data = checkpoint_bytes(
        {"state_dict": {"w": weight, "wt": weight.T, "b": np.array([0.5, -1.0])}, "epoch": 3}
    )
    found = read_checkpoint(data)
    assert found["epoch"] == 3
    state = found["state_dict"]
    np.testing.assert_array_equal(state["w"], weight)
    np.testing.assert_array_equal(state["wt"], weight.T)
    np.testing.assert_array_equal(state["b"], np.array([0.5, -1.0], np.float32))
    assert state["wt"].flags.c_contiguous
    assert state["b"].dtype == np.float32


def test_refuses_what_is_not_a_checkpoint() -> None:
    with pytest.raises(CheckpointError, match="zip"):
        read_checkpoint(b"not a zip")
    empty = io.BytesIO()
    with zipfile.ZipFile(empty, "w") as archive:
        archive.writestr("other.txt", "")
    with pytest.raises(CheckpointError, match=r"data\.pkl"):
        read_checkpoint(empty.getvalue())


def test_refuses_to_run_anything_else_in_the_pickle() -> None:
    class Evil:
        def __reduce__(self) -> tuple[object, ...]:
            return (print, ("ran",))

    archive_bytes = io.BytesIO()
    with zipfile.ZipFile(archive_bytes, "w") as archive:
        archive.writestr("archive/data.pkl", pickle.dumps({"x": Evil()}, protocol=2))
    with pytest.raises(CheckpointError, match="print"):
        read_checkpoint(archive_bytes.getvalue())


@pytest.mark.parametrize(
    ("storage_len", "offset", "size", "stride"),
    [
        pytest.param(4, -1, (2,), (1,), id="negative offset"),
        pytest.param(4, 0, (2, -1), (1, 1), id="negative dimension"),
        pytest.param(4, 0, (2, 2), (2, -1), id="negative stride"),
        pytest.param(4, 0, (2, 2), (1,), id="size stride length mismatch"),
        pytest.param(4, 4, (), (), id="0-d offset out of bounds"),
        pytest.param(0, 0, (), (), id="0-d empty storage"),
        pytest.param(4, 5, (0, 3), (100, 1), id="zero-length dim with offset past storage"),
        pytest.param(4, -1, (0, 3), (3, 1), id="zero-length dim with negative offset"),
    ],
)
def test_refuses_invalid_tensor_metadata(
    storage_len: int, offset: int, size: tuple[int, ...], stride: tuple[int, ...]
) -> None:
    data = _raw_tensor_checkpoint(np.arange(storage_len, dtype=np.float32), offset, size, stride)
    with pytest.raises(CheckpointError):
        read_checkpoint(data)


def test_reads_valid_zero_dim_and_zero_length_tensors() -> None:
    scalar_data = _raw_tensor_checkpoint(np.array([1.0, 2.5, 3.0], np.float32), 1, (), ())
    scalar = read_checkpoint(scalar_data)["t"]
    assert scalar.shape == ()
    assert float(scalar) == pytest.approx(2.5)

    empty_data = _raw_tensor_checkpoint(np.array([], np.float32), 0, (0, 4), (4, 1))
    empty = read_checkpoint(empty_data)["t"]
    assert empty.shape == (0, 4)
    assert empty.dtype == np.float32
