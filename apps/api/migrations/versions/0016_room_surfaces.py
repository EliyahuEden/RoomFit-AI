"""Which walls a room photo shows, and surface textures made from photos"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "photos",
        sa.Column("walls", JSONB(), server_default=sa.text("'[]'::jsonb"), nullable=False),
    )
    op.create_table(
        "room_surfaces",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("project_id", sa.Uuid(), nullable=False),
        sa.Column("photo_id", sa.Uuid(), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("corners", JSONB(), nullable=False),
        sa.Column("tile_width_mm", sa.Integer(), nullable=False),
        sa.Column("tile_height_mm", sa.Integer(), nullable=False),
        sa.Column("width", sa.Integer(), nullable=False),
        sa.Column("height", sa.Integer(), nullable=False),
        sa.Column("color", sa.String(7), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.ForeignKeyConstraint(
            ["project_id"], ["projects.id"], name="fk_room_surfaces_project_id", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["photo_id"], ["photos.id"], name="fk_room_surfaces_photo_id", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["owner_id"], ["users.id"], name="fk_room_surfaces_owner_id", ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_room_surfaces"),
    )
    op.create_index("ix_room_surfaces_project_id", "room_surfaces", ["project_id"])
    op.create_index("ix_room_surfaces_photo_id", "room_surfaces", ["photo_id"])
    op.create_index("ix_room_surfaces_owner_id", "room_surfaces", ["owner_id"])


def downgrade() -> None:
    op.drop_index("ix_room_surfaces_owner_id", table_name="room_surfaces")
    op.drop_index("ix_room_surfaces_photo_id", table_name="room_surfaces")
    op.drop_index("ix_room_surfaces_project_id", table_name="room_surfaces")
    op.drop_table("room_surfaces")
    op.drop_column("photos", "walls")
