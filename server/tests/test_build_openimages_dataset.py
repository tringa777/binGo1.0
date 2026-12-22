"""
Tests for the selection rules in build_openimages_dataset.py, on small
hand-written label files. Nothing is downloaded.
"""
import random
import sys
from pathlib import Path

import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import build_openimages_dataset as build  # noqa: E402

BOTTLE = build.BOTTLE
BOX, PLASTIC_BAG, BANANA = "/m/025dyy", "/m/05gqfk", "/m/09qck"
CARDBOARD, GLASS_BOTTLE, PLASTIC_BOTTLE = "/m/03q7pgh", "/m/089mxq", "/m/02rlncx"
LITTER = "/m/03ns2k"


def box_row(image_id, label_id, x0=0.1, x1=0.6, y0=0.1, y1=0.6, depiction=0):
    return f"{image_id},xclick,{label_id},1,{x0},{x1},{y0},{y1},0,0,0,{depiction},0"


@pytest.fixture
def collect(tmp_path):
    def run(human=(), machine=(), boxes=()):
        (tmp_path / "human_train.csv").write_text("".join(f"{i},verification,{m},1\n" for i, m in human))
        (tmp_path / "machine_train.csv").write_text("".join(f"{i},machine,{m},0.9\n" for i, m in machine))
        (tmp_path / "boxes_train.csv").write_text("".join(row + "\n" for row in boxes))
        pools = build.collect_candidates(tmp_path, ["train"])
        return {
            (name, candidate.image_id): candidate
            for name in pools
            for pool in pools[name].values()
            for candidate in pool
        }

    return run


def test_row_filters():
    assert build.keep_human(["a", "verification", CARDBOARD, "1"])
    assert not build.keep_human(["a", "verification", CARDBOARD, "0.0"])
    assert not build.keep_human(["a", "verification", "/m/unknown", "1"])
    assert build.keep_machine(["a", "machine", LITTER, "0.8"])
    assert not build.keep_machine(["a", "machine", LITTER, "0.79"])
    assert build.keep_box(box_row("a", BOTTLE).split(","))
    assert not build.keep_box(box_row("a", "/m/unknown").split(","))


def test_bottle_material_comes_from_machine_labels(collect):
    found = collect(
        machine=[("g", GLASS_BOTTLE), ("p", PLASTIC_BOTTLE), ("both", GLASS_BOTTLE), ("both", PLASTIC_BOTTLE)],
        boxes=[box_row(i, BOTTLE) for i in ("g", "p", "both", "unknown")],
    )
    assert found["glass", "g"].label_source == "human_box_machine_material"
    assert found["glass", "g"].box == (0.1, 0.1, 0.6, 0.6)
    assert ("plastic", "p") in found
    assert not {image_id for _, image_id in found} & {"both", "unknown"}


def test_box_counts_as_cardboard_only_with_a_machine_label(collect):
    found = collect(machine=[("yes", CARDBOARD)], boxes=[box_row("yes", BOX), box_row("no", BOX)])
    assert ("cardboard", "yes") in found
    assert ("cardboard", "no") not in found


def test_small_boxes_and_drawings_are_skipped_and_largest_box_wins(collect):
    found = collect(
        boxes=[
            box_row("small", BANANA, x1=0.2, y1=0.2),
            box_row("drawing", BANANA, depiction=1),
            box_row("two", BANANA, x1=0.5),
            box_row("two", BANANA, x1=0.9),
        ]
    )
    assert set(found) == {("organic", "two")}
    assert found["organic", "two"].box == (0.1, 0.1, 0.9, 0.6)
    assert found["organic", "two"].label_source == "human_box"


def test_machine_only_photos_need_exactly_one_class_and_are_never_glass(collect):
    found = collect(
        human=[("person", LITTER)],
        machine=[("one", LITTER), ("mixed", LITTER), ("mixed", CARDBOARD), ("glass", GLASS_BOTTLE)],
    )
    assert set(found) == {("trash", "person"), ("trash", "one")}
    assert found["trash", "person"].label_source == "human"
    assert found["trash", "one"].label_source == "machine"


def make_pools(**pools_by_class):
    pools = {name: {} for name in build.CLASSES}
    for name, class_pools in pools_by_class.items():
        pools[name] = {
            ("box", str(index)): [build.Candidate(i, "train", None, "human_box") for i in ids]
            for index, ids in enumerate(class_pools)
        }
    return pools


def test_pick_draws_evenly_from_pools_and_never_reuses_a_photo():
    big, small = [f"big{i}" for i in range(50)], [f"small{i}" for i in range(5)]
    pools = make_pools(cardboard=[big, small], glass=[big + ["only-glass"]])
    used = set()
    picked = build.pick(pools, 10, used, random.Random(1))
    ids = {name: [c.image_id for c in picked[name]] for name in ("cardboard", "glass")}
    assert len(ids["cardboard"]) == len(ids["glass"]) == 10
    assert len(set(ids["cardboard"]) & set(small)) == 5
    assert not set(ids["cardboard"]) & set(ids["glass"])
    assert used == set(ids["cardboard"]) | set(ids["glass"])
    assert picked == build.pick(pools, 10, set(), random.Random(1))


def test_crop_adds_padding_and_limits_size():
    photo = Image.new("RGB", (1000, 1000))
    assert build.crop_and_shrink(photo, (0.4, 0.4, 0.5, 0.5)).size == (124, 124)
    assert build.crop_and_shrink(photo, (0.0, 0.0, 1.0, 0.5)).size == (514, 288)
    assert build.crop_and_shrink(photo, (0.4, 0.4, 0.41, 0.9)) is None
    assert build.crop_and_shrink(photo, None).size == (288, 288)
