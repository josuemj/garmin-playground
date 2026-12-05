"""esquema inicial: activities, samples, laps, weight

Revision ID: 0001
Revises:
"""
import sqlalchemy as sa
from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    f = sa.Float()
    op.create_table(
        "activities",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=False),
        sa.Column("name", sa.String), sa.Column("type_key", sa.String, nullable=False),
        sa.Column("start_time", sa.DateTime, nullable=False),
        *[sa.Column(c, f) for c in (
            "duration_s", "moving_duration_s", "distance_m", "elevation_gain_m", "elevation_loss_m",
            "avg_speed", "max_speed", "avg_hr", "max_hr", "avg_cadence", "avg_power", "calories",
            "aerobic_te", "anaerobic_te", "start_lat", "start_lon")],
        sa.Column("location_name", sa.String),
        sa.Column("total_sets", sa.Integer), sa.Column("total_reps", sa.Integer),
        sa.Column("hr_zones_s", sa.JSON),
        sa.Column("has_samples", sa.Boolean, nullable=False), sa.Column("has_gps", sa.Boolean, nullable=False),
    )
    op.create_index("ix_activities_start_time", "activities", ["start_time"])
    op.create_index("ix_activities_type_start", "activities", ["type_key", "start_time"])
    op.create_table(
        "samples",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("activity_id", sa.Integer, sa.ForeignKey("activities.id", ondelete="CASCADE"), nullable=False),
        sa.Column("t", sa.Integer, nullable=False),
        sa.Column("distance_m", f), sa.Column("hr", sa.Integer), sa.Column("speed", f),
        sa.Column("altitude", f), sa.Column("lat", f), sa.Column("lon", f),
        sa.Column("cadence", f), sa.Column("power", f), sa.Column("temperature", f),
    )
    op.create_index("ix_samples_activity_t", "samples", ["activity_id", "t"])
    op.create_table(
        "laps",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("activity_id", sa.Integer, sa.ForeignKey("activities.id", ondelete="CASCADE"), nullable=False),
        sa.Column("idx", sa.Integer, nullable=False), sa.Column("start_t", sa.Integer),
        *[sa.Column(c, f) for c in (
            "duration_s", "distance_m", "avg_speed", "max_speed", "avg_hr", "max_hr",
            "avg_cadence", "avg_power", "ascent_m", "descent_m", "calories")],
    )
    op.create_index("ix_laps_activity_id", "laps", ["activity_id"])
    op.create_table(
        "weight",
        sa.Column("day", sa.Date, primary_key=True), sa.Column("kg", f, nullable=False),
    )


def downgrade() -> None:
    for t in ("weight", "laps", "samples", "activities"):
        op.drop_table(t)
