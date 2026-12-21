"""
Automatic suspension after reports.

Rule: when 10 *different* members have open (pending) reports against an account, the account
is suspended at once. A suspended member cannot log in, use the app or chat until support
reopens the account (Django admin -> Profiles -> "Reopen suspended accounts", or the admin
moderation page's ban toggle).

Why "different members": otherwise one person could get anyone suspended by pressing Report
ten times. Reports that moderators already reviewed and dismissed don't count, and reopening
an account starts the count from zero.
"""
REPORT_SUSPEND_THRESHOLD = 10

SUSPENDED_CODE = 'account_suspended'
SUSPENDED_MESSAGE = (
    "Your account has been suspended because several members reported it. "
    "To ask for it to be reopened, email glysmork@gmail.com from your account's email address."
)


def open_reporter_count(user):
    """Number of different members with a pending report against `user`."""
    from users.models import Report
    return (Report.objects.filter(reported_user=user, status='pending')
            .values('reporter_id').distinct().count())


def suspend(user):
    """Suspend the account and take it out of matching."""
    from users.models import Profile, Report
    Profile.objects.filter(user=user).update(is_banned=True)
    Report.objects.filter(reported_user=user, status='pending').update(status='action_taken')
    try:
        from matchmaking.models import Loop, OfflineSearch
        Loop.objects.filter(user=user).delete()
        OfflineSearch.objects.filter(user=user).update(is_active=False)
    except Exception:
        pass


def reopen(user):
    """Support reopens a suspended account; the report count starts again from zero."""
    from users.models import Profile, Report
    Profile.objects.filter(user=user).update(is_banned=False)
    Report.objects.filter(reported_user=user, status='pending').update(status='reviewed')


def check_auto_suspend(user):
    """Call after saving a new report. Returns True if the account was just suspended."""
    from users.models import Profile
    if Profile.objects.filter(user=user, is_banned=True).exists():
        return False
    if open_reporter_count(user) >= REPORT_SUSPEND_THRESHOLD:
        suspend(user)
        return True
    return False


def is_suspended(user):
    from users.models import Profile
    return bool(user and getattr(user, 'id', None)) and Profile.objects.filter(user_id=user.id, is_banned=True).exists()
