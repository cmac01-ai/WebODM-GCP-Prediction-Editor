"""WebODM GCP Prediction Editor: authorized orientation access and PyODX jobs."""
import json
import os
import sys
import uuid
import subprocess
import re
import math
from pathlib import Path

from app.plugins import PluginBase, Menu, MountPoint
from app.models import Project, Task
from nodeodm.models import ProcessingNode
from django.contrib.auth.decorators import login_required
from django.http import JsonResponse, FileResponse
from django.shortcuts import render
from django.views.decorators.http import require_GET, require_POST
from django.utils.translation import gettext as _
from guardian.shortcuts import get_objects_for_user

# WebODM loads the package under its plugin-specific namespace.
from .locator import candidate_roots, find_root, valid_root, safe_uuid
from .i18n import load_languages

SETTINGS_FILE = Path(__file__).resolve().parent / 'nodeodx-root.json'


def configured_root():
    # Environment variable takes precedence over saved administrator setting.
    value = os.environ.get('WEBODM_GCP_NODEODX_DATA_DIR')
    if value:
        return value
    try:
        with SETTINGS_FILE.open('r', encoding='utf-8') as fp:
            data = json.load(fp)
        if isinstance(data, dict) and isinstance(data.get('root'), str):
            return data['root']
    except (OSError, ValueError, TypeError):
        pass
    return None


def _authorized_tasks(user):
    """WebODM's database is authoritative. NodeODX tasks.json is not a task catalog."""
    if user.is_superuser:
        return Task.objects.all()
    projects = get_objects_for_user(user, 'view_project', Project, accept_global_perms=False)
    return Task.objects.filter(project__in=projects)


def _authorized_task(user, uid):
    """Enforce project permissions before returning metadata or file bytes."""
    if not safe_uuid(uid):
        return None
    return _authorized_tasks(user).filter(uuid=uid).first()


def _pair_for_task(task, root=None):
    """Use WebODM's downloaded task assets first; NodeODX task UUID second.

    No directory traversal from user input is allowed. Only two fixed JSON filenames
    are served and the task must be authorized in the WebODM database.
    """
    files = ('reconstruction.json', 'reference_lla.json')
    candidates = []
    try:
        base = Path(task.assets_path('opensfm')).resolve(strict=False)
        candidates.append(('webodm-assets', base))
    except (AttributeError, OSError, ValueError, TypeError):
        pass
    if root is not None:
        uid = safe_uuid(str(task.uuid))
        if uid:
            node_dir = (root / uid).resolve(strict=False)
            if root in node_dir.parents:
                opensfm = (node_dir / 'opensfm').resolve(strict=False)
                if node_dir in opensfm.parents:
                    candidates.append(('nodeodx', opensfm))
    diagnostics = []
    for source, base in candidates:
        base = base.resolve(strict=False)
        record = {}
        for filename in files:
            candidate = (base / filename).resolve(strict=False)
            found = base in candidate.parents and candidate.is_file()
            record[filename] = ({'found': True, 'size_bytes': candidate.stat().st_size}
                                if found else {'found': False})
        diagnostics.append((source, base, record))
        if all(record[n]['found'] for n in files):
            return source, base, record
    if diagnostics:
        # Prefer the location with most of the expected files for useful diagnostics.
        return max(diagnostics, key=lambda d: sum(d[2][f]['found'] for f in files))
    return 'unavailable', None, {n: {'found': False} for n in files}


def _reference_at(base):
    if base is None:
        return None
    p = (base / 'reference_lla.json').resolve(strict=False)
    if base not in p.parents or not p.is_file() or p.stat().st_size > 100000:
        return None
    with p.open('r', encoding='utf-8-sig') as fp:
        data = json.load(fp)
    if not isinstance(data, dict):
        return None
    return {key: data.get(key) for key in ('latitude', 'longitude', 'altitude')}


def _json_error(message, code=400):
    return JsonResponse({'error': message}, status=code)


class Plugin(PluginBase):
    def main_menu(self):
        return [Menu(_('GCP Prediction Editor'), self.public_url(''), 'fa fa-crosshairs fa-fw')]

    def app_mount_points(self):
        @login_required
        def index(request):
            return render(request, self.template_path('index.html'),
                          {'is_admin': bool(request.user.is_superuser), 'gcp_languages': load_languages()})

        @login_required
        @require_GET
        def status(request):
            configured = configured_root()
            root = find_root(configured)
            return JsonResponse({
                'found': root is not None,
                'root': str(root) if root and request.user.is_superuser else None,
                'candidates': candidate_roots(configured) if request.user.is_superuser else [],
                'editable': bool(request.user.is_superuser and not os.environ.get('WEBODM_GCP_NODEODX_DATA_DIR')),
                'message': 'Raiz NodeODX encontrada.' if root else
                           'Raiz NodeODX indisponível no sistema de arquivos visto pelo servidor WebODM.'
            })

        @login_required
        @require_POST
        def set_root(request):
            if not request.user.is_superuser:
                return _json_error('Apenas administradores podem configurar o diretório.', 403)
            if os.environ.get('WEBODM_GCP_NODEODX_DATA_DIR'):
                return _json_error('Diretório definido por variável de ambiente; ajuste no servidor.', 409)
            try:
                data = json.loads(request.body.decode('utf-8'))
                if not isinstance(data, dict):
                    return _json_error('Parâmetros inválidos.')
                path = str(data.get('root') or '').strip()
                root = valid_root(path)
                # Only a validated absolute path; file never contains credentials.
                tmp = SETTINGS_FILE.with_suffix('.json.tmp')
                with tmp.open('w', encoding='utf-8') as fp:
                    json.dump({'root': str(root)}, fp)
                os.replace(str(tmp), str(SETTINGS_FILE))
                return JsonResponse({'ok': True, 'root': str(root)})
            except (OSError, ValueError, TypeError, json.JSONDecodeError) as exc:
                return _json_error(str(exc))

        @login_required
        @require_GET
        def tasks(request):
            """List authorized WebODM tasks even if NodeODX's index is stale."""
            root = find_root(configured_root())
            try:
                result = []
                for task in _authorized_tasks(request.user):
                    uid = safe_uuid(str(task.uuid))
                    if not uid:
                        continue
                    source, base, files = _pair_for_task(task, root)
                    result.append({
                        'uuid': uid,
                        'name': str(task.name or ('WebODM #' + str(task.id))),
                        'status_code': task.status,
                        'source': source,
                        'files': files,
                        'webodm_task_id': task.id,
                    })
                result.sort(key=lambda item: (not item['files']['reconstruction.json']['found'],
                                              item['name'].lower()))
                return JsonResponse({'tasks': result, 'count': len(result),
                                     'with_reconstruction': sum(bool(t['files']['reconstruction.json']['found'])
                                                                for t in result)})
            except (OSError, ValueError, TypeError) as exc:
                return _json_error('Falha no servidor. Tipo: ' + type(exc).__name__, 500)

        @login_required
        @require_GET
        def inspect(request):
            uid = safe_uuid(request.GET.get('uuid'))
            task = _authorized_task(request.user, uid)
            if task is None:
                return _json_error('Tarefa inexistente ou não autorizada.', 403)
            try:
                source, base, files = _pair_for_task(task, find_root(configured_root()))
                return JsonResponse({'uuid': uid, 'source': source,
                                     'files': files, 'reference': _reference_at(base)})
            except (OSError, ValueError, TypeError) as exc:
                return _json_error('Falha no servidor. Tipo: ' + type(exc).__name__, 500)

        @login_required
        @require_GET
        def orientation(request):
            """Authorized, bounded delivery of OpenSfM JSON without exposing disk paths."""
            uid = safe_uuid(request.GET.get('uuid'))
            kind = request.GET.get('file')
            if not uid or kind not in ('reconstruction.json', 'reference_lla.json'):
                return _json_error('Parâmetros inválidos.')
            task = _authorized_task(request.user, uid)
            if task is None:
                return _json_error('Tarefa inexistente ou não autorizada.', 403)
            try:
                source, base, files = _pair_for_task(task, find_root(configured_root()))
                if base is None or not files[kind]['found']:
                    return _json_error('Arquivo não encontrado nos resultados WebODM nem no NodeODX. '
                                       'Confirme se a tarefa exportou opensfm/reconstruction.json.', 404)
                path = (base / kind).resolve(strict=False)
                if base not in path.parents or not path.is_file():
                    return _json_error('Arquivo OpenSfM não localizado.', 404)
                if path.stat().st_size > 100 * 1024 * 1024:
                    return _json_error('Arquivo excede 100 MiB.', 413)
                response = FileResponse(path.open('rb'), content_type='application/json')
                response['Cache-Control'] = 'no-store'
                response['X-Content-Type-Options'] = 'nosniff'
                return response
            except (OSError, ValueError, TypeError) as exc:
                return _json_error('Falha no servidor. Tipo: ' + type(exc).__name__, 500)

        # Fast OpenSfM tasks run on a separate PyODX worker process.
        # This first integration intentionally restricts server filesystem access
        # and processing-node credentials to WebODM administrators.
        def _fast_dir():
            base = Path(self.get_persistent_path('fast-pyodx'))
            base.mkdir(parents=True, exist_ok=True)
            return base.resolve()

        def _fast_job(jid):
            if not isinstance(jid, str) or not re.fullmatch(r'[0-9a-f]{32}', jid):
                return None
            base = _fast_dir()
            path = (base / jid).resolve()
            return path if path.parent == base and path.is_dir() else None

        def _fast_admin(request):
            return bool(request.user.is_superuser)

        def _node_from_request(data):
            """Server-side allowlist: only registered processing nodes, never browser credentials."""
            try:
                pk = int(data.get('node_id'))
                if pk < 1:
                    raise ValueError()
            except (TypeError, ValueError, OverflowError):
                raise ValueError('Selecione um nó de processamento cadastrado no WebODM.')
            node = ProcessingNode.objects.filter(pk=pk).first()
            if node is None:
                raise ValueError('Nó de processamento não encontrado. Atualize a lista.')
            return node

        @login_required
        @require_GET
        def fast_nodes(request):
            if not _fast_admin(request):
                return _json_error('Acesso restrito ao administrador.', 403)
            try:
                nodes = ProcessingNode.objects.all().order_by('id')
                result = [{'id': n.pk, 'label': n.label or str(n),
                           'hostname': n.hostname, 'port': n.port,
                           'engine': n.engine or '', 'has_token': bool(n.token)}
                          for n in nodes]
                response = JsonResponse({'nodes': result, 'source': 'webodm-processingnode', 'version': '0.4.0'})
                response['Cache-Control'] = 'no-store'
                return response
            except Exception as exc:
                # Diagnostic contains the exception class only; never expose passwords or tokens.
                return _json_error('Erro ao consultar cadastro WebODM (' + type(exc).__name__ + ').', 500)

        @login_required
        @require_POST
        def fast_check(request):
            if not _fast_admin(request):
                return _json_error('Acesso restrito ao administrador.', 403)
            try:
                data = json.loads(request.body)
                if not isinstance(data, dict):
                    return _json_error('Parâmetros inválidos.')
                node = _node_from_request(data)
                # WebODM's native ProcessingNode API client uses the registered token.
                with self.python_imports():
                    info = node.api_client().info()
                # PyODX Node.info() returns a NodeInfo object, not a dict.
                # WebODM also consumes it via .version / .engine_version.
                return JsonResponse({'ok': True, 'node_id': node.pk,
                                     'version': getattr(info, 'version', None),
                                     'engine': getattr(info, 'engine', None),
                                     'engine_version': getattr(info, 'engine_version', None)})
            except ValueError as exc:
                return _json_error('Falha de conexão/autenticação com nó cadastrado. Verifique no painel Nós de processamento. Tipo: ' + type(exc).__name__, 400)
            except ImportError:
                return _json_error('Biblioteca PyODX indisponível no Python do servidor WebODM. Verifique requirements.txt e reinicie o WebODM.', 503)
            except Exception as exc:
                # Never include a credential in error messages.
                return _json_error('Falha de conexão/autenticação com nó cadastrado. Verifique no painel Nós de processamento. Tipo: ' + type(exc).__name__, 502)

        @login_required
        @require_POST
        def fast_start(request):
            if not _fast_admin(request):
                return _json_error('Acesso restrito ao administrador.', 403)
            lock = None
            try:
                candidate_lock = _fast_dir() / "start.lock"
                try:
                    fd = os.open(str(candidate_lock), os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
                except FileExistsError:
                    return _json_error("A inicialização já está em andamento.", 409)
                lock = candidate_lock
                os.close(fd)
                data = json.loads(request.body)
                if not isinstance(data, dict):
                    return _json_error('Parâmetros inválidos.')
                node = _node_from_request(data)
                host, port, token = node.hostname, int(node.port), node.token
                photos_input = Path(str(data.get('photos_dir', '')))
                if not photos_input.is_absolute():
                    return _json_error('O diretório deve ser absoluto e visível ao servidor WebODM.')
                photos_dir = photos_input.resolve(strict=True)
                if not photos_dir.is_dir():
                    return _json_error('A pasta das fotografias não existe no servidor.')
                types = {'.jpg', '.jpeg', '.png', '.tif', '.tiff'}
                count = sum(p.is_file() and p.suffix.lower() in types for p in photos_dir.iterdir())
                if count < 3:
                    return _json_error('A pasta deve conter pelo menos três fotografias.')
                base = _fast_dir()
                for existing in base.iterdir():
                    statusfile = existing / 'status.json'
                    if not statusfile.is_file():
                        continue
                    try:
                        stat = json.loads(statusfile.read_text(encoding='utf-8'))
                        if stat.get('state') in ('queued', 'uploading', 'processing', 'downloading') and (
                            __import__('time').time() - statusfile.stat().st_mtime < 12 * 3600):
                            # Avoid concurrent tasks from the plugin; a stalled process
                            # can be investigated via the worker.log file.
                            return _json_error('Já existe uma tarefa rápida em andamento: ' + existing.name, 409)
                    except (OSError, ValueError, TypeError):
                        pass
                jid = uuid.uuid4().hex
                jobdir = base / jid
                jobdir.mkdir(mode=0o700)
                config = {'host': host, 'port': port, 'node_id': node.pk, 'photos_dir': str(photos_dir), 'images': count}
                (jobdir / 'config.json').write_text(json.dumps(config, ensure_ascii=False), encoding='utf-8')
                status = {'job_id': jid, 'state': 'queued', 'phase': 'Preparando PyODX',
                          'progress': 0, 'images': count, 'owner': request.user.pk}
                (jobdir / 'status.json').write_text(json.dumps(status, ensure_ascii=False), encoding='utf-8')
                worker = Path(__file__).resolve().parent / 'fast_worker.py'
                env = os.environ.copy()
                env['GCP_PYODX_TOKEN'] = token or ''  # inherited by worker, never written to files or URLs
                packages = self.get_python_packages_path()
                env['PYTHONPATH'] = packages + os.pathsep + env.get('PYTHONPATH', '')
                startup = {'stdin': subprocess.DEVNULL, 'stdout': (jobdir / 'worker.log').open('ab'),
                           'stderr': subprocess.STDOUT, 'env': env, 'cwd': str(worker.parent)}
                try:
                    proc = subprocess.Popen([sys.executable, '-u', str(worker), str(jobdir)],
                                            creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0), **startup)
                except (OSError, ValueError, TypeError):
                    status.update(state='failed', phase='Falha no processamento')
                    (jobdir / 'status.json').write_text(json.dumps(status), encoding='utf-8')
                    raise
                finally:
                    startup['stdout'].close()
                return JsonResponse({'ok': True, 'job_id': jid, 'images': count})
            except (OSError, ValueError, TypeError) as exc:
                return _json_error('Não foi possível iniciar: verifique nó cadastrado, diretório de fotos no servidor e permissões. Tipo: ' + type(exc).__name__, 400)

            finally:
                if lock is not None:
                    try:
                        lock.unlink(missing_ok=True)
                    except OSError:
                        pass

        @login_required
        @require_GET
        def fast_status(request):
            if not _fast_admin(request):
                return _json_error('Acesso restrito ao administrador.', 403)
            jobdir = _fast_job(request.GET.get('job_id'))
            if not jobdir:
                return _json_error('Tarefa rápida não encontrada.', 404)
            try:
                data = json.loads((jobdir / 'status.json').read_text(encoding='utf-8'))
                if data.get('owner') != request.user.pk:
                    return _json_error('Tarefa de outro administrador.', 403)
                result = {key: data.get(key) for key in
                    ('job_id', 'state', 'phase', 'progress', 'images', 'node_task_uuid', 'files', 'node_removed')}
                if data.get('state') == 'failed':
                    result['error'] = 'Falha no processamento'
                    result['phase'] = 'Falha no processamento'
                return JsonResponse(result)
            except (OSError, ValueError) as exc:
                return _json_error('Falha na leitura do status: ' + type(exc).__name__, 500)

        @login_required
        @require_POST
        def fast_discard(request):
            """Remove only the NodeODX task created by this plugin, never a WebODM task.

            Do not remove local validated orientation JSONs, the saved status, or the log.
            The NodeODX /task/remove endpoint is responsible for its own storage cleanup.
            """
            if not _fast_admin(request):
                return _json_error('Acesso restrito ao administrador.', 403)
            try:
                payload = json.loads(request.body)
                if not isinstance(payload, dict):
                    return _json_error('Parâmetros inválidos.')
                jobdir = _fast_job(payload.get('job_id'))
                if jobdir is None:
                    return _json_error('Tarefa rápida inexistente.', 404)
                status_path = jobdir / 'status.json'
                stat = json.loads(status_path.read_text(encoding='utf-8'))
                if stat.get('owner') != request.user.pk:
                    return _json_error('Tarefa de outro administrador.', 403)
                if stat.get('state') != 'completed':
                    return _json_error('Só é possível descartar uma tarefa concluída e com os JSONs salvos.', 409)
                if stat.get('node_removed'):
                    return JsonResponse({'ok': True, 'already_removed': True,
                                         'message': 'A tarefa já foi descartada. JSONs locais preservados.'})
                config = json.loads((jobdir / 'config.json').read_text(encoding='utf-8'))
                node = ProcessingNode.objects.filter(pk=config.get('node_id')).first()
                if node is None:
                    return _json_error('Nó de processamento original não encontrado.', 404)
                if node.hostname != config.get('host') or int(node.port) != config.get('port'):
                    return _json_error('O endereço do nó mudou; exclusão bloqueada.', 409)
                node_uuid = stat.get('node_task_uuid')
                if not safe_uuid(node_uuid):
                    return _json_error('UUID da tarefa NodeODX inválido; exclusão bloqueada.', 409)
                # Validate the two *local* copies first. A successful status alone is not sufficient.
                rec = jobdir / 'reconstruction.json'
                ref = jobdir / 'reference_lla.json'
                for file in (rec, ref):
                    if file.is_symlink() or not file.is_file() or not 0 < file.stat().st_size <= 100 * 1024 * 1024:
                        return _json_error('Orientações locais ausentes ou inválidas; exclusão bloqueada.', 409)
                with rec.open('r', encoding='utf-8-sig') as fp:
                    recon_data = json.load(fp)
                with ref.open('r', encoding='utf-8-sig') as fp:
                    origin = json.load(fp)
                if not isinstance(recon_data, list) or not any(
                    isinstance(item, dict) and item.get('shots') and item.get('cameras')
                    for item in recon_data):
                    return _json_error('reconstruction.json local inválido; exclusão bloqueada.', 409)
                if not isinstance(origin, dict) or not all(
                    isinstance(origin.get(key), (int, float)) and not isinstance(origin.get(key), bool) and math.isfinite(origin[key])
                    for key in ('latitude', 'longitude', 'altitude')):
                    return _json_error('reference_lla.json local inválido; exclusão bloqueada.', 409)
                # Prevent concurrent cleanup calls for the same job.
                lock = jobdir / 'discard.lock'
                try:
                    fd = os.open(str(lock), os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
                    os.close(fd)
                except FileExistsError:
                    return _json_error('A exclusão já está em andamento.', 409)
                try:
                    # Re-read after lock acquisition to avoid duplicate requests.
                    stat = json.loads(status_path.read_text(encoding='utf-8'))
                    if stat.get('node_removed'):
                        return JsonResponse({'ok': True, 'already_removed': True,
                                             'message': 'Tarefa já descartada.'})
                    if stat.get('state') != 'completed' or stat.get('node_task_uuid') != node_uuid:
                        return _json_error('O estado da tarefa mudou; exclusão cancelada.', 409)
                    with self.python_imports():
                        # Official API removes task data on NodeODX; never unlink the folder directly.
                        removed = node.api_client().get_task(str(node_uuid)).remove()
                    if not removed:
                        return _json_error('NodeODX não confirmou a remoção da tarefa. Nada foi apagado localmente.', 502)
                    stat['node_removed'] = True
                    stat['node_removed_at'] = __import__('datetime').datetime.now(
                        __import__('datetime').timezone.utc).isoformat()
                    temp_path = jobdir / 'status.discard.tmp'
                    temp_path.write_text(json.dumps(stat, ensure_ascii=False, indent=2), encoding='utf-8')
                    os.replace(str(temp_path), str(status_path))
                finally:
                    try:
                        lock.unlink(missing_ok=True)
                    except OSError:
                        pass
                return JsonResponse({'ok': True, 'node_task_uuid': node_uuid,
                                     'message': 'Tarefa temporária removida do NodeODX. Os dois JSONs permanecem disponíveis no plugin.'})
            except (json.JSONDecodeError, UnicodeError, OSError, ValueError, TypeError) as exc:
                return _json_error('Não foi possível confirmar a integridade dos arquivos: ' + type(exc).__name__, 500)
            except Exception as exc:
                # The exception may contain a URL with the token. Never return it to the browser.
                return _json_error('NodeODX recusou ou não confirmou a exclusão. Tipo: ' + type(exc).__name__, 502)

        @login_required
        @require_GET
        def fast_latest(request):
            if not _fast_admin(request):
                return _json_error('Acesso restrito ao administrador.', 403)
            base = _fast_dir()
            candidates = sorted((p for p in base.iterdir() if p.is_dir() and re.fullmatch(r'[0-9a-f]{32}', p.name)),
                                key=lambda x: x.stat().st_mtime, reverse=True)
            for jobdir in candidates[:30]:
                try:
                    data = json.loads((jobdir / 'status.json').read_text(encoding='utf-8'))
                    if data.get('owner') == request.user.pk:
                        return JsonResponse({'job_id': jobdir.name, 'state': data.get('state')})
                except (OSError, ValueError):
                    continue
            return JsonResponse({'job_id': None})

        @login_required
        @require_GET
        def fast_orientation(request):
            if not _fast_admin(request):
                return _json_error('Acesso restrito ao administrador.', 403)
            jobdir = _fast_job(request.GET.get('job_id'))
            kind = request.GET.get('file')
            if not jobdir or kind not in ('reconstruction.json', 'reference_lla.json'):
                return _json_error('Tarefa ou arquivo inválido.', 400)
            try:
                stat = json.loads((jobdir / 'status.json').read_text(encoding='utf-8'))
                if stat.get('owner') != request.user.pk:
                    return _json_error('Tarefa de outro administrador.', 403)
                if stat.get('state') != 'completed':
                    return _json_error('Orientação ainda não concluída.', 409)
                path = jobdir / kind
                if path.is_symlink() or not path.is_file() or path.stat().st_size > 100 * 1024 * 1024:
                    return _json_error('Arquivo indisponível ou muito grande.', 404)
                res = FileResponse(path.open('rb'), content_type='application/json')
                res['Cache-Control'] = 'no-store'
                res['X-Content-Type-Options'] = 'nosniff'
                return res
            except (OSError, ValueError) as exc:
                return _json_error('Falha no servidor. Tipo: ' + type(exc).__name__, 500)

        return [
            MountPoint('$', index),
            MountPoint('status$', status),
            MountPoint('set-root$', set_root),
            MountPoint('tasks$', tasks),
            MountPoint('inspect$', inspect),
            MountPoint('orientation$', orientation),
            MountPoint('fast-nodes$', fast_nodes),
            MountPoint('fast-check$', fast_check),
            MountPoint('fast-start$', fast_start),
            MountPoint('fast-status$', fast_status),
            MountPoint('fast-discard$', fast_discard),
            MountPoint('fast-latest$', fast_latest),
            MountPoint('fast-orientation$', fast_orientation),
        ]

    def include_js_files(self):
        return ['geometry.js', 'i18n.js', 'main_v040.js']

    def include_css_files(self):
        return ['style.css']
