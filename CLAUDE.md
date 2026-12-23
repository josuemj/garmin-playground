# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# garmin-playground

Cliente personal de Garmin Connect "más pro": mis datos de Garmin (proveedor) → base de datos local → API → dashboard web. Más adelante: agente con IA (running, trail, bici, nutrición, análisis de rutas) y predicción de tiempos según desnivel.

POC local, un solo usuario (yo). Pensado para escalar después, pero **no diseñar todavía para multiusuario**.

## Reglas de arquitectura (no negociables)
1. **El frontend nunca lee archivos ni habla con Garmin.** Solo consume la API del backend.
2. **El backend es el único que toca Garmin** (a través de la capa `provider`) y la base de datos.
3. **Los archivos crudos son la fuente de verdad** (`data/activities`, `data/details`, `data/fit`). La DB se puede borrar y reconstruir desde ellos (`garmin rebuild-db`).
4. **Garmin detrás de una interfaz** (`fetch_activities`, `fetch_fit`, `fetch_weight`) para poder cambiar de proveedor sin tocar el resto.
5. **Secretos solo en `.env`** (`GARMIN_API_KEY`). Nunca en el repo, nunca en logs, nunca en el chat.
6. **`data/` y `reports/` contienen GPS y salud**: no se suben al repo (agregar a `.gitignore` antes de hacer commit de datos).

## Stack
| Capa | Elección |
|---|---|
| Backend | Python 3.10+, FastAPI, SQLAlchemy 2 + Alembic |
| DB | SQLite (archivo local `data/garmin.db`), vía SQLAlchemy para poder pasar a Postgres sin reescribir |
| Parser FIT | `fitdecode` |
| Frontend | React + Vite + TypeScript, TanStack Query, Recharts, MapLibre GL para mapas |
| Tests | pytest (backend), Vitest (frontend) |

## Fuente de datos: Garmin Personal API
- Host: `https://personal.connectapi.garmin.com`. Auth: `Authorization: Bearer <token>`.
- Token: se obtiene con `POST /personalapitoken-service/personal-api/personal-api-key/token` y header `Authorization: ApiKey <GARMIN_API_KEY>`. **Dura 24 h**, se renueva pidiendo otro. `src/garmin_playground/config.py` ya lo hace.
- Doc oficial: https://developer.garmin.com/gc-developer-program/personal/swagger-docs/
- Endpoints usados:
  - `GET /activitylist-service/activities/search/activities` (`start`, `limit` máx 99, `startDate`, `endDate`, `sortOrder`, `activityType`…)
  - `GET /activity-service/activity/{id}` → resumen, metadata, splits resumidos
  - `GET /download-service/files/activity/{id}` → zip con el `.fit` original (series de FC, ritmo, altitud, GPS). Requiere `Accept: */*` (con `application/json` da 406).
  - `GET /weight-service/weight/all/{start}/{end}` (máx 364 días por llamada)
  - Disponibles para después: sueño, HRV, Body Battery, estrés, VO2 máx., zonas de FC, pasos.
- **No existen** `/details` ni `/splits`. No inventar endpoints: consultar el Swagger.
- Es solo lectura y solo para datos propios. Si el producto pasa a otros usuarios, requiere el Garmin Connect Developer Program comercial.
- **Rate limit:** pausa aleatoria 3–5 s entre llamadas, respeta `Retry-After`, reintentos con backoff. Mantenerlo.

## Estado actual (hecho)
- `src/garmin_playground/`: `client.py` (HTTP + throttling), `config.py`, `store.py` (archivos), `export.py` (rango + sync semanal que se salta lo ya exportado), `analyze.py` (comparación de la última actividad), `cli.py` (`garmin export | latest | analyze | sync-week | check`).
- Rango de interés: **2025-01-01 → 2026-11-30**.

- **DB + API + web (hecho):** `models.py`/`db.py`/`migrations/` (SQLAlchemy + Alembic), `fitparse.py` + `ingest.py` (`garmin rebuild-db`, idempotente, tolera FIT rotos), `api/app.py` (FastAPI) y `web/` (React + Vite + TanStack Query + Recharts + MapLibre).
- **Correr local:** `./dev.sh` (API con --reload + web). Manual: `garmin rebuild-db` · `garmin serve` (API en :8000) · `cd web && npm install && npm run dev` (UI en :5173, proxy `/api`). Tests: `pytest` y `cd web && npm test`.
- **Ruta 2D/3D (hecho):** en el detalle de actividades con GPS, `RouteExplorer` (MapLibre GL, relieve DEM de AWS, satélite Esri/Topo/OSM) con ruta coloreada por altura/pulso/ritmo, recorrido con cámara (1×–8×), perfil con scrub y HUD; todo sale de las muestras del FIT vía `/api/activities/{id}/samples`.
- **Producción local:** `cd web && npm run build` y la API sirve `web/dist` en http://localhost:8000. `scripts/install-service.sh` instala un servicio `launchd`, pero macOS le bloquea `~/Desktop` (el repo no puede vivir ahí para usarlo); mientras tanto: `nohup .venv/bin/garmin serve &`.
- **Coach (fases 1-2 hechas):** `coach/` = analytics, pace_zones, predict, `activity.py` (detalle por actividad), `importer.py`, tools, agent (tool-use con Claude), `prompts/coach.md`. Todo cálculo es Python determinístico (zonas = % de FC máx. 50-60-70-80-90); el LLM solo interpreta. **Regla del chat:** el `system` y las `tools` deben ser ESTÁTICOS (la firma de los bloques de thinking depende de ellos; cambiarlos encarece el primer mensaje de los chats viejos); lo variable (fecha) va como marcador en el mensaje nuevo. Herramientas de solo lectura salvo `import_activity` (baja una actividad propia de Garmin por id; usa el cliente con su pausa 3–5 s, inyectado como `importer` desde `api/app.py` → `api/coach.py` → `agent.run_chat` → `ToolCtx`). Chats/perfil en **`data/coach.db`** (migraciones en `coach_migrations/`; `rebuild-db` nunca la toca). Modelo por `COACH_MODEL` (def. claude-sonnet-5-6); clave `ANTHROPIC_API_KEY` solo en `.env`. **Adjuntos:** GPX (analizados por `coach/gpx.py`; el modelo interpreta con `analyze_route` / `get_route_segment`) e imágenes (reducidas, el modelo las ve) en `data/coach_uploads/`. Siguiente: metas, check-ins y planes con botón de aprobar (fase 3), gym, nutrición; análisis de terreno de actividades de la DB (hoy solo existe para GPX adjuntos).
- **Frontend (diseño):** navbar Dashboard · Actividades · Chat (`/coach`) · Capacidad (`/coach/capacidad`). Tema por variables CSS (`data-theme`, oscuro por defecto) **y** paleta JS en `web/src/theme.tsx` (colores de Recharts/canvas): al tocar colores, cambiar ambos. Firma visual: radios simétricos y uniformes (`--r-card` 16 px, `--r-big` 28 px), `Tabs` con indicador deslizante, acento por foco (`--c`). `npm run build` es necesario para ver cambios en :8000 (sirve `web/dist`); en :5173 (`./dev.sh`) se ven al instante.
- El botón "Sincronizar" llama `POST /api/sync` (job en segundo plano) y consulta `GET /api/sync` para el progreso.

## Pendiente
Fase 3 del coach (metas con fecha, borradores de plan con validador y aprobación, calendario), gym (cargas que da el atleta; el FIT no trae peso), nutrición y el flujo "hoy me siento mal". Sync automático local (`launchd`/`cron`) sigue bloqueado por TCC.

## Convenciones
- Código y commits en español o inglés, consistente por archivo. Comentarios solo donde el "porqué" no es obvio.
- Tests para cada pieza nueva de backend; usar clientes falsos, nunca llamar a Garmin en tests.
- Cambios chicos y revisables: una rama por tema desde `origin/main`, PR a `main`. Nunca reescribir (force-push) una rama sin comprobar que su PR no esté ya mezclada.
- Comandos: `pip install -e ".[dev]"`, `pytest`, `garmin check` (diagnóstico de token, no imprime secretos).
- Un solo test: `pytest tests/test_coach.py::test_import_activity_by_id -q`. Frontend: `cd web && npm test` (Vitest) y `npm run build` (incluye `tsc -b`). No hay linter configurado.
- Los workflows de GitHub Actions se eliminaron; el README aún los menciona (obsoleto).
