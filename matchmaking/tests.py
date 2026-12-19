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


class RouletteMutualFilterTests(TestCase):
    """Roulette pairs two people only when BOTH people's gender/language choices allow it."""

    def setUp(self):
        cache.clear()
        from rest_framework.test import APIClient
        self.APIClient = APIClient

    def _person(self, name, gender, languages=()):
        u = User.objects.create_user(username=name, password='pw-123456')
        p = u.profile
        p.gender = gender
        p.languages = list(languages)
        p.save()
        return u

    def _join(self, user, gender_filter='A', languages=()):
        c = self.APIClient()
        c.force_authenticate(user)
        return c.post('/api/matchmaking/join/', {
            'intent': 'Random Opposite Gender chat', 'mode': 'chat',
            'gender_filter': gender_filter, 'language_filter': list(languages),
        }, format='json').json()

    def _matched(self, res):
        return bool(res.get('match_found') or res.get('room_name'))

    def test_one_sided_choice_does_not_match(self):
        # Asha wants men; Riya (a woman) wants women. Riya's filter allows Asha,
        # but Asha's does not allow Riya -> no match.
        asha = self._person('asha', 'F')
        riya = self._person('riya', 'F')
        self._join(asha, 'M')
        self.assertFalse(self._matched(self._join(riya, 'F')))

    def test_both_choices_fit_matches(self):
        ravi = self._person('ravi', 'M')
        asha = self._person('asha', 'F')
        self._join(asha, 'M')
        self.assertTrue(self._matched(self._join(ravi, 'F')))

    def test_any_means_anyone(self):
        a = self._person('arun', 'M')
        b = self._person('bala', 'M')
        self._join(a, 'A')
        self.assertTrue(self._matched(self._join(b, 'A')))

    def test_opposite_option_resolves_from_own_gender(self):
        a = self._person('arun', 'M')
        b = self._person('bala', 'M')
        self._join(a, 'X')                      # arun wants women only
        self.assertFalse(self._matched(self._join(b, 'A')))

    def test_blank_gender_is_not_a_wildcard(self):
        other = self._person('other', 'O')
        ravi = self._person('ravi', 'M')
        self._join(other, 'A')
        self.assertFalse(self._matched(self._join(ravi, 'F')))

    def test_language_must_fit_both_ways(self):
        a = self._person('arun', 'M', ['hi'])
        b = self._person('bala', 'M', ['en'])
        self._join(a, 'A', ['hi'])              # arun only wants Hindi speakers
        self.assertFalse(self._matched(self._join(b, 'A')))
