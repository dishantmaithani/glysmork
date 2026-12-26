from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0026_profile_consent_record'),
    ]

    operations = [
        migrations.AddField(
            model_name='report',
            name='is_urgent',
            field=models.BooleanField(db_index=True, default=False),
        ),
        migrations.AddField(
            model_name='report',
            name='evidence',
            field=models.JSONField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='profile',
            name='under_urgent_review',
            field=models.BooleanField(default=False),
        ),
    ]
