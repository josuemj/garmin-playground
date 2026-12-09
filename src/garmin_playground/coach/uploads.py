"""Guardado y validación de adjuntos del chat. Los archivos viven en disco; el modelo solo ve un resumen o la imagen reducida."""
from __future__ import annotations

import base64
import io
import re
import uuid
from pathlib import Path

from PIL import Image, UnidentifiedImageError
from sqlalchemy.orm import Session

from . import gpx
from .db import Upload

MAX_GPX = 15 * 1024 * 1024
MAX_IMAGE = 10 * 1024 * 1024
MAX_SIDE = 1568  # px del lado largo: suficiente para leer perfiles y carteles sin disparar tokens
IMAGE_EXT = {".png", ".jpg", ".jpeg", ".webp", ".gif"}
MARKER = re.compile(r"^\[adjunto (gpx|imagen) id=([0-9a-f]{12}) nombre=(.+)\]$")
DATE_MARKER = re.compile(r"^\[fecha de hoy: .+\]$")  # contexto para el modelo; no se muestra en la UI


class UploadError(ValueError):
    def __init__(self, message: str, status: int = 422):
        super().__init__(message)
        self.status = status


def _safe_name(name: str) -> str:
    return re.sub(r"[\[\]\r\n]", "", Path(name or "archivo").name)[:80] or "archivo"


def save_upload(cdb: Session, uploads_dir: Path, name: str, data: bytes) -> dict:
    name = _safe_name(name)
    ext = Path(name).suffix.lower()
    uploads_dir.mkdir(parents=True, exist_ok=True)
    uid = uuid.uuid4().hex[:12]
    if ext == ".gpx":
        if len(data) > MAX_GPX:
            raise UploadError("el GPX pesa más de 15 MB", 413)
        try:
            a = gpx.analyze(data, name)
        except gpx.GpxError as e:
            raise UploadError(str(e)) from e
        path, mime, kind, content = uploads_dir / f"{uid}.gpx", "application/gpx+xml", "gpx", data
        meta = {"distance_km": a["distance_km"], "elevation_gain_garmin_equiv_m": a.get("elevation_gain_garmin_equiv_m"), "has_elevation": a["has_elevation"]}
    elif ext in IMAGE_EXT:
        if len(data) > MAX_IMAGE:
            raise UploadError("la imagen pesa más de 10 MB", 413)
        try:
            img = Image.open(io.BytesIO(data))
            img.load()
        except (UnidentifiedImageError, OSError) as e:
            raise UploadError("no se pudo leer la imagen") from e
        img = img.convert("RGB")
        img.thumbnail((MAX_SIDE, MAX_SIDE))
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=85)
        path, mime, kind, content = uploads_dir / f"{uid}.jpg", "image/jpeg", "image", buf.getvalue()
        meta = {"width": img.width, "height": img.height}
    else:
        raise UploadError("formato no soportado: usa .gpx o una imagen (png, jpg, webp)", 415)
    path.write_bytes(content)
    cdb.add(Upload(id=uid, name=name, kind=kind, mime=mime, size=len(content), path=path.name, meta=meta))
    cdb.commit()
    return {"id": uid, "name": name, "kind": kind, "size": len(content), "meta": meta}


def upload_blocks(cdb: Session, uploads_dir: Path, ids: list[str]) -> list[dict]:
    """Bloques de contenido del mensaje del usuario para sus adjuntos: un marcador de texto (con el id) y, si es imagen, la imagen."""
    blocks: list[dict] = []
    for uid in ids:
        u = cdb.get(Upload, uid)
        if u is None:
            continue
        blocks.append({"type": "text", "text": f"[adjunto {'gpx' if u.kind == 'gpx' else 'imagen'} id={u.id} nombre={u.name}]"})
        if u.kind == "image":
            data = base64.standard_b64encode((uploads_dir / u.path).read_bytes()).decode()
            blocks.append({"type": "image", "source": {"type": "base64", "media_type": u.mime, "data": data}})
    return blocks
