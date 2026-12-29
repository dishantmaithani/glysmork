import json

from django.contrib.auth.models import User
from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from room.consumers import _cache_append_message, delete_session_chat, session_messages_key
from room.models import Room


class RouletteChatDeletionTests(TestCase):
    """Roulette (session_) chats are temporary: messages are deleted once the chat ends."""

    def setUp(self):
        cache.clear()
        self.a = User.objects.create_user('a', 'a@example.test', 'x' * 12)
        self.b = User.objects.create_user('b', 'b@example.test', 'x' * 12)
        self.room_name = 'session_abc123'
        self.room = Room.objects.create(name=self.room_name, chat_type='session')
        self.room.users.add(self.a, self.b)
        _cache_append_message(self.room_name, {'id': 'm1', 'sender': 'a', 'text': 'hi', 'client_id': 'c1'})
        _cache_append_message(self.room_name, {'id': 'm2', 'sender': 'b', 'text': 'hello', 'client_id': 'c2'})
        cache.set('session:abc123:calls', json.dumps([{'mode': 'video'}]), timeout=86400)
        self.client = APIClient()
        self.client.force_authenticate(self.a)

    def _stored(self):
        return json.loads(cache.get(session_messages_key(self.room_name)) or '[]')

    def test_delete_removes_messages_and_calls_but_remembers_there_were_messages(self):
        self.assertEqual(len(self._stored()), 2)
        delete_session_chat(self.room_name)
        self.assertEqual(self._stored(), [])
        self.assertIsNone(cache.get('session:abc123:calls'))
        # kept so the trust score can still count a real conversation
        self.assertTrue(cache.get('session:abc123:had_messages'))

    def test_ending_the_chat_deletes_its_messages(self):
        res = self.client.post(f'/api/room/{self.room_name}/close/')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(self._stored(), [])
        res = self.client.get(f'/api/room/{self.room_name}/messages/')
        self.assertEqual(res.status_code, 200)
        body = res.json()
        msgs = body.get('results', body.get('messages', [])) if isinstance(body, dict) else body
        self.assertEqual(len(msgs), 0, body)

    def test_no_new_messages_stored_after_the_chat_ended(self):
        self.client.post(f'/api/room/{self.room_name}/close/')
        res = self.client.post(f'/api/room/{self.room_name}/messages/', {'text': 'late'}, format='json')
        self.assertEqual(res.status_code, 410)
        self.assertEqual(self._stored(), [])

    def test_friend_chats_are_not_touched(self):
        friend = Room.objects.create(name='direct_1_2')
        friend.users.add(self.a, self.b)
        res = self.client.post('/api/room/direct_1_2/close/')
        self.assertEqual(res.status_code, 200)
        # the Roulette chat between the same people is untouched by closing another room
        self.assertEqual(len(self._stored()), 2)


class LiveConnectionTimeoutTests(TestCase):
    def test_redis_read_timeout_is_longer_than_the_wait_for_messages(self):
        from channels_redis.core import RedisChannelLayer
        from django.conf import settings
        layer = settings.CHANNEL_LAYERS['default']
        if 'redis' not in layer['BACKEND']:
            self.skipTest('no Redis here')
        for host in layer['CONFIG']['hosts']:
            self.assertGreater(host['socket_timeout'], RedisChannelLayer.brpop_timeout)
