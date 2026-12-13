# reverse_search.py — Scrappa Google Lens reverse image search (server-side only)

from __future__ import annotations

from typing import Any
from urllib.parse import urlparse

import httpx

from config import SCRAPPA_API_KEY, SCRAPPA_LENS_URL

ONLINE_SEARCH_DISCLAIMER = (
    "Online search results show where similar or matching images appear on the web. "
    "They do not establish whether an image is authentic, original, or free of manipulation."
)

# User-facing failure message. Technical/provider detail is logged
# server-side only (see [reverse_search] diagnostics), never sent to the
# browser — mirroring the detector's user_message vs diagnostic split.
USER_ERROR_UNAVAILABLE = "Online image search unavailable right now."

# Combined exact+visual results retained for display (exact matches take
# priority). Counts below are computed before this cap so they reflect what
# the provider returned, not just what was retained.
_MAX_RESULTS = 50
_GOOGLE_SEARCH_LANDING_PATHS = {"/webhp", "/search", "/imghp"}


def _domain(value: str | None) -> str:
    raw = (value or "").strip()
    if not raw:
        return ""
    if "://" not in raw:
        return raw
    try:
        host = urlparse(raw).netloc or raw
    except Exception:
        return raw
    return host[4:] if host.startswith("www.") else host


def _is_generic_google_search_landing(link: str) -> bool:
    try:
        candidate = link if "://" in link or link.startswith("//") else f"//{link}"
        parsed = urlparse(candidate)
    except ValueError:
        return False
    host = (parsed.hostname or "").lower().removeprefix("www.").rstrip(".")
    return host == "google.com" and parsed.path.rstrip("/") in _GOOGLE_SEARCH_LANDING_PATHS


def _normalize_item(item: dict[str, Any], match_type: str) -> dict[str, Any] | None:
    link = (item.get("link") or item.get("url") or "").strip()
    title = (item.get("title") or "").strip() or "Untitled result"
    if not link:
        return None
    source = (item.get("source") or "").strip() or _domain(link)
    thumb = item.get("thumbnail")
    if thumb is not None:
        thumb = str(thumb).strip() or None
    position = item.get("position")
    try:
        position = int(position) if position is not None else None
    except (TypeError, ValueError):
        position = None
    return {
        "title": title,
        "link": link,
        "source": source,
        "thumbnail": thumb,
        "match_type": match_type,
        "position": position,
    }


def _empty_payload(
    *,
    status: str,
    error: str | None = None,
    related_count: int = 0,
) -> dict[str, Any]:
    return {
        "status": status,
        "total_count": 0,
        "exact_count": 0,
        "visual_count": 0,
        "related_count": related_count,
        "results": [],
        "error": error,
        "disclaimer": ONLINE_SEARCH_DISCLAIMER,
    }


async def _search_by_url(image_url: str) -> dict[str, Any]:
    """
    Call Scrappa Google Lens with a short-lived public HTTPS image URL.
    Never raises — returns a structured payload with status ok | empty | error.
    """
    key = (SCRAPPA_API_KEY or "").strip()
    if not key:
        print("[reverse_search] unavailable: SCRAPPA_API_KEY is not configured")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE)

    url = (image_url or "").strip()
    if not url.startswith("https://"):
        print("[reverse_search] unavailable: image URL is not public HTTPS")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE)

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(50.0, connect=10.0)) as client:
            response = await client.get(
                SCRAPPA_LENS_URL,
                params={"url": url, "type": "all"},
                headers={"X-API-KEY": key, "Accept": "application/json"},
            )
    except httpx.TimeoutException:
        print("[reverse_search] failed: request timed out")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE)
    except Exception as exc:
        print(f"[reverse_search] failed: {type(exc).__name__}")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE)

    if response.status_code != 200:
        detail = ""
        try:
            body = response.json()
            detail = str(body.get("error") or body.get("error_code") or "")
        except Exception:
            detail = (response.text or "")[:160]
        print(f"[reverse_search] failed: HTTP {response.status_code} {detail}")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE)

    try:
        data = response.json()
    except Exception as exc:
        print(f"[reverse_search] failed: invalid JSON response ({type(exc).__name__})")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE)

    if not isinstance(data, dict):
        print("[reverse_search] failed: unexpected response shape")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE)

    return _payload_from_data(data)


def _payload_from_data(data: dict[str, Any]) -> dict[str, Any]:
    exact_raw = data.get("exact_matches") or []
    visual_raw = data.get("visual_matches") or []
    related_raw = data.get("related_content") or []
    if not isinstance(exact_raw, list):
        exact_raw = []
    if not isinstance(visual_raw, list):
        visual_raw = []
    if not isinstance(related_raw, list):
        related_raw = []

    results: list[dict[str, Any]] = []
    for item in exact_raw:
        if isinstance(item, dict):
            normalized = _normalize_item(item, "exact")
            if normalized and not _is_generic_google_search_landing(normalized["link"]):
                results.append(normalized)
    for item in visual_raw:
        if isinstance(item, dict):
            normalized = _normalize_item(item, "visual")
            if normalized and not _is_generic_google_search_landing(normalized["link"]):
                results.append(normalized)

    related_links: set[str] = set()
    for item in related_raw:
        if isinstance(item, dict):
            normalized = _normalize_item(item, "related")
            if normalized:
                related_links.add(normalized["link"])

    # De-dupe by link while preserving exact-before-visual order
    seen: set[str] = set()
    unique: list[dict[str, Any]] = []
    for row in results:
        key_link = row["link"]
        if key_link in seen:
            continue
        seen.add(key_link)
        unique.append(row)

    # Counts come from the full de-duped list (provider-accurate); only the
    # retained/displayed list is capped.
    exact_count = sum(1 for r in unique if r["match_type"] == "exact")
    visual_count = sum(1 for r in unique if r["match_type"] == "visual")
    related_count = len(related_links)
    total = exact_count + visual_count
    retained = unique[:_MAX_RESULTS]
    print(
        f"[reverse_search] provider exact={len(exact_raw)} visual={len(visual_raw)} "
        f"related={len(related_raw)} retained={len(retained)}/{_MAX_RESULTS} "
        f"(exact={exact_count} visual={visual_count} related={related_count})"
    )

    if total == 0:
        return _empty_payload(status="empty", related_count=related_count)

    return {
        "status": "ok",
        "total_count": total,
        "exact_count": exact_count,
        "visual_count": visual_count,
        "related_count": related_count,
        "results": retained,
        "error": None,
        "disclaimer": ONLINE_SEARCH_DISCLAIMER,
    }


def _upload_filename(filename: str | None) -> str:
    name = (filename or "image.jpg").replace("\\", "/").split("/")[-1].strip()
    if "." not in name:
        name = f"{name}.jpg"
    stem, _, ext = name.rpartition(".")
    ext = (ext or "jpg").lower()
    if ext not in {"jpg", "jpeg", "png", "webp", "gif"}:
        ext = "jpg"
    stem = "".join(ch for ch in (stem or "image") if ch.isalnum() or ch in "-_")[:40] or "image"
    return f"{stem}.{ext}"


async def _search_by_upload(
    image_bytes: bytes,
    content_type: str | None,
    filename: str | None,
) -> dict[str, Any]:
    """Double-check via Scrappa's Lens upload endpoint (multipart file).

    Used only when the URL-based attempt fails or finds nothing, so the
    extra credit is spent only on those occasions.
    """
    key = (SCRAPPA_API_KEY or "").strip()
    if not key or not image_bytes:
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE)
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(90.0, connect=10.0)) as client:
            response = await client.post(
                SCRAPPA_LENS_URL,
                params={"type": "all"},
                headers={"X-API-KEY": key, "Accept": "application/json"},
                files={
                    "image": (
                        _upload_filename(filename),
                        image_bytes,
                        content_type or "application/octet-stream",
                    )
                },
            )
    except httpx.TimeoutException:
        print("[reverse_search] upload double-check failed: request timed out")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE)
    except Exception as exc:
        print(f"[reverse_search] upload double-check failed: {type(exc).__name__}")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE)

    if response.status_code != 200:
        detail = ""
        try:
            body = response.json()
            detail = str(body.get("error") or body.get("error_code") or "")
        except Exception:
            detail = (response.text or "")[:160]
        print(f"[reverse_search] upload double-check failed: HTTP {response.status_code} {detail}")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE)

    try:
        data = response.json()
    except Exception as exc:
        print(f"[reverse_search] upload double-check failed: invalid JSON ({type(exc).__name__})")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE)
    if not isinstance(data, dict):
        print("[reverse_search] upload double-check failed: unexpected response shape")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE)
    return _payload_from_data(data)


_STATUS_RANK = {"ok": 2, "empty": 1, "error": 0}


def better_search_result(first: dict[str, Any], second: dict[str, Any]) -> dict[str, Any]:
    """Pick the better of two search attempts (ok > empty > error; ties keep first)."""
    if _STATUS_RANK.get(second.get("status"), 0) > _STATUS_RANK.get(first.get("status"), 0):
        return second
    return first


async def reverse_image_search(
    image_url: str,
    *,
    image_bytes: bytes | None = None,
    content_type: str | None = None,
    filename: str | None = None,
) -> dict[str, Any]:
    """
    Search via the upload endpoint first when image bytes are available —
    no temp-host copy is made and Lens doesn't depend on fetching a
    throwaway URL. Only if that attempt errors or finds nothing, fall back
    to the URL-based attempt (requires a published image_url; pass "" to
    skip it). Without bytes, behaves as the URL-only search. Never raises.
    """
    if not image_bytes:
        return await _search_by_url(image_url)
    primary = await _search_by_upload(image_bytes, content_type, filename)
    if primary.get("status") == "ok" or not image_url:
        return primary
    print(f"[reverse_search] upload {primary.get('status')} — falling back to URL search")
    secondary = await _search_by_url(image_url)
    return better_search_result(primary, secondary)
