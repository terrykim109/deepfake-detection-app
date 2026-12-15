from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query, status
from firebase_admin import auth

from analysis_limits import get_usage
from auth_dependency import get_current_user
from config import TEMP_UPLOAD_DIR
from firebase_config import db
from helpers import log_event
from temp_images import delete_temp_image, get_temp_meta

router = APIRouter(tags=["account"])

CONFIRM_PHRASE = "DELETE"
_BATCH_SIZE = 400  # Firestore allows 500 writes per batch
# The "active" flag stays set if the server stops mid-analysis, so it only counts for a short time
_ANALYSIS_WINDOW = timedelta(minutes=5)

# Everything stored about a user. Keep in step with new collections.
_OWNED_RECORDS = (  # (collection, field holding the user id)
    ("analysis_requests", "userId"),
    ("audit_logs", "user_id"),
    ("usernames", "user_id"),  # frees the name for someone else
)
# Documents named after the user id. `users` goes last: auth_dependency recreates it if missing.
_OWNED_DOCUMENTS = ("analysis_usage", "summary_usage", "users")


def _analysis_running(user_id: str) -> bool:
    usage = get_usage(user_id)
    if not usage["active"] or not usage["request_timestamps"]:
        return False
    latest = max(datetime.fromisoformat(stamp) for stamp in usage["request_timestamps"])
    return datetime.now(timezone.utc) - latest < _ANALYSIS_WINDOW


def _delete_upload_records(user_id: str) -> None:
    """Photos are deleted within a minute, but temp_images keeps a record (user id, file name) of each."""
    for record in Path(TEMP_UPLOAD_DIR).glob("IMG*.json"):
        if (get_temp_meta(record.stem) or {}).get("user_id") == user_id:
            # The photo first: without its record, nothing would know to delete it
            delete_temp_image(record.stem, reason="account_deleted")
            record.unlink(missing_ok=True)


def _delete_user_data(user_id: str) -> None:
    _delete_upload_records(user_id)
    for collection, field in _OWNED_RECORDS:
        query = db.collection(collection).where(field, "==", user_id).limit(_BATCH_SIZE)
        while docs := list(query.stream()):
            batch = db.batch()
            for doc in docs:
                batch.delete(doc.reference)
            batch.commit()
    for collection in _OWNED_DOCUMENTS:
        db.collection(collection).document(user_id).delete()


# Not async: the Firebase calls block, so FastAPI runs this in a worker thread.
@router.delete("/account")
def delete_account(
    confirm: str = Query(""),
    user: dict = Depends(get_current_user),
):
    """Permanently delete the signed-in user's account and everything stored about them.

    Safe to repeat: the login is deleted last, so if a step fails the user can log in and retry.
    """
    user_id = user["uid"]
    if confirm != CONFIRM_PHRASE:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Type {CONFIRM_PHRASE} to confirm.",
        )
    # Same rule as PUT /admin/users/{id}/admin, so the app can't lose its last admin this way
    if (user.get("claims") or {}).get("admin"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ask another admin to remove your admin access before deleting your account.",
        )

    try:
        running = _analysis_running(user_id)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Could not delete your account right now. Nothing was deleted. Please try again.",
        ) from exc
    if running:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An analysis is still running. Please wait for it to finish, then try again.",
        )

    try:
        # Ends every session first, so no other tab or device can write new data meanwhile
        auth.revoke_refresh_tokens(user_id)
        _delete_user_data(user_id)
        auth.delete_user(user_id)
    except Exception as exc:
        print(f"[account] deletion failed: {type(exc).__name__}: {exc}")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Your account could not be fully deleted. Please log in again and retry.",
        ) from exc

    try:
        log_event("account_deleted", "A user deleted their account")  # no id: nothing may point to them
    except Exception:
        pass
    return {"ok": True}
