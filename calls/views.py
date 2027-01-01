import base64
import hashlib
import hmac
import os
import time

from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from chat.limits import limits as limited_by

STUN_SERVER = {'urls': 'stun:stun.l.google.com:19302'}
# How long a TURN login stays valid. coturn re-checks it whenever a relayed call refreshes
# its allocation, so it must outlast a long call; quotas in turnserver.conf limit misuse.
TURN_CREDENTIAL_TTL = 4 * 60 * 60


def turn_ice_servers(user_id, now=None):
    """
    ICE servers for one user's call, using coturn's "use-auth-secret" (TURN REST API) scheme:
    username = "<expiry unix time>:<user id>", password = base64(HMAC-SHA1(secret, username)).
    coturn checks the same HMAC, so no per-user accounts are stored and leaked logins expire.
    Without TURN_SECRET / TURN_URLS configured, only STUN is returned (direct connections only).
    """
    secret = os.environ.get('TURN_SECRET', '')
    urls = [u.strip() for u in os.environ.get('TURN_URLS', '').split(',') if u.strip()]
    servers = [STUN_SERVER]
    if not secret or not urls:
        return servers, None

    expiry = int(now if now is not None else time.time()) + TURN_CREDENTIAL_TTL
    username = f'{expiry}:{user_id}'
    digest = hmac.new(secret.encode(), username.encode(), hashlib.sha1).digest()
    servers.append({
        'urls': urls,
        'username': username,
        'credential': base64.b64encode(digest).decode(),
    })
    return servers, expiry


class IceServersView(APIView):
    """GET /api/calls/ice-servers/ -> {"ice_servers": [...], "expires_at": <unix time or null>, "force_relay": bool}"""
    permission_classes = [IsAuthenticated]
    throttle_classes = limited_by('ice_hour')   # each answer is a 4-hour login to the call relay

    def get(self, request):
        servers, expiry = turn_ice_servers(request.user.id)
        # TURN_FORCE_RELAY=1 sends every call through our relay so neither person's device
        # learns the other's IP address (location privacy). Turn it on only after the AWS
        # firewall allows UDP/TCP 3478 and UDP 49152-49352, or calls will fail to connect.
        force_relay = os.environ.get('TURN_FORCE_RELAY', '') == '1' and expiry is not None
        return Response({'ice_servers': servers, 'expires_at': expiry, 'force_relay': force_relay})
