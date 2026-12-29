"""
Create (or delete) fictional TEST profiles so Smart Search can be tried on a real
server with the real Gemini / Groq setup.

    python manage.py seed_test_profiles                 # create them (with real embeddings)
    python manage.py seed_test_profiles --keep-online   # ...and keep them "online" until Ctrl+C
    python manage.py seed_test_profiles --delete        # remove every test profile

Every test account:
  - has a username starting with "zz_test_" and an @example.test email,
  - has NO usable password (nobody can log in as it),
  - says "Test profile" in its bio.
Live Smart Search only shows people seen in the last 2 minutes, so use --keep-online
while you test, and --delete when you're done so real users never see them.
"""
import time

from django.contrib.auth.models import User
from django.core.management.base import BaseCommand
from django.utils import timezone

PREFIX = 'zz_test_'

PEOPLE = [
    ("arjun",  ["travel", "photography", "chess", "cricket", "movies", "cooking", "anime", "podcasts", "gym", "stand-up comedy"], ["marketing"]),
    ("meera",  ["board games", "puzzles"], ["accounting"]),
    ("rohan",  ["football", "music", "gaming", "travel", "coffee", "sci-fi books"], ["Python", "system design", "backend development", "PostgreSQL"]),
    ("tanvi",  ["web development"], ["JavaScript", "React"]),
    ("priya",  ["painting", "yoga", "travel", "music festivals", "fashion", "reading"], ["UI/UX design", "Figma", "mobile app design"]),
    ("dev",    ["graphic design", "memes"], ["video editing"]),
    ("kabir",  ["cooking", "indian curries", "street food", "travel"], ["restaurant management"]),
    ("sana",   ["baking", "cooking", "cake decorating", "desserts"], ["pastry chef"]),
    ("vikram", ["marathon running", "cycling", "nutrition", "finance", "reading", "investing", "travel", "photography"], ["chartered accountancy"]),
    ("isha",   ["walking", "meditation"], ["HR"]),
    ("ananya", ["hiking", "violin", "astronomy", "cooking", "sci-fi movies", "chess"], ["machine learning", "deep learning research", "PyTorch"]),
    ("neel",   ["AI news", "startups"], ["sales"]),
    ("farhan", ["guitar", "music production", "concerts", "audio mixing"], ["sound engineering"]),
    ("aditi",  ["trekking in the Himalayas", "camping", "mountaineering", "nature photography", "travel"], ["civil engineering"]),
    ("kiran",  ["startups", "fintech", "venture capital", "angel investing", "cricket"], ["investment banking"]),
    ("zoya",   ["poetry", "theatre", "urdu literature", "calligraphy"], ["content writing"]),
    ("omar",   ["cryptocurrency trading", "stock market", "investing"], ["finance"]),
    ("rahul",  ["entrepreneurship", "startups", "product management", "networking"], ["business strategy"]),
    ("lakshmi",["gardening", "carnatic music", "temples", "cooking"], ["school teaching"]),
]

# Searches to try on the website, and who should come up
TRY_THESE = [
    ("someone who plays chess", "arjun, ananya"),
    ("I need a Python developer who knows system design", "rohan"),
    ("marathon runner", "vikram"),
    ("someone into cooking but not baking", "kabir (not sana)"),
    ("investor but not crypto", "kiran (not omar)"),
    ("loves trekking in the mountains", "aditi"),
    ("a poet", "zoya"),
]


class Command(BaseCommand):
    help = "Create or delete fictional test profiles for trying Smart Search."

    def add_arguments(self, parser):
        parser.add_argument('--delete', action='store_true', help='Delete all test profiles.')
        parser.add_argument('--keep-online', action='store_true',
                            help='Keep test profiles marked online until Ctrl+C.')

    def handle(self, *args, **opts):
        test_users = User.objects.filter(username__startswith=PREFIX, email__endswith='@example.test')
        if opts['delete']:
            n = test_users.count()
            test_users.delete()
            self.stdout.write(self.style.SUCCESS(f"Deleted {n} test profiles."))
            return

        from matchmaking.engine import refresh_profile_embeddings
        created = 0
        for name, interests, expertise in PEOPLE:
            username = PREFIX + name
            user, is_new = User.objects.get_or_create(
                username=username, defaults={'email': f'{username}@example.test'})
            if is_new:
                user.set_unusable_password()
                user.save()
                created += 1
            p = user.profile
            p.bio = f"Test profile ({name}). Not a real person."
            p.interests = interests
            p.expertise_areas = expertise
            p.is_profile_public = True
            p.is_verified = True
            p.last_seen = timezone.now()
            p.save()
            refresh_profile_embeddings(p)
            ok = len(p.interests_embedding) > 0
            self.stdout.write(f"  {username}: {'embedded' if ok else 'EMBEDDING FAILED (check GEMINI_API_KEY)'}")

        self.stdout.write(self.style.SUCCESS(f"{created} new, {len(PEOPLE) - created} updated test profiles."))
        self.stdout.write("\nTry these Smart Searches on the website:")
        for q, who in TRY_THESE:
            self.stdout.write(f'  "{q}"  ->  should find: {who}')
        self.stdout.write("\nWhen done:  python manage.py seed_test_profiles --delete")

        if opts['keep_online']:
            self.stdout.write("\nKeeping test profiles online. Press Ctrl+C to stop.")
            try:
                while True:
                    from users.models import Profile
                    Profile.objects.filter(user__username__startswith=PREFIX,
                                           user__email__endswith='@example.test').update(last_seen=timezone.now())
                    time.sleep(60)
            except KeyboardInterrupt:
                self.stdout.write("\nStopped. Test profiles will go offline within 2 minutes.")
