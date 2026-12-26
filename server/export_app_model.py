"""
Writes the served model in the form the app runs itself (src/lib/onDeviceModel/).
Run after training, and after editing engine.js:
  python server/export_app_model.py

  model.json         layers and 16-bit weights, with batch norm folded into them
  engineSource.json  engine.js as text, for the WebView used on phones
  sample.json        coloured squares and what PyTorch makes of them, for the tests
"""

from __future__ import annotations

import base64
import json
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
from torch.nn.utils.fusion import fuse_conv_bn_eval
from torchvision import models
from torchvision.models.mobilenetv2 import InvertedResidual

MODELS_DIR = Path(__file__).resolve().parent / "models"
APP_DIR = Path(__file__).resolve().parent.parent / "src" / "lib" / "onDeviceModel"
SAMPLE_SEED = 7


class Weights:
    """Collects tensors into one array and hands out their positions."""

    def __init__(self) -> None:
        self.parts: list[np.ndarray] = []
        self.size = 0

    def add(self, tensor: torch.Tensor) -> int:
        start = self.size
        self.parts.append(tensor.detach().numpy().astype("<f2").ravel())
        self.size += tensor.numel()
        return start

    def to_base64(self) -> str:
        return base64.b64encode(np.concatenate(self.parts).tobytes()).decode()


def fold_batch_norm(convolution: nn.Conv2d, norm: nn.BatchNorm2d) -> None:
    """Moves the batch norm into the convolution, rounds both to 16 bits as
    exported, and leaves a batch norm that does nothing."""
    fused = fuse_conv_bn_eval(convolution, norm)
    convolution.weight = nn.Parameter(fused.weight.half().float())
    convolution.bias = nn.Parameter(fused.bias.half().float())
    norm.reset_parameters()
    norm.eps = 0.0


def convolution_layers(block: nn.Module, weights: Weights) -> list[dict]:
    """The block's convolutions in order, each with its batch norm folded in.
    Changes the block."""
    leaves = [module for module in block.modules() if not list(module.children())]
    layers = []
    for index, module in enumerate(leaves):
        if not isinstance(module, nn.Conv2d):
            continue
        fold_batch_norm(module, leaves[index + 1])
        layers.append(
            {
                "kernel": module.kernel_size[0],
                "stride": module.stride[0],
                "in": module.in_channels,
                "out": module.out_channels,
                "depthwise": module.groups > 1,
                "clamp": index + 2 < len(leaves) and isinstance(leaves[index + 2], nn.ReLU6),
                "weight": weights.add(module.weight),
                "bias": weights.add(module.bias),
            }
        )
    if isinstance(block, InvertedResidual) and block.use_res_connect:
        layers[0]["startsResidual"] = True
        layers[-1]["endsResidual"] = True
    return layers


def sample(model: nn.Module) -> dict:
    """Smooth random colours, so a wrong stride, border or channel order shows."""
    generator = torch.Generator().manual_seed(SAMPLE_SEED)
    coarse = torch.randint(0, 256, (7, 7, 3), generator=generator, dtype=torch.uint8)
    pixels = coarse.repeat_interleave(32, 0).repeat_interleave(32, 1).permute(2, 0, 1)[None].float() / 255
    mean, std = torch.tensor([0.485, 0.456, 0.406]), torch.tensor([0.229, 0.224, 0.225])
    normalized = (pixels - mean.view(1, 3, 1, 1)) / std.view(1, 3, 1, 1)
    with torch.inference_mode():
        scores = (model(normalized) + model(normalized.flip(3))) / 2
    return {"colors": coarse.flatten().tolist(), "probabilities": scores.softmax(1)[0].tolist()}


def main() -> None:
    classes = json.loads((MODELS_DIR / "class_names.json").read_text(encoding="utf-8"))
    model = models.mobilenet_v2(weights=None)
    model.classifier[1] = nn.Linear(model.classifier[1].in_features, len(classes))
    model.load_state_dict(torch.load(MODELS_DIR / "trash_classifier.pth", map_location="cpu", weights_only=True))
    model.eval()

    weights = Weights()
    layers = [layer for block in model.features for layer in convolution_layers(block, weights)]
    head = model.classifier[1]
    exported = {
        "classes": classes,
        "layers": layers,
        "output": {
            "in": head.in_features,
            "out": head.out_features,
            "weight": weights.add(head.weight),
            "bias": weights.add(head.bias),
        },
        "weights": weights.to_base64(),
    }
    source = (APP_DIR / "engine.js").read_text(encoding="utf-8").replace("\nexport ", "\n")
    (APP_DIR / "model.json").write_text(json.dumps(exported), encoding="utf-8")
    (APP_DIR / "engineSource.json").write_text(json.dumps(source) + "\n", encoding="utf-8")
    (APP_DIR / "sample.json").write_text(json.dumps(sample(model)) + "\n", encoding="utf-8")
    print(f"{len(layers)} convolutions, {weights.size:,} weights, written to {APP_DIR}")


if __name__ == "__main__":
    main()
