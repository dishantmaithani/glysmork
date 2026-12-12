#!/bin/bash
# Full check on the server against a THROWAWAY copy of the app:
# own temporary SQLite database, in-memory cache/channels, port 8010.
# The live app (port 8000, PostgreSQL) and its data are not touched.
# Uses the real Gemini/Groq keys from .env, so the AI parts are tested for real.
cd "$(dirname "$0")/../.."
set -a; . ./.env; set +a
export DATABASE_URL=sqlite:////tmp/glysmork_check.sqlite3 USE_REDIS=False DEBUG=True REDIS_URL=
PY=/home/ubuntu/venv/bin/python
rm -f /tmp/glysmork_check.sqlite3
$PY manage.py migrate -v0 || exit 1
/home/ubuntu/venv/bin/uvicorn chat.asgi:application --host 127.0.0.1 --port 8010 > /tmp/glysmork_check_server.log 2>&1 &
SERVER=$!
for i in $(seq 1 30); do curl -s -o /dev/null localhost:8010/admin/login/ && break; sleep 1; done
export GLYSMORK_E2E_API=http://127.0.0.1:8010
{
  echo "===== FEATURES (accounts, friends, messages, calls) ====="
  $PY tests/e2e/full_check.py
  echo; echo "===== SMART SEARCH + PERSONA MATCH (real Gemini + Groq) ====="
  $PY tests/e2e/e2e_test.py
  echo; echo "===== AI SUMMARIES WRITTEN BY GROQ (3 users) ====="
  $PY manage.py shell -c "
from users.models import Profile
for p in Profile.objects.filter(user__username__startswith='test_').exclude(psychological_profile={})[:3]:
    pp = p.psychological_profile or {}
    print('-', p.user.username.split('_')[1], '| traits:', ', '.join(pp.get('core_traits', [])[:4]), '|', (pp.get('deep_analysis') or '')[:220].replace(chr(10),' '))
" 2>/dev/null
} > /tmp/glysmork_check_result.txt 2>&1
kill $SERVER
echo; echo "===== DJANGO UNIT TESTS ====="
$PY manage.py test --noinput -v1 2>&1 | tail -6 >> /tmp/glysmork_check_result.txt
rm -f /tmp/glysmork_check.sqlite3
echo "DONE: results in /tmp/glysmork_check_result.txt"
