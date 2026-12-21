from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0025_remove_location_data'),
    ]

    operations = [
        migrations.AddField(
            model_name='profile',
            name='consent_given_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='profile',
            name='consent_version',
            field=models.CharField(blank=True, default='', max_length=32),
        ),
        migrations.AddField(
            model_name='profile',
            name='consent_ai_processing',
            field=models.BooleanField(default=False),
        ),
    ]
