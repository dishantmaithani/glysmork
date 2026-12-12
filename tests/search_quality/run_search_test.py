"""
Smart-search test with fake profiles.
Runs Glysmork's real matchmaking/engine.py, with:
  - a local open-source embedding model (BAAI/bge-small-en-v1.5) standing in for Gemini
  - the engine's own backup query parser (no Groq key here)
Compares OLD (one blended vector per profile) vs NEW (one vector per interest).
"""
import os, sys, types
import numpy as np

REPO = sys.argv[1] if len(sys.argv) > 1 else os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
os.environ['MATCH_SIM_LOW'] = '0.62'   # calibrated for the stand-in model
os.environ['MATCH_SIM_HIGH'] = '0.82'
sys.path.insert(0, REPO)

from fastembed import TextEmbedding
_model = TextEmbedding('BAAI/bge-small-en-v1.5')
_cache = {}
def _emb(texts):
    todo = [t for t in texts if t not in _cache]
    for t, v in zip(todo, _model.embed(todo)):
        _cache[t] = [float(x) for x in v]
    return [_cache[t] for t in texts]

# --- stub the external services the engine imports ---
ga = types.ModuleType('google.generativeai')
ga.configure = lambda **k: None
def embed_content(model, content, task_type=None):
    if isinstance(content, list):
        return {'embedding': _emb(content)}
    return {'embedding': _emb([content])[0]}
ga.embed_content = embed_content
g = types.ModuleType('google'); g.generativeai = ga
sys.modules['google'] = g; sys.modules['google.generativeai'] = ga
dj = types.ModuleType('django'); djc = types.ModuleType('django.conf'); djc.settings = None
sys.modules['django'] = dj; sys.modules['django.conf'] = djc
dot = types.ModuleType('dotenv'); dot.load_dotenv = lambda: None; sys.modules['dotenv'] = dot
gc = types.ModuleType('groq_client')
def _no_groq(*a, **k): raise RuntimeError('no Groq key in test')
gc.groq_generate = _no_groq; sys.modules['groq_client'] = gc

import matchmaking.engine as engine
engine.print = lambda *a, **k: None  # quiet the engine's debug prints

# --- fake people (fictional) ---
PEOPLE = [
    ("arjun",  ["travel", "photography", "chess", "cricket", "movies", "cooking", "anime", "podcasts", "gym", "stand-up comedy"], ["marketing"]),
    ("meera",  ["board games", "puzzles"], ["accounting"]),
    ("rohan",  ["football", "music", "gaming", "travel", "coffee", "sci-fi books"], ["Python", "system design", "backend development", "PostgreSQL"]),
    ("tanvi",  ["web development"], ["JavaScript", "React"]),
    ("priya",  ["painting", "yoga", "travel", "music festivals", "fashion", "reading"], ["UI/UX design", "Figma", "mobile app design"]),
    ("dev",    ["graphic design", "memes"], ["video editing"]),
    ("kabir",  ["cooking", "indian curries", "street food", "travel"], ["restaurant management"]),
    ("sana",   ["baking", "cooking", "cake decorating", "desserts"], ["pastry chef"]),
    ("vikram", ["marathon running", "cycling", "nutrition", "finance", "reading", "investing", "travel", "photography"], ["chartered accountancy"]),
    ("isha",   ["walking", "meditation"], ["HR"]),
    ("ananya", ["hiking", "violin", "astronomy", "cooking", "sci-fi movies", "chess"], ["machine learning", "deep learning research", "PyTorch"]),
    ("neel",   ["AI news", "startups"], ["sales"]),
    ("farhan", ["guitar", "music production", "concerts", "audio mixing"], ["sound engineering"]),
    ("aditi",  ["trekking in the Himalayas", "camping", "mountaineering", "nature photography", "travel"], ["civil engineering"]),
    ("kiran",  ["startups", "fintech", "venture capital", "angel investing", "cricket"], ["investment banking"]),
    ("zoya",   ["poetry", "theatre", "urdu literature", "calligraphy"], ["content writing"]),
    ("omar",   ["cryptocurrency trading", "stock market", "investing"], ["finance"]),
    ("rahul",  ["entrepreneurship", "startups", "product management", "networking"], ["business strategy"]),
    ("lakshmi",["gardening", "carnatic music", "temples", "cooking"], ["school teaching"]),
]

class FakeProfile:
    def __init__(self, name, interests, expertise):
        self.user = name; self.interests = interests; self.expertise_areas = expertise
        self.bio = ''; self.current_intent = ''; self.last_seen = None
        self.interests_embedding = []; self.expertise_embedding = []

def build(mode):
    out = []
    for name, ints, exp in PEOPLE:
        p = FakeProfile(name, ints, exp)
        if mode == 'old':   # what the app did before: one vector of the joined list
            p.interests_embedding = engine.get_embedding(", ".join(ints)) if ints else []
            p.expertise_embedding = engine.get_embedding(", ".join(exp)) if exp else []
        else:
            engine.refresh_profile_embeddings(p, save=False)
        out.append(p)
    return out

# query -> (people who SHOULD come up, people who must NOT)
QUERIES = [
    ("someone who plays chess",                         {"arjun", "ananya"}, set()),
    ("I need a Python developer who knows system design", {"rohan"}, set()),
    ("a designer to build my app with",                 {"priya"}, set()),
    ("someone into cooking but not baking",             {"kabir"}, {"sana"}),
    ("marathon runner",                                 {"vikram"}, set()),
    ("machine learning researcher",                     {"ananya"}, set()),
    ("someone who makes music",                         {"farhan"}, set()),
    ("loves trekking in the mountains",                 {"aditi"}, set()),
    ("angel investor interested in fintech",            {"kiran"}, set()),
    ("a poet",                                          {"zoya"}, set()),
    ("web developer but not java",                      {"tanvi"}, set()),
    ("investor but not crypto",                         {"kiran"}, {"omar"}),
    ("a chef who doesn't bake",                          {"kabir"}, {"sana"}),
]

def run(mode):
    profiles = build(mode)
    rows, found, wrong_in = [], 0, 0
    total_expected = sum(len(q[1]) for q in QUERIES)
    for q, want, forbid in QUERIES:
        res, _ = engine.run_hybrid_discovery(q, profiles, None)
        names = [r["profile"].user for r in res]
        top = [f'{r["profile"].user} {round(r["vector_score"]*100)}%' for r in res[:4]]
        hit = want & set(names[:3])
        found += len(hit)
        bad = forbid & set(names)
        wrong_in += len(bad)
        rows.append((q, want, hit, bad, top))
    return rows, found, total_expected, wrong_in

if __name__ == '__main__':
    summary = {}
    for mode in ('old', 'new'):
        rows, found, total, wrong = run(mode)
        summary[mode] = (found, total, wrong)
        print(f"\n===== {mode.upper()} matching =====")
        for q, want, hit, bad, top in rows:
            mark = 'PASS' if hit == want and not bad else 'MISS'
            print(f"[{mark}] \"{q}\"  expected {sorted(want)}"
                  + (f"  WRONGLY SHOWN {sorted(bad)}" if bad else ""))
            print(f"        top results: {', '.join(top) if top else '(nobody)'}")
    print("\n===== SUMMARY =====")
    for mode, (f, t, w) in summary.items():
        print(f"{mode.upper()}: right person in top 3 for {f}/{t} expected matches; excluded people shown: {w}")
