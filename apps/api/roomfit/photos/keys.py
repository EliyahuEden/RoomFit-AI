"""Where a photo's files live in storage. Derived from its id alone."""

import uuid


def upload_key(photo_id: uuid.UUID) -> str:
    """The file exactly as uploaded, metadata included. Deleted once processed."""
    return f"incoming/{photo_id}"


def image_key(photo_id: uuid.UUID) -> str:
    return f"photos/{photo_id}.jpg"


def thumbnail_key(photo_id: uuid.UUID) -> str:
    return f"photos/{photo_id}-thumb.jpg"


def all_keys(photo_id: uuid.UUID) -> list[str]:
    return [upload_key(photo_id), image_key(photo_id), thumbnail_key(photo_id)]


def surface_key(surface_id: uuid.UUID) -> str:
    """A surface texture straightened from a patch of a photo."""
    return f"surfaces/{surface_id}.jpg"
