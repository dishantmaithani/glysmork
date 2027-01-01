from rest_framework import generics, status
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.permissions import IsAuthenticated
from matchmaking.models import Loop, CallRequest, Friendship, ChatNotification, MatchHistory, OfflineSearch
from users.models import Profile
from room.models import Room
from .serializers import LoopSerializer, CallRequestSerializer
from django.db.models import Q, Count
import os
import google.generativeai as genai
import json
import uuid
import time
from datetime import timedelta
from django.utils import timezone
import os

# API key relies on environment variable (from settings/dotenv)
genai.configure(api_key=os.environ.get('GEMINI_API_KEY'))

import math
import re
from chat.limits import limits as limited_by

# Smart Search: how many profiles are scored per search, and how many results are shown
MAX_CANDIDATES = int(os.environ.get('SEARCH_MAX_CANDIDATES', 300))
MAX_RESULTS = int(os.environ.get('SEARCH_MAX_RESULTS', 8))

def get_commonality_reason(p1, p2):
    """Calculates commonalities between two profiles based on structured data."""
    interests1 = p1.interests if isinstance(p1.interests, list) else []
    interests2 = p2.interests if isinstance(p2.interests, list) else []
    expertise1 = p1.expertise_areas if isinstance(p1.expertise_areas, list) else []
    expertise2 = p2.expertise_areas if isinstance(p2.expertise_areas, list) else []
    topics1 = p1.conversation_topics if isinstance(p1.conversation_topics, list) else []
    topics2 = p2.conversation_topics if isinstance(p2.conversation_topics, list) else []

    common_interests = set(interests1) & set(interests2)
    common_expertise = set(expertise1) & set(expertise2)
    common_topics = set(topics1) & set(topics2)
    
    reasons = []
    if common_interests:
        reasons.append(f"shared interests in {', '.join(list(common_interests)[:3])}")
    if common_expertise:
        reasons.append(f"overlapping expertise in {', '.join(list(common_expertise)[:3])}")
    if common_topics:
        reasons.append(f"mutual curiosity about {', '.join(list(common_topics)[:3])}")
        
    if not reasons:
        return "Neural synchronization complete. Your profiles suggest a high-bandwidth intellectual connection."
        
    return f"Neural Overlap detected: You both have {', and '.join(reasons)}."

def claim_pair(a, b):
    """Take both people out of the Roulette queue, together or not at all. When two people pick
    each other at the same moment (or a third picks one of them), only the first claim wins;
    before, both went through and the pair ended up in two different rooms."""
    from django.db import transaction
    with transaction.atomic():
        rows = list(Loop.objects.select_for_update().filter(user__in=[a, b]).order_by('user_id'))
        if len(rows) < 2:
            return False
        Loop.objects.filter(pk__in=[r.pk for r in rows]).delete()
        return True


class JoinMatchmakingView(APIView):
    """
    Universal Connection Engine.
    User describes WHO they want to talk to or WHAT they want to discuss.
    The AI analyzes all available profiles to find the perfect match.
    This is NOT dating — it's connecting minds based on intent, expertise, interest, and personality.
    """
    throttle_classes = limited_by('search_burst')   # daily numbers: users/quota.py
    # SECURITY: must be logged in; always acts as the logged-in user (body `username` ignored).
    permission_classes = [IsAuthenticated]

    def post(self, request):
        user = request.user
        intent = request.data.get('intent', '').strip()
        is_offline = request.data.get('is_offline', False)
        mode_pref = request.data.get('mode', 'chat') # chat or video
        # A = anyone, M / F = that gender, X = the opposite of my own gender
        gender_filter = request.data.get('gender_filter', 'A')
        if gender_filter == 'X':
            my_g = user.profile.gender
            gender_filter = 'F' if my_g == 'M' else 'M' if my_g == 'F' else 'A'
        if gender_filter not in ('A', 'M', 'F'):
            gender_filter = 'A'
        language_filter = request.data.get('language_filter', [])

        # Ensure they are lists (handle legacy single-string inputs if any)
        if isinstance(language_filter, str) and language_filter:
            language_filter = [language_filter.strip().lower()]
        
        # Default to empty lists if they are None or weird types
        if not isinstance(language_filter, list): language_filter = []

        use_onboarding_data = str(request.data.get('use_onboarding_data', 'false')).lower() in ['true', '1']
        
        if not intent and not is_offline:
            return Response(
                {"error": "Tell us who you want to talk to or what you want to discuss."},
                status=status.HTTP_400_BAD_REQUEST
            )

        # --- QUOTA & SUBSCRIPTION CHECK (users/quota.py is the single source of truth) ---
        from users import quota
        profile = user.profile
        quota.reset_if_new_day(profile)
        is_subbed = profile.is_premium

        mode_type = "ROULETTE" if intent.lower().startswith("random opposite gender") else "STANDARD"
        if mode_type == "ROULETTE":
            kind = 'roulette'
        elif use_onboarding_data:
            kind = 'ai'          # Smart Search
        else:
            kind = 'standard'    # Persona / profile match

        is_polling = str(request.data.get('is_polling', False)).lower() in ('true', '1')
        # Connecting to someone you already found is not a new search.
        is_direct_connect = intent.startswith('DIRECT_CONNECT:')

        if not is_polling and not is_direct_connect:
            if not quota.consume(profile, kind):
                labels = {'ai': 'Smart Search', 'standard': 'Profile Match', 'roulette': 'Roulette'}
                return Response({
                    "status": "quota_exceeded",
                    "message": f"Daily {labels[kind]} limit reached.",
                    "quota": quota.summary(profile),
                })
        # ----------------------------------

        # --- NEW: OFFLINE SEARCH REGISTRATION ---
        if is_offline:
            OfflineSearch.objects.update_or_create(
                user=user,
                defaults={
                    'intent': intent,
                    'mode': mode_pref,
                    'gender_filter': gender_filter,
                    'language_filter': language_filter,
                    'is_active': True,
                    'daily_refresh_timestamp': timezone.now(),
                    # a new search starts fresh (before, a search that had already found
                    # 4 matches stayed "full", so later searches were never processed)
                    'matches_found': 0,
                    'parsed_ast': None,
                }
            )
            # Proceed to execute the search immediately.

        # --- NEW: DIRECT CONNECTION HANDLER (from Discovery) ---
        if intent.startswith('DIRECT_CONNECT:'):

            parts = intent.split(':')
            target_username = parts[1]
            mode = parts[2] if len(parts) >= 3 else 'chat'
            try:
                from django.contrib.auth.models import User as AuthUser
                match = AuthUser.objects.get(username=target_username)
            except AuthUser.DoesNotExist:
                return Response({"error": "Target node no longer available."}, status=status.HTTP_404_NOT_FOUND)
            
            # Create a persistent direct room with match reasoning
            match_reason = request.data.get('reason') or get_commonality_reason(user.profile, match.profile)
            sorted_usernames = sorted([user.username, match.username])
            room_name = f"direct_{sorted_usernames[0]}_{sorted_usernames[1]}"
            room, _ = Room.objects.get_or_create(name=room_name)
            room.users.add(user, match)
            room.is_active = True
            room.match_reason = match_reason
            room.save()
            
            import time
            match.profile.current_intent = f'ROOM_READY:{room_name}:{time.time()}:{mode}:{match_reason}'
            match.profile.save(update_fields=['current_intent'])

            return Response({
                "status": "match_found", 
                "message": "Direct connection established.", 
                "matched_user": match.username,
                "room_name": room_name,
                "match_reason": match_reason
            })

        # --- CHECK IF WE ALREADY HAVE A ROOM WAITING FOR THIS USER ---
        # This handles the case where User B matched User A while A was still polling.
        import time
        if user.profile.current_intent and user.profile.current_intent.startswith('ROOM_READY:'):
            parts = user.profile.current_intent.split(':', 4)  # ['ROOM_READY', room_name, timestamp, mode, match_reason]
            room_name_signal = parts[1] if len(parts) >= 2 else None
            timestamp_signal = float(parts[2]) if len(parts) >= 3 else 0
            mode_signal = parts[3] if len(parts) >= 4 else 'chat'
            # Expire after 10 minutes
            if room_name_signal and (time.time() - timestamp_signal) < 600:
                # Identify the partner from the room name
                partner_username = None
                if room_name_signal and room_name_signal.startswith('direct_'):
                    # Use the real room members (name parsing broke for usernames with "_")
                    sig_room = Room.objects.filter(name=room_name_signal).first()
                    partner = sig_room.users.exclude(id=user.id).first() if sig_room else None
                    partner_username = partner.username if partner else None

                # Clear the signal
                user.profile.current_intent = ''
                user.profile.save(update_fields=['current_intent'])
                return Response({
                    "status": "match_found",
                    "message": "Your match was waiting for you.",
                    "room_name": room_name_signal,
                    "matched_user": partner_username,
                    "mode": mode_signal
                })
            else:
                # Stale signal — clear it and continue to fresh matchmaking
                user.profile.current_intent = ''
                user.profile.save(update_fields=['current_intent'])

        # Save the user's current intent
        user.profile.current_intent = intent
        user.profile.save(update_fields=['current_intent'])
        
        # Add or update user in Loop with their intent
        # Gender always from the profile (fresh every request, can't be spoofed), plus
        # this person's own filters so others can be checked against them.
        loop, created = Loop.objects.update_or_create(
            user=user,
            defaults={
                'gender': user.profile.gender,
                'gender_filter': gender_filter,
                'language_filter': language_filter,
            }
        )

        # --- PRUNE STALE ENTRIES ---
        # If a user hasn't polled in 20 seconds, they are likely gone.
        active_threshold = timezone.now() - timedelta(seconds=20)
        Loop.objects.filter(last_seen__lt=active_threshold).delete()
        
        # --- PREVENT RE-MATCHES ---
        # Get IDs of users already matched in history
        history_ids = MatchHistory.objects.filter(Q(user1=user) | Q(user2=user)).values_list('user1_id', 'user2_id')
        excluded_ids = {user.id}
        for u1, u2 in history_ids:
            excluded_ids.add(u1)
            excluded_ids.add(u2)

        # Only match with users who have been seen in the last 20 seconds
        active_loop = Loop.objects.filter(last_seen__gte=active_threshold)

        # Never pair people who have blocked each other (Roulette included)
        from users.blocking import blocked_user_ids
        active_loop = active_loop.exclude(user_id__in=blocked_user_ids(user))
        # People under urgent review (e.g. reported for nudity) are not matched until cleared
        active_loop = active_loop.exclude(user__profile__under_urgent_review=True)
        
        # Prevent re-matches ONLY for discovery/AI search, NOT for random roulette
        if "random opposite gender" not in intent.lower():
            active_loop = active_loop.exclude(user_id__in=excluded_ids)
        else:
            # Still exclude self
            active_loop = active_loop.exclude(user_id=user.id)

        match = None
        mode = mode_pref
        custom_reason = None # Simplify reason for random matches

        if intent.lower().startswith("random opposite gender"):
            # --- ROULETTE ---
            # A match needs BOTH people's choices to allow each other: my gender/language
            # filters must accept them AND theirs must accept me. (Before, only the
            # searcher's filter was checked, "Other"/blank gender matched everyone, and
            # "Any" quietly meant "opposite gender".)
            if "video" in intent.lower() or mode_pref == 'video':
                mode = 'video'
                intent_filter = "random opposite gender video"
            else:
                mode = 'chat'
                intent_filter = "random opposite gender chat"

            from matchmaking.engine import speaks_any

            def accepts(flt, gender):
                return flt not in ('M', 'F') or gender == flt

            me = user.profile
            pool = list(
                active_loop.filter(user__profile__current_intent__iexact=intent_filter)
                .select_related('user__profile').order_by('?')[:200]
            )
            potential_match = next((
                l for l in pool
                if accepts(gender_filter, l.user.profile.gender)
                and accepts(l.gender_filter, me.gender)
                and speaks_any(l.user.profile, language_filter)
                and speaks_any(me, l.language_filter or [])
            ), None)

            if potential_match and claim_pair(user, potential_match.user):
                match = potential_match.user
                custom_reason = "Neural Link: Found in the Roulette matrix."
                pair = {'user1': min(user, match, key=lambda u: u.id), 'user2': max(user, match, key=lambda u: u.id)}
                # (not get_or_create: old double matches left some pairs twice, which made it fail)
                if not MatchHistory.objects.filter(**pair).exists():
                    MatchHistory.objects.create(**pair)

        else:
            # --- DISCOVERY ---
            # Smart Search: your typed query (AI-parsed). Persona Match: people whose
            # interests/expertise are most similar to YOUR profile. (Before, Persona Match
            # randomly paired you with whoever else clicked the button.)
            is_persona = intent.lower() == "persona match"
            from matchmaking.engine import has_profile_data
            if is_persona and not has_profile_data(user.profile):
                return Response({
                    "status": "needs_onboarding",
                    "message": "Complete your profile analysis first so we know who you'd click with.",
                })
            candidates_with_reasons = self.attempt_discovery(
                user, intent,
                language_filter=language_filter,
                gender_filter=gender_filter,
                use_onboarding_data=use_onboarding_data,
                is_offline=is_offline,
                persona=is_persona,
            )
            if candidates_with_reasons == "FILTERED_OUT":
                return Response({
                    "status": "no_results",
                    "message": "Nobody matches your filters yet. Try removing a filter (language or gender).",
                })
            if candidates_with_reasons == "NO_ONLINE_CANDIDATES":
                return Response({
                    "status": "no_online_users",
                    "message": "Nobody is online right now who matches. Try \"Everyone\" to include people who are offline."
                })
            elif candidates_with_reasons:
                user.profile.successful_searches += 1
                user.profile.save(update_fields=['successful_searches'])
                resp = {"status": "discovery_results", "results": candidates_with_reasons}
                if is_offline:
                    resp["message"] = ("Offline search saved — here are matches available now. "
                                       "We'll notify you if more people match in the next 24 hours.")
                return Response(resp)
            elif is_offline:
                # The search was saved above (OfflineSearch); tell the user instead of
                # showing a confusing "zero matches" message.
                return Response({
                    "status": "offline_activated",
                    "message": "Offline search saved. Nobody matches right now — we'll notify you "
                               "when someone does (up to 4 matches in the next 24 hours).",
                })
            else:
                return Response({
                    "status": "no_results",
                    "message": "Nobody matches that right now. Try different or broader words."
                })
        
        if match:
            # Random matching still creates a room immediately
            call_req = CallRequest.objects.create(
                sender=user,
                receiver=match,
                status='pending'
            )
            
            # Found a match! Calculate commonality
            reason = custom_reason if custom_reason else get_commonality_reason(user.profile, match.profile)
            session_id = uuid.uuid4().hex[:12]
            room_name = f"session_{session_id}"
            
            # Persist room to store match_reason
            room = Room.objects.create(name=room_name, chat_type='session', match_reason=reason)
            room.users.add(user, match)
            
            # --- TRUST SCORE: Total Session Tracking ---
            user.profile.total_sessions += 1
            user.profile.save(update_fields=['total_sessions'])
            match.profile.total_sessions += 1
            match.profile.save(update_fields=['total_sessions'])
            
            from users.trust import apply_trust_event
            apply_trust_event(user.id, 'session_started', 0, "Matched into a new session")
            apply_trust_event(match.id, 'session_started', 0, "Matched into a new session")
            # -------------------------------------------

            import time
            match.profile.current_intent = f'ROOM_READY:{room_name}:{time.time()}:{mode}:{reason}'
            match.profile.save(update_fields=['current_intent'])

            return Response({
                "status": "match_found", 
                "message": "Connection established.", 
                "matched_user": match.username,
                "room_name": room_name,
                "mode": mode,
                "match_reason": reason
            })
            
        return Response({
            "status": "waiting", 
            "message": "Scanning the network for the right person. You'll be notified when we find them.",
            "mode": intent.lower().split()[-1] if intent.lower().startswith("random opposite gender") else "chat"
        })

    def attempt_discovery(self, user, intent, language_filter=None, use_onboarding_data=False, is_offline=False, persona=False, gender_filter='A'):
        """
        AST Vector Search Engine: Parses intent into a strictly evaluated Boolean AST with numpy vector embeddings.
        """
        if language_filter is None: language_filter = []
        user_profile = user.profile

        # Start base queryset
        candidates_qs = Profile.objects.filter(
            is_profile_public=True,
            is_banned=False
        ).exclude(user=user).select_related('user')

        # --- PRE-FILTER: Exclude Existing Friends & History ---
        from django.db.models import Q
        from matchmaking.models import Friendship, MatchHistory
        friendships = Friendship.objects.filter(
            Q(from_user=user) | Q(to_user=user)
        )
        friend_ids = {f.from_user_id for f in friendships} | {f.to_user_id for f in friendships}
        
        history_ids = MatchHistory.objects.filter(Q(user1=user) | Q(user2=user)).values_list('user1_id', 'user2_id')
        for u1, u2 in history_ids:
            friend_ids.add(u1)
            friend_ids.add(u2)
            
        candidates_qs = candidates_qs.exclude(user_id__in=friend_ids)

        # Never show people who have blocked each other
        from users.blocking import blocked_user_ids
        candidates_qs = candidates_qs.exclude(user_id__in=blocked_user_ids(user))
        candidates_qs = candidates_qs.exclude(under_urgent_review=True)

        # --- PRE-FILTER: who can be found ---
        # "Online now" (is_offline False): ONLY people online right now, as the
        # dashboard promises ("Only people online right now."). Before, this also let in
        # every offline profile with available_for_offline_search on (the default), so
        # offline people showed up in "Online now" results.
        # "Everyone" (is_offline True): anyone who allows offline search.
        # When nobody online matches, the dashboard already offers to search everyone.
        from django.utils import timezone
        from datetime import timedelta
        two_mins_ago = timezone.now() - timedelta(minutes=2)
        if not is_offline:
            # Coarse DB cut here; the exact is_online() check runs on the candidates below.
            candidates_qs = candidates_qs.filter(last_seen__gte=two_mins_ago)
        else:
            candidates_qs = candidates_qs.filter(available_for_offline_search=True)

        # Remember whether anyone was there before the filters, so an empty result can
        # say "nobody matches your filters" instead of "nobody is on Glysmork".
        any_filter = bool(language_filter or gender_filter in ('M', 'F'))
        pool_before_filters = candidates_qs.exists() if any_filter else True

        # --- PRE-FILTER: Gender (was only used by Roulette; Smart Search ignored it) ---
        if gender_filter in ('M', 'F'):
            candidates_qs = candidates_qs.filter(gender=gender_filter)

        # --- FILTER: Language (ANY of) — in Python; SQLite can't do JSON `contains` ---
        if language_filter:
            from matchmaking.engine import speaks_any
            candidates = [p for p in candidates_qs.order_by('-last_seen')[:1000]
                          if speaks_any(p, language_filter)][:MAX_CANDIDATES]
        else:
            # Most recently active first, so online people are always in the pool
            candidates = list(candidates_qs.order_by('-last_seen')[:MAX_CANDIDATES])

        if not is_offline:
            # Same rule the results use for their "Online now" badge (1 minute, or a live
            # socket), so nobody in "Online now" results is labelled "Offline".
            candidates = [p for p in candidates if p.is_online()]

        if not candidates and any_filter and pool_before_filters:
            return "FILTERED_OUT"
        if not candidates:
            print("DEBUG: Vector Search - No candidates found in database!")
            return "NO_ONLINE_CANDIDATES" if not is_offline else []
        
        # --- ENGINE: AST + calibrated vector similarity (or profile similarity for Persona) ---
        from matchmaking.engine import run_hybrid_discovery, rank_by_profile_similarity
        try:
            print(f"DEBUG: Running engine for intent: {intent} (Onboarding Merge: {use_onboarding_data}, persona: {persona})")
            if persona:
                matches = rank_by_profile_similarity(user_profile, candidates)
            else:
                matches, ast_tree = run_hybrid_discovery(intent, candidates, searcher_profile=user_profile if use_onboarding_data else None)

            # Online matches first (they can talk now), then offline ones; each by score
            matches = sorted(matches, key=lambda m: not m["profile"].is_online())
            results = []
            for match_data in matches[:MAX_RESULTS]:
                p = match_data["profile"]
                v_score = match_data["vector_score"]
                terms = match_data.get("matched_terms") or []
                if persona:
                    reason = (f"You both share: {', '.join(terms[:3])}." if terms
                              else "Similar interests and expertise to yours.")
                else:
                    reason = (f"Matches your search on: {', '.join(terms[:3])}." if terms
                              else "Related to what you searched for.")

                results.append({
                    "id": p.user.id,
                    "username": p.user.username,
                    "score": min(99, round(v_score * 100)),
                    "reason": reason,
                    "bio": p.bio,
                    "persona_image": p.persona_image_url,
                    "is_online": p.is_online(),
                    # (was the internal label "matched_via_ast", which the results page showed as a hashtag)
                    "match_tags": [],
                    "expertise": p.expertise_areas[:3] if p.expertise_areas else [],
                    "interests": p.interests[:3] if p.interests else []
                })
            return results
        except Exception as e:
            print(f"Hybrid Search Engine Error: {e}")
            if persona:
                return []

            print("DEBUG: Falling back to standard database search due to AI failure.")
            from matchmaking.engine import _word_match
            fallback_results = []
            stop = {'the', 'and', 'who', 'with', 'for', 'want', 'someone', 'about', 'talk', 'person', 'that', 'knows'}
            search_terms = [t for t in re.findall(r'[a-z0-9+#]+', intent.lower()) if t not in stop]
            
            for p in candidates:
                score = 0
                match_tags = []
                
                # Combine profile fields to search
                interests_str = ' '.join(p.interests) if p.interests else ''
                expertise_str = ' '.join(p.expertise_areas) if p.expertise_areas else ''
                bio_str = p.bio or ''
                text_to_search = f"{p.user.username} {bio_str} {interests_str} {expertise_str}".lower()
                
                # Check for keyword matches
                for term in search_terms:
                    if len(term) > 2 and _word_match(term, text_to_search):
                        score += 30
                        if term not in match_tags:
                            match_tags.append(term)

                # Only people who actually match a search word
                if score > 0:
                    final_score = min(98, score + 45) # Baseline score
                    reason = f"Keyword match: {', '.join(match_tags)}" if match_tags else "Active network node."
                    
                    fallback_results.append({
                        "id": p.user.id,
                        "username": p.user.username,
                        "score": final_score,
                        "reason": reason,
                        "bio": p.bio,
                        "persona_image": p.persona_image_url,
                        "is_online": p.is_online(),
                        "match_tags": match_tags[:3],
                        "expertise": p.expertise_areas[:3] if p.expertise_areas else [],
                        "interests": p.interests[:3] if p.interests else []
                    })
            
            # Sort by score descending
            fallback_results.sort(key=lambda x: (not x.get('is_online'), -x['score']))

            # (Removed: when nothing matched, this used to return the 5 most recently active
            #  users as fake "60% matches" — i.e. random results.)
            return fallback_results[:MAX_RESULTS]

class FriendshipActionView(APIView):
    """
    Handles social actions: request, accept, decline, remove.
    SECURITY: always acts as the logged-in user (the `username` param is ignored).
    """
    permission_classes = [IsAuthenticated]

    def get_throttles(self):
        # Reading your friends list is free; sending requests is limited (no mass friend-spam).
        acting = self.request.method == 'POST'
        return [t() for t in (limited_by('friend', 'friend_day') if acting else limited_by())]

    def _resolve_user(self, request):
        return request.user

    def post(self, request):
        user = self._resolve_user(request)
        if not user:
            return Response({"error": "Unauthorized"}, status=status.HTTP_401_UNAUTHORIZED)
        
        action = request.data.get('action')
        target_username = request.data.get('target_username')
        
        if not target_username or not action:
            return Response({"error": "Action and target_username required"}, status=status.HTTP_400_BAD_REQUEST)

        from django.contrib.auth.models import User as AuthUser
        try:
            target_user = AuthUser.objects.get(username=target_username)
        except AuthUser.DoesNotExist:
            return Response({"error": "Target user not found"}, status=status.HTTP_404_NOT_FOUND)
        if target_user == user:
            return Response({"error": "You can't do that to yourself"}, status=status.HTTP_400_BAD_REQUEST)

        if action == 'request':
            try:
                friendship, created = Friendship.objects.get_or_create(
                    from_user=user, 
                    to_user=target_user
                )
                
                # Trigger a notification for the recipient
                if created or friendship.status == 'pending':
                    from matchmaking.models import ChatNotification
                    # Check if there's already an unread notification from this sender to avoid spam
                    existing = ChatNotification.objects.filter(
                        sender=user, receiver=target_user, is_read=False
                    ).exists()
                    
                    if not existing:
                        ChatNotification.objects.create(
                            sender=user,
                            receiver=target_user,
                            message=f'{user.username} wants to connect with you',
                            # sorted, so it matches the real room name and is cleared when read
                            room_name='direct_' + '_'.join(sorted([user.username, target_user.username]))
                        )
                        
                        # Send real-time WebSocket signal to update UI instantly
                        try:
                            from channels.layers import get_channel_layer
                            from asgiref.sync import async_to_sync
                            layer = get_channel_layer()
                            if layer:
                                async_to_sync(layer.group_send)(
                                    f'user_{target_user.id}',
                                    {
                                        'type': 'friend_message_recv',
                                        'conversation_id': 'system',
                                        'sender': 'System',
                                        'text': 'refresh_notifications',
                                    }
                                )
                        except Exception as ws_err:
                            print(f"DEBUG: WebSocket signaling error on friend request: {ws_err}")

                return Response({"status": "requested", "created": created})
            except Exception as e:
                print(f"DEBUG: Friendship Request Error: {e}")
                return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
        
        elif action == 'accept':
            try:
                # SECURITY: you can only accept a request the other person actually sent you.
                incoming = Friendship.objects.filter(from_user=target_user, to_user=user).first()
                if incoming is None:
                    return Response({"error": "No friend request from this user"}, status=status.HTTP_400_BAD_REQUEST)
                if incoming.status == 'accepted':
                    return Response({"status": "accepted"})  # idempotent; don't re-award trust points

                # Update the incoming request
                incoming.status = 'accepted'
                incoming.save(update_fields=['status'])

                # Create or update reciprocal friendship
                Friendship.objects.update_or_create(
                    from_user=user, to_user=target_user,
                    defaults={'status': 'accepted'}
                )

                # TRIGGER TRUST EVENT (Friendships made)
                user.profile.friendships_made += 1
                user.profile.save(update_fields=['friendships_made'])
                target_user.profile.friendships_made += 1
                target_user.profile.save(update_fields=['friendships_made'])

                from users.trust import apply_trust_event
                apply_trust_event(user.id, 'friendship_accepted', 0, f"Started friendship with {target_user.username}")
                apply_trust_event(target_user.id, 'friendship_accepted', 0, f"Started friendship with {user.username}")

                self._clear_request_notifications(user, target_user)
                return Response({"status": "accepted"})
            except Exception as e:
                print(f"DEBUG: Friendship Accept Error: {e}")
                return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
        
        elif action == 'decline' or action == 'cancel':
            try:
                Friendship.objects.filter(
                    Q(from_user=user, to_user=target_user) | 
                    Q(from_user=target_user, to_user=user)
                ).delete()
                self._clear_request_notifications(user, target_user)
                return Response({"status": "cleared"})
            except Exception as e:
                print(f"DEBUG: Friendship Decline Error: {e}")
                return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
            
        elif action == 'remove':
            try:
                Friendship.objects.filter(
                    Q(from_user=user, to_user=target_user) | 
                    Q(from_user=target_user, to_user=user)
                ).delete()
                return Response({"status": "removed"})
            except Exception as e:
                print(f"DEBUG: Friendship Remove Error: {e}")
                return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

        return Response({"error": "Invalid action"}, status=status.HTTP_400_BAD_REQUEST)

    @staticmethod
    def _clear_request_notifications(user, other):
        """Once a connect request is answered (or cancelled), its "wants to connect with you"
        notification is no longer news. Before, it stayed unread and kept showing as a
        new message, even after the two people were already connected."""
        try:
            from matchmaking.models import ChatNotification
            ChatNotification.objects.filter(
                Q(sender=other, receiver=user) | Q(sender=user, receiver=other),
                is_read=False, message__endswith='wants to connect with you',
            ).update(is_read=True)
        except Exception as e:
            print(f"DEBUG: could not clear request notifications: {e}")

    def get(self, request):
        user = self._resolve_user(request)
        if not user:
            return Response({"error": "Unauthorized"}, status=status.HTTP_401_UNAUTHORIZED)
            
        friends = Friendship.objects.filter(from_user=user, status='accepted').select_related('to_user', 'to_user__profile')
        requests_received = Friendship.objects.filter(to_user=user, status='pending').select_related('from_user')
        requests_sent = Friendship.objects.filter(from_user=user, status='pending').select_related('to_user')
        
        from matchmaking.api.serializers import get_profile_image
        
        friends_data = []
        for f in friends:
            profile = f.to_user.profile if hasattr(f.to_user, 'profile') else None
            friends_data.append({
                "id": f.to_user.id,
                "username": f.to_user.username,
                "is_online": profile.is_online() if profile else False,
                "profile_image": get_profile_image(profile, f.to_user.username),
            })

        received_data = []
        for f in requests_received:
            profile = f.from_user.profile if hasattr(f.from_user, 'profile') else None
            received_data.append({"id": f.from_user.id, "username": f.from_user.username, "profile_image": get_profile_image(profile, f.from_user.username)})

        sent_data = [{"id": f.to_user.id, "username": f.to_user.username} for f in requests_sent]

        return Response({
            "friends": friends_data,
            "received": received_data,
            "sent": sent_data,
        })



class SendChatNotificationView(APIView):
    """Send a notification to a user that someone wants to chat or sent a message.
    SECURITY: the sender is always the logged-in user (the `sender` field is ignored),
    and the notification text is limited in length.
    It could be used to push any text to any member, so it is limited per minute and per day
    and never reaches someone who has blocked the sender (or was blocked by them)."""
    permission_classes = [IsAuthenticated]
    throttle_classes = limited_by('notify', 'notify_day')

    def post(self, request):
        from django.contrib.auth.models import User
        from django.utils import timezone

        sender = request.user
        receiver_username = request.data.get('receiver')
        room_name = str(request.data.get('room_name', '') or '')[:200]
        message_text = str(request.data.get('message') or f'{sender.username} sent you a message!')[:300]

        if not receiver_username:
            return Response({'error': 'receiver required'}, status=status.HTTP_400_BAD_REQUEST)
        if sender.username == receiver_username:
            return Response({'error': 'cannot notify yourself'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            receiver = User.objects.get(username=receiver_username)
        except User.DoesNotExist:
            return Response({'error': 'User not found'}, status=status.HTTP_404_NOT_FOUND)

        from users.blocking import blocked_user_ids
        if receiver.id in blocked_user_ids(sender):
            # Same reply as success: a blocked person must not learn that they were blocked.
            return Response({'status': 'sent', 'created': False}, status=status.HTTP_200_OK)

        # Create or update single unread notification per (sender, receiver)
        notif, created = ChatNotification.objects.get_or_create(
            sender=sender, receiver=receiver, is_read=False,
            defaults={'room_name': room_name, 'message': message_text}
        )
        if not created:
            notif.created_at = timezone.now()
            notif.message = message_text
            notif.save()

        # Always broadcast real-time WS signal to receiver's notification group
        try:
            from channels.layers import get_channel_layer
            from asgiref.sync import async_to_sync
            layer = get_channel_layer()
            if layer:
                async_to_sync(layer.group_send)(
                    f'user_{receiver.id}',
                    {
                        'type': 'friend_message_recv',
                        'conversation_id': room_name,
                        'id': notif.id,
                        'sender': sender.username,
                        'text': message_text,
                    }
                )
        except Exception as ws_err:
            print(f"DEBUG: WS notification signal error: {ws_err}")

        return Response({'status': 'sent', 'created': created}, status=status.HTTP_200_OK)

class GetNotificationsView(APIView):
    """View to fetch unread chat notifications.
    SECURITY: only the logged-in user's own notifications (the `username` param is ignored)."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        since = timezone.now() - timedelta(hours=24)
        notifs = ChatNotification.objects.filter(
            receiver=request.user,
            is_read=False,
            created_at__gte=since,
        ).order_by('-created_at')[:10]
        
        from .serializers import ChatNotificationSerializer
        serializer = ChatNotificationSerializer(notifs, many=True)
        return Response({"notifications": serializer.data}, status=status.HTTP_200_OK)

    def post(self, request):
        """Mark notifications as read."""
        notif_ids = request.data.get('ids', [])
        if notif_ids and isinstance(notif_ids, list):
            ChatNotification.objects.filter(id__in=notif_ids, receiver=request.user).update(is_read=True)
        return Response({"status": "success"}, status=status.HTTP_200_OK)

class TestNotificationView(APIView):

    """Diagnostic view to test real-time WebSocket signals.
    SECURITY: admin-only and only to the caller's own socket (was an anonymous spam endpoint)."""
    from rest_framework.permissions import IsAdminUser
    permission_classes = [IsAdminUser]

    def post(self, request):
        user = request.user

        from channels.layers import get_channel_layer
        from asgiref.sync import async_to_sync
        layer = get_channel_layer()
        if layer:
            async_to_sync(layer.group_send)(
                f'user_{user.id}',
                {
                    'type': 'friend_message_recv',
                    'conversation_id': 'test_room',
                    'sender': 'Glysmork System',
                    'text': 'This is a test notification!',
                }
            )
            return Response({"success": f"Test signal sent to user_{user.id}"})
        return Response({"error": "No channel layer"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
