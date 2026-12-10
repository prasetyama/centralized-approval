from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion
import django.utils.timezone


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0041_add_user_primary_company'),
    ]

    operations = [
        migrations.CreateModel(
            name='PRTradeSequence',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('code_name', models.CharField(max_length=50)),
                ('year', models.IntegerField()),
                ('last_number', models.PositiveIntegerField(default=0)),
            ],
            options={
                'db_table': 'aw_pr_trade_sequence',
                'unique_together': {('code_name', 'year')},
            },
        ),
        migrations.CreateModel(
            name='PRTrade',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('transaction_id', models.CharField(blank=True, db_index=True, help_text='Format: PR/{code_name}/TR/{year}/{6_digit_running_number}', max_length=100, null=True, unique=True)),
                ('transaction_date', models.DateField(default=django.utils.timezone.localdate)),
                ('requestor_name', models.CharField(max_length=255)),
                ('requester_department', models.CharField(blank=True, default='', max_length=255)),
                ('requester_company', models.CharField(blank=True, default='', max_length=255)),
                ('purpose', models.TextField(blank=True, default='')),
                ('container_count', models.IntegerField(blank=True, null=True)),
                ('container_type', models.CharField(blank=True, default='', max_length=100)),
                ('etd', models.DateTimeField(blank=True, null=True)),
                ('eta', models.DateTimeField(blank=True, null=True)),
                ('lead_time', models.CharField(blank=True, default='', max_length=100)),
                ('submission_remark', models.TextField(blank=True, default='')),
                ('status', models.CharField(choices=[('DRAFT', 'Draft'), ('SUBMITTED', 'Submitted'), ('REVISE', 'Revise'), ('CANCELLED', 'Cancelled')], default='DRAFT', max_length=20)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('approval_request', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='pr_trade_headers', to='core.approvalrequest')),
                ('requestor', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='pr_trade_requests', to=settings.AUTH_USER_MODEL)),
            ],
            options={
                'db_table': 'aw_pr_trade',
                'ordering': ['-created_at'],
            },
        ),
        migrations.CreateModel(
            name='PRTradeItem',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('item_order', models.PositiveIntegerField(default=1)),
                ('sku', models.CharField(max_length=100)),
                ('description', models.CharField(max_length=255)),
                ('unit', models.CharField(blank=True, default='', max_length=50)),
                ('brand', models.CharField(blank=True, default='', max_length=100)),
                ('order_request', models.DecimalField(decimal_places=2, default=1, max_digits=14)),
                ('price', models.DecimalField(decimal_places=2, default=0, max_digits=18)),
                ('total', models.DecimalField(decimal_places=2, default=0, max_digits=18)),
                ('pr_trade', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='items', to='core.prtrade')),
            ],
            options={
                'db_table': 'aw_pr_trade_item',
                'ordering': ['item_order', 'id'],
            },
        ),
        migrations.CreateModel(
            name='PRTradeAttachment',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('item_order', models.PositiveIntegerField(default=1)),
                ('file_name', models.CharField(max_length=255)),
                ('file_size', models.PositiveIntegerField(default=0)),
                ('file_type', models.CharField(blank=True, default='', max_length=150)),
                ('file_data', models.TextField(blank=True, default='')),
                ('remark', models.TextField(blank=True, default='')),
                ('pr_trade', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='attachments', to='core.prtrade')),
            ],
            options={
                'db_table': 'aw_pr_trade_attachment',
                'ordering': ['item_order', 'id'],
            },
        ),
    ]

