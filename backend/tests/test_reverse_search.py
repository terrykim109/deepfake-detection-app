import asyncio

import reverse_search


class _FakeResponse:
    def __init__(self, payload, status_code=200):
        self._payload = payload
        self.status_code = status_code
        self.text = ""

    def json(self):
        return self._payload


def _fake_client(payload, post_payload=None, get_status=200, post_status=200):
    calls = {"get": 0, "post": 0}

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def get(self, *args, **kwargs):
            calls["get"] += 1
            return _FakeResponse(payload, get_status)

        async def post(self, *args, **kwargs):
            calls["post"] += 1
            return _FakeResponse(post_payload if post_payload is not None else payload, post_status)

    FakeAsyncClient.calls = calls
    return FakeAsyncClient


def _run_search(monkeypatch, payload):
    monkeypatch.setattr(reverse_search, "SCRAPPA_API_KEY", "test-key")
    monkeypatch.setattr(reverse_search.httpx, "AsyncClient", _fake_client(payload))
    return asyncio.run(reverse_search.reverse_image_search("https://example.com/img.jpg"))


def _item(link, position=1):
    return {"title": f"Title for {link}", "link": link, "position": position}


def test_counts_are_pre_cap_and_retained_list_is_capped_at_50(monkeypatch, capsys):
    exact = [_item(f"https://example.com/exact{i}.jpg", i + 1) for i in range(3)]
    visual = [_item(f"https://example.com/visual{i}.jpg", i + 1) for i in range(56)]
    visual.append(_item("https://example.com/visual0.jpg"))  # duplicate within visual
    visual.append(_item("https://example.com/exact0.jpg"))  # duplicate of an exact link
    visual.append(_item("https://www.google.com/search?q=coffee"))  # generic landing, filtered
    visual.append({"title": "No link"})  # dropped by normalization
    related = [_item(f"https://example.com/related{i}.jpg") for i in range(55)]
    related += [_item("https://example.com/related0.jpg")] * 5  # duplicates

    result = _run_search(
        monkeypatch,
        {"exact_matches": exact, "visual_matches": visual, "related_content": related},
    )

    # Counts reflect the provider's post-filter/de-dupe totals, not the cap.
    assert result["status"] == "ok"
    assert result["exact_count"] == 3
    assert result["visual_count"] == 56
    assert result["total_count"] == 59
    assert result["related_count"] == 55

    # Retained/displayed list is capped at 50 combined, exact matches first.
    assert len(result["results"]) == 50
    assert [r["match_type"] for r in result["results"][:3]] == ["exact"] * 3
    assert all(r["match_type"] == "visual" for r in result["results"][3:])

    out = capsys.readouterr().out
    assert "provider exact=3 visual=60" in out
    assert "retained=50/50" in out


def test_under_cap_counts_match_retained_results(monkeypatch):
    result = _run_search(
        monkeypatch,
        {
            "exact_matches": [_item("https://example.com/a.jpg")],
            "visual_matches": [_item("https://example.com/b.jpg"), _item("https://example.com/c.jpg")],
            "related_content": [],
        },
    )
    assert result["total_count"] == 3
    assert result["exact_count"] == 1
    assert result["visual_count"] == 2
    assert len(result["results"]) == 3


def test_empty_result_keeps_related_count(monkeypatch):
    result = _run_search(
        monkeypatch,
        {
            "exact_matches": [],
            "visual_matches": [],
            "related_content": [_item("https://example.com/r1.jpg"), _item("https://example.com/r2.jpg")],
        },
    )
    assert result["status"] == "empty"
    assert result["total_count"] == 0
    assert result["related_count"] == 2
    assert result["results"] == []


def test_missing_api_key_returns_generic_user_error(monkeypatch, capsys):
    monkeypatch.setattr(reverse_search, "SCRAPPA_API_KEY", "")
    result = asyncio.run(reverse_search.reverse_image_search("https://example.com/img.jpg"))
    assert result["status"] == "error"
    assert result["error"] == reverse_search.USER_ERROR_UNAVAILABLE
    assert "SCRAPPA_API_KEY" not in result["error"]
    assert "not configured" in capsys.readouterr().out


def test_non_https_url_returns_generic_user_error(monkeypatch):
    monkeypatch.setattr(reverse_search, "SCRAPPA_API_KEY", "test-key")
    result = asyncio.run(reverse_search.reverse_image_search("http://localhost/img.jpg"))
    assert result["status"] == "error"
    assert result["error"] == reverse_search.USER_ERROR_UNAVAILABLE


def test_provider_http_error_is_logged_not_shown_to_user(monkeypatch, capsys):
    class _ErrResponse:
        status_code = 402
        text = "insufficient credits"

        def json(self):
            return {"error": "insufficient credits"}

    class _ErrClient:
        def __init__(self, *a, **k):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def get(self, *a, **k):
            return _ErrResponse()

    monkeypatch.setattr(reverse_search, "SCRAPPA_API_KEY", "test-key")
    monkeypatch.setattr(reverse_search.httpx, "AsyncClient", _ErrClient)
    result = asyncio.run(reverse_search.reverse_image_search("https://example.com/img.jpg"))
    assert result["status"] == "error"
    assert result["error"] == reverse_search.USER_ERROR_UNAVAILABLE
    assert "402" not in result["error"] and "credits" not in result["error"]
    assert "402" in capsys.readouterr().out  # detail preserved server-side


def test_timeout_returns_generic_unavailable_message(monkeypatch):
    import httpx

    class _SlowClient:
        def __init__(self, *a, **k):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def get(self, *a, **k):
            raise httpx.TimeoutException("timed out")

    monkeypatch.setattr(reverse_search, "SCRAPPA_API_KEY", "test-key")
    monkeypatch.setattr(reverse_search.httpx, "AsyncClient", _SlowClient)
    result = asyncio.run(reverse_search.reverse_image_search("https://example.com/img.jpg"))
    assert result["status"] == "error"
    assert result["error"] == reverse_search.USER_ERROR_UNAVAILABLE
    assert result["results"] == []


def _run_search_with_bytes(monkeypatch, client_cls):
    monkeypatch.setattr(reverse_search, "SCRAPPA_API_KEY", "test-key")
    monkeypatch.setattr(reverse_search.httpx, "AsyncClient", client_cls)
    return asyncio.run(
        reverse_search.reverse_image_search(
            "https://example.com/img.jpg",
            image_bytes=b"\xff\xd8\xff fake jpeg",
            content_type="image/jpeg",
            filename="photo.jpg",
        )
    )


def test_url_fallback_kicks_in_on_upload_empty(monkeypatch):
    # Upload (POST) is primary; URL (GET) is the fallback.
    client_cls = _fake_client(
        {"exact_matches": [], "visual_matches": [_item("https://example.com/v.jpg")], "related_content": []},
        post_payload={"exact_matches": [], "visual_matches": [], "related_content": []},
    )
    result = _run_search_with_bytes(monkeypatch, client_cls)
    assert client_cls.calls == {"get": 1, "post": 1}
    assert result["status"] == "ok"
    assert result["visual_count"] == 1


def test_url_fallback_kicks_in_on_upload_error(monkeypatch):
    client_cls = _fake_client(
        {"exact_matches": [_item("https://example.com/e.jpg")], "visual_matches": [], "related_content": []},
        post_payload={"error": "boom"},
        post_status=500,
    )
    result = _run_search_with_bytes(monkeypatch, client_cls)
    assert client_cls.calls == {"get": 1, "post": 1}
    assert result["status"] == "ok"
    assert result["exact_count"] == 1


def test_url_fallback_not_used_when_upload_succeeds(monkeypatch):
    client_cls = _fake_client(
        {"exact_matches": [], "visual_matches": [], "related_content": []},
        post_payload={"exact_matches": [], "visual_matches": [_item("https://example.com/v.jpg")], "related_content": []},
    )
    result = _run_search_with_bytes(monkeypatch, client_cls)
    assert client_cls.calls == {"get": 0, "post": 1}
    assert result["status"] == "ok"


def test_url_fallback_keeps_upload_empty_when_url_errors(monkeypatch):
    client_cls = _fake_client(
        {"error": "insufficient credits"},
        post_payload={"exact_matches": [], "visual_matches": [], "related_content": [_item("https://example.com/r.jpg")]},
        get_status=402,
    )
    result = _run_search_with_bytes(monkeypatch, client_cls)
    assert client_cls.calls == {"get": 1, "post": 1}
    assert result["status"] == "empty"
    assert result["related_count"] == 1
