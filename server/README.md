# Classifier service

The app runs this model itself (`src/lib/onDeviceModel`, exported by `export_app_model.py`) and asks this service only if that fails.

FastAPI service that classifies a trash photo into one of 9 categories (`cardboard`, `glass`, `metal`, `paper`, `plastic`, `trash`, `organic`, `textile`, `ewaste`).

`server/models/class_names.json` decides which classes the model has and in what order, so an older 6-class checkpoint still works if its own `class_names.json` is next to it. Photos are turned upright using their EXIF orientation before they are classified.

## Training the real model

The model is a MobileNetV2 trained on about 22,000 photos from four sources: Open Images V7, TrashNet, a household-waste collection and TACO street litter. See `DATASET.md` for the classes, licences, limits and full steps. Short version:

```bash
pip install -r server/requirements-train.txt     # adds dataset/training tooling on top of requirements.txt
python server/build_openimages_dataset.py        # reads over 12 GB of label files, downloads the photos, writes manifest.json
python server/build_waste_photos_dataset.py      # the other three; needs TrashNet downloaded and split first, see DATASET.md
git show 9680108:server/models/trash_classifier.pth > /tmp/six_class.pth   # the 6-class model training starts from
python server/train_photo_classifier.py --start-checkpoint /tmp/six_class.pth   # trains, evaluates, writes server/models/*
```

Share of test photos right, by source:

| Test photos from | This model, 9 classes | This model, six original classes | Earlier TrashNet model, same six |
|---|---:|---:|---:|
| Open Images (everyday photos) | **83.3%** of 1,151 | 74.2% | 52.5% |
| TrashNet (one item, plain background) | **88.0%** of 384 | 88.0% | 87.8% |
| Garbage collection (household waste) | **95.2%** of 2,305 | 93.3% | 55.2% |
| TACO (litter outdoors) | **62.8%** of 403 | 63.1% | 28.1% |

The test photos come from the same sources as the training photos, some labels are machine-generated, and no photos from Prishtina were tested, so expect lower accuracy in real use.

The weights are tracked in git because deploys build from the repo. `class_names.json`, `training_config.json` and `evaluation_report.json` record what was trained and how it scored.

`prepare_dataset.py`, `train_classifier.py` and `evaluate_classifier.py` made the earlier 6-class TrashNet model. Running the last two overwrites files in `server/models/`.

## Tests

```bash
pip install -r server/requirements-dev.txt
pytest server/tests/
```

`test_build_openimages_dataset.py` also needs `requirements-train.txt`.

## Modes

`GET /health` and every `POST /classify` response report a `mode` field, honestly:

- `"model"` — a trained MobileNetV2 checkpoint is present at `server/models/trash_classifier.pth` and is doing real inference.
- `"fallback"` — no checkpoint is present; predictions come from `heuristic_infer()`, a hand-coded color/texture heuristic. This is **not** a trained model — it's a reasonable-effort guess based on brightness/saturation/edge statistics, useful for development but not production-accurate. It only ever answers one of the original 6 categories, never `organic`, `textile` or `ewaste`.

The app treats a result as confident only if `mode` is `"model"` and the confidence is at least `CONFIDENT_FROM` in `src/lib/trashClassifierApi.ts`; otherwise it asks the user to confirm. If the server can't be reached, the app shows no guess and the user picks the category.

## How the app finds this server (local dev)

`src/lib/trashClassifierApi.ts` tries a few candidate addresses, in order — see the comment block at the top of that file for the full list. The short version: **in local dev, you normally don't need to configure anything.** The app automatically discovers this server's address via `Constants.expoConfig.hostUri` (the same host Metro is being served from), so it follows you across network changes with zero configuration, as long as this server runs on the same machine as your Expo dev server, on port 8000.

`EXPO_PUBLIC_CLASSIFIER_API_URL` in `.env` is only a **fallback/override** — for a non-standard setup (classifier running on a different machine than Metro), or in a production build where automatic discovery isn't available at all (see below).

## Running locally

Each developer creates their own virtual environment — `.venv/` is machine-specific (absolute paths baked into its activation scripts) and is gitignored; never commit it or hardcode a path into it (`package.json`'s `ai:start` used to do exactly that and broke for every teammate — it now just runs `python`, relying on your venv being active).

```bash
# from the repo root
python -m venv .venv
.venv\Scripts\Activate.ps1        # Windows PowerShell — run this in every new terminal before using ai:* scripts
# source .venv/bin/activate       # macOS/Linux equivalent

pip install -r server/requirements.txt
python server/classifier_api.py   # listens on 0.0.0.0:8000
```

Or, once the venv is activated, `pnpm ai:install` + `pnpm ai:start` (and `pnpm start:all` runs this alongside the Expo dev server) — these only work correctly while the venv is active in that same terminal, since they resolve to whatever `python` is first on `PATH`.

## Authentication

`/classify` accepts an **optional** `Authorization: Bearer <supabase-access-token>` header. The app attaches the current user's session token automatically when one exists (see `trashClassifierApi.ts`).

- **No token** → request is allowed (rate-limited per IP). The app doesn't gate photo classification behind login, so guests must keep working.
- **A token is present** → it's cryptographically verified against this Supabase project's JWKS endpoint (`{SUPABASE_URL}/auth/v1/.well-known/jwks.json`, ES256). An invalid/expired/forged token is rejected with 401 rather than silently ignored. A valid token's user id is used to rate-limit that account specifically, instead of by IP (harder to evade than IP rotation).
- Reads `EXPO_PUBLIC_SUPABASE_URL` from the repo root `.env` (via `python-dotenv`) — the same value the app itself uses, not a separate/invented one. If that's not set, verification silently no-ops (every request behaves like the "no token" case) — safe default for a bare local setup with no auth wiring yet.

## Deploying for real users

A LAN address is a development-only setup — it is unreachable for anyone not on that exact Wi-Fi network (and unreachable at all from a deployed web build, e.g. Vercel — Vercel only hosts the frontend, it cannot run this Python service). Before shipping to real users:

1. `Dockerfile` in this directory wraps this same app — `server/models/trash_classifier.pth` is tracked in git (not gitignored, unlike the raw dataset) specifically so a from-scratch build has it, and the CMD respects a platform-provided `$PORT`. No code changes needed for any of the platforms below.
2. Deploy it somewhere internet-reachable with HTTPS:
   - **Railway** (recommended — fastest to get running from a GitHub repo): New Project → Deploy from GitHub repo → select this repo → set **Root Directory** to `server` (so it builds `server/Dockerfile`, not the repo root) → Deploy. Railway auto-detects the Dockerfile and injects `$PORT` itself.
   - Render / Fly.io also work the same way (point them at `server/` as the build context).
3. Once deployed, hit `<your-url>/health` — confirm `"mode": "model"` (not `"fallback"`) and `"weightsExists": true`.
4. Point `EXPO_PUBLIC_CLASSIFIER_API_URL` at that HTTPS URL:
   - For the Vercel web build: Vercel dashboard → Project → Settings → Environment Variables → add `EXPO_PUBLIC_CLASSIFIER_API_URL` → redeploy.
   - For a native production build: the root `eas.json`'s `production` profile (not the shared `.env` used for local dev).

## Security notes

- CORS: `allow_origins=["*"]`, `allow_credentials=False` (no cookies/credentialed requests are ever made to this API — pairing `*` with credentials would be a real misconfiguration, so credentials stay off).
- Upload size capped at 8 MB; rejected before and after reading the body.
- Rate limited (30 requests/minute, per authenticated user id when available, else per IP).
- Errors returned to the client are sanitized — raw exceptions are logged server-side only, never echoed back.
- Model inference runs in a thread pool, off the event loop, so one slow classification doesn't stall `/health` or other concurrent requests.
- See "Authentication" above for the bearer-token handling.

This service is meant to sit behind your own infrastructure, not assume production-scale public traffic on its own — if ever deployed somewhere with real load, put it behind a reverse proxy / CDN and consider infrastructure-level rate limiting in addition to the in-process limiter here.
