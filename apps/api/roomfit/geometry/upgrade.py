"""Upgrade stored scene documents to the current schema.

An upgrade must never invent facts. Whatever an old document did not record is
left empty and unconfirmed, so the engine reports it as unchecked.
"""

import copy
from typing import Any

from roomfit.geometry.models import SCHEMA_VERSION

DEFAULT_RULES: dict[str, int] = {
    "walkway_width_mm": 600,
    "fit_margin_mm": 10,
    "window_clearance_mm": 100,
}


class UnknownSchemaVersion(ValueError):
    pass


def upgrade_document(document: dict[str, Any]) -> dict[str, Any]:
    """Return a current-version copy. The input is not modified."""
    result = copy.deepcopy(document)
    version = result.get("schema_version")
    if version == 1:
        result = _from_v1(result)
        version = 2
    if version == 2:
        result = _from_v2(result)
        version = 3
    if version != SCHEMA_VERSION:
        raise UnknownSchemaVersion(f"Unsupported scene schema version: {version!r}")
    return result


def _from_v2(document: dict[str, Any]) -> dict[str, Any]:
    document["schema_version"] = 3
    for item in document["items"]:
        item["locked"] = False
    return document


def _from_v1(document: dict[str, Any]) -> dict[str, Any]:
    document["schema_version"] = 2
    document["room"].update(openings=[], features_confirmed=False)
    for item in document["items"]:
        item.update(elevation_mm=0, access=[])
    document["obstacles"] = []
    document["rules"] = dict(DEFAULT_RULES)
    return document
