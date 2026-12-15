from pathlib import Path

import cv2
import numpy as np

import detection.face_landmarks as face_landmarks
from detection.face_landmarks import detect_face

SAMPLE_FACE = Path(__file__).resolve().parents[2] / "Sample photos" / "sample_deepfake.jpg"


def test_returns_none_for_undecodable_bytes():
    assert detect_face(b"not an image") is None


def test_returns_none_for_blank_image():
    ok, encoded = cv2.imencode(".png", np.full((200, 200, 3), 255, dtype=np.uint8))
    assert ok
    assert detect_face(encoded.tobytes()) is None


def test_returns_none_without_model_file(monkeypatch, tmp_path):
    monkeypatch.setattr(face_landmarks, "_MODEL_PATH", tmp_path / "missing.onnx")
    assert detect_face(b"anything") is None


def test_finds_landmarks_on_sample_photo():
    face = detect_face(SAMPLE_FACE.read_bytes())

    assert face is not None
    assert face.box[2] > 0 and face.box[3] > 0
    for px, py in (face.right_eye, face.left_eye, face.nose, face.mouth_right, face.mouth_left):
        assert 0 <= px <= face.width and 0 <= py <= face.height
    # Subject's right eye is on the image left, and eyes sit above the mouth
    assert face.right_eye[0] < face.left_eye[0]
    assert face.right_eye[1] < face.mouth_right[1]
