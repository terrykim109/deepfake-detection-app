import httpx
import pytest

from detection import openrouter as orouter
from detection.openrouter import (
    OpenRouterEnsembleDetector,
    _ModelCallError,
    _ModelScore,
    _combine,
    _extract_json,
    _http_error_detail,
    _is_disputed,
    _parse_findings,
    _parse_model_payload,
    _resolve_detection_mode,
)
from detection.base import DetectionError


def test_http_error_detail_extracts_provider_message():
    response = httpx.Response(
        429,
        json={"error": {"message": "Rate limit exceeded"}},
    )
    assert _http_error_detail(response) == "Rate limit exceeded"


def test_detection_error_keeps_public_message_separate_from_diagnostic():
    diagnostic = "google/model: HTTP 429: Rate limit exceeded"
    public_message = (
        "We couldn't analyze this image right now. "
        "Please try again in a moment."
    )
    error = DetectionError(
        diagnostic,
        diagnostic=diagnostic,
        user_message=public_message,
    )

    assert error.user_message == public_message
    assert error.diagnostic == diagnostic


def test_extract_json_recovers_truncated_model_payload():
    payload = (
        '{"verdict": "warn", "confidence": 70, '
        '"summary": "The image shows soft, uniform textures and dreamy lighting '
        "consistent with AI-generated art"
    )

    assert _extract_json(payload) == {
        "verdict": "warn",
        "confidence": "70",
        "summary": "The image shows soft, uniform textures and dreamy lighting "
        "consistent with AI-generated art",
        "findings": [],
    }


def test_extract_json_recovers_complete_findings_from_truncated_payload():
    payload = (
        '{"verdict":"fake","confidence":88,"summary":"Looks edited.",'
        '"findings":[{"label":"Jaw line","explanation":"Edges look warped.",'
        '"x":0.1,"y":0.2,"w":0.3,"h":0.25},{"label":"Incomplete'
    )
    data = _extract_json(payload)
    assert data["verdict"] == "fake"
    assert len(data["findings"]) == 1
    assert data["findings"][0]["label"] == "Jaw line"


def test_parse_findings_accepts_percent_coordinates():
    findings = _parse_findings(
        [
            {
                "label": "Eyes",
                "explanation": "Reflections look inconsistent.",
                "x": 20,
                "y": 30,
                "w": 25,
                "h": 15,
            }
        ],
        verdict="warn",
    )
    assert len(findings) == 1
    assert findings[0]["x"] == 0.2
    assert findings[0]["y"] == 0.3
    assert findings[0]["w"] == 0.25
    assert findings[0]["h"] == 0.15


def test_parse_model_payload_accepts_text_content_parts():
    score = _parse_model_payload(
        "test-model",
        {
            "model": "served-model",
            "choices": [
                {
                    "message": {
                        "content": [
                            {"type": "output_text", "text": '{"verdict":"real",'},
                            {"type": "output_text", "text": '"confidence":12,'},
                            {"type": "output_text", "text": '"summary":"Looks authentic."}'},
                        ]
                    }
                }
            ],
        },
    )

    assert score.model == "served-model"
    assert score.verdict == "real"
    assert score.confidence == 12
    assert score.summary == "Looks authentic."


def test_extract_json_still_rejects_missing_required_fields():
    with pytest.raises(ValueError):
        _extract_json('{"verdict":"warn","confidence":70,')


def _score(verdict: str, confidence: int, summary: str) -> _ModelScore:
    return _ModelScore(
        model="test-model",
        verdict=verdict,
        confidence=confidence,
        summary=summary,
    )


def test_combine_agreeing_models_keeps_plain_summary():
    result = _combine([
        _score("real", 10, "Looks authentic."),
        _score("real", 20, "No obvious signs of manipulation."),
    ])

    assert result.verdict == "real"
    assert result.confidence == 15
    # Closest model's summary verbatim -- no ensemble/median annotation.
    assert result.summary == "Looks authentic."


def test_combine_disagreeing_models_forces_warn_without_technical_details():
    result = _combine([
        _score("real", 5, "This photo is clearly authentic."),
        _score("fake", 90, "This photo is clearly manipulated."),
    ])

    assert result.verdict == "warn"
    lowered = result.summary.lower()
    for technical_detail in ("ensemble", "median", "model", "disagree"):
        assert technical_detail not in lowered
    # Neither model's confident wording is kept: it would contradict "warn".
    assert "clearly" not in lowered


def test_combine_single_model_summary_unchanged():
    result = _combine([_score("warn", 55, "Some signals are mixed.")])

    assert result.verdict == "warn"
    assert result.summary == "Some signals are mixed."


def test_resolve_detection_mode_requires_a_configured_demo_model():
    assert _resolve_detection_mode("demo", "strong/model") == "demo"
    assert _resolve_detection_mode(" DEMO ", "strong/model") == "demo"
    assert _resolve_detection_mode("demo", "") == "main"
    assert _resolve_detection_mode("demo", None) == "main"
    assert _resolve_detection_mode("main", "strong/model") == "main"
    assert _resolve_detection_mode("bogus", "strong/model") == "main"
    assert _resolve_detection_mode(None, "strong/model") == "main"


def _fake_score(model: str) -> _ModelScore:
    return _ModelScore(
        model=model,
        verdict="fake",
        confidence=91,
        summary="Looks manipulated.",
    )


def _patch_analyze(monkeypatch, calls, *, fail_for=()):
    def fake_call(*, client, api_key, model, data_url):
        calls.append(model)
        if model in fail_for:
            raise RuntimeError(f"{model} unavailable")
        return _fake_score(model)

    monkeypatch.setattr(orouter, "_call_model", fake_call)
    monkeypatch.setattr(orouter, "OPENROUTER_API_KEY", "test-key")
    monkeypatch.setattr(orouter, "OPENROUTER_MODELS", ["cheap/model"])
    monkeypatch.setattr(orouter, "OPENROUTER_DEMO_MODEL", "strong/model")


def _analyze():
    return OpenRouterEnsembleDetector().analyze(
        image_bytes=b"fake-image-bytes",
        filename="photo.jpg",
        content_type="image/jpeg",
    )


def test_demo_mode_calls_only_the_demo_model(monkeypatch):
    calls: list[str] = []
    _patch_analyze(monkeypatch, calls)
    monkeypatch.setattr(orouter, "DETECTION_MODE", "demo")

    result = _analyze()

    assert calls == ["strong/model"]
    assert result.verdict == "fake"
    assert result.confidence == 91


def test_main_mode_never_calls_the_demo_model(monkeypatch):
    calls: list[str] = []
    _patch_analyze(monkeypatch, calls)
    monkeypatch.setattr(orouter, "DETECTION_MODE", "main")

    _analyze()

    assert calls == ["cheap/model"]


def test_demo_failure_falls_back_to_main_process(monkeypatch):
    calls: list[str] = []
    _patch_analyze(monkeypatch, calls, fail_for={"strong/model"})
    monkeypatch.setattr(orouter, "DETECTION_MODE", "demo")

    result = _analyze()

    assert calls == ["strong/model", "cheap/model"]
    assert result.confidence == 91


def test_is_disputed_thresholds():
    assert not _is_disputed([])
    assert not _is_disputed([_score("fake", 90, "x")])
    assert not _is_disputed([_score("real", 10, "x"), _score("real", 80, "y")])
    # Different verdicts but spread below the threshold: not a dispute.
    assert not _is_disputed([_score("real", 35, "x"), _score("warn", 50, "y")])
    assert _is_disputed([_score("real", 5, "x"), _score("fake", 90, "y")])
    assert _is_disputed([_score("real", 5, "x"), _score("fake", 35, "y")])


def _patch_pool(monkeypatch, calls, outcomes, *, models, expert=""):
    queues = {name: list(items) for name, items in outcomes.items()}

    def fake_call(*, client, api_key, model, data_url):
        calls.append(model)
        outcome = queues[model].pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome

    monkeypatch.setattr(orouter, "_call_model", fake_call)
    monkeypatch.setattr(orouter, "OPENROUTER_API_KEY", "test-key")
    monkeypatch.setattr(orouter, "OPENROUTER_MODELS", models)
    monkeypatch.setattr(orouter, "OPENROUTER_DEMO_MODEL", "")
    monkeypatch.setattr(orouter, "OPENROUTER_EXPERT_MODEL", expert)
    monkeypatch.setattr(orouter, "DETECTION_MODE", "main")
    monkeypatch.setattr(orouter, "_RETRY_BACKOFF_SECONDS", 0)


def test_dispute_calls_expert_once_and_combines_all_four(monkeypatch):
    calls: list[str] = []
    _patch_pool(
        monkeypatch,
        calls,
        {
            "m1": [_score("real", 5, "authentic")],
            "m2": [_score("fake", 90, "manipulated")],
            "m3": [_score("warn", 50, "mixed")],
            "expert/model": [_score("warn", 55, "still mixed")],
        },
        models=["m1", "m2", "m3"],
        expert="expert/model",
    )

    result = _analyze()

    assert set(calls[:3]) == {"m1", "m2", "m3"}
    assert calls[3:] == ["expert/model"]
    # median of [5, 50, 55, 90] = 52; pool still polarized -> warn.
    assert result.confidence == 52
    assert result.verdict == "warn"


def test_no_dispute_skips_expert(monkeypatch):
    calls: list[str] = []
    _patch_pool(
        monkeypatch,
        calls,
        {
            "m1": [_score("real", 10, "a")],
            "m2": [_score("real", 20, "b")],
            "m3": [_score("real", 30, "c")],
            "expert/model": [_score("fake", 99, "unused")],
        },
        models=["m1", "m2", "m3"],
        expert="expert/model",
    )

    result = _analyze()

    assert set(calls) == {"m1", "m2", "m3"}
    assert result.verdict == "real"
    assert result.confidence == 20


def test_transient_failure_is_retried_once(monkeypatch):
    calls: list[str] = []
    _patch_pool(
        monkeypatch,
        calls,
        {"cheap/model": [_ModelCallError("HTTP 429", retryable=True), _fake_score("cheap/model")]},
        models=["cheap/model"],
    )

    result = _analyze()

    assert calls == ["cheap/model", "cheap/model"]
    assert result.confidence == 91


def test_permanent_failure_is_not_retried(monkeypatch):
    calls: list[str] = []
    _patch_pool(
        monkeypatch,
        calls,
        {"cheap/model": [_ModelCallError("HTTP 404", retryable=False), _fake_score("cheap/model")]},
        models=["cheap/model"],
    )

    with pytest.raises(DetectionError):
        _analyze()

    assert calls == ["cheap/model"]


def test_all_cheap_down_falls_back_to_expert(monkeypatch):
    calls: list[str] = []
    _patch_pool(
        monkeypatch,
        calls,
        {
            "cheap/model": [
                _ModelCallError("HTTP 503", retryable=True),
                _ModelCallError("HTTP 503", retryable=True),
            ],
            "expert/model": [_fake_score("expert/model")],
        },
        models=["cheap/model"],
        expert="expert/model",
    )

    result = _analyze()

    assert calls == ["cheap/model", "cheap/model", "expert/model"]
    assert result.verdict == "fake"
    assert result.confidence == 91


def test_expert_failure_falls_back_to_transient_retry(monkeypatch):
    calls: list[str] = []
    _patch_pool(
        monkeypatch,
        calls,
        {
            "m1": [_score("real", 5, "authentic")],
            "m2": [_score("fake", 90, "manipulated")],
            "m3": [
                _ModelCallError("HTTP 429", retryable=True),
                _score("real", 10, "authentic on retry"),
            ],
            "expert/model": [RuntimeError("expert down")],
        },
        models=["m1", "m2", "m3"],
        expert="expert/model",
    )

    result = _analyze()

    assert calls.count("m3") == 2
    assert calls.count("expert/model") == 1
    # Scores [5, 90, 10]: median 10 but still polarized -> warn.
    assert result.verdict == "warn"
    assert result.confidence == 10
