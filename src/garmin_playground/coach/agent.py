"""Bucle de tool-use del entrenador: lee el historial de coach.db, llama al modelo, ejecuta herramientas y persiste cada turno."""
from __future__ import annotations

import os
from datetime import date, datetime
from pathlib import Path
from typing import Callable

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from .db import Conversation, Message
from .llm import DEFAULT_MODEL, LLM
from .tools import TOOLS, ToolCtx, execute, to_result_text
from .uploads import upload_blocks

MAX_ITERATIONS = 8  # llamadas al modelo por mensaje del usuario (tope contra bucles de herramientas)
PROMPT = (Path(__file__).parent / "prompts" / "coach.md").read_text()
WEEKDAYS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]
Emit = Callable[[dict], None]


def model_name() -> str:
    return os.environ.get("COACH_MODEL", DEFAULT_MODEL)


def build_system() -> list[dict]:
    """Prompt ESTÁTICO. La firma de los bloques de thinking depende de (system + tools + mensajes previos): si el prompt cambiara
    cada día (por la fecha), toda conversación de ayer se rompería. La fecha viaja en cada mensaje nuevo (`date_marker`)."""
    return [{"type": "text", "text": PROMPT}]


def date_marker(today: date) -> dict:
    return {"type": "text", "text": f"[fecha de hoy: {WEEKDAYS[today.weekday()]} {today.isoformat()}]"}


def repair_history(msgs: list[dict]) -> list[dict]:
    """Si un turno quedó a medias (tool_use sin tool_result por un corte), se cierra con un resultado de error:
    la API exige que cada tool_use tenga su tool_result."""
    if not msgs or msgs[-1]["role"] != "assistant":
        return msgs
    pending = [b for b in msgs[-1]["content"] if isinstance(b, dict) and b.get("type") == "tool_use"]
    if not pending:
        return msgs
    fix = [{"type": "tool_result", "tool_use_id": b["id"], "content": "interrumpido antes de terminar", "is_error": True} for b in pending]
    return msgs + [{"role": "user", "content": fix}]


def load_history(cdb: Session, conversation_id: int) -> list[dict]:
    rows = cdb.scalars(select(Message).where(Message.conversation_id == conversation_id).order_by(Message.id)).all()
    return repair_history([{"role": m.role, "content": m.content} for m in rows])


def _save(cdb: Session, conversation_id: int, role: str, content: list, **extra) -> None:
    cdb.add(Message(conversation_id=conversation_id, role=role, content=content, **extra))
    conv = cdb.get(Conversation, conversation_id)
    if conv:
        conv.updated_at = datetime.now()
    cdb.commit()


def run_chat(llm: LLM, sessions: sessionmaker[Session], coach_sessions: sessionmaker[Session], conversation_id: int,
             user_text: str, emit: Emit, today: date | None = None, effort: str = "medium",
             attachments: list[str] | None = None, uploads_dir: Path | None = None, importer=None) -> None:
    """Procesa un mensaje del usuario hasta la respuesta final. Emite eventos para la UI y deja todo guardado."""
    today = today or date.today()
    with sessions() as db, coach_sessions() as cdb:
        conv = cdb.get(Conversation, conversation_id)
        if conv is None:
            emit({"type": "error", "message": "conversación no encontrada"})
            return
        history = load_history(cdb, conversation_id)
        if history and history[-1]["role"] == "user" and isinstance(history[-1]["content"], list) and not history[-1]["content"]:
            history.pop()
        first = not history
        user_blocks = [{"type": "text", "text": user_text}] + (upload_blocks(cdb, uploads_dir, attachments) if attachments and uploads_dir else []) + [date_marker(today)]
        _save(cdb, conversation_id, "user", user_blocks)
        if first or conv.title == "Nueva conversación":
            conv.title = (user_text.strip().replace("\n", " ")[:60] or "Nueva conversación")
            cdb.commit()
        messages = history + [{"role": "user", "content": user_blocks}]
        ctx = ToolCtx(db=db, cdb=cdb, today=today, uploads_dir=uploads_dir, importer=importer)
        system = build_system()

        for _ in range(MAX_ITERATIONS):
            turn = llm.run_turn(model=model_name(), system=system, messages=messages, tools=TOOLS, effort=effort,
                                on_text=lambda t: emit({"type": "text", "delta": t}),
                                on_tool=lambda n: emit({"type": "tool", "name": n, "status": "start"}))
            _save(cdb, conversation_id, "assistant", turn.blocks, model=turn.model, usage=turn.usage)
            messages.append({"role": "assistant", "content": turn.blocks})

            if turn.stop_reason == "refusal":
                emit({"type": "error", "message": "El modelo rechazó esta solicitud."})
                break
            uses = [b for b in turn.blocks if b.get("type") == "tool_use"]
            if turn.stop_reason != "tool_use" or not uses:
                if turn.stop_reason == "max_tokens":
                    emit({"type": "text", "delta": "\n\n_(respuesta cortada por longitud; pídeme que continúe)_"})
                break
            results = []
            for u in uses:  # todos los resultados van juntos en UN solo mensaje de usuario
                out = execute(u["name"], u.get("input") or {}, ctx)
                emit({"type": "tool", "name": u["name"], "status": "error" if "error" in out else "done"})
                results.append({"type": "tool_result", "tool_use_id": u["id"], "content": to_result_text(out), **({"is_error": True} if "error" in out else {})})
            _save(cdb, conversation_id, "user", results)
            messages.append({"role": "user", "content": results})
        else:
            emit({"type": "text", "delta": "\n\n_(me detuve: demasiadas consultas seguidas; reformula o divide la pregunta)_"})
        emit({"type": "done"})
