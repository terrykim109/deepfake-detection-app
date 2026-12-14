from __future__ import annotations

import io
from typing import Any

# C2PA "content credentials" are a signed record of where a file came from,
# embedded by some AI tools, editors and cameras. When present and intact they
# are the strongest provenance evidence this app has, so they are read and
# cryptographically validated with the official c2pa library rather than
# guessed at from raw bytes.
try:
    import c2pa as _c2pa
except Exception:  # pragma: no cover - exercised only when the wheel is missing
    _c2pa = None

# IPTC digital source types that declare AI involvement.
# https://cv.iptc.org/newscodes/digitalsourcetype/
_AI_GENERATED_SOURCES = {"trainedAlgorithmicMedia", "algorithmicMedia"}
_AI_COMPOSITE_SOURCES = {"compositeWithTrainedAlgorithmicMedia", "compositeSynthetic"}

# Used only when the c2pa library cannot be imported: a byte search that can
# tell that a manifest *might* be present but cannot validate it.
_C2PA_SIGNATURES = (b"jumb", b"c2pa", b"c2ma", b"urn:c2pa")

_DETAIL = {
    "none": "No content credentials (C2PA) were found in this file.",
    "valid": "Content credentials were found and match this file.",
    "invalid": (
        "Content credentials were found, but they do not match this file. "
        "It may have been changed after the credentials were added."
    ),
    "unverified": (
        "Possible content credentials were found, but they could not be checked."
    ),
}


def check_c2pa(image_bytes: bytes) -> dict[str, Any]:
    """Read and validate a C2PA manifest.

    status is one of:
      none       - no manifest in the file
      valid      - manifest present, signature and content hashes check out
      invalid    - manifest present but the file or manifest was altered
      unverified - library unavailable; a C2PA-like byte signature was seen

    "valid" means the credentials are intact; the signer is reported but is
    not checked against the official C2PA trust list.
    """
    if _c2pa is None:
        return _fallback(image_bytes)

    try:
        reader = _c2pa.Reader.try_create(None, io.BytesIO(image_bytes))
    except Exception:
        # The library could not parse the container at all. A file it cannot
        # parse cannot carry readable credentials.
        reader = None

    if reader is None:
        return _result("none")

    try:
        state = (reader.get_validation_state() or "").lower()
        manifest = reader.get_active_manifest() or {}
    finally:
        try:
            reader.close()
        except Exception:
            pass

    status = "valid" if state in {"valid", "trusted"} else "invalid"
    ai_content = _ai_content(manifest)
    return _result(
        status,
        claim_generator=_claim_generator(manifest),
        signer=_signer(manifest),
        ai_content=ai_content,
    )


def _result(
    status: str,
    *,
    claim_generator: str | None = None,
    signer: str | None = None,
    ai_content: str | None = None,
) -> dict[str, Any]:
    return {
        "available": True,
        "found": status != "none",
        "status": status,
        "detail": _DETAIL[status],
        "claim_generator": claim_generator,
        "signer": signer,
        "ai_content": ai_content,
    }


def _fallback(image_bytes: bytes) -> dict[str, Any]:
    found = any(sig in image_bytes for sig in _C2PA_SIGNATURES)
    return _result("unverified" if found else "none")


def _claim_generator(manifest: dict[str, Any]) -> str | None:
    legacy = manifest.get("claim_generator")
    if isinstance(legacy, str) and legacy.strip():
        return legacy.strip()[:200]

    info = manifest.get("claim_generator_info")
    if isinstance(info, list) and info and isinstance(info[0], dict):
        name = str(info[0].get("name") or "").strip()
        version = str(info[0].get("version") or "").strip()
        text = f"{name} {version}".strip()
        return text[:200] or None
    return None


def _signer(manifest: dict[str, Any]) -> str | None:
    sig = manifest.get("signature_info")
    if not isinstance(sig, dict):
        return None
    value = str(sig.get("issuer") or sig.get("common_name") or "").strip()
    return value[:200] or None


def _ai_content(manifest: dict[str, Any]) -> str | None:
    """'generated' if the manifest declares the image AI-generated,
    'composite' if it declares AI-generated parts, else None."""
    found: set[str] = set()
    for assertion in manifest.get("assertions") or []:
        if not isinstance(assertion, dict):
            continue
        if not str(assertion.get("label", "")).startswith("c2pa.actions"):
            continue
        data = assertion.get("data") or {}
        for action in data.get("actions") or []:
            if not isinstance(action, dict):
                continue
            source = action.get("digitalSourceType")
            if isinstance(source, str) and source:
                found.add(source.rstrip("/").rsplit("/", 1)[-1])

    if found & _AI_GENERATED_SOURCES:
        return "generated"
    if found & _AI_COMPOSITE_SOURCES:
        return "composite"
    return None
