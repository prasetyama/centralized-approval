from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0042_prtrade_models'),
    ]

    operations = [
        migrations.AddField(
            model_name='prtradeattachment',
            name='drive_file_id',
            field=models.CharField(blank=True, default='', max_length=255),
        ),
        migrations.AddField(
            model_name='prtradeattachment',
            name='file_url',
            field=models.URLField(blank=True, default='', max_length=1000),
        ),
    ]

