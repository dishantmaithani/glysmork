"""
Limits that stop one person (or one script) from overloading the site, copying every
profile, running up the AI and call-relay bills, spamming members, or guessing passwords.

Counts live in the shared cache (Redis on the server), so both API workers agree.
Emergency switch: set LIMITS_DISABLED=1 in .env and restart to turn every limit in this
file off at once. Any single limit can be changed the same way, e.g. LIMIT_PROFILE_VIEW_DAY=2000/day.
"""
import os
import time

from django.core.cache import cache
from django.http import HttpResponse
from rest_framework.throttling import AnonRateThrottle, BaseThrottle, UserRateThrottle

DISABLED = os.environ.get('LIMITS_DISABLED', '') == '1'

# "how many / per what". Logged-out limits are counted per internet address. A whole campus
# or mobile network can share one address, so those are generous on purpose; password
# guessing is stopped per account name instead (see login_blocked below).
RATES = {
    # logged-out visitors (per address)
    'login': '30/min',
    'register': '20/min',
    'register_hour': '200/hour',
    # members (per account)
    'profile_view': '60/min',           # opening other people's profiles
    'profile_view_hour': '200/hour',
    'profile_view_day': '800/day',
    'search_burst': '90/min',           # the daily search quota lives in users/quota.py
    'report_day': '10/day',
    'block_day': '100/day',
    'friend': '30/min',
    'friend_day': '150/day',
    'notify': '20/min',
    'notify_day': '300/day',
    'ai_bot': '6/min',                  # each use is a paid AI call
    'ai_bot_day': '40/day',
    'ai_analysis_day': '10/day',
    'upload_hour': '10/hour',
    'upload_day': '30/day',
    'export_day': '5/day',
    'transcript_hour': '20/hour',
    'ice_hour': '300/hour',             # call-relay logins
    'order_hour': '10/hour',
}


def rate_for(scope):
    return os.environ.get('LIMIT_' + scope.upper()) or RATES[scope]


def _parse(rate):
    number, period = rate.split('/')
    return int(number), {'s': 1, 'm': 60, 'h': 3600, 'd': 86400}[period.strip()[0]]


class Limit(BaseThrottle):
    """One named limit. Members are counted per account, logged-out visitors per address.
    Counted with one atomic counter per time window, so many requests at the same instant
    can't slip past it (the stock throttle reads, then writes, and lets some through)."""
    scope = None

    def allow_request(self, request, view):
        if DISABLED:
            return True
        limit, seconds = _parse(rate_for(self.scope))
        user = getattr(request, 'user', None)
        who = f'u{user.pk}' if user is not None and user.is_authenticated else self.get_ident(request)
        if count('api_' + self.scope, who, seconds) <= limit:
            return True
        self._wait = seconds - (time.time() % seconds)
        return False

    def wait(self):
        return getattr(self, '_wait', None)


_classes = {}


def limits(*scopes):
    """throttle_classes for a view: the site-wide defaults plus the named limits."""
    for s in scopes:
        _parse(rate_for(s))  # a typo in a name or rate fails at start-up, not on a member's request
        if s not in _classes:
            _classes[s] = type(f'Limit_{s}', (Limit,), {'scope': s})
    return [AnonRateThrottle, UserRateThrottle] + [_classes[s] for s in scopes]


def _wait_words(seconds):
    seconds = max(1, int(seconds or 0))
    if seconds < 90:
        return 'a minute'
    if seconds < 3600:
        return f'{round(seconds / 60)} minutes'
    hours = round(seconds / 3600)
    return 'an hour' if hours <= 1 else f'{hours} hours'


def exception_handler(exc, context):
    """Say 'too often, try again in N minutes' in the shape the website already shows."""
    from rest_framework.exceptions import Throttled
    from rest_framework.views import exception_handler as default_handler
    response = default_handler(exc, context)
    if isinstance(exc, Throttled) and response is not None:
        wait = int(exc.wait or 0)
        response.data = {
            'error': f"You're doing that too often. Please try again in {_wait_words(wait)}.",
            'detail': f"Too many requests. Try again in {_wait_words(wait)}.",
            'code': 'rate_limited',
            'retry_after': wait,
        }
    return response


# ---- simple counters for places that are not API views (live sockets, sign-in) ------------

def _key(name, ident, seconds):
    return f'lim:{name}:{ident}:{int(time.time() // seconds)}'


def used(name, ident, seconds):
    try:
        return int(cache.get(_key(name, ident, seconds)) or 0)
    except Exception:
        return 0


def count(name, ident, seconds):
    """Add one use and return the total in this time window."""
    key = _key(name, ident, seconds)
    try:
        cache.add(key, 0, seconds + 5)
        return cache.incr(key)
    except Exception:
        return 0  # never block people because the cache is down


def allow(name, ident, limit, seconds):
    """Count one use; False once more than `limit` happened within `seconds`."""
    if DISABLED:
        return True
    return count(name, ident, seconds) <= limit


def clear(name, ident, seconds):
    try:
        cache.delete(_key(name, ident, seconds))
    except Exception:
        pass


# ---- password guessing ---------------------------------------------------------------------
# 8 wrong passwords for one account from one address locks that pair for up to 15 minutes;
# 40 wrong passwords for one account from anywhere locks the account name for up to an hour.
# (Signing in with Google is not affected.)

PAIR_TRIES, PAIR_SECONDS = 8, 15 * 60
NAME_TRIES, NAME_SECONDS = 40, 60 * 60
LOCKED_MESSAGE = 'Too many wrong passwords. Please wait 15 minutes and try again.'


def client_ip(request):
    # uvicorn runs with --proxy-headers, so this is the visitor's address as nginx saw it
    return (getattr(request, 'META', {}) or {}).get('REMOTE_ADDR') or 'unknown'


def _name(username):
    return str(username or '').strip().lower()[:150]


def login_blocked(username, ip):
    if DISABLED:
        return False
    name = _name(username)
    return (used('login_fail', f'{name}|{ip}', PAIR_SECONDS) >= PAIR_TRIES
            or used('login_fail_name', name, NAME_SECONDS) >= NAME_TRIES)


def login_failed(username, ip):
    name = _name(username)
    count('login_fail', f'{name}|{ip}', PAIR_SECONDS)
    count('login_fail_name', name, NAME_SECONDS)


def login_succeeded(username, ip):
    clear('login_fail', f'{_name(username)}|{ip}', PAIR_SECONDS)


class AdminLoginLimit:
    """The Django admin sign-in page had no limit on password guesses at all."""
    ADDRESS_TRIES, ADDRESS_SECONDS = 20, 60 * 60   # wrong admin passwords from one address

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.method != 'POST' or not request.path.startswith('/admin/login'):
            return self.get_response(request)
        username, ip = request.POST.get('username'), client_ip(request)
        if not DISABLED and (login_blocked(username, ip)
                             or used('admin_fail_ip', ip, self.ADDRESS_SECONDS) >= self.ADDRESS_TRIES):
            return HttpResponse(LOCKED_MESSAGE, status=429, content_type='text/plain')
        response = self.get_response(request)
        if response.status_code == 200:          # the form came back: wrong name or password
            login_failed(username, ip)
            count('admin_fail_ip', ip, self.ADDRESS_SECONDS)
        elif response.status_code in (301, 302):  # signed in
            login_succeeded(username, ip)
        return response


# ---- live sockets ---------------------------------------------------------------------------

MAX_FRAME_CHARS = 64_000      # one live message (a call offer is a few thousand characters)
MAX_TEXT_CHARS = 4_000        # one chat message
TOO_LONG = f'That message is too long (the limit is {MAX_TEXT_CHARS:,} characters).'
TOO_FAST = 'You are sending messages too quickly. Please wait a moment.'


class Bucket:
    """Flood guard for one live connection: `burst` messages at once, then `per_second`."""
    __slots__ = ('tokens', 'burst', 'rate', 'at', 'refused')

    def __init__(self, burst=200, per_second=30):
        self.tokens, self.burst, self.rate = float(burst), float(burst), float(per_second)
        self.at, self.refused = time.monotonic(), 0

    def take(self):
        if DISABLED:
            return True
        now = time.monotonic()
        self.tokens = min(self.burst, self.tokens + (now - self.at) * self.rate)
        self.at = now
        if self.tokens >= 1:
            self.tokens -= 1
            return True
        self.refused += 1
        return False


# per member, across all their connections: (how many, in how many seconds)
SOCKET_LIMITS = {
    'message': (90, 60),          # chat messages a minute
    'chat_request': (60, 3600),   # new chat requests an hour
    'call': (60, 3600),           # calls started an hour
    'new_chat': (60, 86400),      # first messages to new people a day
}


def socket_allow(kind, user_id):
    limit, seconds = SOCKET_LIMITS[kind]
    return allow('ws_' + kind, user_id, limit, seconds)
