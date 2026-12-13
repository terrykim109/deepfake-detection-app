import os

import pytest

from forensics.edges import detect_edges, edge_block_grid

SAMPLES_DIR = os.path.join(os.path.dirname(__file__), "..", "..", "Sample photos")


def _read(filename: str) -> bytes:
    with open(os.path.join(SAMPLES_DIR, filename), "rb") as f:
        return f.read()


@pytest.mark.parametrize("filename", ["sample_deepfake.jpg", "JPG Photo.jpg"])
def test_detect_edges_on_sample_images(filename):
    result = detect_edges(_read(filename))

    assert result["available"] is True
    assert result["image_base64"].startswith("data:image/png;base64,")
    assert isinstance(result["mean_edge_density"], float)
    assert result["block_size"] == 16


def test_detect_edges_on_corrupt_bytes():
    result = detect_edges(b"not an image")

    assert result["available"] is False
    assert "error" in result


def test_edge_block_grid_shape_matches_noise_block_grid():
    from forensics.noise import noise_block_grid

    data = _read("sample_deepfake.jpg")
    assert edge_block_grid(data).shape == noise_block_grid(data).shape


def test_edge_heatmap_is_coloured_per_pixel():
    import base64
    import io

    import numpy as np
    from PIL import Image

    # Black left half, white right half: one sharp vertical edge at x=24,
    # which falls inside the second 16-pixel block column (x 16-31).
    pixels = np.zeros((64, 64), dtype=np.uint8)
    pixels[:, 24:] = 255
    buffer = io.BytesIO()
    Image.fromarray(pixels).save(buffer, format="PNG")

    result = detect_edges(buffer.getvalue())
    png = base64.b64decode(result["image_base64"].split(",", 1)[1])
    heatmap = np.asarray(Image.open(io.BytesIO(png)).convert("RGB"))

    assert heatmap.shape[:2] == (64, 64)
    # Same block, different colours: the edge pixel is hot, a flat pixel
    # 4px away is not. A per-block map would colour both the same.
    assert not np.array_equal(heatmap[8, 24], heatmap[8, 20])
