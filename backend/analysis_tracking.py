from __future__ import annotations

from typing import Any, Iterable

from firebase_config import db
from helpers import generate_id, now_iso

analysis_requests_ref = db.collection("analysis_requests")
users_ref = db.collection("users")

_COMPLETED_STATUSES = {"success", "completed"}
_VALID_VERDICTS = {"real", "warn", "fake"}
HISTORY_NAME_MAX_LENGTH = 150
_MAX_COUNT = 1_000_000
_MAX_FLOAT = 1e12


def _clamp_count(value: Any) -> int:
    """Coerce a count to a non-negative int within a sane bound (default 0)."""
    if isinstance(value, bool) or value is None:
        return 0
    try:
        number = int(value)
    except (TypeError, ValueError):
        return 0
    return max(0, min(number, _MAX_COUNT))


def _safe_float(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if number != number or number in (float("inf"), float("-inf")):  # NaN / inf
        return None
    return max(-_MAX_FLOAT, min(number, _MAX_FLOAT))


def _safe_int(value: Any) -> int | None:
    if isinstance(value, bool) or value is None:
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _count_or_none(value: Any) -> int | None:
    number = _safe_int(value)
    return None if number is None else _clamp_count(number)


def _safe_str(value: Any, limit: int = 100) -> str | None:
    if not isinstance(value, str):
        return None
    text = value.strip()
    return text[:limit] or None


def _normalize_reverse_search_summary(value: Any) -> dict[str, Any] | None:
    """Whitelist/clamp a reverse-search summary (camelCase or snake_case input).

    totalCount is taken as supplied by the search pipeline (exact + visual);
    relatedCount is kept as its own separate count, never folded into total.
    """
    if not isinstance(value, dict) or not value:
        return None
    raw_status = str(value.get("status") or "").strip().lower()
    if raw_status in {"success", "completed"}:
        raw_status = "ok"
    status = raw_status[:100] or "error"
    return {
        "status": status,
        "totalCount": _clamp_count(value.get("totalCount", value.get("total_count"))),
        "exactCount": _clamp_count(value.get("exactCount", value.get("exact_count"))),
        "visualCount": _clamp_count(value.get("visualCount", value.get("visual_count"))),
        "relatedCount": _clamp_count(value.get("relatedCount", value.get("related_count"))),
    }


_C2PA_STATUSES = {"none", "valid", "invalid", "unverified"}
_AI_CONTENT = {"generated", "composite"}


def _choice(value: Any, allowed: set[str]) -> str | None:
    return value if isinstance(value, str) and value in allowed else None


def _normalize_forensics_summary(value: Any) -> dict[str, Any] | None:
    """Whitelist-rebuild a forensics summary.

    Defense-in-depth: even if a caller passes raw run_forensics() output,
    only the known scalar fields survive — never raw EXIF, GPS,
    identifiers, error strings, or base64 heatmaps.
    """
    if not isinstance(value, dict) or not value:
        return None

    def _sub(key: str) -> dict[str, Any]:
        sub = value.get(key)
        return sub if isinstance(sub, dict) else {}

    metadata = _sub("metadata")
    ela = _sub("ela")
    noise = _sub("noise")
    edges = _sub("edges")
    c2pa = _sub("c2pa")
    return {
        "metadata": {
            "available": bool(metadata.get("available")),
            "format": _safe_str(metadata.get("format")),
            "width": _count_or_none(metadata.get("width")),
            "height": _count_or_none(metadata.get("height")),
            "mode": _safe_str(metadata.get("mode")),
            "fileSize": _count_or_none(metadata.get("fileSize", metadata.get("file_size"))),
            "hasExif": bool(metadata.get("hasExif", metadata.get("has_exif"))),
            "hasGps": bool(metadata.get("hasGps", metadata.get("has_gps"))),
        },
        "ela": {
            "available": bool(ela.get("available")),
            # None = unknown (records saved before ELA applicability was recorded).
            "applicable": ela.get("applicable") if isinstance(ela.get("applicable"), bool) else None,
            "meanError": _safe_float(ela.get("meanError", ela.get("mean_error"))),
            "maxError": _safe_float(ela.get("maxError", ela.get("max_error"))),
            "jpegQuality": _count_or_none(ela.get("jpegQuality", ela.get("jpeg_quality"))),
            "outlierBlockCount": _count_or_none(
                ela.get("outlierBlockCount", ela.get("outlier_block_count"))
            ),
            "totalBlockCount": _count_or_none(
                ela.get("totalBlockCount", ela.get("total_block_count"))
            ),
        },
        "noise": {
            "available": bool(noise.get("available")),
            "meanBlockVariance": _safe_float(
                noise.get("meanBlockVariance", noise.get("mean_block_variance"))
            ),
            "stdBlockVariance": _safe_float(
                noise.get("stdBlockVariance", noise.get("std_block_variance"))
            ),
            "outlierBlockCount": _count_or_none(
                noise.get("outlierBlockCount", noise.get("outlier_block_count"))
            ),
            "totalBlockCount": _count_or_none(
                noise.get("totalBlockCount", noise.get("total_block_count"))
            ),
        },
        "edges": {
            "available": bool(edges.get("available")),
            "meanEdgeDensity": _safe_float(
                edges.get("meanEdgeDensity", edges.get("mean_edge_density"))
            ),
            "stdEdgeDensity": _safe_float(
                edges.get("stdEdgeDensity", edges.get("std_edge_density"))
            ),
            "maxEdgeDensity": _safe_float(
                edges.get("maxEdgeDensity", edges.get("max_edge_density"))
            ),
            "outlierBlockCount": _count_or_none(
                edges.get("outlierBlockCount", edges.get("outlier_block_count"))
            ),
            "totalBlockCount": _count_or_none(
                edges.get("totalBlockCount", edges.get("total_block_count"))
            ),
        },
        "c2pa": {
            # None = unknown (records persisted before this field existed);
            # new summaries always carry an explicit boolean.
            "available": c2pa.get("available") if isinstance(c2pa.get("available"), bool) else None,
            "found": bool(c2pa.get("found")),
            # None for older records, whose "found" came from an unverified byte search.
            "status": _choice(c2pa.get("status"), _C2PA_STATUSES),
            "aiContent": _choice(c2pa.get("aiContent", c2pa.get("ai_content")), _AI_CONTENT),
            "claimGenerator": _safe_str(c2pa.get("claimGenerator", c2pa.get("claim_generator")), 200),
        },
    }


def user_saves_history(user_id: str) -> bool:
    """Whether this user opted in to having analyses recorded in history.

    Enforcement point for the Profile privacy toggle: reads the flag on the
    user document. Missing/malformed values (including users created before
    the toggle existed) default to True; a read failure also defaults to
    True rather than silently dropping the record via an exception path."""
    try:
        snap = users_ref.document(user_id).get()
        data = snap.to_dict() if snap is not None and snap.exists else None
    except Exception:
        return True
    if not data:
        return True
    value = data.get("save_history", True)
    return value if isinstance(value, bool) else True


def create_analysis_request(user_id: str) -> str | None:
    """Start a history record, or return None when the user opted out.

    Callers must tolerate None: complete_analysis_request(None, ...) is a
    no-op, so every analysis flow inherits the opt-out without changes."""
    if not user_saves_history(user_id):
        return None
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
    reverse_search_summary: dict[str, Any] | None = None,
    forensics_summary: dict[str, Any] | None = None,
) -> None:
    if not request_id:
        return  # Opted-out user: nothing was (or should be) recorded.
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
    normalized_reverse = _normalize_reverse_search_summary(reverse_search_summary)
    if normalized_reverse is not None:
        payload["reverseSearchSummary"] = normalized_reverse
    normalized_forensics = _normalize_forensics_summary(forensics_summary)
    if normalized_forensics is not None:
        payload["forensicsSummary"] = normalized_forensics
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
    include_forensics_summary: bool = True,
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
        entry: dict[str, Any] = {
            "id": result_id or request_id or "",
            "requestId": request_id,
            "resultId": result_id,
            "fileName": record.get("fileName") or None,
            "originalFileName": record.get("originalFileName") or None,
            "verdict": verdict,
            "verdictLabel": record.get("verdictLabel") or None,
            "confidence": record.get("confidence"),
            "summary": record.get("summary") or None,
            "createdAt": record.get("completedAt") or record.get("createdAt"),
            "reverseSearchSummary": _normalize_reverse_search_summary(
                record.get("reverseSearchSummary")
            ),
        }
        if include_forensics_summary:
            entry["forensicsSummary"] = _normalize_forensics_summary(
                record.get("forensicsSummary")
            )
        recent_analyses.append(entry)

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
