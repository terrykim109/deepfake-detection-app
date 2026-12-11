import asyncio

import reverse_search


class _FakeResponse:
    status_code = 200

    def __init__(self, payload):
        self._payload = payload

    def json(self):
        return self._payload


def _fake_client(payload):
    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def get(self, *args, **kwargs):
            return _FakeResponse(payload)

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
