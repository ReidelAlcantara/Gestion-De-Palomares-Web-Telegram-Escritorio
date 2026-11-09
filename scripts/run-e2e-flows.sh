#!/usr/bin/env bash
# ============================================
# RUN E2E FLOWS - PalomaGest (F7)
# ============================================
# Levanta un servidor Next de desarrollo LOCAL con envs de prueba,
# espera a que responda y corre los tests E2E de flujos de Playwright
# (tests/e2e/flows — todas las APIs /api/* van mockeadas desde el
# navegador: el servidor NUNCA toca la BD real).
#
# Uso:  npm run test:e2e:flows
#
# Variables:
#   E2E_PORT        puerto del dev server (default 3000)
#   KEEP_SERVER=1   no mata el servidor al terminar (debug)
# ============================================
set -euo pipefail

PORT="${E2E_PORT:-3000}"
BASE="http://localhost:${PORT}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LOG="$(mktemp /tmp/palomagest-e2e-dev.XXXXXX.log)"

cd "$ROOT"

if curl -sf --max-time 2 "$BASE" >/dev/null 2>&1; then
  echo "· Ya hay un servidor en $BASE — se reutiliza (no se inicia otro)"
  SERVER_PID=""
else
  echo "· Iniciando next dev en $BASE (log: $LOG)"
  # Env de prueba: BASE de datos dummy (ninguna ruta /api real se toca),
  # client ID de Google ficticio para que el botón GIS renderice,
  # SIN NEXT_PUBLIC_APP_URL → apiFetch usa el mismo origen (localhost).
  DATABASE_URL="postgresql://e2e:e2e@localhost:5432/e2e" \
  LICENSE_SECRET_SEED="e2e-seed-de-prueba" \
  TELEGRAM_BOT_TOKEN="000000:e2e" \
  TELEGRAM_WEBHOOK_SECRET="e2e" \
  CRON_SECRET="e2e" \
  NEXT_PUBLIC_GOOGLE_CLIENT_ID="e2e-dummy.apps.googleusercontent.com" \
    npx next dev -p "$PORT" >"$LOG" 2>&1 &
  SERVER_PID=$!
fi

# Esperar al servidor (la primera compilación puede tardar)
echo "· Esperando a $BASE …"
ready=""
for i in $(seq 1 90); do
  if curl -sf --max-time 5 "$BASE" >/dev/null 2>&1; then ready=1; break; fi
  # Si el servidor murió, mostrar el log y salir
  if [ -n "$SERVER_PID" ] && ! kill -0 "$SERVER_PID" 2>/dev/null; then
    echo "✗ El dev server murió. Últimas líneas de $LOG:"; tail -30 "$LOG"; exit 1
  fi
  sleep 2
done
if [ -z "$ready" ]; then
  echo "✗ El dev server no respondió en 180 s. Últimas líneas:"; tail -30 "$LOG"
  [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2>/dev/null || true
  exit 1
fi
echo "✓ Servidor listo"

# Correr los flujos (FLOWS_GREP filtra por nombre de test, opcional)
STATUS=0
FLOWS_BASE_URL="$BASE" npx playwright test --project=flows ${FLOWS_GREP:+--grep "$FLOWS_GREP"} || STATUS=$?

# Limpieza
if [ -n "$SERVER_PID" ] && [ "${KEEP_SERVER:-0}" != "1" ]; then
  echo "· Deteniendo el dev server (KEEP_SERVER=1 para conservarlo)"
  kill "$SERVER_PID" 2>/dev/null || true
  # Esperar cierre para no dejar procesos huérfanos del SIGTERM
  for i in $(seq 1 10); do kill -0 "$SERVER_PID" 2>/dev/null || break; sleep 1; done
  kill -9 "$SERVER_PID" 2>/dev/null || true
fi

exit $STATUS
