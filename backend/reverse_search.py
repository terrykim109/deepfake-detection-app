# reverse_search.py — Scrappa Google Lens reverse image search (server-side only)

from __future__ import annotations

import asyncio
import io
from typing import Any
from urllib.parse import urlparse

import httpx
from PIL import Image, ImageOps

from config import SCRAPPA_API_KEY, SCRAPPA_LENS_URL, SERPAPI_API_KEY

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
_RETRY_BACKOFF_SECONDS = 1.5  # one backed-off retry for transient failures
_MAX_LENS_DIMENSION = 1600  # cap longest side of the converted-JPEG retry
_SERPAPI_URL = "https://serpapi.com/search.json"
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


async def _search_by_url(image_url: str) -> tuple[dict[str, Any], str]:
    """
    Call Scrappa Google Lens with a short-lived public HTTPS image URL.
    Never raises — returns (payload, kind) where kind is the payload status
    (ok|empty) or the failure class (transient|permanent).
    """
    key = (SCRAPPA_API_KEY or "").strip()
    if not key:
        print("[reverse_search] unavailable: SCRAPPA_API_KEY is not configured")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE), "permanent"

    url = (image_url or "").strip()
    if not url.startswith("https://"):
        print("[reverse_search] unavailable: image URL is not public HTTPS")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE), "permanent"

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(50.0, connect=10.0)) as client:
            response = await client.get(
                SCRAPPA_LENS_URL,
                params={"url": url, "type": "all"},
                headers={"X-API-KEY": key, "Accept": "application/json"},
            )
    except httpx.TimeoutException:
        print("[reverse_search] failed: request timed out")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE), "transient"
    except Exception as exc:
        print(f"[reverse_search] failed: {type(exc).__name__}")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE), _classify_exception(exc)

    if response.status_code != 200:
        detail = ""
        try:
            body = response.json()
            detail = str(body.get("error") or body.get("error_code") or "")
        except Exception:
            detail = (response.text or "")[:160]
        print(f"[reverse_search] failed: HTTP {response.status_code} {detail}")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE), _classify_status(response.status_code)

    try:
        data = response.json()
    except Exception as exc:
        print(f"[reverse_search] failed: invalid JSON response ({type(exc).__name__})")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE), "transient"

    if not isinstance(data, dict):
        print("[reverse_search] failed: unexpected response shape")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE), "transient"

    payload = _payload_from_data(data)
    return payload, payload["status"]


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


async def search_by_serpapi_url(image_url: str) -> dict[str, Any]:
    """
    Last-resort reverse search via SerpApi's Google Lens API, using the
    same short-lived public HTTPS temp URL as the Scrappa URL attempt.
    Only invoked when Scrappa returns error, so paid credits are spent
    solely on Scrappa failures. Never raises; returns the standard
    payload shape (status ok | empty | error).
    """
    key = (SERPAPI_API_KEY or "").strip()
    if not key:
        print("[reverse_search] serpapi unavailable: SERPAPI_API_KEY is not configured")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE)

    url = (image_url or "").strip()
    if not url.startswith("https://"):
        print("[reverse_search] serpapi unavailable: image URL is not public HTTPS")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE)

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(30.0, connect=10.0)) as client:
            response = await client.get(
                _SERPAPI_URL,
                params={"engine": "google_lens", "url": url, "api_key": key},
                headers={"Accept": "application/json"},
            )
    except httpx.TimeoutException:
        print("[reverse_search] serpapi failed: request timed out")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE)
    except Exception as exc:
        print(f"[reverse_search] serpapi failed: {type(exc).__name__}")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE)

    if response.status_code != 200:
        detail = ""
        try:
            body = response.json()
            detail = str(body.get("error") or body.get("error_code") or "")
        except Exception:
            detail = (response.text or "")[:160]
        print(f"[reverse_search] serpapi failed: HTTP {response.status_code} {detail}")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE)

    try:
        data = response.json()
    except Exception as exc:
        print(f"[reverse_search] serpapi failed: invalid JSON ({type(exc).__name__})")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE)

    if not isinstance(data, dict):
        print("[reverse_search] serpapi failed: unexpected response shape")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE)

    if data.get("error"):
        print(f"[reverse_search] serpapi error: {str(data['error'])[:160]}")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE)

    return _payload_from_data(data)


def _classify_exception(exc: Exception) -> str:
    return "transient" if isinstance(exc, httpx.TransportError) else "permanent"


def _classify_status(status_code: int) -> str:
    return "transient" if status_code == 429 or status_code >= 500 else "permanent"


def _as_jpeg_for_lens(image_bytes: bytes) -> bytes | None:
    """Normalize an image for the Lens retry attempt: honor EXIF orientation,
    strip metadata (JPEG re-encode drops it), flatten alpha onto white, cap
    dimensions, encode as JPEG. Returns None if the bytes don't decode."""
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            img = ImageOps.exif_transpose(img)
            if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
                rgba = img.convert("RGBA")
                background = Image.new("RGB", rgba.size, (255, 255, 255))
                background.paste(rgba, mask=rgba.split()[3])
                img = background
            else:
                img = img.convert("RGB")
            img.thumbnail((_MAX_LENS_DIMENSION, _MAX_LENS_DIMENSION), Image.LANCZOS)
            out = io.BytesIO()
            img.save(out, format="JPEG", quality=85)
            return out.getvalue()
    except Exception as exc:
        print(f"[reverse_search] jpeg conversion unavailable: {type(exc).__name__}")
        return None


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
) -> tuple[dict[str, Any], str]:
    """Double-check via Scrappa's Lens upload endpoint (multipart file).

    Used only when the URL-based attempt fails or finds nothing, so the
    extra credit is spent only on those occasions.
    """
    key = (SCRAPPA_API_KEY or "").strip()
    if not key or not image_bytes:
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE), "permanent"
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
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE), "transient"
    except Exception as exc:
        print(f"[reverse_search] upload double-check failed: {type(exc).__name__}")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE), _classify_exception(exc)

    if response.status_code != 200:
        detail = ""
        try:
            body = response.json()
            detail = str(body.get("error") or body.get("error_code") or "")
        except Exception:
            detail = (response.text or "")[:160]
        print(f"[reverse_search] upload double-check failed: HTTP {response.status_code} {detail}")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE), _classify_status(response.status_code)

    try:
        data = response.json()
    except Exception as exc:
        print(f"[reverse_search] upload double-check failed: invalid JSON ({type(exc).__name__})")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE), "transient"
    if not isinstance(data, dict):
        print("[reverse_search] upload double-check failed: unexpected response shape")
        return _empty_payload(status="error", error=USER_ERROR_UNAVAILABLE), "transient"
    payload = _payload_from_data(data)
    return payload, payload["status"]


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
        payload, _kind = await _search_by_url(image_url)
        return payload

    primary, primary_kind = await _search_by_upload(image_bytes, content_type, filename)
    if primary.get("status") == "ok":
        return primary

    if primary.get("status") == "error":
        # Rescue attempts before falling back to URL mode:
        # 1) transient failure -> one backed-off retry of the same upload
        if primary_kind == "transient":
            await asyncio.sleep(_RETRY_BACKOFF_SECONDS)
            retry_result, _retry_kind = await _search_by_upload(
                image_bytes, content_type, filename
            )
            primary = better_search_result(primary, retry_result)
            if primary.get("status") == "ok":
                return primary
        # 2) normalized JPEG upload (orientation/metadata/size/format rescue)
        if primary.get("status") == "error":
            converted = _as_jpeg_for_lens(image_bytes)
            if converted and converted != image_bytes:
                converted_result, _kind = await _search_by_upload(
                    converted, "image/jpeg", "image.jpg"
                )
                primary = better_search_result(primary, converted_result)
                if primary.get("status") == "ok":
                    return primary

    if not image_url:
        return primary
    print(f"[reverse_search] upload {primary.get('status')} — falling back to URL search")
    secondary, _kind = await _search_by_url(image_url)
    return better_search_result(primary, secondary)
