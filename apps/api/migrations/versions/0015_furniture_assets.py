"""3D looks for saved furniture, and a ledger of paid generations"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "furniture_assets",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("library_item_id", sa.Uuid(), nullable=False),
        sa.Column("source", sa.String(20), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("provider", sa.String(20), nullable=True),
        sa.Column("provider_task_id", sa.String(100), nullable=True),
        sa.Column("front_deg", sa.Integer(), nullable=False),
        sa.Column("params", JSONB(), nullable=True),
        sa.Column("model_bytes", sa.Integer(), nullable=True),
        sa.Column("triangles", sa.Integer(), nullable=True),
        sa.Column("failure", sa.String(200), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "source IN ('upload', 'generated', 'built')", name="ck_furniture_assets_source"
        ),
        sa.CheckConstraint(
            "status IN ('processing', 'ready', 'failed')", name="ck_furniture_assets_status"
        ),
        sa.CheckConstraint("front_deg IN (0, 90, 180, 270)", name="ck_furniture_assets_front"),
        sa.ForeignKeyConstraint(
            ["owner_id"], ["users.id"], name="fk_furniture_assets_owner_id", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["library_item_id"],
            ["library_items.id"],
            name="fk_furniture_assets_library_item_id",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_furniture_assets"),
        sa.UniqueConstraint("library_item_id", name="uq_furniture_assets_library_item_id"),
    )
    op.create_index("ix_furniture_assets_owner_id", "furniture_assets", ["owner_id"])
    op.create_table(
        "asset_spend",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=True),
        sa.Column("provider", sa.String(20), nullable=False),
        sa.Column("cost_cents", sa.Integer(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name="fk_asset_spend_user_id", ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_asset_spend"),
    )
    op.create_index("ix_asset_spend_user_id", "asset_spend", ["user_id"])
    op.create_index("ix_asset_spend_created_at", "asset_spend", ["created_at"])


def downgrade() -> None:
    op.drop_index("ix_asset_spend_created_at", table_name="asset_spend")
    op.drop_index("ix_asset_spend_user_id", table_name="asset_spend")
    op.drop_table("asset_spend")
    op.drop_index("ix_furniture_assets_owner_id", table_name="furniture_assets")
    op.drop_table("furniture_assets")
