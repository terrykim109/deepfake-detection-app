import json

from forensics import summarize_forensics


def _full_forensics():
    return {
        "metadata": {
            "available": True,
            "file_info": {"format": "JPEG", "width": 800, "height": 600, "mode": "RGB"},
            "exif": {
                "GPSLatitude": "51.5, -0.12",
                "Software": "SecretSoft",
                "Make": "SecretMake",
                "Model": "SecretModel",
                "DateTimeOriginal": "2026:01:01 10:00:00",
            },
            "has_gps": True,
            "software": "SecretSoft",
            "camera_make": "SecretMake",
            "camera_model": "SecretModel",
            "date_taken": "2026:01:01 10:00:00",
        },
        "ela": {
            "available": True,
            "image_base64": "data:image/png;base64,SECRETELA",
            "mean_error": 1.5,
            "max_error": 42.0,
            "jpeg_quality": 90,
            "outlier_block_count": 4,
            "total_block_count": 1875,
            "block_size": 16,
        },
        "noise": {
            "available": True,
            "image_base64": "data:image/png;base64,SECRETNOISE",
            "mean_block_variance": 12.25,
            "std_block_variance": 3.5,
            "outlier_block_count": 2,
            "total_block_count": 1875,
            "block_size": 16,
        },
        "edges": {
            "available": True,
            "image_base64": "data:image/png;base64,SECRETEDGES",
            "mean_edge_density": 9.25,
            "std_edge_density": 4.5,
            "max_edge_density": 99.0,
            "outlier_block_count": 1,
            "total_block_count": 1875,
            "block_size": 16,
        },
        "c2pa": {
            "available": True,
            "found": True,
            "status": "valid",
            "detail": "Content credentials were found and match this file.",
            "claim_generator": "Some Generator 1.0",
            "signer": "SecretSigner",
            "ai_content": "generated",
        },
    }


def test_summarize_forensics_extracts_safe_scalars():
    summary = summarize_forensics(_full_forensics(), file_size=54321)

    assert summary["metadata"] == {
        "available": True,
        "format": "JPEG",
        "width": 800,
        "height": 600,
        "mode": "RGB",
        "fileSize": 54321,
        "hasExif": True,
        "hasGps": True,
    }
    assert summary["ela"] == {
        "available": True,
        "applicable": None,
        "meanError": 1.5,
        "maxError": 42.0,
        "jpegQuality": 90,
        "outlierBlockCount": 4,
        "totalBlockCount": 1875,
    }
    assert summary["noise"]["meanBlockVariance"] == 12.25
    assert summary["noise"]["stdBlockVariance"] == 3.5
    assert summary["edges"]["meanEdgeDensity"] == 9.25
    assert summary["edges"]["maxEdgeDensity"] == 99.0
    assert summary["c2pa"] == {
        "available": True,
        "found": True,
        "status": "valid",
        "aiContent": "generated",
        "claimGenerator": "Some Generator 1.0",
    }

    blob = json.dumps(summary)
    for forbidden in (
        "SECRETELA",
        "SECRETNOISE",
        "SECRETEDGES",
        "SecretSoft",
        "SecretMake",
        "SecretModel",
        "SecretSigner",
        "GPSLatitude",
        "51.5",
        "2026:01:01",
        "image_base64",
        "exif",
    ):
        assert forbidden not in blob


def test_summarize_forensics_handles_unavailable_sub_analyses():
    summary = summarize_forensics(
        {
            "metadata": {"available": False, "error": "boom"},
            "ela": {"available": False, "error": "boom"},
            # noise/edges/c2pa missing entirely
        },
        file_size=100,
    )
    assert summary["metadata"]["available"] is False
    assert summary["metadata"]["fileSize"] == 100
    assert summary["metadata"]["hasExif"] is False
    assert summary["ela"]["available"] is False
    assert summary["ela"]["meanError"] is None
    assert summary["noise"]["available"] is False
    assert summary["edges"]["available"] is False
    assert summary["c2pa"] == {
        "available": False, "found": False, "status": None, "aiContent": None, "claimGenerator": None,
    }


def test_summarize_forensics_none_or_empty():
    assert summarize_forensics(None) is None
    assert summarize_forensics({}) is None
    assert summarize_forensics({"metadata": "not-a-dict"}) is not None


def test_summarize_c2pa_completed_with_no_signature_found():
    from forensics.c2pa import check_c2pa

    summary = summarize_forensics({"c2pa": check_c2pa(b"plain image bytes with no signatures")})
    # Analysis ran, so available=True even though nothing was found.
    assert summary["c2pa"] == {
        "available": True, "found": False, "status": "none", "aiContent": None, "claimGenerator": None,
    }


def test_summarize_c2pa_unavailable_and_unknown_values():
    # _safe() failure shape
    summary = summarize_forensics({"c2pa": {"available": False, "error": "boom"}})
    assert summary["c2pa"]["available"] is False
    assert summary["c2pa"]["found"] is False
    assert summary["c2pa"]["status"] is None

    # Values outside the whitelist are dropped, not stored.
    summary = summarize_forensics(
        {"c2pa": {"available": True, "found": True, "status": "<script>", "ai_content": "maybe"}}
    )
    assert summary["c2pa"]["status"] is None
    assert summary["c2pa"]["aiContent"] is None


def test_summarize_ela_applicability():
    summary = summarize_forensics({"ela": {"available": True, "applicable": False, "mean_error": 1.0}})
    assert summary["ela"]["applicable"] is False
