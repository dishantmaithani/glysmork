"""
Full feature check of the Glysmork backend: accounts, profile, friends, live connection,
messages, voice/video call signalling and notifications.

Runs against a LOCAL, throwaway copy of the app (tests/e2e/run_on_server.sh starts one on
127.0.0.1:8010 with its own temporary database), never against the live site.

    GLYSMORK_E2E_API=http://127.0.0.1:8010 python tests/e2e/full_check.py
"""
import asyncio, json, os, secrets, uuid, urllib.request, urllib.error

BASE = os.environ.get('GLYSMORK_E2E_API', 'http://127.0.0.1:8000').rstrip('/')
assert BASE.startswith('http://127.0.0.1'), 'local test copy only'
WS = BASE.replace('http://', 'ws://')
RUN = secrets.token_hex(3)
results = []


def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {name}" + (f"  ({detail})" if detail else ''))


def call(method, path, body=None, token=None):
    req = urllib.request.Request(BASE + path, method=method,
                                 data=None if body is None else json.dumps(body).encode(),
                                 headers={'Content-Type': 'application/json'})
    if token:
        req.add_header('Authorization', f'Bearer {token}')
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, {'raw': raw[:200].decode(errors='replace')}


def new_user(tag):
    u = f'qa_{tag}_{RUN}'
    pw = secrets.token_urlsafe(14)   # throwaway test password, local test copy only
    code, data = call('POST', '/api/users/register/', {'username': u, 'email': f'{u}@example.test',
                                                       'password': pw, 'gender': 'O', 'age': 25})
    return u, pw, code, data


async def recv_until(ws, wanted, timeout=8):
    """Read messages until one has type in `wanted`."""
    end = asyncio.get_event_loop().time() + timeout
    while True:
        left = end - asyncio.get_event_loop().time()
        if left <= 0:
            return None
        try:
            msg = json.loads(await asyncio.wait_for(ws.recv(), left))
        except asyncio.TimeoutError:
            return None
        if msg.get('type') in wanted:
            return msg


async def realtime(a, b):
    import websockets
    async with websockets.connect(f"{WS}/ws/notifications/?token={a['token']}") as wa, \
               websockets.connect(f"{WS}/ws/notifications/?token={b['token']}") as wb:
        check('Live connection opens for both users (notifications socket)', True)
        for w in (wa, wb):
            await w.send(json.dumps({'type': 'ping'}))
        await asyncio.sleep(1)

        # anonymous socket must be refused
        try:
            async with websockets.connect(f"{WS}/ws/notifications/") as anon:
                await asyncio.wait_for(anon.recv(), 3)
                refused = False
        except Exception:
            refused = True
        check('Live connection refuses visitors who are not logged in', refused)

        # ---- direct message ----
        room = 'direct_' + '_'.join(sorted([a['username'], b['username']]))
        text = f'Hello from {a["username"]} ({RUN})'
        await wa.send(json.dumps({'type': 'friend_message', 'conversation_id': room, 'text': text}))
        got = await recv_until(wb, {'friend_message'})
        check('Message is delivered instantly to the other person', got and text in json.dumps(got),
              (got or {}).get('type', 'nothing received'))

        # ---- video call ----
        call_id = str(uuid.uuid4())
        await wa.send(json.dumps({'type': 'call_offer', 'to_user_id': b['id'], 'call_id': call_id,
                                  'sdp': {'type': 'offer', 'sdp': 'v=0 test-offer'}, 'mode': 'video'}))
        ring = await recv_until(wb, {'incoming_call'})
        check('Video call: the other person gets the incoming-call ring', ring is not None,
              f"mode={(ring or {}).get('mode')}")
        cid = (ring or {}).get('call_id', call_id)
        await wb.send(json.dumps({'type': 'call_answer', 'call_id': cid,
                                  'sdp_answer': {'type': 'answer', 'sdp': 'v=0 test-answer'}}))
        ans = await recv_until(wa, {'call_answered'})
        check('Video call: caller is told the call was answered', ans is not None)
        await wa.send(json.dumps({'type': 'ice_candidate', 'call_id': cid, 'to_user_id': b['id'],
                                  'candidate': {'candidate': 'candidate:1 1 udp 1 1.2.3.4 9 typ host',
                                                'sdpMid': '0', 'sdpMLineIndex': 0}}))
        ice = await recv_until(wb, {'ice_candidate', 'ice_candidate_forward'})
        check('Video call: connection details (ICE) are passed between both sides', ice is not None)
        await wa.send(json.dumps({'type': 'call_end', 'call_id': cid}))
        ended = await recv_until(wb, {'call_ended', 'call_ended_signal', 'call_end'})
        check('Video call: hanging up ends the call for the other person', ended is not None,
              (ended or {}).get('type', 'nothing received'))

        # ---- voice call + decline ----
        await asyncio.sleep(1)
        call_id2 = str(uuid.uuid4())
        await wb.send(json.dumps({'type': 'call_offer', 'to_user_id': a['id'], 'call_id': call_id2,
                                  'sdp': {'type': 'offer', 'sdp': 'v=0 audio-offer'}, 'mode': 'audio'}))
        ring2 = await recv_until(wa, {'incoming_call'})
        check('Voice call: the other person gets the incoming-call ring', ring2 is not None,
              f"mode={(ring2 or {}).get('mode')}")
        await wa.send(json.dumps({'type': 'call_decline', 'call_id': (ring2 or {}).get('call_id', call_id2)}))
        dec = await recv_until(wb, {'call_declined', 'call_declined_signal', 'call_failed'})
        check('Voice call: declining tells the caller', dec is not None, (dec or {}).get('type', 'nothing received'))
        return room, text


def main():
    print(f'Testing {BASE}\n')
    users = []
    for tag in ('asha', 'ravi'):
        u, pw, code, data = new_user(tag)
        check(f'Sign up works ({tag})', code == 201 and data.get('access'), f'HTTP {code}')
        users.append({'username': u, 'password': pw, 'token': data.get('access')})
    a, b = users

    code, data = call('POST', '/api/users/login/', {'username': a['username'], 'password': a['password']})
    check('Log in with username and password works', code == 200 and data.get('access'), f'HTTP {code}')
    code, _ = call('POST', '/api/users/login/', {'username': a['username'], 'password': 'wrong-password'})
    check('Log in with a wrong password is refused', code in (400, 401), f'HTTP {code}')

    code, prof = call('GET', '/api/users/profile/', token=a['token'])
    check('Own profile loads', code == 200, f'HTTP {code}')
    code, _ = call('GET', f"/api/users/profile/{b['username']}/", token=a['token'])
    check("Someone else's public profile loads", code == 200, f'HTTP {code}')

    code, data = call('POST', '/api/users/onboarding/analyze/', {
        'answers': {'q1': 'I love chess, startups and Python.', 'q2': 'I build backend systems.'},
        'interests': ['chess', 'startups'], 'expertise': ['Python']}, token=a['token'])
    check('Onboarding quiz is saved and analysed by the AI', code == 200, f'HTTP {code}')

    code, _ = call('POST', '/api/matchmaking/friends/', {'action': 'request', 'target_username': b['username']}, token=a['token'])
    check('Send a friend (connect) request', code in (200, 201), f'HTTP {code}')
    code, _ = call('POST', '/api/matchmaking/friends/', {'action': 'accept', 'target_username': a['username']}, token=b['token'])
    check('Accept a friend request', code in (200, 201), f'HTTP {code}')
    code, flist = call('GET', '/api/matchmaking/friends/', token=a['token'])
    check('Friends list loads and includes the new friend', code == 200 and b['username'] in json.dumps(flist), f'HTTP {code}')

    # user ids for the sockets
    for u in users:
        code, prof = call('GET', f"/api/users/profile/{u['username']}/", token=u['token'])
        u['id'] = ((prof.get('user') if isinstance(prof.get('user'), dict) else {}) or {}).get('id') or prof.get('user_id') or prof.get('id')
    if not all(u.get('id') for u in users):
        check('Read user ids for the live tests', False, 'could not find ids in profile response')
        return summary()

    try:
        room, text = asyncio.run(realtime(a, b))
    except Exception as e:
        check('Live connection (websocket) works', False, repr(e)[:120])
        return summary()

    code, msgs = call('GET', f'/api/room/{room}/messages/', token=b['token'])
    check('Message history shows the sent message', code == 200 and text in json.dumps(msgs), f'HTTP {code}')
    code, conv = call('GET', '/api/room/conversations/', token=b['token'])
    check('Conversation list loads', code == 200, f'HTTP {code}')
    code, notes = call('GET', '/api/matchmaking/notifications/', token=b['token'])
    check('Notifications list loads', code == 200, f'HTTP {code}')
    code, _ = call('GET', '/api/users/online-count/', token=a['token'])
    check('Online-users count loads', code == 200, f'HTTP {code}')
    code, _ = call('POST', '/api/matchmaking/join/', {'intent': 'someone who plays chess', 'use_onboarding_data': True}, token=b['token'])
    check('Smart Search answers', code == 200, f'HTTP {code}')
    return summary()


def summary():
    passed = sum(ok for _, ok, _ in results)
    print(f'\nRESULT: {passed}/{len(results)} checks passed')
    for name, ok, detail in results:
        if not ok:
            print(f'  FAILED: {name} {detail}')


if __name__ == '__main__':
    main()
