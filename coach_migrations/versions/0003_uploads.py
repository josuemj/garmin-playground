"""adjuntos del chat

Revision ID: c003
Revises: c002
"""
import sqlalchemy as sa
from alembic import op

revision = "c003"
down_revision = "c002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "uploads",
        sa.Column("id", sa.String, primary_key=True),
        sa.Column("name", sa.String, nullable=False), sa.Column("kind", sa.String, nullable=False),
        sa.Column("mime", sa.String, nullable=False), sa.Column("size", sa.Integer, nullable=False),
        sa.Column("path", sa.String, nullable=False), sa.Column("meta", sa.JSON),
        sa.Column("created_at", sa.DateTime),
    )


def downgrade() -> None:
    op.drop_table("uploads")
