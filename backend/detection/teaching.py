# detection/teaching.py — builds the `teaching` object of /api/analysis/run.

from __future__ import annotations

import asyncio
from typing import Any

from detection.base import DetectionResult
from detection.face_landmarks import detect_face
from detection.general_cues import empty_teaching, select_general_cues


async def build_teaching(
    image_bytes: bytes,
    forensics: dict[str, Any] | None,
    detection: DetectionResult | None,
) -> dict[str, Any]:
    """Pick "how to check this yourself" cues for one analysis. `detection` is None if it failed.

    Never raises: teaching is an extra, so a problem here must not cost the user their result.
    """
    try:
        face = await asyncio.to_thread(detect_face, image_bytes)
        return select_general_cues(
            face,
            forensics,
            detection.findings if detection else [],
            detection.verdict if detection else None,
        )
    except Exception as exc:
        print(f"[teaching] could not pick cues: {type(exc).__name__}: {exc}")
        return empty_teaching()
