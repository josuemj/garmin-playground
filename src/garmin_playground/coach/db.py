"""Base de datos del coach (chats, perfil, metas, planes): estado del usuario que NO se puede reconstruir desde data/."""
from __future__ import annotations

from pathlib import Path

from datetime import datetime

from sqlalchemy import JSON, DateTime, Engine, ForeignKey, Integer, String
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker

from .. import config
from ..db import make_engine


class CoachBase(DeclarativeBase):
    pass


class AthleteProfile(CoachBase):
    """Fila única (id=1): lo que el entrenador debe saber de ti y que no sale de los datos de Garmin."""
    __tablename__ = "athlete_profile"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    max_hr: Mapped[int | None] = mapped_column(Integer)  # si es None se usa el p99 observado
    resting_hr: Mapped[int | None] = mapped_column(Integer)
    extra: Mapped[dict | None] = mapped_column(JSON)  # días disponibles, equipo, lesiones… (se amplía en fases siguientes)
    notes: Mapped[str | None] = mapped_column(String)


class Conversation(CoachBase):
    __tablename__ = "conversations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    title: Mapped[str] = mapped_column(String, default="Nueva conversación")
    # hora local de Python en todo (CURRENT_TIMESTAMP de SQLite es UTC y descuadraba el orden)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now, onupdate=datetime.now)


class Upload(CoachBase):
    """Archivo adjunto al chat (GPX o imagen). El archivo vive en disco; aquí solo el registro."""
    __tablename__ = "uploads"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    name: Mapped[str] = mapped_column(String)
    kind: Mapped[str] = mapped_column(String)  # gpx | image
    mime: Mapped[str] = mapped_column(String)
    size: Mapped[int] = mapped_column(Integer)
    path: Mapped[str] = mapped_column(String)
    meta: Mapped[dict | None] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now)


class Message(CoachBase):
    """Un turno tal como lo ve la API de Claude: `content` guarda los bloques SIN editar (texto, tool_use, tool_result,
    thinking). Reenviarlos intactos es lo que mantiene válido el historial (append-only)."""
    __tablename__ = "messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    conversation_id: Mapped[int] = mapped_column(ForeignKey("conversations.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String)  # user | assistant
    content: Mapped[list] = mapped_column(JSON)
    model: Mapped[str | None] = mapped_column(String)
    usage: Mapped[dict | None] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.now)


def make_coach_engine(url: str | None = None) -> Engine:
    if url is None:
        config.COACH_DB_PATH.parent.mkdir(parents=True, exist_ok=True)
        url = f"sqlite:///{config.COACH_DB_PATH}"
    return make_engine(url)


def make_coach_sessions(engine: Engine) -> sessionmaker[Session]:
    return sessionmaker(engine, expire_on_commit=False)


def migrate_coach(engine: Engine) -> None:
    """Aplica las migraciones de `coach_migrations/` (independientes de las de la DB principal)."""
    from alembic import command
    from alembic.config import Config

    root = Path(__file__).resolve().parents[3]
    cfg = Config(str(root / "alembic.ini"))
    cfg.set_main_option("script_location", str(root / "coach_migrations"))
    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, "head")
