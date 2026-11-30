"""record what produced each scene revision"""

import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Null for revisions written before this was recorded.
    op.add_column("scene_revisions", sa.Column("origin", sa.String(20), nullable=True))


def downgrade() -> None:
    op.drop_column("scene_revisions", "origin")
