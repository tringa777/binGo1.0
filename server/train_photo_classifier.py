"""
Trains and evaluates the 9-class MobileNetV2 that classifier_api.py serves, on
the datasets built by build_openimages_dataset.py and build_waste_photos_dataset.py.

Run (see DATASET.md for where the starting checkpoint comes from):
  python server/train_photo_classifier.py --start-checkpoint /tmp/six_class.pth

Writes to --output (default server/models, replacing the served model):
  trash_classifier.pth    the epoch with the best validation recall, averaged
                          over the photo sources
  class_names.json        class order of the output layer
  training_config.json    data, hyperparameters and per-epoch history
  evaluation_report.json  results on the test split, which plays no part in
                          training or in choosing the epoch
"""

from __future__ import annotations

import argparse
import json
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import NamedTuple

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from PIL import Image
from sklearn.metrics import confusion_matrix, precision_recall_fscore_support
from torchvision import models
from torchvision.transforms import v2 as transforms

SERVER_DIR = Path(__file__).resolve().parent

# The first six are the starting checkpoint's classes, in its order.
CLASS_NAMES = ["cardboard", "glass", "metal", "paper", "plastic", "trash", "organic", "textile", "ewaste"]
START_CLASSES = CLASS_NAMES[:6]

IMAGENET_MEAN = [0.485, 0.456, 0.406]
IMAGENET_STD = [0.229, 0.224, 0.225]

SEED = 42
EPOCHS = 8
BATCH_SIZE = 48
AUGMENT_GROUP = 8  # images that share one random augmentation
LOADED_SIZE = 240  # images are held in memory at this size
INPUT_SIZE = 224
FROZEN_BLOCKS = 4  # first blocks of model.features
FEATURES_LR = 4e-4
HEAD_LR = 3e-3
WARMUP_FRACTION = 0.15
WEIGHT_DECAY = 0.02
LABEL_SMOOTHING = 0.08

DEFAULT_SOURCE = "openimages"  # for manifest entries that name no source


class Split(NamedTuple):
    images: torch.Tensor  # uint8
    labels: torch.Tensor  # class indices
    sources: np.ndarray  # name of the dataset each photo comes from


def read_manifests(datasets: list[Path]) -> dict[str, list[dict]]:
    """The entries of all datasets together, with absolute paths."""
    merged: dict[str, list[dict]] = {"train": [], "val": [], "test": []}
    for dataset in datasets:
        manifest = json.loads((dataset / "manifest.json").read_text(encoding="utf-8"))
        for name, entries in merged.items():
            for entry in manifest[name]:
                source = entry.get("source", DEFAULT_SOURCE)
                entries.append({**entry, "path": dataset / entry["path"], "source": source})
    return merged


def load_split(entries: list[dict]) -> Split:
    def load(entry: dict) -> np.ndarray:
        with Image.open(entry["path"]) as image:
            return np.asarray(image.convert("RGB").resize((LOADED_SIZE, LOADED_SIZE), Image.BILINEAR))

    with ThreadPoolExecutor(4) as executor:
        images = np.stack(list(executor.map(load, entries)))
    labels = torch.tensor([CLASS_NAMES.index(entry["label"]) for entry in entries])
    return Split(torch.from_numpy(images).permute(0, 3, 1, 2), labels, np.array([entry["source"] for entry in entries]))


def normalize(images: torch.Tensor) -> torch.Tensor:
    mean = torch.tensor(IMAGENET_MEAN).view(1, 3, 1, 1)
    std = torch.tensor(IMAGENET_STD).view(1, 3, 1, 1)
    return (images.float() / 255 - mean) / std


def build_model(num_classes: int) -> nn.Module:
    model = models.mobilenet_v2(weights=None)
    model.classifier[1] = nn.Linear(model.classifier[1].in_features, num_classes)
    return model


def extend_head(start: nn.Module) -> nn.Module:
    """A 9-class model with the starting model's weights. The new classes
    begin with small random weights and no bias."""
    model = build_model(len(CLASS_NAMES))
    state = dict(start.state_dict())
    known = len(START_CLASSES)
    weight = model.classifier[1].weight.detach() * 0.1
    bias = torch.zeros(len(CLASS_NAMES))
    weight[:known] = state["classifier.1.weight"]
    bias[:known] = state["classifier.1.bias"]
    model.load_state_dict({**state, "classifier.1.weight": weight, "classifier.1.bias": bias})
    return model


@torch.inference_mode()
def predict(model: nn.Module, images: torch.Tensor) -> torch.Tensor:
    model.eval()
    batches = []
    for batch in images.split(64):
        resized = F.interpolate(batch.float(), INPUT_SIZE, mode="bilinear", antialias=True)
        batches.append(model(normalize(resized)).argmax(dim=1))
    return torch.cat(batches)


def score(predicted: torch.Tensor, labels: torch.Tensor, class_names: list[str]) -> dict:
    indices = list(range(len(class_names)))
    precision, recall, f1, support = precision_recall_fscore_support(
        labels, predicted, labels=indices, average=None, zero_division=0
    )
    return {
        "test_size": len(labels),
        "accuracy": round((predicted == labels).float().mean().item(), 4),
        "macro_recall": round(float(recall.mean()), 4),
        "macro_f1": round(float(f1.mean()), 4),
        "per_class": {
            name: {
                "precision": round(float(precision[i]), 4),
                "recall": round(float(recall[i]), 4),
                "f1": round(float(f1[i]), 4),
                "support": int(support[i]),
            }
            for i, name in enumerate(class_names)
        },
    }


def score_sources(predicted: torch.Tensor, split: Split) -> dict[str, dict]:
    """A score per source, over the classes that have photos in it."""
    results = {}
    for source in sorted(set(split.sources.tolist())):
        chosen = torch.from_numpy(split.sources == source)
        result = score(predicted[chosen], split.labels[chosen], CLASS_NAMES)
        result["per_class"] = {name: value for name, value in result["per_class"].items() if value["support"]}
        for average, metric in (("macro_recall", "recall"), ("macro_f1", "f1")):
            values = [value[metric] for value in result["per_class"].values()]
            result[average] = round(sum(values) / len(values), 4)
        results[source] = result
    return results


def train(model: nn.Module, train_split: Split, val_split: Split, epochs: int) -> tuple[dict, list[dict]]:
    """Returns the best state_dict and the per-epoch history."""
    images, labels, sources = train_split
    count = len(labels)
    steps_per_epoch = count // BATCH_SIZE
    if steps_per_epoch == 0:
        raise SystemExit(f"Need at least {BATCH_SIZE} training images, got {count}.")

    augment = transforms.Compose(
        [
            transforms.RandomResizedCrop(INPUT_SIZE, scale=(0.45, 1), ratio=(0.75, 1.33), antialias=True),
            transforms.RandomHorizontalFlip(),
            transforms.RandomRotation(20),
            transforms.ColorJitter(0.35, 0.35, 0.3, 0.03),
        ]
    )
    # Photos of a class that is rare in its source are drawn more often, by the
    # inverse square root of how many there are.
    group_sizes = Counter(zip(sources, labels.tolist()))
    sample_weights = torch.tensor([group_sizes[group] ** -0.5 for group in zip(sources, labels.tolist())])

    model.to(memory_format=torch.channels_last)  # about a quarter faster on a CPU
    frozen, trainable = model.features[:FROZEN_BLOCKS], model.features[FROZEN_BLOCKS:]
    for parameter in frozen.parameters():
        parameter.requires_grad = False
    optimizer = torch.optim.AdamW(
        [
            {"params": trainable.parameters(), "lr": FEATURES_LR},
            {"params": model.classifier.parameters(), "lr": HEAD_LR},
        ],
        weight_decay=WEIGHT_DECAY,
    )
    scheduler = torch.optim.lr_scheduler.OneCycleLR(
        optimizer,
        [FEATURES_LR, HEAD_LR],
        total_steps=epochs * steps_per_epoch + 1,
        pct_start=WARMUP_FRACTION,
    )
    criterion = nn.CrossEntropyLoss(label_smoothing=LABEL_SMOOTHING)

    best_recall, best_state, history = -1.0, {}, []
    for epoch in range(1, epochs + 1):
        start = time.time()
        model.train()
        frozen.eval()  # keeps the frozen batch-norm statistics fixed too
        order = torch.multinomial(sample_weights, count, replacement=True)
        total_loss = 0.0
        for step in range(steps_per_epoch):
            batch = order[step * BATCH_SIZE : (step + 1) * BATCH_SIZE]
            augmented = torch.cat([augment(images[group]) for group in batch.split(AUGMENT_GROUP)])
            inputs = normalize(augmented).contiguous(memory_format=torch.channels_last)
            loss = criterion(model(inputs), labels[batch])
            optimizer.zero_grad()
            loss.backward()
            optimizer.step()
            scheduler.step()
            total_loss += loss.item()

        results = score_sources(predict(model, val_split.images), val_split)
        recall = sum(result["macro_recall"] for result in results.values()) / len(results)
        history.append(
            {
                "epoch": epoch,
                "train_loss": total_loss / steps_per_epoch,
                "val_accuracy": {source: result["accuracy"] for source, result in results.items()},
                "val_macro_recall": round(recall, 4),
                "seconds": round(time.time() - start, 1),
            }
        )
        print(history[-1], flush=True)
        if recall > best_recall:
            best_recall = recall
            best_state = {key: value.clone() for key, value in model.state_dict().items()}
    return best_state, history


def write_json(path: Path, content: object) -> None:
    path.write_text(json.dumps(content, indent=2) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="Train the 9-class trash classifier.")
    parser.add_argument(
        "--datasets", type=Path, nargs="+", default=[SERVER_DIR / "dataset-openimages", SERVER_DIR / "dataset-waste"]
    )
    # Training starts from the earlier 6-class TrashNet model rather than from
    # scratch: its lower layers are ImageNet weights, which this many photos
    # could not teach, and its output layer already knows six of the classes.
    # There is no default because server/models/ holds the 9-class model now.
    parser.add_argument("--start-checkpoint", type=Path, required=True, help="6-class trash_classifier.pth")
    parser.add_argument("--output", type=Path, default=SERVER_DIR / "models")
    parser.add_argument("--epochs", type=int, default=EPOCHS)
    args = parser.parse_args()

    torch.manual_seed(SEED)
    manifest = read_manifests(args.datasets)
    splits = {name: load_split(entries) for name, entries in manifest.items()}

    start = build_model(len(START_CLASSES))
    start.load_state_dict(torch.load(args.start_checkpoint, map_location="cpu", weights_only=True))
    model = extend_head(start)
    best_state, history = train(model, splits["train"], splits["val"], args.epochs)
    model.load_state_dict(best_state)

    test_images, test_labels, test_sources = splits["test"]
    predicted = predict(model, test_images)
    known = test_labels < len(START_CLASSES)
    report = score(predicted, test_labels, CLASS_NAMES)
    report["per_source"] = score_sources(predicted, splits["test"])
    report["confusion_matrix"] = {
        "labels": CLASS_NAMES,
        "matrix": confusion_matrix(test_labels, predicted, labels=list(range(len(CLASS_NAMES)))).tolist(),
    }
    # The same test photos of the six original classes, for old against new.
    # The new model can also answer with one of the other three, which counts
    # as a miss here.
    start_predicted = predict(start, test_images[known])
    report["six_class_subset"] = {}
    for source in sorted(set(test_sources.tolist())):
        chosen = torch.from_numpy(test_sources == source)
        labels = test_labels[known & chosen]
        report["six_class_subset"][source] = {
            "starting_checkpoint": score(start_predicted[chosen[known]], labels, START_CLASSES),
            "this_model": score(predicted[known & chosen], labels, START_CLASSES),
        }

    config = {
        "model_version": "mixed-mobilenetv2-v3",
        "architecture": f"mobilenet_v2 (torchvision) + Linear(1280, {len(CLASS_NAMES)}) head",
        "starting_checkpoint": "6-class TrashNet model (trashnet-mobilenetv2-v1), itself started from ImageNet",
        "dataset": {
            "sources": "see server/DATASET.md",
            "class_counts": {
                name: {
                    source: Counter(e["label"] for e in entries if e["source"] == source)
                    for source in sorted({e["source"] for e in entries})
                }
                for name, entries in manifest.items()
            },
        },
        "class_names": CLASS_NAMES,
        "preprocessing": {
            "resize": [INPUT_SIZE, INPUT_SIZE],
            "normalize_mean": IMAGENET_MEAN,
            "normalize_std": IMAGENET_STD,
        },
        "training": {
            "seed": SEED,
            "epochs": args.epochs,
            "batch_size": BATCH_SIZE,
            "optimizer": "AdamW with OneCycleLR",
            "features_lr": FEATURES_LR,
            "head_lr": HEAD_LR,
            "weight_decay": WEIGHT_DECAY,
            "label_smoothing": LABEL_SMOOTHING,
            "frozen_blocks": FROZEN_BLOCKS,
            "class_imbalance_handling": "sampling by inverse square root of the class's size within its source, training split only",
            "augmentation": "RandomResizedCrop, RandomHorizontalFlip, RandomRotation(20), ColorJitter; training split only",
        },
        "best_val_macro_recall": max(epoch["val_macro_recall"] for epoch in history),
        "history": history,
    }

    args.output.mkdir(parents=True, exist_ok=True)
    torch.save(best_state, args.output / "trash_classifier.pth")
    write_json(args.output / "class_names.json", CLASS_NAMES)
    write_json(args.output / "training_config.json", config)
    write_json(args.output / "evaluation_report.json", report)
    print(f"Test accuracy {report['accuracy']}, macro recall {report['macro_recall']}. Saved to {args.output}")


if __name__ == "__main__":
    main()
