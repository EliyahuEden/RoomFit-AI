"""group rooms into homes"""

import sqlalchemy as sa
from alembic import op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("home", sa.String(80), nullable=True))


def downgrade() -> None:
    op.drop_column("projects", "home")
