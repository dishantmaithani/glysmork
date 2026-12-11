#!/bin/bash
# Diagnostics against a THROWAWAY SQLite database; the live app and its data are untouched.
cd "$(dirname "$0")/../.."
set -a; . ./.env; set +a
export DATABASE_URL=sqlite:////tmp/glysmork_debug.sqlite3 USE_REDIS=False DEBUG=True REDIS_URL=
PY=/home/ubuntu/venv/bin/python
rm -f /tmp/glysmork_debug.sqlite3
$PY manage.py migrate -v0 || exit 1
{
  $PY manage.py shell < tests/e2e/debug_checks.py 2>&1 | grep -v "FutureWarning\|generativeai\|google.genai\|deprecated-generative\|^$\|README\|updates or bug\|^ing"
  echo; echo "===== DJANGO UNIT TEST ERRORS ====="
  $PY manage.py test --noinput 2>&1 | grep -E -A14 "^(ERROR|FAIL):" | head -60
  $PY manage.py test --noinput 2>&1 | tail -3
} > /tmp/glysmork_debug.txt 2>&1
rm -f /tmp/glysmork_debug.sqlite3
echo "DONE: /tmp/glysmork_debug.txt"
