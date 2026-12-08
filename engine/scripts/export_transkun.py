"""Exports the graph of Transkun's backbone to ONNX, without its weights, for the audio model
(`segno_engine/audio/`, ADR 0005).

Transkun (Yujia Yan, MIT licence) is a piano transcription model in PyTorch; its weights ship in
its wheel on PyPI. The engine downloads that wheel when the model is installed, reads the
weights without PyTorch and writes them into `transkun.weights` at the offsets this script
records; ONNX Runtime then runs the graph committed here (`transkun.onnx`, which refers to
that file for every weight). The rest (the spectrum in front, the scores of the intervals, the
decoding and the velocity and timing heads) is NumPy code in `segno_engine/audio/transkun.py`.

This script needs PyTorch and Transkun, which the engine never installs. In a throwaway
environment (transkun's `ncls` dependency needs a C compiler and is only used for training):

    uv venv --python 3.13 export-env
    uv pip install --python export-env torch --index-url https://download.pytorch.org/whl/cpu
    uv pip install --python export-env onnx onnxruntime moduleconf numpy
    uv pip install --python export-env --no-deps transkun==2.0.1
    export-env/Scripts/python engine/scripts/export_transkun.py

It writes `transkun.onnx` and `transkun.json` (where each weight goes, and the SHA-256 of the
whole file) into `engine/src/segno_engine/audio/`, and checks that ONNX Runtime gives what
PyTorch gives.
"""

import hashlib
import json
import os
import tempfile
import time
from importlib.metadata import version
from pathlib import Path

import moduleconf  # type: ignore[import-not-found]
import numpy as np
import onnx  # type: ignore[import-not-found]
import onnxruntime as ort  # type: ignore[import-not-found]
import torch  # type: ignore[import-not-found]
import transkun  # type: ignore[import-not-found]

OUT = Path(__file__).resolve().parents[1] / "src" / "segno_engine" / "audio"
WHEEL = {
    "url": "https://files.pythonhosted.org/packages/a2/1f/1e04ac0f04583d593ecca935270401404ad45e88c9db7b249b67bde20a1b/transkun-2.0.1-py3-none-any.whl",
    "sha256": "7d7f5bf88b0d21f7da0415b089cff3bcbcbdda04e1a3c9719964947942c859fe",
    "size": 50758783,
    "checkpoint": "transkun/pretrained/2.0.pt",
}
# Frames in a segment of 16 s at 44.1 kHz, hop 1024 (Transkun's own segmenting).
FRAMES = 691
# Weights the NumPy code reads (the rest are the graph's).
NUMPY_WEIGHTS = (
    "framewiseFeatureExtractor.freq2mels",
    "framewiseFeatureExtractor.spectrogramExtractor.win",
    "framewiseFeatureExtractor.spectrogramExtractor.winGen.sigma",
    "framewiseFeatureExtractor.spectrogramExtractor.winGen.center",
    "scorer.map.0.weight",
    "scorer.map.0.bias",
    "velocityPredictor.0.weight",
    "velocityPredictor.0.bias",
    "velocityPredictor.3.weight",
    "velocityPredictor.3.bias",
    "refinedOFPredictor.0.weight",
    "refinedOFPredictor.0.bias",
    "refinedOFPredictor.3.weight",
    "refinedOFPredictor.3.bias",
)
ALIGN = 64


class Backbone(torch.nn.Module):
    """The model's backbone, from the log-mel features of a segment to a vector for each pitch
    (and the two pedals) at each frame. Attribute names keep the checkpoint's."""

    def __init__(self, model: torch.nn.Module) -> None:
        super().__init__()
        self.backbone = model.backbone
        self.symbols = [float(symbol) for symbol in model.targetMIDIPitch]

    def forward(self, features: torch.Tensor) -> torch.Tensor:
        indices = torch.tensor(self.symbols, dtype=torch.float32)
        return self.backbone(features, outputIndices=indices)


def main() -> None:
    package = Path(transkun.__file__).parent
    manager = moduleconf.parseFromFile(str(package / "pretrained" / "2.0.conf"))
    model = manager["Model"].module.TransKun(conf=manager["Model"].config)
    state = torch.load(package / "pretrained" / "2.0.pt", map_location="cpu")["state_dict"]
    model.load_state_dict(state, strict=False)
    model.eval()
    model.backbone.useGradientCheckpoint = False
    backbone = Backbone(model).eval()

    features = torch.randn(1, FRAMES, model.framewiseFeatureExtractor.outputDim, 6)
    with torch.no_grad():
        expected = backbone(features).numpy()

    with tempfile.TemporaryDirectory() as folder:
        exported = Path(folder) / "transkun.onnx"
        with torch.no_grad():
            torch.onnx.export(
                backbone,
                (features,),
                str(exported),
                input_names=["features"],
                output_names=["context"],
                opset_version=17,
                do_constant_folding=False,
                dynamo=False,
            )
        graph = onnx.load(str(exported))

    # Every weight goes into transkun.weights, the graph's first, then the NumPy code's.
    entries: list[dict[str, object]] = []
    blob = bytearray()

    def place(name: str, array: np.ndarray) -> int:
        nonlocal blob
        offset = -len(blob) % ALIGN + len(blob)
        blob += bytes(offset - len(blob))
        data = np.ascontiguousarray(array, dtype="<f4").tobytes()
        blob += data
        entries.append({"name": name, "shape": list(array.shape), "offset": offset})
        return offset

    for tensor in graph.graph.initializer:
        if tensor.name not in state:
            raise SystemExit(f"{tensor.name} is not a weight of the checkpoint")
        array = state[tensor.name].numpy()
        offset = place(tensor.name, array)
        length = array.size * 4
        tensor.ClearField("raw_data")
        tensor.ClearField("float_data")
        tensor.data_location = onnx.TensorProto.EXTERNAL
        del tensor.external_data[:]
        for key, value in (
            ("location", "transkun.weights"),
            ("offset", str(offset)),
            ("length", str(length)),
        ):
            entry = tensor.external_data.add()
            entry.key, entry.value = key, value
    for name in NUMPY_WEIGHTS:
        place(name, state[name].numpy())

    OUT.mkdir(parents=True, exist_ok=True)
    onnx.save_model(graph, str(OUT / "transkun.onnx"))
    manifest = {
        "model": "Transkun 2.0 (Yujia Yan, MIT licence)",
        "exported_with": {"torch": version("torch"), "onnx": version("onnx")},
        "wheel": WHEEL,
        "weights": {
            "file": "transkun.weights",
            "size": len(blob),
            "sha256": hashlib.sha256(blob).hexdigest(),
            "tensors": entries,
        },
        "frames": FRAMES,
        "symbols": [int(symbol) for symbol in model.targetMIDIPitch],
    }
    text = json.dumps(manifest, indent=1) + "\n"
    (OUT / "transkun.json").write_text(text, encoding="utf-8", newline="\n")

    # ONNX Runtime with the weights in place gives what PyTorch gives.
    with tempfile.TemporaryDirectory() as folder:
        (Path(folder) / "transkun.weights").write_bytes(blob)
        (Path(folder) / "transkun.onnx").write_bytes((OUT / "transkun.onnx").read_bytes())
        session = ort.InferenceSession(str(Path(folder) / "transkun.onnx"))
        started = time.perf_counter()
        (context,) = session.run(None, {"features": features.numpy()})
        took = time.perf_counter() - started
        del session
    difference = float(np.abs(context - expected).max())
    scale = float(np.abs(expected).max())
    print(
        f"transkun.onnx: {os.path.getsize(OUT / 'transkun.onnx')} bytes; weights {len(blob)} bytes;"
        f" a segment in {took:.2f} s; largest difference {difference:.4f} (of {scale:.1f})"
    )
    if difference > 1e-3 * scale:
        raise SystemExit("ONNX Runtime disagrees with PyTorch")


if __name__ == "__main__":
    main()
