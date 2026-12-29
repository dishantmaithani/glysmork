"""Copy the AI vectors out of the Profile row into their own compact table (see users/vectors.py).
0029 removes the old columns, only after every copy here has been checked. Reversible."""
import django.db.models.deletion
from django.db import migrations, models

from users.vectors import pack, to_matrix, unpack


def forwards(apps, schema_editor):
    Profile = apps.get_model('users', 'Profile')
    Vectors = apps.get_model('users', 'ProfileVectors')
    rows = Profile.objects.values_list('pk', 'interests_embedding', 'expertise_embedding')
    for pk, interests, expertise in rows.iterator(chunk_size=20):
        if not interests and not expertise:
            continue
        Vectors.objects.create(profile_id=pk, interests=pack(interests), expertise=pack(expertise))
        saved = Vectors.objects.get(profile_id=pk)
        for old, new in ((interests, saved.interests), (expertise, saved.expertise)):
            old = to_matrix(old)
            new = unpack(new)
            if len(new) != (0 if old is None else len(old)) or (old is not None and not (old == new).all()):
                raise RuntimeError(f'profile {pk}: AI vectors did not copy correctly; nothing was changed')


def backwards(apps, schema_editor):
    Profile = apps.get_model('users', 'Profile')
    Vectors = apps.get_model('users', 'ProfileVectors')
    for v in Vectors.objects.iterator(chunk_size=20):
        lists = [m.tolist() if len(m) else [] for m in (unpack(v.interests), unpack(v.expertise))]
        Profile.objects.filter(pk=v.profile_id).update(interests_embedding=lists[0], expertise_embedding=lists[1])


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0027_urgent_reports'),
    ]

    operations = [
        migrations.CreateModel(
            name='ProfileVectors',
            fields=[
                ('profile', models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, primary_key=True, related_name='vectors', serialize=False, to='users.profile')),
                ('interests', models.BinaryField(blank=True, default=bytes)),
                ('expertise', models.BinaryField(blank=True, default=bytes)),
            ],
        ),
        migrations.RunPython(forwards, backwards),
    ]
