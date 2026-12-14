# helpers.py

from datetime import datetime, timezone
import uuid

from firebase_config import db
from schemas import UserResponse

audit_logs_ref = db.collection("audit_logs")

def now_iso() -> str:
    """Return current UTC time as ISO 8601 string."""
    return datetime.now(timezone.utc).isoformat()

def generate_id(prefix: str) -> str:
    """Generate a short unique ID with a prefix (e.g., U001, R001)."""
    return f"{prefix}{uuid.uuid4().hex[:8].upper()}"

def user_from_doc(doc_id: str, data: dict | None = None) -> UserResponse:
    """Build a UserResponse from a Firestore user document."""
    data = data or {}
    return UserResponse(
        id=doc_id,
        user_id=data.get("user_id") or doc_id,
        email=data.get("email") or "",
        display_name=data.get("display_name"),
        username=data.get("username") or "",
        first_name=data.get("first_name") or "",
        last_name=data.get("last_name") or "",
        phone=data.get("phone") or data.get("phone_number") or data.get("phoneNumber") or "",
        auth_provider=data.get("auth_provider") or "local",
        created_at=data.get("created_at") or "",
        save_history=data.get("save_history") if isinstance(data.get("save_history"), bool) else True,
        metadata=data.get("metadata") or {},
    )


def log_event(
    event_type: str,
    description: str,
    user_id: str | None = None,
    meta: dict | None = None
) -> None:
    """Write an entry to the audit log collection."""
    doc = {
        "log_id": generate_id("L"),
        "user_id": user_id,
        "event_type": event_type,
        "event_description": description,
        "timestamp": now_iso(),
        "metadata": meta or {}
    }
    audit_logs_ref.add(doc)