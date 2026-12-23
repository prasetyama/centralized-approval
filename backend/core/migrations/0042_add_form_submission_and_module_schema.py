from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0041_add_user_primary_company'),
    ]

    operations = [
        migrations.AddField(
            model_name='module',
            name='form_schema',
            field=models.JSONField(blank=True, help_text='Optional JSON schema for portal/dynamic forms', null=True),
        ),
        migrations.CreateModel(
            name='FormSubmission',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('transaction_id', models.CharField(db_index=True, max_length=100, unique=True)),
                ('title', models.CharField(max_length=300)),
                ('department', models.CharField(blank=True, default='', max_length=150)),
                ('status', models.CharField(
                    choices=[
                        ('DRAFT', 'Draft'),
                        ('SUBMITTED', 'Submitted'),
                        ('IN_PROGRESS', 'In Progress'),
                        ('APPROVED', 'Approved'),
                        ('REJECTED', 'Rejected'),
                        ('REVISED', 'Revised'),
                    ],
                    db_index=True,
                    default='DRAFT',
                    max_length=20,
                )),
                ('payload', models.JSONField(default=dict)),
                ('is_test', models.BooleanField(db_index=True, default=False)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('approval_request', models.OneToOneField(
                    blank=True,
                    help_text='Linked ApprovalRequest after submission',
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='form_submission',
                    to='core.approvalrequest',
                )),
                ('module', models.ForeignKey(
                    help_text='Source form module (e.g. PIK)',
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='form_submissions',
                    to='core.module',
                )),
                ('requester', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE,
                    related_name='form_submissions',
                    to=settings.AUTH_USER_MODEL,
                )),
                ('workflow', models.ForeignKey(
                    blank=True,
                    help_text='Workflow used when submitting this form',
                    null=True,
                    on_delete=django.db.models.deletion.SET_NULL,
                    related_name='form_submissions',
                    to='core.workflowdefinition',
                )),
            ],
            options={
                'db_table': 'aw_form_submission',
                'ordering': ['-created_at'],
            },
        ),
    ]

