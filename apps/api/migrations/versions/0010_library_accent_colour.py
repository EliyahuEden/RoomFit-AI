"""a second colour for saved pieces"""

import sqlalchemy as sa
from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("library_items", sa.Column("accent_color", sa.String(7), nullable=True))


def downgrade() -> None:
    op.drop_column("library_items", "accent_color")
