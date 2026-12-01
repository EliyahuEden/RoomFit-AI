"""catalog favourites per user"""

import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "catalog_favourites",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("family_id", sa.String(40), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="fk_catalog_favourites_user_id",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", "family_id", name="pk_catalog_favourites"),
    )


def downgrade() -> None:
    op.drop_table("catalog_favourites")
