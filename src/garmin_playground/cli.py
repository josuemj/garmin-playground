"""CLI: garmin export | sync-week | latest | analyze"""
from __future__ import annotations

import argparse
from datetime import date, datetime, timedelta

from . import config
from .analyze import report
from .client import GarminClient, GarminError
from .export import export_range, export_weight, sync_week
from .store import Store


def _d(s: str) -> date:
    return datetime.strptime(s, "%Y-%m-%d").date()


def _client() -> GarminClient:
    return GarminClient(config.get_token(), config.get_api_base())


def _write_report(store: Store, aid: int | None = None) -> None:
    name, md = report(store, aid)
    config.REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    (config.REPORTS_DIR / name).write_text(md)
    print(md)
    print(f"→ guardado en {config.REPORTS_DIR / name}")


def main(argv: list[str] | None = None) -> None:
    try:
        _main(argv)
    except GarminError as e:
        raise SystemExit(f"\n⚠ {e}\nLo ya descargado quedó guardado; vuelve a correr el mismo comando para continuar.")


def _main(argv: list[str] | None = None) -> None:
    p = argparse.ArgumentParser(prog="garmin")
    sub = p.add_subparsers(dest="cmd", required=True)
    e = sub.add_parser("export", help="Exporta un rango de fechas")
    e.add_argument("--from", dest="start", type=_d, default=date(2025, 1, 1))
    e.add_argument("--to", dest="end", type=_d, default=date(2026, 11, 30))
    e.add_argument("--no-details", action="store_true")
    e.add_argument("--weight", action="store_true", help="Incluye peso")
    e.add_argument("--force", action="store_true")
    sub.add_parser("rebuild-db", help="Borra y reconstruye la DB desde data/")
    sv = sub.add_parser("serve", help="Levanta la API (FastAPI) en local")
    sv.add_argument("--port", type=int, default=8000)
    sv.add_argument("--reload", action="store_true", help="Recarga la API al cambiar el código")
    sub.add_parser("check", help="Diagnostica token y cabeceras (no imprime el token)")
    sub.add_parser("sync-week", help="Job semanal: exporta solo si falta algo")
    sub.add_parser("latest", help="Baja lo reciente y analiza la última actividad")
    a = sub.add_parser("analyze", help="Analiza una actividad ya exportada")
    a.add_argument("--id", type=int)
    args = p.parse_args(argv)
    store = Store(config.DATA_DIR)

    if args.cmd == "check":
        _check()
    elif args.cmd == "rebuild-db":
        _rebuild_db(store)
    elif args.cmd == "serve":
        import uvicorn
        uvicorn.run("garmin_playground.api.app:create_app", factory=True, host="127.0.0.1", port=args.port,
                    reload=args.reload, reload_dirs=[str(config.ROOT / "src")] if args.reload else None)
    elif args.cmd == "export":
        c = _client()
        print(export_range(c, store, args.start, args.end,
                           details=not args.no_details, force=args.force))
        if args.weight:
            export_weight(c, store, args.start, args.end)
    elif args.cmd == "sync-week":
        print(sync_week(_client(), store, date.today()))
    elif args.cmd == "latest":
        today = date.today()
        print(export_range(_client(), store, today - timedelta(days=2), today))
        _write_report(store)
    elif args.cmd == "analyze":
        _write_report(store, args.id)


if __name__ == "__main__":
    main()


def _rebuild_db(store: Store) -> None:
    from .db import make_engine, make_session_factory, migrate
    from .ingest import sync_db

    for suffix in ("", "-wal", "-shm"):
        config.DB_PATH.with_name(config.DB_PATH.name + suffix).unlink(missing_ok=True)
    engine = make_engine()
    migrate(engine)
    with make_session_factory(engine)() as session:
        print(sync_db(session, store, progress=lambda m: print(f"  {m}", flush=True)))


def _check() -> None:
    import requests
    raw = config.get_token()
    print(f"Token: largo={len(raw)}, puntos={raw.count('.')} (un JWT tiene 2), "
          f"espacios/saltos={any(c.isspace() for c in raw)}, "
          f"no-ASCII={not raw.isascii()}, comillas={'\'' in raw or '\"' in raw}")
    base = config.get_api_base()
    url = f"{base}/activitylist-service/activities/search/activities"
    params = {"start": 0, "limit": 1}
    variants = {
        "solo Authorization": {"Authorization": f"Bearer {raw}"},
        "+ User-Agent iOS": {"Authorization": f"Bearer {raw}", "User-Agent": "GCM-iOS-5.7.2.1"},
        "+ NK + di-backend": {"Authorization": f"Bearer {raw}", "User-Agent": "GCM-iOS-5.7.2.1",
                              "NK": "NT", "di-backend": "connectapi.garmin.com"},
        "UA navegador": {"Authorization": f"Bearer {raw}",
                         "User-Agent": "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15", "NK": "NT"},
    }
    for name, h in variants.items():
        try:
            r = requests.get(url, params=params, headers=h, timeout=30)
            print(f"{name:22} → HTTP {r.status_code}  {r.text[:80]!r}")
        except Exception as e:  # noqa: BLE001
            print(f"{name:22} → {type(e).__name__}: {str(e)[:100]}")
