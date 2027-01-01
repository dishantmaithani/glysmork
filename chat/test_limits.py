"""Tests for chat/limits.py: the limits that stop overload, copying, spam and password guessing."""
from unittest import mock

from asgiref.sync import async_to_sync
from django.contrib.auth.models import User
from django.core.cache import cache
from django.test import TestCase, TransactionTestCase
from rest_framework.test import APIClient

from chat import limits

GOOD_PASSWORD = 'Blue-Kettle-4821'


def member(name):
    return User.objects.create_user(name, f'{name}@example.com', GOOD_PASSWORD)


def signed_in(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


class ProfileCopyingTests(TestCase):
    def setUp(self):
        cache.clear()
        self.me, self.other = member('lim_me'), member('lim_other')

    def test_other_profiles_are_limited_but_my_own_is_not(self):
        client = signed_in(self.me)
        with mock.patch.dict(limits.RATES, {'profile_view': '3/min'}):
            for _ in range(3):
                self.assertEqual(client.get('/api/users/profile/lim_other/').status_code, 200)
            refused = client.get('/api/users/profile/lim_other/')
            self.assertEqual(refused.status_code, 429)
            self.assertEqual(refused.json()['code'], 'rate_limited')
            self.assertIn('too often', refused.json()['error'])
            for _ in range(6):
                self.assertEqual(client.get('/api/users/profile/lim_me/').status_code, 200)

    def test_each_member_has_their_own_count(self):
        with mock.patch.dict(limits.RATES, {'profile_view': '2/min'}):
            a = signed_in(self.me)
            for _ in range(2):
                a.get('/api/users/profile/lim_other/')
            self.assertEqual(a.get('/api/users/profile/lim_other/').status_code, 429)
            self.assertEqual(signed_in(self.other).get('/api/users/profile/lim_me/').status_code, 200)

    def test_emergency_switch_turns_limits_off(self):
        client = signed_in(self.me)
        with mock.patch.dict(limits.RATES, {'profile_view': '1/min'}), mock.patch.object(limits, 'DISABLED', True):
            for _ in range(5):
                self.assertEqual(client.get('/api/users/profile/lim_other/').status_code, 200)


class SignInTests(TestCase):
    def setUp(self):
        cache.clear()
        member('lim_login')

    def sign_in(self, password, ip='10.1.1.1', forwarded=None):
        extra = {'REMOTE_ADDR': ip}
        if forwarded:
            extra['HTTP_X_FORWARDED_FOR'] = forwarded
        return APIClient().post('/api/users/login/', {'username': 'lim_login', 'password': password},
                                format='json', **extra)

    def test_wrong_passwords_lock_the_account_for_that_address(self):
        for _ in range(limits.PAIR_TRIES):
            self.assertEqual(self.sign_in('wrong').status_code, 401)
        locked = self.sign_in(GOOD_PASSWORD)            # even the right password now waits
        self.assertEqual(locked.status_code, 429)
        self.assertEqual(locked.json()['code'], 'login_locked')
        # the real owner on another connection is not locked out by someone else's guesses
        self.assertEqual(self.sign_in(GOOD_PASSWORD, ip='10.2.2.2').status_code, 200)

    def test_a_good_sign_in_clears_earlier_mistakes(self):
        for _ in range(limits.PAIR_TRIES - 1):
            self.sign_in('wrong')
        self.assertEqual(self.sign_in(GOOD_PASSWORD).status_code, 200)
        for _ in range(limits.PAIR_TRIES - 1):
            self.assertEqual(self.sign_in('wrong').status_code, 401)

    def test_guessing_from_many_addresses_locks_the_name(self):
        for i in range(limits.NAME_TRIES):
            self.sign_in('wrong', ip=f'10.9.{i // 200}.{i % 200 + 1}')
        self.assertEqual(self.sign_in(GOOD_PASSWORD, ip='10.200.0.1').status_code, 429)

    def test_a_made_up_forwarded_header_does_not_dodge_the_address_limit(self):
        # nginx appends the real address last; the made-up first part used to count as a new visitor
        with mock.patch.dict(limits.RATES, {'login': '3/min'}):
            codes = [self.sign_in('wrong', forwarded=f'1.2.3.{i}, 203.0.113.9').status_code for i in range(5)]
        self.assertEqual(codes, [401, 401, 401, 429, 429])


class SignUpTests(TestCase):
    def setUp(self):
        cache.clear()

    def sign_up(self, name, password):
        return APIClient().post('/api/users/register/', {
            'username': name, 'email': f'{name}@example.com', 'password': password, 'gender': 'O', 'age': 25,
            'confirmed_adult': True, 'consent_ai_processing': True}, format='json')

    def test_weak_passwords_are_refused(self):
        for i, weak in enumerate(['1', 'abc', '12345678', 'password']):
            response = self.sign_up(f'lim_weak{i}', weak)
            self.assertEqual(response.status_code, 400, weak)
            self.assertFalse(User.objects.filter(username=f'lim_weak{i}').exists())

    def test_a_reasonable_password_is_accepted(self):
        self.assertEqual(self.sign_up('lim_strong', GOOD_PASSWORD).status_code, 201)

    def test_sign_ups_from_one_address_are_limited(self):
        with mock.patch.dict(limits.RATES, {'register': '2/min'}):
            codes = [self.sign_up(f'lim_many{i}', GOOD_PASSWORD).status_code for i in range(3)]
        self.assertEqual(codes, [201, 201, 429])


class AdminSignInTests(TestCase):
    def setUp(self):
        cache.clear()
        User.objects.create_superuser('lim_admin', 'lim_admin@example.com', GOOD_PASSWORD)

    def post(self, password, ip='10.3.3.3'):
        return self.client.post('/admin/login/', {'username': 'lim_admin', 'password': password,
                                                  'next': '/admin/'}, REMOTE_ADDR=ip)

    def test_admin_password_guessing_is_stopped(self):
        for _ in range(limits.PAIR_TRIES):
            self.assertEqual(self.post('wrong').status_code, 200)       # the form again
        self.assertEqual(self.post(GOOD_PASSWORD).status_code, 429)
        self.assertEqual(self.post(GOOD_PASSWORD, ip='10.4.4.4').status_code, 302)   # signed in

    def test_one_address_cannot_try_many_admin_names(self):
        for i in range(limits.AdminLoginLimit.ADDRESS_TRIES):
            self.client.post('/admin/login/', {'username': f'guess{i}', 'password': 'x'}, REMOTE_ADDR='10.5.5.5')
        self.assertEqual(self.post(GOOD_PASSWORD, ip='10.5.5.5').status_code, 429)


class SpamTests(TestCase):
    def setUp(self):
        cache.clear()
        self.me, self.other = member('lim_a'), member('lim_b')

    def test_notifications_never_reach_someone_who_blocked_you(self):
        from matchmaking.models import ChatNotification
        from users.models import Block
        Block.objects.create(blocker=self.other, blocked_user=self.me)
        response = signed_in(self.me).post('/api/matchmaking/notify/', {'receiver': 'lim_b', 'message': 'hi'}, format='json')
        self.assertEqual(response.status_code, 200)            # looks the same to the sender
        self.assertFalse(ChatNotification.objects.filter(receiver=self.other).exists())

    def test_notifications_are_limited(self):
        client = signed_in(self.me)
        with mock.patch.dict(limits.RATES, {'notify': '2/min'}):
            codes = [client.post('/api/matchmaking/notify/', {'receiver': 'lim_b'}, format='json').status_code
                     for _ in range(3)]
        self.assertEqual(codes, [200, 200, 429])

    def test_reports_per_day_are_limited(self):
        client = signed_in(self.me)
        with mock.patch.dict(limits.RATES, {'report_day': '2/day'}):
            codes = [client.post('/api/users/profile/lim_b/report/', {'reason': 'spam'}, format='json').status_code
                     for _ in range(3)]
        self.assertEqual(codes[2], 429)

    def test_first_messages_to_new_people_are_limited(self):
        client = signed_in(self.me)
        others = [member(f'lim_new{i}') for i in range(3)]
        with mock.patch.dict(limits.SOCKET_LIMITS, {'new_chat': (2, 86400)}):
            codes = []
            for o in others:
                room = 'direct_' + '_'.join(sorted(['lim_a', o.username]))
                codes.append(client.post(f'/api/room/{room}/messages/', {'text': 'hello'}, format='json').status_code)
            # a chat that already exists is not a "new" one
            again = client.post('/api/room/direct_lim_a_lim_new0/messages/', {'text': 'hello again'}, format='json')
        self.assertEqual(codes[2], 429)
        self.assertLess(codes[0], 300)
        self.assertLess(again.status_code, 300)

    def test_very_long_messages_are_refused(self):
        client = signed_in(self.me)
        response = client.post('/api/room/direct_lim_a_lim_b/messages/', {'text': 'x' * (limits.MAX_TEXT_CHARS + 1)}, format='json')
        self.assertEqual(response.status_code, 400)


class FakeSocket:
    def __init__(self, user):
        self.user, self.sent, self.closed = user, [], None

    async def send(self, text_data=None):
        self.sent.append(text_data)

    async def close(self, code=None):
        self.closed = code


class LiveSocketTests(TestCase):
    def setUp(self):
        cache.clear()
        self.me, self.other = member('lim_ws_a'), member('lim_ws_b')

    def test_flood_guard_allows_a_burst_then_refuses(self):
        bucket = limits.Bucket(burst=5, per_second=0)
        self.assertEqual([bucket.take() for _ in range(7)], [True] * 5 + [False] * 2)
        self.assertEqual(bucket.refused, 2)

    def test_huge_or_flooding_frames_are_dropped_and_the_flooder_is_disconnected(self):
        from room.consumers import _flooding
        socket = FakeSocket(self.me)
        self.assertFalse(async_to_sync(_flooding)(socket, '{"type":"ping"}'))
        self.assertTrue(async_to_sync(_flooding)(socket, 'x' * (limits.MAX_FRAME_CHARS + 1)))
        socket._flood = limits.Bucket(burst=1, per_second=0)
        socket._flood.take()
        for _ in range(501):
            self.assertTrue(async_to_sync(_flooding)(socket, '{}'))
        self.assertEqual(socket.closed, 4008)

    def test_long_or_rapid_chat_messages_are_refused_with_a_reason(self):
        from room.consumers import _message_refused
        socket = FakeSocket(self.me)
        self.assertFalse(async_to_sync(_message_refused)(socket, 'hello'))
        self.assertTrue(async_to_sync(_message_refused)(socket, 'x' * (limits.MAX_TEXT_CHARS + 1), 'c1'))
        self.assertIn('too long', socket.sent[-1])
        with mock.patch.dict(limits.SOCKET_LIMITS, {'message': (2, 60)}):
            cache.clear()
            results = [async_to_sync(_message_refused)(socket, 'hi') for _ in range(3)]
        self.assertEqual(results, [False, False, True])
        self.assertIn('too quickly', socket.sent[-1])

    def test_blocks_count_in_both_directions(self):
        from room.consumers import _blocked_pair
        from users.models import Block
        self.assertFalse(async_to_sync(_blocked_pair)(self.me.id, self.other.id))
        Block.objects.create(blocker=self.other, blocked_user=self.me)
        self.assertTrue(async_to_sync(_blocked_pair)(self.me.id, self.other.id))
        self.assertTrue(async_to_sync(_blocked_pair)(self.other.id, self.me.id))
        self.assertTrue(async_to_sync(_blocked_pair)(self.me.id, 'not-a-number'))


class OnboardingServiceLimitTests(TestCase):
    def test_limit_holds_even_without_redis(self):
        from onboarding_service import ratelimit
        with mock.patch.object(ratelimit, '_redis', None), \
                mock.patch.dict('os.environ', {'REDIS_URL': 'redis://127.0.0.1:1/0'}):
            ratelimit._memory.clear()
            results = [ratelimit.allow('test', 'u1', 3, 60) for _ in range(5)]
        self.assertEqual(results, [True, True, True, False, False])

    def test_too_much_text_is_refused(self):
        from fastapi import HTTPException
        from onboarding_service import ratelimit
        ratelimit.check_size({'a': ['short', {'b': 'text'}]})
        with self.assertRaises(HTTPException):
            ratelimit.check_size({'history': [{'content': 'x' * 20_000}, {'content': 'y' * 20_000}]})


class OpenStatsTests(TestCase):
    def test_open_stats_page_is_answered_from_a_copy(self):
        cache.clear()
        client = APIClient()
        first = client.get('/api/users/analytics/').json()
        member('lim_late')
        with self.assertNumQueries(0):
            second = client.get('/api/users/analytics/').json()
        self.assertEqual(first, second)


class LiveSocketEndToEndTests(TransactionTestCase):
    """The real notification socket: requests and calls respect blocks and limits."""

    def setUp(self):
        cache.clear()
        self.a, self.b = member('lim_e2e_a'), member('lim_e2e_b')

    async def connect(self, user):
        from channels.testing import WebsocketCommunicator
        from room.consumers import NotificationConsumer
        socket = WebsocketCommunicator(NotificationConsumer.as_asgi(), '/ws/notifications/')
        socket.scope['user'] = user
        connected, _ = await socket.connect()
        assert connected
        return socket

    async def until(self, socket, kind):
        for _ in range(10):
            message = await socket.receive_json_from(timeout=3)
            if message.get('type') == kind:
                return message
        raise AssertionError(f'no {kind} message arrived')

    def test_requests_and_calls_reach_people_but_not_those_who_blocked_you(self):
        from asgiref.sync import sync_to_async
        from users.models import Block

        async def run():
            a, b = await self.connect(self.a), await self.connect(self.b)
            await a.send_json_to({'type': 'send_chat_request', 'to_user_id': self.b.id})
            got = await self.until(b, 'chat_request_received')
            self.assertEqual(got['from_username'], 'lim_e2e_a')

            await sync_to_async(Block.objects.create)(blocker=self.b, blocked_user=self.a)
            await a.send_json_to({'type': 'send_chat_request', 'to_user_id': self.b.id})
            self.assertEqual((await self.until(a, 'chat_request_failed'))['reason'], 'User is offline')
            await a.send_json_to({'type': 'call_offer', 'to_user_id': self.b.id, 'sdp': 'x', 'mode': 'audio'})
            self.assertEqual((await self.until(a, 'call_failed'))['reason'], 'User is offline')
            await a.send_json_to({'type': 'initiate_call', 'target_user_id': self.b.id, 'room_id': 'r'})
            self.assertTrue(await b.receive_nothing(timeout=0.5))       # nothing reached the blocker
            await a.disconnect()
            await b.disconnect()
        async_to_sync(run)()

    def test_request_and_call_sprays_are_stopped(self):
        async def run():
            a, b = await self.connect(self.a), await self.connect(self.b)
            with mock.patch.dict(limits.SOCKET_LIMITS, {'chat_request': (2, 3600), 'call': (1, 3600)}):
                for _ in range(2):
                    await a.send_json_to({'type': 'send_chat_request', 'to_user_id': self.b.id})
                    await self.until(b, 'chat_request_received')
                await a.send_json_to({'type': 'send_chat_request', 'to_user_id': self.b.id})
                self.assertIn('Too many', (await self.until(a, 'chat_request_failed'))['reason'])
                await a.send_json_to({'type': 'call_offer', 'to_user_id': self.b.id, 'sdp': 'x', 'mode': 'audio'})
                await a.send_json_to({'type': 'call_offer', 'to_user_id': self.b.id, 'sdp': 'x', 'mode': 'audio'})
                self.assertIn('Too many', (await self.until(a, 'call_failed'))['reason'])
            await a.send_json_to({'type': 'send_chat_request', 'to_user_id': 'not-a-number'})   # ignored, no crash
            await a.send_json_to({'type': 'ping'})
            await a.disconnect()
            await b.disconnect()
        async_to_sync(run)()
