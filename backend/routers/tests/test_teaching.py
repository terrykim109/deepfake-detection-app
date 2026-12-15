import sys
import types

import cv2
import numpy as np
import pytest


# routers.analysis -> analysis_limits / helpers / auth_dependency -> firebase_config, which calls
# firestore.client() at import time. Stub it out (same pattern as test_forensics.py).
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


# Other test modules (e.g. test_admin.py) may already have installed a stricter fake that only
# knows their own collections, so use this permissive one while importing the analysis router
# and put theirs back afterwards. Every DB-touching function is monkeypatched below anyway.
_previous_firebase_config = sys.modules.get("firebase_config")
_fake_firebase_config = types.ModuleType("firebase_config")
_fake_firebase_config.db = _FakeDb()
sys.modules["firebase_config"] = _fake_firebase_config
try:
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    import detection.teaching as teaching_builder
    import routers.analysis as analysis
    from auth_dependency import get_current_user
    from detection import DetectionError
    from detection.base import DetectionResult
    from detection.general_cues import CATEGORIES, STATIC_TIPS_URL, empty_teaching
    from routers.analysis import router as analysis_router
    from routers.teaching import router as teaching_router
finally:
    if _previous_firebase_config is not None:
        sys.modules["firebase_config"] = _previous_firebase_config

app = FastAPI()
app.include_router(analysis_router, prefix="/api")
app.include_router(teaching_router, prefix="/api")
app.dependency_overrides[get_current_user] = lambda: {"uid": "test-user", "claims": {}}

client = TestClient(app)


def _png() -> bytes:
    """A small no-face image (gradient + noise) that passes upload validation."""
    rng = np.random.default_rng(0)
    img = (np.linspace(0, 255, 320 * 240 * 3).reshape(240, 320, 3) + rng.normal(0, 8, (240, 320, 3)))
    ok, buf = cv2.imencode(".png", np.clip(img, 0, 255).astype(np.uint8))
    assert ok
    return buf.tobytes()


class _Detector:
    def __init__(self, result=None, error=None):
        self.result, self.error = result, error

    def analyze(self, **kwargs):
        if self.error:
            raise self.error
        return self.result


@pytest.fixture
def patched(monkeypatch):
    """Replace every external dependency of /analysis/run with an in-memory fake."""
    usage = {"active": 0, "used": 0}
    monkeypatch.setattr(analysis, "check_can_start", lambda uid: None)
    monkeypatch.setattr(analysis, "mark_analysis_started", lambda uid: usage)
    monkeypatch.setattr(analysis, "mark_analysis_finished", lambda uid: usage)
    monkeypatch.setattr(analysis, "create_analysis_request", lambda uid: "REQ1")
    monkeypatch.setattr(analysis, "complete_analysis_request", lambda *a, **k: None)
    monkeypatch.setattr(analysis, "log_event", lambda *a, **k: None)
    monkeypatch.setattr(
        analysis, "store_temp_image",
        lambda **k: {"image_id": "IMG1", "access_token": "tok"},
    )
    monkeypatch.setattr(analysis, "update_temp_meta", lambda *a, **k: None)
    monkeypatch.setattr(analysis, "delete_temp_image", lambda *a, **k: {"deleted_at": "now"})

    async def _publish(**kwargs):
        return "https://example.invalid/img", None

    async def _search(*args, **kwargs):
        return {"status": "empty", "total_count": 0, "results": []}

    monkeypatch.setattr(analysis, "publish_for_scrappa", _publish)
    monkeypatch.setattr(analysis, "reverse_image_search", _search)

    def _set_detector(detector):
        monkeypatch.setattr(analysis, "get_detector", lambda: detector)

    return types.SimpleNamespace(set_detector=_set_detector, monkeypatch=monkeypatch)


def _run():
    return client.post("/api/analysis/run", files={"file": ("x.png", _png(), "image/png")})


# --- GET /api/teaching/tips ---


def test_static_tips_endpoint():
    response = client.get("/api/teaching/tips")
    assert response.status_code == 200
    assert "max-age" in response.headers["cache-control"]
    body = response.json()
    assert [c["id"] for c in body["categories"]] == [c.id for c in CATEGORIES]
    assert all(c["tips"] for c in body["categories"])


# --- /api/analysis/run wiring ---


def test_success_without_findings_returns_general_cues(patched):
    patched.set_detector(_Detector(DetectionResult(
        verdict="fake", verdict_label="Likely AI", confidence=80, summary="s", provider="test",
    )))
    response = _run()
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "completed"
    assert body["result"]["findings"] == []
    teaching = body["teaching"]
    assert teaching["source"] == "tailored"
    assert teaching["static_tips_url"] == STATIC_TIPS_URL
    assert len(teaching["general_cues"]) == 4
    assert teaching["cue_categories"]
    assert teaching["general_cues"][-1]["key"] == "missing_camera_info"


def test_flagged_areas_get_tips_and_result_is_unchanged(patched):
    finding = {"id": "f1", "label": "Garbled lettering", "explanation": "Letters look wrong.",
               "x": 0.1, "y": 0.1, "w": 0.2, "h": 0.2}
    patched.set_detector(_Detector(DetectionResult(
        verdict="warn", verdict_label="Unclear", confidence=55, summary="s", provider="test",
        findings=[finding],
    )))
    body = _run().json()
    assert body["result"]["findings"] == [finding]
    assert "explanation_method" not in body["result"]
    assert [t["finding_id"] for t in body["teaching"]["finding_tips"]] == ["f1"]
    keys = [c["key"] for c in body["teaching"]["general_cues"]]
    assert len(keys) == 3
    assert "garbled_text" not in keys  # already covered by the flagged area


def test_partial_path_returns_teaching_at_top_level(patched):
    patched.set_detector(_Detector(error=DetectionError("models down")))
    body = _run().json()
    assert body["status"] == "partial"
    assert body["result"] is None
    assert body["teaching"]["source"] == "tailored"
    assert body["teaching"]["general_cues"]


def test_detection_and_forensics_failing_returns_static(patched):
    patched.set_detector(_Detector(error=DetectionError("models down")))
    patched.monkeypatch.setattr(analysis, "run_forensics", lambda *a: (_ for _ in ()).throw(RuntimeError()))
    body = _run().json()
    assert body["status"] == "partial"
    assert body["teaching"] == empty_teaching()


def test_teaching_errors_never_fail_the_analysis(patched):
    patched.set_detector(_Detector(DetectionResult(
        verdict="fake", verdict_label="Likely AI", confidence=80, summary="s", provider="test",
    )))

    def _boom(*a, **k):
        raise RuntimeError("bug")

    patched.monkeypatch.setattr(teaching_builder, "select_general_cues", _boom)
    body = _run().json()
    assert body["status"] == "completed"
    assert body["result"]["verdict"] == "fake"
    assert body["teaching"] == empty_teaching()
