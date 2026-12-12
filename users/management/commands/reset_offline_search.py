from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = ('Retired. Offline discoverability is now an opt-out setting that stays as the user '
            'set it, so it is no longer reset daily. Remove this command from cron.')

    def handle(self, *args, **options):
        self.stdout.write(self.style.WARNING(
            'reset_offline_search is retired and does nothing: users now choose to hide '
            'themselves from offline search in their settings. Remove it from your crontab.'))
