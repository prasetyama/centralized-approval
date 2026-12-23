import csv
import io
import os
import re
from typing import Dict, List, Optional, Tuple

from django.db import connection, transaction
from rest_framework.exceptions import ValidationError

from core.models import Company, Department, OrganizationStructure, User
import bcrypt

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


def _parse_uploaded_rows(uploaded_file) -> List[List[str]]:
    """
    Validates extension, size, magic bytes/encoding, and parses CSV/XLSX in memory.
    Never writes raw uploaded files to disk.
    """
    filename = os.path.basename(getattr(uploaded_file, 'name', '') or '')
    _, ext = os.path.splitext(filename)
    ext = ext.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ValidationError(
            f"Unsupported file type '{ext or 'unknown'}'. Only .csv and .xlsx files are allowed."
        )

    file_size = getattr(uploaded_file, 'size', None)
    if file_size is not None and file_size > MAX_UPLOAD_SIZE_BYTES:
        raise ValidationError("File size exceeds maximum limit of 5 MB.")

    raw_bytes = uploaded_file.read(MAX_UPLOAD_SIZE_BYTES + 1)
    if len(raw_bytes) > MAX_UPLOAD_SIZE_BYTES:
        raise ValidationError("File size exceeds maximum limit of 5 MB.")
    if not raw_bytes:
        raise ValidationError("Uploaded file is empty.")

    if ext == '.xlsx':
        if not raw_bytes.startswith(b'PK\x03\x04'):
            raise ValidationError("Invalid XLSX file signature.")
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

    # CSV parsing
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
    Expected order:
      CompanyCode, Active, Departement, Position, UserAccount, User Email,
      Approval1, ApprovalEmail, Approval2, ApprovalEmail, Approval3, ApprovalEmail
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


def _sync_sso_tables(email: str, name: str, department: str, role: str, username: str, raw_password: str):
    """
    Upserts user into SSO tables ('User Matrix', 'module_matrix' for APPROVAL only,
    'user_module_role' for approval) and optionally 'users' (LocalUser) if present in db-rds.
    """
    with connection.cursor() as cursor:
        cursor.execute("SHOW TABLES LIKE 'User Matrix'")
        if cursor.fetchone():
            cursor.execute("SELECT id FROM `User Matrix` WHERE LOWER(email) = LOWER(%s) LIMIT 1", [email])
            existing = cursor.fetchone()
            if existing:
                cursor.execute(
                    "UPDATE `User Matrix` SET name = %s, department = %s, role = %s, status = '1' WHERE id = %s",
                    [name[:150], department[:150], role[:50], existing[0]],
                )
            else:
                cursor.execute(
                    "INSERT INTO `User Matrix` (email, name, department, role, image, status) VALUES (%s, %s, %s, %s, '', '1')",
                    [email[:255], name[:150], department[:150], role[:50]],
                )

        cursor.execute("SHOW TABLES LIKE 'module_matrix'")
        if cursor.fetchone():
            cursor.execute(
                "SELECT id FROM `module_matrix` WHERE LOWER(email) = LOWER(%s) AND UPPER(module) = 'APPROVAL' LIMIT 1",
                [email],
            )
            if not cursor.fetchone():
                cursor.execute(
                    "INSERT INTO `module_matrix` (email, module, operator) VALUES (%s, 'APPROVAL', 'EQ')",
                    [email[:255]],
                )

        cursor.execute("SHOW TABLES LIKE 'user_module_role'")
        if cursor.fetchone():
            cursor.execute("SELECT code FROM `module` WHERE LOWER(code) = 'approval' LIMIT 1")
            mod_row = cursor.fetchone()
            if mod_row:
                mod_code = mod_row[0]
                cursor.execute(
                    "SELECT id FROM `user_module_role` WHERE LOWER(email) = LOWER(%s) AND module_code = %s LIMIT 1",
                    [email, mod_code],
                )
                if not cursor.fetchone():
                    cursor.execute(
                        "INSERT INTO `user_module_role` (email, module_code, role) VALUES (%s, %s, %s)",
                        [email[:255], mod_code, 'approval' if role.lower() == 'approver' else 'viewer'],
                    )

        cursor.execute("SHOW TABLES LIKE 'users'")
        if cursor.fetchone() and raw_password:
            try:
                hashed_pw = bcrypt.hashpw(raw_password.encode('utf-8'), bcrypt.gensalt()).decode('utf-8')
            except Exception:
                hashed_pw = None

            if hashed_pw:
                cursor.execute("SELECT id FROM `users` WHERE LOWER(username) = LOWER(%s) OR LOWER(email) = LOWER(%s) LIMIT 1", [username, email])
                if not cursor.fetchone():
                    cursor.execute(
                        "INSERT INTO `users` (username, password, role, fname, department, email) VALUES (%s, %s, %s, %s, %s, %s)",
                        [username[:255], hashed_pw, role[:50], name[:255], department[:255], email[:125]],
                    )


def _get_or_create_user(
    username: str,
    email: str,
    department_name: str,
    company: Company,
    is_approver: bool,
    raw_password: str,
    stats: dict,
) -> User:
    """
    Finds user by email first; if username collides with another email, generates a distinct username
    so duplicate-account entries with different emails remain distinct users.
    """
    existing = User.objects.filter(email__iexact=email).first()
    if existing:
        changed_fields = []
        if is_approver and not existing.is_approver:
            existing.is_approver = True
            changed_fields.append('is_approver')
        if not existing.is_active:
            existing.is_active = True
            changed_fields.append('is_active')
        if not existing.primary_company_id and company:
            existing.primary_company = company
            changed_fields.append('primary_company')
        if changed_fields:
            existing.save(update_fields=changed_fields)
        stats['users_updated'] += 1
        return existing

    # Ensure unique username if another email already owns this username
    candidate_username = username
    suffix = 1
    while User.objects.filter(username__iexact=candidate_username).exists():
        email_local = email.split('@', 1)[0]
        if suffix == 1 and email_local.lower() != candidate_username.lower():
            candidate_username = email_local
        else:
            candidate_username = f"{username}_{suffix}"
        suffix += 1

    display_name = _format_display_name(username)
    parts = display_name.split(' ', 1)
    first_name = parts[0]
    last_name = parts[1] if len(parts) > 1 else ''

    user = User(
        username=candidate_username,
        email=email,
        first_name=first_name,
        last_name=last_name,
        primary_company=company,
        is_approver=is_approver,
        is_active=True,
    )
    user.set_password(raw_password)
    user.save()
    stats['users_created'] += 1
    return user


@transaction.atomic
def import_user_matrix_file(uploaded_file, default_password: str = 'Delfi@2026') -> dict:
    rows = _parse_uploaded_rows(uploaded_file)
    if len(rows) < 2:
        raise ValidationError("Sheet must contain a header row and at least one data row.")

    col_map = _map_columns(rows[0])
    data_rows = rows[1:]

    # First pass: collect active rows and build username -> known valid email map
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

    def resolve_email(account: str, explicit_email: Optional[str]) -> str:
        if explicit_email:
            return explicit_email
        if account in email_by_account:
            return email_by_account[account]
        db_user = User.objects.filter(username__iexact=account).exclude(email='').first()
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
    seen_depts = set()
    synced_sso_emails = set()

    for entry in active_entries:
        company, _ = Company.objects.get_or_create(
            code=entry['company_code'],
            defaults={'name': f"Company {entry['company_code']}"},
        )

        dept_name = entry['department_name']
        dept_code = 'DEPT_' + re.sub(r'[^A-Z0-9]+', '_', dept_name.upper()).strip('_')
        dept_code = dept_code[:50]

        dept = Department.objects.filter(name__iexact=dept_name).first()
        if not dept:
            dept = Department.objects.filter(code__iexact=dept_code).first()
        if not dept:
            dept = Department.objects.create(name=dept_name, code=dept_code, company=company)

        req_email = resolve_email(entry['user_account'], entry['user_email'])
        req_user = _get_or_create_user(
            username=entry['user_account'],
            email=req_email,
            department_name=dept_name,
            company=company,
            is_approver=False,
            raw_password=default_password,
            stats=stats,
        )
        if req_email not in synced_sso_emails:
            _sync_sso_tables(
                email=req_email,
                name=_format_display_name(entry['user_account']),
                department=dept_name,
                role=entry['position'],
                username=req_user.username,
                raw_password=default_password,
            )
            synced_sso_emails.add(req_email)

        approver_users: Dict[int, User] = {}
        for lvl, acc_key, email_key in (
            (1, 'app1', 'app1_email'),
            (2, 'app2', 'app2_email'),
            (3, 'app3', 'app3_email'),
        ):
            acc = entry[acc_key]
            if not acc or acc in ('null', 'none'):
                continue
            app_email = resolve_email(acc, entry[email_key])
            app_user = _get_or_create_user(
                username=acc,
                email=app_email,
                department_name=dept_name,
                company=company,
                is_approver=True,
                raw_password=default_password,
                stats=stats,
            )
            approver_users[lvl] = app_user
            if app_email not in synced_sso_emails:
                _sync_sso_tables(
                    email=app_email,
                    name=_format_display_name(acc),
                    department=dept_name,
                    role='Approver',
                    username=app_user.username,
                    raw_password=default_password,
                )
                synced_sso_emails.add(app_email)

        # Update Department approver hierarchy
        dept.company = dept.company or company
        if 1 in approver_users:
            dept.approver_1 = approver_users[1]
        if 2 in approver_users:
            dept.approver_2 = approver_users[2]
        if 3 in approver_users:
            dept.approver_3 = approver_users[3]
        dept.dept_head = approver_users.get(2) or approver_users.get(1) or dept.dept_head
        dept.save()
        if dept.id not in seen_depts:
            seen_depts.add(dept.id)
            stats['departments_synced'] += 1

        # Map Requestor -> aw_organization_structure
        OrganizationStructure.objects.update_or_create(
            company=company,
            user=req_user,
            department=dept,
            defaults={
                'position_title': entry['position'],
                'level_order': 1,
                'reports_to': approver_users.get(1) or approver_users.get(2),
                'is_dept_head': False,
            },
        )
        stats['org_mappings_synced'] += 1
        stats['rows_processed'] += 1

    return stats

