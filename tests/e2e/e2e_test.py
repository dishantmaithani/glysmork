"""
End-to-end test against a LOCAL Glysmork backend (http://127.0.0.1:8000 only):
signs up fake accounts through the real signup API, fills their profiles through the
real onboarding API, then runs Smart Searches and a Persona Match through the real
search API, as the website does.
"""
import json, secrets, sys, urllib.request

import os
API = os.environ.get('GLYSMORK_E2E_API', 'http://127.0.0.1:8000').rstrip('/') + '/api'
assert API.startswith('http://127.0.0.1'), 'local test only'
RUN = secrets.token_hex(3)          # keeps usernames unique between runs

def call(path, body=None, token=None):
    req = urllib.request.Request(API + path, data=json.dumps(body or {}).encode(),
                                 headers={'Content-Type': 'application/json'}, method='POST')
    if token:
        req.add_header('Authorization', f'Bearer {token}')
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.status, json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b'{}')

def signup(name):
    import re, time
    username = f"test_{name}_{RUN}"
    while True:
        code, data = call('/users/register/', {
            'username': username, 'email': f'{username}@example.test',
            'password': secrets.token_urlsafe(12), 'gender': 'O', 'age': 25})
        if code != 429:
            break
        wait = int((re.findall(r'(\d+) second', str(data)) or ['30'])[0]) + 1
        print(f"  (signup rate limit hit, waiting {wait}s)")
        time.sleep(wait)
    assert code == 201, (code, data)
    return username, data['access']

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

QUERIES = [
    ("someone who plays chess",                           {"arjun", "ananya"}, set()),
    ("I need a Python developer who knows system design", {"rohan"}, set()),
    ("a designer to build my app with",                   {"priya"}, set()),
    ("someone into cooking but not baking",               {"kabir"}, {"sana"}),
    ("marathon runner",                                   {"vikram"}, set()),
    ("machine learning researcher",                       {"ananya"}, set()),
    ("someone who makes music",                           {"farhan"}, set()),
    ("loves trekking in the mountains",                   {"aditi"}, set()),
    ("angel investor interested in fintech",              {"kiran"}, set()),
    ("a poet",                                            {"zoya"}, set()),
    ("web developer but not java",                        {"tanvi"}, set()),
    ("investor but not crypto",                           {"kiran"}, {"omar"}),
    ("a chef who doesn't bake",                           {"kabir"}, {"sana"}),
]

def main():
    tokens, name_of = {}, {}
    print("Signing up and onboarding fake accounts...")
    for name, ints, exp in PEOPLE:
        username, tok = signup(name)
        code, data = call('/users/onboarding/analyze/', {
            'answers': {'q1': f"I'm into {', '.join(ints)}.", 'q2': f"I work on {', '.join(exp)}."},
            'interests': ints, 'expertise': exp}, tok)
        assert code == 200, (name, code, data)
        tokens[name] = tok; name_of[username] = name
    print(f"  {len(PEOPLE)} accounts created and onboarded\n")

    def everyone_online():
        for tok in tokens.values():
            call('/users/heartbeat/', {}, tok)

    passed = 0; problems = []
    _, tok = signup("searcher")
    for i, (q, want, forbid) in enumerate(QUERIES):
        everyone_online()
        code, data = call('/matchmaking/join/', {'intent': q, 'use_onboarding_data': True}, tok)
        results = data.get('results', []) if code == 200 else []
        names = [name_of.get(r['username'], r['username']) for r in results]
        top = ', '.join(f"{name_of.get(r['username'], r['username'])} {r['score']}%" for r in results[:4])
        ok = want <= set(names[:3]) and not (forbid & set(names))
        passed += ok
        if not ok:
            problems.append(q)
        print(f"[{'PASS' if ok else 'MISS'}] \"{q}\" -> {data.get('status')}: {top or data.get('message', '')}")
        if results:
            print(f"        reason shown for #1: {results[0]['reason']}")

    # Persona Match: someone who likes chess + astronomy should be matched with Ananya
    everyone_online()
    username, tok = signup("persona")
    call('/users/onboarding/analyze/', {'answers': {'q1': 'x'}, 'interests': ['chess', 'astronomy', 'stargazing'],
                                        'expertise': ['data science']}, tok)
    code, data = call('/matchmaking/join/', {'intent': 'Persona Match'}, tok)
    res = data.get('results', [])
    top = ', '.join(f"{name_of.get(r['username'], r['username'])} {r['score']}%" for r in res[:3])
    pm_ok = bool(res) and name_of.get(res[0]['username']) == 'ananya'
    print(f"[{'PASS' if pm_ok else 'MISS'}] Persona Match (chess + astronomy) -> {top}")

    print(f"\nSmart Search: {passed}/{len(QUERIES)} passed. Persona Match: {'pass' if pm_ok else 'miss'}.")
    if problems:
        print("Missed:", problems)

if __name__ == '__main__':
    main()
