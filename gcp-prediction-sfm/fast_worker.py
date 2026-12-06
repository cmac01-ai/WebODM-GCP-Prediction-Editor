"""Standalone worker for GCP Prediction Editor fast OpenSfM jobs.

This module is executed by WebODM's Python interpreter as a separate process.
It does not access Django, the WebODM database or the user's browser.
Only explicitly requested outputs are extracted from the NodeODX result ZIP.
"""
import json
import os
import sys
import logging
import math
import zipfile
from datetime import datetime, timezone
from pathlib import Path

OUTPUTS = ('opensfm/reconstruction.json', 'opensfm/reference_lla.json')
IMAGE_SUFFIXES = {'.jpg', '.jpeg', '.png', '.tif', '.tiff'}
MAX_JSON_BYTES = 100 * 1024 * 1024


def atomic_json(path, data):
    path = Path(path)
    temp = path.with_suffix('.json.tmp')
    with temp.open('w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(str(temp), str(path))


def update_status(jobdir, **changes):
    jobdir = Path(jobdir)
    path = jobdir / 'status.json'
    try:
        with path.open('r', encoding='utf-8') as f:
            state = json.load(f)
    except (FileNotFoundError, ValueError):
        state = {}
    state.update(changes)
    state['updated_at'] = datetime.now(timezone.utc).isoformat()
    atomic_json(path, state)
    return state


def extract_orientation(archive, jobdir):
    """Extract and validate the exact OpenSfM JSON paths (not prefix/suffix matches)."""
    jobdir = Path(jobdir)
    with zipfile.ZipFile(archive, 'r') as z:
        names = {p.filename.replace('\\', '/'): p for p in z.infolist()}
        if len(names) != len(z.infolist()):
            raise ValueError('ZIP contém caminhos duplicados.')
        missing = [name for name in OUTPUTS if name not in names]
        if missing:
            raise ValueError('Faltam arquivos no all.zip: ' + ', '.join(missing))
        results = {}
        # Parse every file before writing either one, to avoid partial success.
        for name in OUTPUTS:
            entry = names[name]
            if entry.file_size > MAX_JSON_BYTES:
                raise ValueError('JSON excede limite de 100 MiB: ' + name)
            content = z.read(entry)
            parsed = json.loads(content.decode('utf-8-sig'))
            if name.endswith('reference_lla.json'):
                if not isinstance(parsed, dict) or not all(isinstance(parsed.get(k), (int, float)) and not isinstance(parsed[k], bool) and math.isfinite(parsed[k]) for k in ('latitude', 'longitude', 'altitude')):
                    raise ValueError('reference_lla.json não possui coordenadas válidas.')
            else:
                if not isinstance(parsed, list) or not any(isinstance(x, dict) and x.get('shots') and x.get('cameras') for x in parsed):
                    raise ValueError('reconstruction.json não contém reconstrução com shots/cameras.')
            results[name] = content
        for name, content in results.items():
            dest = jobdir / Path(name).name
            dest.write_bytes(content)
        return {Path(name).name: len(results[name]) for name in OUTPUTS}


def run(jobdir):
    logging.disable(logging.CRITICAL)  # third-party log messages may contain authenticated URLs
    from pyodx import Node
    jobdir = Path(jobdir).resolve()
    config = json.loads((jobdir / 'config.json').read_text(encoding='utf-8'))
    token = os.environ.pop('GCP_PYODX_TOKEN', '')
    node = Node(config['host'], int(config['port']), token=token, timeout=60)
    del token
    info = node.info()
    print('Connected to NodeODX API:', getattr(info, 'version', None), 'Engine:', getattr(info, 'engine_version', None), flush=True)
    root = Path(config['photos_dir'])
    images = sorted(str(p) for p in root.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_SUFFIXES)
    if len(images) < 3:
        raise ValueError('Pasta deve conter pelo menos 3 imagens.')
    update_status(jobdir, state='uploading', phase='Enviando fotografias', images=len(images), progress=0)
    last = [-10]

    def upload_progress(p):
        try:
            value = round(float(p), 1)
        except (ValueError, TypeError):
            return
        if value - last[0] >= 3 or value >= 100:
            last[0] = value
            update_status(jobdir, state='uploading', phase='Enviando fotografias', progress=value)

    task = node.create_task(
        files=images,
        options={'end-with': 'opensfm', 'feature-quality': 'lowest'},
        name='GCP Prediction - Fast OpenSfM', outputs=list(OUTPUTS),
        progress_callback=upload_progress, parallel_uploads=4,
    )
    update_status(jobdir, state='processing', phase='OpenSfM em execução', progress=0, node_task_uuid=task.uuid)
    print('NodeODX task:', task.uuid, flush=True)
    old = {'status': None, 'progress': None}

    def on_status(info):
        status = str(info.status)
        progress = getattr(info, 'progress', None)
        if status != old['status'] or progress != old['progress']:
            old.update(status=status, progress=progress)
            update_status(jobdir, state='processing', phase=status, progress=progress)

    task.wait_for_completion(status_callback=on_status, interval=5)
    update_status(jobdir, state='downloading', phase='Baixando arquivos de orientação', progress=100)
    archive = task.download_zip(str(jobdir), parallel_downloads=1)
    sizes = extract_orientation(archive, jobdir)
    # Keep the archive for diagnostic purposes; it should only include requested outputs.
    update_status(jobdir, state='completed', phase='Orientações prontas para carregar', progress=100, files=sizes)
    print('SUCCESS:', sizes, flush=True)


if __name__ == '__main__':
    directory = Path(sys.argv[1]).resolve()
    try:
        run(directory)
    except Exception as exc:
        print('Worker failed:', type(exc).__name__, flush=True)
        update_status(directory, state='failed', phase='Falha no processamento', error='Falha no worker. Tipo: ' + type(exc).__name__)
        sys.exit(1)
