"""furniture library: saved pieces, and photos of them"""

import sqlalchemy as sa
from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "library_items",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("family_id", sa.String(40), nullable=False),
        sa.Column("finish_id", sa.String(40), nullable=False),
        sa.Column("color", sa.String(7), nullable=True),
        sa.Column("width_mm", sa.Integer(), nullable=False),
        sa.Column("depth_mm", sa.Integer(), nullable=False),
        sa.Column("height_mm", sa.Integer(), nullable=False),
        sa.Column("dimension_source", sa.String(20), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.ForeignKeyConstraint(
            ["owner_id"], ["users.id"], name="fk_library_items_owner_id", ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_library_items"),
    )
    op.create_index("ix_library_items_owner_id", "library_items", ["owner_id"])

    op.alter_column("photos", "project_id", nullable=True)
    op.add_column("photos", sa.Column("library_item_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        "fk_photos_library_item_id",
        "photos",
        "library_items",
        ["library_item_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_index("ix_photos_library_item_id", "photos", ["library_item_id"])
    op.create_check_constraint(
        "ck_photos_one_owner_object", "photos", "num_nonnulls(project_id, library_item_id) = 1"
    )


def downgrade() -> None:
    op.execute("DELETE FROM photos WHERE project_id IS NULL")
    op.drop_constraint("ck_photos_one_owner_object", "photos", type_="check")
    op.drop_index("ix_photos_library_item_id", table_name="photos")
    op.drop_constraint("fk_photos_library_item_id", "photos", type_="foreignkey")
    op.drop_column("photos", "library_item_id")
    op.alter_column("photos", "project_id", nullable=False)
    op.drop_index("ix_library_items_owner_id", table_name="library_items")
    op.drop_table("library_items")
