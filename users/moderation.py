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


# --- Urgent reports (IT Rules 2026: intimate images removed within 2 hours; POCSO) ---------
# Words in the report reason that make it urgent. Matches the reasons offered in the app
# (chat menu and call screen) plus common free-text wording.
URGENT_WORDS = (
    'nudity', 'nude', 'sexual', 'intimate', 'blackmail', 'sextortion', 'threatening to share',
    'under 18', 'seems under 18', 'child', 'minor', 'deepfake', 'morphed',
)


def is_urgent_reason(reason):
    r = (reason or '').lower()
    return any(w in r for w in URGENT_WORDS)


def collect_evidence(reporter, reported, limit=200):
    """Copy the recent chat between the two people (both directions), with times."""
    try:
        from room.models import Message, Room
        rooms = Room.objects.filter(users=reporter).filter(users=reported).distinct()
        msgs = (Message.objects.filter(room__in=rooms).select_related('user', 'room')
                .order_by('-date')[:limit])
        return {
            'collected_at': __import__('django.utils.timezone', fromlist=['now']).now().isoformat(),
            'messages': [{'room': m.room.name, 'from': m.user.username, 'at': m.date.isoformat(),
                          'text': m.value[:5000], 'deleted_for_everyone': m.deleted_for_everyone}
                         for m in reversed(list(msgs))],
        }
    except Exception as e:  # evidence must never block the report itself
        return {'error': f'could not collect: {e.__class__.__name__}'}


def restrict_for_urgent_review(user):
    """Hide the person's photos from others and take them out of matching until reviewed."""
    from users.models import Profile
    Profile.objects.filter(user=user).update(under_urgent_review=True, flagged_for_review=True)
    try:
        from matchmaking.models import Loop
        Loop.objects.filter(user=user).delete()
    except Exception:
        pass


def clear_urgent_review(user):
    from users.models import Profile
    Profile.objects.filter(user=user).update(under_urgent_review=False)


def alert_moderators(report):
    """Email the moderation inbox at once, and write to the server log either way."""
    import logging, os
    from django.conf import settings
    from django.core.mail import send_mail
    log = logging.getLogger('glysmork.moderation')
    log.warning('URGENT REPORT id=%s reported=%s reason=%s', report.id, report.reported_user.username, report.reason[:120])
    to = os.environ.get('MODERATION_ALERT_EMAIL', 'glysmork@gmail.com')
    if not getattr(settings, 'EMAIL_HOST_PASSWORD', ''):
        log.warning('Urgent report alert email NOT sent: email is not set up on the server (EMAIL_HOST_PASSWORD).')
        return False
    try:
        send_mail(
            subject=f'URGENT report #{report.id}: act within 2 hours',
            message=(f'An urgent report was filed against "{report.reported_user.username}".\n\n'
                     f'Reason: {report.reason}\n\n'
                     'Their photos are already hidden and they are out of matching.\n'
                     'Review it now in the admin: https://api.glysmork.com/admin/users/report/?is_urgent__exact=1\n'
                     'Follow docs/urgent-reports.md in the code repository.'),
            from_email=getattr(settings, 'DEFAULT_FROM_EMAIL', None),
            recipient_list=[to],
            fail_silently=True,
        )
        return True
    except Exception:
        return False


def handle_new_report(report):
    """Called right after a report is saved."""
    if not is_urgent_reason(report.reason):
        return False
    report.is_urgent = True
    report.evidence = collect_evidence(report.reporter, report.reported_user)
    report.save(update_fields=['is_urgent', 'evidence'])
    restrict_for_urgent_review(report.reported_user)
    alert_moderators(report)
    return True
