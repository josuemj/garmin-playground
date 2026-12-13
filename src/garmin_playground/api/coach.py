"""Rutas del coach. Sin LLM todavía: capacidad, perfil y calculadoras determinísticas (las mismas que usará el agente)."""
import json
import queue
import re
import threading
from datetime import date
from typing import Annotated, Callable

from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from ..coach import analytics, pace_zones
from ..coach.agent import run_chat
from ..coach.db import AthleteProfile, Conversation, Message, Upload
from ..coach.uploads import DATE_MARKER, MARKER, UploadError, save_upload
from ..coach.predict import predict_race


class ProfileIn(BaseModel):
    max_hr: int | None = Field(None, ge=120, le=230)
    resting_hr: int | None = Field(None, ge=25, le=100)
    notes: str | None = Field(None, max_length=2000)


class ChatIn(BaseModel):
    message: str = Field(max_length=8000)
    attachments: list[str] = Field(default_factory=list, max_length=6)


class TitleIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)


def display_messages(rows: list[Message]) -> list[dict]:
    """Mensajes de la API → mensajes para la UI: los turnos del bucle de herramientas se funden en una sola respuesta."""
    out: list[dict] = []
    cur: dict | None = None
    for m in rows:
        blocks = m.content if isinstance(m.content, list) else []
        texts = [b.get("text", "") for b in blocks if b.get("type") == "text"]
        attachments = [dict(zip(("kind", "id", "name"), mk.groups())) for t in texts if (mk := MARKER.match(t))]
        text = "".join(t for t in texts if not MARKER.match(t) and not DATE_MARKER.match(t))
        tools = [b["name"] for b in blocks if b.get("type") == "tool_use"]
        if m.role == "assistant":
            if cur is None:
                cur = {"id": m.id, "role": "assistant", "text": "", "tools": [], "created_at": m.created_at.isoformat() if m.created_at else None}
                out.append(cur)
            cur["text"] += text
            cur["tools"] += tools
        elif text or attachments:  # mensaje real del usuario (los tool_result no se muestran)
            cur = None
            out.append({"id": m.id, "role": "user", "text": text, "tools": [], "attachments": attachments, "created_at": m.created_at.isoformat() if m.created_at else None})
    return out


def _profile(cdb: Session) -> AthleteProfile:
    p = cdb.get(AthleteProfile, 1)
    if p is None:
        p = AthleteProfile(id=1)
        cdb.add(p)
        cdb.commit()
    return p


def profile_dict(p: AthleteProfile) -> dict:
    return {"max_hr": p.max_hr, "resting_hr": p.resting_hr, "notes": p.notes, "extra": p.extra or {}}


def build_router(sessions: sessionmaker[Session], coach_sessions: sessionmaker[Session], llm_factory: Callable, uploads_dir: Path,
                 importer: Callable | None = None) -> APIRouter:
    r = APIRouter(prefix="/api/coach")
    running: set[int] = set()  # conversaciones con una respuesta en curso
    lock = threading.Lock()

    def get_db():
        with sessions() as s:
            yield s

    def get_cdb():
        with coach_sessions() as s:
            yield s

    Db = Annotated[Session, Depends(get_db)]
    Cdb = Annotated[Session, Depends(get_cdb)]

    @r.get("/snapshot")
    def snapshot(db: Db, cdb: Cdb):
        return analytics.snapshot(db, _profile(cdb).max_hr)

    @r.get("/profile")
    def get_profile(cdb: Cdb):
        return profile_dict(_profile(cdb))

    @r.put("/profile")
    def put_profile(body: ProfileIn, cdb: Cdb):
        p = _profile(cdb)
        p.max_hr, p.resting_hr, p.notes = body.max_hr, body.resting_hr, body.notes
        cdb.commit()
        return profile_dict(p)

    def _max_hr(db: Session, cdb: Session) -> float:
        return _profile(cdb).max_hr or analytics.hr_profile(db, date.today(), None)["max_hr_used"]

    @r.get("/pace-to-zone")
    def pace_to_zone(db: Db, cdb: Cdb, pace_s_km: Annotated[float, Query(ge=150, le=1500)],
                     terrain: Annotated[str, Query(pattern="^(flat|uphill)$")] = "flat"):
        res = pace_zones.pace_to_zone(analytics.curves(db)[terrain], _max_hr(db, cdb), pace_s_km)
        return {**res, "terrain": terrain, "pace": pace_zones.fmt_pace(pace_s_km)}

    @r.get("/zone-to-pace")
    def zone_to_pace(db: Db, cdb: Cdb, zone: Annotated[int, Query(ge=1, le=5)],
                     terrain: Annotated[str, Query(pattern="^(flat|uphill)$")] = "flat"):
        res = pace_zones.zone_to_pace(analytics.curves(db)[terrain], _max_hr(db, cdb), zone)
        if res.get("ok"):
            res["pace_range"] = [pace_zones.fmt_pace(x) for x in res["pace_range_s_km"]]
        return {**res, "terrain": terrain}

    @r.get("/predict")
    def predict(db: Db, distance_km: Annotated[float, Query(gt=0, le=500)], elevation_m: Annotated[float, Query(ge=0, le=20000)] = 0):
        res = predict_race(analytics.best_efforts(db), distance_km, elevation_m, analytics.records(db)["long_trails"])
        if not res.get("ok"):
            raise HTTPException(422, res.get("reason", "sin datos"))
        return res

    # ── conversaciones ─────────────────────────────────────────────
    def conv_dict(c: Conversation) -> dict:
        return {"id": c.id, "title": c.title, "updated_at": c.updated_at.isoformat() if c.updated_at else None}

    def get_conv(cdb: Session, cid: int) -> Conversation:
        c = cdb.get(Conversation, cid)
        if c is None:
            raise HTTPException(404, "Conversación no encontrada")
        return c

    @r.get("/conversations")
    def list_conversations(cdb: Cdb):
        return [conv_dict(c) for c in cdb.scalars(select(Conversation).order_by(Conversation.updated_at.desc(), Conversation.id.desc()))]

    @r.post("/conversations", status_code=201)
    def create_conversation(cdb: Cdb):
        c = Conversation(title="Nueva conversación")
        cdb.add(c)
        cdb.commit()
        return conv_dict(c)

    @r.patch("/conversations/{cid}")
    def rename_conversation(cid: int, body: TitleIn, cdb: Cdb):
        c = get_conv(cdb, cid)
        c.title = body.title.strip()
        cdb.commit()
        return conv_dict(c)

    @r.delete("/conversations/{cid}", status_code=204)
    def delete_conversation(cid: int, cdb: Cdb):
        cdb.delete(get_conv(cdb, cid))
        cdb.commit()

    @r.get("/conversations/{cid}/messages")
    def conversation_messages(cid: int, cdb: Cdb):
        get_conv(cdb, cid)
        return {"running": cid in running, "messages": display_messages(cdb.scalars(select(Message).where(Message.conversation_id == cid).order_by(Message.id)).all())}

    # ── adjuntos (GPX, imágenes): cuerpo binario crudo, nombre en ?name= ─────────
    @r.post("/uploads", status_code=201)
    async def upload(request: Request, cdb: Cdb, name: Annotated[str, Query(min_length=1, max_length=120)]):
        if int(request.headers.get("content-length") or 0) > 16 * 1024 * 1024:
            raise HTTPException(413, "archivo demasiado grande (máx. 15 MB)")
        data = await request.body()
        try:
            return save_upload(cdb, uploads_dir, name, data)
        except UploadError as e:
            raise HTTPException(e.status, str(e)) from e

    @r.get("/uploads/{uid}/file")
    def upload_file(uid: str, cdb: Cdb):
        if not re.fullmatch(r"[0-9a-f]{12}", uid) or (u := cdb.get(Upload, uid)) is None:
            raise HTTPException(404, "Adjunto no encontrado")
        return FileResponse(uploads_dir / u.path, media_type=u.mime, filename=u.name if u.kind == "gpx" else None)

    @r.post("/conversations/{cid}/chat")
    def chat(cid: int, body: ChatIn, cdb: Cdb):
        get_conv(cdb, cid)
        if not body.message.strip() and not body.attachments:
            raise HTTPException(422, "Escribe un mensaje o adjunta un archivo")
        if any(cdb.get(Upload, a) is None for a in body.attachments):
            raise HTTPException(422, "adjunto desconocido")
        try:
            llm = llm_factory()
        except Exception as e:  # sin credenciales: aviso claro, no una caída
            raise HTTPException(503, "El coach necesita ANTHROPIC_API_KEY en .env (o iniciar sesión con `ant auth login`).") from e
        with lock:
            if cid in running:
                raise HTTPException(409, "Esta conversación ya está respondiendo")
            running.add(cid)
        q: queue.Queue = queue.Queue()

        def worker():
            try:
                run_chat(llm, sessions, coach_sessions, cid, body.message.strip() or "(adjunto sin comentario)", q.put, attachments=body.attachments, uploads_dir=uploads_dir, importer=importer)
            except Exception as e:  # noqa: BLE001 — se informa por el stream, sin secretos
                q.put({"type": "error", "message": f"{type(e).__name__}: {str(e)[:200]}"})
            finally:
                with lock:
                    running.discard(cid)
                q.put(None)

        threading.Thread(target=worker, daemon=True).start()  # sigue aunque el cliente se desconecte: todo queda guardado

        def stream():
            while (ev := q.get()) is not None:
                yield f"data: {json.dumps(ev, ensure_ascii=False)}\n\n"

        return StreamingResponse(stream(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    return r
