import sys
import types

from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient


class _FakeDocument:
    def __init__(self, doc_id: str, data: dict):
        self.id = doc_id
        self._data = data

    def to_dict(self):
        return dict(self._data)


class _FakeDocRef:
    def __init__(self, store: dict, doc_id: str):
        self._store = store
        self.id = doc_id

    def get(self):
        data = self._store.get(self.id)

        class _Snap:
            def __init__(self, payload):
                self._payload = payload

            @property
            def exists(self):
                return self._payload is not None

            def to_dict(self):
                return dict(self._payload) if self._payload is not None else None

        return _Snap(data)

    def set(self, data: dict, merge: bool = False):
        if merge and self.id in self._store:
            current = dict(self._store[self.id])
            current.update(data)
            self._store[self.id] = current
        else:
            self._store[self.id] = dict(data)


class _FakeCollection:
    def __init__(self, documents=None):
        self.documents = documents or []
        self._by_id = {doc.id: doc.to_dict() for doc in self.documents}

    def stream(self):
        return iter(self.documents)

    def document(self, doc_id: str):
        return _FakeDocRef(self._by_id, doc_id)

    def add(self, doc: dict):
        doc_id = f"auto-{len(self._by_id)}"
        self._by_id[doc_id] = dict(doc)
        return None, _FakeDocRef(self._by_id, doc_id)


class _FakeDb:
    def __init__(self):
        self.collections = {
            "adminMetrics": _FakeCollection(),
            "analysis_requests": _FakeCollection(
                [
                    _FakeDocument(
                        "a1",
                        {
                            "createdAt": "2026-01-05T00:00:00+00:00",
                            "status": "success",
                            "diagnosticError": "openai/model: HTTP 429: rate limit",
                        },
                    )
                ]
            ),
            "users": _FakeCollection(),
            "audit_logs": _FakeCollection(),
            "site_content": _FakeCollection(),
        }

    def collection(self, name):
        if name not in self.collections:
            self.collections[name] = _FakeCollection()
        return self.collections[name]


_FAKE_DB = _FakeDb()
if "firebase_config" not in sys.modules:
    fake_firebase_config = types.ModuleType("firebase_config")
    sys.modules["firebase_config"] = fake_firebase_config
sys.modules["firebase_config"].db = _FAKE_DB

from auth_dependency import get_current_user, require_admin
from routers import admin as admin_module
import analysis_tracking

# Rebind import-time Firestore handles onto this module's seeded fake.
admin_module.db = _FAKE_DB
analysis_tracking.analysis_requests_ref = _FAKE_DB.collection("analysis_requests")
admin_module.analysis_requests_ref = analysis_tracking.analysis_requests_ref
router = admin_module.router

app = FastAPI()
app.include_router(router, prefix="/api")
client = TestClient(app)


def test_admin_usage_requires_admin():
    app.dependency_overrides[get_current_user] = lambda: {
        "uid": "regular",
        "claims": {},
    }
    try:
        response = client.get("/api/admin/usage")
    finally:
        app.dependency_overrides.clear()
    assert response.status_code == 403


def test_admin_usage_reads_analysis_records_for_daily_interval():
    app.dependency_overrides[require_admin] = lambda: {
        "uid": "admin",
        "claims": {"admin": True},
    }
    try:
        response = client.get("/api/admin/usage?interval=daily")
    finally:
        app.dependency_overrides.clear()
    assert response.status_code == 200
    assert response.json()["totals"]["totalAnalyses"] == 1


def test_admin_usage_rejects_invalid_interval():
    app.dependency_overrides[require_admin] = lambda: {
        "uid": "admin",
        "claims": {"admin": True},
    }
    try:
        response = client.get("/api/admin/usage?interval=yearly")
    finally:
        app.dependency_overrides.clear()
    assert response.status_code == 400


def test_admin_analyses_returns_metadata_records():
    app.dependency_overrides[require_admin] = lambda: {
        "uid": "admin",
        "claims": {"admin": True},
    }
    try:
        response = client.get("/api/admin/analyses")
    finally:
        app.dependency_overrides.clear()
    assert response.status_code == 200
    assert response.json()["analyses"][0]["requestId"] == "a1"


def test_admin_analysis_detail_returns_record():
    app.dependency_overrides[require_admin] = lambda: {
        "uid": "admin",
        "claims": {"admin": True},
    }
    try:
        response = client.get("/api/admin/analyses/a1")
    finally:
        app.dependency_overrides.clear()
    assert response.status_code == 200
    assert response.json()["requestId"] == "a1"
    assert "HTTP 429" in response.json()["diagnosticError"]


def test_admin_analysis_detail_returns_404_for_unknown_id():
    app.dependency_overrides[require_admin] = lambda: {
        "uid": "admin",
        "claims": {"admin": True},
    }
    try:
        response = client.get("/api/admin/analyses/missing")
    finally:
        app.dependency_overrides.clear()
    assert response.status_code == 404


class _FakeAccount:
    def __init__(self, uid, email, claims=None):
        self.uid = uid
        self.email = email
        self.display_name = None
        self.email_verified = True
        self.custom_claims = dict(claims or {})
        self.user_metadata = None
        self.disabled = False


def _stub_auth(monkeypatch, accounts):
    import scripts.set_admin_claim as claim_module

    def get_user(uid):
        if uid not in accounts:
            raise admin_module.auth.UserNotFoundError("missing")
        return accounts[uid]

    class _Page:
        def __init__(self, users):
            self.users = users

        def get_next_page(self):
            return None

    def set_claims(uid, claims):
        accounts[uid].custom_claims = dict(claims or {})

    monkeypatch.setattr(claim_module.auth, "get_user", get_user)
    monkeypatch.setattr(admin_module.auth, "get_user", get_user)
    monkeypatch.setattr(claim_module.auth, "list_users", lambda: _Page(list(accounts.values())))
    monkeypatch.setattr(claim_module.auth, "set_custom_user_claims", set_claims)


def _as_admin(uid="admin-1"):
    app.dependency_overrides[require_admin] = lambda: {"uid": uid, "claims": {"admin": True}}


def test_set_user_admin_grants_and_revokes(monkeypatch):
    target = _FakeAccount("user-2", "two@example.com", {"team": "ops"})
    accounts = {"admin-1": _FakeAccount("admin-1", "a@example.com", {"admin": True}), "user-2": target}
    _stub_auth(monkeypatch, accounts)
    _as_admin()
    try:
        granted = client.put("/api/admin/users/user-2/admin", json={"admin": True})
        revoked = client.put("/api/admin/users/user-2/admin", json={"admin": False})
    finally:
        app.dependency_overrides.clear()

    assert granted.status_code == 200
    assert granted.json()["role"] == "admin"
    assert granted.json()["email"] == "two@example.com"
    assert revoked.status_code == 200
    assert revoked.json()["role"] == "user"
    assert target.custom_claims == {"team": "ops"}


def test_set_user_admin_unknown_user_404(monkeypatch):
    _stub_auth(monkeypatch, {"admin-1": _FakeAccount("admin-1", "a@example.com", {"admin": True})})
    _as_admin()
    try:
        response = client.put("/api/admin/users/missing/admin", json={"admin": True})
    finally:
        app.dependency_overrides.clear()
    assert response.status_code == 404


def test_set_user_admin_cannot_demote_self(monkeypatch):
    _stub_auth(monkeypatch, {"admin-1": _FakeAccount("admin-1", "a@example.com", {"admin": True})})
    _as_admin("admin-1")
    try:
        response = client.put("/api/admin/users/admin-1/admin", json={"admin": False})
    finally:
        app.dependency_overrides.clear()
    assert response.status_code == 400
    assert "own admin" in response.json()["detail"]


def test_set_user_admin_requires_admin(monkeypatch):
    _stub_auth(monkeypatch, {"user-2": _FakeAccount("user-2", "two@example.com")})
    app.dependency_overrides[get_current_user] = lambda: {"uid": "regular", "claims": {}}
    try:
        response = client.put("/api/admin/users/user-2/admin", json={"admin": True})
    finally:
        app.dependency_overrides.clear()
    assert response.status_code == 403


def test_set_user_admin_enforces_five_admin_cap(monkeypatch):
    accounts = {f"admin-{i}": _FakeAccount(f"admin-{i}", f"{i}@example.com", {"admin": True}) for i in range(1, 6)}
    accounts["user-9"] = _FakeAccount("user-9", "nine@example.com")
    _stub_auth(monkeypatch, accounts)
    _as_admin("admin-1")
    try:
        response = client.put("/api/admin/users/user-9/admin", json={"admin": True})
    finally:
        app.dependency_overrides.clear()
    assert response.status_code == 400
    assert "limit" in response.json()["detail"]
