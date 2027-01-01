from rest_framework import generics, status
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated, AllowAny
from users.models import Profile, Report
from .serializers import ProfileSerializer, OnboardingQuizSerializer, adult_age_error
from django.contrib.auth import authenticate, login
from django.utils import timezone
from django.db.models import Count
from django.db.models import F as models_F
from django.contrib.auth.models import User
from datetime import timedelta
import os
import json
from dotenv import load_dotenv
from rest_framework_simplejwt.tokens import RefreshToken
from groq_client import groq_generate
from chat import limits
from chat.limits import limits as limited_by
from matchmaking.engine import get_embedding
from google.oauth2 import id_token
from google.auth.transport import requests as google_requests
import requests
import uuid

load_dotenv()

MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB


def sanitize_uploaded_image(uploaded_file):
    """
    SECURITY: accept only real JPEG/PNG/WEBP/GIF images and re-encode them.
    Re-encoding strips any embedded script/HTML (e.g. a renamed .html or .svg file),
    and the random .jpg/.png name means the server never serves it as HTML.
    Raises ValueError with a user-friendly message on bad input.
    """
    from io import BytesIO
    from PIL import Image
    from django.core.files.base import ContentFile

    if uploaded_file.size > MAX_IMAGE_BYTES:
        raise ValueError("Image is too large (max 5 MB).")
    try:
        probe = Image.open(uploaded_file)
        probe.verify()  # detects non-images / corrupted files
        uploaded_file.seek(0)
        img = Image.open(uploaded_file)
        if img.format not in ('JPEG', 'PNG', 'WEBP', 'GIF'):
            raise ValueError("Only JPEG, PNG, WEBP or GIF images are allowed.")
        if img.width * img.height > 40_000_000:
            raise ValueError("Image dimensions are too large.")
        img.load()
    except ValueError:
        raise
    except Exception:
        raise ValueError("The uploaded file is not a valid image.")

    has_alpha = img.mode in ('RGBA', 'LA', 'P')
    out = BytesIO()
    if has_alpha:
        img.convert('RGBA').save(out, format='PNG', optimize=True)
        ext = 'png'
    else:
        img.convert('RGB').save(out, format='JPEG', quality=88)
        ext = 'jpg'
    return ContentFile(out.getvalue(), name=f"{uuid.uuid4().hex}.{ext}")


# SECURITY: the anonymous `debug_cache` endpoint (dumped every cache key/value,
# including private session chat messages) has been removed.

class ProfileDetailView(generics.RetrieveUpdateAPIView):
    """
    Retrieve or update the user's profound profile.
    """
    queryset = Profile.objects.all()
    serializer_class = ProfileSerializer
    permission_classes = [IsAuthenticated]

    def get_throttles(self):
        has_photo = self.request.method in ('PUT', 'PATCH') and 'image' in getattr(self.request, 'FILES', {})
        return [t() for t in (limited_by('upload_hour', 'upload_day') if has_photo else limited_by())]

    def get_object(self):
        # We always return the profile of the requesting user for updates
        # Auto-create profile if it doesn't exist (e.g., for terminal-created superusers)
        profile, created = Profile.objects.get_or_create(user=self.request.user)
        # New day? Zero yesterday's search counters before showing them.
        from users import quota
        quota.reset_if_new_day(profile)
        # SECURITY: removed the "auto-grant superuser by email/username" block.
        # Emails are not verified at signup, so anyone could register with that email and become admin.
        # Grant admin once on the server with:  python manage.py createsuperuser  (or the Django admin).
        return profile

def profile_view_limits(request, username):
    """Opening OTHER people's profiles is limited per minute, hour and day, so one account
    can't quietly copy the whole member list. Your own profile is never counted."""
    own = request.user.is_authenticated and request.user.username == username
    return limited_by() if own else limited_by('profile_view', 'profile_view_hour', 'profile_view_day')


class PublicProfileView(generics.RetrieveUpdateAPIView):
    """
    Retrieve a member's profile by username. Members only: logged-out visitors used to be
    able to read anyone's age, gender, online status and AI personality profile (audit A9/F7).
    PATCH is allowed only for the owner (enforced in update).
    """
    queryset = Profile.objects.all()
    serializer_class = ProfileSerializer
    permission_classes = [IsAuthenticated]
    lookup_field = 'user__username'
    lookup_url_kwarg = 'username'

    def get_throttles(self):
        return [t() for t in profile_view_limits(self.request, self.kwargs.get('username'))]

    def update(self, request, *args, **kwargs):
        # Only allow the owner to update their own profile
        instance = self.get_object()
        if not request.user.is_authenticated or request.user != instance.user:
            return Response({'error': 'Not authorized to edit this profile.'}, status=status.HTTP_403_FORBIDDEN)
        return super().update(request, *args, **kwargs)


class AIOnboardingQuizView(APIView):
    """
    Handles the submission of the profound onboarding questionnaire.
    Uses AI to analyze for "cap" (lies) and generates the psychological profile.
    Enforces a strict 1-week cooldown.
    """
    # SECURITY: must be logged in; the profile is always the caller's own (never a `username` from the body).
    permission_classes = [IsAuthenticated]

    def post(self, request, *args, **kwargs):
        profile, _ = Profile.objects.get_or_create(user=request.user)

        # Check Cooldown Limit (2 times per week)
        today = timezone.localtime(timezone.now()).date()
        if not profile.weekly_quiz_reset_date or (today - profile.weekly_quiz_reset_date).days >= 7:
            profile.weekly_quiz_attempts = 0
            profile.weekly_quiz_reset_date = today
            profile.save(update_fields=['weekly_quiz_attempts', 'weekly_quiz_reset_date'])
            
        if profile.weekly_quiz_attempts >= 2:
            days_left = 7 - (today - profile.weekly_quiz_reset_date).days
            return Response(
                {"error": f"You can only take the analysis quiz twice a week. Try again in {max(1, days_left)} days."},
                status=status.HTTP_429_TOO_MANY_REQUESTS
            )

        serializer = OnboardingQuizSerializer(data=request.data)
        if serializer.is_valid():
            answers = serializer.validated_data.get('answers')
            connection_preferences = serializer.validated_data.get('connection_preferences', {})
            interests = serializer.validated_data.get('interests', [])
            expertise = serializer.validated_data.get('expertise', [])

            # --- AI LIE DETECTOR & ANALYSIS ("The Cap Test") ---
            try:
                prompt = f"""
                You are a ruthless, highly intelligent psychological analyzer assessing a user for a profound matchmaking platform.
                The user has submitted these answers to deep questions: {json.dumps(answers)}
                
                Task: The Profound Profile & Persona Image.
                Generate a deep psychological profile identifying their core traits, attachment style, communication style, and key strengths/growth areas.
                Also extract a list of their interests and areas of expertise from their answers.
                Finally, craft a highly stylistic text prompt that an AI Image Generator could use to create an abstract, neo-digital visual representation of this person's "soul". Keep the prompt under 50 words.
                
                Respond ONLY in valid JSON format matching this schema:
                {{
                    "psychological_profile": {{
                        "core_traits": ["string"],
                        "attachment_style": "string",
                        "communication_style": "string",
                        "deep_analysis": "string"
                    }},
                    "extracted_interests": ["string"],
                    "extracted_expertise": ["string"],
                    "image_prompt_for_persona": "string"
                }}
                Return ONLY the JSON. No markdown, no preamble.
                """
                def _parse(text):
                    text = (text or '').replace("```json", "").replace("```", "").strip()
                    if not text.startswith('{') and '{' in text and '}' in text:
                        text = text[text.index('{'): text.rindex('}') + 1]
                    data = json.loads(text)
                    if not isinstance(data, dict) or not data.get("psychological_profile"):
                        raise ValueError("analysis missing psychological_profile")
                    return data

                try:
                    analysis = None
                    raw = ''
                    # 2 attempts: the reasoning model occasionally answers with prose / a
                    # refusal instead of JSON; a plain "JSON only" retry fixes that.
                    for attempt in range(2):
                        try:
                            if attempt == 0:
                                raw = groq_generate(prompt)
                            else:
                                raw = groq_generate(
                                    prompt,
                                    system="You are a helpful assistant that summarises a user's own self-description "
                                           "for their profile. Reply with a single valid JSON object only.",
                                    temperature=0.3,
                                )
                            analysis = _parse(raw)
                            break
                        except Exception as parse_err:
                            print(f"Quiz analysis attempt {attempt + 1} unusable: {parse_err}; "
                                  f"reply started with: {str(raw)[:80]!r}")
                            if attempt == 1:
                                raise
                except Exception as e:
                    # Before: a canned "Analytical / Observant / Independent" profile with
                    # interests "Tech, Philosophy, Discovery" was SAVED as if it were real
                    # (and used up a weekly attempt) — those users then got meaningless
                    # search and Persona matches. Now: save nothing, ask to retry.
                    print(f"Groq Analysis Error: {e}. Not saving a fake profile.")
                    return Response(
                        {"error": "Our analysis service is busy right now. Please try again in a minute — "
                                  "this attempt was not counted."},
                        status=status.HTTP_503_SERVICE_UNAVAILABLE,
                    )
                
                # Generate actual image URL via Pollinations
                import urllib.parse
                base_prompt = analysis.get("image_prompt_for_persona", "A mysterious abstract digital consciousness")
                # Add stylistic modifiers for that premium 'Unique' look
                style_modifiers = ", neo-digital, abstract glassmorphism, ethereal glowing aura, professional concept art, 8k resolution"
                encoded_prompt = urllib.parse.quote(base_prompt + style_modifiers)
                seed = timezone.now().microsecond # randomize output
                pollinations_url = f"https://pollinations.ai/p/{encoded_prompt}?width=512&height=512&seed={seed}&nologo=true"

                # If they passed, update Profile
                interests_list = interests or analysis.get("extracted_interests", [])
                expertise_list = expertise or analysis.get("extracted_expertise", [])
                
                profile.psychological_profile = analysis.get("psychological_profile", {})
                profile.self_reported_traits = answers
                profile.connection_preferences = connection_preferences
                profile.interests = interests_list
                profile.expertise_areas = expertise_list

                # Generate embeddings for neural search: one vector per item, so someone
                # with many interests still matches strongly on each of them
                try:
                    from matchmaking.engine import refresh_profile_embeddings
                    refresh_profile_embeddings(profile, save=False)
                except Exception as emb_e:
                    print(f"DEBUG: Embedding failed for user {profile.user.username}: {emb_e}")

                profile.persona_image_url = pollinations_url
                profile.last_quiz_taken = timezone.now()
                profile.weekly_quiz_attempts += 1
                profile.is_verified = True  # Mark them as verified so they appear in matchmaking
                profile.save()
                # Download the avatar once so profile pages don't wait ~8 s on pollinations.ai
                from users.persona_image import cache_persona_image_later
                cache_persona_image_later(profile.id, pollinations_url)

                # Recalculate trust score to ensure it reflects the latest baseline
                from users.trust import calculate_trust_score
                calculate_trust_score(profile.user.id)
                profile.refresh_from_db()

                return Response({
                    "message": "Profound analysis complete. Profile updated.", 
                    "profile": profile.psychological_profile,
                    "persona_image_url": profile.persona_image_url
                }, status=status.HTTP_200_OK)

            except Exception as e:
                # Fallback if API fails
                return Response({"error": f"AI Analysis failed: {str(e)}"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class ImprovementBotView(APIView):
    """
    AI-powered Improvement Bot. Analyzes the user's profound profile data 
    and provides deeply personalized advice to help them grow, improve, 
    or achieve a specific goal they describe.
    """
    permission_classes = [IsAuthenticated]
    throttle_classes = limited_by('ai_bot', 'ai_bot_day')   # each use is a paid AI call

    def post(self, request, *args, **kwargs):
        profile = request.user.profile
        # Length limits: the whole text is sent to the AI and paid for by the word.
        user_message = str(request.data.get('message') or '').strip()[:2000]
        conversation_history = request.data.get('history', [])
        if not isinstance(conversation_history, list):
            conversation_history = []
        conversation_history = [m for m in conversation_history[-10:] if isinstance(m, dict)]

        if not user_message:
            return Response(
                {"error": "Please provide a message or goal you want advice on."},
                status=status.HTTP_400_BAD_REQUEST
            )

        # Build rich context from the user's analyzed data
        profile_context = {
            "psychological_profile": profile.psychological_profile or {},
            "self_reported_traits": profile.self_reported_traits or {},
            "connection_preferences": profile.connection_preferences or {},
            "interests": profile.interests or [],
            "expertise_areas": profile.expertise_areas or [],
            "age": profile.age,
            "bio": profile.bio,
        }

        # Format conversation history for multi-turn context
        history_text = ""
        for msg in conversation_history[-10:]:  # Last 10 messages for token efficiency
            role = str(msg.get("role", "user"))[:20]
            content = str(msg.get("content", ""))[:2000]
            history_text += f"\n{role.upper()}: {content}"

        try:
            system_prompt = "You are the Improvement Bot — a brutally honest, deeply intelligent AI life coach embedded in a profound human-analysis platform."
            prompt = f"""
            You have access to this user's deep psychological profile:
            
            PSYCHOLOGICAL PROFILE: {json.dumps(profile_context['psychological_profile'])}
            SELF-REPORTED TRAITS: {json.dumps(profile_context['self_reported_traits'])}
            CONNECTION PREFERENCES: {json.dumps(profile_context['connection_preferences'])}
            INTERESTS: {json.dumps(profile_context['interests'])}
            EXPERTISE: {json.dumps(profile_context['expertise_areas'])}
            USER AGE: {profile_context['age']}
            USER BIO: {profile_context['bio']}
            
            CONVERSATION HISTORY:{history_text}
            
            USER'S CURRENT MESSAGE: {user_message}
            
            INSTRUCTIONS:
            - Use the psychological profile data to give DEEPLY PERSONALIZED advice. Reference their specific traits, attachment style, and patterns.
            - Be honest and direct. Don't sugarcoat. But be constructive — always provide actionable steps.
            - If the user asks about self-improvement, relationships, career, mental health, or any goal — tailor advice using the data you have about them.
            - If their profile is empty (they haven't taken the quiz yet), encourage them to complete the onboarding analysis first for better advice, but still help with general guidance.
            - Keep responses concise but impactful. Use short paragraphs.
            - End with 1-3 specific, actionable steps they can take TODAY.
            
            Respond naturally as a conversation partner, not as a JSON object.
            """

            try:
                bot_response = groq_generate(prompt, system=system_prompt)
            except Exception as e:
                print(f"Improvement Bot Groq Error: {e}. Using mock fallback.")
                bot_response = "I'm currently reflecting on your profile insights. A good first step for today would be to reach out to one person who shares your core interests."

            return Response({
                "response": bot_response,
                "has_profile_data": bool(profile.psychological_profile),
            }, status=status.HTTP_200_OK)

        except Exception as e:
            return Response(
                {"error": f"Improvement Bot encountered an error: {str(e)}"},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )


class GoogleLoginView(APIView):
    """
    Verifies a Google ID token and returns JWT access/refresh tokens.
    If the user doesn't exist, a new account is created and marked as verified.
    """
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = limited_by('login')

    def post(self, request):
        token = request.data.get('id_token')
        if not token:
            return Response({"error": "Google ID token required"}, status=status.HTTP_400_BAD_REQUEST)

        client_id = os.environ.get('GOOGLE_CLIENT_ID')
        if not client_id:
            # SECURITY: without a client id Google's library skips the audience check,
            # meaning a token issued to ANY app would be accepted. Fail closed.
            return Response({"error": "Google login is not configured on the server."},
                            status=status.HTTP_503_SERVICE_UNAVAILABLE)

        try:
            # Verify the ID token (signature, expiry and audience == our client id)
            idinfo = id_token.verify_oauth2_token(token, google_requests.Request(), client_id)

            # SECURITY: only trust emails Google has verified, since we link accounts by email.
            if not idinfo.get('email') or not idinfo.get('email_verified'):
                return Response({"error": "Your Google email address is not verified."},
                                status=status.HTTP_401_UNAUTHORIZED)

            # ID token is valid. Get user details.
            email = idinfo['email']
            first_name = idinfo.get('given_name', '')
            last_name = idinfo.get('family_name', '')
            google_id = idinfo['sub']

            # Find or create user
            user, created = User.objects.get_or_create(email=email, defaults={
                'username': email.split('@')[0] + "_" + str(uuid.uuid4())[:4], # unique username
                'first_name': first_name,
                'last_name': last_name
            })

            # Update profile verification
            profile, _ = Profile.objects.get_or_create(user=user)
            profile.is_verified = True
            profile.auth_provider = 'google'
            profile.save()

            from users.moderation import is_suspended, SUSPENDED_MESSAGE, SUSPENDED_CODE
            if is_suspended(user):
                return Response({"error": SUSPENDED_MESSAGE, "code": SUSPENDED_CODE}, status=status.HTTP_403_FORBIDDEN)

            # Generate tokens
            refresh = RefreshToken.for_user(user)
            
            return Response({
                "message": "Google login successful",
                "refresh": str(refresh),
                "access": str(refresh.access_token),
                "user": {
                    "username": user.username,
                    "email": user.email,
                    "is_verified": profile.is_verified,
                    "is_new_user": created,
                    # Same test the onboarding page uses: no psychological profile yet = quiz not done.
                    "needs_onboarding": not profile.psychological_profile
                }
            }, status=status.HTTP_200_OK)

        except ValueError as e:
            # Invalid token
            return Response({"error": f"Invalid Google token: {str(e)}"}, status=status.HTTP_401_UNAUTHORIZED)
        except Exception as e:
            return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class FacebookLoginView(APIView):
    """
    Verifies a Facebook access token and returns JWT access/refresh tokens.
    """
    permission_classes = [AllowAny]
    throttle_classes = limited_by('login')

    def post(self, request):
        access_token = request.data.get('access_token')
        if not access_token:
            return Response({"error": "Facebook access token required"}, status=status.HTTP_400_BAD_REQUEST)

        # SECURITY: confirm the token was issued to OUR Facebook app. Without this check,
        # a token from any other Facebook app (e.g. a malicious quiz app) could log into
        # the Glysmork account that has the same email.
        fb_app_id = os.environ.get('FACEBOOK_APP_ID')
        fb_app_secret = os.environ.get('FACEBOOK_APP_SECRET')
        if not fb_app_id or not fb_app_secret:
            return Response({"error": "Facebook login is not configured on the server."},
                            status=status.HTTP_503_SERVICE_UNAVAILABLE)

        try:
            debug = requests.get(
                "https://graph.facebook.com/debug_token",
                params={"input_token": access_token, "access_token": f"{fb_app_id}|{fb_app_secret}"},
                timeout=10,
            ).json().get('data', {})
            if not debug.get('is_valid') or str(debug.get('app_id')) != str(fb_app_id):
                return Response({"error": "Invalid Facebook token."}, status=status.HTTP_401_UNAUTHORIZED)

            # Token is ours — fetch the profile
            fb_response = requests.get(
                "https://graph.facebook.com/me",
                params={"fields": "id,name,email,first_name,last_name", "access_token": access_token},
                timeout=10,
            )
            fb_data = fb_response.json()

            if 'error' in fb_data:
                return Response({"error": f"Invalid Facebook token: {fb_data['error'].get('message')}"}, status=status.HTTP_401_UNAUTHORIZED)

            email = fb_data.get('email')
            # Facebook allows accounts without emails (phone numbers). We need an email for our User model.
            if not email:
                 # Fallback to id-based email if not provided
                 email = f"{fb_data['id']}@facebook.com"

            first_name = fb_data.get('first_name', '')
            last_name = fb_data.get('last_name', '')

            # Find or create user
            user, created = User.objects.get_or_create(email=email, defaults={
                'username': email.split('@')[0] + "_fb_" + str(uuid.uuid4())[:4],
                'first_name': first_name,
                'last_name': last_name
            })

            # Update profile verification
            profile, _ = Profile.objects.get_or_create(user=user)
            profile.is_verified = True
            profile.auth_provider = 'facebook'
            profile.save()

            from users.moderation import is_suspended, SUSPENDED_MESSAGE, SUSPENDED_CODE
            if is_suspended(user):
                return Response({"error": SUSPENDED_MESSAGE, "code": SUSPENDED_CODE}, status=status.HTTP_403_FORBIDDEN)

            # Generate tokens
            refresh = RefreshToken.for_user(user)
            
            return Response({
                "message": "Facebook login successful",
                "refresh": str(refresh),
                "access": str(refresh.access_token),
                "user": {
                    "username": user.username,
                    "email": user.email,
                    "is_verified": profile.is_verified,
                    "is_new_user": created,
                    # Same test the onboarding page uses: no psychological profile yet = quiz not done.
                    "needs_onboarding": not profile.psychological_profile
                }
            }, status=status.HTTP_200_OK)

        except Exception as e:
            return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class LoginView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = limited_by('login')

    def post(self, request):
        username = request.data.get('username')
        password = request.data.get('password')
        # Password guessing: after repeated wrong passwords this account name is locked for a while.
        ip = limits.client_ip(request)
        if limits.login_blocked(username, ip):
            return Response({"error": limits.LOCKED_MESSAGE, "code": "login_locked"},
                            status=status.HTTP_429_TOO_MANY_REQUESTS)
        user = authenticate(request, username=username, password=password)
        if user is None:
            limits.login_failed(username, ip)
        else:
            limits.login_succeeded(username, ip)
        
        if user is not None:
            from users.moderation import is_suspended, SUSPENDED_MESSAGE, SUSPENDED_CODE
            if is_suspended(user):
                return Response({"error": SUSPENDED_MESSAGE, "code": SUSPENDED_CODE}, status=status.HTTP_403_FORBIDDEN)
            # We don't really need to login(request, user) if we just use JWT,
            # but keeping it doesn't hurt unless we want statelessness. Let's keep it.
            login(request, user)
            refresh = RefreshToken.for_user(user)
            return Response({
                "message": "Login successful",
                "refresh": str(refresh),
                "access": str(refresh.access_token),
                "user": {
                    "username": user.username,
                    "email": user.email,
                }
            }, status=status.HTTP_200_OK)
        return Response({"error": "Invalid credentials"}, status=status.HTTP_401_UNAUTHORIZED)


class RegisterView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = limited_by('register', 'register_hour')

    def post(self, request):
        print("DEBUG: RegisterView.post started")
        from django.contrib.auth.models import User
        
        username = request.data.get('username')
        email = request.data.get('email')
        password = request.data.get('password')
        gender = request.data.get('gender', 'O')
        age = request.data.get('age', 18)

        if not username or not email or not password:
            return Response({"error": "Username, email, and password are required."}, status=status.HTTP_400_BAD_REQUEST)

        # Glysmork is for adults only (Terms of Service, section 3). Check on the server,
        # not just in the browser, and don't quietly assume 18 when no age is sent.
        age_error = adult_age_error(age if 'age' in request.data else None)
        if age_error:
            return Response({"error": age_error}, status=status.HTTP_400_BAD_REQUEST)
        if not request.data.get('confirmed_adult'):
            return Response({"error": "Please confirm that you are 18 or older."}, status=status.HTTP_400_BAD_REQUEST)
        if not request.data.get('consent_ai_processing'):
            return Response({"error": "Please agree to AI processing of your answers; matching needs it."}, status=status.HTTP_400_BAD_REQUEST)

        # The password rules in settings were never applied: "1" was accepted as a password.
        from django.contrib.auth.password_validation import validate_password
        from django.core.exceptions import ValidationError as PasswordError
        try:
            validate_password(str(password), user=User(username=str(username), email=str(email)))
        except PasswordError as e:
            return Response({"error": " ".join(e.messages)}, status=status.HTTP_400_BAD_REQUEST)

        if User.objects.filter(username=username).exists():
            return Response({"error": "Username already exists."}, status=status.HTTP_400_BAD_REQUEST)

        if User.objects.filter(email=email).exists():
            return Response({"error": "Email already exists."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            # Create the base user
            user = User.objects.create_user(
                username=username,
                email=email,
                password=password
            )
            
            # Update the profile (which is usually auto-created by a Django signal)
            print("DEBUG: RegisterView.post - update profile")
            # Use the profile object cached on `user` (created by the post_save signal). A separate
            # copy from get_or_create() was overwritten moments later when login() saved the user
            # and the signal re-saved the stale cached copy: age, gender (and consent) were lost.
            profile = getattr(user, 'profile', None) or Profile.objects.get_or_create(user=user)[0]
            profile.gender = gender
            profile.age = int(age)  # already checked by adult_age_error above
            from .serializers import CONSENT_VERSION
            profile.consent_given_at = timezone.now()
            profile.consent_version = CONSENT_VERSION
            profile.consent_ai_processing = True
            profile.save()

            # Automatically log the user in after registration
            print("DEBUG: RegisterView.post - login")
            login(request, user)
            
            print("DEBUG: RegisterView.post - generate tokens")
            refresh = RefreshToken.for_user(user)
            print("DEBUG: RegisterView.post - return success")
            return Response({
                "message": "Registration successful",
                "refresh": str(refresh),
                "access": str(refresh.access_token),
                "user": {
                    "username": user.username,
                    "email": user.email,
                }
            }, status=status.HTTP_201_CREATED)
            
        except Exception as e:
            print(f"Registration failed: {e!r}")   # details stay in the server log, not in the reply
            return Response({"error": "Registration failed. Please try again."}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class OnlineCountView(APIView):
    """Returns the count of currently online users."""
    permission_classes = [AllowAny]

    def get(self, request):
        # Before: loaded EVERY profile and checked them one by one in Python on every call
        # (2.4 s per call at 20k users), and every dashboard calls this repeatedly.
        # Now: two COUNT queries, cached for 10 s and shared by all users.
        from django.contrib.auth.models import User
        from django.core.cache import cache
        data = cache.get('online_count_v2')
        if data is None:
            cutoff = timezone.now() - timedelta(minutes=1)   # same window as Profile.is_online()
            data = {
                "online_count": Profile.objects.filter(last_seen__gte=cutoff).count(),
                "total_users": User.objects.count(),
            }
            cache.set('online_count_v2', data, 10)
        return Response(data)


class HeartbeatView(APIView):
    """Frontend pings this every 30s to keep last_seen fresh."""
    # SECURITY: only the logged-in user can mark *themselves* online (the `username` field is ignored).
    permission_classes = [IsAuthenticated]

    def post(self, request):
        Profile.objects.filter(user=request.user).update(last_seen=timezone.now())
        return Response({'status': 'ok'})



class AnalyticsView(APIView):
    """
    Returns site-wide analytics for the dashboard.
    """
    permission_classes = [AllowAny] # Allow all to see the hub metrics

    def get(self, request, *args, **kwargs):
        # This page is open to everyone and reads every profile. Keep one copy for 5 minutes
        # so it can't be used to keep the database busy.
        from django.core.cache import cache
        cached = cache.get('hub_analytics_v1')
        if cached is not None:
            return Response(cached)
        data = self._build()
        cache.set('hub_analytics_v1', data, 300)
        return Response(data)

    def _build(self):
        now = timezone.now()
        one_week_ago = now - timedelta(days=7)
        five_minutes_ago = now - timedelta(minutes=5)

        total_users = Profile.objects.count()
        active_users = Profile.objects.filter(last_seen__gte=five_minutes_ago).count()

        # Gender Distribution
        gender_data = Profile.objects.values('gender').annotate(count=Count('gender'))
        gender_map = {
            'M': 'Male',
            'F': 'Female',
            'O': 'Other'
        }
        gender_stats = {gender_map.get(item['gender'], 'Unknown'): item['count'] for item in gender_data}

        # Time-series: Joins over past 7 days
        growth_stats = []
        for i in range(7):
            date = (now - timedelta(days=i)).date()
            count = User.objects.filter(date_joined__date=date).count()
            growth_stats.append({
                "date": date.strftime("%Y-%m-%d"),
                "joins": count
            })
        growth_stats.reverse()

        # Interests & Expertise Aggregation
        import collections
        all_interests = Profile.objects.exclude(interests=None).values_list('interests', flat=True)
        interest_counts = collections.Counter()
        for interests_list in all_interests:
            if isinstance(interests_list, list):
                interest_counts.update(interests_list)
        top_interests = dict(interest_counts.most_common(10))

        all_expertise = Profile.objects.exclude(expertise_areas=None).values_list('expertise_areas', flat=True)
        expertise_counts = collections.Counter()
        for expertise_list in all_expertise:
            if isinstance(expertise_list, list):
                expertise_counts.update(expertise_list)
        top_expertise = dict(expertise_counts.most_common(10))

        return {
            "total_users": total_users,
            "active_users": active_users,
            "gender_distribution": gender_stats,
            "growth_trends": growth_stats,
            "top_interests": top_interests,
            "top_expertise": top_expertise
        }

from rest_framework.permissions import IsAdminUser
from django.db.models import Sum

class AdminAnalyticsView(APIView):
    """
    Returns private admin analytics, specifically for Phase 1 beta tracking.
    Requires is_staff=True.
    """
    permission_classes = [IsAdminUser]

    def get(self, request, *args, **kwargs):
        from users.models import Report, Profile
        from room.models import Room, Message
        from wallet.models import Payment

        now = timezone.now()
        one_day_ago = now - timedelta(days=1)
        seven_days_ago = now - timedelta(days=7)

        # 1. Retention Metrics (Estimated)
        # Users joined exactly ~1 day ago vs seen today
        joined_yesterday = Profile.objects.filter(user__date_joined__date=one_day_ago.date())
        day_1_retained = joined_yesterday.filter(last_seen__gte=one_day_ago).count()
        total_yesterday = joined_yesterday.count()
        day_1_retention = f"{(day_1_retained / total_yesterday * 100):.1f}%" if total_yesterday > 0 else "0%"

        joined_week_ago = Profile.objects.filter(user__date_joined__date=seven_days_ago.date())
        day_7_retained = joined_week_ago.filter(last_seen__gte=seven_days_ago).count()
        total_week_ago = joined_week_ago.count()
        day_7_retention = f"{(day_7_retained / total_week_ago * 100):.1f}%" if total_week_ago > 0 else "0%"

        # 2. Toxicity Index
        total_reports = Report.objects.count()
        banned_users = Profile.objects.filter(is_banned=True).count()
        flagged_users = Profile.objects.filter(flagged_for_review=True).count()

        # 3. Matchmaking Quality
        total_rooms = Room.objects.count()
        total_messages = Message.objects.count()
        qualifying_sessions = Profile.objects.aggregate(total=Sum('qualifying_sessions'))['total'] or 0

        # 4. Financials & Costs
        total_revenue = Payment.objects.filter(status__iexact='success').aggregate(total=Sum('amount'))['total'] or 0.00
        
        # Cost heuristic: LLM calls during Onboarding quiz per user
        # Onboarding averages 6 API calls (one per question + final summarization).
        total_users = Profile.objects.count()
        api_calls_estimate = (total_users * 6)
        projected_api_cost_usd = float(api_calls_estimate) * 0.001 # $0.001 per call avg
        
        profit_inr = float(total_revenue) - (projected_api_cost_usd * 83.0) # Approx conversion

        # 5. Advanced Analytics
        from wallet.models import Subscription
        plan_purchases = list(Subscription.objects.values('plan__name').annotate(count=Count('id')))
        onboarding_completed = Profile.objects.filter(last_quiz_taken__isnull=False).count()
        average_profit_per_person = profit_inr / total_users if total_users > 0 else 0

        ai_searches = Profile.objects.aggregate(total=Sum('daily_ai_llm_searches'))['total'] or 0
        standard_searches = Profile.objects.aggregate(total=Sum('daily_standard_searches'))['total'] or 0
        roulette_searches = Profile.objects.aggregate(total=Sum('daily_roulette_searches'))['total'] or 0

        return Response({
            "retention": {
                "day_1": day_1_retention,
                "day_7": day_7_retention
            },
            "toxicity": {
                "total_reports": total_reports,
                "banned_users": banned_users,
                "flagged_users": flagged_users
            },
            "engagement": {
                "total_rooms": total_rooms,
                "total_messages": total_messages,
                "qualifying_sessions": qualifying_sessions
            },
            "financials": {
                "total_revenue_inr": float(total_revenue),
                "projected_api_cost_usd": projected_api_cost_usd,
                "estimated_profit_inr": profit_inr
            },
            "advanced": {
                "plan_purchases": plan_purchases,
                "onboarding_completed": onboarding_completed,
                "average_profit_per_person_inr": average_profit_per_person,
                "searches_today": {
                    "ai": ai_searches,
                    "standard": standard_searches,
                    "roulette": roulette_searches
                }
            },
            "matchmaking_engine": self._get_match_stats()
        })

    def _get_match_stats(self):
        """Safely import and return matchmaking engine stats."""
        try:
            from matchmaking.engine import MATCH_STATS
            gemini_key = os.environ.get('GEMINI_API_KEY', '')
            return {
                "gemini_key_configured": bool(gemini_key),
                "gemini_key_preview": f"{gemini_key[:8]}..." if gemini_key else "NOT SET",
                **MATCH_STATS
            }
        except Exception:
            return {
                "gemini_key_configured": False,
                "gemini_key_preview": "IMPORT_ERROR",
                "embedding_calls": 0,
                "embedding_successes": 0,
                "embedding_failures": 0,
                "fallback_keyword_used": 0,
                "total_searches": 0,
                "total_candidates_scored": 0,
                "matches_returned": 0,
            }


class ImageUploadView(APIView):
    """
    Endpoint to upload a real profile photo.
    """
    permission_classes = [IsAuthenticated]
    throttle_classes = limited_by('upload_hour', 'upload_day')

    def post(self, request, *args, **kwargs):
        profile = request.user.profile
        if 'image' not in request.FILES:
            return Response({"error": "No image provided."}, status=status.HTTP_400_BAD_REQUEST)
        
        image_file = request.FILES['image']
        try:
            safe_file = sanitize_uploaded_image(image_file)
        except ValueError as e:
            return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        profile.image = safe_file
        profile.save()
        
        return Response({
            "message": "Profile photo updated successfully.",
            "image_url": profile.image.url
        }, status=status.HTTP_200_OK)


class TrustScoreView(APIView):
    """
    Returns only the user's trust score, tier, and badge visibility status.
    Members only; whether an account is flagged for moderator review is shown to staff only (audit A9/F7).
    """
    permission_classes = [IsAuthenticated]

    def get_throttles(self):
        return [t() for t in profile_view_limits(self.request, self.kwargs.get('username'))]

    def get(self, request, username, *args, **kwargs):
        from django.contrib.auth.models import User
        try:
            user = User.objects.get(username=username)
            profile = getattr(user, 'profile', None)
            if not profile:
                return Response({"error": "User profile not found."}, status=status.HTTP_404_NOT_FOUND)
            
            data = {
                "trust_score": profile.trust_score,
                "trust_tier": profile.trust_tier,
                "badge_visible": profile.trust_score >= 80,
            }
            if request.user.is_staff:
                data["flagged"] = profile.flagged_for_review
            return Response(data, status=status.HTTP_200_OK)
        except User.DoesNotExist:
            return Response({"error": "User not found."}, status=status.HTTP_404_NOT_FOUND)


class ReportUserView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = limited_by('report_day')

    def post(self, request, username, *args, **kwargs):
        from django.contrib.auth.models import User
        from users.models import Report
        try:
            target_user = User.objects.get(username=username)
            if target_user == request.user:
                return Response({"error": "Cannot report yourself."}, status=status.HTTP_400_BAD_REQUEST)
                
            reason = (request.data.get('reason') or 'No reason provided')[:1000]
            # One open report per person: pressing Report again only adds the new reason,
            # so a single member can't push someone toward automatic suspension.
            existing = Report.objects.filter(reporter=request.user, reported_user=target_user, status='pending').first()
            if existing:
                existing.reason = f"{existing.reason}\n---\n{reason}"[:5000]
                existing.save(update_fields=['reason'])
                if not existing.is_urgent:
                    from users.moderation import handle_new_report
                    handle_new_report(existing)
                return Response({"message": "Thanks, we've added this to your earlier report."}, status=status.HTTP_200_OK)
            new_report = Report.objects.create(reporter=request.user, reported_user=target_user, reason=reason)
            from users.moderation import handle_new_report
            handle_new_report(new_report)
            Profile.objects.filter(user=target_user).update(reports_received=models_F('reports_received') + 1)

            from users.moderation import check_auto_suspend
            check_auto_suspend(target_user)
            
            from users.trust import apply_trust_event
            apply_trust_event(target_user.id, 'reported', 0, f"Reported by {request.user.username} for {reason}")
            
            return Response({"message": f"User {username} has been reported."}, status=status.HTTP_201_CREATED)
        except User.DoesNotExist:
            return Response({"error": "User not found."}, status=status.HTTP_404_NOT_FOUND)


class BlockUserView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = limited_by('block_day')

    def post(self, request, username, *args, **kwargs):
        from django.contrib.auth.models import User
        from users.models import Block
        try:
            target_user = User.objects.get(username=username)
            if target_user == request.user:
                return Response({"error": "Cannot block yourself."}, status=status.HTTP_400_BAD_REQUEST)
                
            # The Block model has no `reason` column; passing one made every block request crash.
            Block.objects.get_or_create(blocker=request.user, blocked_user=target_user)
            
            from users.trust import apply_trust_event
            apply_trust_event(target_user.id, 'blocked', 0, f"Blocked by {request.user.username}")
            
            # Future: Delete ongoing sessions or friend requests related to this block if necessary.
            return Response({"message": f"User {username} has been blocked."}, status=status.HTTP_201_CREATED)
        except User.DoesNotExist:
            return Response({"error": "User not found."}, status=status.HTTP_404_NOT_FOUND)

from rest_framework.permissions import IsAdminUser

class AdminReportListView(APIView):
    permission_classes = [IsAdminUser]
    
    def get(self, request):
        from users.models import Report
        reports = Report.objects.filter(status='pending').order_by('-timestamp')
        data = []
        for r in reports:
            data.append({
                "id": r.id,
                "reporter": r.reporter.username,
                "reported_user": r.reported_user.username,
                "reason": r.reason,
                "timestamp": r.timestamp.isoformat(),
                "status": r.status
            })
        return Response(data)

class AdminReportContextView(APIView):
    permission_classes = [IsAdminUser]

    def get(self, request, report_id):
        from users.models import Report
        from room.models import Room, Message
        from django.db.models import Q
        try:
            report = Report.objects.get(id=report_id)
        except Report.DoesNotExist:
            return Response({"error": "Report not found"}, status=status.HTTP_404_NOT_FOUND)

        # Find any room between the two
        rooms = Room.objects.filter(users=report.reporter).filter(users=report.reported_user)
        if not rooms.exists():
            return Response({"messages": []})
            
        messages = Message.objects.filter(room__in=rooms).order_by('date')
        
        data = []
        for m in messages:
            data.append({
                "sender": m.user.username,
                "text": m.value,
                "timestamp": m.date.isoformat(),
            })
        return Response({"messages": data})

class AdminBanUserView(APIView):
    permission_classes = [IsAdminUser]

    def post(self, request):
        from django.contrib.auth.models import User
        username = request.data.get('username')
        try:
            user = User.objects.get(username=username)
            profile = user.profile
            from users.moderation import suspend, reopen
            if profile.is_banned:
                reopen(user)   # support reopened the account; report count starts again
            else:
                suspend(user)
            profile.refresh_from_db()

            return Response({"message": f"User {username} ban status updated to {profile.is_banned}", "is_banned": profile.is_banned})
        except User.DoesNotExist:
            return Response({"error": "User not found"}, status=status.HTTP_404_NOT_FOUND)



class DeleteAccountView(APIView):
    """
    Lets a user delete their own account (DPDP Act right to erasure / withdraw consent).

    The account is closed at once and the personal data is wiped. We anonymise rather than
    hard-delete the User row, because a hard delete would cascade and also erase:
      * payment records, which must be kept for tax and accounting law, and
      * pending reports against this user, which would let someone dodge a safety review.
    The Privacy Policy describes exactly this.

    Body: {"confirm": "<your username>"}
    """
    permission_classes = [IsAuthenticated]

    def post(self, request):
        user = request.user
        if (request.data.get('confirm') or '').strip() != user.username:
            return Response({"error": "Type your username exactly to confirm."}, status=status.HTTP_400_BAD_REQUEST)

        from django.db import transaction
        with transaction.atomic():
            profile = Profile.objects.filter(user=user).first()
            if profile:
                if profile.image and not str(profile.image).endswith('default.jpg'):
                    try:
                        profile.image.delete(save=False)
                    except Exception:
                        pass
                profile.image = 'default.jpg'
                profile.bio = ''
                profile.languages = []
                profile.psychological_profile = {}
                profile.self_reported_traits = {}
                profile.connection_preferences = {}
                profile.interests = []
                profile.interests_embedding = []
                profile.expertise_areas = []
                profile.expertise_embedding = []
                profile.conversation_topics = []
                profile.current_intent = ''
                profile.persona_image_url = None
                profile.chat_status_image_url = None
                profile.fcm_token = None
                profile.consent_ai_processing = False  # consent withdrawn
                profile.verification_code = None
                profile.is_profile_public = False
                profile.available_for_offline_search = False
                profile.save()

            # Take the user out of matching queues and saved searches.
            try:
                from matchmaking.models import Loop, OfflineSearch
                Loop.objects.filter(user=user).delete()
                OfflineSearch.objects.filter(user=user).delete()
            except Exception:
                pass

            user.username = f"deleted_{user.id}_{uuid.uuid4().hex[:6]}"
            user.email = ''
            user.first_name = ''
            user.last_name = ''
            user.set_unusable_password()
            user.is_active = False  # also makes every existing login token stop working
            user.save()

        return Response({"message": "Your account has been deleted."}, status=status.HTTP_200_OK)


class ExportMyDataView(APIView):
    """
    "Download my data" (DPDP Act, 2023, s.11: right to a summary of your personal data).
    Returns everything we hold about the signed-in user as one JSON file.
    Other people's private data is left out: for reports and blocks we show only usernames.
    """
    permission_classes = [IsAuthenticated]
    throttle_classes = limited_by('export_day')

    SKIP = {'password', 'verification_code', 'fcm_token', 'interests_embedding', 'expertise_embedding'}

    def _rows(self, qs, skip=()):
        from django.forms.models import model_to_dict
        rows = []
        for obj in qs:
            d = model_to_dict(obj)
            for f in obj._meta.fields:  # model_to_dict drops non-editable fields like created_at
                if f.name not in d:
                    d[f.name] = getattr(obj, f.attname, None)
            for k in list(d):
                if k in self.SKIP or k in skip:
                    d.pop(k)
                elif hasattr(d[k], 'name') and not isinstance(d[k], (str, int)):
                    d[k] = str(d[k])  # files and images: just the stored name
            rows.append(d)
        return rows

    def get(self, request):
        import json
        from django.core.serializers.json import DjangoJSONEncoder
        from django.http import HttpResponse
        from django.utils import timezone
        u = request.user
        data = {
            'exported_at': timezone.now(),
            'about_this_file': 'All personal data Glysmork holds about your account. Questions: see https://www.glysmork.com/privacy',
            'account': {
                'username': u.username, 'email': u.email, 'date_joined': u.date_joined, 'last_login': u.last_login,
            },
            'profile': self._rows(Profile.objects.filter(user=u), skip=('id', 'user')),
            'note_on_ai_data': 'Number-based "embeddings" of your interests are left out of this file because they are not readable; they are erased when you delete your account.',
        }

        def add(key, fn):
            try:
                data[key] = fn()
            except Exception as e:  # one missing app must not break the whole export
                data[key] = f'unavailable: {e.__class__.__name__}'

        from users.models import Report, Block, TrustEvent
        add('reports_you_made', lambda: [{'about': r.reported_user.username, 'reason': r.reason, 'status': r.status,
                                          'created_at': getattr(r, 'created_at', None)} for r in Report.objects.filter(reporter=u).select_related('reported_user')])
        add('people_you_blocked', lambda: [b.blocked_user.username for b in Block.objects.filter(blocker=u).select_related('blocked_user')])
        add('trust_score_history', lambda: self._rows(TrustEvent.objects.filter(user=u), skip=('id', 'user')))

        def messages():
            from room.models import Message
            return [{'chat': m.room.name, 'text': m.value, 'sent_at': m.date,
                     'deleted_for_everyone': m.deleted_for_everyone}
                    for m in Message.objects.filter(user=u).select_related('room').order_by('id')]
        add('messages_you_sent', messages)

        def payments():
            from wallet.models import Payment, Subscription
            return {'payments': self._rows(Payment.objects.filter(user=u), skip=('user',)),
                    'subscriptions': self._rows(Subscription.objects.filter(user=u), skip=('user',))}
        add('payments', payments)

        def social():
            from matchmaking.models import Friendship, MatchHistory, OfflineSearch
            from django.db.models import Q
            return {
                'connections': [{'with': (f.to_user if f.from_user_id == u.id else f.from_user).username, 'status': getattr(f, 'status', None),
                                 'since': getattr(f, 'created_at', None)}
                                for f in Friendship.objects.filter(Q(from_user=u) | Q(to_user=u)).select_related('from_user', 'to_user')],
                'match_history': [{'with': (m.user2 if m.user1_id == u.id else m.user1).username, 'at': getattr(m, 'created_at', None) or getattr(m, 'timestamp', None)}
                                  for m in MatchHistory.objects.filter(Q(user1=u) | Q(user2=u)).select_related('user1', 'user2')],
                'saved_searches': self._rows(OfflineSearch.objects.filter(user=u), skip=('user', 'query_embedding', 'embedding')),
            }
        add('connections_and_matches', social)

        body = json.dumps(data, cls=DjangoJSONEncoder, indent=2, ensure_ascii=False, default=str)
        resp = HttpResponse(body, content_type='application/json; charset=utf-8')
        resp['Content-Disposition'] = f'attachment; filename="glysmork-my-data-{u.username}.json"'
        return resp


class PolicyStatusView(APIView):
    """
    GET: has the user accepted the current Terms/Privacy version?
    POST: record acceptance now (DPDP consent record; IT Rules 3(1)(f) periodic notice of rules).
    Body for POST: {"consent_ai_processing": true}
    """
    permission_classes = [IsAuthenticated]

    def get(self, request):
        from .serializers import CONSENT_VERSION
        p = Profile.objects.filter(user=request.user).first()
        accepted = (p.consent_version if p else '') or ''
        return Response({'current_version': CONSENT_VERSION, 'accepted_version': accepted,
                         'needs_acceptance': accepted != CONSENT_VERSION})

    def post(self, request):
        from .serializers import CONSENT_VERSION
        from django.utils import timezone
        if not request.data.get('consent_ai_processing'):
            return Response({"error": "Matching needs your consent to AI processing. If you don't agree, you can delete your account from your profile."},
                            status=status.HTTP_400_BAD_REQUEST)
        Profile.objects.filter(user=request.user).update(
            consent_given_at=timezone.now(), consent_version=CONSENT_VERSION, consent_ai_processing=True)
        return Response({'accepted_version': CONSENT_VERSION})
