from django.db import models
from django.contrib.auth.models import User
from django.utils import timezone
from PIL import Image
# Create your models here.


class Profile(models.Model):
    GENDER_CHOICES = [
        ('M', 'Male'), 
        ('F', 'Female'), 
        ('O', 'Other')
    ]
    user = models.OneToOneField(User, on_delete = models.CASCADE)
    image = models.ImageField(default = 'default.jpg', upload_to = 'profile_pics')
    bio = models.TextField(max_length = 500, blank = True)
    gender = models.CharField(max_length = 1, choices = GENDER_CHOICES, default = 'O')
    # Location (country, state, city, GPS) was removed in Dec 2026: Glysmork no longer collects it.
    languages = models.JSONField(default=list, blank=True, help_text="Languages the user speaks, e.g. ['en', 'hi']")
    
    # Verification & Identity
    is_verified = models.BooleanField(default=False, help_text="User has verified their identity (e.g. via Google)")
    auth_provider = models.CharField(max_length=50, default='email', help_text="The method used for authentication")
    
    diamonds = models.IntegerField(default = 20)
    age = models.PositiveIntegerField(default = 18)
    call_price = models.IntegerField(default = 0)
    last_seen = models.DateTimeField(default = timezone.now)

    # Verification
    verification_code = models.CharField(max_length=6, blank=True, null=True)
    is_verified = models.BooleanField(default=False)
    
    # Profound AI Profiling
    psychological_profile = models.JSONField(default=dict, blank=True, help_text="AI generated deep psychological profile")
    self_reported_traits = models.JSONField(default=dict, blank=True, help_text="User's answers to the onboarding quiz")
    connection_preferences = models.JSONField(default=dict, blank=True, help_text="What kind of people and conversations the user seeks")
    last_quiz_taken = models.DateTimeField(null=True, blank=True)
    weekly_quiz_attempts = models.IntegerField(default=0)
    weekly_quiz_reset_date = models.DateField(null=True, blank=True)
    
    # Knowledge & Interest Graph (The AI uses these to match people)
    interests = models.JSONField(default=list, blank=True, help_text="Topics the user is interested in")
    expertise_areas = models.JSONField(default=list, blank=True, help_text="Topics the user has deep knowledge in")
    conversation_topics = models.JSONField(default=list, blank=True, help_text="AI-extracted topics from past conversations")
    current_intent = models.TextField(blank=True, help_text="Freeform: what the user wants to talk about right now")
    
    # Phase 3: AI Visual Assets & Trust Core
    persona_image_url = models.URLField(max_length=500, blank=True, null=True, help_text="AI generated conceptual avatar")
    chat_status_image_url = models.URLField(max_length=500, blank=True, null=True, help_text="Live AI generated status/warning image during chat")
    trust_score = models.IntegerField(default=60, help_text="Dynamic AI-adjusted trust score based on chat intent (0-100)")
    
    # Privacy Settings
    is_profile_public = models.BooleanField(default=True)
    available_for_offline_search = models.BooleanField(default=True, help_text="Show this profile in Smart Search while its owner is offline (on by default; the owner can turn it off)")
    show_ai_analysis = models.BooleanField(default=True)
    hidden_data_fields = models.JSONField(default=list, blank=True, help_text="List of keys in profile to hide from public")

    # Push Notifications
    # Consent record (DPDP Act, 2023): when the user agreed, to which version of the
    # Privacy Policy, and whether they agreed to AI processing of their answers.
    consent_given_at = models.DateTimeField(null=True, blank=True)
    consent_version = models.CharField(max_length=32, blank=True, default='')
    consent_ai_processing = models.BooleanField(default=False)

    fcm_token = models.CharField(max_length=255, blank=True, null=True, help_text="Firebase Cloud Messaging device token")

    # Moderation
    reports_received = models.IntegerField(default=0)
    is_banned = models.BooleanField(default=False)
    
    # Trust Score Tracking
    TRUST_TIER_CHOICES = [
        ('trusted', 'Trusted'),
        ('established', 'Established'),
        ('new', 'New'),
        ('flagged', 'Flagged')
    ]
    trust_tier = models.CharField(max_length=20, choices=TRUST_TIER_CHOICES, default='new')
    
    phone_verified = models.BooleanField(default=False)
    email_verified = models.BooleanField(default=False)
    has_profile_photo = models.BooleanField(default=False)
    has_face_in_photo = models.BooleanField(default=False)
    
    total_sessions = models.IntegerField(default=0)
    qualifying_sessions = models.IntegerField(default=0)  # over 2min with messages
    successful_searches = models.IntegerField(default=0, help_text="Number of successful live searches yielding potential users")
    friendships_made = models.IntegerField(default=0)
    
    calls_received = models.IntegerField(default=0)
    calls_answered = models.IntegerField(default=0)
    
    blocks_received = models.IntegerField(default=0)
    device_fingerprint = models.CharField(max_length=255, blank=True, null=True)
    flagged_for_review = models.BooleanField(default=False)
    # Set by an urgent report: photos hidden from others and out of matching until a moderator clears it.
    under_urgent_review = models.BooleanField(default=False)
    trust_last_calculated_at = models.DateTimeField(default=timezone.now)

    # Quota & Limits
    daily_ai_llm_searches = models.IntegerField(default=0, help_text="Searches hitting the LLM (Limit 4 free, 40 subbed)")
    daily_standard_searches = models.IntegerField(default=0, help_text="Non-LLM searches (e.g. cached intent). (Limit combined 4 free, 100 subbed)")
    daily_roulette_searches = models.IntegerField(default=0, help_text="Random matching (Limit 20 free, Unlimited subbed)")
    last_quota_reset_date = models.DateField(default=timezone.now, help_text="Date when daily quotas were last reset")

    # Subscription & Payments
    SUBSCRIPTION_TIER_CHOICES = [
        ('free', 'Free'),
        ('weekly', 'Weekly Premium'),
        ('monthly', 'Monthly Premium'),
    ]
    subscription_tier = models.CharField(max_length=20, choices=SUBSCRIPTION_TIER_CHOICES, default='free')
    subscription_expiry = models.DateTimeField(null=True, blank=True)
    stripe_customer_id = models.CharField(max_length=255, blank=True, null=True)

    @property
    def is_premium(self):
        if self.subscription_tier == 'free':
            return False
        # If explicitly expired, return False. Otherwise assume active if tier is not free.
        if self.subscription_expiry and self.subscription_expiry < timezone.now():
            return False
        return True

    def __str__(self):
        return f'{self.user.username}'
    
    def is_online(self):
        from django.core.cache import cache
        # Check high-performance Redis cache first (updated by NotificationConsumer)
        if cache.get(f'user_online_{self.user.id}'):
            return True
        # Fallback to database last_seen
        # Tightened from 5m to 1m for more accurate 'live' feel
        return timezone.now() - self.last_seen < timezone.timedelta(minutes = 1)

    # ---- AI vectors: kept in ProfileVectors, loaded only when used (see users/vectors.py) ----
    VECTOR_NAMES = ('interests_embedding', 'expertise_embedding')
    _vectors = None          # loaded or assigned values
    _vectors_changed = False

    def _load_vectors(self):
        if self._vectors is None:
            from users.vectors import unpack
            v = ProfileVectors.objects.filter(profile_id=self.pk).first() if self.pk else None
            self._vectors = {'interests_embedding': unpack(v.interests) if v else [],
                             'expertise_embedding': unpack(v.expertise) if v else []}
        return self._vectors

    def _set_vectors(self, name, value):
        self._vectors = {**self._load_vectors(), name: value if value is not None else []}
        self._vectors_changed = True

    interests_embedding = property(lambda self: self._load_vectors()['interests_embedding'],
                                   lambda self, v: self._set_vectors('interests_embedding', v))
    expertise_embedding = property(lambda self: self._load_vectors()['expertise_embedding'],
                                   lambda self, v: self._set_vectors('expertise_embedding', v))

    def refresh_from_db(self, using=None, fields=None, **kwargs):
        super().refresh_from_db(using=using, fields=fields, **kwargs)
        if fields is None:      # (Django also calls this to fill in one deferred field)
            self._vectors, self._vectors_changed = None, False

    def _save_vectors(self):
        from users.vectors import pack
        ProfileVectors.objects.update_or_create(profile=self, defaults={
            'interests': pack(self._vectors['interests_embedding']),
            'expertise': pack(self._vectors['expertise_embedding'])})
        self._vectors_changed = False

    def save(self, *args, **kwargs):
        fields = kwargs.get('update_fields')
        if fields is not None:
            kwargs['update_fields'] = [f for f in fields if f not in self.VECTOR_NAMES]
        if fields is None or kwargs['update_fields']:
            super().save(*args, **kwargs)
        if self._vectors_changed and (fields is None or set(fields) & set(self.VECTOR_NAMES)):
            self._save_vectors()
        if fields is not None and 'image' not in fields:
            return   # the picture didn't change: don't open the file on every small update

        try:
            img = Image.open(self.image.path)
            max_size = 800
            if img.height > max_size or img.width > max_size:
                img.thumbnail((max_size, max_size), Image.LANCZOS)
                # Preserve quality — use 90 for JPEG, lossless for PNG
                fmt = img.format or 'JPEG'
                save_kwargs = {'format': fmt}
                if fmt.upper() in ('JPEG', 'JPG'):
                    save_kwargs['quality'] = 90
                    save_kwargs['optimize'] = True
                img.save(self.image.path, **save_kwargs)
        except Exception:
            pass

class ProfileVectors(models.Model):
    """One profile's AI vectors, packed (see users/vectors.py). A separate table, so nothing
    loads them by accident."""
    profile = models.OneToOneField(Profile, on_delete=models.CASCADE, primary_key=True, related_name='vectors')
    interests = models.BinaryField(default=bytes, blank=True)
    expertise = models.BinaryField(default=bytes, blank=True)


class Subscription(models.Model):
    PLAN_CHOICES = [
        ('weekly', '1 Week'),
        ('monthly', '1 Month'),
    ]
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='subscriptions')
    plan_type = models.CharField(max_length=20, choices=PLAN_CHOICES)
    stripe_subscription_id = models.CharField(max_length=255, unique=True)
    status = models.CharField(max_length=50) # active, trialing, past_due, canceled, unpaid
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=10, default='usd')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    ends_at = models.DateTimeField()

    def __str__(self):
        return f"{self.user.username} - {self.plan_type} ({self.status})"

class Report(models.Model):
    STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('reviewed', 'Reviewed'),
        ('action_taken', 'Action Taken'),
    ]
    reporter = models.ForeignKey(User, on_delete=models.CASCADE, related_name='reports_sent')
    reported_user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='reports_received_incidents')
    reason = models.TextField(blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending')
    timestamp = models.DateTimeField(default=timezone.now)
    # Urgent = nudity / intimate images / blackmail / possible child. Handled first, and the
    # reported person is restricted at once (see users/moderation.py, docs/urgent-reports.md).
    is_urgent = models.BooleanField(default=False, db_index=True)
    # Copy of the chat between the two people when the report was made, kept even if the
    # messages are later deleted (evidence for police / cybercrime.gov.in).
    evidence = models.JSONField(null=True, blank=True)

    def __str__(self):
        return f"{self.reporter} reported {self.reported_user}"

class Block(models.Model):
    blocker = models.ForeignKey(User, on_delete=models.CASCADE, related_name='blocking')
    blocked_user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='blocked_by')
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        unique_together = ('blocker', 'blocked_user')

    def __str__(self):
        return f"{self.blocker} blocked {self.blocked_user}"

class TrustEvent(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='trust_events')
    event_type = models.CharField(max_length=50) # e.g., 'report_received', 'friendship', 'session_end'
    points_change = models.IntegerField()
    reason = models.CharField(max_length=255)
    created_at = models.DateTimeField(default=timezone.now)

    def __str__(self):
        return f"{self.user.username} {self.event_type} ({self.points_change})"
