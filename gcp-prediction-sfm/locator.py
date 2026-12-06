"""Read-only local NodeODX data index. No WebODM/Django dependency here."""
import json
import os
import re
import uuid
from pathlib import Path

MAX_TASKS_JSON_BYTES = 8 * 1024 * 1024
UUID_RE = re.compile(r'^[0-9a-fA-F-]{36}$')


def candidate_roots(configured=None):
    """Only shallow known locations; never recursively search arbitrary drives."""
    out = []
    for val in (configured, os.environ.get('WEBODM_GCP_NODEODX_DATA_DIR')):
        if val and str(val).strip():
            out.append(str(val).strip())
    for drive in ('D:', 'C:'):
        out.append(drive + r'\WebODM\resources\app\apps\NodeODX\data')
    # Common Linux container mount points are examples, not guaranteed.
    out.extend(['/webodm/nodeodm-data', '/data/nodeodm', '/nodeodm/data'])
    unique = []
    for val in out:
        if val not in unique:
            unique.append(val)
    return unique


def valid_root(root):
    p = Path(root).expanduser()
    if not p.is_absolute():
        raise ValueError('O diretório deve ser absoluto e visível ao servidor WebODM.')
    p = p.resolve(strict=False)
    if not p.is_dir():
        raise FileNotFoundError('Diretório não acessível ao processo WebODM: ' + str(p))
    if not (p / 'tasks.json').is_file():
        raise FileNotFoundError('tasks.json não encontrado nesse diretório: ' + str(p))
    return p


def find_root(configured=None):
    for candidate in candidate_roots(configured):
        try:
            return valid_root(candidate)
        except (OSError, ValueError):
            continue
    return None


def safe_uuid(val):
    if not isinstance(val, str) or not UUID_RE.fullmatch(val):
        return None
    try:
        obj = uuid.UUID(val)
        # Canonical UUID only; guard against path tricks and malformed names.
        if str(obj) != val.lower():
            return None
        return str(obj)
    except ValueError:
        return None


def read_index(root):
    root = valid_root(root)
    path = root / 'tasks.json'
    if path.stat().st_size > MAX_TASKS_JSON_BYTES:
        raise ValueError('tasks.json maior que o limite de segurança de 8 MiB.')
    with path.open('r', encoding='utf-8-sig') as handle:
        raw = json.load(handle)
    if not isinstance(raw, list):
        raise ValueError('tasks.json deve conter uma lista de tarefas.')
    if len(raw) > 10000:
        raise ValueError('tasks.json excede 10.000 tarefas.')
    entries = []
    seen = set()
    for item in raw:
        if not isinstance(item, dict):
            continue
        uid = safe_uuid(item.get('uuid'))
        if not uid or uid in seen:
            continue
        seen.add(uid)
        status = item.get('status')
        status_code = status.get('code') if isinstance(status, dict) else None
        entries.append({'uuid': uid, 'name': str(item.get('name') or uid)[:250],
                        'status_code': status_code})
    return entries


def task_files(root, uid):
    """Reject symlinks escaping root, return filenames and sizes only."""
    canonical = safe_uuid(uid)
    if not canonical:
        raise ValueError('Identificador de tarefa inválido.')
    r = valid_root(root)
    task_dir = (r / canonical).resolve(strict=False)
    if r not in task_dir.parents:
        raise ValueError('Pasta de tarefa fora da raiz autorizada.')
    opensfm = task_dir / 'opensfm'
    result = {}
    for key in ('reconstruction.json', 'reference_lla.json'):
        path = (opensfm / key).resolve(strict=False)
        if task_dir not in path.parents or not path.is_file():
            result[key] = {'found': False}
        else:
            result[key] = {'found': True, 'size_bytes': path.stat().st_size}
    return result


def reference_summary(root, uid):
    canonical = safe_uuid(uid)
    if not canonical:
        raise ValueError('Identificador inválido.')
    r = valid_root(root)
    p = (r / canonical / 'opensfm' / 'reference_lla.json').resolve(strict=False)
    if r not in p.parents or not p.is_file():
        return None
    if p.stat().st_size > 100000:
        return None
    with p.open('r', encoding='utf-8-sig') as f:
        value = json.load(f)
    if not isinstance(value, dict):
        return None
    return {k: value.get(k) for k in ('latitude', 'longitude', 'altitude')}
