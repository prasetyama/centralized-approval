from django.db import migrations, models
import django.db.models.deletion


PIK_WORK_TREE = [
    ("Project", "Instalasi Pipa Product", ["Couverture", "Mass", "Fat", "Install Support Pipa Product", "Install Hollow Tracer"]),
    ("Project", "Instalasi Pipa utility", ["Pipa Compressed Air", "Pipa Fresh Water", "Pipa Hot Water", "Pipa Chilled Water", "Pipa Cooling Water", "Pipa Steam & Condesate", "Pipa Drain", "Install Support Pipa Utility"]),
    ("Project", "Instalasi Ducting", ["Ducting Fresh Air", "Ducting Exhaust", "Split Ducting", "Ducting AC Central"]),
    ("Project", "Insulasi", ["Pipa- Ducting- Equipment"]),
    ("Project", "Instalasi Mesin", ["Loading/Unloading Mesin", "Instalasi Mesin Baru", "Modifikasi Mesin", "Relokasi Mesin", "Bongkar Mesin"]),
    ("Project", "Instalasi Tank", ["Loading/Unloading Tank", "Instalasi Tank", "Modifikasi/Perbaikan Tank", "Relokasi Tank"]),
    ("Project", "Pekerjaan Sipil", [
        "Installasi Sandwich Panel", "Installasi Partisi Kalsiboard", "Installasi Partisi Sementara",
        "Installasi Ruangan Baru", "Bongkar Pasang Dinding", "Ucrete -Efoxy Lantai",
        "Pengecatan Dinding", "Installasi Tangga", "Installasi Lift", "Installasi Pintu",
        "Installasi Pintu Emergency", "Installasi Jendela", "Installasi Pintu & Jendela",
        "Installasi Exhause Ruangan", "Installasi Ceiling & Atap", "Bongkar Pasang Lantai",
        "Installasi Ground Tank", "Installasi Drainase", "Installasi Working Platform",
    ]),
    ("Project", "Instalasi Penarikan Kabel", ["Power", "Control", "Power & Control", "Installasi Penerangan", "Installasi Sensor"]),
    ("Project", "Instalasi Panel listrik", ["Power", "Control", "Power & Control"]),
    ("Project", "Instalasi Panel listrik & Penarikan Kabel", ["Power", "Control", "Power & Control", "Installasi Penerangan", "Installasi Sensor"]),
    ("Project", "Pemograman", ["Pemograman -Checking I/O -Commisioning"]),
    ("Project", "Kalibrasi Instrumen", ["Timbangan", "Pressure transmiter", "Sensor Temperature"]),
    ("Project", "Installasi Conveyor", ["Installasi Conveyor Baru", "Bongkar Pasang Conveyor", "Modifikasi Conveyor"]),
    ("Project", "Installasi Pipa Angin", ["Installasi Pipa Angin"]),
    ("Project", "Commisioning", []),
    ("BM", "BM Repair", ["Dinding", "Lantai", "Atap", "Pintu", "Washtafel", "Gutter", "Jendela", "Sanitary Equipment", "Struktur Baja"]),
    ("BM", "Cleaning", ["Gutter", "Talang air", "Spider Web", "Plafond", "Blower"]),
    ("BM", "Preventive maintenance", ["Lift", "Doc Leveler", "Pintu"]),
    ("AC", "Repair dan Installasi", [
        "Chiller", "AHU", "FCU", "Cooling Tunel", "Cooling BOX", "Cooling Tower",
        "Exhaust FAN", "Intake FAN", "AC", "Textile Duct", "Ventilasi", "Grill",
        "Jalur Drain Mesin AC", "Supply dan Return Tank", "Make Up Water Tank", "PHE",
        "Installasi Pipa dan Jacketing Chiller", "Installasi Support", "Installasi Ducting",
    ]),
    ("AC", "Cleaning", ["Textile Duct", "Ventilasi", "Grill", "Exhaust", "AC", "Filter AHU dan FCU", "Drain AC", "Supply dan Return Tank", "Make Up Water Tank"]),
    ("AC", "Preventive Maintenance", ["Chiller", "Pompa", "AHU", "Cooling Tunel", "Cooling BOX", "Cooling Tower", "Exhaust FAN", "Intake FAN", "AC", "FCU", "PHE", "Ducting"]),
    ("Elektrik/Kalibrasi - MTC", "Penarikan atau penggantian kabel mesin", []),
    ("Elektrik/Kalibrasi - MTC", "Instalasi atau penggantian panel mesin", []),
    ("Elektrik/Kalibrasi - MTC", "Kalibrasi", ["Termometer", "Timbangan", "Sensor temperatur", "Alat ukur", "Metal Detector", "X- Ray"]),
    ("Elektrik/Kalibrasi - MTC", "Verifikasi Mesin & Modifikasi", []),
    ("Elektrik/Kalibrasi - MTC", "Preventive maintenance instrumen dan kalibrasi dari suplier", []),
    ("Power", "Repair peralatan power", ["Travo", "MDP", "SUDP", "Kapasitor Bank", "PABX", "Fire Alarm", "TOA", "Pintu Emergency"]),
    ("Power", "Instalasi peralatan power baru", ["Travo", "MDP", "SUDP", "Kapasitor Bank", "PABX", "Fire Alarm", "TOA", "Pintu Emergency"]),
    ("Power", "Cleaning peralatan power", ["Travo", "MDP", "SUDP", "Kapasitor Bank", "PABX", "Fire Alarm", "TOA", "Pintu Emergency"]),
    ("Power", "Preventive Maintenance peralatan power", ["Travo", "MDP", "SUDP", "Kapasitor Bank", "PABX", "Fire Alarm", "TOA", "Pintu Emergency", "DGA Tes", "Thermal Imager"]),
    ("WTP (Water Treatment Plant)", "Repair kebocoran pipa", ["Fresh water", "Limbah", "Hot Water Generator/HWG"]),
    ("WTP (Water Treatment Plant)", "Instalasi pipa baru", ["Fresh water", "Limbah", "Hot Water Generator/HWG"]),
    ("WTP (Water Treatment Plant)", "Cleaning tahunan", ["Raw water tank", "Ground tank"]),
    ("WTP (Water Treatment Plant)", "Preventive Maintenance", ["Analisa bakteri", "Cleaning membran", "Analisa treatment HWG", "Hydrant"]),
    ("WTP (Water Treatment Plant)", "Repair mesin utility pompa dan motor", ["Fresh water", "Limbah", "Hot Water Generator/HWG"]),
    ("WTP (Water Treatment Plant)", "Others (jasa operator mesin press WWTP)", []),
    ("Boiler", "Repair kebocoran pipa", ["Steam", "Compressed-air", "Gas"]),
    ("Boiler", "Instalasi pipa baru", ["Steam", "Compressed-air", "Gas"]),
    ("Boiler", "Cleaning mesin utility", ["Boiler", "Compressor"]),
    ("Boiler", "Preventive maintenance mesin utility", ["Boiler", "Compressor"]),
    ("Boiler", "Repair mesin utility", ["Boiler", "Compressor"]),
    ("Maintenance", "Perbaikan tank", ["Kebocoran", "Ganti insulasi", "Pressure test", "Potong pelat insulasi"]),
    ("Maintenance", "Perbaikan atau relokasi pipa pada ketinggian", ["Steam", "Angin", "Air panas", "Air chiller", "Fresh water", "Produk"]),
    ("Maintenance", "Cleaning", ["Ducting blower", "Storage tank", "Pipa", "Chamber mesin"]),
    ("Maintenance", "Insulasi pipa atau tank", ["Air panas", "Steam", "Air chiller"]),
    ("Maintenance", "Pekerjaan maintenance dengan alat bantu", ["Handjack", "Forklift", "Jack pall", "Crane"]),
    ("Maintenance", "Penggantian unit baru", ["Tanki", "Mesin", "Pipa"]),
    ("Maintenance", "Pengelasan", ["Pelat", "Pipa", "Suport Mesin", "Tanki"]),
    ("Maintenance", "Overhaul mesin proses dan mesin wrapping dengan engineer machine maker", []),
    ("Maintenance", "Preventive maintenance dengan Enginer principal machine", []),
    ("Maintenance", "Penggantian /penyambungan conveyor dengan kontraktor", []),
    ("Maintenance", "Other (inspeksi equipment/mesin Engineer principal)", []),
    ("Maintenance", "Pengecekan rak", ["Routine Maintenance (beam, portal  tie, safety lock, bracing)"]),
    ("Maintenance", "Pergantian part rak", ["Instalation (beam, portal  tie, safety lock, bracing)", "Replacement  (beam, portal  tie, safety lock, bracing)"]),
    ("IT Hardware & Support", "UPS", ["Routine maintenance", "Instalation", "Replacement", "Battery Replacement", "Others"]),
    ("IT Hardware & Support", "Fire Suppresion", ["Routine maintenance", "Instalation", "Replacement", "Others"]),
    ("IT Hardware & Support", "Networking", ["Cabling Instalation", "CCTV Instalation", "Attendance/access instalation", "WiFi/Radio Instalation", "Others"]),
    ("IT Hardware & Support", "Hardware", ["Hardware replacement", "Hardware maintenance", "Hardware instalation", "Others"]),
    ("Pest Control", "Fogging", ["Hot fogging", "Cold fogging/misting"]),
]


def seed_pik_scopes(apps, schema_editor):
    PikScope = apps.get_model('core', 'PikScope')
    PikWorkCategory = apps.get_model('core', 'PikWorkCategory')
    PikWorkSubCategory = apps.get_model('core', 'PikWorkSubCategory')

    scope_cache = {}
    for scope_name, cat_name, sub_names in PIK_WORK_TREE:
        if scope_name not in scope_cache:
            scope_obj, _ = PikScope.objects.get_or_create(name=scope_name)
            scope_cache[scope_name] = scope_obj
        scope_obj = scope_cache[scope_name]

        cat_obj, _ = PikWorkCategory.objects.get_or_create(scope=scope_obj, name=cat_name)
        for sub_name in sub_names:
            PikWorkSubCategory.objects.get_or_create(category=cat_obj, name=sub_name)


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0042_add_form_submission_and_module_schema'),
    ]

    operations = [
        migrations.CreateModel(
            name='PikScope',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(max_length=150, unique=True)),
                ('is_active', models.BooleanField(default=True)),
            ],
            options={'db_table': 'aw_pik_scope', 'ordering': ['id']},
        ),
        migrations.CreateModel(
            name='PikWorkCategory',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(max_length=200)),
                ('is_active', models.BooleanField(default=True)),
                ('scope', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='categories', to='core.pikscope')),
            ],
            options={'db_table': 'aw_pik_work_category', 'ordering': ['id'], 'unique_together': {('scope', 'name')}},
        ),
        migrations.CreateModel(
            name='PikWorkSubCategory',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(max_length=255)),
                ('is_active', models.BooleanField(default=True)),
                ('category', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='sub_categories', to='core.pikworkcategory')),
            ],
            options={'db_table': 'aw_pik_work_subcategory', 'ordering': ['id'], 'unique_together': {('category', 'name')}},
        ),
        migrations.RunPython(seed_pik_scopes, migrations.RunPython.noop),
    ]

