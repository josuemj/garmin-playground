# garmin-playground

POC local para exportar y analizar mis datos de Garmin, base para un agente de running/trail/nutrición.

## Setup
```bash
pip install -e ".[dev]"
cp .env.example .env   # pega GARMIN_API_KEY (Garmin Personal API)
pytest
```

## Uso
| Comando | Qué hace |
|---|---|
| `garmin export --from 2026-01-01 --to 2026-11-30 --weight` | Exporta todo el rango (resumen + detalle JSON + archivo FIT con series + peso). Idempotente. |
| `garmin latest` | Tras un run: baja lo reciente, compara con actividades similares y guarda `reports/<fecha>_<id>.md` |
| `garmin analyze [--id N]` | Reanaliza una actividad ya exportada |
| `garmin sync-week` | Job semanal: si la semana ya está completa, **no exporta nada** |

## Automatización
- `latest-activity.yml`: cada 2 h (o manual) corre `garmin latest`.
- `weekly-export.yml`: lunes, `sync_week` de la semana pasada y la actual; solo exporta lo faltante.
- Secret requerido: `GARMIN_API_KEY` (el token se renueva solo en cada corrida).

> ⚠️ `data/` contiene GPS y salud: mantén el repo **privado**. El token dura 24 h, pero con `GARMIN_API_KEY` se renueva solo.
