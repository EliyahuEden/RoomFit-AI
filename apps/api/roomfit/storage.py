"""Private object storage over the plain S3 API, signed with AWS Signature Version 4.

Only five calls are needed (put, get, delete, and checking or creating the
bucket), so this signs requests itself rather than adding an SDK. Like the
model clients, it takes its address and keys explicitly and never reads
credentials from the environment or from profiles on the machine.

Objects are never public: the browser gets photos through the API, which checks
ownership first. Path-style addresses (`endpoint/bucket/key`) work with every
S3-compatible service.
"""

import hashlib
import hmac
from datetime import UTC, datetime
from urllib.parse import quote, urlsplit

import httpx2

EMPTY_SHA256 = hashlib.sha256(b"").hexdigest()


class StorageError(Exception):
    """Storage refused or could not be reached. The message holds no keys or content."""


class ObjectNotFound(StorageError):
    pass


def _hmac(key: bytes, message: str) -> bytes:
    return hmac.new(key, message.encode(), hashlib.sha256).digest()


def sign(
    method: str,
    url: str,
    headers: dict[str, str],
    payload_sha256: str,
    *,
    access_key: str,
    secret_key: str,
    region: str,
    now: datetime,
) -> dict[str, str]:
    """Headers for a SigV4-signed S3 request: the given ones plus date, hash and
    Authorization. Every given header is signed."""
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    day = amz_date[:8]
    parts = urlsplit(url)
    signed = {k.lower(): " ".join(v.strip().split()) for k, v in headers.items()}
    signed["host"] = parts.netloc
    signed["x-amz-content-sha256"] = payload_sha256
    signed["x-amz-date"] = amz_date
    names = sorted(signed)
    query = "&".join(
        f"{quote(k, safe='-_.~')}={quote(v, safe='-_.~')}"
        for k, v in sorted(
            (pair.partition("=")[0], pair.partition("=")[2])
            for pair in parts.query.split("&")
            if pair
        )
    )
    canonical = "\n".join(
        [
            method,
            quote(parts.path or "/", safe="/-_.~"),
            query,
            "".join(f"{name}:{signed[name]}\n" for name in names),
            ";".join(names),
            payload_sha256,
        ]
    )
    scope = f"{day}/{region}/s3/aws4_request"
    to_sign = "\n".join(
        ["AWS4-HMAC-SHA256", amz_date, scope, hashlib.sha256(canonical.encode()).hexdigest()]
    )
    key = _hmac(
        _hmac(_hmac(_hmac(f"AWS4{secret_key}".encode(), day), region), "s3"), "aws4_request"
    )
    signature = hmac.new(key, to_sign.encode(), hashlib.sha256).hexdigest()
    return {
        **headers,
        "x-amz-content-sha256": payload_sha256,
        "x-amz-date": amz_date,
        "authorization": (
            f"AWS4-HMAC-SHA256 Credential={access_key}/{scope}, "
            f"SignedHeaders={';'.join(names)}, Signature={signature}"
        ),
    }


class ObjectStore:
    def __init__(
        self,
        endpoint: str,
        bucket: str,
        access_key: str,
        secret_key: str,
        region: str = "us-east-1",
        http_client: httpx2.Client | None = None,
        timeout_seconds: float = 30,
    ) -> None:
        self.bucket = bucket
        self._base = endpoint.rstrip("/")
        self._access_key = access_key
        self._secret_key = secret_key
        self._region = region
        self._timeout = timeout_seconds
        self._client = http_client or httpx2.Client(follow_redirects=False)

    def _url(self, key: str = "") -> str:
        return f"{self._base}/{quote(self.bucket, safe='')}" + (
            f"/{quote(key, safe='/-_.~')}" if key else ""
        )

    def _send(
        self, method: str, url: str, body: bytes = b"", headers: dict[str, str] | None = None
    ) -> httpx2.Response:
        digest = hashlib.sha256(body).hexdigest() if body else EMPTY_SHA256
        signed = sign(
            method,
            url,
            headers or {},
            digest,
            access_key=self._access_key,
            secret_key=self._secret_key,
            region=self._region,
            now=datetime.now(UTC),
        )
        try:
            return self._client.request(
                method, url, content=body or None, headers=signed, timeout=self._timeout
            )
        except httpx2.HTTPError as error:
            raise StorageError(f"storage unreachable ({type(error).__name__})") from error

    @staticmethod
    def _check(response: httpx2.Response, what: str) -> None:
        if response.status_code == 404:
            raise ObjectNotFound(f"{what}: not found")
        if response.status_code >= 300:
            raise StorageError(f"{what}: HTTP {response.status_code}")

    def put(self, key: str, data: bytes, content_type: str) -> None:
        response = self._send("PUT", self._url(key), data, {"content-type": content_type})
        self._check(response, "put")

    def get(self, key: str) -> bytes:
        response = self._send("GET", self._url(key))
        self._check(response, "get")
        return response.content

    def delete(self, key: str) -> None:
        """Deleting something already gone is not an error."""
        response = self._send("DELETE", self._url(key))
        if response.status_code != 404:
            self._check(response, "delete")

    def bucket_exists(self) -> bool:
        response = self._send("HEAD", self._url())
        if response.status_code == 404:
            return False
        self._check(response, "bucket")
        return True

    def create_bucket(self) -> None:
        """For local development and tests. Production buckets are made by hand."""
        if not self.bucket_exists():
            self._check(self._send("PUT", self._url()), "create bucket")

    def close(self) -> None:
        self._client.close()
