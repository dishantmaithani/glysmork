from django.core.management.base import BaseCommand

from users.models import Profile
from users.persona_image import cache_persona_image


class Command(BaseCommand):
    help = "Download AI avatars that still load from pollinations.ai and serve them from /media/."

    def handle(self, *args, **opts):
        qs = Profile.objects.filter(persona_image_url__contains='pollinations.ai')
        total, done = qs.count(), 0
        for p in qs.iterator():
            if cache_persona_image(p.id, p.persona_image_url):
                done += 1
        self.stdout.write(f"Cached {done} of {total} avatars.")
