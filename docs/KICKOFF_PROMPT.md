# Prompt de arranque (pegar en Claude Code, local, dentro del repo)

Primero, en tu Mac:

```bash
cd ~/Desktop/fit/garmin-playground
git fetch origin && git checkout claude/trusting-bardeen-xyumnm && git pull
source .venv/bin/activate && pip install -e ".[dev]"
garmin export --weight        # si aún no terminó el export
claude
```

Luego pega esto:

---

Lee `CLAUDE.md` completo: es el contexto y las reglas de este proyecto.

**Objetivo de esta sesión:** pasar de "archivos exportados" a un stack clásico **DB → API → dashboard web**, todo local. El frontend nunca lee archivos ni habla con Garmin; solo consume la API.

Ya tengo exportado en `data/` (2025-01-01 → 2026-11-30): resumen y detalle JSON por actividad, el `.fit` por actividad en `data/fit/<id>.zip`, y el peso.

Trabaja en este orden, con commits chicos, y pídeme revisión al terminar cada paso:

1. **Revisa los datos reales.** Cuenta actividades por tipo (`activityType.typeKey`), revisa qué campos traen los JSON y abre 2–3 `.fit` de tipos distintos (running, trail, ciclismo, indoor) para ver qué mensajes/campos contienen. Resúmelo antes de diseñar el esquema. No asumas campos.
2. **Esquema SQLite + SQLAlchemy + Alembic:** `activities`, `samples` (una fila por muestra: tiempo, FC, velocidad/ritmo, altitud, lat/lon, cadencia, potencia si existe), `laps`, `weight`. Índices por fecha y tipo.
3. **Ingesta:** parser con `fitdecode` y comando `garmin rebuild-db` que reconstruye la DB desde `data/`. Idempotente. Debe tolerar `.fit` raros o actividades sin FIT (indoor/manuales) sin romperse, e informar cuántos fallaron.
4. **API FastAPI** (`src/garmin_playground/api/`): `GET /api/activities` (filtros tipo/fechas/distancia, paginado), `GET /api/activities/{id}`, `GET /api/activities/{id}/samples` (con downsampling), `GET /api/stats/weekly`, `GET /api/weight`, `POST /api/sync` (reusa el exportador incremental y luego actualiza la DB). Tests con pytest.
5. **Frontend** (`web/`, React + Vite + TypeScript + TanStack Query):
   - **Dashboard:** volumen semanal (km, desnivel, tiempo), peso, últimas actividades.
   - **Lista de actividades** con filtro por tipo y fechas.
   - **Detalle de actividad:** tipo, resumen, gráficas de FC / ritmo / altitud sincronizadas, mapa de la ruta (Leaflet) y tabla de laps.
6. **Sync local:** botón "Sincronizar" en la UI que llama `POST /api/sync`, mostrando el progreso.

**Restricciones:** respeta las reglas de arquitectura de `CLAUDE.md`. Mantén la pausa de 3–5 s con Garmin. No hagas commit de `data/`, `.env` ni `*.db`: agrégalos a `.gitignore` antes de hacer cualquier commit. Si algo del Swagger o de los datos no está claro, pregunta en vez de inventar.

Empieza por el paso 1 y muéstrame el resumen de los datos.
