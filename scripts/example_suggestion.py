"""LOCAL DEVELOPMENT ONLY. Make an example room with a suggestion waiting for review.

There is no AI yet, so this suggestion is WRITTEN BY HAND, to try the approval
screens. Sign in once with a local test account, then run:

    python scripts/example_suggestion.py --email ana@example.test

It creates a new room and changes none of your existing ones.
"""

import argparse
import sys

from sqlalchemy import NullPool, create_engine, select
from sqlalchemy.orm import Session

from roomfit.config import LOCAL_OIDC_ISSUER, Settings
from roomfit.db import proposals, repository
from roomfit.db.models import Identity
from roomfit.geometry import SceneDocument
from roomfit.proposals.operations import MoveItem

ROOM_NAME = "Example: review a suggested change"
TITLE = "Example (written by hand): move the nightstand out of the way"


def _item(item_id, name, kind, width, depth, height, x, y, rotation=0, access=()):
    return {
        "id": item_id, "name": name, "kind": kind, "width_mm": width, "depth_mm": depth,
        "height_mm": height, "elevation_mm": 0, "x_mm": x, "y_mm": y,
        "rotation_deg": rotation, "dimension_source": "unconfirmed", "locked": False,
        "access": [{"faces": list(faces), "depth_mm": mm} for faces, mm in access],
    }


def example_scene() -> SceneDocument:
    corners = [(0, 0), (3600, 0), (3600, 3200), (0, 3200)]
    return SceneDocument.model_validate({
        "schema_version": 3,
        "display_unit": "cm",
        "room": {
            "vertices": [{"x_mm": x, "y_mm": y} for x, y in corners],
            "ceiling_height_mm": 2600,
            "features_confirmed": False,
            "openings": [{
                "kind": "door", "id": "door", "name": "Door 1", "wall_index": 2,
                "offset_mm": 2600, "width_mm": 900, "height_mm": 2000,
                "door_type": "hinged", "hinge": "far", "swing": "inward",
                "open_angle_deg": 90, "track_depth_mm": 0,
            }],
        },
        "items": [
            _item("bed", "Double bed", "bed", 1400, 2000, 500, 1000, 1500, 270,
                  [(("left", "right"), 600)]),
            _item("wardrobe", "Wardrobe", "wardrobe", 1200, 600, 2100, 3300, 2000, 90,
                  [(("front",), 600)]),
            _item("desk", "Desk", "desk", 1400, 700, 750, 2900, 350, 0, [(("front",), 700)]),
            _item("night", "Nightstand", "storage", 450, 400, 500, 2575, 1700),
        ],
        "obstacles": [],
        "rules": {"walkway_width_mm": 600, "fit_margin_mm": 10, "window_clearance_mm": 100},
    })


EXAMPLE_OPERATIONS = [
    MoveItem(op="move_item", item_id="night", x_mm=225, y_mm=200, rotation_deg=0)
]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--email", required=True, help="a local test account that has signed in")
    email = parser.parse_args().email

    settings = Settings()
    if settings.env == "production" or settings.oidc_issuer != LOCAL_OIDC_ISSUER:
        print("Refusing: this only runs against the local development setup.")
        return 1

    engine = create_engine(settings.database_url, poolclass=NullPool)
    with Session(engine, expire_on_commit=False) as db:
        owner = db.scalar(
            select(Identity.user_id).where(
                Identity.issuer == LOCAL_OIDC_ISSUER, Identity.email == email
            )
        )
        if owner is None:
            print(f"No account for {email}. Sign in with it once, then run this again.")
            return 1
        project = repository.create_project(
            db, owner, ROOM_NAME, example_scene(), settings.max_projects_per_user
        )
        proposals.create(db, owner, project.id, 1, TITLE, EXAMPLE_OPERATIONS, source="manual")
    print(f"Created '{ROOM_NAME}' for {email}.")
    print(f"Open: {settings.public_origin}/studio/{project.id}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
