"""
Builds the 9-class training set from Open Images V7.

  1. Streams the public label CSVs (over 12 GB in total) and keeps only the
     rows this script uses, cached in <output>/labels/.
  2. Selects images per class. Training images come from Open Images' own
     train split; validation and test images come from its validation and
     test splits, so no photo can be in both.
  3. Downloads the images from the public S3 bucket, crops the ones that
     were chosen by bounding box, and shrinks them to 288 px (short side).
  4. Writes <output>/manifest.json: {"train": [...], "val": [...],
     "test": [...]}, which train_photo_classifier.py reads.

Every manifest entry has a "label_source":
  human                       a person confirmed the image-level label
  human_box                   a person confirmed the bounding box
  human_box_machine_material  a person confirmed "bottle" or "box"; the
                              material comes from Open Images' classifier
  machine                     label comes only from Open Images' classifier

Run: python server/build_openimages_dataset.py
Finished label files and images are reused, so an interrupted run can be
started again.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import random
import threading
from collections import Counter, defaultdict
from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import NamedTuple

import requests
from PIL import Image

DEFAULT_OUTPUT = Path(__file__).resolve().parent / "dataset-openimages"

LABELS_URL = "https://storage.googleapis.com/openimages"
IMAGES_URL = "https://open-images-dataset.s3.amazonaws.com"
BOX_FILES = {
    "train": "v6/oidv6-train-annotations-bbox.csv",
    "validation": "v5/validation-annotations-bbox.csv",
    "test": "v5/test-annotations-bbox.csv",
}
# The V7 image-level files say "val" where everything else says "validation".
IMAGE_LABEL_NAMES = {"train": "train", "validation": "val", "test": "test"}

# Which Open Images labels count as which binGo class. The order of the
# classes matters: a photo that fits several goes to the first one listed.

# Image-level labels, used where a person confirmed them.
HUMAN_IMAGE_LABELS = {
    "cardboard": {"/m/03q7pgh": "Cardboard", "/m/075nhf": "Cardboard box", "/m/033rv2": "Cardboard packaging"},
    "glass": {
        "/m/089mxq": "Glass bottle",
        "/m/044gvx": "Beer bottle",
        "/m/020p1v": "Wine bottle",
        "/m/03hftql": "Mason jar",
    },
    "metal": {"/m/0gjbv4m": "Aluminum can", "/m/02jnhm": "Tin can"},
    "paper": {"/m/05jnl": "Newspaper", "/m/0122b5": "Newsprint", "/m/04gcl9": "Receipt"},
    "plastic": {},
    "organic": {"/m/0ckwm9": "Peel"},
    "textile": {},
    "ewaste": {"/m/01c0z": "Battery"},
    "trash": {"/m/01fnck": "Waste", "/m/03ns2k": "Litter"},
}
CLASSES = list(HUMAN_IMAGE_LABELS)

# Bounding boxes; the photo is cropped to the object.
BOX_LABELS = {
    "cardboard": {"/m/025dyy": "Box"},
    "metal": {"/m/02jnhm": "Tin can"},
    "paper": {"/m/0frqm": "Envelope", "/m/09gtd": "Toilet paper", "/m/02w3r3": "Paper towel"},
    "plastic": {"/m/05gqfk": "Plastic bag"},
    "organic": {"/m/09qck": "Banana", "/m/014j1m": "Apple", "/m/0f4s2w": "Vegetable"},
    "textile": {"/m/01nq26": "Sock", "/m/0fly7": "Jeans", "/m/09j5n": "Footwear", "/m/0174n1": "Glove"},
    "ewaste": {
        "/m/050k8": "Mobile phone",
        "/m/01m2v": "Computer keyboard",
        "/m/020lf": "Computer mouse",
        "/m/0qjjc": "Remote control",
        "/m/01b7fy": "Headphones",
        "/m/0h8l4fh": "Light bulb",
    },
}
# A "Bottle" box doesn't say what the bottle is made of; see box_class().
BOTTLE = "/m/04dr76w"

# Labels from Open Images' own image classifier, not checked by a person.
MACHINE_LABELS = {
    "glass": {"/m/089mxq": "Glass bottle", "/m/044gvx": "Beer bottle", "/m/020p1v": "Wine bottle"},
    "plastic": {"/m/02rlncx": "Plastic bottle", "/m/0118n_9r": "Water bottle"},
    "metal": {"/m/0gjbv4m": "Aluminum can", "/m/021v_4": "Beverage can", "/m/02jnhm": "Tin can"},
    "cardboard": {"/m/03q7pgh": "Cardboard", "/m/033rv2": "Cardboard packaging", "/m/075nhf": "Cardboard box"},
    "paper": {"/m/05jnl": "Newspaper"},
    "trash": {"/m/01fnck": "Waste", "/m/03ns2k": "Litter"},
    "ewaste": {"/m/01c0z": "Battery"},
    "organic": {"/m/02p74bx": "Leftovers", "/m/0ckwm9": "Peel"},
}
# Whole photos picked by machine label alone. Glass is left out: it has
# enough bottle crops, which show the object much larger.
MACHINE_ONLY_CLASSES = set(MACHINE_LABELS) - {"glass"}

MIN_MACHINE_CONFIDENCE = 0.8
MIN_BOX_AREA = 0.04  # fraction of the photo
# The human label files spell a positive as "1" in some rows and "1.0" in
# others. Only the "1" rows were used for the published model, so only those
# are used here. Accepting "1.0" as well would add more verified photos, but
# gives a different dataset.
HUMAN_POSITIVE = "1"

SEED = 42
TRAIN_PER_CLASS = 1800
EVAL_PER_CLASS = 280
TEST_FRACTION = 0.6  # of the evaluation images; the rest is validation
# The S3 bucket doesn't hold every labelled training photo (many of the
# machine-labelled ones are missing), so classes left short get a second pick.
TOP_UP_BELOW = 1500
TOP_UP_PER_CLASS = 6000

BOX_PADDING = 0.12  # of the box's width and height, on each side
MIN_CROP_SIDE = 60
STORED_SHORT_SIDE = 288
DOWNLOAD_ATTEMPTS = 3


class Candidate(NamedTuple):
    image_id: str
    source: str  # Open Images split: train, validation or test
    box: tuple[float, float, float, float] | None  # x0, y0, x1, y1 as fractions
    label_source: str


def class_by_label(labels: dict[str, dict[str, str]]) -> dict[str, str]:
    return {label_id: name for name, label_ids in labels.items() for label_id in label_ids}


HUMAN_CLASS = class_by_label(HUMAN_IMAGE_LABELS)
BOX_CLASS = class_by_label(BOX_LABELS)
MACHINE_CLASS = class_by_label(MACHINE_LABELS)


# --- Label files ---------------------------------------------------------

# Columns: ImageID, Source, LabelName, Confidence and, for boxes, XMin, XMax,
# YMin, YMax, IsOccluded, IsTruncated, IsGroupOf, IsDepiction, IsInside, ...


def keep_human(row: list[str]) -> bool:
    return row[2] in HUMAN_CLASS and row[3] == HUMAN_POSITIVE


def keep_machine(row: list[str]) -> bool:
    return row[2] in MACHINE_CLASS and float(row[3]) >= MIN_MACHINE_CONFIDENCE


def keep_box(row: list[str]) -> bool:
    return row[2] in BOX_CLASS or row[2] == BOTTLE


def fetch_labels(url: str, destination: Path, keep: Callable[[list[str]], bool]) -> None:
    """Stream a label CSV and store only the rows that `keep` accepts."""
    if destination.exists():
        return
    print(f"Reading {url}", flush=True)
    partial = destination.with_suffix(".partial")
    with requests.get(url, stream=True, timeout=60) as response, partial.open("w", newline="") as out:
        response.raise_for_status()
        response.raw.decode_content = True
        response.raw.auto_close = False  # or TextIOWrapper fails at end of file
        rows = csv.reader(io.TextIOWrapper(response.raw, encoding="utf-8", newline=""))
        csv.writer(out).writerows(row for row in rows if keep(row))
    partial.rename(destination)


def fetch_all_labels(labels_dir: Path) -> None:
    labels_dir.mkdir(parents=True, exist_ok=True)
    for source, name in IMAGE_LABEL_NAMES.items():
        prefix = f"{LABELS_URL}/v7/oidv7-{name}-annotations"
        fetch_labels(f"{prefix}-human-imagelabels.csv", labels_dir / f"human_{source}.csv", keep_human)
        fetch_labels(f"{prefix}-machine-imagelabels.csv", labels_dir / f"machine_{source}.csv", keep_machine)
        fetch_labels(f"{LABELS_URL}/{BOX_FILES[source]}", labels_dir / f"boxes_{source}.csv", keep_box)


def read_rows(path: Path) -> list[list[str]]:
    with path.open(newline="") as f:
        return list(csv.reader(f))


# --- Selection -----------------------------------------------------------


def box_class(label_id: str, machine_classes: set[str]) -> str | None:
    """The class for a box, or None if the material can't be told."""
    if label_id == BOTTLE:
        materials = machine_classes & {"glass", "plastic"}
        return materials.pop() if len(materials) == 1 else None
    name = BOX_CLASS[label_id]
    # "Box" also covers wooden, metal and plastic boxes.
    if name == "cardboard" and "cardboard" not in machine_classes:
        return None
    return name


def collect_candidates(labels_dir: Path, sources: Iterable[str]) -> dict[str, dict[tuple, list[Candidate]]]:
    """Every usable photo, as class -> pool -> candidates. There is one pool
    per kind of label, so that pick() can draw evenly from them."""
    pools: dict[str, dict[tuple, list[Candidate]]] = {name: defaultdict(list) for name in CLASSES}

    for source in sources:
        machine_classes: dict[str, set[str]] = defaultdict(set)
        for image_id, _, label_id, _ in read_rows(labels_dir / f"machine_{source}.csv"):
            machine_classes[image_id].add(MACHINE_CLASS[label_id])

        for image_id, _, label_id, _ in read_rows(labels_dir / f"human_{source}.csv"):
            pools[HUMAN_CLASS[label_id]]["human", label_id].append(Candidate(image_id, source, None, "human"))

        # Only the largest box per photo and class.
        largest: dict[tuple[str, str], tuple[float, str, Candidate]] = {}
        for row in read_rows(labels_dir / f"boxes_{source}.csv"):
            image_id, label_id, is_depiction = row[0], row[2], row[11] == "1"
            x0, x1, y0, y1 = map(float, row[4:8])
            area = (x1 - x0) * (y1 - y0)
            if is_depiction or area < MIN_BOX_AREA:
                continue
            name = box_class(label_id, machine_classes.get(image_id, set()))
            if name is None:
                continue
            if (image_id, name) not in largest or area > largest[image_id, name][0]:
                needs_material = label_id == BOTTLE or name == "cardboard"
                label_source = "human_box_machine_material" if needs_material else "human_box"
                largest[image_id, name] = (area, label_id, Candidate(image_id, source, (x0, y0, x1, y1), label_source))
        for (_, name), (_, label_id, candidate) in largest.items():
            pools[name]["box", label_id].append(candidate)

        # Whole photos in which the classifier saw exactly one of the classes.
        for image_id in sorted(machine_classes):
            if len(machine_classes[image_id]) == 1:
                (name,) = machine_classes[image_id]
                if name in MACHINE_ONLY_CLASSES:
                    pools[name]["machine", name].append(Candidate(image_id, source, None, "machine"))

    return pools


def pick(
    pools: dict[str, dict[tuple, list[Candidate]]], per_class: int, used: set[str], rng: random.Random
) -> dict[str, list[Candidate]]:
    """Up to `per_class` photos per class, taking one from each pool in turn.
    Photos in `used` are skipped, and picked ones are added to it."""
    picked: dict[str, list[Candidate]] = {}
    for name in CLASSES:
        remaining = [rng.sample(pool, len(pool)) for _, pool in sorted(pools[name].items())]
        chosen: list[Candidate] = []
        while len(chosen) < per_class and any(remaining):
            for pool in remaining:
                while pool and pool[-1].image_id in used:
                    pool.pop()
                if pool and len(chosen) < per_class:
                    candidate = pool.pop()
                    used.add(candidate.image_id)
                    chosen.append(candidate)
        picked[name] = chosen
    return picked


# --- Images --------------------------------------------------------------

_thread = threading.local()


def crop_and_shrink(image: Image.Image, box: tuple[float, float, float, float] | None) -> Image.Image | None:
    """The object with some padding around it, or None if it is too small."""
    if box:
        x0, y0, x1, y1 = box
        pad_x, pad_y = (x1 - x0) * BOX_PADDING, (y1 - y0) * BOX_PADDING
        image = image.crop(
            (
                int(max(0, x0 - pad_x) * image.width),
                int(max(0, y0 - pad_y) * image.height),
                int(min(1, x1 + pad_x) * image.width),
                int(min(1, y1 + pad_y) * image.height),
            )
        )
    short_side = min(image.size)
    if short_side < MIN_CROP_SIDE:
        return None
    if short_side > STORED_SHORT_SIDE:
        scale = STORED_SHORT_SIDE / short_side
        image = image.resize((round(image.width * scale), round(image.height * scale)), Image.BILINEAR)
    return image


def download(candidate: Candidate, destination: Path) -> bool:
    """Store one training image. False if it is missing, broken or too small."""
    if destination.exists():
        return True
    if not hasattr(_thread, "session"):
        _thread.session = requests.Session()
    url = f"{IMAGES_URL}/{candidate.source}/{candidate.image_id}.jpg"
    for _ in range(DOWNLOAD_ATTEMPTS):
        try:
            response = _thread.session.get(url, timeout=30)
            if response.status_code == 404:
                return False
            response.raise_for_status()
            image = crop_and_shrink(Image.open(io.BytesIO(response.content)).convert("RGB"), candidate.box)
        except OSError:  # network errors and undecodable images
            continue
        if image is None:
            return False
        partial = destination.with_suffix(".partial")
        image.save(partial, format="JPEG", quality=88)
        partial.rename(destination)
        return True
    return False


def download_split(
    picked: dict[str, list[Candidate]], split: str, output: Path, workers: int
) -> dict[str, list[Candidate]]:
    """Download one split and return the candidates that worked."""
    available: dict[str, list[Candidate]] = {}
    with ThreadPoolExecutor(workers) as executor:
        for name, candidates in picked.items():
            folder = output / "images" / split / name
            folder.mkdir(parents=True, exist_ok=True)
            ok = executor.map(lambda c: download(c, folder / f"{c.image_id}.jpg"), candidates)
            available[name] = [candidate for candidate, stored in zip(candidates, ok) if stored]
            print(f"  {split:5s} {name:10s} {len(available[name])} of {len(candidates)}", flush=True)
    return available


def manifest_entries(available: dict[str, list[Candidate]], split: str) -> list[dict]:
    return [
        {
            "path": f"images/{split}/{name}/{candidate.image_id}.jpg",
            "label": name,
            "image_id": candidate.image_id,
            "source_split": candidate.source,
            "box": candidate.box,
            "label_source": candidate.label_source,
        }
        for name, candidates in available.items()
        for candidate in candidates
    ]


def main() -> None:
    parser = argparse.ArgumentParser(description="Build the 9-class dataset from Open Images V7.")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--workers", type=int, default=24, help="parallel image downloads")
    args = parser.parse_args()

    labels_dir = args.output / "labels"
    fetch_all_labels(labels_dir)
    train_pools = collect_candidates(labels_dir, ["train"])
    eval_pools = collect_candidates(labels_dir, ["validation", "test"])

    rng = random.Random(SEED)
    used: set[str] = set()
    train = download_split(pick(train_pools, TRAIN_PER_CLASS, used, rng), "train", args.output, args.workers)

    # Picks for every class, not just the short ones, so that which photos a
    # class gets doesn't depend on how many downloads worked for another.
    top_up = pick(train_pools, TOP_UP_PER_CLASS, used, rng)
    short = {name: top_up[name] for name in CLASSES if len(train[name]) < TOP_UP_BELOW}
    for name, candidates in download_split(short, "train", args.output, args.workers).items():
        train[name] += candidates

    test, val = {}, {}
    evaluation = pick(eval_pools, EVAL_PER_CLASS, set(), rng)
    for name, candidates in evaluation.items():
        shuffled = rng.sample(candidates, len(candidates))
        test_size = round(len(shuffled) * TEST_FRACTION)
        test[name], val[name] = shuffled[:test_size], shuffled[test_size:]

    manifest = {
        "train": manifest_entries(train, "train"),
        "val": manifest_entries(download_split(val, "val", args.output, args.workers), "val"),
        "test": manifest_entries(download_split(test, "test", args.output, args.workers), "test"),
    }
    manifest_path = args.output / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=1), encoding="utf-8")

    for split, entries in manifest.items():
        print(split, len(entries), dict(Counter(entry["label"] for entry in entries)))
        print("  label sources:", dict(Counter(entry["label_source"] for entry in entries)))
    print(f"Wrote {manifest_path}")


if __name__ == "__main__":
    main()
