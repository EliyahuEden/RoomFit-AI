"""LOCAL DEVELOPMENT ONLY. Give rooms made before sign-in existed to an account.

Milestones A and B saved every room under one built-in development user. Sign in
once with a local test account, then run:

    python scripts/claim_dev_rooms.py --email ana@example.test

It only moves rooms; it deletes nothing.
"""

import argparse
import sys
import uuid

from sqlalchemy import NullPool, create_engine, select, update

from roomfit.config import LOCAL_OIDC_ISSUER, Settings
from roomfit.db.models import Identity, Project, SceneRevision

OLD_DEV_USER = uuid.UUID("00000000-0000-4000-8000-000000000001")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--email", required=True, help="a local test account that has signed in")
    email = parser.parse_args().email

    settings = Settings()
    if settings.env == "production" or settings.oidc_issuer != LOCAL_OIDC_ISSUER:
        print("Refusing: this only runs against the local development setup.")
        return 1

    engine = create_engine(settings.database_url, poolclass=NullPool)
    with engine.begin() as db:
        owner = db.execute(
            select(Identity.user_id).where(
                Identity.issuer == LOCAL_OIDC_ISSUER, Identity.email == email
            )
        ).scalar_one_or_none()
        if owner is None:
            print(f"No account for {email}. Sign in with it once, then run this again.")
            return 1
        db.execute(
            update(SceneRevision)
            .where(SceneRevision.created_by == OLD_DEV_USER)
            .values(created_by=owner)
        )
        moved = db.execute(
            update(Project)
            .where(Project.owner_id == OLD_DEV_USER)
            .values(owner_id=owner)
            .returning(Project.name)
        ).scalars().all()
    print(f"Moved {len(moved)} room(s) to {email}: {', '.join(moved) or 'none'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
