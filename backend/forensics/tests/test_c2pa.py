"""C2PA checks use images signed in-test with a throwaway CA + signing
certificate, so they exercise real manifest parsing and validation."""

import datetime
import io
from unittest.mock import patch

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID
from PIL import Image

c2pa = pytest.importorskip("c2pa")

from forensics import c2pa as c2pa_module  # noqa: E402
from forensics.c2pa import check_c2pa  # noqa: E402

_SOURCE = "http://cv.iptc.org/newscodes/digitalsourcetype/"


def _key_usage(**flags):
    names = ("digital_signature", "content_commitment", "key_encipherment", "data_encipherment",
             "key_agreement", "key_cert_sign", "crl_sign", "encipher_only", "decipher_only")
    return x509.KeyUsage(**{n: flags.get(n, False) for n in names})


@pytest.fixture(scope="module")
def signer_pem():
    now = datetime.datetime.now(datetime.timezone.utc)
    ca_key = ec.generate_private_key(ec.SECP256R1())
    ca_name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Test Root CA"),
                         x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Test Org")])
    ca = (x509.CertificateBuilder().subject_name(ca_name).issuer_name(ca_name)
          .public_key(ca_key.public_key()).serial_number(x509.random_serial_number())
          .not_valid_before(now - datetime.timedelta(days=1))
          .not_valid_after(now + datetime.timedelta(days=30))
          .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True)
          .add_extension(_key_usage(key_cert_sign=True, crl_sign=True), critical=True)
          .add_extension(x509.SubjectKeyIdentifier.from_public_key(ca_key.public_key()), critical=False)
          .sign(ca_key, hashes.SHA256()))
    key = ec.generate_private_key(ec.SECP256R1())
    leaf = (x509.CertificateBuilder()
            .subject_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Test Signer"),
                                     x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Test Org")]))
            .issuer_name(ca_name).public_key(key.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(now - datetime.timedelta(days=1))
            .not_valid_after(now + datetime.timedelta(days=30))
            .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
            .add_extension(_key_usage(digital_signature=True), critical=True)
            .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.EMAIL_PROTECTION]), critical=False)
            .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), critical=False)
            .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(ca_key.public_key()),
                           critical=False)
            .sign(ca_key, hashes.SHA256()))
    certs = leaf.public_bytes(serialization.Encoding.PEM) + ca.public_bytes(serialization.Encoding.PEM)
    key_pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                serialization.NoEncryption())
    return certs, key_pem


def _image_bytes(fmt="JPEG"):
    buffer = io.BytesIO()
    Image.new("RGB", (64, 64), (120, 30, 200)).save(buffer, fmt)
    return buffer.getvalue()


def _sign(signer_pem, source_type="digitalCapture", fmt="JPEG"):
    certs, key = signer_pem
    signer = c2pa.Signer.from_info(c2pa.C2paSignerInfo(b"es256", certs, key, None))
    # c2pa requires a source type on a "created" action; digitalCapture = camera.
    action = {"action": "c2pa.created", "digitalSourceType": _SOURCE + source_type}
    manifest = {
        "claim_generator_info": [{"name": "Test Generator", "version": "1.0"}],
        "assertions": [{"label": "c2pa.actions.v2", "data": {"actions": [action]}}],
    }
    out = io.BytesIO()
    mime = "image/jpeg" if fmt == "JPEG" else "image/png"
    c2pa.Builder(manifest).sign(signer, mime, io.BytesIO(_image_bytes(fmt)), out)
    return out.getvalue()


@pytest.mark.parametrize("fmt", ["JPEG", "PNG"])
def test_plain_image_has_no_credentials(fmt):
    result = check_c2pa(_image_bytes(fmt))

    assert result["available"] is True
    assert result["found"] is False
    assert result["status"] == "none"
    assert result["claim_generator"] is None
    assert result["ai_content"] is None


@pytest.mark.parametrize("fmt", ["JPEG", "PNG"])
def test_signed_image_is_valid_and_reports_generator(signer_pem, fmt):
    result = check_c2pa(_sign(signer_pem, fmt=fmt))

    assert result["found"] is True
    assert result["status"] == "valid"
    assert result["claim_generator"] == "Test Generator 1.0"
    assert result["signer"] == "Test Org"
    assert result["ai_content"] is None


@pytest.mark.parametrize(
    "source_type, expected",
    [
        ("trainedAlgorithmicMedia", "generated"),
        ("compositeWithTrainedAlgorithmicMedia", "composite"),
        ("digitalCapture", None),
    ],
)
def test_declared_ai_source_type(signer_pem, source_type, expected):
    assert check_c2pa(_sign(signer_pem, source_type))["ai_content"] == expected


def test_file_changed_after_signing_is_invalid(signer_pem):
    signed = bytearray(_sign(signer_pem, "trainedAlgorithmicMedia"))
    signed[-200] ^= 0xFF  # flip bits in the image data, after the manifest

    result = check_c2pa(bytes(signed))

    assert result["found"] is True
    assert result["status"] == "invalid"


def test_c2pa_like_bytes_are_not_a_false_positive():
    # The old byte search reported this as "found".
    fake = b"\xff\xd8\xff\xeb\x00\x10jumb" b'...{"claim_generator":"Test Tool/1.0"}...'

    result = check_c2pa(fake)

    assert result["found"] is False
    assert result["status"] == "none"


def test_empty_bytes():
    assert check_c2pa(b"")["status"] == "none"


def test_fallback_without_library_is_marked_unverified():
    fake = b"\xff\xd8\xff\xeb\x00\x10jumb..."
    with patch.object(c2pa_module, "_c2pa", None):
        found = check_c2pa(fake)
        missing = check_c2pa(_image_bytes())

    assert found["found"] is True
    assert found["status"] == "unverified"
    assert missing["status"] == "none"
