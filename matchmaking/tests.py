from datetime import timedelta
from unittest import mock

from django.contrib.auth.models import User
from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone

from matchmaking.api.views import JoinMatchmakingView


def _make(username, interests, last_seen, offline_ok=True):
    user = User.objects.create_user(username=username, email=f'{username}@example.test', password=None)
    p = user.profile
    p.interests = interests
    p.is_profile_public = True
    p.is_verified = True
    p.available_for_offline_search = offline_ok
    p.save()
    # save() may touch last_seen, so set it directly afterwards
    type(p).objects.filter(pk=p.pk).update(last_seen=last_seen)
    p.refresh_from_db()
    return user


class OnlineNowSearchTests(TestCase):
    """'Online now' must return only people who are online; 'Everyone' may include offline people."""

    def setUp(self):
        cache.clear()
        now = timezone.now()
        self.searcher = _make('searcher', ['music'], now)
        self.online = _make('online_foodie', ['food', 'cooking'], now)
        self.offline = _make('offline_foodie', ['food', 'street food'], now - timedelta(hours=3))

    def _search(self, is_offline):
        view = JoinMatchmakingView()
        # Force the keyword fallback so the test needs no AI keys.
        with mock.patch('matchmaking.engine.run_hybrid_discovery', side_effect=RuntimeError('no AI in tests')):
            res = view.attempt_discovery(self.searcher, 'food', is_offline=is_offline)
        return [r['username'] for r in res] if isinstance(res, list) else res

    def test_online_now_excludes_offline_people(self):
        names = self._search(is_offline=False)
        self.assertIn('online_foodie', names)
        self.assertNotIn('offline_foodie', names)

    def test_everyone_includes_offline_people(self):
        names = self._search(is_offline=True)
        self.assertIn('online_foodie', names)
        self.assertIn('offline_foodie', names)

    def test_online_now_with_nobody_online_says_so(self):
        type(self.online.profile).objects.filter(user=self.online).update(
            last_seen=timezone.now() - timedelta(hours=1))
        self.assertEqual(self._search(is_offline=False), 'NO_ONLINE_CANDIDATES')
