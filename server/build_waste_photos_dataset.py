"""
Builds the training photos that show actual waste, to go with the everyday
photos from build_openimages_dataset.py. See DATASET.md for the sources.

Run after prepare_dataset.py, whose TrashNet split is reused as it is:
  python server/build_waste_photos_dataset.py

Downloads about 4 GB to --downloads and writes to --output:
  images/<source>/<split>/<class>/<name>.jpg
  manifest.json   {"train": [{"path": ..., "label": ..., "source": ...}, ...],
                   "val": [...], "test": [...]}, which train_photo_classifier.py reads.
"""

from __future__ import annotations

import argparse
import io
import json
import random
import zipfile
from collections import Counter, defaultdict
from collections.abc import Iterable, Iterator
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import NamedTuple

import numpy as np
import pyarrow.parquet as parquet
import requests
from huggingface_hub import hf_hub_download
from PIL import Image

from build_openimages_dataset import crop_and_shrink

SERVER_DIR = Path(__file__).resolve().parent
DEFAULT_OUTPUT = SERVER_DIR / "dataset-waste"
TRASHNET_DIR = SERVER_DIR / "dataset-trashnet"

GARBAGE_REPO = "omasteam/waste-garbage-management-dataset"
GARBAGE_PARQUET_URL = f"https://huggingface.co/api/datasets/{GARBAGE_REPO}/parquet/default/train/{{part}}.parquet"
GARBAGE_PARTS = 2
GARBAGE_CLASS = {
    "battery": "ewaste",
    "biological": "organic",
    "cardboard": "cardboard",
    "clothes": "textile",
    "glass": "glass",
    "metal": "metal",
    "paper": "paper",
    "plastic": "plastic",
    "shoes": "textile",
    "trash": "trash",
}
GARBAGE_CATEGORIES = sorted(GARBAGE_CLASS)  # the dataset numbers them alphabetically

TACO_REPO = "berkimren/taco-litter-exif-fixed-coco"
TACO_ZIP = "TACO_EVREN_COCO.zip"
# Categories made of several materials, such as drink cartons, paper cups and
# crisp packets, are left out.
TACO_CLASS = {
    category: name
    for name, categories in {
        "cardboard": ("Corrugated carton", "Other carton", "Egg carton", "Meal carton", "Pizza box", "Toilet tube"),
        "glass": ("Glass bottle", "Glass jar", "Glass cup", "Broken glass"),
        "metal": ("Drink can", "Food Can", "Aluminium foil", "Aerosol", "Scrap metal", "Metal lid", "Metal bottle cap"),
        "paper": ("Normal paper", "Paper bag", "Magazine paper"),
        "plastic": (
            "Clear plastic bottle",
            "Other plastic bottle",
            "Plastic film",
            "Other plastic wrapper",
            "Other plastic",
            "Disposable plastic cup",
            "Other plastic cup",
            "Single-use carrier bag",
            "Polypropylene bag",
            "Plastic lid",
            "Plastic utensils",
            "Other plastic container",
            "Spread tub",
            "Tupperware",
        ),
        "trash": ("Styrofoam piece", "Foam cup", "Foam food container", "Cigarette", "Unlabeled litter"),
        "organic": ("Food waste",),
        "textile": ("Shoe",),
        "ewaste": ("Battery",),
    }.items()
    for category in categories
}
TACO_MIN_SIDE = 120  # pixels of the longer side of the box in the original photo

SEED = 42
TRAIN_PER_CLASS = 1000  # of the garbage photos; clothes alone would be over 5,000
SPLIT_FRACTIONS = {"test": 0.15, "val": 0.05}  # the rest is training

# Difference hashes of 256 bits. Copies of a TrashNet photo differ in under 5
# bits; unrelated photos rarely differ in fewer than 30.
MAX_DUPLICATE_BITS = 20


class Photo(NamedTuple):
    name: str
    label: str
    content: bytes


def difference_hash(content: bytes) -> np.ndarray:
    pixels = np.asarray(Image.open(io.BytesIO(content)).convert("L").resize((17, 16), Image.BILINEAR), np.int16)
    return np.packbits(pixels[:, 1:] > pixels[:, :-1]).view(np.uint64)


def hash_all(contents: Iterable[bytes]) -> np.ndarray:
    with ProcessPoolExecutor() as executor:
        return np.stack(list(executor.map(difference_hash, contents, chunksize=100)))


def near_pairs(left: np.ndarray, right: np.ndarray) -> Iterator[tuple[int, int]]:
    """Index pairs whose hashes differ in at most MAX_DUPLICATE_BITS bits."""
    for start in range(0, len(left), 500):
        distance = np.bitwise_count(left[start : start + 500, None] ^ right[None]).sum(axis=2)
        for i, j in zip(*np.nonzero(distance <= MAX_DUPLICATE_BITS)):
            yield start + int(i), int(j)


def duplicate_groups(hashes: np.ndarray) -> list[int]:
    """A group number per photo; near-duplicates, also indirect ones, share it."""
    parent = list(range(len(hashes)))

    def root(index: int) -> int:
        while parent[index] != index:
            parent[index] = parent[parent[index]]
            index = parent[index]
        return index

    for i, j in near_pairs(hashes, hashes):
        parent[root(i)] = root(j)
    return [root(index) for index in range(len(hashes))]


def split_groups(groups: Iterable[int | str], rng: random.Random) -> dict[int | str, str]:
    """Assigns whole groups to a split, so related photos never end up in two."""
    names = sorted(set(groups))
    rng.shuffle(names)
    test_end = round(len(names) * SPLIT_FRACTIONS["test"])
    val_end = test_end + round(len(names) * SPLIT_FRACTIONS["val"])
    return {name: "test" if i < test_end else "val" if i < val_end else "train" for i, name in enumerate(names)}


def store(content: Image.Image, output: Path, source: str, split: str, label: str, name: str) -> dict | None:
    image = crop_and_shrink(content.convert("RGB"), None)
    if image is None:
        return None
    path = Path("images") / source / split / label / f"{Path(name).stem}.jpg"
    (output / path).parent.mkdir(parents=True, exist_ok=True)
    image.save(output / path, format="JPEG", quality=90)
    return {"path": path.as_posix(), "label": label, "source": source}


def add_trashnet(manifest: dict[str, list[dict]], output: Path) -> list[bytes]:
    """Keeps the split of prepare_dataset.py. Returns every photo's bytes."""
    contents = []
    split_manifest = json.loads((TRASHNET_DIR / "split_manifest.json").read_text(encoding="utf-8"))
    for split, entries in split_manifest.items():
        for entry in entries:
            path = TRASHNET_DIR / entry["path"]
            contents.append(path.read_bytes())
            manifest[split].append(store(Image.open(path), output, "trashnet", split, entry["label"], path.name))
    return contents


def read_garbage(downloads: Path) -> list[Photo]:
    photos = []
    for part in range(GARBAGE_PARTS):
        path = downloads / f"garbage-{part}.parquet"
        if not path.exists():
            response = requests.get(GARBAGE_PARQUET_URL.format(part=part), timeout=600)
            response.raise_for_status()
            path.write_bytes(response.content)
        for row in parquet.read_table(path).to_pylist():
            category = GARBAGE_CATEGORIES[row["label"]]
            photos.append(Photo(f"{category}-{len(photos)}.jpg", GARBAGE_CLASS[category], row["image"]["bytes"]))
    return photos


def add_garbage(
    manifest: dict[str, list[dict]], output: Path, photos: list[Photo], trashnet: list[bytes], rng: random.Random
) -> None:
    hashes = hash_all(photo.content for photo in photos)
    # The collection contains TrashNet, so its test photos would leak into training.
    in_trashnet = {i for i, _ in near_pairs(hashes, hash_all(trashnet))}
    keep = [i for i in range(len(photos)) if i not in in_trashnet]
    print(f"garbage: {len(photos)} photos, {len(in_trashnet)} dropped as TrashNet copies")

    groups = duplicate_groups(hashes[keep])
    # One photo per group: the copies add nothing, and some carry another label.
    labels_in_group = defaultdict(set)
    for index, group in zip(keep, groups):
        labels_in_group[group].add(photos[index].label)
    unique = {group: index for index, group in zip(keep, groups) if len(labels_in_group[group]) == 1}
    print(f"garbage: {len(unique)} left after dropping near-duplicates")

    split_of = split_groups(unique, rng)
    in_training = Counter()
    for group in split_of:  # already in random order
        photo, split = photos[unique[group]], split_of[group]
        if split == "train":
            if in_training[photo.label] == TRAIN_PER_CLASS:
                continue
            in_training[photo.label] += 1
        entry = store(Image.open(io.BytesIO(photo.content)), output, "garbage", split, photo.label, photo.name)
        if entry:
            manifest[split].append(entry)


def add_taco(manifest: dict[str, list[dict]], output: Path, archive: Path, rng: random.Random) -> None:
    """Crops every large enough piece of litter out of the TACO street photos."""
    with zipfile.ZipFile(archive) as files:
        names = {Path(name).name: name for name in files.namelist()}
        annotations = json.loads(files.read(names["annotations.json"]))
        categories = {category["id"]: category["name"] for category in annotations["categories"]}
        pieces = defaultdict(list)
        for annotation in annotations["annotations"]:
            label = TACO_CLASS.get(categories[annotation["category_id"]])
            if label and max(annotation["bbox"][2:]) >= TACO_MIN_SIDE:
                pieces[annotation["image_id"]].append((annotation["id"], label, annotation["bbox"]))

        file_names = {image["id"]: image["file_name"] for image in annotations["images"]}
        # By photo, because one photo can show many pieces of the same litter.
        for image_id, split in split_groups(pieces, rng).items():
            photo = Image.open(io.BytesIO(files.read(names[Path(file_names[image_id]).name]))).convert("RGB")
            for annotation_id, label, (x, y, width, height) in pieces[image_id]:
                # A square around the piece, as someone photographing it would frame it.
                half = max(width, height) * 0.6
                center_x, center_y = x + width / 2, y + height / 2
                crop = photo.crop(
                    (
                        int(max(0, center_x - half)),
                        int(max(0, center_y - half)),
                        int(min(photo.width, center_x + half)),
                        int(min(photo.height, center_y + half)),
                    )
                )
                entry = store(crop, output, "taco", split, label, f"{annotation_id}.jpg")
                if entry:
                    manifest[split].append(entry)


def main() -> None:
    parser = argparse.ArgumentParser(description="Build the dataset of waste photos.")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--downloads", type=Path, default=DEFAULT_OUTPUT / "downloads")
    args = parser.parse_args()
    args.downloads.mkdir(parents=True, exist_ok=True)

    rng = random.Random(SEED)
    manifest: dict[str, list[dict]] = {"train": [], "val": [], "test": []}
    trashnet = add_trashnet(manifest, args.output)
    add_garbage(manifest, args.output, read_garbage(args.downloads), trashnet, rng)
    archive = Path(hf_hub_download(TACO_REPO, TACO_ZIP, repo_type="dataset", local_dir=args.downloads))
    add_taco(manifest, args.output, archive, rng)

    (args.output / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    for split, entries in manifest.items():
        for source, count in Counter(entry["source"] for entry in entries).items():
            labels = Counter(entry["label"] for entry in entries if entry["source"] == source)
            print(f"{split:5s} {source:9s} {count:5d} {dict(labels)}")


if __name__ == "__main__":
    main()
