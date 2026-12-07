"""perfil del atleta

Revision ID: c001
Revises:
"""
import sqlalchemy as sa
from alembic import op

revision = "c001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "athlete_profile",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("max_hr", sa.Integer), sa.Column("resting_hr", sa.Integer),
        sa.Column("extra", sa.JSON), sa.Column("notes", sa.String),
    )


def downgrade() -> None:
    op.drop_table("athlete_profile")
