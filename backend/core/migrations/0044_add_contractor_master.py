import json
import os
from datetime import date
from django.db import migrations, models
import django.db.models.deletion


def seed_contractors(apps, schema_editor):
    Contractor = apps.get_model('core', 'Contractor')
    ContractorEmployee = apps.get_model('core', 'ContractorEmployee')

    seed_path = os.path.join(
        os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
        'data',
        'contractor_seed.json',
    )
    with open(seed_path, 'r', encoding='utf-8') as f:
        payload = json.load(f)

    contractor_map = {}
    for row in payload.get('contractors', []):
        last_update = date.fromisoformat(row['last_update']) if row.get('last_update') else None
        obj, _ = Contractor.objects.get_or_create(
            code=row['code'],
            defaults={
                'name': row['name'],
                'last_update': last_update,
                'is_active': True,
            },
        )
        contractor_map[obj.name.upper()] = obj
        contractor_map[obj.code.upper()] = obj

    existing = set(
        ContractorEmployee.objects.values_list('contractor_id', 'employee_id', 'display_name')
    )
    to_create = []
    for emp in payload.get('employees', []):
        c_key = (emp.get('contractor_name') or '').strip().upper()
        contractor_obj = contractor_map.get(c_key)
        if not contractor_obj:
            continue
        key = (contractor_obj.id, emp['employee_id'], emp['display_name'])
        if key in existing:
            continue
        existing.add(key)
        to_create.append(
            ContractorEmployee(
                contractor=contractor_obj,
                employee_id=emp['employee_id'],
                display_name=emp['display_name'],
                is_active=True,
            )
        )

    if to_create:
        ContractorEmployee.objects.bulk_create(to_create, batch_size=500)


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0043_add_pik_scope_cascade'),
    ]

    operations = [
        migrations.CreateModel(
            name='Contractor',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('code', models.CharField(max_length=100, unique=True)),
                ('name', models.CharField(max_length=200)),
                ('last_update', models.DateField(blank=True, null=True)),
                ('is_active', models.BooleanField(default=True)),
            ],
            options={
                'db_table': 'aw_contractor',
                'ordering': ['name'],
            },
        ),
        migrations.CreateModel(
            name='ContractorEmployee',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('employee_id', models.CharField(db_index=True, max_length=50)),
                ('display_name', models.CharField(max_length=200)),
                ('is_active', models.BooleanField(default=True)),
                ('contractor', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='employees', to='core.contractor')),
            ],
            options={
                'db_table': 'aw_contractor_employee',
                'ordering': ['display_name'],
                'unique_together': {('contractor', 'employee_id', 'display_name')},
            },
        ),
        migrations.RunPython(seed_contractors, migrations.RunPython.noop),
    ]

