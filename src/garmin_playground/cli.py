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
    e.add_argument("--from", dest="start", type=_d, default=date(2026, 1, 1))
    e.add_argument("--to", dest="end", type=_d, default=date(2026, 11, 30))
    e.add_argument("--no-details", action="store_true")
    e.add_argument("--weight", action="store_true", help="Incluye peso")
    e.add_argument("--force", action="store_true")
    sub.add_parser("sync-week", help="Job semanal: exporta solo si falta algo")
    sub.add_parser("latest", help="Baja lo reciente y analiza la última actividad")
    a = sub.add_parser("analyze", help="Analiza una actividad ya exportada")
    a.add_argument("--id", type=int)
    args = p.parse_args(argv)
    store = Store(config.DATA_DIR)

    if args.cmd == "export":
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
