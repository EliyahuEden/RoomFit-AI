"""unexpected server errors, for the admin view"""

import sqlalchemy as sa
from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "error_events",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column(
            "occurred_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column("method", sa.String(10), nullable=False),
        sa.Column("route", sa.String(200), nullable=False),
        sa.Column("error_type", sa.String(120), nullable=False),
        sa.Column("location", sa.String(200), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_error_events"),
    )
    op.create_index("ix_error_events_occurred_at", "error_events", ["occurred_at"])


def downgrade() -> None:
    op.drop_index("ix_error_events_occurred_at", table_name="error_events")
    op.drop_table("error_events")
