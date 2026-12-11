from __future__ import annotations

from typing import Any, Iterable

from firebase_config import db
from helpers import generate_id, now_iso

analysis_requests_ref = db.collection("analysis_requests")

_COMPLETED_STATUSES = {"success", "completed"}
_VALID_VERDICTS = {"real", "warn", "fake"}
HISTORY_NAME_MAX_LENGTH = 150


def create_analysis_request(user_id: str) -> str:
    request_id = generate_id("A")
    started_at = now_iso()
    analysis_requests_ref.document(request_id).set(
        {
            "requestId": request_id,
            "userId": user_id,
            "status": "processing",
            "createdAt": started_at,
            "startedAt": started_at,
            "completedAt": None,
        }
    )
    return request_id


def complete_analysis_request(
    request_id: str,
    *,
    status: str,
    confidence: int | None = None,
    error: str | None = None,
    provider: str | None = None,
    reverse_search_status: str | None = None,
    forensics_status: str | None = None,
    diagnostic_error: str | None = None,
    result_id: str | None = None,
    file_name: str | None = None,
    original_file_name: str | None = None,
    verdict: str | None = None,
    verdict_label: str | None = None,
    summary: str | None = None,
) -> None:
    payload: dict[str, Any] = {
        "status": status,
        "completedAt": now_iso(),
    }
    if confidence is not None:
        payload["confidence"] = confidence
    if error:
        payload["error"] = error[:500]
    if provider:
        payload["provider"] = provider[:100]
    if reverse_search_status:
        payload["reverseSearchStatus"] = (
            "completed"
            if str(reverse_search_status).lower() in {"ok", "empty", "success", "completed"}
            else reverse_search_status[:100]
        )
    if forensics_status:
        payload["forensicsStatus"] = (
            "completed"
            if str(forensics_status).lower() in {"ok", "success", "completed"}
            else forensics_status[:100]
        )
    if diagnostic_error:
        payload["diagnosticError"] = diagnostic_error[:1500]
    if result_id:
        payload["resultId"] = result_id[:100]
    if file_name:
        payload["fileName"] = file_name[:HISTORY_NAME_MAX_LENGTH]
    if original_file_name:
        payload["originalFileName"] = original_file_name[:HISTORY_NAME_MAX_LENGTH]
    if verdict:
        normalized_verdict = str(verdict).strip().lower()
        if normalized_verdict in _VALID_VERDICTS:
            payload["verdict"] = normalized_verdict
    if verdict_label:
        payload["verdictLabel"] = verdict_label[:100]
    if summary:
        payload["summary"] = summary[:1000]
    analysis_requests_ref.document(request_id).set(payload, merge=True)


def get_user_analysis_records(user_id: str) -> list[dict[str, Any]]:
    """Return analysis_requests documents owned by the authenticated user."""
    query = analysis_requests_ref.where("userId", "==", user_id)
    records: list[dict[str, Any]] = []
    for doc in query.stream():
        data = doc.to_dict() or {}
        if data.get("userId") != user_id:
            continue
        data.setdefault("requestId", doc.id)
        records.append(data)
    return records


def summarize_user_analyses(
    records: Iterable[dict[str, Any]],
    *,
    recent_limit: int = 5,
) -> dict[str, Any]:
    """
    Calculate dashboard statistics and recent analyses from all of a user's
    analysis_requests records (1 image per completed request).

    Only completed, usable detection records (status in {"success", "completed"})
    are counted. Failed, pending, and cancelled records are excluded.
    """
    completed: list[dict[str, Any]] = []
    flagged_manipulated = 0
    no_strong_indicators = 0
    unclassified_completed = 0

    for record in records:
        record_status = str(record.get("status") or "").strip().lower()
        if record_status not in _COMPLETED_STATUSES:
            continue

        completed.append(record)
        verdict = str(record.get("verdict") or "").strip().lower()
        if verdict in {"fake", "warn"}:
            flagged_manipulated += 1
        elif verdict == "real":
            no_strong_indicators += 1
        else:
            unclassified_completed += 1

    completed.sort(
        key=lambda item: str(item.get("completedAt") or item.get("createdAt") or ""),
        reverse=True,
    )

    recent_analyses: list[dict[str, Any]] = []
    for record in completed[: max(0, recent_limit)]:
        raw_verdict = str(record.get("verdict") or "").strip().lower()
        verdict = raw_verdict if raw_verdict in _VALID_VERDICTS else None
        result_id = record.get("resultId")
        request_id = record.get("requestId")
        recent_analyses.append(
            {
                "id": result_id or request_id or "",
                "requestId": request_id,
                "resultId": result_id,
                "fileName": record.get("fileName") or None,
                "verdict": verdict,
                "verdictLabel": record.get("verdictLabel") or None,
                "confidence": record.get("confidence"),
                "summary": record.get("summary") or None,
                "createdAt": record.get("completedAt") or record.get("createdAt"),
            }
        )

    return {
        "stats": {
            "totalAnalyzed": len(completed),
            "flaggedManipulated": flagged_manipulated,
            "noStrongIndicators": no_strong_indicators,
            "unclassifiedCompleted": unclassified_completed,
        },
        "recentAnalyses": recent_analyses,
    }


def get_user_analysis_history(user_id: str) -> list[dict[str, Any]]:
    """Return every completed analysis still visible in the user's history."""
    records = [
        record
        for record in get_user_analysis_records(user_id)
        if not record.get("historyDeleted")
    ]
    return summarize_user_analyses(records, recent_limit=len(records))["recentAnalyses"]


def get_deleted_history_ids(user_id: str) -> list[str]:
    """Ids of results the user deleted, so other browsers can drop cached copies."""
    query = analysis_requests_ref.where("userId", "==", user_id).where(
        "historyDeleted", "==", True
    )
    ids: list[str] = []
    for doc in query.stream():
        data = doc.to_dict() or {}
        ids.append(data.get("resultId") or data.get("requestId") or doc.id)
    return ids


def _is_visible_in_history(record: dict[str, Any]) -> bool:
    status = str(record.get("status") or "").strip().lower()
    return status in _COMPLETED_STATUSES and not record.get("historyDeleted")


# Duplicate filenames are allowed, but (#) added to the end of the filename to make it unique
# Each iteration of the same filename will have the number incremented by 1
# Is case-sensitive (photo.jpg vs Photo.jpg are different) 
def unique_history_name(desired: str, taken_names: Iterable[str]) -> str:
    """
    Return ``desired``, or ``desired (n)`` with the smallest n >= 1 that is not
    already taken. Matching is case-sensitive, so ``Photo.JPG`` and
    ``photo.jpg`` are different names. The result never exceeds HISTORY_NAME_MAX_LENGTH: the base is shortened to fit the suffix.
    """
    taken = {str(name).strip() for name in taken_names if name}
    base = desired.strip()[:HISTORY_NAME_MAX_LENGTH].rstrip()
    if base not in taken:
        return base
    n = 1
    while True:
        suffix = f" ({n})"
        candidate = base[: HISTORY_NAME_MAX_LENGTH - len(suffix)].rstrip() + suffix
        if candidate not in taken:
            return candidate
        n += 1


def assign_history_name(
    user_id: str,
    desired: str,
    *,
    exclude_request_id: str | None = None,
) -> str:
    """Pick a name for ``desired`` that is unique in the user's visible history."""
    taken = (
        record.get("fileName")
        for record in get_user_analysis_records(user_id)
        if _is_visible_in_history(record)
        and record.get("requestId") != exclude_request_id
    )
    return unique_history_name(desired, taken)


def rename_user_analysis(user_id: str, analysis_id: str, name: str) -> str | None:
    """
    Rename an owned, visible history entry. A name another entry already uses
    gets the same "(n)" suffix as a duplicate upload. Returns the name actually
    stored, or None when the user has no such entry.
    """
    records = get_user_analysis_records(user_id)
    target = next(
        (
            record
            for record in records
            if _is_visible_in_history(record)
            and analysis_id in {record.get("resultId"), record.get("requestId")}
        ),
        None,
    )
    if target is None:
        return None

    request_id = str(target["requestId"])
    taken = (
        record.get("fileName")
        for record in records
        if _is_visible_in_history(record) and record.get("requestId") != request_id
    )
    final_name = unique_history_name(name, taken)
    analysis_requests_ref.document(request_id).set({"fileName": final_name}, merge=True)
    return final_name


def hide_user_analysis_from_history(user_id: str, analysis_id: str) -> None:
    """Hide an owned analysis from history without removing analytics data."""
    for record in get_user_analysis_records(user_id):
        if analysis_id in {record.get("resultId"), record.get("requestId")}:
            request_id = str(record["requestId"])
            analysis_requests_ref.document(request_id).set(
                {"historyDeleted": True},
                merge=True,
            )
            return
