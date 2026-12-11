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
        if p1.country and p1.country == p2.country:
             return f"Neural connection established within {p1.country}. You both explore the same geographic sector."
        return "Neural synchronization complete. Your profiles suggest a high-bandwidth intellectual connection."
        
    return f"Neural Overlap detected: You both have {', and '.join(reasons)}."

def distance_box(lat, lon, km):
    """(lat_range, lon_range) of a box that contains every point within `km` of (lat, lon)."""
    import math
    dlat = km / 111.0
    dlon = km / (111.0 * max(0.01, math.cos(math.radians(lat))))
    return (lat - dlat, lat + dlat), (lon - dlon, lon + dlon)


def haversine_km(lat1, lon1, lat2, lon2):
    """Return the great-circle distance in km between two GPS points."""
    R = 6371  # Earth radius km
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlam = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlam / 2) ** 2
    return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))

class JoinMatchmakingView(APIView):
    """
    Universal Connection Engine.
    User describes WHO they want to talk to or WHAT they want to discuss.
    The AI analyzes all available profiles to find the perfect match.
    This is NOT dating — it's connecting minds based on intent, expertise, interest, and personality.
    """
    # SECURITY: must be logged in; always acts as the logged-in user (body `username` ignored).
    permission_classes = [IsAuthenticated]

    def post(self, request):
        user = request.user
        intent = request.data.get('intent', '').strip()
        is_offline = request.data.get('is_offline', False)
        mode_pref = request.data.get('mode', 'chat') # chat or video
        gender_filter = request.data.get('gender_filter', 'A') # M, F, or A (Any)
        location_filter = request.data.get('location_filter', '').strip()
        country_filter = request.data.get('country_filter', [])
        language_filter = request.data.get('language_filter', [])

        # Ensure they are lists (handle legacy single-string inputs if any)
        if isinstance(country_filter, str) and country_filter:
            country_filter = [country_filter.strip().upper()]
        if isinstance(language_filter, str) and language_filter:
            language_filter = [language_filter.strip().lower()]
        
        # Default to empty lists if they are None or weird types
        if not isinstance(country_filter, list): country_filter = []
        if not isinstance(language_filter, list): language_filter = []
        
        try:
            distance_km = max(0, int(request.data.get('distance_km', 0) or 0))  # 0 = disabled
        except (TypeError, ValueError):
            distance_km = 0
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
                    'location_filter': location_filter,
                    'country_filter': country_filter,
                    'language_filter': language_filter,
                    'distance_km_filter': distance_km,
                    'is_active': True,
                    'daily_refresh_timestamp': timezone.now()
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
        loop, created = Loop.objects.update_or_create(
            user=user,
            defaults={'gender': request.data.get('gender', user.profile.gender)}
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
            my_gender = loop.gender
            # Use manual gender filter if provided
            if gender_filter in ['M', 'F']:
                target_gender = gender_filter
            elif "roulette" in intent.lower() or intent.lower().startswith("random opposite gender"):
                # Default opposite gender for Roulette if no specific filter
                target_gender = 'F' if my_gender == 'M' else 'M' if my_gender == 'F' else None

            # Extract requested mode (video or chat)
            if "video" in intent.lower() or mode_pref == 'video':
                mode = 'video'
                intent_filter = "random opposite gender video"
            else:
                mode = 'chat'
                intent_filter = "random opposite gender chat"
            
            if target_gender:
                # Build filtered query: look for target_gender OR 'O' (wildcard)
                query = active_loop.filter(
                    Q(gender=target_gender) | Q(gender='O'),
                    user__profile__current_intent__icontains=mode
                )

                # --- LOCATION FILTERS ---
                # 1. Legacy plain-text location
                if location_filter:
                    query = query.filter(user__profile__location__icontains=location_filter)

                # 2. Country filter (multiple allowed)
                if country_filter:
                    query = query.filter(user__profile__country__in=country_filter)

                # 3. Language filter (match ANY of the selected languages) — applied in
                #    Python below; SQLite can't do JSON `contains` (it crashed the search).

                # --- 4. DISTANCE FILTER: rough box in the database, exact check below ---
                # (Was a geohash prefix, but only the searcher ever got a geohash, so
                #  nobody else could pass it and the distance filter always found no one.)
                if distance_km > 0 and user.profile.latitude is not None and user.profile.longitude is not None:
                    box = distance_box(user.profile.latitude, user.profile.longitude, distance_km)
                    query = query.filter(user__profile__latitude__range=box[0], user__profile__longitude__range=box[1])

                if language_filter:
                    from matchmaking.engine import speaks_any
                    pool = list(query.select_related('user__profile').order_by('?')[:200])
                    potential_match = next((l for l in pool if speaks_any(l.user.profile, language_filter)), None)
                else:
                    potential_match = query.order_by('?').first()

                # 5. Final Distance verification (precise Haversine)
                if potential_match and distance_km > 0:
                    my_lat = getattr(user.profile, 'latitude', None)
                    my_lon = getattr(user.profile, 'longitude', None)
                    if my_lat is not None and my_lon is not None:
                        cand_lat = getattr(potential_match.user.profile, 'latitude', None)
                        cand_lon = getattr(potential_match.user.profile, 'longitude', None)
                        if cand_lat is None or cand_lon is None:
                            potential_match = None  # Candidate has no location, skip
                        elif haversine_km(my_lat, my_lon, cand_lat, cand_lon) > distance_km:
                            potential_match = None  # Too far away (unlikely with geohash but good for edge cases)

                if potential_match:
                    match = potential_match.user
                    custom_reason = "Neural Link: Found in the Roulette matrix."
                    Loop.objects.filter(user__in=[user, match]).delete()
                    # Log to History
                    MatchHistory.objects.get_or_create(user1=min(user, match, key=lambda u: u.id), user2=max(user, match, key=lambda u: u.id))
            else:
                # If they are 'Other', just match them with anyone else wanting the exact same match type
                potential_match = active_loop.filter(
                    user__profile__current_intent__iexact=intent_filter
                ).order_by('?').first()
                if potential_match:
                    match = potential_match.user
                    custom_reason = "Neural Link: Found in the Roulette matrix."
                    Loop.objects.filter(user__in=[user, match]).delete()
                    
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
                country_filter=country_filter,
                language_filter=language_filter,
                distance_km=distance_km,
                gender_filter=gender_filter,
                use_onboarding_data=use_onboarding_data,
                is_offline=is_offline,
                persona=is_persona,
            )
            if candidates_with_reasons == "NEEDS_LOCATION":
                return Response({
                    "status": "no_results",
                    "message": "To use the distance filter, allow location access in your browser (or tap Sync GPS on your profile), then search again.",
                })
            if candidates_with_reasons == "FILTERED_OUT":
                return Response({
                    "status": "no_results",
                    "message": "Nobody matches your filters yet. Try removing a filter (country, language, distance or gender).",
                })
            if candidates_with_reasons == "NO_ONLINE_CANDIDATES":
                return Response({
                    "status": "no_online_users",
                    "message": "Nobody is on Glysmork yet who can be matched. Try again later or invite people you know."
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

    def attempt_discovery(self, user, intent, country_filter=None, language_filter=None, distance_km=0, use_onboarding_data=False, is_offline=False, persona=False, gender_filter='A'):
        """
        AST Vector Search Engine: Parses intent into a strictly evaluated Boolean AST with numpy vector embeddings.
        """
        if country_filter is None: country_filter = []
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

        # --- PRE-FILTER: who can be found ---
        # People online right now (seen in the last 2 minutes), plus people who are
        # offline but allow it (available_for_offline_search, on by default with an
        # opt-out). Before, live search looked ONLY at people online in the last 2
        # minutes, so with few users it nearly always said "no one is online".
        from django.utils import timezone
        from datetime import timedelta
        two_mins_ago = timezone.now() - timedelta(minutes=2)
        if not is_offline:
            candidates_qs = candidates_qs.filter(
                Q(last_seen__gte=two_mins_ago) | Q(available_for_offline_search=True))
        else:
            candidates_qs = candidates_qs.filter(available_for_offline_search=True)

        # The distance filter needs YOUR location. Before, it was silently ignored when
        # you hadn't shared it, so the slider looked like it did nothing.
        if distance_km > 0 and (user_profile.latitude is None or user_profile.longitude is None):
            return "NEEDS_LOCATION"

        # Remember whether anyone was there before the filters, so an empty result can
        # say "nobody matches your filters" instead of "nobody is on Glysmork".
        any_filter = bool(country_filter or language_filter or distance_km > 0 or gender_filter in ('M', 'F'))
        pool_before_filters = candidates_qs.exists() if any_filter else True

        # --- PRE-FILTER: Gender (was only used by Roulette; Smart Search ignored it) ---
        if gender_filter in ('M', 'F'):
            candidates_qs = candidates_qs.filter(gender=gender_filter)

        # --- PRE-FILTER: Country (Multiple) ---
        if country_filter:
            candidates_qs = candidates_qs.filter(country__in=country_filter)

        # --- PRE-FILTER: Distance — rough box in the database; exact check further down ---
        if distance_km > 0:
            box = distance_box(user_profile.latitude, user_profile.longitude, distance_km)
            candidates_qs = candidates_qs.filter(latitude__range=box[0], longitude__range=box[1])

        # --- FILTER: Language (ANY of) — in Python; SQLite can't do JSON `contains` ---
        if language_filter:
            from matchmaking.engine import speaks_any
            candidates = [p for p in candidates_qs.order_by('-last_seen')[:1000]
                          if speaks_any(p, language_filter)][:MAX_CANDIDATES]
        else:
            # Most recently active first, so online people are always in the pool
            candidates = list(candidates_qs.order_by('-last_seen')[:MAX_CANDIDATES])

        # --- POST-FILTER: Distance (Haversine, Python-side) ---
        if distance_km > 0 and user_profile.latitude is not None and user_profile.longitude is not None:
            def within_range(p):
                if p.latitude is None or p.longitude is None:
                    return False
                return haversine_km(user_profile.latitude, user_profile.longitude, p.latitude, p.longitude) <= distance_km
            candidates = [p for p in candidates if within_range(p)]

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
                    "match_tags": ["matched_via_ast"],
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
    and the notification text is limited in length."""
    permission_classes = [IsAuthenticated]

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

class UpdateLocationView(APIView):
    """Update the logged-in user's latitude and longitude.
    SECURITY: the `username` field is ignored — you can only set your own location."""
    permission_classes = [IsAuthenticated]

    def post(self, request):
        username = request.user.username
        lat = request.data.get('latitude')
        lng = request.data.get('longitude')

        if lat is None or lng is None:
            return Response({"error": "latitude and longitude required"}, status=status.HTTP_400_BAD_REQUEST)

        try:
            from django.contrib.auth.models import User
            lat_f, lng_f = float(lat), float(lng)
            if not (-90 <= lat_f <= 90 and -180 <= lng_f <= 180):
                return Response({"error": "Invalid coordinates"}, status=status.HTTP_400_BAD_REQUEST)
            profile = request.user.profile
            profile.latitude = lat_f
            profile.longitude = lng_f
            
            # Generate Geohash for high-performance indexing
            from matchmaking.utils import geohash_encode
            profile.geohash = geohash_encode(profile.latitude, profile.longitude)
            
            profile.save()
            return Response({"status": "Location updated", "lat": lat, "lng": lng, "geohash": profile.geohash}, status=status.HTTP_200_OK)
        except (User.DoesNotExist, Profile.DoesNotExist):
            return Response({"error": f"User or Profile for {username} not found"}, status=status.HTTP_404_NOT_FOUND)
        except Exception as e:
            return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
