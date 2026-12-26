"""
Tests for the leak and duplicate rules in build_waste_photos_dataset.py, on
generated pictures. Nothing is downloaded.
"""
import io
import random
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import build_waste_photos_dataset as build  # noqa: E402


def picture(seed, size=(160, 120), quality=90):
    blocks = np.random.default_rng(seed).integers(0, 255, (12, 16, 3), dtype=np.uint8)
    buffer = io.BytesIO()
    Image.fromarray(blocks).resize(size, Image.BICUBIC).save(buffer, format="JPEG", quality=quality)
    return buffer.getvalue()


def build_garbage(tmp_path, photos, trashnet):
    manifest = {"train": [], "val": [], "test": []}
    build.add_garbage(manifest, tmp_path, photos, trashnet, random.Random(1))
    return sorted(Path(entry["path"]).stem for entries in manifest.values() for entry in entries)


def test_resized_copies_share_a_group_and_other_photos_do_not():
    hashes = build.hash_all([picture(1), picture(1, size=(320, 240), quality=60), picture(2)])
    first, copy, other = build.duplicate_groups(hashes)
    assert first == copy != other


def test_copies_of_trashnet_photos_are_dropped(tmp_path):
    photos = [build.Photo("copy.jpg", "glass", picture(1, size=(320, 240))), build.Photo("new.jpg", "glass", picture(2))]
    assert build_garbage(tmp_path, photos, [picture(1)]) == ["new"]


def test_near_duplicates_are_used_once_and_never_with_two_labels(tmp_path):
    photos = [
        build.Photo("a.jpg", "glass", picture(1)),
        build.Photo("b.jpg", "glass", picture(1, quality=60)),
        build.Photo("c.jpg", "metal", picture(2)),
        build.Photo("d.jpg", "paper", picture(2, quality=60)),
    ]
    stored = build_garbage(tmp_path, photos, [picture(3)])
    assert len(stored) == 1 and stored[0] in {"a", "b"}


def test_split_groups_is_complete_and_repeatable():
    split_of = build.split_groups(range(200), random.Random(5))
    assert split_of == build.split_groups(range(200), random.Random(5))
    assert [list(split_of.values()).count(name) for name in ("train", "val", "test")] == [160, 10, 30]
