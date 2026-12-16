import io
import sys
import types

# routers/forensics.py -> auth_dependency -> firebase_config calls
# firestore.client() at import time, which requires real Firebase
# credentials. Stub the module out so this test can run without them —
# the forensics endpoint itself never touches Firestore except for a
# best-effort audit log that's already wrapped in try/except.
class _FakeCollection:
    def add(self, *args, **kwargs):
        pass

    def document(self, *args, **kwargs):
        return self

    def get(self, *args, **kwargs):
        return types.SimpleNamespace(exists=False)

    def set(self, *args, **kwargs):
        pass


class _FakeDb:
    def collection(self, *args, **kwargs):
        return _FakeCollection()


if "firebase_config" not in sys.modules:
    fake_firebase_config = types.ModuleType("firebase_config")
    fake_firebase_config.db = _FakeDb()
    sys.modules["firebase_config"] = fake_firebase_config

from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from auth_dependency import get_current_user
from routers.forensics import router as forensics_router

app = FastAPI()
app.include_router(forensics_router, prefix="/api")
app.dependency_overrides[get_current_user] = lambda: {"uid": "test-user", "claims": {}}

client = TestClient(app)


def test_forensics_run_returns_all_sections():
    # Self-contained fixture: the binary samples this used to load from
    # ml/model_1/ were removed from the repo. Generate a small JPEG instead
    # so the test runs anywhere (including CI) with no external files.
    image = Image.new("RGB", (64, 48), (120, 80, 40))
    ImageDraw.Draw(image).rectangle([10, 10, 40, 30], fill=(200, 50, 50))
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG")

    response = client.post(
        "/api/forensics/run",
        files={"file": ("sample.jpg", buffer.getvalue(), "image/jpeg")},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert set(body["forensics"].keys()) == {"metadata", "ela", "noise", "edges", "c2pa"}
    assert body["forensics"]["metadata"]["available"] is True


def test_forensics_run_rejects_invalid_upload():
    response = client.post(
        "/api/forensics/run",
        files={"file": ("not-an-image.txt", b"hello world", "text/plain")},
    )

    assert response.status_code == 400
