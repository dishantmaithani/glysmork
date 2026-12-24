import base64
import hashlib
import hmac
from unittest import mock

from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework.test import APIClient

from .views import TURN_CREDENTIAL_TTL, turn_ice_servers


class IceServersTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user('alice', password='pw-123456')
        self.client = APIClient()

    def test_requires_login(self):
        self.assertEqual(self.client.get('/api/calls/ice-servers/').status_code, 401)

    @mock.patch.dict('os.environ', {'TURN_SECRET': '', 'TURN_URLS': ''})
    def test_stun_only_when_turn_not_configured(self):
        self.client.force_authenticate(self.user)
        data = self.client.get('/api/calls/ice-servers/').json()
        self.assertEqual(len(data['ice_servers']), 1)
        self.assertIsNone(data['expires_at'])

    @mock.patch.dict('os.environ', {
        'TURN_SECRET': 's3cret',
        'TURN_URLS': 'turn:api.glysmork.com:3478?transport=udp, turn:api.glysmork.com:3478?transport=tcp',
    })
    def test_turn_credentials_match_coturn_rest_scheme(self):
        servers, expiry = turn_ice_servers(self.user.id, now=1_000_000)
        self.assertEqual(expiry, 1_000_000 + TURN_CREDENTIAL_TTL)
        turn = servers[1]
        self.assertEqual(turn['username'], f'{expiry}:{self.user.id}')
        expected = base64.b64encode(
            hmac.new(b's3cret', turn['username'].encode(), hashlib.sha1).digest()).decode()
        self.assertEqual(turn['credential'], expected)
        self.assertEqual(turn['urls'], [
            'turn:api.glysmork.com:3478?transport=udp',
            'turn:api.glysmork.com:3478?transport=tcp',
        ])

    @mock.patch.dict('os.environ', {'TURN_SECRET': 's3cret', 'TURN_URLS': 'turn:x:3478', 'TURN_FORCE_RELAY': ''})
    def test_relay_not_forced_by_default(self):
        self.client.force_authenticate(self.user)
        self.assertFalse(self.client.get('/api/calls/ice-servers/').json()['force_relay'])

    @mock.patch.dict('os.environ', {'TURN_SECRET': 's3cret', 'TURN_URLS': 'turn:x:3478', 'TURN_FORCE_RELAY': '1'})
    def test_relay_forced_when_switched_on(self):
        self.client.force_authenticate(self.user)
        self.assertTrue(self.client.get('/api/calls/ice-servers/').json()['force_relay'])

    @mock.patch.dict('os.environ', {'TURN_SECRET': '', 'TURN_URLS': '', 'TURN_FORCE_RELAY': '1'})
    def test_never_forced_without_a_relay(self):
        self.client.force_authenticate(self.user)
        self.assertFalse(self.client.get('/api/calls/ice-servers/').json()['force_relay'])
