"""room members, invitation links and comments; history survives an editor's account deletion"""

import sqlalchemy as sa
from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None

# Work an editor saved stays in the room when that editor deletes their account.
KEPT_AUTHORS = [
    ("scene_revisions", "fk_scene_revisions_created_by"),
    ("proposals", "fk_proposals_created_by"),
]


def upgrade() -> None:
    for table, name in KEPT_AUTHORS:
        op.drop_constraint(name, table, type_="foreignkey")
        op.alter_column(table, "created_by", nullable=True)
        op.create_foreign_key(name, table, "users", ["created_by"], ["id"], ondelete="SET NULL")

    op.create_table(
        "project_members",
        sa.Column("project_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("role", sa.String(10), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint("role IN ('viewer', 'editor')", name="ck_project_members_role"),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["projects.id"],
            name="fk_project_members_project_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name="fk_project_members_user_id", ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("project_id", "user_id", name="pk_project_members"),
    )
    op.create_index("ix_project_members_user_id", "project_members", ["user_id"])

    op.create_table(
        "project_invites",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("project_id", sa.Uuid(), nullable=False),
        sa.Column("created_by", sa.Uuid(), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False),
        sa.Column("role", sa.String(10), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_by", sa.Uuid(), nullable=True),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("role IN ('viewer', 'editor')", name="ck_project_invites_role"),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["projects.id"],
            name="fk_project_invites_project_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name="fk_project_invites_created_by", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["used_by"], ["users.id"], name="fk_project_invites_used_by", ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_project_invites"),
        sa.UniqueConstraint("token_hash", name="uq_project_invites_token_hash"),
    )
    op.create_index("ix_project_invites_project_id", "project_invites", ["project_id"])

    op.create_table(
        "room_comments",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("project_id", sa.Uuid(), nullable=False),
        sa.Column("author_id", sa.Uuid(), nullable=True),
        sa.Column("body", sa.String(1000), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["project_id"], ["projects.id"], name="fk_room_comments_project_id", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["author_id"], ["users.id"], name="fk_room_comments_author_id", ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_room_comments"),
    )
    op.create_index("ix_room_comments_project_id", "room_comments", ["project_id"])


def downgrade() -> None:
    op.drop_index("ix_room_comments_project_id", table_name="room_comments")
    op.drop_table("room_comments")
    op.drop_index("ix_project_invites_project_id", table_name="project_invites")
    op.drop_table("project_invites")
    op.drop_index("ix_project_members_user_id", table_name="project_members")
    op.drop_table("project_members")
    for table, name in KEPT_AUTHORS:
        op.execute(f"DELETE FROM {table} WHERE created_by IS NULL")
        op.drop_constraint(name, table, type_="foreignkey")
        op.alter_column(table, "created_by", nullable=False)
        op.create_foreign_key(name, table, "users", ["created_by"], ["id"], ondelete="CASCADE")
