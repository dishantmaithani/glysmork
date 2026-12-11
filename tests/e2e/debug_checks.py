"""
Diagnostics, run inside `manage.py shell` against a THROWAWAY SQLite database
(see tests/e2e/run_debug_on_server.sh). Uses the real Gemini/Groq keys.
Shows: the AI summary Groq writes at onboarding, and how Groq parses searches.
"""
import json
from django.contrib.auth.models import User
from rest_framework.test import APIClient
from matchmaking import engine
from matchmaking.engine import refresh_profile_embeddings, run_hybrid_discovery, parse_intent_to_ast

PEOPLE = {
    "kiran":   (["startups", "fintech", "venture capital", "angel investing", "cricket"], ["investment banking"]),
    "omar":    (["cryptocurrency trading", "stock market", "investing"], ["finance"]),
    "vikram":  (["marathon running", "cycling", "nutrition", "finance", "reading", "investing", "travel", "photography"], ["chartered accountancy"]),
    "kabir":   (["cooking", "indian curries", "street food", "travel"], ["restaurant management"]),
    "sana":    (["baking", "cooking", "cake decorating", "desserts"], ["pastry chef"]),
    "lakshmi": (["gardening", "carnatic music", "temples", "cooking"], ["school teaching"]),
}
profiles = []
for name, (ints, exp) in PEOPLE.items():
    u, _ = User.objects.get_or_create(username=f"dbg_{name}", defaults={"email": f"dbg_{name}@example.test"})
    p = u.profile
    p.interests, p.expertise_areas = ints, exp
    p.save()
    refresh_profile_embeddings(p)
    profiles.append(p)

print("===== HOW GROQ UNDERSTANDS THE MISSED SEARCHES =====")
for q in ["angel investor interested in fintech", "a chef who doesn't bake"]:
    try:
        ast = parse_intent_to_ast(q)
    except Exception as e:
        ast = f"parse error: {e}"
    res, _ = run_hybrid_discovery(q, profiles, None)
    print(f'"{q}"')
    print("   parsed as:", json.dumps(ast)[:400])
    print("   results:", ", ".join(f'{r["profile"].user.username[4:]} {round(r["vector_score"]*100)}%' for r in res) or "(none)")

print("\n===== AI SUMMARY WRITTEN BY GROQ AT ONBOARDING =====")
u = User.objects.get(username="dbg_kiran")
c = APIClient(SERVER_NAME="localhost"); c.force_authenticate(user=u)
r = c.post("/api/users/onboarding/analyze/", {
    "answers": {"q1": "I invest in early-stage fintech startups and mentor founders.",
                "q2": "Weekends are for cricket and reading about venture capital."},
    "interests": PEOPLE["kiran"][0], "expertise": PEOPLE["kiran"][1]}, format="json")
print("HTTP", r.status_code)
u.profile.refresh_from_db()
pp = u.profile.psychological_profile or {}
print(json.dumps(pp, indent=1)[:1500] if pp else f"(no summary saved) response: {str(getattr(r, 'data', ''))[:300]}")
