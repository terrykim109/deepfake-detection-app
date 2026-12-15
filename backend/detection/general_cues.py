# detection/general_cues.py — picks "how to check this yourself" cues for the Results page.
#
# The vision models often flag no areas, or only one. These cues fill that gap: general signs of
# AI-generated or edited images, chosen to fit the analyzed photo and grouped by category. The
# module also serves the full tip library (GET /api/teaching/tips), used when nothing about the
# photo can be determined. See docs/TEACHABLE.md.
#
# Wording follows frontend/src/components/forensicsCopy.ts: cues are hints, never proof, and must
# not contradict what the Forensics panel says about the same check.

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Callable

from detection.face_landmarks import FaceLandmarks

# --- Thresholds -------------------------------------------------------------------------
# Checked against backend/Sample photos/ with the neighbour-based block counts from
# forensics/local_outliers.py (2026-12-15). Only seven images, so revisit with more photos.
#   noise std/mean block variance: 0.60 – 4.19
#   noise marked blocks:           1.4 – 5.6 %, then 10.7 % and 15.7 %
#   ELA marked blocks (JPEG):      0.0 – 0.5 %, then 1.2 %
EVEN_NOISE_RATIO = 0.75  # std/mean of block noise variance below this → unusually even
PATCHY_NOISE_FRACTION = 0.08  # share of blocks the grain check marks
UNEVEN_COMPRESSION_FRACTION = 0.01  # share of blocks the compression check marks
GENERATOR_SIDES = {512, 640, 768, 832, 896, 1024, 1152, 1216, 1344, 1536, 1792, 2048}

GENERATOR_KEYWORDS = (
    "midjourney", "dall-e", "dall·e", "dalle", "stable diffusion", "stablediffusion", "sdxl",
    "firefly", "imagen", "gemini", "openai", "chatgpt", "leonardo", "ideogram", "flux",
    "comfyui", "automatic1111", "novelai", "runway", "dreamstudio", "bing image creator",
)
EDITOR_KEYWORDS = (
    "photoshop", "gimp", "lightroom", "canva", "snapseed", "picsart", "facetune",
    "affinity", "pixelmator", "paint.net", "faceapp",
)

MAX_CUES = 4
STATIC_TIPS_URL = "/api/teaching/tips"


# --- Catalogue --------------------------------------------------------------------------


@dataclass(frozen=True)
class Category:
    id: str
    title: str
    note: str  # short note for the expandable header, ≤ 160 chars
    graphic: str


@dataclass(frozen=True)
class _Ctx:
    face: FaceLandmarks | None
    metadata: dict[str, Any] | None  # None when unavailable
    noise: dict[str, Any] | None
    ela: dict[str, Any] | None
    c2pa: dict[str, Any] | None  # only when found

    @property
    def has_face(self) -> bool:
        return self.face is not None


@dataclass(frozen=True)
class Cue:
    key: str
    category: str
    label: str
    explanation: str  # ≤ 280 chars
    tip: str  # ≤ 200 chars
    graphic: str
    # Words that mean a model finding is about this cue. Avoid general ones such as "texture" or
    # "pattern": they match labels about fur, wings or clothing, which need a different tip.
    topics: tuple[str, ...]
    forensics_section: str | None  # metadata | noise | ela | c2pa | None (visual cue)
    condition: Callable[[_Ctx], str | None]  # returns applies_because, or None
    # strong: a fact about the file that stands whatever the verdict; listed first.
    # weak:   common in untouched photos too; always neutral, at most one, listed last.
    strength: str = "normal"


CATEGORIES: tuple[Category, ...] = (
    Category("face", "Faces",
             "AI tools often get small facial details wrong: eyes, teeth, skin and hair.",
             "category-face"),
    Category("hands_body", "Hands & bodies",
             "Hands, fingers and limbs are hard to generate and often have the wrong count or shape.",
             "category-hands-body"),
    Category("text", "Text & signage",
             "AI images often contain lettering that looks like text from afar but is garbled up close.",
             "category-text"),
    Category("lighting", "Lighting & shadows",
             "Light and shadows should agree with one another. Generated scenes often mix light directions.",
             "category-lighting"),
    Category("scene", "Backgrounds & geometry",
             "Look past the subject: straight lines, patterns and background objects often break down.",
             "category-scene"),
    Category("file", "File & camera data",
             "A file can record how it was made, but that record is often missing.",
             "category-file"),
    Category("pixels", "Noise & compression",
             "Added or retouched areas can have different grain or compression from the rest.",
             "category-pixels"),
)
_CATEGORY_BY_ID = {c.id: c for c in CATEGORIES}


def _match(text: str | None, keywords: tuple[str, ...]) -> str | None:
    lowered = (text or "").lower()
    return next((k for k in keywords if k in lowered), None)


def _cond_missing_camera(ctx: _Ctx) -> str | None:
    m = ctx.metadata
    if m is None or m.get("camera_make") or m.get("camera_model"):
        return None
    return "This file doesn't record which camera took it."


def _cond_generator_software(ctx: _Ctx) -> str | None:
    if ctx.metadata is None:
        return None
    software = str(ctx.metadata.get("software") or "").strip()
    if not software or not _match(software, GENERATOR_KEYWORDS):
        return None
    return f'The file\'s software tag names "{software[:60]}", which is an AI image tool.'


def _cond_editor_software(ctx: _Ctx) -> str | None:
    if ctx.metadata is None:
        return None
    software = str(ctx.metadata.get("software") or "").strip()
    if not software or _match(software, GENERATOR_KEYWORDS) or not _match(software, EDITOR_KEYWORDS):
        return None
    return f'The file\'s software tag names "{software[:60]}", an image editor.'


def _made_with(ctx: _Ctx) -> str:
    generator = str((ctx.c2pa or {}).get("claim_generator") or "").strip()
    return f" Made with {generator[:60]}." if generator else ""


# Same cases as describeC2pa() in forensicsCopy.ts. "unverified" gets no cue: the credentials
# could not be checked, so there is nothing to tell the user.
def _cond_ai_credentials(ctx: _Ctx) -> str | None:
    if ctx.c2pa is None or ctx.c2pa.get("status") != "valid":
        return None
    if ctx.c2pa.get("ai_content") == "generated":
        return f"This file's credentials are intact and say it was made with AI.{_made_with(ctx)}"
    if ctx.c2pa.get("ai_content") == "composite":
        return f"This file's credentials are intact and say parts of it were made with AI.{_made_with(ctx)}"
    return None


def _cond_broken_credentials(ctx: _Ctx) -> str | None:
    if ctx.c2pa is None or ctx.c2pa.get("status") != "invalid":
        return None
    return "This file has content credentials, but they don't match the image."


def _cond_intact_credentials(ctx: _Ctx) -> str | None:
    if ctx.c2pa is None or ctx.c2pa.get("status") != "valid" or ctx.c2pa.get("ai_content"):
        return None
    return f"This file's credentials are intact and record where it came from.{_made_with(ctx)}"


def _cond_generator_size(ctx: _Ctx) -> str | None:
    info = (ctx.metadata or {}).get("file_info") or {}
    w, h = info.get("width"), info.get("height")
    if not isinstance(w, int) or not isinstance(h, int):
        return None
    if w == h and w >= 256:
        return f"The image is square ({w}×{h}), a common default for AI image tools."
    if w in GENERATOR_SIDES and h in GENERATOR_SIDES:
        return f"The image size ({w}×{h}) matches a size AI image tools often produce."
    return None


def _cond_even_noise(ctx: _Ctx) -> str | None:
    n = ctx.noise
    if n is None:
        return None
    mean, std = n.get("mean_block_variance"), n.get("std_block_variance")
    if not isinstance(mean, (int, float)) or not isinstance(std, (int, float)) or mean <= 0:
        return None
    if std / mean >= EVEN_NOISE_RATIO:
        return None
    return "The fine grain in this image is unusually even from area to area."


def _marked_share(check: dict[str, Any] | None) -> float | None:
    """Share of blocks a map-based check marked with a red square, or None if unknown."""
    marked, total = (check or {}).get("outlier_block_count"), (check or {}).get("total_block_count")
    if not isinstance(marked, int) or not isinstance(total, int) or total <= 0:
        return None
    return marked / total


def _cond_patchy_noise(ctx: _Ctx) -> str | None:
    share = _marked_share(ctx.noise)
    if share is None or share < PATCHY_NOISE_FRACTION:
        return None
    return "The grain check marked more spots than usual in this image."


def _cond_uneven_compression(ctx: _Ctx) -> str | None:
    # Only meaningful for files that were JPEGs to begin with (see forensics/ela.py)
    if ctx.ela is None or ctx.ela.get("applicable") is not True:
        return None
    share = _marked_share(ctx.ela)
    if share is None or share < UNEVEN_COMPRESSION_FRACTION:
        return None
    return "The compression check marked spots that differ from the area around them."


def _face(ctx: _Ctx) -> str | None:
    return "A face was found in this image." if ctx.has_face else None


def _no_face(ctx: _Ctx) -> str | None:
    return None if ctx.has_face else "No face was found, so the rest of the scene is the best place to look."


def _any_visual(ctx: _Ctx) -> str:
    if ctx.has_face:
        return "Light on the face should match the rest of the scene."
    return "Every scene has light sources, and generated ones often disagree."


CUES: tuple[Cue, ...] = (
    # --- file (forensics: c2pa / metadata) ---
    Cue("ai_credentials", "file", "Content credentials name AI",
        "Content credentials (C2PA) are a signed record of how an image was made. Some AI tools add "
        "them to the images they create.",
        "Open Forensics and read “Content credentials (C2PA)” to see which tool made the image.",
        "file-credentials", ("c2pa", "credentials"), "c2pa", _cond_ai_credentials, "strong"),
    Cue("generator_software", "file", "AI tool named in the file",
        "Some AI image tools write their name into the file. It suggests the image was made or "
        "processed with that tool, although this text can be edited.",
        "Open Forensics and check “Editing software” under “File details”.",
        "file-software", ("software", "generator"), "metadata", _cond_generator_software, "strong"),
    Cue("broken_credentials", "file", "Content credentials that don't match",
        "The image may have been changed after its credentials were added, or the credentials may have "
        "been copied from another file.",
        "Look for the original on the site or account that first posted it, and compare the two.",
        "file-credentials", ("c2pa", "credentials"), "c2pa", _cond_broken_credentials, "strong"),
    Cue("content_credentials", "file", "Content credentials present",
        "Content credentials (C2PA) are a signed record of where an image came from. Intact "
        "credentials help you trace it, but most images don't have any.",
        "Open Forensics and read “Content credentials (C2PA)” to see what the record says.",
        "file-credentials", ("c2pa", "credentials"), "c2pa", _cond_intact_credentials, "weak"),
    Cue("editor_software", "file", "Saved by an image editor",
        "Editing is common and doesn't mean an image is fake. Cropping or brightening a photo leaves "
        "the same trace as a bigger change.",
        "Look for areas that seem pasted in or retouched, and compare with other copies online.",
        "file-software", ("software", "edited", "editor"), "metadata", _cond_editor_software, "weak"),
    Cue("generator_size", "file", "A size AI tools often use",
        "AI image tools often produce set sizes such as 1024×1024. Many real photos are cropped or "
        "resized to the same shapes, so this is a weak hint on its own.",
        "Compare the size with the original upload if you can find it.",
        "file-dimensions", ("dimension", "resolution", "square"), "metadata", _cond_generator_size, "weak"),
    Cue("missing_camera_info", "file", "No camera details",
        "Cameras and phones usually record their make and model. Messaging apps, social media and "
        "screenshots remove it, so missing details are common and don't point either way.",
        "Ask whoever shared the image for the original file, which may still have its camera details.",
        "file-camera", ("camera", "exif", "metadata"), "metadata", _cond_missing_camera, "weak"),
    # --- pixels (forensics: noise / ela) ---
    Cue("patchy_noise", "pixels", "Patchy grain",
        "A pasted-in or retouched area can look smoother or grainier than the rest. Hair, fabric and "
        "outlines are often marked in untouched photos too.",
        "In Forensics, open the “Grain (noise)” map and look for red squares bunched into a shape.",
        "pixels-patchy-noise", ("noise", "grain", "patch"), "noise", _cond_patchy_noise),
    Cue("uneven_compression", "pixels", "Areas compressed differently",
        "An area added after the photo was saved may react differently when the image is saved again. "
        "Strong outlines can do this in real photos as well.",
        "In Forensics, open the “Compression (ELA)” map and look for an area with a sharp outline.",
        "pixels-compression", ("compression", "ela"), "ela", _cond_uneven_compression),
    Cue("even_noise", "pixels", "Unusually even grain",
        "Camera sensors leave fine grain that changes with light and detail. AI images can look equally "
        "smooth or grainy everywhere, and so can heavily filtered photos.",
        "Zoom in on flat areas like sky or skin. Real photos usually show slightly irregular grain.",
        "pixels-even-noise", ("noise", "grain", "smooth"), "noise", _cond_even_noise),
    # --- face (needs a detected face) ---
    Cue("eye_asymmetry", "face", "Eye asymmetry",
        "The two eyes may differ slightly in size, shape, or catchlights (the small reflections of "
        "light). Generated faces often get these details out of sync.",
        "Zoom in and compare both eyes. Do the reflections sit in the same spot?",
        "face-eyes", ("eye", "catchlight", "pupil", "iris"), None, _face),
    Cue("jawline_seam", "face", "Blending seam along the jawline",
        "Face swaps often leave a soft seam or unnatural smoothing where the generated face meets "
        "the original skin, neck, or hair.",
        "Look for a faint edge, a change in skin texture, or lighting that stops at the jaw.",
        "face-jawline", ("jaw", "jawline", "seam", "chin", "neck"), None, _face),
    Cue("teeth_lips", "face", "Teeth and lip detail",
        "AI tools struggle with teeth and lip edges: teeth can merge into one block, and the lip "
        "outline may blur or change sharpness.",
        "Check whether individual teeth are distinct and the lip edge stays sharp all the way around.",
        "face-mouth", ("teeth", "tooth", "lip", "mouth"), None, _face),
    Cue("hair_strands", "face", "Hair strand artifacts",
        "Fine hair is hard to synthesize. Strands may melt into the background, repeat, or end "
        "abruptly near the hairline.",
        "Follow a few strands at the hairline. Do they continue naturally into the background?",
        "face-hair", ("hair", "hairline", "strand"), None, _face),
    Cue("skin_texture", "face", "Overly smooth skin",
        "Generated skin is often waxy or airbrushed, with no pores, fine wrinkles or small blemishes, "
        "even in sharp photos.",
        "Zoom in on the cheeks and forehead. Real skin shows pores and slight unevenness.",
        "face-skin", ("skin", "pore", "waxy", "cheek", "forehead", "wrinkle"), None, _face),
    # --- scene (no face) ---
    Cue("hands_fingers", "hands_body", "Hands and fingers",
        "If people appear, check their hands. AI tools often add or merge fingers, bend joints "
        "oddly, or blur hands into objects.",
        "Count the fingers on each visible hand and check that they hold objects naturally.",
        "hands-fingers", ("hand", "finger", "thumb", "limb", "arm"), None, _no_face),
    Cue("garbled_text", "text", "Garbled text or signage",
        "AI images often include signs, labels or logos whose letters look plausible from afar "
        "but turn into nonsense when you read them.",
        "Zoom in on any writing and try to read it. Real text is consistent and spelled correctly.",
        "text-garbled", ("text", "letter", "lettering", "signage", "writing", "logo"), None, _no_face),
    Cue("warped_lines", "scene", "Warped lines and structures",
        "Straight edges such as door frames, windows, railings and tiles may bend, break or fail "
        "to line up in generated scenes.",
        "Follow straight lines across the image. Do they stay straight and meet where they should?",
        "scene-lines", ("line", "architecture", "building", "geometry", "warp"), None, _no_face),
    # --- any image ---
    Cue("lighting_shadows", "lighting", "Inconsistent lighting and shadows",
        "Shadows and highlights should all point to the same light sources. Generated scenes often "
        "mix directions or leave objects without shadows.",
        "Check where shadows fall and whether highlights on different objects agree.",
        "lighting-shadows", ("light", "lighting", "shadow", "highlight", "reflection"), None, _any_visual),
    # Last, because "background" also turns up in labels about something else ("Background lighting")
    Cue("repeated_textures", "scene", "Repeated or melting textures",
        "Backgrounds such as crowds, foliage or brickwork can repeat, smear, or melt into each "
        "other in generated images.",
        "Scan the background for copies of the same object or areas that turn into mush.",
        "scene-textures", ("background", "foliage", "crowd", "repeated", "repeating"), None, _no_face),
)


# --- Selection --------------------------------------------------------------------------


def _section(forensics: dict | None, name: str) -> dict | None:
    section = (forensics or {}).get(name)
    if not isinstance(section, dict):
        return None
    if name == "c2pa":
        return section if section.get("found") else None
    return section if section.get("available") else None


def _covered(cue: Cue, text: str) -> bool:
    return any(re.search(rf"\b{re.escape(t)}s?\b", text) for t in cue.topics)


def _finding_tips(findings: list[dict]) -> list[dict[str, Any]]:
    """What to check in each area the vision model flagged, from this catalogue.

    Matched on the label only: explanations mention other parts of the photo in passing.
    Areas that match no cue are left out.
    """
    tips = []
    for finding in findings:
        label = str(finding.get("label") or "")
        cue = next(
            (c for c in CUES if c.forensics_section is None and _covered(c, label.lower())), None
        )
        if cue is not None:
            tips.append({"finding_id": finding.get("id"), "label": label, "key": cue.key, "tip": cue.tip})
    return tips


def _tone(cue: Cue, verdict: str | None) -> str:
    if cue.strength == "strong":
        return "suspicion"
    if cue.strength == "weak":
        return "guidance"
    return "suspicion" if verdict in {"warn", "fake"} else "guidance"


def _cue_dict(cue: Cue, idx: int, reason: str, tone: str) -> dict[str, Any]:
    return {
        "id": f"g{idx}",
        "key": cue.key,
        "category": cue.category,
        "label": cue.label,
        "explanation": cue.explanation,
        "tip": cue.tip,
        "applies_because": reason,
        "graphic": cue.graphic,
        "tone": tone,
        "forensics_section": cue.forensics_section,
    }


def empty_teaching() -> dict[str, Any]:
    """Nothing could be picked: the frontend shows the library from STATIC_TIPS_URL instead."""
    return {
        "source": "static",
        "finding_tips": [],
        "general_cues": [],
        "cue_categories": [],
        "static_tips_url": STATIC_TIPS_URL,
    }


def select_general_cues(
    face: FaceLandmarks | None,
    forensics: dict | None,
    findings: list[dict] | None,
    verdict: str | None,
) -> dict[str, Any]:
    """Pick the cues that fit this image. Pure: no I/O, never reads the image itself.

    verdict is None when detection failed. Returns the `teaching` object of /api/analysis/run;
    see empty_teaching() for its shape when nothing about the image could be determined.
    """
    ctx = _Ctx(
        face=face,
        metadata=_section(forensics, "metadata"),
        noise=_section(forensics, "noise"),
        ela=_section(forensics, "ela"),
        c2pa=_section(forensics, "c2pa"),
    )
    findings = [f for f in findings or [] if isinstance(f, dict)]
    if not findings and not ctx.has_face and not any((ctx.metadata, ctx.noise, ctx.ela, ctx.c2pa)):
        return empty_teaching()

    finding_tips = _finding_tips(findings)
    finding_text = " ".join(
        f"{f.get('label') or ''} {f.get('explanation') or ''}" for f in findings
    ).lower()

    # Facts about this file first, then measurements, then things to look at. Weak cues are held
    # back: at most one is used, and never ahead of the others.
    strong, measured, visual, weak = [], [], [], []
    for cue in CUES:
        reason = cue.condition(ctx)
        if not reason or _covered(cue, finding_text):
            continue
        if cue.strength == "strong":
            strong.append((cue, reason))
        elif cue.strength == "weak":
            weak.append((cue, reason))
        else:
            (measured if cue.forensics_section else visual).append((cue, reason))
    ranked = strong + measured + visual

    target = 2 if verdict == "real" else max(2, MAX_CUES - len(finding_tips))
    room_for_weak = target > 2 and len(strong) + len(measured) < target
    picked = ranked[: target - 1] + weak[:1] if weak and room_for_weak else ranked[:target]

    cues = [_cue_dict(cue, i, reason, _tone(cue, verdict)) for i, (cue, reason) in enumerate(picked, 1)]

    categories: list[dict[str, Any]] = []
    by_id: dict[str, dict[str, Any]] = {}
    for cue in cues:
        entry = by_id.get(cue["category"])
        if entry is None:
            cat = _CATEGORY_BY_ID[cue["category"]]
            entry = {"id": cat.id, "title": cat.title, "note": cat.note, "graphic": cat.graphic, "cue_ids": []}
            by_id[cat.id] = entry
            categories.append(entry)
        entry["cue_ids"].append(cue["id"])

    return {
        "source": "tailored",
        "finding_tips": finding_tips,
        "general_cues": cues,
        "cue_categories": categories,
        "static_tips_url": STATIC_TIPS_URL,
    }


def static_library() -> dict[str, Any]:
    """Every category with every tip, for when the image can't be characterised."""
    return {
        "categories": [
            {
                "id": cat.id,
                "title": cat.title,
                "note": cat.note,
                "graphic": cat.graphic,
                "tips": [
                    {
                        "key": cue.key,
                        "label": cue.label,
                        "explanation": cue.explanation,
                        "tip": cue.tip,
                        "graphic": cue.graphic,
                        "forensics_section": cue.forensics_section,
                    }
                    for cue in CUES
                    if cue.category == cat.id
                ],
            }
            for cat in CATEGORIES
        ],
    }
