import sys
import types
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient


class _Ref:
    def __init__(self, store, key):
        self.store, self.key = store, key

    def delete(self):
        self.store.pop(self.key, None)


class _Query:
    def __init__(self, store, field, value, size=None):
        self.store, self.field, self.value, self.size = store, field, value, size

    def limit(self, size):
        return _Query(self.store, self.field, self.value, size)

    def stream(self):
        keys = [k for k, v in self.store.items() if v.get(self.field) == self.value]
        return iter([types.SimpleNamespace(reference=_Ref(self.store, k)) for k in keys[: self.size]])


class _Collection:
    def __init__(self, store):
        self.store = store

    def where(self, field, op, value):
        assert op == "=="
        return _Query(self.store, field, value)

    def document(self, key):
        return _Ref(self.store, key)


class _Batch:
    def __init__(self):
        self.refs = []

    def delete(self, ref):
        self.refs.append(ref)

    def commit(self):
        assert len(self.refs) <= 500  # Firestore's limit
        for ref in self.refs:
            ref.delete()


class _Db:
    def __init__(self, data=None):
        self.data = data or {}

    def collection(self, name):
        return _Collection(self.data.setdefault(name, {}))

    def batch(self):
        return _Batch()


if "firebase_config" not in sys.modules:
    _fake = types.ModuleType("firebase_config")
    _fake.db = _Db()
    sys.modules["firebase_config"] = _fake

import temp_images  # noqa: E402
from auth_dependency import get_current_user  # noqa: E402
from routers import account  # noqa: E402

app = FastAPI()
app.include_router(account.router, prefix="/api")
client = TestClient(app)


def _seed():
    def both(make):
        return {f"{uid}-{i}": make(uid) for uid in ("me", "other") for i in range(2)}

    return {
        "analysis_requests": both(lambda uid: {"userId": uid}),
        "audit_logs": both(lambda uid: {"user_id": uid}),
        "usernames": {"u_mine": {"user_id": "me"}, "u_theirs": {"user_id": "other"}},
        "analysis_usage": {"me": {}, "other": {}},
        "summary_usage": {"me": {}, "other": {}},
        "users": {"me": {}, "other": {}},
    }


@pytest.fixture
def env(monkeypatch, tmp_path):
    """A signed-in user "me" next to another user's data; `calls` records the order of steps."""
    state = types.SimpleNamespace(db=_Db(_seed()), calls=[], claims={}, usage={"active": False, "request_timestamps": []})
    monkeypatch.setattr(account, "db", state.db)
    monkeypatch.setattr(account, "TEMP_UPLOAD_DIR", str(tmp_path))
    monkeypatch.setattr(temp_images, "TEMP_UPLOAD_DIR", str(tmp_path))
    state.uploads = tmp_path
    monkeypatch.setattr(account, "get_usage", lambda uid: state.usage)
    monkeypatch.setattr(account, "log_event", lambda *a, **k: state.calls.append(("log", a, k)))
    monkeypatch.setattr(account.auth, "revoke_refresh_tokens", lambda uid: state.calls.append(("revoke", uid)))

    def delete_user(uid):
        state.calls.append(("delete_user", uid, uid in state.db.data["users"]))

    monkeypatch.setattr(account.auth, "delete_user", delete_user)
    app.dependency_overrides[get_current_user] = lambda: {"uid": "me", "claims": state.claims}
    yield state
    app.dependency_overrides.clear()


def _delete(confirm="DELETE"):
    return client.delete("/api/account", params={"confirm": confirm})


def test_requires_login():
    app.dependency_overrides.clear()
    assert _delete().status_code == 401


@pytest.mark.parametrize("phrase", ["", "delete", "DELETE ", "yes"])
def test_wrong_phrase_deletes_nothing(env, phrase):
    assert _delete(phrase).status_code == 400
    assert env.db.data == _seed() and env.calls == []


def test_removes_all_of_this_users_data_and_nobody_elses(env):
    assert _delete().json() == {"ok": True}
    assert env.db.data == {
        "analysis_requests": {"other-0": {"userId": "other"}, "other-1": {"userId": "other"}},
        "audit_logs": {"other-0": {"user_id": "other"}, "other-1": {"user_id": "other"}},
        "usernames": {"u_theirs": {"user_id": "other"}},
        "analysis_usage": {"other": {}},
        "summary_usage": {"other": {}},
        "users": {"other": {}},
    }


def test_sessions_end_first_and_the_login_goes_last(env):
    _delete()
    assert [c[0] for c in env.calls] == ["revoke", "delete_user", "log"]
    assert env.calls[1] == ("delete_user", "me", False)  # profile already gone by then


def test_the_audit_entry_does_not_identify_the_user(env):
    _delete()
    _, args, kwargs = env.calls[-1]
    assert "me" not in args[1:] and not kwargs


def test_large_histories_are_deleted_in_batches(env):
    env.db.data["analysis_requests"] = {f"r{i}": {"userId": "me"} for i in range(1001)}
    assert _delete().status_code == 200
    assert env.db.data["analysis_requests"] == {}


def test_removes_this_users_upload_records_and_photos(env):
    def upload(uid):
        return temp_images.store_temp_image(user_id=uid, filename=f"{uid}.jpg", content_type="image/jpeg", data=b"x")

    analyzed, abandoned, theirs = upload("me"), upload("me"), upload("other")
    temp_images.delete_temp_image(analyzed["image_id"], reason="analysis_complete")  # leaves its record
    assert _delete().status_code == 200
    left = sorted(path.name for path in env.uploads.iterdir())
    assert left == [f"{theirs['image_id']}.json", f"{theirs['image_id']}__other.jpg"]


def test_admins_must_be_demoted_first(env):
    env.claims = {"admin": True}
    response = _delete()
    assert response.status_code == 400 and "another admin" in response.json()["detail"]
    assert env.db.data == _seed() and env.calls == []


def test_blocked_while_an_analysis_is_running(env):
    env.usage = {"active": True, "request_timestamps": [datetime.now(timezone.utc).isoformat()]}
    assert _delete().status_code == 409
    assert env.db.data == _seed() and env.calls == []


def test_a_stuck_analysis_does_not_block_deletion_forever(env):
    old = datetime.now(timezone.utc) - timedelta(minutes=10)
    env.usage = {"active": True, "request_timestamps": [old.isoformat()]}
    assert _delete().status_code == 200


def test_a_failure_keeps_the_login_so_the_user_can_retry(env, monkeypatch):
    def fail(uid):
        raise RuntimeError("firestore down")

    with monkeypatch.context() as patch:
        patch.setattr(account, "_delete_user_data", fail)
        response = _delete()
    assert response.status_code == 503
    assert "firestore" not in response.text
    assert "delete_user" not in [c[0] for c in env.calls]

    assert _delete().status_code == 200  # retry works
