"""Load data-only language catalogs shipped with the plugin."""
import json
import re
from pathlib import Path


def load_languages(directory=None):
    directory = Path(directory or Path(__file__).resolve().parent / 'locale')
    catalogs = {}
    for path in sorted(directory.glob('*.json')):
        if not re.fullmatch(r'[a-zA-Z]{2,8}(?:-[a-zA-Z0-9]{2,8})*', path.stem):
            continue
        try:
            if path.stat().st_size > 512 * 1024:
                continue
            data = json.loads(path.read_text(encoding='utf-8'))
            if not isinstance(data, dict) or not isinstance(data.get('name'), str) or not isinstance(data.get('messages'), dict):
                continue
            catalogs[path.stem] = {'name': data['name'], 'messages': {k: v for k, v in data['messages'].items() if isinstance(v, str) and v}}
        except (OSError, ValueError, UnicodeError):
            continue
    return catalogs
