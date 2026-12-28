import csv
import io
import os
import re
import zipfile
from typing import Dict, List, Optional, Set, Tuple

from django.contrib.auth.hashers import make_password
from django.db import connection, transaction
from rest_framework.exceptions import ValidationError

from core.models import Company, Department, OrganizationStructure, User

ALLOWED_EXTENSIONS = {'.csv', '.xlsx'}
MAX_UPLOAD_SIZE_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_ROWS = 5000
EMAIL_RE = re.compile(r'^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$')
FORMULA_PREFIXES = ('=', '+', '-', '@', '\t', '\r')


def _sanitize_text(val) -> str:
    if val is None:
        return ''
    text = str(val).strip()
    while text and text[0] in FORMULA_PREFIXES:
        text = text[1:].lstrip()
    return text


def _normalize_email(val, default_domain='delfi-chocolate.com') -> Tuple[Optional[str], str]:
    """
    Returns (valid_email_or_none, detected_domain).
    Handles bare domain cells like '@delfi-chocolate.com'.
    """
    if val is None:
        return None, default_domain
    raw = str(val).strip().lower()
    if not raw or raw in ('null', 'none', '-'):
        return None, default_domain
    if raw.startswith('@') and '.' in raw[1:]:
        return None, raw[1:]
    if EMAIL_RE.match(raw):
        return raw, raw.split('@', 1)[1]
    return None, default_domain


def _format_display_name(username: str) -> str:
    clean = re.sub(r'[._-]+', ' ', username or '').strip()
    return ' '.join(part.capitalize() for part in clean.split()) or username


def parse_uploaded_matrix_bytes(filename: str, raw_bytes: bytes) -> List[List[str]]:
    """
    Validates extension, size, magic bytes/encoding, and parses CSV/XLSX in memory.
    Never writes raw uploaded files to disk.
    """
    base_name = os.path.basename(filename or '')
    _, ext = os.path.splitext(base_name)
    ext = ext.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ValidationError(
            f"Unsupported file type '{ext or 'unknown'}'. Only .csv and .xlsx files are allowed."
        )

    if len(raw_bytes) > MAX_UPLOAD_SIZE_BYTES:
        raise ValidationError("File size exceeds maximum limit of 5 MB.")
    if not raw_bytes:
        raise ValidationError("Uploaded file is empty.")

    if ext == '.xlsx':
        if not raw_bytes.startswith(b'PK\x03\x04'):
            raise ValidationError("Invalid XLSX file signature.")
        try:
            with zipfile.ZipFile(io.BytesIO(raw_bytes), 'r') as zf:
                infos = zf.infolist()
                if len(infos) > 200:
                    raise ValidationError("Invalid XLSX archive: too many entries.")
                if sum(info.file_size for info in infos) > 50 * 1024 * 1024:
                    raise ValidationError("XLSX uncompressed content exceeds 50 MB limit.")
        except zipfile.BadZipFile:
            raise ValidationError("Corrupted XLSX archive.")

        try:
            import openpyxl
        except ImportError:
            raise ValidationError("XLSX parser (openpyxl) is not installed on server.")

        wb = openpyxl.load_workbook(io.BytesIO(raw_bytes), read_only=True, data_only=True)
        try:
            ws = wb.active
            rows = []
            for idx, row in enumerate(ws.iter_rows(values_only=True)):
                if idx > MAX_ROWS:
                    raise ValidationError(f"File exceeds maximum allowed rows ({MAX_ROWS}).")
                rows.append(['' if c is None else str(c) for c in row])
            return rows
        finally:
            wb.close()

    if b'\x00' in raw_bytes:
        raise ValidationError("Invalid CSV content: binary/null bytes detected.")

    text = None
    for enc in ('utf-8-sig', 'utf-8', 'latin-1'):
        try:
            text = raw_bytes.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    if text is None:
        raise ValidationError("Unable to decode CSV file.")

    reader = csv.reader(io.StringIO(text))
    rows = []
    for idx, row in enumerate(reader):
        if idx > MAX_ROWS:
            raise ValidationError(f"File exceeds maximum allowed rows ({MAX_ROWS}).")
        rows.append(row)
    return rows


def _map_columns(header_row: List[str]) -> Dict[str, int]:
    """
    Maps column indices by header name, handling duplicate 'ApprovalEmail' columns positionally.
    """
    normalized = [re.sub(r'[^a-z0-9]', '', (h or '').strip().lower()) for h in header_row]
    col_map: Dict[str, int] = {}

    def find_col(candidates, after_idx=-1):
        for i in range(after_idx + 1, len(normalized)):
            if normalized[i] in candidates:
                return i
        return None

    col_map['company_code'] = find_col({'companycode', 'company'})
    col_map['active'] = find_col({'active', 'status'})
    col_map['department'] = find_col({'departement', 'department', 'dept'})
    col_map['position'] = find_col({'position', 'jabatan', 'role'})
    col_map['user_account'] = find_col({'useraccount', 'username', 'account'})
    col_map['user_email'] = find_col({'useremail', 'email'})

    app1_idx = find_col({'approval1', 'approver1'})
    col_map['approval1'] = app1_idx
    col_map['approval1_email'] = (
        find_col({'approvalemail', 'approval1email', 'approver1email', 'email'}, after_idx=app1_idx)
        if app1_idx is not None else None
    )

    app2_idx = find_col({'approval2', 'approver2'})
    col_map['approval2'] = app2_idx
    col_map['approval2_email'] = (
        find_col({'approvalemail', 'approval2email', 'approver2email', 'email'}, after_idx=app2_idx)
        if app2_idx is not None else None
    )

    app3_idx = find_col({'approval3', 'approver3'})
    col_map['approval3'] = app3_idx
    col_map['approval3_email'] = (
        find_col({'approvalemail', 'approval3email', 'approver3email', 'email'}, after_idx=app3_idx)
        if app3_idx is not None else None
    )

    missing = [k for k in ('company_code', 'active', 'department', 'user_account') if col_map.get(k) is None]
    if missing:
        raise ValidationError(f"Missing required columns in sheet: {', '.join(missing)}")
    return col_map


def _cell(row: List[str], idx: Optional[int]) -> str:
    if idx is None or idx < 0 or idx >= len(row):
        return ''
    return row[idx]


def _bulk_sync_sso_tables(sso_records: Dict[str, dict], bcrypt_hashed_pw: Optional[str]):
    """
    Bulk upserts into SSO tables ('User Matrix', 'module_matrix', 'user_module_role', 'users')
    using preloaded sets and executemany — zero per-row queries.
    """
    if not sso_records:
        return

    with connection.cursor() as cursor:
        cursor.execute("SHOW TABLES")
        existing_tables = {row[0] for row in cursor.fetchall()}

        if 'User Matrix' in existing_tables:
            cursor.execute("SELECT id, LOWER(email) FROM `User Matrix` WHERE email IS NOT NULL")
            um_map = {email: row_id for row_id, email in cursor.fetchall() if email}

            um_updates = []
            um_inserts = []
            for email, rec in sso_records.items():
                if email in um_map:
                    um_updates.append((rec['name'][:150], rec['department'][:150], rec['role'][:50], um_map[email]))
                else:
                    um_inserts.append((email[:255], rec['name'][:150], rec['department'][:150], rec['role'][:50]))

            if um_updates:
                cursor.executemany(
                    "UPDATE `User Matrix` SET name = %s, department = %s, role = %s, status = '1' WHERE id = %s",
                    um_updates,
                )
            if um_inserts:
                cursor.executemany(
                    "INSERT INTO `User Matrix` (email, name, department, role, image, status) VALUES (%s, %s, %s, %s, '', '1')",
                    um_inserts,
                )

        if 'module_matrix' in existing_tables:
            cursor.execute("SELECT LOWER(email) FROM `module_matrix` WHERE UPPER(module) = 'APPROVAL'")
            mm_emails = {row[0] for row in cursor.fetchall() if row[0]}
            mm_inserts = [(email[:255],) for email in sso_records if email not in mm_emails]
            if mm_inserts:
                cursor.executemany(
                    "INSERT INTO `module_matrix` (email, module, operator) VALUES (%s, 'APPROVAL', 'EQ')",
                    mm_inserts,
                )

        if 'user_module_role' in existing_tables and 'module' in existing_tables:
            cursor.execute("SELECT code FROM `module` WHERE LOWER(code) = 'approval' LIMIT 1")
            mod_row = cursor.fetchone()
            if mod_row:
                mod_code = mod_row[0]
                cursor.execute("SELECT LOWER(email) FROM `user_module_role` WHERE module_code = %s", [mod_code])
                umr_emails = {row[0] for row in cursor.fetchall() if row[0]}
                umr_inserts = [
                    (
                        email[:255],
                        mod_code,
                        'approval' if rec['role'].lower() == 'approver' else 'viewer',
                    )
                    for email, rec in sso_records.items()
                    if email not in umr_emails
                ]
                if umr_inserts:
                    cursor.executemany(
                        "INSERT INTO `user_module_role` (email, module_code, role) VALUES (%s, %s, %s)",
                        umr_inserts,
                    )

        if 'users' in existing_tables and bcrypt_hashed_pw:
            cursor.execute("SELECT LOWER(username), LOWER(email) FROM `users`")
            existing_local_users = set()
            existing_local_emails = set()
            for uname, uemail in cursor.fetchall():
                if uname:
                    existing_local_users.add(uname)
                if uemail:
                    existing_local_emails.add(uemail)

            local_inserts = []
            for email, rec in sso_records.items():
                uname_low = rec['username'].lower()
                if uname_low not in existing_local_users and email not in existing_local_emails:
                    local_inserts.append((
                        rec['username'][:255],
                        bcrypt_hashed_pw,
                        rec['role'][:50],
                        rec['name'][:255],
                        rec['department'][:255],
                        email[:125],
                    ))
                    existing_local_users.add(uname_low)
                    existing_local_emails.add(email)

            if local_inserts:
                cursor.executemany(
                    "INSERT INTO `users` (username, password, role, fname, department, email) VALUES (%s, %s, %s, %s, %s, %s)",
                    local_inserts,
                )


def parse_and_validate_rows(filename: str, raw_bytes: bytes) -> Tuple[List[dict], Dict[str, str], str, int]:
    """
    Synchronously validates the uploaded sheet and extracts active rows.
    """
    rows = parse_uploaded_matrix_bytes(filename, raw_bytes)
    if len(rows) < 2:
        raise ValidationError("Sheet must contain a header row and at least one data row.")

    col_map = _map_columns(rows[0])
    data_rows = rows[1:]

    active_entries = []
    email_by_account: Dict[str, str] = {}
    fallback_domain = 'delfi-chocolate.com'
    skipped_inactive = 0

    for raw_row in data_rows:
        if not any((c or '').strip() for c in raw_row):
            continue

        active_raw = _sanitize_text(_cell(raw_row, col_map['active'])).lower()
        if active_raw in ('0', 'false', 'no', 'inactive', ''):
            skipped_inactive += 1
            continue

        company_code = _sanitize_text(_cell(raw_row, col_map['company_code']))
        department_name = _sanitize_text(_cell(raw_row, col_map['department']))
        position = _sanitize_text(_cell(raw_row, col_map['position'])) or 'Requestor'
        user_account = _sanitize_text(_cell(raw_row, col_map['user_account'])).lower()

        if not user_account or not department_name:
            continue

        user_email, dom = _normalize_email(_cell(raw_row, col_map['user_email']), fallback_domain)
        if user_email:
            email_by_account.setdefault(user_account, user_email)
            fallback_domain = dom

        app1 = _sanitize_text(_cell(raw_row, col_map['approval1'])).lower()
        app1_email, _ = _normalize_email(_cell(raw_row, col_map['approval1_email']), fallback_domain)
        if app1 and app1_email:
            email_by_account.setdefault(app1, app1_email)

        app2 = _sanitize_text(_cell(raw_row, col_map['approval2'])).lower()
        app2_email, _ = _normalize_email(_cell(raw_row, col_map['approval2_email']), fallback_domain)
        if app2 and app2_email:
            email_by_account.setdefault(app2, app2_email)

        app3 = _sanitize_text(_cell(raw_row, col_map['approval3'])).lower()
        app3_email, _ = _normalize_email(_cell(raw_row, col_map['approval3_email']), fallback_domain)
        if app3 and app3_email:
            email_by_account.setdefault(app3, app3_email)

        active_entries.append({
            'company_code': company_code or '1111',
            'department_name': department_name,
            'position': position,
            'user_account': user_account,
            'user_email': user_email,
            'app1': app1,
            'app1_email': app1_email,
            'app2': app2,
            'app2_email': app2_email,
            'app3': app3,
            'app3_email': app3_email,
        })

    if not active_entries:
        raise ValidationError("No active rows (Active=1) found in the uploaded file.")

    return active_entries, email_by_account, fallback_domain, skipped_inactive


@transaction.atomic
def process_user_matrix_entries(
    active_entries: List[dict],
    email_by_account: Dict[str, str],
    fallback_domain: str,
    skipped_inactive: int,
    default_password: str = 'ceres.123',
) -> dict:
    # Pre-hash password ONCE for the entire batch
    django_hashed_pw = make_password(default_password)
    bcrypt_hashed_pw = None
    try:
        import bcrypt
        bcrypt_hashed_pw = bcrypt.hashpw(default_password.encode('utf-8'), bcrypt.gensalt()).decode('utf-8')
    except Exception:
        pass

    # Preload existing DB state in bulk
    companies_by_code: Dict[str, Company] = {c.code: c for c in Company.objects.all()}
    depts_by_name: Dict[str, Department] = {d.name.lower(): d for d in Department.objects.all()}
    depts_by_code: Dict[str, Department] = {d.code.lower(): d for d in Department.objects.all()}

    users_by_email: Dict[str, User] = {}
    users_by_username: Dict[str, User] = {}
    existing_usernames: Set[str] = set()
    for u in User.objects.all():
        if u.email:
            users_by_email[u.email.lower()] = u
        if u.username:
            low_u = u.username.lower()
            users_by_username[low_u] = u
            existing_usernames.add(low_u)

    org_by_key: Dict[Tuple[Optional[int], int, int], OrganizationStructure] = {
        (o.company_id, o.user_id, o.department_id): o
        for o in OrganizationStructure.objects.all()
    }

    def resolve_email(account: str, explicit_email: Optional[str]) -> str:
        if explicit_email:
            return explicit_email
        if account in email_by_account:
            return email_by_account[account]
        db_user = users_by_username.get(account)
        if db_user and db_user.email:
            email_by_account[account] = db_user.email.lower()
            return db_user.email.lower()
        completed = f"{account}@{fallback_domain}"
        email_by_account[account] = completed
        return completed

    stats = {
        'rows_processed': 0,
        'skipped_inactive': skipped_inactive,
        'users_created': 0,
        'users_updated': 0,
        'departments_synced': 0,
        'org_mappings_synced': 0,
    }

    users_to_create: List[User] = []
    users_to_update_map: Dict[int, User] = {}
    sso_records: Dict[str, dict] = {}
    depts_to_update: Dict[int, Department] = {}
    pending_org_entries: List[dict] = []

    def ensure_user(username: str, email: str, company: Company, is_approver: bool, sso_role: str, dept_name: str) -> User:
        existing = users_by_email.get(email)
        if existing:
            changed = False
            if is_approver and not existing.is_approver:
                existing.is_approver = True
                changed = True
            if not existing.is_active:
                existing.is_active = True
                changed = True
            if not existing.primary_company_id and company:
                existing.primary_company = company
                changed = True
            if changed and existing.id:
                users_to_update_map[existing.id] = existing
                stats['users_updated'] += 1
            sso_records.setdefault(email, {
                'name': _format_display_name(username),
                'department': dept_name,
                'role': sso_role,
                'username': existing.username,
            })
            return existing

        candidate_username = username
        suffix = 1
        while candidate_username.lower() in existing_usernames:
            email_local = email.split('@', 1)[0]
            if suffix == 1 and email_local.lower() != candidate_username.lower():
                candidate_username = email_local
            else:
                candidate_username = f"{username}_{suffix}"
            suffix += 1

        existing_usernames.add(candidate_username.lower())
        display_name = _format_display_name(username)
        parts = display_name.split(' ', 1)
        new_user = User(
            username=candidate_username,
            email=email,
            password=django_hashed_pw,
            first_name=parts[0],
            last_name=parts[1] if len(parts) > 1 else '',
            primary_company=company,
            is_approver=is_approver,
            is_active=True,
        )
        users_by_email[email] = new_user
        users_to_create.append(new_user)
        stats['users_created'] += 1
        sso_records.setdefault(email, {
            'name': display_name,
            'department': dept_name,
            'role': sso_role,
            'username': candidate_username,
        })
        return new_user

    for entry in active_entries:
        comp_code = entry['company_code']
        company = companies_by_code.get(comp_code)
        if not company:
            company = Company.objects.create(code=comp_code, name=f"Company {comp_code}")
            companies_by_code[comp_code] = company

        dept_name = entry['department_name']
        dept_code = ('DEPT_' + re.sub(r'[^A-Z0-9]+', '_', dept_name.upper()).strip('_'))[:50]
        dept = depts_by_name.get(dept_name.lower()) or depts_by_code.get(dept_code.lower())
        if not dept:
            dept = Department.objects.create(name=dept_name, code=dept_code, company=company)
            depts_by_name[dept_name.lower()] = dept
            depts_by_code[dept_code.lower()] = dept

        req_email = resolve_email(entry['user_account'], entry['user_email'])
        req_user = ensure_user(entry['user_account'], req_email, company, False, entry['position'], dept_name)

        approver_users: Dict[int, User] = {}
        for lvl, acc_key, email_key in ((1, 'app1', 'app1_email'), (2, 'app2', 'app2_email'), (3, 'app3', 'app3_email')):
            acc = entry[acc_key]
            if not acc or acc in ('null', 'none'):
                continue
            app_email = resolve_email(acc, entry[email_key])
            approver_users[lvl] = ensure_user(acc, app_email, company, True, 'Approver', dept_name)

        pending_org_entries.append({
            'company': company,
            'dept': dept,
            'req_user': req_user,
            'position': entry['position'],
            'approver_users': approver_users,
        })
        stats['rows_processed'] += 1

    if users_to_create:
        User.objects.bulk_create(users_to_create, batch_size=500)
        created_emails = [u.email.lower() for u in users_to_create]
        for u in User.objects.filter(email__in=created_emails):
            users_by_email[u.email.lower()] = u

    if users_to_update_map:
        User.objects.bulk_update(
            list(users_to_update_map.values()),
            ['is_approver', 'is_active', 'primary_company'],
            batch_size=500,
        )

    org_to_create: List[OrganizationStructure] = []
    org_to_update: Dict[int, OrganizationStructure] = {}

    for item in pending_org_entries:
        company = item['company']
        dept = item['dept']
        req_user = users_by_email[item['req_user'].email.lower()]
        approver_users = {
            lvl: users_by_email[u.email.lower()]
            for lvl, u in item['approver_users'].items()
        }

        if not dept.company_id:
            dept.company = company
        if 1 in approver_users:
            dept.approver_1 = approver_users[1]
        if 2 in approver_users:
            dept.approver_2 = approver_users[2]
        if 3 in approver_users:
            dept.approver_3 = approver_users[3]
        dept.dept_head = approver_users.get(2) or approver_users.get(1) or dept.dept_head
        depts_to_update[dept.id] = dept

        reports_to_user = approver_users.get(1) or approver_users.get(2)
        org_key = (company.id, req_user.id, dept.id)
        existing_org = org_by_key.get(org_key)
        if existing_org:
            existing_org.position_title = item['position']
            existing_org.level_order = 1
            existing_org.reports_to = reports_to_user
            existing_org.is_dept_head = False
            if existing_org.id:
                org_to_update[existing_org.id] = existing_org
        else:
            new_org = OrganizationStructure(
                company=company,
                user=req_user,
                department=dept,
                position_title=item['position'],
                level_order=1,
                reports_to=reports_to_user,
                is_dept_head=False,
            )
            org_by_key[org_key] = new_org
            org_to_create.append(new_org)
        stats['org_mappings_synced'] += 1

    if depts_to_update:
        Department.objects.bulk_update(
            list(depts_to_update.values()),
            ['company', 'approver_1', 'approver_2', 'approver_3', 'dept_head'],
            batch_size=200,
        )
        stats['departments_synced'] = len(depts_to_update)

    if org_to_create:
        OrganizationStructure.objects.bulk_create(org_to_create, batch_size=500)
    if org_to_update:
        OrganizationStructure.objects.bulk_update(
            list(org_to_update.values()),
            ['position_title', 'level_order', 'reports_to', 'is_dept_head'],
            batch_size=500,
        )

    _bulk_sync_sso_tables(sso_records, bcrypt_hashed_pw)
    return stats


def import_user_matrix_file(uploaded_file, default_password: str = 'ceres.123') -> dict:
    filename = getattr(uploaded_file, 'name', '') or ''
    raw_bytes = uploaded_file.read(MAX_UPLOAD_SIZE_BYTES + 1)
    active_entries, email_by_account, fallback_domain, skipped_inactive = parse_and_validate_rows(
        filename, raw_bytes
    )
    return process_user_matrix_entries(
        active_entries=active_entries,
        email_by_account=email_by_account,
        fallback_domain=fallback_domain,
        skipped_inactive=skipped_inactive,
        default_password=default_password,
    )
