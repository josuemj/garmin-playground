"""Esquema de la DB (derivada: se reconstruye desde data/ con `garmin rebuild-db`)."""
from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import JSON, Date, DateTime, Float, ForeignKey, Index, Integer, String
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Activity(Base):
    __tablename__ = "activities"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)  # activityId de Garmin
    name: Mapped[str | None] = mapped_column(String)
    type_key: Mapped[str] = mapped_column(String)
    start_time: Mapped[datetime] = mapped_column(DateTime)  # hora local
    duration_s: Mapped[float | None] = mapped_column(Float)
    moving_duration_s: Mapped[float | None] = mapped_column(Float)
    distance_m: Mapped[float | None] = mapped_column(Float)
    elevation_gain_m: Mapped[float | None] = mapped_column(Float)
    elevation_loss_m: Mapped[float | None] = mapped_column(Float)
    avg_speed: Mapped[float | None] = mapped_column(Float)  # m/s
    max_speed: Mapped[float | None] = mapped_column(Float)
    avg_hr: Mapped[float | None] = mapped_column(Float)
    max_hr: Mapped[float | None] = mapped_column(Float)
    avg_cadence: Mapped[float | None] = mapped_column(Float)
    avg_power: Mapped[float | None] = mapped_column(Float)
    calories: Mapped[float | None] = mapped_column(Float)
    aerobic_te: Mapped[float | None] = mapped_column(Float)
    anaerobic_te: Mapped[float | None] = mapped_column(Float)
    start_lat: Mapped[float | None] = mapped_column(Float)
    start_lon: Mapped[float | None] = mapped_column(Float)
    location_name: Mapped[str | None] = mapped_column(String)
    total_sets: Mapped[int | None] = mapped_column(Integer)
    total_reps: Mapped[int | None] = mapped_column(Integer)
    hr_zones_s: Mapped[list | None] = mapped_column(JSON)  # segundos en zona 1..5
    best_splits: Mapped[dict | None] = mapped_column(JSON)  # mejor tiempo (s) por distancia: {"5000": 1476.0, ...}
    has_samples: Mapped[bool] = mapped_column(default=False)
    has_gps: Mapped[bool] = mapped_column(default=False)

    __table_args__ = (
        Index("ix_activities_start_time", "start_time"),
        Index("ix_activities_type_start", "type_key", "start_time"),
    )


class Sample(Base):
    __tablename__ = "samples"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    activity_id: Mapped[int] = mapped_column(ForeignKey("activities.id", ondelete="CASCADE"))
    t: Mapped[int] = mapped_column(Integer)  # segundos desde el inicio
    distance_m: Mapped[float | None] = mapped_column(Float)
    hr: Mapped[int | None] = mapped_column(Integer)
    speed: Mapped[float | None] = mapped_column(Float)  # m/s
    altitude: Mapped[float | None] = mapped_column(Float)
    lat: Mapped[float | None] = mapped_column(Float)
    lon: Mapped[float | None] = mapped_column(Float)
    cadence: Mapped[float | None] = mapped_column(Float)  # pasos/min en carrera y caminata
    power: Mapped[float | None] = mapped_column(Float)
    temperature: Mapped[float | None] = mapped_column(Float)

    __table_args__ = (Index("ix_samples_activity_t", "activity_id", "t"),)


class Lap(Base):
    __tablename__ = "laps"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    activity_id: Mapped[int] = mapped_column(ForeignKey("activities.id", ondelete="CASCADE"), index=True)
    idx: Mapped[int] = mapped_column(Integer)
    start_t: Mapped[int | None] = mapped_column(Integer)
    duration_s: Mapped[float | None] = mapped_column(Float)
    distance_m: Mapped[float | None] = mapped_column(Float)
    avg_speed: Mapped[float | None] = mapped_column(Float)
    max_speed: Mapped[float | None] = mapped_column(Float)
    avg_hr: Mapped[float | None] = mapped_column(Float)
    max_hr: Mapped[float | None] = mapped_column(Float)
    avg_cadence: Mapped[float | None] = mapped_column(Float)
    avg_power: Mapped[float | None] = mapped_column(Float)
    ascent_m: Mapped[float | None] = mapped_column(Float)
    descent_m: Mapped[float | None] = mapped_column(Float)
    calories: Mapped[float | None] = mapped_column(Float)


class GymSet(Base):
    """Series de fuerza leídas de los mensajes `set` del FIT (el peso suele venir vacío)."""
    __tablename__ = "gym_sets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    activity_id: Mapped[int] = mapped_column(ForeignKey("activities.id", ondelete="CASCADE"), index=True)
    idx: Mapped[int] = mapped_column(Integer)
    exercise: Mapped[str] = mapped_column(String)  # p. ej. "deadlift"; "unknown" si el reloj no lo clasificó
    subcategory: Mapped[str | None] = mapped_column(String)
    reps: Mapped[int | None] = mapped_column(Integer)
    weight_kg: Mapped[float | None] = mapped_column(Float)
    duration_s: Mapped[float | None] = mapped_column(Float)


class Weight(Base):
    __tablename__ = "weight"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    kg: Mapped[float] = mapped_column(Float)
