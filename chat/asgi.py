import asyncio
import os
import django
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'chat.settings')
django.setup()

from django.core.asgi import get_asgi_application
from channels.routing import ProtocolTypeRouter, URLRouter
import room.routing
from .token_auth import TokenAuthMiddleware

# Initialize Django ASGI application early to ensure the AppRegistry
# is populated before importing code that may import ORM models.
django_asgi_app = get_asgi_application()


class LimitHttp:
    """
    At most N page requests at once per worker; the rest wait a moment for their turn.
    Every request holds a database connection, and Postgres refuses the 101st, so a busy
    minute used to turn into errors for everybody. Searches wait on the AI services, so they
    get their own places and can't hold up the rest of the site.
    """
    def __init__(self, app):
        self.app = app
        self.search = asyncio.Semaphore(int(os.environ.get('MAX_SEARCH_REQUESTS', 12)))
        self.other = asyncio.Semaphore(int(os.environ.get('MAX_HTTP_REQUESTS', 20)))

    async def __call__(self, scope, receive, send):
        async with (self.search if '/matchmaking/join' in scope.get('path', '') else self.other):
            await self.app(scope, receive, send)


application = ProtocolTypeRouter({
    "http": LimitHttp(django_asgi_app),
    "websocket": TokenAuthMiddleware(
        URLRouter(
            room.routing.websocket_urlpatterns
        )
    ),
})