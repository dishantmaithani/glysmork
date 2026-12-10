# Smart-search quality test

Runs the real `matchmaking/engine.py` against 19 fictional profiles and 14 searches with known right answers, comparing the old matching (one blended vector per profile) with the new one (one vector per interest).

```bash
pip install fastembed numpy
python tests/search_quality/run_search_test.py
```

It needs no API keys: a small open-source embedding model (BAAI/bge-small-en-v1.5) stands in for Gemini, and the engine's backup query parser stands in for Groq. Scores won't be identical to production, but a search that breaks here is likely broken in production too. Add a line to `QUERIES` whenever a real user search goes wrong.
