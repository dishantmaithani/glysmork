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
        with mock.patch('django.utils.timezone.now', return_value=late_evening):
            for _ in range(50):
                quota.consume(self.profile, 'roulette')
            self.assertFalse(quota.consume(self.profile, 'roulette'))
        # 00:05 IST is still 18:35 UTC on the 19th: a UTC reset would not have happened yet
        with mock.patch('django.utils.timezone.now', return_value=after_midnight):
            self.assertTrue(quota.consume(self.profile, 'roulette'))
            self.assertEqual(quota.summary(self.profile)['roulette']['used'], 1)
            self.assertTrue(quota.summary(self.profile)['resets_at'].startswith('2026-12-21T00:00:00+05:30'))
