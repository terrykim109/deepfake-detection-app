from pathlib import Path

import pytest

from detection.face_landmarks import FaceLandmarks, detect_face
from detection.general_cues import (
    CATEGORIES,
    CUES,
    empty_teaching,
    select_general_cues,
    static_library,
)
from forensics import run_forensics

SAMPLES = Path(__file__).resolve().parents[2] / "Sample photos"

FACE = FaceLandmarks(
    width=400, height=400, box=(100, 100, 200, 200), right_eye=(160, 180), left_eye=(240, 180),
    nose=(200, 220), mouth_right=(170, 260), mouth_left=(230, 260),
)


def _forensics(
    *,
    make=None,
    model=None,
    software=None,
    size=(1200, 900),
    fmt="JPEG",
    noise=(100.0, 150.0),
    noise_marked=0.02,
    ela_marked=0.0,
    ela_applicable=True,
    c2pa=("none", None, None),
):
    """run_forensics() output with nothing notable, unless overridden. *_marked: share of blocks."""
    w, h = size
    status, ai_content, claim_generator = c2pa
    return {
        "metadata": {
            "available": True, "camera_make": make, "camera_model": model, "software": software,
            "date_taken": None, "has_gps": False,
            "file_info": {"format": fmt, "width": w, "height": h, "mode": "RGB"},
        },
        "noise": {
            "available": True, "mean_block_variance": noise[0], "std_block_variance": noise[1],
            "outlier_block_count": round(noise_marked * 1000), "total_block_count": 1000,
        },
        "ela": {
            "available": True, "applicable": ela_applicable, "mean_error": 1.0, "max_error": 20.0,
            "outlier_block_count": round(ela_marked * 1000), "total_block_count": 1000,
        },
        "c2pa": {
            "available": True, "found": status != "none", "status": status,
            "ai_content": ai_content, "claim_generator": claim_generator,
        },
    }


def _camera_photo(**kwargs):
    return _forensics(make="Canon", model="EOS R6", **kwargs)


def _cue(out, key):
    return next(c for c in out["general_cues"] if c["key"] == key)


def _keys(out):
    return [c["key"] for c in out["general_cues"]]


# --- Catalogue integrity ---


def test_wording_matches_the_rest_of_the_app():
    """The app says "AI-generated" or "manipulated" (see the prompt in detection/openrouter.py)."""
    text = str(static_library()).lower()
    assert "deepfake" not in text


def test_catalogue_is_consistent():
    keys = [c.key for c in CUES]
    category_ids = {c.id for c in CATEGORIES}
    assert len(keys) == len(set(keys))
    assert len(category_ids) == len(CATEGORIES)
    for cue in CUES:
        assert cue.category in category_ids
        assert cue.graphic and cue.topics
        assert len(cue.label) <= 80
        assert len(cue.explanation) <= 280, cue.key
        assert len(cue.tip) <= 200, cue.key
    for cat in CATEGORIES:
        assert cat.graphic and len(cat.note) <= 160, cat.id
        assert any(c.category == cat.id for c in CUES), cat.id


def test_static_library_lists_every_category_and_tip():
    lib = static_library()
    assert [c["id"] for c in lib["categories"]] == [c.id for c in CATEGORIES]
    assert sum(len(c["tips"]) for c in lib["categories"]) == len(CUES)
    assert all("applies_because" not in t for c in lib["categories"] for t in c["tips"])


# --- Forensics signals ---


def test_missing_camera_info_is_neutral_and_never_leads():
    """Most shared photos lack camera details, and the Forensics panel says so."""
    for face in (None, FACE):
        for verdict in ("fake", "warn", None):
            out = select_general_cues(face, _forensics(), [], verdict)
            assert _keys(out)[-1] == "missing_camera_info"
            assert _cue(out, "missing_camera_info")["tone"] == "guidance"
    assert "missing_camera_info" not in _keys(select_general_cues(None, _forensics(), [], "real"))


def test_camera_photo_has_no_missing_camera_cue():
    out = select_general_cues(None, _camera_photo(), [], "fake")
    assert "missing_camera_info" not in _keys(out)


def test_generator_software_is_cited():
    out = select_general_cues(None, _forensics(software="Midjourney v6"), [], "fake")
    assert _keys(out)[0] == "generator_software"
    assert "Midjourney v6" in out["general_cues"][0]["applies_because"]
    assert "editor_software" not in _keys(out)


def test_editor_software():
    out = select_general_cues(None, _camera_photo(software="Adobe Photoshop 25.0"), [], "fake")
    assert "editor_software" in _keys(out)


@pytest.mark.parametrize("ai_content,words", [("generated", "it was made with AI"), ("composite", "parts of it")])
def test_credentials_naming_ai_come_first_whatever_the_verdict(ai_content, words):
    for verdict in ("fake", "warn", "real", None):
        out = select_general_cues(
            FACE, _camera_photo(c2pa=("valid", ai_content, "Adobe Firefly")), [], verdict
        )
        cue = out["general_cues"][0]
        assert cue["key"] == "ai_credentials"
        assert cue["tone"] == "suspicion"
        assert words in cue["applies_because"] and "Adobe Firefly" in cue["applies_because"]


def test_broken_credentials_are_not_called_intact():
    out = select_general_cues(None, _camera_photo(c2pa=("invalid", "generated", "Adobe Firefly")), [], "fake")
    assert _keys(out)[0] == "broken_credentials"
    assert not {"ai_credentials", "content_credentials"} & set(_keys(out))


def test_intact_credentials_without_ai_are_not_suspicious():
    out = select_general_cues(None, _camera_photo(c2pa=("valid", None, "Leica M11")), [], "fake")
    assert _cue(out, "content_credentials")["tone"] == "guidance"
    assert "ai_credentials" not in _keys(out)


@pytest.mark.parametrize("status", ["none", "unverified"])
def test_absent_or_unchecked_credentials_give_no_cue(status):
    out = select_general_cues(None, _camera_photo(c2pa=(status, None, None)), [], "fake")
    assert not any(c["forensics_section"] == "c2pa" for c in out["general_cues"])


def test_generator_dimensions():
    assert "generator_size" in _keys(select_general_cues(None, _camera_photo(size=(1024, 1024)), [], "fake"))
    assert "generator_size" in _keys(select_general_cues(None, _camera_photo(size=(832, 1216)), [], "fake"))
    assert "generator_size" not in _keys(select_general_cues(None, _camera_photo(size=(4032, 3024)), [], "fake"))


def test_even_noise():
    even = select_general_cues(None, _camera_photo(noise=(100.0, 50.0)), [], "fake")
    normal = select_general_cues(None, _camera_photo(noise=(100.0, 200.0)), [], "fake")
    assert "even_noise" in _keys(even)
    assert "even_noise" not in _keys(normal)


def test_patchy_noise_uses_the_share_of_marked_blocks():
    assert "patchy_noise" in _keys(select_general_cues(None, _camera_photo(noise_marked=0.10), [], "fake"))
    # Untouched photos have some marked blocks too
    assert "patchy_noise" not in _keys(select_general_cues(None, _camera_photo(noise_marked=0.06), [], "fake"))


def test_uneven_compression_needs_marked_blocks_and_a_jpeg():
    marked = select_general_cues(None, _camera_photo(ela_marked=0.02), [], "fake")
    unmarked = select_general_cues(None, _camera_photo(ela_marked=0.0), [], "fake")
    png = select_general_cues(None, _camera_photo(ela_marked=0.02, ela_applicable=False, fmt="PNG"), [], "fake")
    assert "uneven_compression" in _keys(marked)
    assert "uneven_compression" not in _keys(unmarked)
    assert "uneven_compression" not in _keys(png)


def test_missing_block_counts_skip_the_cue():
    forensics = _camera_photo(noise_marked=0.5, ela_marked=0.5)
    del forensics["noise"]["total_block_count"], forensics["ela"]["outlier_block_count"]
    out = select_general_cues(None, forensics, [], "fake")
    assert not {"patchy_noise", "uneven_compression"} & set(_keys(out))


def test_failed_section_skips_its_cue():
    forensics = _forensics()
    forensics["metadata"] = {"available": False, "error": "boom"}
    out = select_general_cues(None, forensics, [], "fake")
    assert out["source"] == "tailored"
    assert not any(c["forensics_section"] == "metadata" for c in out["general_cues"])


# --- Face vs no face ---


def test_face_gives_face_cues():
    out = select_general_cues(FACE, _camera_photo(), [], "fake")
    cats = {c["category"] for c in out["general_cues"]}
    assert "face" in cats
    assert not cats & {"hands_body", "text", "scene"}


def test_no_face_gives_scene_cues():
    out = select_general_cues(None, _camera_photo(), [], "fake")
    cats = {c["category"] for c in out["general_cues"]}
    assert "face" not in cats
    assert cats & {"hands_body", "text", "scene"}


# --- Static fallback ---


@pytest.mark.parametrize(
    "forensics",
    [
        None,
        {
            "metadata": {"available": False},
            "ela": {"available": False},
            "noise": {"available": False},
            "c2pa": {"found": False},
        },
    ],
)
def test_undetermined_image_returns_static(forensics):
    out = select_general_cues(None, forensics, [], None)
    assert out == empty_teaching()
    assert out["source"] == "static"


def test_face_without_forensics_is_still_tailored():
    out = select_general_cues(FACE, None, [], None)
    assert out["source"] == "tailored"
    assert {c["category"] for c in out["general_cues"]} == {"face"}


# --- Dedupe, counts, tone, categories ---


def test_topics_covered_by_findings_are_skipped():
    findings = [{"label": "Eye asymmetry", "explanation": "The eyes differ."}]
    out = select_general_cues(FACE, _camera_photo(), findings, "fake")
    assert "eye_asymmetry" not in _keys(out)


def test_dedupe_uses_whole_words():
    findings = [{"label": "Smooth texture", "explanation": "Odd textures."}]
    out = select_general_cues(None, _camera_photo(), findings, "fake")
    assert "garbled_text" in _keys(out)  # "texture" must not match "text"


def test_findings_get_tips_from_the_catalogue():
    findings = [
        {"id": "f1", "label": "Inconsistent eye reflections", "explanation": "x"},
        {"id": "f2", "label": "Odd earring", "explanation": "Close to the hair."},
        {"id": "f3", "label": "Garbled lettering", "explanation": "x"},
    ]
    out = select_general_cues(FACE, _camera_photo(), findings, "fake")
    assert [(t["finding_id"], t["key"]) for t in out["finding_tips"]] == [
        ("f1", "eye_asymmetry"), ("f3", "garbled_text"),
    ]
    assert all(t["tip"] and t["label"] for t in out["finding_tips"])


@pytest.mark.parametrize(
    "label,key",
    [  # labels returned by the live model for backend/Sample photos/
        ("Uneven cheek texture", "skin_texture"),
        ("Blending seam on neck", "jawline_seam"),
        ("Irregular teeth and mouth", "teeth_lips"),
        ("Painterly hair and ear detail", "hair_strands"),
        ("Mushy background faces", "repeated_textures"),
        ("Stylized background lighting", "lighting_shadows"),
        ("Inconsistent fur texture", None),
        ("Wing pattern and color", None),
        ("Distorted clothing pattern", None),
        ("Extra antennae", None),
    ],
)
def test_real_labels_get_a_fitting_tip_or_none(label, key):
    out = select_general_cues(FACE, _camera_photo(), [{"id": "f1", "label": label, "explanation": "x"}], "fake")
    assert [tip["key"] for tip in out["finding_tips"]] == ([key] if key else [])


def test_everyday_use_of_sign_is_not_about_signage():
    findings = [{"id": "f1", "label": "Sign of blending", "explanation": "A sign of editing."}]
    out = select_general_cues(None, _camera_photo(), findings, "fake")
    assert out["finding_tips"] == []
    assert "garbled_text" in _keys(out)


def test_findings_alone_are_enough_for_tips():
    findings = [{"id": "f1", "label": "Waxy skin", "explanation": "x"}]
    out = select_general_cues(None, None, findings, "fake")
    assert out["source"] == "tailored"
    assert out["finding_tips"][0]["key"] == "skin_texture"


@pytest.mark.parametrize("tips,expected", [(0, 4), (1, 3), (2, 2), (3, 2)])
def test_fewer_general_cues_when_flagged_areas_have_tips(tips, expected):
    labels = ["Extra finger", "Garbled text", "Mismatched shadow"]
    findings = [{"id": f"f{i}", "label": label, "explanation": "x"} for i, label in enumerate(labels[:tips])]
    out = select_general_cues(None, _forensics(), findings, "warn")
    assert len(out["finding_tips"]) == tips
    assert len(out["general_cues"]) == expected


@pytest.mark.parametrize("verdict,tone", [("fake", "suspicion"), ("warn", "suspicion"), ("real", "guidance"), (None, "guidance")])
def test_tone_follows_the_verdict(verdict, tone):
    out = select_general_cues(FACE, _camera_photo(), [], verdict)
    assert {c["tone"] for c in out["general_cues"]} == {tone}


def test_real_verdict_gives_two_cues():
    assert len(select_general_cues(None, _forensics(), [], "real")["general_cues"]) == 2


def test_file_facts_then_measurements_then_visual_cues():
    out = select_general_cues(FACE, _forensics(software="DALL-E 3", noise_marked=0.2), [], "fake")
    assert _keys(out)[:2] == ["generator_software", "patchy_noise"]
    assert out["general_cues"][2]["forensics_section"] is None


def test_categories_match_cues():
    out = select_general_cues(FACE, _forensics(), [], "fake")
    cues = out["general_cues"]
    assert [c["id"] for c in cues] == [f"g{i}" for i in range(1, len(cues) + 1)]
    listed = [cid for cat in out["cue_categories"] for cid in cat["cue_ids"]]
    assert sorted(listed) == sorted(c["id"] for c in cues)
    by_id = {c["id"]: c for c in cues}
    for cat in out["cue_categories"]:
        assert cat["title"] and cat["note"] and cat["graphic"]
        assert all(by_id[cid]["category"] == cat["id"] for cid in cat["cue_ids"])
    # Ordered by each category's best-ranked cue
    first_seen = list(dict.fromkeys(c["category"] for c in cues))
    assert [cat["id"] for cat in out["cue_categories"]] == first_seen


# --- Real images ---


def test_real_face_image_end_to_end():
    data = (SAMPLES / "sample_deepfake_1.jpg").read_bytes()
    out = select_general_cues(detect_face(data), run_forensics(data), [], "fake")
    assert out["source"] == "tailored"
    assert _keys(out)[0] == "patchy_noise"
    assert "eye_asymmetry" in _keys(out)
    assert _keys(out)[-1] == "missing_camera_info"


def test_undecodable_image_end_to_end_is_static():
    data = b"not an image at all"
    out = select_general_cues(detect_face(data), run_forensics(data), [], None)
    assert out["source"] == "static"
