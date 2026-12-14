from __future__ import annotations

import base64
import io
from typing import Any

import numpy as np
from PIL import Image, ImageChops

from .local_outliers import draw_outlier_outlines, local_outlier_mask

BLOCK_SIZE = 16

# The map is brightened by the same fixed amount for every image, so dark
# always means little change and bright always means a lot. Scaling to each
# image's brightest pixel instead let one stray pixel turn everything else
# near-black and hid pasted-in areas. A change of 13+ grey levels is white.
DISPLAY_GAIN = 20.0

# A block only gets a red square if its average change also differs from its
# neighbours by at least 1 grey level. Most re-saved photos change very
# evenly, and without this floor the relative rule marked random blocks.
MIN_OUTLIER_DIFFERENCE = 1.0

# ELA measures how a file reacts to one more round of JPEG compression, which
# only says something about files that were JPEGs to begin with. On PNG, WebP
# and other formats the map mostly follows texture, so it is still produced
# (for the technical view) but marked as not applicable.
NOT_APPLICABLE_NOTE = (
    "Error level analysis only works on JPEG files, so it isn't meaningful for this {fmt} file."
)


def _diff_array(image_bytes: bytes, quality: int) -> np.ndarray:
    with Image.open(io.BytesIO(image_bytes)) as original:
        original_rgb = original.convert("RGB")

    resaved_buffer = io.BytesIO()
    original_rgb.save(resaved_buffer, format="JPEG", quality=quality)
    resaved_buffer.seek(0)
    with Image.open(resaved_buffer) as resaved:
        diff = ImageChops.difference(original_rgb, resaved)

    return np.asarray(diff, dtype=np.float64)


def _block_grid(diff_array: np.ndarray) -> np.ndarray:
    """Per-BLOCK_SIZE-block mean error, from the per-pixel RGB diff array."""
    intensity = diff_array.mean(axis=-1)
    height, width = intensity.shape
    rows = max(height // BLOCK_SIZE, 1)
    cols = max(width // BLOCK_SIZE, 1)

    block_mean = np.zeros((rows, cols), dtype=np.float64)
    for r in range(rows):
        for c in range(cols):
            y0, y1 = r * BLOCK_SIZE, min((r + 1) * BLOCK_SIZE, height)
            x0, x1 = c * BLOCK_SIZE, min((c + 1) * BLOCK_SIZE, width)
            block_mean[r, c] = intensity[y0:y1, x0:x1].mean()
    return block_mean


def ela_block_grid(image_bytes: bytes, quality: int = 90) -> np.ndarray:
    """Raw per-block ELA-error grid, for the Learn-page precompute script."""
    return _block_grid(_diff_array(image_bytes, quality))


def generate_ela(image_bytes: bytes, quality: int = 90) -> dict[str, Any]:
    try:
        with Image.open(io.BytesIO(image_bytes)) as probe:
            source_format = (probe.format or "").upper()
        applicable = source_format in {"JPEG", "MPO"}
        diff_array = _diff_array(image_bytes, quality)
        max_error = float(diff_array.max()) if diff_array.size else 0.0
        mean_error = float(diff_array.mean()) if diff_array.size else 0.0

        if diff_array.size:
            block_mean = _block_grid(diff_array)
            outlier_mask = local_outlier_mask(
                block_mean, min_difference=MIN_OUTLIER_DIFFERENCE
            )
            outlier_count = int(outlier_mask.sum())
            total_block_count = int(block_mean.size)
        else:
            outlier_mask = None
            outlier_count = 0
            total_block_count = 0

        # Grey, not colour: each pixel shows the average change of its red, green
        # and blue, the same measure the red squares use. Showing the channels
        # separately coloured the map with JPEG's colour fringes, which looked
        # like the red squares and didn't match the black-to-white scale.
        grey = np.clip(diff_array.mean(axis=-1) * DISPLAY_GAIN, 0, 255).astype(np.uint8)
        amplified = np.repeat(grey[..., np.newaxis], 3, axis=-1)
        if outlier_mask is not None:
            # amplified is RGB, so red is (255, 0, 0) here.
            draw_outlier_outlines(amplified, outlier_mask, BLOCK_SIZE, color=(255, 0, 0))
        ela_image = Image.fromarray(amplified)

        output_buffer = io.BytesIO()
        ela_image.save(output_buffer, format="PNG")
        encoded = base64.b64encode(output_buffer.getvalue()).decode("ascii")

        return {
            "available": True,
            "applicable": applicable,
            "note": None
            if applicable
            else NOT_APPLICABLE_NOTE.format(fmt=source_format or "non-JPEG"),
            "image_base64": f"data:image/png;base64,{encoded}",
            "mean_error": mean_error,
            "max_error": max_error,
            "jpeg_quality": quality,
            "outlier_block_count": outlier_count,
            "total_block_count": total_block_count,
            "block_size": BLOCK_SIZE,
        }
    except Exception as exc:
        return {"available": False, "error": str(exc)}
