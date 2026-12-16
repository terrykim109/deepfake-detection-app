# OpenRouter vision-model ensemble provider

from __future__ import annotations

import base64
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass, field
from statistics import median
from typing import Any

import httpx

from config import (
    DETECTION_MODE,
    OPENROUTER_API_KEY,
    OPENROUTER_DEMO_MODEL,
    OPENROUTER_EXPERT_MODEL,
    OPENROUTER_MODELS,
)
from detection.base import DetectionError, DetectionResult

_OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
_TIMEOUT_SECONDS = 45.0
# Room for verdict/summary plus up to 3 region findings (truncated JSON drops findings).
_MAX_TOKENS = 1600
_TEMPERATURE = 0.2  # Keep responses relatively consistent
_MAX_FINDINGS = 3  # Maximum suspicious regions retained per result
_DISAGREEMENT_THRESHOLD = 30
_RETRY_BACKOFF_SECONDS = 2.0  # single backed-off retry round for transient failures
_PUBLIC_ANALYSIS_ERROR = (
    "We couldn't analyze this image right now. "
    "Please try again in a moment."
)


class _ModelCallError(RuntimeError):
    """One model's call failed. `retryable` is True only for transient
    provider failures (429/5xx, non-JSON bodies); deterministic failures
    (other 4xx, unusable model content) must not be retried as-is."""

    def __init__(self, message: str, *, retryable: bool = False):
        super().__init__(message)
        self.retryable = retryable


def _sanitize_diagnostic(value: str) -> str:
    text = re.sub(r"(?i)\bbearer\s+[A-Za-z0-9._~-]+", "Bearer [REDACTED]", value)
    text = re.sub(r"(?i)\b(api[_-]?key|authorization|token)\s*[:=]\s*[^\s,&]+", r"\1=[REDACTED]", text)
    return " ".join(text.strip().split())[:1500]


def _http_error_detail(response: httpx.Response) -> str:
    try:
        payload = response.json()
    except ValueError:
        payload = None
    if isinstance(payload, dict):
        error = payload.get("error")
        if isinstance(error, dict):
            message = error.get("message") or error.get("detail")
            if message:
                return str(message)
        for key in ("detail", "message"):
            if payload.get(key):
                return str(payload[key])
    return response.text[:300]

_PROMPT = """You are an image forensics assistant helping detect AI-generated or digitally manipulated photos.

Analyze the image for AI-generation or heavy editing cues (unnatural textures, inconsistent lighting, warped anatomy, compression artifacts, etc.).

Respond with ONLY valid JSON (no markdown, no extra text):
{"verdict":"real"|"warn"|"fake","confidence":0-100,"summary":"one short sentence","findings":[{"label":"short title","explanation":"one tentative sentence","x":0.0,"y":0.0,"w":0.0,"h":0.0}]}

Rules:
- confidence is manipulation likelihood: 0 = clearly authentic, 100 = clearly fake/AI-generated.
- verdict "fake" for strong manipulation signals, "warn" for inconclusive/mixed, "real" for little evidence of manipulation.
- summary must be one plain-English sentence suitable for end users.
- never use the word "deepfake" in summary, labels or explanations; say "AI-generated" or "manipulated" instead.
- findings: up to 3 suspicious regions. Use empty [] when verdict is "real".
- x,y,w,h are normalized 0–1 relative to the full image (x,y = top-left of the region).
- explanations must be tentative cues (not definitive proof), e.g. "this area looks inconsistent because…".
"""

_VERDICT_LABELS = {
    "fake": "Likely manipulated",
    "warn": "Possible manipulation detected",
    "real": "No manipulation detected",
}

_FALLBACK_SUMMARIES = {
    "fake": (
        "Our analysis found patterns that often appear in AI-generated or "
        "edited images. Treat this as a strong signal to verify the source."
    ),
    "warn": (
        "Some signals were inconclusive. The image may be authentic or lightly "
        "edited — consider additional context before deciding."
    ),
    "real": (
        "We did not find strong signs of AI generation or manipulation in this image. "
        "This is not a guarantee of authenticity."
    ),
}


@dataclass(frozen=True, slots=True)
class _ModelScore:
    """Store one model's assessment before ensemble aggregation."""
    model: str
    verdict: str
    confidence: int
    summary: str
    findings: list[dict[str, Any]] = field(default_factory=list)

# Keep normalized coordinates within the 0–1 range
def _clamp01(value: float) -> float:
    return max(0.0, min(1.0, value))

# Use the supplied image type, falling back to the filename or JPEG.
def _normalize_content_type(content_type: str | None, filename: str | None) -> str:
    if content_type and content_type.startswith("image/"):
        return content_type.split(";")[0].strip().lower()

    name = (filename or "").lower()

    if name.endswith(".png"):
        return "image/png"
    if name.endswith(".webp"):
        return "image/webp"

    return "image/jpeg"


def _extract_json(text: str) -> dict:
    text = (text or "").strip()

    if not text:
        raise ValueError("empty model response")

    fence = re.search(
        r"```(?:json)?\s*(\{.*?\})\s*```",
        text,
        re.DOTALL | re.IGNORECASE,
    )

    if fence:
        return json.loads(fence.group(1))

    try:
        return json.loads(text)
    except json.JSONDecodeError as original_error:
        match = re.search(r"\{.*\}", text, re.DOTALL)

        if match:
            try:
                return json.loads(match.group(0))
            except json.JSONDecodeError:
                pass

        # Some free vision models stop mid-JSON at their output-token limit.
        # Recover required fields and any complete finding objects that made it through.
        verdict_match = re.search(
            r'"verdict"\s*:\s*"(?P<value>[^"]+)"',
            text,
            re.IGNORECASE,
        )
        confidence_match = re.search(
            r'"confidence"\s*:\s*(?P<value>-?\d+(?:\.\d+)?)',
            text,
            re.IGNORECASE,
        )
        summary_match = re.search(
            r'"summary"\s*:\s*"(?P<value>(?:\\.|[^"\\])*)',
            text,
            re.IGNORECASE | re.DOTALL,
        )

        if not (verdict_match and confidence_match and summary_match):
            raise original_error

        try:
            summary = json.loads(f'"{summary_match.group("value")}"').strip()
        except json.JSONDecodeError:
            summary = summary_match.group("value").strip()

        return {
            "verdict": verdict_match.group("value"),
            "confidence": confidence_match.group("value"),
            "summary": summary,
            "findings": _recover_findings_objects(text),
        }


def _recover_findings_objects(text: str) -> list[dict[str, Any]]:
    """Pull complete finding objects out of truncated model JSON."""
    recovered: list[dict[str, Any]] = []
    pattern = re.compile(
        r'\{\s*"label"\s*:\s*"(?P<label>(?:\\.|[^"\\])*)"\s*,\s*'
        r'"explanation"\s*:\s*"(?P<explanation>(?:\\.|[^"\\])*)"\s*,\s*'
        r'"x"\s*:\s*(?P<x>-?\d+(?:\.\d+)?)\s*,\s*'
        r'"y"\s*:\s*(?P<y>-?\d+(?:\.\d+)?)\s*,\s*'
        r'"w"\s*:\s*(?P<w>-?\d+(?:\.\d+)?)\s*,\s*'
        r'"h"\s*:\s*(?P<h>-?\d+(?:\.\d+)?)\s*\}',
        re.IGNORECASE | re.DOTALL,
    )
    for match in pattern.finditer(text):
        if len(recovered) >= _MAX_FINDINGS:
            break
        try:
            label = json.loads(f'"{match.group("label")}"').strip()
            explanation = json.loads(f'"{match.group("explanation")}"').strip()
        except json.JSONDecodeError:
            label = match.group("label").strip()
            explanation = match.group("explanation").strip()
        recovered.append(
            {
                "label": label,
                "explanation": explanation,
                "x": match.group("x"),
                "y": match.group("y"),
                "w": match.group("w"),
                "h": match.group("h"),
            }
        )
    return recovered


def _norm_coord(value: float) -> float:
    """Accept 0–1 fractions or 0–100 percentages from vision models."""
    if value > 1.0:
        value = value / 100.0
    return _clamp01(value)


def _parse_findings(raw: Any, *, verdict: str) -> list[dict[str, Any]]:
    if verdict == "real":
        return []

    if not isinstance(raw, list):
        return []

    findings: list[dict[str, Any]] = []

    for index, item in enumerate(raw):
        if len(findings) >= _MAX_FINDINGS:
            break

        if not isinstance(item, dict):
            continue

        label = str(item.get("label") or "").strip()
        explanation = str(item.get("explanation") or "").strip()

        if not label or not explanation:
            continue

        try:
            x = _norm_coord(float(item.get("x")))
            y = _norm_coord(float(item.get("y")))
            w = _norm_coord(float(item.get("w")))
            h = _norm_coord(float(item.get("h")))
        except (TypeError, ValueError):
            continue

        # Keep box inside the image.
        w = min(w, 1.0 - x)
        h = min(h, 1.0 - y)

        if w <= 0.01 or h <= 0.01:
            continue

        findings.append(
            {
                "id": f"f{index + 1}",
                "label": label[:80],
                "explanation": explanation[:280],
                "x": round(x, 4),
                "y": round(y, 4),
                "w": round(w, 4),
                "h": round(h, 4),
            }
        )

    return findings


def _parse_model_payload(model: str, payload: dict) -> _ModelScore:
    choices = payload.get("choices") or []

    if not choices:
        raise ValueError("no choices in response")

    message = choices[0].get("message") or {}
    content = message.get("content")

    if isinstance(content, list):
        parts = []
        for part in content:
            if not isinstance(part, dict):
                continue
            text = part.get("text")
            if isinstance(text, str):
                parts.append(text)
        content = "\n".join(parts)

    if not isinstance(content, str):
        raise ValueError("unexpected content type")

    data = _extract_json(content)

    verdict = str(data.get("verdict", "")).strip().lower()

    if verdict not in {"real", "warn", "fake"}:
        raise ValueError(f"invalid verdict: {verdict!r}")

    try:
        confidence = int(round(float(data.get("confidence"))))
    except (TypeError, ValueError) as exc:
        raise ValueError("invalid confidence") from exc

    confidence = max(0, min(100, confidence))

    summary = (
        str(data.get("summary") or "").strip()
        or _FALLBACK_SUMMARIES[verdict]
    )

    findings = _parse_findings(data.get("findings"), verdict=verdict)

    # Added: OpenRouter may return the actual model that served the request.
    # This is useful when using a dynamic router such as openrouter/free.
    served_model = str(payload.get("model") or model)

    return _ModelScore(
        model=served_model,
        verdict=verdict,
        confidence=confidence,
        summary=summary,
        findings=findings,
    )


def _call_model(
    *,
    client: httpx.Client,
    api_key: str,
    model: str,
    data_url: str,
) -> _ModelScore:
    response = client.post(
        _OPENROUTER_URL,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "HTTP-Referer": "https://localhost",
            "X-Title": "Clarus",
        },
        json={
            "model": model,
            "temperature": _TEMPERATURE,
            "max_tokens": _MAX_TOKENS,

            # Request a JSON object from the vision model.
            "response_format": {"type": "json_object"},

            "messages": [
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": _PROMPT},
                        {
                            "type": "image_url",
                            "image_url": {"url": data_url},
                        },
                    ],
                }
            ],
        },
    )

    # Handle HTTP errors, including rate limits and unavailable models.
    if response.status_code >= 400:
        detail = _sanitize_diagnostic(_http_error_detail(response))
        raise _ModelCallError(
            f"{model} HTTP {response.status_code}: {detail}",
            retryable=response.status_code == 429 or response.status_code >= 500,
        )

    # Handle responses that are not valid JSON.
    try:
        payload = response.json()
    except ValueError as exc:
        raise _ModelCallError(
            f"{model} returned a non-JSON HTTP response "
            f"(status {response.status_code}): "
            f"{response.text[:200]!r}",
            retryable=True,
        ) from exc

    if not isinstance(payload, dict):
        raise _ModelCallError(
            f"{model} returned an unexpected response format.",
            retryable=True,
        )

    # Parse the model's JSON content into a detection result.
    try:
        return _parse_model_payload(model, payload)

    except (ValueError, KeyError, TypeError, AttributeError) as exc:
        choices = payload.get("choices") or []

        first_choice = (
            choices[0]
            if choices and isinstance(choices[0], dict)
            else {}
        )

        message = first_choice.get("message") or {}

        if not isinstance(message, dict):
            message = {}

        content = message.get("content")
        preview = str(content or "")[:200].replace("\n", " ")

        raise _ModelCallError(
            f"{model} returned unusable model content: {exc}; "
            f"response preview={preview!r}"
        ) from exc


def _is_disputed(scores: list[_ModelScore]) -> bool:
    """True when successful models materially disagree: different verdicts
    with a score spread at/over the threshold. Single-model pools never
    dispute. Used both to trigger expert escalation and (after any expert
    vote) to force the abstaining `warn` verdict in `_combine`."""
    if len(scores) <= 1:
        return False
    values = [s.confidence for s in scores]
    return (
        len({s.verdict for s in scores}) > 1
        and max(values) - min(values) >= _DISAGREEMENT_THRESHOLD
    )


def _is_retryable(exc: Exception) -> bool:
    """Transient failures only: typed provider errors flagged retryable and
    transport-level httpx failures (timeouts, connect errors)."""
    if isinstance(exc, _ModelCallError):
        return exc.retryable
    return isinstance(exc, httpx.TransportError)


def _verdict_from_score(score: int) -> str:
    if score >= 70:
        return "fake"
    if score >= 40:
        return "warn"
    return "real"


def _pick_findings(
    scores: list[_ModelScore],
    avg: int,
) -> list[dict[str, Any]]:
    if not scores:
        return []

    # Prefer findings from the model closest to the ensemble's central score.
    ordered = sorted(scores, key=lambda s: abs(s.confidence - avg))

    for score in ordered:
        if score.findings:
            return score.findings[:_MAX_FINDINGS]

    for score in scores:
        if score.findings:
            return score.findings[:_MAX_FINDINGS]

    return []


def _combine(scores: list[_ModelScore]) -> DetectionResult:
    # Added: use the median instead of the average so one extreme score
    # has less influence on the combined result.
    confidence = int(round(median(s.confidence for s in scores)))

    verdict = _verdict_from_score(confidence)

    disagreement = _is_disputed(scores)

    # If models disagree substantially, avoid presenting a confident verdict.
    if disagreement:
        verdict = "warn"

    # Pick the model whose score is closest to the ensemble's median.
    best = min(scores, key=lambda s: abs(s.confidence - confidence))

    # The summary is user-facing (Results page, History, print/PDF, and the
    # level-summary prompt), so keep ensemble mechanics out of it: no vote
    # counts, no "median", not even in brackets. The manipulation score is
    # already displayed separately. On substantial disagreement the closest
    # model's own wording may contradict the forced "warn" verdict, so use
    # the plain-language fallback instead of appending an explanation.
    summary = _FALLBACK_SUMMARIES["warn"] if disagreement else best.summary

    # Keep region cues whenever any model supplied them, unless every model
    # agreed the image looks real (ensemble verdict real + no warn/fake votes).
    findings = _pick_findings(scores, confidence)
    if verdict == "real" and not any(s.verdict in {"warn", "fake"} for s in scores):
        findings = []

    return DetectionResult(
        verdict=verdict,
        verdict_label=_VERDICT_LABELS[verdict],
        confidence=confidence,
        summary=summary or _FALLBACK_SUMMARIES[verdict],
        provider="openrouter",
        findings=findings,
    )


def _resolve_detection_mode(mode: str | None, demo_model: str | None) -> str:
    """Effective mode: "demo" only when requested *and* a demo model is
    configured. Anything else (main, unknown value, missing demo model)
    resolves to the regular "main" process, so a demo-day misconfiguration
    degrades to normal behaviour instead of failing every analysis."""
    if (mode or "").strip().lower() == "demo" and (demo_model or "").strip():
        return "demo"
    return "main"


class OpenRouterEnsembleDetector:
    """
    Calls configured OpenRouter vision models in parallel.

    Successful responses are combined even when some models fail.
    An error is raised only when every configured model fails.
    """

    name = "openrouter"

    def analyze(
        self,
        *,
        image_bytes: bytes,
        filename: str | None,
        content_type: str | None,
    ) -> DetectionResult:
        if not image_bytes:
            raise DetectionError(
                "The analysis service could not read that image. "
                "Please try uploading again."
            )

        api_key = (OPENROUTER_API_KEY or "").strip()

        if not api_key:
            raise DetectionError(
                "OpenRouter detection is not configured. "
                "Set OPENROUTER_API_KEY and restart the server."
            )

        models = [
            m for m in (OPENROUTER_MODELS or [])
            if m
        ]

        mime = _normalize_content_type(content_type, filename)
        b64 = base64.b64encode(image_bytes).decode("ascii")
        data_url = f"data:{mime};base64,{b64}"

        scores: list[_ModelScore] = []
        errors: list[str] = []

        # Demo mode: single strongest model only. Any failure falls through
        # to the regular main process below rather than failing the request.
        demo_model = (OPENROUTER_DEMO_MODEL or "").strip()
        if _resolve_detection_mode(DETECTION_MODE, demo_model) == "demo":
            try:
                with httpx.Client(timeout=_TIMEOUT_SECONDS) as client:
                    demo_score = _call_model(
                        client=client,
                        api_key=api_key,
                        model=demo_model,
                        data_url=data_url,
                    )
                return _combine([demo_score])
            except Exception as exc:
                errors.append(f"{demo_model}: {_sanitize_diagnostic(str(exc))}")
                print(
                    "[openrouter] demo model failed, falling back to main "
                    f"process: {errors[-1]}"
                )

        if not models:
            raise DetectionError(
                "No OpenRouter models are configured."
            )

        expert_model = (OPENROUTER_EXPERT_MODEL or "").strip()
        expert_available = bool(expert_model) and expert_model not in models

        def _run_models(client, model_names):
            ok: list[_ModelScore] = []
            failed: list[tuple[str, Exception]] = []
            if not model_names:
                return ok, failed
            with ThreadPoolExecutor(max_workers=len(model_names)) as pool:
                futures = {
                    pool.submit(
                        _call_model,
                        client=client,
                        api_key=api_key,
                        model=model,
                        data_url=data_url,
                    ): model
                    for model in model_names
                }
                for future in as_completed(futures):
                    model = futures[future]
                    try:
                        ok.append(future.result())
                    except Exception as exc:
                        failed.append((model, exc))
                        errors.append(f"{model}: {_sanitize_diagnostic(str(exc))}")
            return ok, failed

        def _transient_models(failed):
            return [m for m, exc in failed if _is_retryable(exc)]

        with httpx.Client(timeout=_TIMEOUT_SECONDS) as client:
            scores, failed = _run_models(client, models)
            retry_used = False

            # Every cheap call failed transiently: one backed-off retry round.
            if not scores:
                retry_models = _transient_models(failed)
                if retry_models:
                    retry_used = True
                    time.sleep(_RETRY_BACKOFF_SECONDS)
                    print(f"[openrouter] retrying transient failures once: {retry_models}")
                    scores, failed = _run_models(client, retry_models)

            # Still nothing: the expert (if configured) is the availability fallback.
            if not scores and expert_available:
                try:
                    expert_score = _call_model(
                        client=client, api_key=api_key, model=expert_model, data_url=data_url
                    )
                    return _combine([expert_score])
                except Exception as exc:
                    errors.append(f"{expert_model}: {_sanitize_diagnostic(str(exc))}")
                    print(f"[openrouter] expert fallback failed: {errors[-1]}")

            # Cheap pool disagrees: one blind expert call breaks the tie.
            expert_resolved = False
            if scores and expert_available and _is_disputed(scores):
                try:
                    scores.append(
                        _call_model(
                            client=client, api_key=api_key, model=expert_model, data_url=data_url
                        )
                    )
                    expert_resolved = True
                except Exception as exc:
                    errors.append(f"{expert_model}: {_sanitize_diagnostic(str(exc))}")
                    print(f"[openrouter] expert call failed: {errors[-1]}")

            # Expert unavailable/failed and the dispute stands: spend the one
            # retry round on transiently-failed cheap models instead.
            if scores and not expert_resolved and not retry_used and _is_disputed(scores):
                retry_models = _transient_models(failed)
                if retry_models:
                    retry_used = True
                    time.sleep(_RETRY_BACKOFF_SECONDS)
                    print(f"[openrouter] retrying transient failures once: {retry_models}")
                    retry_scores, _ = _run_models(client, retry_models)
                    scores.extend(retry_scores)

        # Keep using any successful model results rather than failing
        # the entire analysis because one or two providers were unavailable.
        if not scores:
            # Keep technical provider errors in server logs only.
            print(
                "[openrouter] all models failed: "
                + ("; ".join(errors[:3]) if errors else "unknown error")
            )
            diagnostic = (
                "; ".join(errors[:3])
                if errors
                else "All configured OpenRouter vision models failed."
            )
            raise DetectionError(
                diagnostic,
                diagnostic=diagnostic,
                user_message=_PUBLIC_ANALYSIS_ERROR,
            )

        return _combine(scores)