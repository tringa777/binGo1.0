"""
Integration tests for classifier_api.py, using FastAPI's TestClient.

Run: pytest server/tests/  (from repo root, with server/requirements-dev.txt installed)

These hit the real configured Supabase JWKS endpoint for the auth tests
(no mocking) — they're integration tests reproducing real behavior, not
hermetic unit tests. If EXPO_PUBLIC_SUPABASE_URL isn't configured in the
test environment, the auth-specific assertions are skipped rather than
failing (verify_bearer_token no-ops without it, matching production
behavior for a bare setup with no auth wiring).
"""
import io
import json
import sys
from pathlib import Path

import pytest
import torch
from fastapi.testclient import TestClient
from PIL import Image
from torchvision import models

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import classifier_api  # noqa: E402


@pytest.fixture(autouse=True)
def reset_rate_limit_log():
    classifier_api._request_log.clear()
    yield
    classifier_api._request_log.clear()


def make_test_jpeg(size=(64, 64), color=(120, 180, 90)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color=color).save(buf, format="JPEG")
    return buf.getvalue()


@pytest.fixture
def client():
    return TestClient(classifier_api.app)


class TestHealth:
    def test_health_returns_ok_with_mode(self, client):
        res = client.get("/health")
        assert res.status_code == 200
        body = res.json()
        assert body["ok"] is True
        assert body["mode"] in ("model", "fallback")
        assert isinstance(body["classes"], list)


class TestClassify:
    def test_valid_image_classifies_successfully(self, client):
        res = client.post(
            "/classify",
            files={"image": ("test.jpg", make_test_jpeg(), "image/jpeg")},
        )
        assert res.status_code == 200
        body = res.json()
        assert body["category"] in classifier_api.ALLOWED_CLASSES
        assert 0.0 <= body["confidence"] <= 1.0
        assert body["mode"] in ("model", "fallback")

    def test_non_image_content_type_rejected(self, client):
        res = client.post(
            "/classify",
            files={"image": ("test.txt", b"not an image", "text/plain")},
        )
        assert res.status_code == 400

    def test_corrupt_image_bytes_get_sanitized_error(self, client):
        res = client.post(
            "/classify",
            files={"image": ("test.jpg", b"this is not really a jpeg", "image/jpeg")},
        )
        assert res.status_code == 400
        # The raw PIL decoder exception text must never reach the client.
        detail = res.json()["detail"]
        assert "PIL" not in detail
        assert "Traceback" not in detail

    def test_empty_upload_rejected(self, client):
        res = client.post(
            "/classify",
            files={"image": ("test.jpg", b"", "image/jpeg")},
        )
        assert res.status_code == 400

    def test_oversized_upload_rejected(self, client, monkeypatch):
        monkeypatch.setattr(classifier_api, "MAX_UPLOAD_BYTES", 100)
        oversized = make_test_jpeg(size=(256, 256))
        assert len(oversized) > 100
        res = client.post(
            "/classify",
            files={"image": ("test.jpg", oversized, "image/jpeg")},
        )
        assert res.status_code == 413

    def test_rate_limit_kicks_in_after_max_requests(self, client, monkeypatch):
        monkeypatch.setattr(classifier_api, "RATE_LIMIT_MAX_REQUESTS", 3)
        image_bytes = make_test_jpeg()

        statuses = []
        for _ in range(5):
            res = client.post(
                "/classify",
                files={"image": ("test.jpg", image_bytes, "image/jpeg")},
            )
            statuses.append(res.status_code)

        assert statuses[:3] == [200, 200, 200]
        assert 429 in statuses[3:]


SIX_CLASSES = ["cardboard", "glass", "metal", "paper", "plastic", "trash"]
NINE_CLASSES = SIX_CLASSES + ["organic", "textile", "ewaste"]


@pytest.fixture
def install_checkpoint(tmp_path, monkeypatch):
    """Returns a function that makes the API serve a random-weight model.
    With `always`, the output layer is set to answer that class every time."""

    def install(class_names, always=None):
        torch.manual_seed(0)
        model = models.mobilenet_v2(weights=None, num_classes=len(class_names))
        if always:
            head = model.classifier[1]
            torch.nn.init.zeros_(head.weight)
            torch.nn.init.zeros_(head.bias)
            head.bias.data[class_names.index(always)] = 10.0
        torch.save(model.state_dict(), tmp_path / "trash_classifier.pth")
        (tmp_path / "class_names.json").write_text(json.dumps(class_names))
        classifier_api.load_inference_bundle.cache_clear()

    monkeypatch.setattr(classifier_api, "CLASS_FILE", tmp_path / "class_names.json")
    monkeypatch.setattr(classifier_api, "WEIGHTS_FILE", tmp_path / "trash_classifier.pth")
    yield install
    classifier_api.load_inference_bundle.cache_clear()


class TestCheckpoints:
    @pytest.mark.parametrize(
        ("class_names", "category"),
        [(NINE_CLASSES, name) for name in NINE_CLASSES] + [(SIX_CLASSES, name) for name in SIX_CLASSES],
        ids=lambda value: value if isinstance(value, str) else f"{len(value)}-class",
    )
    def test_each_output_maps_to_its_class(self, client, install_checkpoint, class_names, category):
        install_checkpoint(class_names, always=category)
        res = client.post(
            "/classify",
            files={"image": ("test.jpg", make_test_jpeg(), "image/jpeg")},
        )
        assert res.status_code == 200
        body = res.json()
        assert set(body) == {"category", "confidence", "mode"}
        assert body["category"] == category
        assert body["confidence"] > 0.99
        assert body["mode"] == "model"

    @pytest.mark.parametrize("class_names", [NINE_CLASSES, SIX_CLASSES], ids=["9-class", "6-class"])
    def test_health_lists_the_checkpoint_classes(self, client, install_checkpoint, class_names):
        install_checkpoint(class_names)
        body = client.get("/health").json()
        assert body["mode"] == "model"
        assert body["classes"] == class_names


class TestExifOrientation:
    ORIENTATION_TAG = 0x0112
    # Orientation value -> how a camera would have stored the upright photo.
    STORED_AS = {
        3: Image.Transpose.ROTATE_180,
        6: Image.Transpose.ROTATE_90,
        8: Image.Transpose.ROTATE_270,
    }

    @staticmethod
    def upright_photo() -> Image.Image:
        photo = Image.new("RGB", (120, 200), (30, 60, 200))
        photo.paste((230, 40, 30), (0, 0, 120, 60))
        photo.paste((40, 200, 60), (0, 60, 40, 200))
        return photo

    def post_png(self, client, photo, orientation=None):
        exif = Image.Exif()
        if orientation:
            exif[self.ORIENTATION_TAG] = orientation
        buf = io.BytesIO()
        photo.save(buf, format="PNG", exif=exif)  # lossless, so pixels compare exactly
        return client.post("/classify", files={"image": ("test.png", buf.getvalue(), "image/png")})

    @pytest.mark.parametrize("orientation", STORED_AS)
    def test_model_sees_the_photo_upright(self, client, monkeypatch, orientation):
        seen = []

        def fake_infer(image):
            seen.append(image.convert("RGB"))
            return "glass", 0.9

        monkeypatch.setattr(classifier_api, "infer", fake_infer)
        photo = self.upright_photo()
        res = self.post_png(client, photo.transpose(self.STORED_AS[orientation]), orientation)
        assert res.status_code == 200
        assert seen[0].size == photo.size
        assert seen[0].tobytes() == photo.tobytes()

    def test_malformed_exif_does_not_reject_the_photo(self, client, monkeypatch):
        def broken(image):
            raise SyntaxError("not a TIFF file")

        monkeypatch.setattr(classifier_api.ImageOps, "exif_transpose", broken)
        assert self.post_png(client, self.upright_photo()).status_code == 200


class TestAuth:
    def test_malformed_authorization_header_rejected(self, client):
        if not classifier_api.SUPABASE_URL:
            pytest.skip("SUPABASE_URL not configured in this environment")

        res = client.post(
            "/classify",
            headers={"Authorization": "not-a-bearer-token"},
            files={"image": ("test.jpg", make_test_jpeg(), "image/jpeg")},
        )
        assert res.status_code == 401

    def test_invalid_bearer_token_rejected(self, client):
        if not classifier_api.SUPABASE_URL:
            pytest.skip("SUPABASE_URL not configured in this environment")

        res = client.post(
            "/classify",
            headers={"Authorization": "Bearer not.a.valid.jwt"},
            files={"image": ("test.jpg", make_test_jpeg(), "image/jpeg")},
        )
        assert res.status_code == 401

    def test_no_token_still_allowed_guest_path(self, client):
        res = client.post(
            "/classify",
            files={"image": ("test.jpg", make_test_jpeg(), "image/jpeg")},
        )
        assert res.status_code == 200
