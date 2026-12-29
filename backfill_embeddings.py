"""
Re-embed profiles so each interest / expertise item has its own vector.

Run once after deploying the per-item embedding change:
    python backfill_embeddings.py          # only profiles still on the old single-vector format
    python backfill_embeddings.py --all    # every profile
"""
import os
import sys
import django

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'chat.settings')
django.setup()

from users.models import Profile
from matchmaking.engine import refresh_profile_embeddings, _embedding_is_per_item


def needs_refresh(p):
    if p.interests and not _embedding_is_per_item(p.interests_embedding, p.interests):
        return True
    if p.expertise_areas and not _embedding_is_per_item(p.expertise_embedding, p.expertise_areas):
        return True
    return False


def backfill(force_all=False):
    profiles = Profile.objects.all()
    print(f"Checking {profiles.count()} profiles...")
    done = skipped = failed = 0
    for p in profiles:
        if not (p.interests or p.expertise_areas):
            skipped += 1
            continue
        if not force_all and not needs_refresh(p):
            skipped += 1
            continue
        try:
            refresh_profile_embeddings(p)
            done += 1
            print(f"  [OK] {p.user.username}")
        except Exception as e:
            failed += 1
            print(f"  [FAIL] {p.user.username}: {e}")
    print(f"Done. Re-embedded {done}, skipped {skipped}, failed {failed}.")


if __name__ == "__main__":
    backfill(force_all='--all' in sys.argv)
