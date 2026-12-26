# Dataset

The served model knows 9 classes: `cardboard`, `glass`, `metal`, `paper`, `plastic`,
`trash`, `organic`, `textile`, `ewaste`. It is trained on four photo sources, starting
from an earlier 6-class model trained on TrashNet alone (last part of this file).

| Source | What the photos show | Licence | Train | Validation | Test |
|---|---|---|---:|---:|---:|
| Open Images V7 selection | everyday photos | annotations CC BY 4.0, images listed as CC BY 2.0 | 11,417 | 767 | 1,151 |
| [TrashNet](https://huggingface.co/datasets/garythung/trashnet) | one item on a plain background | MIT | 1,766 | 377 | 384 |
| [Garbage collection](https://huggingface.co/datasets/omasteam/waste-garbage-management-dataset) | household waste, many product-style photos from the web | dataset listed as MIT, rights of single photos unknown | 6,902 | 768 | 2,305 |
| [TACO](https://huggingface.co/datasets/berkimren/taco-litter-exif-fixed-coco) | litter lying outdoors | annotations CC BY 4.0, photos vary | 2,008 | 135 | 403 |
| **Total** | | | **22,093** | **2,047** | **4,243** |

None of the photos are stored in this repo.

**Why four:** a model trained only on Open Images got 85% of its own test photos right
but 37% of TrashNet's. The TrashNet model did the reverse, with 86% and 53%. Neither
kind of photo is enough for the other, and people will take both.

## Results

| Test photos from | This model, 9 classes | This model, six original classes | Earlier TrashNet model, same six |
|---|---:|---:|---:|
| Open Images (everyday photos) | **83.3%** of 1,151 | 74.2% | 52.5% |
| TrashNet (one item, plain background) | **88.0%** of 384 | 88.0% | 87.8% |
| Garbage collection (household waste) | **95.2%** of 2,305 | 93.3% | 55.2% |
| TACO (litter outdoors) | **62.8%** of 403 | 63.1% | 28.1% |

Litter outdoors is the hardest: small, crumpled or dirty pieces on busy ground.

The garbage collection is gathered from the web, and copies the duplicate search missed
may be in both training and test. Read that row as the most optimistic.

All 4,243 test photos together (88.2% right; over half come from the garbage collection):

| Class | Precision | Recall | Test photos |
|---|---:|---:|---:|
| cardboard | 85.2% | 73.1% | 427 |
| glass | 93.0% | 89.5% | 536 |
| metal | 82.3% | 82.5% | 343 |
| paper | 78.6% | 84.5% | 304 |
| plastic | 84.0% | 79.6% | 506 |
| trash | 72.6% | 82.9% | 240 |
| organic | 87.2% | 96.0% | 327 |
| textile | 98.9% | 95.8% | 1,275 |
| ewaste | 80.7% | 96.5% | 285 |

`models/evaluation_report.json` has the full numbers.

## Limits of these results

- **Test photos come from the same sources as the training photos.** They are different
  photos, but the same kind of photo. Expect lower accuracy on photos taken in the app.
- **No photos from Prishtina were tested.**
- **Part of the Open Images labels are machine-generated, including part of its test
  set.** 138 of its 1,151 test photos were selected by a machine label alone, including
  all 47 `trash` photos. Another 172 are bottle or box crops whose material comes from
  a machine label.
- The labels of the garbage collection were not checked. Its `cardboard` class includes
  drink cartons, for example.
- Near-duplicates were removed within the garbage collection and between it and
  TrashNet, not within or between the other sources.
- TACO has almost no `organic`, `textile` or `ewaste` pieces.

## Waste photos

`build_waste_photos_dataset.py` prepares TrashNet, the garbage collection and TACO:

- **TrashNet** keeps the split of `prepare_dataset.py`, so its test photos are the ones
  the earlier model was tested on.
- **Garbage collection:** it contains TrashNet, so 2,617 photos that match a TrashNet
  photo are dropped. Of near-duplicates one is kept, or none if their labels differ.
  Batteries count as `ewaste`, clothes and shoes as `textile`, biological as `organic`.
  At most 1,000 training photos per class are used.
- **TACO:** every marked piece of litter at least 120 pixels long is cropped to a
  square. All pieces from one photo stay in the same split. Mixed materials such as
  drink cartons, paper cups and crisp packets are left out.

## Reproducing

```bash
pip install -r server/requirements-train.txt

# Reads over 12 GB of label CSVs (only matching rows are stored) and downloads the photos.
python server/build_openimages_dataset.py

# Download and split TrashNet first ("Reproducing the download" at the end of this
# file, up to prepare_dataset.py). Then this fetches the other two, about 4 GB.
python server/build_waste_photos_dataset.py

# The 6-class TrashNet model that training starts from, as it was in this repo:
git show 9680108:server/models/trash_classifier.pth > /tmp/six_class.pth

# Replaces the files in server/models/. Use --output to write elsewhere.
python server/train_photo_classifier.py --start-checkpoint /tmp/six_class.pth
```

The training script needs about 8 GB of memory, as it holds all photos in memory.

The Open Images script selects from the same candidate photos as the served model, but will
not give a byte-identical dataset: the original run drew the machine-labelled photos in
an unseeded order, so some of those differ, and so does the split between validation
and test. Expect similar scores, not equal ones.

`server/dataset-openimages/` and `server/dataset-waste/` are gitignored.

## Open Images V7 selection (9 classes)

**Source:** [Open Images V7](https://storage.googleapis.com/openimages/web/index.html),
everyday photos with labels published by Google. `build_openimages_dataset.py` picks
the photos and downloads them from the public S3 bucket.

**Licences:** the annotations are CC BY 4.0. The images are listed as CC BY 2.0; Open
Images asks users to check the licence of each image themselves, and that was not done
here. The photos are not stored in this repo.

### What counts as each class

| Class | Labels used |
|---|---|
| cardboard | Cardboard, Cardboard box, Cardboard packaging; "Box" crops if the photo is also machine-labelled as cardboard |
| glass | Glass bottle, Beer bottle, Wine bottle, Mason jar; "Bottle" crops machine-labelled as glass |
| metal | Aluminum can, Tin can, Beverage can |
| paper | Newspaper, Newsprint, Receipt; crops of Envelope, Toilet paper, Paper towel |
| plastic | Plastic bottle, Water bottle; crops of Plastic bag; "Bottle" crops machine-labelled as plastic |
| trash | Waste, Litter |
| organic | Peel, Leftovers; crops of Banana, Apple, Vegetable |
| textile | crops of Sock, Jeans, Footwear, Glove |
| ewaste | Battery; crops of Mobile phone, Computer keyboard, Computer mouse, Remote control, Headphones, Light bulb |

The exact label ids, and which labels are used from which source, are at the top of
`build_openimages_dataset.py`. Selection rules:

- Machine labels count from confidence 0.8.
- Boxes must cover at least 4% of the photo and not be drawings. The largest box per
  photo and class is used, cropped with 12% padding.
- A photo with only a machine label is used if exactly one class was detected in it.
- At most 1,800 training photos per class. Classes with under 1,500 successful
  downloads get a second pick, because many machine-labelled training photos are not
  in the S3 bucket.
- Training photos come from Open Images' train split, validation and test photos from
  its validation and test splits, so no photo id is in both.

### Photos per class

| Class | Train | Validation | Test |
|---|---:|---:|---:|
| cardboard | 954 | 112 | 168 |
| glass | 1,800 | 89 | 134 |
| metal | 1,337 | 88 | 133 |
| paper | 1,103 | 63 | 94 |
| plastic | 657 | 48 | 71 |
| trash | 332 | 31 | 47 |
| organic | 1,705 | 112 | 168 |
| textile | 1,800 | 112 | 168 |
| ewaste | 1,729 | 112 | 168 |
| **Total** | **11,417** | **767** | **1,151** |

### Known gaps

- The labels describe objects, not waste. Most `ewaste`, `textile` and `organic`
  photos show items in use or fresh food, not things thrown away.
- Open Images spells a human-confirmed label as `1` in some rows and `1.0` in others.
  Only the `1` rows were used, so some confirmed photos were missed or entered as
  machine-labelled. See `HUMAN_POSITIVE` in the build script.

## TrashNet (6 classes, starting checkpoint)

This is how the earlier 6-class model was made. The 9-class training starts from it and reuses its photos.

**Source:** https://huggingface.co/datasets/garythung/trashnet (mirror of the original
[garythung/trashnet](https://github.com/garythung/trashnet) GitHub repo — a Stanford
CS229 project by Gary Thung and Mindy Yang).

**File used:** `dataset-resized.zip` (42.8 MB) — the official pre-resized version
(512×384, consistent format/orientation), not `dataset-original.zip` (3.6 GB of
unprocessed originals — unnecessary for this task and impractical to move around).

**License:** MIT (stated on both the GitHub repo and the Hugging Face dataset card).
Permits commercial and private use.

### Why this dataset

- Its 6 classes were **exactly** the ones this app needed at the time — `cardboard`, `glass`,
  `metal`, `paper`, `plastic`, `trash` — with no relabeling/consolidation required.
  (Compare: TACO, referenced in old `.gitignore` entries from an earlier attempt,
  is an object-*detection* dataset with ~60 fine-grained litter categories and
  multi-object images with bounding boxes — a much larger remapping/relabeling
  effort to turn into a clean single-label 6-way classifier, for no accuracy
  benefit over a dataset that already matches the target taxonomy.)
- It's the de facto standard academic dataset for this exact task — widely used
  in published trash-classification work, so results are comparable to a known
  baseline rather than a from-scratch, unverified data source.
- Already single-label, one dominant object per photo, consistent resolution —
  no additional relabeling or resizing pipeline needed beyond what's in
  `prepare_dataset.py`.

### Per-class image counts (after cleaning — see below)

| Class     | Images |
|-----------|-------:|
| cardboard |    403 |
| glass     |    501 |
| metal     |    410 |
| paper     |    594 |
| plastic   |    482 |
| trash     |    137 |
| **Total** | **2,527** |

### Known limitation: class imbalance

`trash` (general trash) has under a quarter as many images as `paper`. This is a
real, documented property of TrashNet, not something introduced here — the
"general trash" category is inherently a catch-all, harder to source consistent
examples for than well-defined material categories. Addressed during training via
a `WeightedRandomSampler` (inverse class frequency) on the training split only —
see `train_classifier.py` — rather than by fabricating/duplicating images. A
second, supplementary "general trash" dataset was considered but not added: doing
so under time pressure without careful curation risks introducing label-quality or
domain-shift issues worse than the imbalance itself. This is called out again in
the final evaluation report as a specific area to watch (`trash` class recall) and
is the most likely candidate for a future improvement.

### Quality checks performed (`prepare_dataset.py`)

- Every image opened and decoded with PIL (`Image.verify()`) — corrupt files
  would be dropped. Result: **0 corrupt files** found.
- Exact-duplicate detection via SHA-256 file hash, per class. Result: **0 exact
  duplicates** found.
- Resolution/format already consistent (512×384 JPEG) from the `dataset-resized`
  preprocessing TrashNet's own maintainers did — no further normalization needed
  beyond the 224×224 resize applied uniformly at train/eval time (see
  `train_classifier.py` / `classifier_api.py`).

### Reproducing the download

```bash
python -m venv .venv && .venv\Scripts\Activate.ps1   # if not already done
pip install -r server/requirements-train.txt

python -c "
from huggingface_hub import hf_hub_download
hf_hub_download(repo_id='garythung/trashnet', repo_type='dataset',
                 filename='dataset-resized.zip', local_dir='server/dataset-trashnet')
"
cd server/dataset-trashnet && python -c "import zipfile; zipfile.ZipFile('dataset-resized.zip').extractall('.')"
cd ../..
python server/prepare_dataset.py   # validates + writes split_manifest.json
python server/train_classifier.py  # trains + writes server/models/*
python server/evaluate_classifier.py
```

`train_classifier.py` and `evaluate_classifier.py` write into `server/models/`, so
running them replaces the served 9-class files.

`server/dataset-trashnet/` (raw images + zip + split manifest) is gitignored: it is
large and fully reproducible from the steps above.
