from django.core.management.base import BaseCommand

from users.models import Profile
from users.persona_image import cache_persona_image, public_base_url


class Command(BaseCommand):
    help = "Download AI avatars that still load from pollinations.ai and serve them from /media/."

    def handle(self, *args, **opts):
        qs = Profile.objects.filter(persona_image_url__contains='pollinations.ai')
        total, done = qs.count(), 0
        for p in qs.iterator():
            if cache_persona_image(p.id, p.persona_image_url):
                done += 1
        self.stdout.write(f"Cached {done} of {total} avatars.")
        if total and not done:
            self.stdout.write(
                "None were switched, so every profile keeps its original picture. Either the "
                "downloads failed, or saved pictures can't be opened at "
                f"{public_base_url() or '(site address unknown: set PUBLIC_BASE_URL)'}/media/ yet."
            )
