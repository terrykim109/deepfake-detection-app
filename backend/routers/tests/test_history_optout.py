import sys
import types

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient


class _Snap:
    def __init__(self, data):
        self.exists = data is not None
        self._data = data

    def to_dict(self):
        return dict(self._data) if self._data is not None else None


class _DocRef:
    def __init__(self, store, doc_id):
        self._store = store
        self.id = doc_id

    def get(self):
        return _Snap(self._store.get(self.id))

    def set(self, data, merge=False):
        if merge and self.id in self._store:
            current = dict(self._store[self.id])
            current.update(data)
            self._store[self.id] = current
        else:
            self._store[self.id] = dict(data)


class _Collection:
    def __init__(self, store):
        self._store = store

    def document(self, doc_id):
        return _DocRef(self._store, doc_id)


class _Db:
    def collection(self, name):
        return _Collection({})


if "firebase_config" not in sys.modules:
    fake_firebase_config = types.ModuleType("firebase_config")
    fake_firebase_config.db = _Db()
    sys.modules["firebase_config"] = fake_firebase_config

import analysis_tracking  # noqa: E402
from auth_dependency import get_current_user  # noqa: E402
from routers import users as users_router  # noqa: E402


@pytest.fixture
def stores(monkeypatch):
    users_store: dict = {}
    requests_store: dict = {}
    monkeypatch.setattr(analysis_tracking, "users_ref", _Collection(users_store))
    monkeypatch.setattr(
        analysis_tracking, "analysis_requests_ref", _Collection(requests_store)
    )
    monkeypatch.setattr(users_router, "users_ref", _Collection(users_store))

    def fake_claim(user_id, name, profile=None):
        doc = users_store.setdefault(user_id, {})
        if profile:
            doc.update(profile)
        doc["username"] = name
        doc["display_name"] = name

    monkeypatch.setattr(users_router, "claim_username", fake_claim)
    return users_store, requests_store


@pytest.fixture
def client():
    app = FastAPI()
    app.include_router(users_router.router, prefix="/api")
    app.dependency_overrides[get_current_user] = lambda: {"uid": "u1"}
    yield TestClient(app)
    app.dependency_overrides.clear()


# --- analysis_tracking enforcement -------------------------------------------

def test_missing_user_doc_defaults_to_saving_history(stores):
    assert analysis_tracking.user_saves_history("u1") is True


def test_opted_out_user_is_not_recorded(stores):
    users_store, requests_store = stores
    users_store["u1"] = {"save_history": False}

    assert analysis_tracking.user_saves_history("u1") is False
    assert analysis_tracking.create_analysis_request("u1") is None
    assert requests_store == {}

    # Completing a skipped (None) request must be a harmless no-op.
    analysis_tracking.complete_analysis_request(None, status="success")
    assert requests_store == {}


def test_opted_in_user_is_recorded(stores):
    users_store, requests_store = stores
    users_store["u1"] = {"save_history": True}

    request_id = analysis_tracking.create_analysis_request("u1")
    assert request_id in requests_store
    analysis_tracking.complete_analysis_request(request_id, status="success")
    assert requests_store[request_id]["status"] == "success"


# --- profile endpoint ---------------------------------------------------------

def test_profile_update_can_opt_out_and_back_in(stores, client):
    stores[0]["u1"] = {"username": "alex1", "email": "a@example.com", "save_history": True}

    response = client.put(
        "/api/users/u1/profile",
        json={"username": "alex1", "email": "a@example.com", "save_history": False},
    )
    assert response.status_code == 200
    assert response.json()["save_history"] is False
    assert stores[0]["u1"]["save_history"] is False

    response = client.put(
        "/api/users/u1/profile",
        json={"username": "alex1", "email": "a@example.com", "save_history": True},
    )
    assert response.json()["save_history"] is True


def test_profile_update_without_save_history_preserves_opt_out(stores, client):
    stores[0]["u1"] = {"username": "alex1", "email": "a@example.com", "save_history": False}

    response = client.put(
        "/api/users/u1/profile",
        json={"username": "alex1", "email": "a@example.com"},
    )
    assert response.status_code == 200
    assert response.json()["save_history"] is False
    assert stores[0]["u1"]["save_history"] is False


def test_sync_preserves_existing_opt_out(stores, client):
    stores[0]["u1"] = {
        "username": "alex1",
        "email": "a@example.com",
        "save_history": False,
    }

    response = client.post(
        "/api/users/sync",
        json={"email": "a@example.com", "display_name": "Alex"},
    )
    assert response.status_code == 200
    assert response.json()["save_history"] is False
    assert stores[0]["u1"]["save_history"] is False
