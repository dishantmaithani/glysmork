# Local end-to-end test

Runs the real backend on your own machine, signs up 19 fake accounts through the real signup API, onboards them, and runs 13 Smart Searches plus a Persona Match through the real search API. Only talks to `127.0.0.1`; never to the live site.

```bash
pip install -r requirements.txt fastembed
python manage.py migrate        # with DATABASE_URL pointing at the same temp sqlite file, see serve_local.py
python tests/e2e/serve_local.py # terminal 1: server on 127.0.0.1:8000
python tests/e2e/e2e_test.py    # terminal 2
```

No API keys needed: a local embedding model stands in for Gemini, and Groq is replaced (onboarding gets a fixed analysis; searches use the backup parser). To test with the real Gemini and Groq, use `python manage.py seed_test_profiles` on a server instead.
