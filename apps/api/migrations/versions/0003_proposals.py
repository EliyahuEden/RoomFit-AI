"""suggested changes awaiting the user's decision"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "proposals",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("project_id", sa.Uuid(), nullable=False),
        sa.Column("created_by", sa.Uuid(), nullable=False),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("source", sa.String(20), nullable=False),
        sa.Column("operations", postgresql.JSONB(), nullable=False),
        sa.Column("base_revision", sa.Integer(), nullable=False),
        sa.Column("applied_revision", sa.Integer(), nullable=True),
        sa.Column("engine_version", sa.String(20), nullable=False),
        sa.Column("status_at_creation", sa.String(30), nullable=False),
        sa.Column("state", sa.String(10), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_proposals"),
        sa.CheckConstraint(
            "state IN ('pending', 'applied', 'rejected', 'undone')", name="ck_proposals_state"
        ),
        sa.ForeignKeyConstraint(
            ["project_id"], ["projects.id"], name="fk_proposals_project_id", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name="fk_proposals_created_by", ondelete="CASCADE"
        ),
    )
    op.create_index("ix_proposals_project_id", "proposals", ["project_id"])


def downgrade() -> None:
    op.drop_index("ix_proposals_project_id", table_name="proposals")
    op.drop_table("proposals")
