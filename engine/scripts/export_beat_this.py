"""Exports Beat This! to ONNX, without its weights, for the beat tracker (`segno_engine/audio/`,
ADR 0006).

Beat This! (Foscarin, Schlüter and Widmer, ISMIR 2024; code and weights under the MIT licence)
finds the beats and downbeats of any music from its log-mel spectrogram. Its authors publish
the weights as PyTorch Lightning checkpoints; the engine downloads `final0.ckpt` when the
models are installed, reads the weights without PyTorch and writes them into
`beat_this.weights` at the offsets this script records. ONNX Runtime then runs the graph
committed here (`beat_this.onnx`); the spectrogram in front and the peak picking after it are
NumPy code in `segno_engine/audio/beats.py`.

This script needs PyTorch and Beat This!, which the engine never installs. In a throwaway
environment:

    uv venv --python 3.13 export-env
    uv pip install --python export-env torch torchaudio --index-url https://download.pytorch.org/whl/cpu
    uv pip install --python export-env onnx onnxruntime numpy soxr
    uv pip install --python export-env --no-deps beat-this==1.1.0 einops rotary-embedding-torch
    export-env/Scripts/python engine/scripts/export_beat_this.py final0.ckpt

It writes `beat_this.onnx` and `beat_this.json` (where each weight goes, and the SHA-256 of the
whole file) into `engine/src/segno_engine/audio/`, and checks that ONNX Runtime gives what
PyTorch gives.
"""

import hashlib
import json
import os
import sys
import tempfile
import time
from importlib.metadata import version
from pathlib import Path

import numpy as np
import onnx  # type: ignore[import-not-found]
import onnxruntime as ort  # type: ignore[import-not-found]
import torch  # type: ignore[import-not-found]
from beat_this.inference import load_model  # type: ignore[import-not-found]

OUT = Path(__file__).resolve().parents[1] / "src" / "segno_engine" / "audio"
CHECKPOINT = {
    "url": "https://cloud.cp.jku.at/public.php/dav/files/7ik4RrBKTS273gp/final0.ckpt",
    "sha256": "8c328b45f59d8dd3dff219253ff6a8d6482be57d0133a29140e2febbf8eb8331",
    "size": 81058141,
}
# Beat This! reads 30 s at a time: 1500 frames of 20 ms.
FRAMES = 1500
ALIGN = 64


class Network(torch.nn.Module):
    """The model, from a chunk's spectrogram to the logits of a beat and of a downbeat at each
    frame. Named `model` like in the checkpoint, so its weights keep their names."""

    def __init__(self, model: torch.nn.Module) -> None:
        super().__init__()
        self.model = model

    def forward(self, spectrogram: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        found = self.model(spectrogram)
        return found["beat"], found["downbeat"]


def share_constants(graph: "onnx.GraphProto") -> None:
    """Every layer gets its own copy of the rotary embedding's angles when traced: one shared
    initializer per distinct large constant keeps the graph small."""
    shared: dict[bytes, str] = {}
    renamed: dict[str, str] = {}
    nodes = []
    for node in graph.node:
        value = next((a.t for a in node.attribute if a.name == "value"), None)
        if node.op_type != "Constant" or value is None or len(value.raw_data) < 4096:
            nodes.append(node)
            continue
        key = hashlib.sha256(str(list(value.dims)).encode() + value.raw_data).digest()
        if key not in shared:
            name = f"shared_constant_{len(shared)}"
            shared[key] = name
            tensor = graph.initializer.add()
            tensor.CopyFrom(value)
            tensor.name = name
        renamed[node.output[0]] = shared[key]
    del graph.node[:]
    for node in nodes:
        for index, name in enumerate(node.input):
            if name in renamed:
                node.input[index] = renamed[name]
        graph.node.append(node)


def main() -> None:
    path = Path(sys.argv[1])
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != CHECKPOINT["sha256"]:
        raise SystemExit(f"{path} is not Beat This!'s final0 checkpoint")
    state = torch.load(path, map_location="cpu", weights_only=True)["state_dict"]
    network = Network(load_model(str(path), "cpu")).eval()

    spectrogram = torch.rand(1, FRAMES, 128) * 4
    with torch.no_grad():
        expected = [output.numpy() for output in network(spectrogram)]

    with tempfile.TemporaryDirectory() as folder:
        exported = Path(folder) / "beat_this.onnx"
        with torch.no_grad():
            torch.onnx.export(
                network,
                (spectrogram,),
                str(exported),
                input_names=["spectrogram"],
                output_names=["beat", "downbeat"],
                opset_version=17,
                do_constant_folding=False,
                dynamo=False,
            )
        graph = onnx.load(str(exported))
    share_constants(graph.graph)

    # The checkpoint's weights go into beat_this.weights; what the graph computed from them
    # when it was traced (the rotary embedding's angles) stays in the graph.
    entries: list[dict[str, object]] = []
    blob = bytearray()
    kept = 0
    for tensor in graph.graph.initializer:
        if tensor.name not in state:
            kept += len(tensor.raw_data) or 4 * len(tensor.float_data)
            continue
        array = state[tensor.name].numpy()
        if array.dtype != np.float32:
            raise SystemExit(f"{tensor.name} is {array.dtype}, not float32")
        offset = -len(blob) % ALIGN + len(blob)
        blob += bytes(offset - len(blob))
        blob += np.ascontiguousarray(array, dtype="<f4").tobytes()
        entries.append({"name": tensor.name, "shape": list(array.shape), "offset": offset})
        tensor.ClearField("raw_data")
        tensor.ClearField("float_data")
        tensor.data_location = onnx.TensorProto.EXTERNAL
        del tensor.external_data[:]
        for key, value in (
            ("location", "beat_this.weights"),
            ("offset", str(offset)),
            ("length", str(array.size * 4)),
        ):
            entry = tensor.external_data.add()
            entry.key, entry.value = key, value

    OUT.mkdir(parents=True, exist_ok=True)
    onnx.save_model(graph, str(OUT / "beat_this.onnx"))
    manifest = {
        "model": "Beat This! final0 (Foscarin, Schlüter and Widmer; MIT licence)",
        "exported_with": {"torch": version("torch"), "onnx": version("onnx")},
        "source": CHECKPOINT,
        "weights": {
            "file": "beat_this.weights",
            "size": len(blob),
            "sha256": hashlib.sha256(blob).hexdigest(),
            "tensors": entries,
        },
        "frames": FRAMES,
    }
    text = json.dumps(manifest, indent=1, ensure_ascii=False) + "\n"
    (OUT / "beat_this.json").write_text(text, encoding="utf-8", newline="\n")

    # ONNX Runtime with the weights in place gives what PyTorch gives.
    with tempfile.TemporaryDirectory() as folder:
        (Path(folder) / "beat_this.weights").write_bytes(blob)
        (Path(folder) / "beat_this.onnx").write_bytes((OUT / "beat_this.onnx").read_bytes())
        session = ort.InferenceSession(str(Path(folder) / "beat_this.onnx"))
        started = time.perf_counter()
        found = session.run(None, {"spectrogram": spectrogram.numpy()})
        took = time.perf_counter() - started
        del session
    difference = max(float(np.abs(a - b).max()) for a, b in zip(found, expected, strict=True))
    print(
        f"beat_this.onnx: {os.path.getsize(OUT / 'beat_this.onnx')} bytes ({kept} of them"
        f" computed weights); weights {len(blob)} bytes; a chunk in {took:.2f} s; largest"
        f" difference {difference:.5f}"
    )
    if difference > 1e-3:
        raise SystemExit("ONNX Runtime disagrees with PyTorch")


if __name__ == "__main__":
    main()
