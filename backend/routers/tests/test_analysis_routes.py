import sys
import types

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient


class _FakeDocument:
    def __init__(self, doc_id: str, data: dict):
        self.id = doc_id
        self._data = dict(data)

    def to_dict(self):
        return dict(self._data)


class _FakeDocRef:
    def __init__(self, store: dict, doc_id: str):
        self._store = store
        self.id = doc_id

    def set(self, data: dict, merge: bool = False):
        if merge and self.id in self._store:
            current = dict(self._store[self.id])
            current.update(data)
            self._store[self.id] = current
        else:
            self._store[self.id] = dict(data)


class _FakeQuery:
    def __init__(self, docs: list[_FakeDocument]):
        self._docs = docs

    def where(self, field: str, op: str, value):
        assert op == "=="
        return _FakeQuery([doc for doc in self._docs if doc.to_dict().get(field) == value])

    def stream(self):
        return iter(self._docs)


class _FakeCollection:
    def __init__(self, documents: list[_FakeDocument] | None = None):
        self._by_id: dict[str, dict] = {
            doc.id: doc.to_dict() for doc in (documents or [])
        }

    def where(self, field: str, op: str, value):
        assert op == "=="
        matched = [
            _FakeDocument(doc_id, data)
            for doc_id, data in self._by_id.items()
            if data.get(field) == value
        ]
        return _FakeQuery(matched)

    def document(self, doc_id: str):
        return _FakeDocRef(self._by_id, doc_id)


class _FakeDb:
    def __init__(self, documents: list[_FakeDocument] | None = None):
        self.collections = {
            "analysis_requests": _FakeCollection(documents),
            "users": _FakeCollection(),
            "audit_logs": _FakeCollection(),
        }

    def collection(self, name: str):
        if name not in self.collections:
            self.collections[name] = _FakeCollection()
        return self.collections[name]


_SEED_DOCS = [
    # User A: 6 completed analyses (2 fake, 1 warn, 2 real, 1 legacy without verdict)
    # plus 1 failed, 1 processing, 1 cancelled (all must be excluded from stats/recent)
    _FakeDocument(
        "A1",
        {
            "requestId": "A1",
            "resultId": "R1",
            "userId": "user-a",
            "status": "success",
            "fileName": "portrait.jpg",
            "verdict": "fake",
            "verdictLabel": "Likely manipulated",
            "confidence": 88,
            "summary": "Strong manipulation indicators.",
            "createdAt": "2026-03-01T10:00:00+00:00",
            "completedAt": "2026-03-01T10:00:10+00:00",
        },
    ),
    _FakeDocument(
        "A2",
        {
            "requestId": "A2",
            "resultId": "R2",
            "userId": "user-a",
            "status": "success",
            "fileName": "street.png",
            "verdict": "warn",
            "verdictLabel": "Possible manipulation detected",
            "confidence": 55,
            "summary": "Mixed signals.",
            "createdAt": "2026-03-02T10:00:00+00:00",
            "completedAt": "2026-03-02T10:00:10+00:00",
        },
    ),
    _FakeDocument(
        "A3",
        {
            "requestId": "A3",
            "resultId": "R3",
            "userId": "user-a",
            "status": "completed",
            "fileName": "family.webp",
            "verdict": "real",
            "verdictLabel": "No manipulation detected",
            "confidence": 12,
            "summary": "No strong indicators.",
            "createdAt": "2026-03-03T10:00:00+00:00",
            "completedAt": "2026-03-03T10:00:10+00:00",
        },
    ),
    _FakeDocument(
        "A4",
        {
            "requestId": "A4",
            "resultId": "R4",
            "userId": "user-a",
            "status": "success",
            "fileName": "scan.jpg",
            "verdict": "fake",
            "verdictLabel": "Likely manipulated",
            "confidence": 91,
            "summary": "Synthetic artifacts found.",
            "createdAt": "2026-03-04T10:00:00+00:00",
            "completedAt": "2026-03-04T10:00:10+00:00",
        },
    ),
    _FakeDocument(
        "A5",
        {
            "requestId": "A5",
            "resultId": "R5",
            "userId": "user-a",
            "status": "success",
            "fileName": "nature.jpg",
            "verdict": "real",
            "verdictLabel": "No manipulation detected",
            "confidence": 18,
            "summary": "No strong indicators.",
            "createdAt": "2026-03-05T10:00:00+00:00",
            "completedAt": "2026-03-05T10:00:10+00:00",
        },
    ),
    _FakeDocument(
        "A6",
        {
            "requestId": "A6",
            "userId": "user-a",
            "status": "success",
            "confidence": 74,
            "createdAt": "2026-03-06T10:00:00+00:00",
            "completedAt": "2026-03-06T10:00:10+00:00",
        },
    ),
    _FakeDocument(
        "A_FAIL",
        {
            "requestId": "A_FAIL",
            "userId": "user-a",
            "status": "failure",
            "verdict": "real",
            "error": "provider error",
            "createdAt": "2026-03-07T10:00:00+00:00",
            "completedAt": "2026-03-07T10:00:10+00:00",
        },
    ),
    _FakeDocument(
        "A_PROC",
        {
            "requestId": "A_PROC",
            "userId": "user-a",
            "status": "processing",
            "createdAt": "2026-03-08T10:00:00+00:00",
            "completedAt": None,
        },
    ),
    _FakeDocument(
        "A_CANCEL",
        {
            "requestId": "A_CANCEL",
            "userId": "user-a",
            "status": "cancelled",
            "createdAt": "2026-03-09T10:00:00+00:00",
            "completedAt": "2026-03-09T10:00:05+00:00",
        },
    ),
    # User B: must never appear in User A's dashboard
    _FakeDocument(
        "B1",
        {
            "requestId": "B1",
            "resultId": "RB1",
            "userId": "user-b",
            "status": "success",
            "fileName": "secret.png",
            "verdict": "fake",
            "verdictLabel": "Likely manipulated",
            "confidence": 95,
            "summary": "User B record.",
            "createdAt": "2026-03-10T10:00:00+00:00",
            "completedAt": "2026-03-10T10:00:10+00:00",
        },
    ),
]

_FAKE_DB = _FakeDb(_SEED_DOCS)
if "firebase_config" not in sys.modules:
    fake_firebase_config = types.ModuleType("firebase_config")
    sys.modules["firebase_config"] = fake_firebase_config
sys.modules["firebase_config"].db = _FAKE_DB

# Stub forensics only when optional exifread dependency is unavailable in test env
try:
    import forensics  # noqa: F401
except ModuleNotFoundError:
    fake_forensics = types.ModuleType("forensics")
    fake_forensics.run_forensics = lambda *args, **kwargs: None
    sys.modules["forensics"] = fake_forensics

import analysis_tracking
from auth_dependency import get_current_user
from routers import analysis as analysis_router_module

analysis_tracking.analysis_requests_ref = _FAKE_DB.collection("analysis_requests")


@pytest.fixture(autouse=True)
def _use_this_modules_fake_db(monkeypatch):
    # Other test modules install their own fake collection at import time;
    # point analysis_tracking back at this module's store for every test.
    monkeypatch.setattr(
        analysis_tracking,
        "analysis_requests_ref",
        _FAKE_DB.collection("analysis_requests"),
    )


app = FastAPI()
app.include_router(analysis_router_module.router, prefix="/api")
client = TestClient(app)


def test_dashboard_requires_authentication():
    app.dependency_overrides.clear()
    response = client.get("/api/analysis/dashboard")
    history_response = client.get("/api/analysis/history")
    assert response.status_code == 401
    assert history_response.status_code == 401


def test_dashboard_stats_cover_all_completed_records_and_enforce_ownership():
    app.dependency_overrides[get_current_user] = lambda: {
        "uid": "user-a",
        "claims": {},
    }
    try:
        response = client.get("/api/analysis/dashboard?limit=3")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    body = response.json()

    # Stats reflect ALL 6 completed records for user-a (not just the 3 recent items,
    # and excluding failed/processing/cancelled and user-b's records).
    assert body["stats"] == {
        "totalAnalyzed": 6,
        "flaggedManipulated": 3,   # A1 (fake), A2 (warn), A4 (fake)
        "noStrongIndicators": 2,   # A3 (real), A5 (real)
        "unclassifiedCompleted": 1,  # A6 (legacy record without stored verdict)
    }

    # Recent list is sorted newest-first and capped to limit=3
    recent = body["recentAnalyses"]
    assert len(recent) == 3
    assert [item["requestId"] for item in recent] == ["A6", "A5", "A4"]
    assert all(item["requestId"] != "B1" for item in recent)
    assert recent[0]["verdict"] is None
    assert recent[0]["fileName"] is None
    assert recent[1]["id"] == "R5"
    assert recent[1]["fileName"] == "nature.jpg"
    assert recent[1]["verdict"] == "real"


def test_dashboard_empty_state_for_user_with_no_analyses():
    app.dependency_overrides[get_current_user] = lambda: {
        "uid": "user-empty",
        "claims": {},
    }
    try:
        response = client.get("/api/analysis/dashboard")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert response.json() == {
        "stats": {
            "totalAnalyzed": 0,
            "flaggedManipulated": 0,
            "noStrongIndicators": 0,
            "unclassifiedCompleted": 0,
        },
        "recentAnalyses": [],
    }


def test_dashboard_isolation_between_users():
    app.dependency_overrides[get_current_user] = lambda: {
        "uid": "user-b",
        "claims": {},
    }
    try:
        response = client.get("/api/analysis/dashboard")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    body = response.json()
    assert body["stats"] == {
        "totalAnalyzed": 1,
        "flaggedManipulated": 1,
        "noStrongIndicators": 0,
        "unclassifiedCompleted": 0,
    }
    assert len(body["recentAnalyses"]) == 1
    assert body["recentAnalyses"][0]["id"] == "RB1"
    assert body["recentAnalyses"][0]["fileName"] == "secret.png"


def test_history_returns_all_completed_records_for_the_signed_in_user():
    app.dependency_overrides[get_current_user] = lambda: {
        "uid": "user-a",
        "claims": {},
    }
    try:
        response = client.get("/api/analysis/history")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    history = response.json()
    assert len(history) == 6
    assert [item["requestId"] for item in history] == ["A6", "A5", "A4", "A3", "A2", "A1"]
    assert all(item["requestId"] != "B1" for item in history)


def test_delete_history_hides_owned_record_without_changing_dashboard_stats():
    _FAKE_DB.collection("analysis_requests").document("A_DELETE").set(
        {
            "requestId": "A_DELETE",
            "resultId": "R_DELETE",
            "userId": "user-delete",
            "status": "success",
            "fileName": "remove-me.png",
            "verdict": "real",
            "confidence": 8,
            "summary": "No strong indicators.",
            "createdAt": "2026-03-11T10:00:00+00:00",
            "completedAt": "2026-03-11T10:00:10+00:00",
        }
    )
    app.dependency_overrides[get_current_user] = lambda: {
        "uid": "user-delete",
        "claims": {},
    }
    try:
        delete_response = client.delete("/api/analysis/history/R_DELETE")
        history_response = client.get("/api/analysis/history")
        dashboard_response = client.get("/api/analysis/dashboard")
    finally:
        app.dependency_overrides.clear()

    assert delete_response.status_code == 200
    assert history_response.status_code == 200
    assert history_response.json() == []
    assert dashboard_response.json()["stats"]["totalAnalyzed"] == 1
    saved_record = _FAKE_DB.collection("analysis_requests")._by_id["A_DELETE"]
    assert saved_record["historyDeleted"] is True
    assert saved_record["resultId"] == "R_DELETE"


def test_complete_analysis_request_persists_classification_metadata():
    analysis_tracking.complete_analysis_request(
        "A_NEW",
        status="success",
        confidence=82,
        provider="openrouter",
        result_id="R_NEW",
        file_name="sample.png",
        verdict="fake",
        verdict_label="Likely manipulated",
        summary="Test summary.",
    )
    saved = _FAKE_DB.collection("analysis_requests")._by_id["A_NEW"]
    assert saved["status"] == "success"
    assert saved["resultId"] == "R_NEW"
    assert saved["fileName"] == "sample.png"
    assert saved["verdict"] == "fake"
    assert saved["verdictLabel"] == "Likely manipulated"
    assert saved["summary"] == "Test summary."


def _seed_named_result(request_id: str, user_id: str, file_name: str, **extra):
    _FAKE_DB.collection("analysis_requests").document(request_id).set(
        {
            "requestId": request_id,
            "resultId": f"R_{request_id}",
            "userId": user_id,
            "status": "success",
            "fileName": file_name,
            "verdict": "real",
            "confidence": 10,
            "createdAt": "2026-04-01T10:00:00+00:00",
            "completedAt": "2026-04-01T10:00:10+00:00",
            **extra,
        }
    )


def test_unique_history_name_appends_smallest_free_suffix():
    name = analysis_tracking.unique_history_name
    assert name("photo.jpg", []) == "photo.jpg"
    assert name("photo.jpg", ["photo.jpg"]) == "photo.jpg (1)"
    assert name("photo.jpg", ["photo.jpg", "photo.jpg (1)"]) == "photo.jpg (2)"
    # A gap is reused and other names are ignored.
    assert name("photo.jpg", ["photo.jpg", "photo.jpg (2)", "other.jpg"]) == "photo.jpg (1)"
    # Matching is case-sensitive.
    assert name("photo.jpg", ["PHOTO.JPG", "Photo.jpg"]) == "photo.jpg"


def test_unique_history_name_stays_within_max_length():
    limit = analysis_tracking.HISTORY_NAME_MAX_LENGTH
    long_name = "a" * (limit + 20)
    first = analysis_tracking.unique_history_name(long_name, [])
    assert first == "a" * limit
    second = analysis_tracking.unique_history_name(long_name, [first])
    assert len(second) == limit
    assert second.endswith(" (1)")


def test_assign_history_name_ignores_deleted_and_failed_records():
    user = "user-naming"
    _seed_named_result("N1", user, "cat.png")
    _seed_named_result("N2", user, "cat.png (1)", historyDeleted=True)
    _seed_named_result("N3", user, "dog.png", status="failure")

    assert analysis_tracking.assign_history_name(user, "cat.png") == "cat.png (1)"
    assert analysis_tracking.assign_history_name(user, "dog.png") == "dog.png"
    # Another user's names never count.
    assert analysis_tracking.assign_history_name("user-other", "cat.png") == "cat.png"


def test_rename_history_item_applies_custom_name_and_dedupes():
    user = "user-rename"
    _seed_named_result("M1", user, "first.png")
    _seed_named_result("M2", user, "second.png")
    app.dependency_overrides[get_current_user] = lambda: {"uid": user, "claims": {}}
    try:
        custom = client.patch("/api/analysis/history/R_M1", json={"name": "  My result  "})
        other_case = client.patch("/api/analysis/history/R_M2", json={"name": "my result"})
        clash = client.patch("/api/analysis/history/R_M2", json={"name": "My result"})
        same = client.patch("/api/analysis/history/R_M1", json={"name": "My result"})
        history = client.get("/api/analysis/history").json()
    finally:
        app.dependency_overrides.clear()

    assert custom.status_code == 200
    assert custom.json() == {"id": "R_M1", "fileName": "My result"}
    assert other_case.json()["fileName"] == "my result"
    assert clash.json()["fileName"] == "My result (1)"
    # Keeping an entry's own name does not suffix it.
    assert same.json()["fileName"] == "My result"
    assert sorted(item["fileName"] for item in history) == ["My result", "My result (1)"]


def test_deleted_history_ids_lists_only_the_users_deleted_results():
    user = "user-sync"
    _seed_named_result("S1", user, "kept.png")
    _seed_named_result("S2", user, "gone.png")
    _seed_named_result("S3", "user-sync-other", "theirs.png", historyDeleted=True)
    app.dependency_overrides.clear()
    assert client.get("/api/analysis/history/deleted").status_code == 401

    app.dependency_overrides[get_current_user] = lambda: {"uid": user, "claims": {}}
    try:
        before = client.get("/api/analysis/history/deleted")
        client.delete("/api/analysis/history/R_S2")
        after = client.get("/api/analysis/history/deleted")
    finally:
        app.dependency_overrides.clear()

    assert before.json() == {"ids": []}
    assert after.json() == {"ids": ["R_S2"]}


def test_rename_history_item_rejects_bad_names_and_foreign_results():
    _seed_named_result("O1", "user-owner", "mine.png")
    app.dependency_overrides[get_current_user] = lambda: {"uid": "user-intruder", "claims": {}}
    try:
        foreign = client.patch("/api/analysis/history/R_O1", json={"name": "stolen"})
        blank = client.patch("/api/analysis/history/R_O1", json={"name": "   "})
        too_long = client.patch(
            "/api/analysis/history/R_O1",
            json={"name": "x" * (analysis_tracking.HISTORY_NAME_MAX_LENGTH + 1)},
        )
        newline = client.patch("/api/analysis/history/R_O1", json={"name": "a\nb"})
    finally:
        app.dependency_overrides.clear()

    assert foreign.status_code == 404
    assert blank.status_code == 400
    assert too_long.status_code == 400
    assert newline.status_code == 400
    assert _FAKE_DB.collection("analysis_requests")._by_id["O1"]["fileName"] == "mine.png"
def test_complete_analysis_request_persists_reverse_and_forensics_summaries_safely():
    import json

    analysis_tracking.complete_analysis_request(
        "A_SUMMARY",
        status="success",
        confidence=70,
        provider="openrouter",
        result_id="R_SUMMARY",
        file_name="pic.jpg",
        verdict="warn",
        verdict_label="Possible manipulation",
        summary="Mixed signals.",
        reverse_search_summary={
            "status": "ok",
            "totalCount": 7,
            "exactCount": 2,
            "visualCount": 5,
            "relatedCount": 3,
        },
        forensics_summary={
            "metadata": {
                "available": True,
                "format": "JPEG",
                "width": 800,
                "height": 600,
                "mode": "RGB",
                "fileSize": 12345,
                "hasExif": True,
                "hasGps": True,
                # Unsafe fields that must never survive normalization:
                "exif": {"GPSLatitude": "51.5, -0.12", "Software": "SecretSoft"},
                "software": "SecretSoft",
                "camera_model": "SecretCam",
                "date_taken": "2026-01-01",
            },
            "ela": {
                "available": True,
                "meanError": 1.5,
                "maxError": 42.0,
                "jpegQuality": 90,
                "outlierBlockCount": 4,
                "totalBlockCount": 1875,
                "image_base64": "data:image/png;base64,SECRET",
            },
            "noise": {"available": False},
            "edges": {
                "available": True,
                "meanEdgeDensity": 9.25,
                "stdEdgeDensity": 3.5,
                "maxEdgeDensity": 99.0,
                "outlierBlockCount": 1,
                "totalBlockCount": 1875,
            },
            "c2pa": {"found": True, "claimGenerator": "Some Generator 1.0"},
        },
    )
    saved = _FAKE_DB.collection("analysis_requests")._by_id["A_SUMMARY"]

    assert saved["reverseSearchSummary"] == {
        "status": "ok",
        "totalCount": 7,
        "exactCount": 2,
        "visualCount": 5,
        "relatedCount": 3,
    }
    forensics = saved["forensicsSummary"]
    assert forensics["metadata"] == {
        "available": True,
        "format": "JPEG",
        "width": 800,
        "height": 600,
        "mode": "RGB",
        "fileSize": 12345,
        "hasExif": True,
        "hasGps": True,
    }
    assert forensics["ela"]["meanError"] == 1.5
    assert forensics["ela"]["outlierBlockCount"] == 4
    assert forensics["noise"] == {
        "available": False,
        "meanBlockVariance": None,
        "stdBlockVariance": None,
        "outlierBlockCount": None,
        "totalBlockCount": None,
    }
    assert forensics["edges"]["maxEdgeDensity"] == 99.0
    # Legacy shape (no status): kept, with status unknown.
    assert forensics["c2pa"] == {
        "available": None,
        "found": True,
        "status": None,
        "aiContent": None,
        "claimGenerator": "Some Generator 1.0",
    }

    blob = json.dumps(saved)
    for forbidden in ("SECRET", "SecretSoft", "SecretCam", "GPSLatitude", "image_base64", "2026-01-01"):
        assert forbidden not in blob


def test_complete_analysis_request_clamps_reverse_search_counts():
    analysis_tracking.complete_analysis_request(
        "A_CLAMP",
        status="success",
        reverse_search_summary={
            "status": "ok",
            "total_count": -5,
            "exact_count": 999999999,
            "visual_count": "not-a-number",
            "related_count": 4,
        },
    )
    saved = _FAKE_DB.collection("analysis_requests")._by_id["A_CLAMP"]
    summary = saved["reverseSearchSummary"]
    assert summary["totalCount"] == 0
    assert summary["exactCount"] == 1_000_000
    assert summary["visualCount"] == 0
    assert summary["relatedCount"] == 4
    assert "forensicsSummary" not in saved


def test_history_returns_summaries_and_old_records_stay_valid():
    _FAKE_DB.collection("analysis_requests").document("A_HIST_SUM").set(
        {
            "requestId": "A_HIST_SUM",
            "resultId": "R_HIST_SUM",
            "userId": "user-summary",
            "status": "success",
            "fileName": "summary.jpg",
            "verdict": "real",
            "verdictLabel": "No manipulation detected",
            "confidence": 10,
            "summary": "No strong indicators.",
            "createdAt": "2026-03-10T10:00:00+00:00",
            "completedAt": "2026-03-10T10:00:10+00:00",
            "reverseSearchSummary": {
                "status": "empty",
                "totalCount": 0,
                "exactCount": 0,
                "visualCount": 0,
                "relatedCount": 2,
            },
            "forensicsSummary": {
                "metadata": {
                    "available": True, "format": "PNG", "width": 10, "height": 20,
                    "mode": "RGBA", "fileSize": 999, "hasExif": False, "hasGps": False,
                },
                "ela": {"available": False, "meanError": None, "maxError": None,
                        "jpegQuality": None, "outlierBlockCount": None, "totalBlockCount": None},
                "noise": {"available": False, "meanBlockVariance": None,
                          "stdBlockVariance": None, "outlierBlockCount": None, "totalBlockCount": None},
                "edges": {"available": False, "meanEdgeDensity": None, "stdEdgeDensity": None,
                          "maxEdgeDensity": None, "outlierBlockCount": None, "totalBlockCount": None},
                "c2pa": {"available": True, "found": False, "status": "none", "claimGenerator": None},
            },
        }
    )
    app.dependency_overrides[get_current_user] = lambda: {
        "uid": "user-summary",
        "claims": {},
    }
    try:
        history_response = client.get("/api/analysis/history")
        dashboard_response = client.get("/api/analysis/dashboard")
    finally:
        app.dependency_overrides.clear()

    assert history_response.status_code == 200
    [item] = history_response.json()
    assert item["reverseSearchSummary"]["status"] == "empty"
    assert item["reverseSearchSummary"]["relatedCount"] == 2
    assert item["forensicsSummary"]["metadata"]["width"] == 10
    assert item["forensicsSummary"]["c2pa"] == {
        "available": True,
        "found": False,
        "status": "none",
        "aiContent": None,
        "claimGenerator": None,
    }

    # Dashboard shares the summarizer but must not carry detailed forensics.
    [recent] = dashboard_response.json()["recentAnalyses"]
    assert recent["reverseSearchSummary"]["totalCount"] == 0
    assert "forensicsSummary" not in recent


def test_history_summaries_are_none_for_legacy_records_without_them():
    app.dependency_overrides[get_current_user] = lambda: {
        "uid": "user-a",
        "claims": {},
    }
    try:
        response = client.get("/api/analysis/history")
    finally:
        app.dependency_overrides.clear()
    assert response.status_code == 200
    legacy = [item for item in response.json() if item["requestId"] == "A1"]
    assert legacy and legacy[0]["reverseSearchSummary"] is None
    assert legacy[0]["forensicsSummary"] is None
