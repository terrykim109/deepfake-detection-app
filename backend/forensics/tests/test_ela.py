import io
import os

import pytest
from PIL import Image

from forensics.ela import generate_ela

SAMPLES_DIR = os.path.join(
    os.path.dirname(__file__), "..", "..", "ml", "model_1"
)


def _read(filename: str) -> bytes:
    with open(os.path.join(SAMPLES_DIR, filename), "rb") as f:
        return f.read()


@pytest.mark.parametrize(
    "filename", ["sample_image_real.jpg", "sample_image_deepfake.jpg"]
)
def test_generate_ela_on_jpeg_samples(filename):
    result = generate_ela(_read(filename))

    assert result["available"] is True
    assert result["image_base64"].startswith("data:image/png;base64,")
    assert isinstance(result["mean_error"], float)
    assert isinstance(result["max_error"], float)


def test_generate_ela_on_png_input_converts_to_rgb():
    buffer = io.BytesIO()
    Image.new("RGBA", (32, 32), color=(255, 0, 0, 128)).save(buffer, format="PNG")

    result = generate_ela(buffer.getvalue())

    assert result["available"] is True
    assert result["image_base64"].startswith("data:image/png;base64,")


def test_generate_ela_on_corrupt_bytes():
    result = generate_ela(b"not an image")

    assert result["available"] is False
    assert "error" in result


def _encoded(fmt: str) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (48, 48), color=(10, 120, 200)).save(buffer, format=fmt)
    return buffer.getvalue()


def test_generate_ela_is_applicable_to_jpeg():
    result = generate_ela(_encoded("JPEG"))

    assert result["applicable"] is True
    assert result["note"] is None


@pytest.mark.parametrize("fmt", ["PNG", "WEBP"])
def test_generate_ela_marks_non_jpeg_not_applicable(fmt):
    result = generate_ela(_encoded(fmt))

    # Still computed (for the technical view), but flagged.
    assert result["available"] is True
    assert result["applicable"] is False
    assert fmt in result["note"]



def _photo_like(size: int = 256):
    """Smooth gradient with light sensor-like noise, like a plain wall."""
    import numpy as np

    rng = np.random.default_rng(1)
    y, x = np.mgrid[0:size, 0:size]
    base = np.stack([80 + x * 0.4, 100 + y * 0.3, 140 + (x + y) * 0.1], -1)
    base = base + rng.normal(0, 4, (size, size, 3))
    return Image.fromarray(np.clip(base, 0, 255).astype(np.uint8))


def _jpeg(image: Image.Image, quality: int) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=quality)
    return buffer.getvalue()


def _block_mask(image_bytes: bytes):
    from forensics.ela import MIN_OUTLIER_DIFFERENCE, ela_block_grid
    from forensics.local_outliers import local_outlier_mask

    grid = ela_block_grid(image_bytes)
    return grid, local_outlier_mask(grid, min_difference=MIN_OUTLIER_DIFFERENCE)


def test_evenly_saved_photo_gets_no_random_squares():
    # One clean save: every block changes by about the same amount, so
    # nothing should be marked.
    _, mask = _block_mask(_jpeg(_photo_like(), quality=95))

    assert mask.sum() == 0


def test_patch_with_a_different_save_history_stands_out():
    import base64

    import numpy as np

    # Same picture everywhere; only the square in the middle was saved at low
    # quality before the whole image was saved again, like a pasted-in piece.
    canvas = _photo_like()
    low = Image.open(io.BytesIO(_jpeg(canvas, quality=40))).convert("RGB")
    canvas.paste(low.crop((96, 96, 160, 160)), (96, 96))
    image_bytes = _jpeg(canvas, quality=95)

    _, mask = _block_mask(image_bytes)
    inside = np.zeros_like(mask)
    inside[6:10, 6:10] = True
    assert mask[inside].sum() > 0
    assert mask[~inside].sum() == 0

    # On the drawn map the patch is clearly different from the rest (here
    # darker: it already lost its fine detail, so re-saving changes it less).
    result = generate_ela(image_bytes)
    png = base64.b64decode(result["image_base64"].split(",", 1)[1])
    drawn = np.asarray(Image.open(io.BytesIO(png)).convert("L"), dtype=float)
    patch = drawn[104:152, 104:152].mean()
    rest = drawn[10:80, 10:80].mean()
    assert rest > 2 * patch


def test_map_is_grey_except_for_the_red_squares():
    import base64

    import numpy as np

    # A colourful image: re-saving it changes the colour channels by different
    # amounts, which used to tint the whole map.
    rng = np.random.default_rng(2)
    colourful = Image.fromarray(rng.integers(0, 255, (128, 128, 3), dtype=np.uint8))
    result = generate_ela(_jpeg(colourful, quality=95))

    png = base64.b64decode(result["image_base64"].split(",", 1)[1])
    drawn = np.asarray(Image.open(io.BytesIO(png)).convert("RGB")).astype(int)
    red_square = (drawn[..., 0] == 255) & (drawn[..., 1] == 0) & (drawn[..., 2] == 0)
    grey = (drawn[..., 0] == drawn[..., 1]) & (drawn[..., 1] == drawn[..., 2])

    assert (grey | red_square).all()
