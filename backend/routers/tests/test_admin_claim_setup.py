import sys
import types

import pytest


if "firebase_config" not in sys.modules:
    fake_firebase_config = types.ModuleType("firebase_config")
    fake_firebase_config.db = types.SimpleNamespace()
    sys.modules["firebase_config"] = fake_firebase_config

from scripts import set_admin_claim


class _User:
    def __init__(self, uid, email, claims=None):
        self.uid = uid
        self.email = email
        self.custom_claims = claims or {}


class _Page:
    def __init__(self, users, next_page=None):
        self.users = users
        self._next_page = next_page

    def get_next_page(self):
        return self._next_page


def test_grant_preserves_existing_claims_and_sets_admin(monkeypatch):
    selected = _User("uid-1", "admin@example.com", {"team": "ops"})
    calls = []

    monkeypatch.setattr(set_admin_claim.auth, "get_user_by_email", lambda email: selected)
    monkeypatch.setattr(
        set_admin_claim.auth,
        "list_users",
        lambda: _Page([_User("uid-2", "other@example.com")]),
    )
    monkeypatch.setattr(
        set_admin_claim.auth,
        "set_custom_user_claims",
        lambda uid, claims: calls.append((uid, claims)),
    )

    assert set_admin_claim.grant_admin_claims([" ADMIN@example.com "]) == ["uid-1"]
    assert calls == [("uid-1", {"team": "ops", "admin": True})]


def test_grant_rejects_unknown_account(monkeypatch):
    monkeypatch.setattr(
        set_admin_claim.auth,
        "get_user_by_email",
        lambda email: (_ for _ in ()).throw(set_admin_claim.auth.UserNotFoundError("missing")),
    )

    with pytest.raises(ValueError, match="No Firebase Authentication account"):
        set_admin_claim.grant_admin_claims(["missing@example.com"])


def test_grant_rejects_more_than_five_total_admins(monkeypatch):
    selected = _User("uid-6", "sixth@example.com")
    current_admins = [_User(f"uid-{index}", f"{index}@example.com", {"admin": True}) for index in range(1, 6)]
    monkeypatch.setattr(set_admin_claim.auth, "get_user_by_email", lambda email: selected)
    monkeypatch.setattr(
        set_admin_claim.auth,
        "list_users",
        lambda: _Page(current_admins),
    )

    with pytest.raises(ValueError, match="exceed the limit"):
        set_admin_claim.grant_admin_claims(["sixth@example.com"])


def test_revoke_removes_admin_and_preserves_other_claims(monkeypatch):
    selected = _User("uid-1", "admin@example.com", {"team": "ops", "admin": True})
    calls = []

    monkeypatch.setattr(set_admin_claim.auth, "get_user_by_email", lambda email: selected)
    monkeypatch.setattr(
        set_admin_claim.auth,
        "set_custom_user_claims",
        lambda uid, claims: calls.append((uid, claims)),
    )

    assert set_admin_claim.revoke_admin_claims(["admin@example.com"]) == ["uid-1"]
    assert calls == [("uid-1", {"team": "ops"})]


def test_revoke_skips_accounts_without_admin_claim(monkeypatch):
    selected = _User("uid-1", "user@example.com", {"team": "ops"})
    calls = []

    monkeypatch.setattr(set_admin_claim.auth, "get_user_by_email", lambda email: selected)
    monkeypatch.setattr(
        set_admin_claim.auth,
        "set_custom_user_claims",
        lambda uid, claims: calls.append((uid, claims)),
    )

    assert set_admin_claim.revoke_admin_claims(["user@example.com"]) == []
    assert calls == []


def test_grant_by_uid_preserves_existing_claims(monkeypatch):
    selected = _User("uid-9", "new-admin@example.com", {"team": "ops"})
    calls = []
    monkeypatch.setattr(set_admin_claim.auth, "get_user", lambda uid: selected)
    monkeypatch.setattr(set_admin_claim.auth, "list_users", lambda: _Page([]))
    monkeypatch.setattr(
        set_admin_claim.auth,
        "set_custom_user_claims",
        lambda uid, claims: calls.append((uid, claims)),
    )
    assert set_admin_claim.grant_admin_claims_to_uids(["uid-9"]) == ["uid-9"]
    assert calls == [("uid-9", {"team": "ops", "admin": True})]


def test_grant_by_uid_rejects_unknown_and_over_cap(monkeypatch):
    def missing(uid):
        raise set_admin_claim.auth.UserNotFoundError("missing")

    monkeypatch.setattr(set_admin_claim.auth, "get_user", missing)
    with pytest.raises(ValueError, match="No Firebase Authentication account"):
        set_admin_claim.grant_admin_claims_to_uids(["nope"])

    selected = _User("uid-6", "sixth@example.com")
    current_admins = [_User(f"uid-{i}", f"{i}@example.com", {"admin": True}) for i in range(1, 6)]
    monkeypatch.setattr(set_admin_claim.auth, "get_user", lambda uid: selected)
    monkeypatch.setattr(set_admin_claim.auth, "list_users", lambda: _Page(current_admins))
    with pytest.raises(ValueError, match="exceed the limit"):
        set_admin_claim.grant_admin_claims_to_uids(["uid-6"])


def test_revoke_by_uid_preserves_other_claims(monkeypatch):
    selected = _User("uid-1", "admin@example.com", {"team": "ops", "admin": True})
    calls = []
    monkeypatch.setattr(set_admin_claim.auth, "get_user", lambda uid: selected)
    monkeypatch.setattr(
        set_admin_claim.auth,
        "set_custom_user_claims",
        lambda uid, claims: calls.append((uid, claims)),
    )
    assert set_admin_claim.revoke_admin_claims_from_uids(["uid-1"]) == ["uid-1"]
    assert calls == [("uid-1", {"team": "ops"})]

    plain = _User("uid-2", "user@example.com", {"team": "ops"})
    monkeypatch.setattr(set_admin_claim.auth, "get_user", lambda uid: plain)
    assert set_admin_claim.revoke_admin_claims_from_uids(["uid-2"]) == []
