#!/usr/bin/env bash
# Instala la API como servicio de launchd (macOS): arranca al iniciar sesión y se reinicia si se cae.
#   ./scripts/install-service.sh            instala/actualiza y arranca
#   ./scripts/install-service.sh uninstall  lo quita
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LABEL="com.garmin-playground.api"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/garmin-playground.log"
DOMAIN="gui/$(id -u)"

launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
[ "${1:-}" = "uninstall" ] && { rm -f "$PLIST"; echo "Servicio quitado."; exit 0; }

[ -f "$ROOT/web/dist/index.html" ] || (cd "$ROOT/web" && npm install --silent && npm run build)
[ -f "$ROOT/data/garmin.db" ] || "$ROOT/.venv/bin/garmin" rebuild-db

mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$ROOT/.venv/bin/garmin</string><string>serve</string></array>
  <key>WorkingDirectory</key><string>$ROOT</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict></plist>
EOF
launchctl bootstrap "$DOMAIN" "$PLIST"
echo "Listo → http://localhost:8000   (logs: $LOG)"
