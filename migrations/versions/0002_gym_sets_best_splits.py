"""series de gym y mejores marcas por distancia

Revision ID: 0002
Revises: 0001
"""
import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("activities") as b:
        b.add_column(sa.Column("best_splits", sa.JSON))
    op.create_table(
        "gym_sets",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("activity_id", sa.Integer, sa.ForeignKey("activities.id", ondelete="CASCADE"), nullable=False),
        sa.Column("idx", sa.Integer, nullable=False),
        sa.Column("exercise", sa.String, nullable=False),
        sa.Column("subcategory", sa.String),
        sa.Column("reps", sa.Integer),
        sa.Column("weight_kg", sa.Float),
        sa.Column("duration_s", sa.Float),
    )
    op.create_index("ix_gym_sets_activity_id", "gym_sets", ["activity_id"])


def downgrade() -> None:
    op.drop_table("gym_sets")
    with op.batch_alter_table("activities") as b:
        b.drop_column("best_splits")
