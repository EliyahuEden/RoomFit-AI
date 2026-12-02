"""Room photos: private, owner-only, cleaned of metadata, and deleted with their room.

These use the real local storage from compose.yaml, in a test-only bucket.
"""

import io
import uuid
from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import delete, select

from roomfit.db.models import Job, Photo
from roomfit.jobs.queue import run_once
from roomfit.jobs.worker import all_handlers
from roomfit.photos import keys
from roomfit.storage import ObjectNotFound, ObjectStore
from tests.api.conftest import create

MakeClient = Callable[..., TestClient]
GPS_IFD = 0x8825
# Starts like a JPEG, but is not one.
NOT_A_PHOTO = bytes([0xFF, 0xD8, 0xFF, 0xE0]) + bytes(200)


def jpeg(size: tuple[int, int] = (1600, 1200), with_location: bool = True) -> bytes:
    image = Image.new("RGB", size, (190, 170, 140))
    exif = Image.Exif()
    if with_location:
        exif[0x010F] = "PhoneMaker"
        exif.get_ifd(GPS_IFD).update({1: "N", 2: (51.0, 30.0, 26.0)})
    out = io.BytesIO()
    image.save(out, "JPEG", exif=exif.tobytes())
    return out.getvalue()


def photos_url(project: str) -> str:
    return f"/api/v1/projects/{project}/photos"


def upload(client: TestClient, project: str, data: bytes, kind: str = "image/jpeg"):  # type: ignore[no-untyped-def]
    return client.post(photos_url(project), content=data, headers={"content-type": kind})


def store_of(client: TestClient) -> ObjectStore:
    return client.app.state.object_store  # type: ignore[attr-defined,no-any-return]


def run_jobs(client: TestClient) -> int:
    factory = client.app.state.session_factory  # type: ignore[attr-defined]
    handlers = all_handlers(factory, store_of(client), client.app.state.settings)  # type: ignore[attr-defined]
    count = 0
    while run_once(factory, handlers):
        count += 1
    return count


def exists(client: TestClient, key: str) -> bool:
    try:
        store_of(client).get(key)
    except ObjectNotFound:
        return False
    return True


@pytest.fixture(autouse=True)
def no_leftover_jobs(client: TestClient) -> None:
    # The jobs table is shared by every test; start each one with an empty queue.
    with client.app.state.session_factory() as db:  # type: ignore[attr-defined]
        db.execute(delete(Job))
        db.commit()


def test_a_photo_is_cleaned_then_viewable_and_the_original_is_not_kept(
    client: TestClient,
) -> None:
    project = create(client)["id"]

    response = upload(client, project, jpeg())

    assert response.status_code == 201, response.text
    photo = response.json()
    assert photo["status"] == "processing"
    pid = uuid.UUID(photo["id"])
    assert client.get(f"{photos_url(project)}/{pid}/image").json()["error"]["code"] == (
        "photo_not_ready"
    )

    assert run_jobs(client) == 1

    [listed] = client.get(photos_url(project)).json()
    assert listed["status"] == "ready" and (listed["width"], listed["height"]) == (1600, 1200)
    assert listed["colours"] and listed["failure"] is None
    image = client.get(f"{photos_url(project)}/{pid}/image")
    assert image.status_code == 200 and image.headers["content-type"] == "image/jpeg"
    assert dict(Image.open(io.BytesIO(image.content)).getexif()) == {}
    assert b"PhoneMaker" not in image.content
    assert image.headers["cache-control"] == "no-store"
    thumb = client.get(f"{photos_url(project)}/{pid}/image", params={"size": "thumbnail"})
    assert max(Image.open(io.BytesIO(thumb.content)).size) == 480
    assert not exists(client, keys.upload_key(pid))


@pytest.mark.parametrize(
    ("data", "kind"),
    [
        (b"\x89PNG\r\n\x1a\n" + b"\x00" * 40, "image/jpeg"),  # labelled JPEG, is PNG
        (jpeg(), "image/gif"),
        (jpeg(), "text/plain"),
        (b"", "image/jpeg"),
        (b"<svg xmlns='http://www.w3.org/2000/svg'/>", "image/svg+xml"),
    ],
    ids=["mislabelled", "gif", "text", "empty", "svg"],
)
def test_only_jpeg_png_and_webp_are_accepted(client: TestClient, data: bytes, kind: str) -> None:
    project = create(client)["id"]

    response = upload(client, project, data, kind)

    assert response.status_code == 415
    assert response.json()["error"]["code"] == "unsupported_photo"
    assert client.get(photos_url(project)).json() == []


def test_oversized_uploads_are_refused_before_storing(make_client: MakeClient) -> None:
    client = make_client(uuid.uuid4(), max_photo_bytes=50_000)
    project = create(client)["id"]

    response = upload(client, project, jpeg((3000, 2000)) + b"\x00" * 60_000)

    assert response.status_code == 413
    assert client.get(photos_url(project)).json() == []
    # Other requests keep the small limit.
    big_json = client.post("/api/v1/projects", content=b"x" * 600_000)
    assert big_json.status_code == 413


def test_a_file_that_only_looks_like_a_photo_fails_with_a_reason(client: TestClient) -> None:
    project = create(client)["id"]
    pid = uuid.UUID(upload(client, project, b"\xff\xd8\xff\xe0" + b"\x00" * 500).json()["id"])

    run_jobs(client)

    [listed] = client.get(photos_url(project)).json()
    assert listed["status"] == "failed"
    assert listed["failure"] == "The file could not be read as a photo."
    assert not exists(client, keys.upload_key(pid))
    with client.app.state.session_factory() as db:  # type: ignore[attr-defined]
        job = db.scalars(select(Job)).one()
    # Not retried: another try cannot make it a photo.
    assert (job.status, job.attempts) == ("failed", 1)


def test_rooms_hold_a_limited_number_of_photos(make_client: MakeClient) -> None:
    client = make_client(uuid.uuid4(), max_photos_per_room=2)
    project = create(client)["id"]
    for _ in range(2):
        assert upload(client, project, jpeg()).status_code == 201

    response = upload(client, project, jpeg())

    assert response.status_code == 409 and response.json()["error"]["code"] == "photo_limit"


def test_accounts_hold_a_limited_number_of_photos(make_client: MakeClient) -> None:
    client = make_client(uuid.uuid4(), max_photos_per_user=2)
    first, second = create(client)["id"], create(client, name="Study")["id"]
    assert upload(client, first, jpeg()).status_code == 201
    assert upload(client, second, jpeg()).status_code == 201

    assert upload(client, second, jpeg()).status_code == 409


def test_nobody_else_can_list_view_add_or_delete_photos(
    client: TestClient, make_client: MakeClient
) -> None:
    project = create(client)["id"]
    pid = upload(client, project, jpeg()).json()["id"]
    run_jobs(client)
    other = make_client(uuid.uuid4())

    assert other.get(photos_url(project)).status_code == 404
    assert other.get(f"{photos_url(project)}/{pid}/image").status_code == 404
    assert other.delete(f"{photos_url(project)}/{pid}").status_code == 404
    assert upload(other, project, jpeg()).status_code == 404
    # A photo id under someone else's room is not found either.
    own = create(other)["id"]
    assert other.get(f"{photos_url(own)}/{pid}/image").status_code == 404
    assert client.get(f"{photos_url(project)}/{pid}/image").status_code == 200


def test_deleting_a_photo_deletes_its_files(client: TestClient) -> None:
    project = create(client)["id"]
    pid = uuid.UUID(upload(client, project, jpeg()).json()["id"])
    run_jobs(client)
    assert exists(client, keys.image_key(pid))

    assert client.delete(f"{photos_url(project)}/{pid}").status_code == 204
    run_jobs(client)

    assert client.get(photos_url(project)).json() == []
    assert not any(exists(client, key) for key in keys.all_keys(pid))


def test_deleting_the_room_or_the_account_deletes_photo_files(client: TestClient) -> None:
    first, second = create(client)["id"], create(client, name="Study")["id"]
    ids = [uuid.UUID(upload(client, p, jpeg()).json()["id"]) for p in (first, second)]
    run_jobs(client)

    assert client.delete(f"/api/v1/projects/{first}").status_code == 204
    run_jobs(client)
    assert not exists(client, keys.image_key(ids[0]))
    assert exists(client, keys.image_key(ids[1]))

    confirm = {"confirm": "delete my account"}
    assert client.request("DELETE", "/api/v1/account", json=confirm).status_code == 204
    run_jobs(client)
    assert not exists(client, keys.image_key(ids[1]))


def test_a_photo_deleted_while_processing_leaves_no_files(client: TestClient) -> None:
    project = create(client)["id"]
    pid = uuid.UUID(upload(client, project, jpeg()).json()["id"])
    with client.app.state.session_factory() as db:  # type: ignore[attr-defined]
        db.execute(delete(Photo).where(Photo.id == pid))  # as if deleted mid-job
        db.commit()

    run_jobs(client)

    assert not any(exists(client, key) for key in keys.all_keys(pid))


def test_unreachable_storage_refuses_the_upload_and_keeps_nothing(make_client: MakeClient) -> None:
    client = make_client(uuid.uuid4(), storage_endpoint="http://127.0.0.1:9")
    project = create(client)["id"]

    response = upload(client, project, jpeg())

    assert response.status_code == 503
    assert response.json()["error"]["code"] == "storage_unavailable"
    assert client.get(photos_url(project)).json() == []


def duplicate(client: TestClient, project: str) -> str:
    response = client.post(f"/api/v1/projects/{project}/duplicate", json={"name": "Copy"})
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def test_duplicating_a_room_copies_its_photos_as_new_files(client: TestClient) -> None:
    project = create(client)["id"]
    original = uuid.UUID(upload(client, project, jpeg()).json()["id"])
    run_jobs(client)
    upload(client, project, NOT_A_PHOTO)  # will fail; not copied
    run_jobs(client)

    copy = duplicate(client, project)
    [pending] = client.get(photos_url(copy)).json()
    assert pending["status"] == "processing" and pending["width"] == 1600
    run_jobs(client)

    [copied] = client.get(photos_url(copy)).json()
    assert copied["status"] == "ready" and copied["id"] != str(original)
    assert client.get(f"{photos_url(copy)}/{copied['id']}/image").status_code == 200
    # Separate files: deleting the original room leaves the copy's photo.
    client.delete(f"/api/v1/projects/{project}")
    run_jobs(client)
    assert not exists(client, keys.image_key(original))
    assert exists(client, keys.image_key(uuid.UUID(copied["id"])))


def test_an_original_gone_when_the_copy_runs_fails_with_a_reason(client: TestClient) -> None:
    project = create(client)["id"]
    pid = uuid.UUID(upload(client, project, jpeg()).json()["id"])
    run_jobs(client)
    copy = duplicate(client, project)
    for key in keys.all_keys(pid):  # as if deleted before the job got to it
        store_of(client).delete(key)

    run_jobs(client)

    [copied] = client.get(photos_url(copy)).json()
    assert copied["status"] == "failed"
    assert copied["failure"] == "The original photo was deleted before it could be copied."


def test_duplicating_copies_only_as_many_photos_as_the_account_holds(
    make_client: MakeClient,
) -> None:
    client = make_client(uuid.uuid4(), max_photos_per_user=3)
    project = create(client)["id"]
    for _ in range(2):
        upload(client, project, jpeg())
    run_jobs(client)

    copy = duplicate(client, project)

    assert len(client.get(photos_url(copy)).json()) == 1
