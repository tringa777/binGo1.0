# Dataset

The served model knows 9 classes: `cardboard`, `glass`, `metal`, `paper`, `plastic`,
`trash`, `organic`, `textile`, `ewaste`. It is trained on photos from Open Images V7,
starting from an earlier 6-class model trained on TrashNet (second half of this file).

## Open Images V7 selection (9 classes)

**Source:** [Open Images V7](https://storage.googleapis.com/openimages/web/index.html),
everyday photos with labels published by Google. `build_openimages_dataset.py` picks
the photos and downloads them from the public S3 bucket.

**Licences:** the annotations are CC BY 4.0. The images are listed as CC BY 2.0; Open
Images asks users to check the licence of each image themselves, and that was not done
here. The photos are not stored in this repo.

**Why not TrashNet alone:** it has 2,527 photos of single items on a plain background
and no organic, textile or e-waste class.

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

### Photos used for the served model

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

### Results

On the 1,151 test photos the model gets **85.3%** right (average recall over the 9 classes 86.0%).

| Class | Precision | Recall | Test photos |
|---|---:|---:|---:|
| cardboard | 81.1% | 61.3% | 168 |
| glass | 95.6% | 80.6% | 134 |
| metal | 82.2% | 83.5% | 133 |
| paper | 83.1% | 73.4% | 94 |
| plastic | 73.9% | 91.5% | 71 |
| trash | 74.2% | 97.9% | 47 |
| organic | 84.8% | 96.4% | 168 |
| textile | 94.2% | 96.4% | 168 |
| ewaste | 86.7% | 92.9% | 168 |

Cardboard is the weakest class: about 4 in 10 cardboard photos get another answer, most often `organic`, `trash`, `paper` or `ewaste`.

On the 647 test photos of the six original classes, the earlier TrashNet model gets 52.6% right and this one 77.6%. The earlier model's 86.2% was measured on TrashNet's own studio-style photos. This model has not been measured on TrashNet. `models/evaluation_report.json` has the full numbers.

### Limits of these results

- **Part of the labels are machine-generated, including part of the test set.** They
  come from Open Images' own image classifier. In the test set, 138 of 1,151 photos
  (12%) were selected by a machine label alone, including all 47 `trash` photos.
  Another 172 (15%) are bottle or box crops whose material comes from a machine label.
  A wrong machine label counts against, or in favour of, the model.
- **Test photos come from the same source as the training photos.** They are different
  photos, but the same kind of photo. Expect lower accuracy on photos taken in the app.
- **No photos from Prishtina were tested.**
- The labels describe objects, not waste. Most `ewaste`, `textile` and `organic`
  photos show items in use or fresh food, not things thrown away.
- `trash`, `plastic` and `paper` have the fewest test photos (47, 71 and 94), so their
  scores are the least certain.
- Near-duplicate photos were not searched for.
- Open Images spells a human-confirmed label as `1` in some rows and `1.0` in others.
  Only the `1` rows were used, so some confirmed photos were missed or entered as
  machine-labelled. See `HUMAN_POSITIVE` in the build script.

### Reproducing

```bash
pip install -r server/requirements-train.txt

# Reads over 12 GB of label CSVs (only matching rows are stored) and downloads the photos.
python server/build_openimages_dataset.py

# The 6-class TrashNet model that training starts from, as it was in this repo:
git show 9680108:server/models/trash_classifier.pth > /tmp/six_class.pth

# Replaces the files in server/models/. Use --output to write elsewhere.
python server/train_openimages.py --start-checkpoint /tmp/six_class.pth
```

The training script needs about 6 GB of memory, as it holds all photos in memory.

The build script selects from the same candidate photos as the served model, but will
not give a byte-identical dataset: the original run drew the machine-labelled photos in
an unseeded order, so some of those differ, and so does the split between validation
and test. Expect similar scores, not equal ones.

`server/dataset-openimages/` is gitignored.

## TrashNet (6 classes, starting checkpoint)

This is how the earlier 6-class model was made. The 9-class training starts from it.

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
