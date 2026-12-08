import io
import pickle
import zipfile

import numpy as np
import pytest
from torch_files import checkpoint_bytes

from segno_engine.audio.checkpoint import CheckpointError, read_checkpoint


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
