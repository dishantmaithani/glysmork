"""Who a user must never be matched or connected with because of a block (either direction)."""
from django.db.models import Q


def blocked_user_ids(user_or_id):
    """IDs of users this user has blocked, plus users who have blocked this user."""
    from users.models import Block
    uid = getattr(user_or_id, 'id', user_or_id)
    ids = set()
    for blocker_id, blocked_id in Block.objects.filter(Q(blocker_id=uid) | Q(blocked_user_id=uid)).values_list('blocker_id', 'blocked_user_id'):
        ids.add(blocker_id)
        ids.add(blocked_id)
    ids.discard(uid)
    return ids
