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


class CompactVectorTests(TestCase):
    """AI vectors live in their own compact table and are only loaded by the search code."""

    def setUp(self):
        cache.clear()
        self.me = _make('vec_me', ['chess'], timezone.now())
        self.other = _make('vec_other', ['cooking', 'chess'], timezone.now())
        for u, rows in ((self.me, [[1.0, 0.0, 0.0]]), (self.other, [[0.0, 1.0, 0.0], [0.9, 0.1, 0.0]])):
            p = u.profile
            p.interests_embedding = rows
            p.save(update_fields=['interests_embedding', 'expertise_embedding'])

    def test_saved_and_read_back(self):
        from users.models import Profile
        p = Profile.objects.get(user=self.other)
        self.assertEqual(p.interests_embedding.shape, (2, 3))
        self.assertAlmostEqual(float(p.interests_embedding[1][0]), 0.9, places=6)
        self.assertEqual(len(p.expertise_embedding), 0)

    def test_an_ordinary_save_keeps_them_and_clearing_removes_them(self):
        from users.models import Profile
        p = Profile.objects.get(user=self.other)
        p.bio = 'hello'
        p.save()
        self.assertEqual(len(Profile.objects.get(pk=p.pk).interests_embedding), 2)
        p.interests_embedding = []
        p.save()
        self.assertEqual(len(Profile.objects.get(pk=p.pk).interests_embedding), 0)

    def test_loading_people_does_not_load_vectors(self):
        from users.models import Profile
        from users.vectors import with_vectors
        with self.assertNumQueries(1):
            people = list(Profile.objects.order_by('pk'))
        with self.assertNumQueries(1):      # one query for the whole batch
            sizes = [len(p.interests_embedding) for p in with_vectors(people)]
        self.assertEqual(sizes, [1, 2])
        self.assertTrue(all(p._vectors is None for p in people))   # dropped again

    def test_other_peoples_searches_cost_no_ai_call(self):
        from matchmaking import engine
        type(self.other.profile).objects.filter(user=self.other).update(current_intent='someone who likes chess')
        people = list(type(self.other.profile).objects.filter(user=self.other).select_related('user'))
        answer = '{"operator":"LEAF","type":"vector_concept","field":"any","value":"chess","sentiment":"like"}'
        with mock.patch.object(engine, 'groq_generate', return_value=answer) as ai, \
                mock.patch.object(engine, 'get_embedding', return_value=[1.0, 0.0, 0.0]) as emb:
            for _ in range(2):
                found, _ast = engine.run_hybrid_discovery('chess players', people, searcher_profile=self.me.profile)
        self.assertEqual([m['profile'].user for m in found], [self.other])
        self.assertEqual(ai.call_count, 1)      # my own sentence, once; remembered the second time
        texts = [c.args[0] for c in emb.call_args_list]
        self.assertEqual(len(texts), len(set(texts)))

    def test_a_failed_ai_answer_is_not_remembered(self):
        from matchmaking import engine
        with mock.patch.object(engine, 'groq_generate', side_effect=RuntimeError('down')) as ai:
            engine.parse_intent_to_ast('chess players')
            engine.parse_intent_to_ast('chess players')
        self.assertEqual(ai.call_count, 2)


class RouletteClaimTests(TestCase):
    def test_only_one_claim_wins(self):
        from matchmaking.api.views import claim_pair
        from matchmaking.models import Loop
        a, b, c = (_make(n, ['x'], timezone.now()) for n in ('claim_a', 'claim_b', 'claim_c'))
        for u in (a, b, c):
            Loop.objects.create(user=u, gender='O')
        self.assertTrue(claim_pair(a, b))
        self.assertFalse(claim_pair(b, a))      # the same two, picked from the other side
        self.assertFalse(claim_pair(c, a))      # a third person: a is gone, c keeps waiting
        self.assertTrue(Loop.objects.filter(user=c).exists())
