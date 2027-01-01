import datetime
from unittest import mock
from zoneinfo import ZoneInfo

from django.contrib.auth.models import User
from django.test import TestCase

from users import quota
from users.models import Profile

IST = ZoneInfo('Asia/Kolkata')


class RouletteQuotaTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user('ravi', password='pw-123456')
        self.profile, _ = Profile.objects.get_or_create(user=self.user)

    def test_free_users_get_50_roulette_matches_a_day(self):
        for _ in range(50):
            self.assertTrue(quota.consume(self.profile, 'roulette'))
        self.assertFalse(quota.consume(self.profile, 'roulette'))
        self.assertEqual(quota.summary(self.profile)['roulette']['remaining'], 0)

    def test_paid_plans_stay_unlimited(self):
        self.profile.subscription_tier = 'monthly'
        self.profile.save()
        for _ in range(60):
            self.assertTrue(quota.consume(self.profile, 'roulette'))
        self.assertIsNone(quota.summary(self.profile)['roulette']['limit'])

    def test_counter_refreshes_at_midnight_india_time(self):
        late_evening = datetime.datetime(2026, 12, 19, 23, 50, tzinfo=IST)
        after_midnight = datetime.datetime(2026, 12, 20, 0, 5, tzinfo=IST)
        self.profile.last_quota_reset_date = late_evening.date()   # (default is the real today)
        self.profile.save()
        with mock.patch('django.utils.timezone.now', return_value=late_evening):
            for _ in range(50):
                quota.consume(self.profile, 'roulette')
            self.assertFalse(quota.consume(self.profile, 'roulette'))
        # 00:05 IST is still 18:35 UTC on the 19th: a UTC reset would not have happened yet
        with mock.patch('django.utils.timezone.now', return_value=after_midnight):
            self.assertTrue(quota.consume(self.profile, 'roulette'))
            self.assertEqual(quota.summary(self.profile)['roulette']['used'], 1)
            self.assertTrue(quota.summary(self.profile)['resets_at'].startswith('2026-12-21T00:00:00+05:30'))


class LegalComplianceTests(TestCase):
    """18+ check, consent record, delete-account, and blocking (added for legal compliance)."""

    def setUp(self):
        from rest_framework.test import APIClient
        self.client_api = APIClient()

    def _register(self, **overrides):
        data = {
            'username': 'asha', 'email': 'asha@example.com', 'password': 'pw-12345678',
            'gender': 'F', 'age': 25, 'confirmed_adult': True, 'consent_ai_processing': True,
        }
        data.update(overrides)
        return self.client_api.post('/api/users/register/', data, format='json')

    def test_under_18_is_refused(self):
        self.assertEqual(self._register(age=16).status_code, 400)
        self.assertFalse(User.objects.filter(username='asha').exists())

    def test_missing_age_is_refused_not_assumed_18(self):
        data_missing = self._register(age=None)
        self.assertEqual(data_missing.status_code, 400)

    def test_adult_confirmation_and_ai_consent_required(self):
        self.assertEqual(self._register(confirmed_adult=False).status_code, 400)
        self.assertEqual(self._register(consent_ai_processing=False).status_code, 400)

    def test_signup_records_consent(self):
        self.assertIn(self._register().status_code, (200, 201))
        p = Profile.objects.get(user__username='asha')
        self.assertTrue(p.consent_ai_processing)
        self.assertIsNotNone(p.consent_given_at)
        self.assertTrue(p.consent_version)

    def test_profile_age_cannot_be_set_under_18(self):
        u = User.objects.create_user('meera', password='pw-12345678')
        self.client_api.force_authenticate(u)
        r = self.client_api.patch('/api/users/profile/', {'age': 15}, format='json')
        self.assertEqual(r.status_code, 400)

    def test_delete_account_anonymises_and_closes_login(self):
        u = User.objects.create_user('kiran', email='k@example.com', password='pw-12345678')
        p, _ = Profile.objects.get_or_create(user=u)
        p.bio = 'hello'; p.self_reported_traits = {'a': 1}; p.save()
        self.client_api.force_authenticate(u)
        self.assertEqual(self.client_api.post('/api/users/account/delete/', {'confirm': 'wrong'}, format='json').status_code, 400)
        self.assertEqual(self.client_api.post('/api/users/account/delete/', {'confirm': 'kiran'}, format='json').status_code, 200)
        u.refresh_from_db(); p.refresh_from_db()
        self.assertFalse(u.is_active)
        self.assertEqual(u.email, '')
        self.assertTrue(u.username.startswith('deleted_'))
        self.assertFalse(u.has_usable_password())
        self.assertEqual(p.bio, '')
        self.assertEqual(p.self_reported_traits, {})
        self.assertFalse(p.consent_ai_processing)

    def test_block_works_and_closes_direct_chat(self):
        from room.access import user_can_access_room
        a = User.objects.create_user('aman', password='pw-12345678')
        b = User.objects.create_user('bela', password='pw-12345678')
        Profile.objects.get_or_create(user=a); Profile.objects.get_or_create(user=b)
        room = 'direct_aman_bela'
        self.assertTrue(user_can_access_room(a, room))
        self.client_api.force_authenticate(a)
        r = self.client_api.post('/api/users/profile/bela/block/', {}, format='json')
        self.assertEqual(r.status_code, 201)  # used to crash: Block had no `reason` field
        self.assertFalse(user_can_access_room(a, room))
        self.assertFalse(user_can_access_room(b, room))

    def test_report_is_saved(self):
        from users.models import Report
        a = User.objects.create_user('ravi2', password='pw-12345678')
        b = User.objects.create_user('sita', password='pw-12345678')
        Profile.objects.get_or_create(user=a); Profile.objects.get_or_create(user=b)
        self.client_api.force_authenticate(a)
        r = self.client_api.post('/api/users/profile/sita/report/', {'reason': 'Scam or asking for money'}, format='json')
        self.assertEqual(r.status_code, 201)
        self.assertTrue(Report.objects.filter(reporter=a, reported_user=b).exists())

    def test_signup_keeps_age_and_gender(self):
        self._register(age=31, gender='F')
        p = Profile.objects.get(user__username='asha')
        self.assertEqual((p.age, p.gender), (31, 'F'))


class AutoSuspendTests(TestCase):
    """10 reports from 10 different members suspend an account until support reopens it."""

    def setUp(self):
        from django.core.cache import cache
        cache.clear()   # limits are counted in the cache; start each test from zero
        from rest_framework.test import APIClient
        self.api = APIClient()
        self.target = User.objects.create_user('target', email='t@example.com', password='pw-12345678')
        Profile.objects.get_or_create(user=self.target)
        self.reporters = []
        for i in range(12):
            u = User.objects.create_user(f'rep{i}', password='pw-12345678')
            Profile.objects.get_or_create(user=u)
            self.reporters.append(u)

    def _report(self, reporter):
        self.api.force_authenticate(reporter)
        return self.api.post('/api/users/profile/target/report/', {'reason': 'Harassment or bullying'}, format='json')

    def _banned(self):
        return Profile.objects.get(user=self.target).is_banned

    def test_nine_reports_do_not_suspend_ten_do(self):
        for r in self.reporters[:9]:
            self._report(r)
        self.assertFalse(self._banned())
        self._report(self.reporters[9])
        self.assertTrue(self._banned())

    def test_one_person_reporting_many_times_counts_once(self):
        for _ in range(15):
            self._report(self.reporters[0])
        self.assertFalse(self._banned())
        from users.models import Report
        self.assertEqual(Report.objects.filter(reported_user=self.target).count(), 1)

    def test_suspended_account_is_locked_out_everywhere(self):
        from users.moderation import suspend
        suspend(self.target)
        # Login refused with a clear message
        r = APIClient_post(self, '/api/users/login/', {'username': 'target', 'password': 'pw-12345678'})
        self.assertEqual(r.status_code, 403)
        self.assertEqual(r.json().get('code'), 'account_suspended')
        # An existing login token stops working on the API
        from rest_framework_simplejwt.tokens import RefreshToken
        token = str(RefreshToken.for_user(self.target).access_token)
        from rest_framework.test import APIClient
        c = APIClient(); c.credentials(HTTP_AUTHORIZATION=f'Bearer {token}')
        r = c.get('/api/users/profile/')
        self.assertEqual(r.status_code, 401)
        self.assertIn('suspended', str(r.json()))
        # Chat sockets refuse the token
        from asgiref.sync import async_to_sync
        from chat.token_auth import get_user_from_token
        self.assertFalse(async_to_sync(get_user_from_token)(token).is_authenticated)

    def test_support_reopen_restores_access_and_restarts_count(self):
        for r in self.reporters[:10]:
            self._report(r)
        self.assertTrue(self._banned())
        from users.moderation import reopen
        reopen(self.target)
        self.assertFalse(self._banned())
        r = APIClient_post(self, '/api/users/login/', {'username': 'target', 'password': 'pw-12345678'})
        self.assertEqual(r.status_code, 200)
        # Old reporters reporting again doesn't instantly re-suspend: needs 10 new open reports
        self._report(self.reporters[10])
        self.assertFalse(self._banned())

    def test_blocked_users_are_not_offered_as_matches(self):
        from users.models import Block
        from matchmaking.api.views import JoinMatchmakingView
        Block.objects.create(blocker=self.reporters[0], blocked_user=self.reporters[1])
        from users.blocking import blocked_user_ids
        self.assertEqual(blocked_user_ids(self.reporters[1]), {self.reporters[0].id})
        self.assertEqual(blocked_user_ids(self.reporters[0]), {self.reporters[1].id})


def APIClient_post(testcase, url, data):
    from rest_framework.test import APIClient
    return APIClient().post(url, data, format='json')


class ExportMyDataTests(TestCase):
    def test_export_contains_my_data_and_no_secrets(self):
        from rest_framework.test import APIClient
        import json
        u = User.objects.create_user('nina', email='n@example.com', password='pw-12345678')
        p, _ = Profile.objects.get_or_create(user=u); p.bio = 'likes cricket'; p.save()
        c = APIClient(); c.force_authenticate(u)
        r = c.get('/api/users/account/export/')
        self.assertEqual(r.status_code, 200)
        self.assertIn('attachment', r['Content-Disposition'])
        data = json.loads(r.content)
        self.assertEqual(data['account']['email'], 'n@example.com')
        self.assertEqual(data['profile'][0]['bio'], 'likes cricket')
        self.assertNotIn('password', r.content.decode())
        for key in ('messages_you_sent', 'payments', 'connections_and_matches', 'reports_you_made'):
            self.assertNotIsInstance(data[key], str, f'{key}: {data[key]}')


class PolicyStatusTests(TestCase):
    def test_existing_user_must_accept_then_is_recorded(self):
        from rest_framework.test import APIClient
        u = User.objects.create_user('old_member', password='pw-12345678')
        Profile.objects.get_or_create(user=u)
        c = APIClient(); c.force_authenticate(u)
        self.assertTrue(c.get('/api/users/account/policies/').json()['needs_acceptance'])
        self.assertEqual(c.post('/api/users/account/policies/', {}, format='json').status_code, 400)
        self.assertEqual(c.post('/api/users/account/policies/', {'consent_ai_processing': True}, format='json').status_code, 200)
        self.assertFalse(c.get('/api/users/account/policies/').json()['needs_acceptance'])
        p = Profile.objects.get(user=u)
        self.assertTrue(p.consent_ai_processing and p.consent_given_at)


class AuditUrgentFixesTests(TestCase):
    """Audit A9/F7 (members-only profiles) and D10/D15 (urgent reports)."""

    def setUp(self):
        from rest_framework.test import APIClient
        self.api = APIClient()
        self.a = User.objects.create_user('ravi', password='pw-12345678')
        self.b = User.objects.create_user('meena', password='pw-12345678')
        Profile.objects.get_or_create(user=self.a); Profile.objects.get_or_create(user=self.b)

    def test_logged_out_cannot_read_profiles_or_trust(self):
        self.assertEqual(self.api.get('/api/users/profile/meena/').status_code, 401)
        self.assertEqual(self.api.get('/api/users/profile/meena/trust/').status_code, 401)

    def test_members_can_read_profiles_but_not_flagged_status(self):
        self.api.force_authenticate(self.a)
        self.assertEqual(self.api.get('/api/users/profile/meena/').status_code, 200)
        self.assertNotIn('flagged', self.api.get('/api/users/profile/meena/trust/').json())

    def test_urgent_report_restricts_hides_photos_and_keeps_evidence(self):
        from users.models import Report
        from room.models import Room, Message
        room = Room.objects.create(name='direct_meena_ravi', slug='direct_meena_ravi') if hasattr(Room, 'slug') else Room.objects.create(name='direct_meena_ravi')
        room.users.add(self.a, self.b)
        Message.objects.create(room=room, user=self.b, value='send me money or I share the video')
        self.api.force_authenticate(self.a)
        r = self.api.post('/api/users/profile/meena/report/', {'reason': 'Blackmail or threatening to share recording (during a call)'}, format='json')
        self.assertEqual(r.status_code, 201)
        rep = Report.objects.get(reporter=self.a, reported_user=self.b)
        self.assertTrue(rep.is_urgent)
        self.assertEqual(rep.evidence['messages'][0]['from'], 'meena')
        p = Profile.objects.get(user=self.b)
        self.assertTrue(p.under_urgent_review)
        data = self.api.get('/api/users/profile/meena/').json()
        self.assertIsNone(data.get('image'))
        self.assertNotIn('under_urgent_review', data)

    def test_ordinary_report_is_not_urgent(self):
        from users.models import Report
        self.api.force_authenticate(self.a)
        self.api.post('/api/users/profile/meena/report/', {'reason': 'Spam or advertising'}, format='json')
        self.assertFalse(Report.objects.get(reporter=self.a).is_urgent)
        self.assertFalse(Profile.objects.get(user=self.b).under_urgent_review)

    def test_clearing_lifts_restriction(self):
        from users.moderation import restrict_for_urgent_review, clear_urgent_review
        restrict_for_urgent_review(self.b)
        clear_urgent_review(self.b)
        self.assertFalse(Profile.objects.get(user=self.b).under_urgent_review)
