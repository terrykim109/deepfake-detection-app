import os

import pytest

from forensics.noise import analyze_noise

SAMPLES_DIR = os.path.join(
    os.path.dirname(__file__), "..", "..", "ml", "model_1"
)


def _read(filename: str) -> bytes:
    with open(os.path.join(SAMPLES_DIR, filename), "rb") as f:
        return f.read()


@pytest.mark.parametrize(
    "filename", ["sample_image_real.jpg", "sample_image_deepfake.jpg"]
)
def test_analyze_noise_on_sample_images(filename):
    result = analyze_noise(_read(filename))

    assert result["available"] is True
    assert result["image_base64"].startswith("data:image/png;base64,")
    assert isinstance(result["mean_block_variance"], float)
    assert isinstance(result["outlier_block_count"], int)


def test_analyze_noise_on_corrupt_bytes():
    result = analyze_noise(b"not an image")

    assert result["available"] is False
    assert "error" in result


def test_learn_grid_uses_the_same_method_as_the_live_check():
    import io

    import numpy as np
    from PIL import Image

    from forensics.local_outliers import local_outlier_mask
    from forensics.noise import noise_block_grid

    rng = np.random.default_rng(1)
    buffer = io.BytesIO()
    Image.fromarray(rng.integers(0, 255, (64, 96, 3), dtype=np.uint8)).save(buffer, "PNG")
    data = buffer.getvalue()

    grid = noise_block_grid(data)
    live = analyze_noise(data)

    assert live["mean_block_variance"] == float(grid.mean())
    assert live["outlier_block_count"] == int(local_outlier_mask(grid).sum())
