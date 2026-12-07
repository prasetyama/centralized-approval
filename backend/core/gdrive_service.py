"""
Google Shared Drive Upload Service
==================================
Uploads quotation attachments to Google Shared Drive using a Service Account,
returning only the Drive URL (no base64 stored in DB).

Mitigates the 500,000-item Shared Drive limit via:
1. Automatic YYYY/MM subfolder sharding.
2. Multi-Shared Drive rotation when multiple drive/folder IDs are configured
   via GDRIVE_SHARED_DRIVE_IDS (rotating before GDRIVE_MAX_FILES_PER_DRIVE).
"""
import json
import logging
import os
import time
import uuid

import requests
from django.conf import settings
from django.utils import timezone
from google.auth.transport.requests import Request as GoogleAuthRequest
from google.oauth2 import service_account

logger = logging.getLogger(__name__)

DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files'
DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files'
DRIVE_SCOPE = ['https://www.googleapis.com/auth/drive']

# In-memory cache of (folder_id) -> resolved subfolder ID to avoid repeated lookups
_FOLDER_CACHE: dict[tuple[str, str], str] = {}
# Cache of drive item counts: drive_id -> (count, timestamp)
_DRIVE_COUNT_CACHE: dict[str, tuple[int, float]] = {}


class GDriveUploadError(Exception):
    def __init__(self, message: str, status_code: int = 500):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _get_auth_headers() -> dict[str, str]:
    creds_env = (os.getenv('GDRIVE_CREDENTIALS') or '').strip()
    default_sa_path = os.path.join(settings.BASE_DIR, creds_env) if creds_env else None
    sa_path = getattr(settings, 'GOOGLE_SERVICE_ACCOUNT_FILE', default_sa_path)

    if not sa_path or not os.path.exists(sa_path):
        raise GDriveUploadError(
            'Google Drive credentials file (GDRIVE_CREDENTIALS) tidak ditemukan di server.',
            status_code=500,
        )

    creds = service_account.Credentials.from_service_account_file(sa_path, scopes=DRIVE_SCOPE)
    creds.refresh(GoogleAuthRequest())
    return {'Authorization': f'Bearer {creds.token}'}


def _get_configured_root_ids() -> list[str]:
    raw_multi = (os.getenv('GDRIVE_SHARED_DRIVE_IDS') or '').strip()
    if raw_multi:
        ids = [x.strip() for x in raw_multi.split(',') if x.strip()]
        if ids:
            return ids

    single = (
        os.getenv('GDRIVE_QUOTATION_FOLDER_ID')
        or os.getenv('GDRIVE_FOLDER_ID')
        or ''
    ).strip()
    return [single] if single else []


def _estimate_drive_item_count(drive_id: str, headers: dict[str, str]) -> int:
    now = time.time()
    cached = _DRIVE_COUNT_CACHE.get(drive_id)
    if cached and (now - cached[1]) < 300:
        return cached[0]

    # Quick check: see if drive has >= max threshold using pageSize=1000?
    # To keep latency low, we only paginate if needed or track increments locally.
    count = 0
    page_token = None
    max_pages = 5  # cap API calls for safety
    for _ in range(max_pages):
        params = {
            'corpora': 'drive',
            'driveId': drive_id,
            'includeItemsFromAllDrives': 'true',
            'supportsAllDrives': 'true',
            'q': 'trashed = false',
            'fields': 'nextPageToken,files(id)',
            'pageSize': 1000,
        }
        if page_token:
            params['pageToken'] = page_token
        resp = requests.get(DRIVE_FILES_URL, headers=headers, params=params, timeout=15)
        if resp.status_code != 200:
            break
        data = resp.json()
        count += len(data.get('files', []))
        page_token = data.get('nextPageToken')
        if not page_token:
            break

    _DRIVE_COUNT_CACHE[drive_id] = (count, now)
    return count


def _select_target_root(headers: dict[str, str]) -> str:
    root_ids = _get_configured_root_ids()
    if not root_ids:
        raise GDriveUploadError(
            'Konfigurasi GDRIVE_SHARED_DRIVE_IDS / GDRIVE_FOLDER_ID belum diisi pada environment server.',
            status_code=500,
        )

    if len(root_ids) == 1:
        return root_ids[0]

    try:
        max_files = int(os.getenv('GDRIVE_MAX_FILES_PER_DRIVE', '450000'))
    except ValueError:
        max_files = 450000

    for root_id in root_ids:
        try:
            cnt = _estimate_drive_item_count(root_id, headers)
            if cnt < max_files:
                return root_id
        except Exception as exc:
            logger.warning(f"Failed checking item count for Shared Drive {root_id}: {exc}")
            return root_id

    # Fallback to last configured drive if all reached threshold
    return root_ids[-1]


def _get_or_create_subfolder(parent_id: str, folder_name: str, headers: dict[str, str]) -> str:
    cache_key = (parent_id, folder_name)
    if cache_key in _FOLDER_CACHE:
        return _FOLDER_CACHE[cache_key]

    safe_name = folder_name.replace("'", "\\'")
    q = (
        f"name = '{safe_name}' and '{parent_id}' in parents "
        f"and mimeType = 'application/vnd.google-apps.folder' and trashed = false"
    )
    resp = requests.get(
        DRIVE_FILES_URL,
        headers=headers,
        params={
            'q': q,
            'fields': 'files(id,name)',
            'supportsAllDrives': 'true',
            'includeItemsFromAllDrives': 'true',
            'pageSize': 1,
        },
        timeout=15,
    )
    if resp.status_code == 200:
        files = resp.json().get('files', [])
        if files:
            folder_id = files[0]['id']
            _FOLDER_CACHE[cache_key] = folder_id
            return folder_id

    create_resp = requests.post(
        DRIVE_FILES_URL,
        headers={**headers, 'Content-Type': 'application/json'},
        params={'supportsAllDrives': 'true', 'fields': 'id'},
        json={
            'name': folder_name,
            'mimeType': 'application/vnd.google-apps.folder',
            'parents': [parent_id],
        },
        timeout=15,
    )
    if create_resp.status_code not in (200, 201):
        raise GDriveUploadError(
            f"Gagal membuat subfolder '{folder_name}' di Shared Drive: {create_resp.text}",
            status_code=500,
        )

    folder_id = create_resp.json()['id']
    _FOLDER_CACHE[cache_key] = folder_id
    return folder_id


def upload_quotation_file(file_obj, request_id: str | int | None = None) -> dict:
    """
    Upload a Django UploadedFile to Google Shared Drive under YYYY/MM sharded folder
    and return metadata with the Drive URL.
    """
    headers = _get_auth_headers()
    root_id = _select_target_root(headers)

    now = timezone.localtime()
    year_folder_id = _get_or_create_subfolder(root_id, str(now.year), headers)
    month_folder_id = _get_or_create_subfolder(year_folder_id, f"{now.month:02d}", headers)

    original_name = getattr(file_obj, 'name', 'quotation') or 'quotation'
    prefix = f"REQ-{request_id}_" if request_id else ''
    drive_filename = f"{prefix}{original_name}"
    mime_type = getattr(file_obj, 'content_type', None) or 'application/octet-stream'
    file_bytes = file_obj.read()
    file_size = getattr(file_obj, 'size', None) or len(file_bytes)

    boundary = f"----AntigravityBoundary{uuid.uuid4().hex}"
    metadata_part = json.dumps({
        'name': drive_filename,
        'parents': [month_folder_id],
    }).encode('utf-8')

    body = (
        f"--{boundary}\r\n"
        f"Content-Type: application/json; charset=UTF-8\r\n\r\n"
    ).encode('utf-8') + metadata_part + (
        f"\r\n--{boundary}\r\n"
        f"Content-Type: {mime_type}\r\n\r\n"
    ).encode('utf-8') + file_bytes + f"\r\n--{boundary}--\r\n".encode('utf-8')

    upload_resp = requests.post(
        DRIVE_UPLOAD_URL,
        headers={
            **headers,
            'Content-Type': f'multipart/related; boundary={boundary}',
        },
        params={
            'uploadType': 'multipart',
            'supportsAllDrives': 'true',
            'fields': 'id,name,webViewLink,size,mimeType',
        },
        data=body,
        timeout=60,
    )

    if upload_resp.status_code not in (200, 201):
        logger.error(f"Google Drive upload failed ({upload_resp.status_code}): {upload_resp.text}")
        raise GDriveUploadError(
            f"Gagal mengunggah file ke Google Shared Drive (HTTP {upload_resp.status_code}).",
            status_code=500,
        )

    res_json = upload_resp.json()
    file_id = res_json['id']
    drive_url = res_json.get('webViewLink') or f"https://drive.google.com/file/d/{file_id}/view"

    # Increment cached drive item count
    if root_id in _DRIVE_COUNT_CACHE:
        prev_cnt, ts = _DRIVE_COUNT_CACHE[root_id]
        _DRIVE_COUNT_CACHE[root_id] = (prev_cnt + 1, ts)

    return {
        'drive_file_id': file_id,
        'drive_id': root_id,
        'url': drive_url,
        'name': original_name,
        'size': file_size,
        'type': mime_type,
    }


def delete_drive_file(file_id: str) -> bool:
    """Permanently delete (or trash if Content Manager) a file from Shared Drive."""
    if not file_id:
        return False
    try:
        headers = _get_auth_headers()
        resp = requests.delete(
            f"{DRIVE_FILES_URL}/{file_id}",
            headers=headers,
            params={'supportsAllDrives': 'true'},
            timeout=15,
        )
        if resp.status_code in (200, 204):
            return True
        # Fallback to moving to Trash if service account lacks Organizer/Manager role
        trash_resp = requests.patch(
            f"{DRIVE_FILES_URL}/{file_id}",
            headers={**headers, 'Content-Type': 'application/json'},
            params={'supportsAllDrives': 'true'},
            json={'trashed': True},
            timeout=15,
        )
        return trash_resp.status_code == 200
    except Exception as exc:
        logger.warning(f"Failed to delete Shared Drive file {file_id}: {exc}")
        return False


GOOGLE_WORKSPACE_EXPORT_MAP = {
    'application/vnd.google-apps.document': (
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        '.docx',
    ),
    'application/vnd.google-apps.spreadsheet': (
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        '.xlsx',
    ),
    'application/vnd.google-apps.presentation': (
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        '.pptx',
    ),
}


def download_drive_file(file_id: str) -> tuple[bytes, str, str]:
    """
    Download a file directly from Google Shared Drive via Service Account.
    Returns (content_bytes, filename, mime_type).
    """
    if not file_id:
        raise GDriveUploadError('file_id wajib diisi.', status_code=400)

    headers = _get_auth_headers()
    meta_resp = requests.get(
        f"{DRIVE_FILES_URL}/{file_id}",
        headers=headers,
        params={'supportsAllDrives': 'true', 'fields': 'id,name,mimeType'},
        timeout=15,
    )
    if meta_resp.status_code != 200:
        raise GDriveUploadError(
            f"File tidak ditemukan di Google Drive (HTTP {meta_resp.status_code}).",
            status_code=404 if meta_resp.status_code == 404 else 500,
        )

    meta = meta_resp.json()
    filename = meta.get('name') or 'download'
    mime_type = meta.get('mimeType') or 'application/octet-stream'

    if mime_type.startswith('application/vnd.google-apps.'):
        export_mime, ext = GOOGLE_WORKSPACE_EXPORT_MAP.get(
            mime_type, ('application/pdf', '.pdf')
        )
        if not filename.lower().endswith(ext):
            filename = f"{filename}{ext}"
        file_resp = requests.get(
            f"{DRIVE_FILES_URL}/{file_id}/export",
            headers=headers,
            params={'mimeType': export_mime},
            timeout=60,
        )
        mime_type = export_mime
    else:
        file_resp = requests.get(
            f"{DRIVE_FILES_URL}/{file_id}",
            headers=headers,
            params={'alt': 'media', 'supportsAllDrives': 'true'},
            timeout=60,
        )

    if file_resp.status_code != 200:
        raise GDriveUploadError(
            f"Gagal mengunduh file dari Google Drive (HTTP {file_resp.status_code}).",
            status_code=500,
        )

    return file_resp.content, filename, mime_type


