#!/bin/bash
# GridCast launcher (Mac / Linux). Double-click "start_gridcast.command" on a Mac, or run:  bash start_gridcast.sh
cd "$(dirname "$0")" || exit 1
PY=$(command -v python3 || command -v python)
if [ -z "$PY" ]; then echo "Python was not found. Install Python 3 from https://www.python.org/downloads/ and try again."; read -r -p "Press Enter to close"; exit 1; fi
# GridCast uses XGBoost, which runs in a small program on this computer. Install it once if it is missing.
if ! "$PY" -c "import numpy, xgboost" >/dev/null 2>&1; then
  echo "Installing XGBoost (first time only, needs internet)..."
  "$PY" -m pip install --user -r server/requirements.txt || "$PY" -m pip install --user --break-system-packages -r server/requirements.txt || echo "Could not install XGBoost. GridCast will still start and use its built-in backup model."
fi
URL="http://localhost:8000/?fresh"
echo "GridCast is starting at http://localhost:8000  (clean start: any previously saved building is forgotten)"
echo "Keep this window open while you present. Press Ctrl+C to stop."
( sleep 1.5; (open "$URL" 2>/dev/null || xdg-open "$URL" 2>/dev/null) ) &
"$PY" server/gridcast_server.py --port 8000
echo
echo "The server stopped. If you saw 'Address already in use', GridCast (or another program) is already running on port 8000 — close that window first."
read -r -p "Press Enter to close"
