from django.contrib import admin
from .models import Profile, Report


@admin.register(Profile)
class ProfileAdmin(admin.ModelAdmin):
    list_display = ['user', 'age', 'gender', 'is_verified', 'subscription_tier', 'daily_ai_llm_searches', 'is_banned', 'reports_received', 'last_quiz_taken']
    list_filter = ['is_verified', 'is_banned', 'subscription_tier', 'gender', 'is_profile_public', 'show_ai_analysis']
    search_fields = ['user__username', 'user__email', 'bio']
    readonly_fields = ['psychological_profile', 'self_reported_traits', 'conversation_topics', 'last_quiz_taken']
    
    fieldsets = (
        ('User Info', {
            'fields': ('user', 'image', 'bio', 'gender', 'age')
        }),
        ('AI Profile Data', {
            'fields': ('psychological_profile', 'self_reported_traits', 'connection_preferences',
                       'interests', 'expertise_areas', 'conversation_topics', 'current_intent', 'last_quiz_taken'),
            'classes': ('collapse',),
        }),
        ('Privacy Settings', {
            'fields': ('is_profile_public', 'show_ai_analysis', 'hidden_data_fields'),
        }),
        ('Moderation', {
            'fields': ('is_verified', 'is_banned', 'reports_received'),
        }),
        ('Economy', {
            'fields': ('diamonds', 'call_price'),
        }),
        ('Quotas & Subscriptions', {
            'fields': ('subscription_tier', 'subscription_expiry', 'daily_ai_llm_searches', 'daily_standard_searches', 'daily_roulette_searches', 'last_quota_reset_date'),
        }),
    )

    actions = ['reopen_accounts', 'suspend_accounts']

    @admin.action(description='Reopen suspended accounts (after the member contacted support)')
    def reopen_accounts(self, request, queryset):
        from users.moderation import reopen
        n = 0
        for profile in queryset.filter(is_banned=True).select_related('user'):
            reopen(profile.user)
            n += 1
        self.message_user(request, f'{n} account(s) reopened. Their report count starts again from zero.')

    @admin.action(description='Suspend selected accounts')
    def suspend_accounts(self, request, queryset):
        from users.moderation import suspend
        for profile in queryset.select_related('user'):
            suspend(profile.user)
        self.message_user(request, f'{queryset.count()} account(s) suspended.')


@admin.register(Report)
class ReportAdmin(admin.ModelAdmin):
    # Urgent reports (nudity, intimate images, blackmail, possible child) are listed first.
    # Follow docs/urgent-reports.md: 2 hours for intimate images.
    list_display = ['is_urgent', 'reporter', 'reported_user', 'status', 'timestamp', 'reason_preview']
    list_filter = ['is_urgent', 'status', 'timestamp']
    ordering = ['-is_urgent', 'status', '-timestamp']
    search_fields = ['reporter__username', 'reported_user__username', 'reason']
    list_editable = ['status']
    readonly_fields = ['evidence']
    actions = ['mark_reviewed', 'mark_action_taken', 'ban_reported_user', 'clear_urgent_restriction']

    @admin.action(description='Urgent report was wrong: show their photos again and allow matching')
    def clear_urgent_restriction(self, request, queryset):
        from users.moderation import clear_urgent_review
        for report in queryset.select_related('reported_user'):
            clear_urgent_review(report.reported_user)
        queryset.update(status='reviewed')
        self.message_user(request, 'Restriction lifted for the reported people in the selected reports.')

    def reason_preview(self, obj):
        return obj.reason[:80] + '...' if len(obj.reason) > 80 else obj.reason
    reason_preview.short_description = 'Reason'

    @admin.action(description='Mark selected reports as Reviewed')
    def mark_reviewed(self, request, queryset):
        queryset.update(status='reviewed')

    @admin.action(description='Mark selected reports as Action Taken')
    def mark_action_taken(self, request, queryset):
        queryset.update(status='action_taken')

    @admin.action(description='Ban the reported users')
    def ban_reported_user(self, request, queryset):
        from users.moderation import suspend
        for report in queryset.select_related('reported_user'):
            suspend(report.reported_user)
        queryset.update(status='action_taken')
        self.message_user(request, f'{queryset.count()} user(s) banned.')
