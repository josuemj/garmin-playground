#!/usr/bin/env bash
# Levanta API (:8000) y frontend (:5173) juntos. Ctrl+C apaga ambos.
cd "$(dirname "$0")"
[ -f data/garmin.db ] || .venv/bin/garmin rebuild-db
.venv/bin/garmin serve --reload &
API=$!
trap 'kill $API 2>/dev/null' EXIT INT TERM
cd web && npm install --silent && npm run dev
