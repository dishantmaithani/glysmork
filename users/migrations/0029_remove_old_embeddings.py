from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0028_profile_vectors'),
    ]

    operations = [
        migrations.RemoveField(model_name='profile', name='interests_embedding'),
        migrations.RemoveField(model_name='profile', name='expertise_embedding'),
    ]
