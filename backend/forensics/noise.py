from __future__ import annotations

import base64
from typing import Any

import cv2
import numpy as np

from .local_outliers import draw_outlier_outlines, local_outlier_mask

BLOCK_SIZE = 16


def _block_grid(high_pass: np.ndarray) -> np.ndarray:
    """Per-BLOCK_SIZE-block variance of a high-pass (Laplacian) map."""
    height, width = high_pass.shape
    rows = max(height // BLOCK_SIZE, 1)
    cols = max(width // BLOCK_SIZE, 1)

    block_variance = np.zeros((rows, cols), dtype=np.float64)
    for r in range(rows):
        for c in range(cols):
            y0, y1 = r * BLOCK_SIZE, min((r + 1) * BLOCK_SIZE, height)
            x0, x1 = c * BLOCK_SIZE, min((c + 1) * BLOCK_SIZE, width)
            block_variance[r, c] = high_pass[y0:y1, x0:x1].var()
    return block_variance


def noise_block_grid(image_bytes: bytes) -> np.ndarray:
    """Raw per-block noise-variance grid, for the Learn-page precompute script.

    Unlike analyze_noise() below (which drives the live Results-page endpoint and
    still uses a Laplacian high-pass), this uses a denoising residual: a denoised
    copy of the image is subtracted from the original, and block variance is
    measured on what's left over. The Laplacian overlaps heavily with the
    Sobel-based edge/gradient signal (both just measure "how much high-frequency
    detail is here"), so it mostly re-flags sharp edges and texture rather than
    anything noise-specific. The denoising residual is a meaningfully different,
    if noisier and slower (seconds, not milliseconds, per image), signal — more
    appropriate for a one-time offline precompute than a live per-request path.
    """
    buffer = np.frombuffer(image_bytes, dtype=np.uint8)
    image = cv2.imdecode(buffer, cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("Could not decode image bytes")
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    denoised = cv2.fastNlMeansDenoising(gray, None, h=10, templateWindowSize=7, searchWindowSize=21)
    residual = gray.astype(np.float64) - denoised.astype(np.float64)
    return _block_grid(residual)


def analyze_noise(image_bytes: bytes) -> dict[str, Any]:
    try:
        buffer = np.frombuffer(image_bytes, dtype=np.uint8)
        image = cv2.imdecode(buffer, cv2.IMREAD_COLOR)
        if image is None:
            raise ValueError("Could not decode image bytes")

        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        high_pass = cv2.Laplacian(gray, cv2.CV_64F)

        height, width = high_pass.shape
        block_variance = _block_grid(high_pass)

        mean_variance = float(block_variance.mean())
        std_variance = float(block_variance.std())
        outlier_mask = local_outlier_mask(block_variance)
        outlier_count = int(outlier_mask.sum())
        total_block_count = int(block_variance.size)

        normalized = cv2.normalize(block_variance, None, 0, 255, cv2.NORM_MINMAX)
        heatmap_small = cv2.applyColorMap(normalized.astype(np.uint8), cv2.COLORMAP_JET)
        heatmap = cv2.resize(heatmap_small, (width, height), interpolation=cv2.INTER_NEAREST)
        draw_outlier_outlines(heatmap, outlier_mask, BLOCK_SIZE)

        success, encoded_png = cv2.imencode(".png", heatmap)
        if not success:
            raise ValueError("Could not encode noise heatmap")
        encoded = base64.b64encode(encoded_png.tobytes()).decode("ascii")

        return {
            "available": True,
            "image_base64": f"data:image/png;base64,{encoded}",
            "mean_block_variance": mean_variance,
            "std_block_variance": std_variance,
            "outlier_block_count": outlier_count,
            "total_block_count": total_block_count,
            "block_size": BLOCK_SIZE,
        }
    except Exception as exc:
        return {"available": False, "error": str(exc)}
