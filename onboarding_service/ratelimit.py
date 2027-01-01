"""
Limits for the onboarding service. Every endpoint here is a paid AI call, and until now a
signed-in account could call them without end (the main API's limits don't cover this service).

Counts are kept in Redis (shared with the main API); if Redis can't be reached they are kept
in this process's memory instead, so the limits still hold. LIMITS_DISABLED=1 turns them off.
"""
import os
import time

from fastapi import Depends, HTTPException

from onboarding_service.auth import current_user_id

_redis = None
_memory = {}


def _count(key, seconds):
    global _redis
    try:
        if _redis is None:
            import redis
            _redis = redis.Redis.from_url(os.environ.get('REDIS_URL') or 'redis://localhost:6379/0',
                                          socket_timeout=1, socket_connect_timeout=1)
        pipe = _redis.pipeline()
        pipe.incr(key)
        pipe.expire(key, seconds + 5)
        return int(pipe.execute()[0])
    except Exception:
        now = time.time()
        if len(_memory) > 5000:
            for k in [k for k, (_, until) in _memory.items() if until < now]:
                del _memory[k]
        n, until = _memory.get(key, (0, now + seconds + 5))
        _memory[key] = (n + 1, until)
        return n + 1


def allow(name, ident, limit, seconds):
    if os.environ.get('LIMITS_DISABLED', '') == '1':
        return True
    return _count(f'lim:onb_{name}:{ident}:{int(time.time() // seconds)}', seconds) <= limit


def limited(name, per_minute, per_day):
    """Use in place of current_user_id: the signed-in user's id, or 429 when over the limit."""
    def dependency(user_id: int = Depends(current_user_id)) -> int:
        if not allow(name + '_min', user_id, per_minute, 60) or not allow(name + '_day', user_id, per_day, 86400):
            raise HTTPException(status_code=429, detail="You're doing that too often. Please try again later.")
        return user_id
    return dependency


MAX_TEXT_CHARS = 30_000   # all the text of one request together (it is sent to the AI)


def check_size(*parts):
    total = 0
    stack = list(parts)
    while stack:
        p = stack.pop()
        if isinstance(p, str):
            total += len(p)
        elif isinstance(p, dict):
            stack.extend(p.keys())
            stack.extend(p.values())
        elif isinstance(p, (list, tuple)):
            stack.extend(p)
    if total > MAX_TEXT_CHARS:
        raise HTTPException(status_code=413, detail="That is too much text for one request.")
