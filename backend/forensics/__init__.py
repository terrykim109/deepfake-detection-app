from __future__ import annotations

from typing import Any

from forensics.c2pa import check_c2pa
from forensics.edges import detect_edges
from forensics.ela import generate_ela
from forensics.metadata import extract_metadata
from forensics.noise import analyze_noise


def run_forensics(image_bytes: bytes, filename: str | None = None) -> dict[str, Any]:
    return {
        "metadata": _safe(extract_metadata, image_bytes),
        "ela": _safe(generate_ela, image_bytes),
        "noise": _safe(analyze_noise, image_bytes),
        "edges": _safe(detect_edges, image_bytes),
        "c2pa": _safe(check_c2pa, image_bytes),
    }


def _safe(fn, image_bytes: bytes) -> dict[str, Any]:
    try:
        return fn(image_bytes)
    except Exception as exc:
        return {"available": False, "error": str(exc)}


# ─── Compact, safe forensic summary for persistence ───
# Whitelist-built from run_forensics() output. Intentionally excludes:
# the raw EXIF dict (may contain GPS coordinates / device identifiers),
# identifying shortcuts (software, camera make/model, date_taken, C2PA signer),
# base64 heatmaps, and any error strings. A failed/missing sub-analysis
# degrades to {"available": False, ...} without invalidating the rest.

def _num(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _int(value: Any) -> int | None:
    if isinstance(value, bool) or value is None:
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _str(value: Any, limit: int = 100) -> str | None:
    if not isinstance(value, str):
        return None
    text = value.strip()
    return text[:limit] or None


def _sub(forensics: dict[str, Any], key: str) -> dict[str, Any]:
    value = forensics.get(key)
    return value if isinstance(value, dict) else {}


_C2PA_STATUSES = {"none", "valid", "invalid", "unverified"}
_AI_CONTENT = {"generated", "composite"}


def _choice(value: Any, allowed: set[str]) -> str | None:
    return value if isinstance(value, str) and value in allowed else None


def summarize_forensics(
    forensics: dict[str, Any] | None,
    *,
    file_size: int | None = None,
) -> dict[str, Any] | None:
    """Extract the persistable scalar subset of a run_forensics() result."""
    if not isinstance(forensics, dict) or not forensics:
        return None

    metadata = _sub(forensics, "metadata")
    meta_available = bool(metadata.get("available"))
    file_info = metadata.get("file_info") if isinstance(metadata.get("file_info"), dict) else {}
    exif = metadata.get("exif") if isinstance(metadata.get("exif"), dict) else {}

    ela = _sub(forensics, "ela")
    noise = _sub(forensics, "noise")
    edges = _sub(forensics, "edges")
    c2pa = _sub(forensics, "c2pa")

    return {
        "metadata": {
            "available": meta_available,
            "format": _str(file_info.get("format")) if meta_available else None,
            "width": _int(file_info.get("width")) if meta_available else None,
            "height": _int(file_info.get("height")) if meta_available else None,
            "mode": _str(file_info.get("mode")) if meta_available else None,
            "fileSize": _int(file_size),
            "hasExif": bool(exif) if meta_available else False,
            "hasGps": bool(metadata.get("has_gps")) if meta_available else False,
        },
        "ela": {
            "available": bool(ela.get("available")),
            "applicable": ela.get("applicable") if isinstance(ela.get("applicable"), bool) else None,
            "meanError": _num(ela.get("mean_error")),
            "maxError": _num(ela.get("max_error")),
            "jpegQuality": _int(ela.get("jpeg_quality")),
            "outlierBlockCount": _int(ela.get("outlier_block_count")),
            "totalBlockCount": _int(ela.get("total_block_count")),
        },
        "noise": {
            "available": bool(noise.get("available")),
            "meanBlockVariance": _num(noise.get("mean_block_variance")),
            "stdBlockVariance": _num(noise.get("std_block_variance")),
            "outlierBlockCount": _int(noise.get("outlier_block_count")),
            "totalBlockCount": _int(noise.get("total_block_count")),
        },
        "edges": {
            "available": bool(edges.get("available")),
            "meanEdgeDensity": _num(edges.get("mean_edge_density")),
            "stdEdgeDensity": _num(edges.get("std_edge_density")),
            "maxEdgeDensity": _num(edges.get("max_edge_density")),
            "outlierBlockCount": _int(edges.get("outlier_block_count")),
            "totalBlockCount": _int(edges.get("total_block_count")),
        },
        "c2pa": {
            "available": bool(c2pa.get("available")),
            "found": bool(c2pa.get("found")),
            "status": _choice(c2pa.get("status"), _C2PA_STATUSES),
            "aiContent": _choice(c2pa.get("ai_content"), _AI_CONTENT),
            "claimGenerator": _str(c2pa.get("claim_generator"), limit=200),
        },
    }
