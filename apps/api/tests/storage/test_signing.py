"""Request signing against AWS's published Signature Version 4 examples for S3."""

import hashlib
from datetime import UTC, datetime

from roomfit.storage import EMPTY_SHA256, sign

# docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html (example keys).
KEYS = {
    "access_key": "AKIAIOSFODNN7EXAMPLE",
    "secret_key": "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    "region": "us-east-1",
    "now": datetime(2013, 5, 24, tzinfo=UTC),
}


def signature(headers: dict[str, str]) -> str:
    return headers["authorization"].rsplit("Signature=", 1)[1]


def test_get_object_example() -> None:
    headers = sign(
        "GET",
        "https://examplebucket.s3.amazonaws.com/test.txt",
        {"Range": "bytes=0-9"},
        EMPTY_SHA256,
        **KEYS,  # type: ignore[arg-type]
    )

    assert "SignedHeaders=host;range;x-amz-content-sha256;x-amz-date" in headers["authorization"]
    assert signature(headers) == "f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"


def test_put_object_example_with_an_encoded_key() -> None:
    body = b"Welcome to Amazon S3."
    headers = sign(
        "PUT",
        "https://examplebucket.s3.amazonaws.com/test$file.text",
        {"Date": "Fri, 24 May 2013 00:00:00 GMT", "x-amz-storage-class": "REDUCED_REDUNDANCY"},
        hashlib.sha256(body).hexdigest(),
        **KEYS,  # type: ignore[arg-type]
    )

    assert signature(headers) == "98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd"


def test_the_secret_key_never_appears_in_the_headers() -> None:
    headers = sign("GET", "https://example.com/b/k", {}, EMPTY_SHA256, **KEYS)  # type: ignore[arg-type]
    assert not any(str(KEYS["secret_key"]) in value for value in headers.values())
