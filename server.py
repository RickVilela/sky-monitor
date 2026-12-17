import io
import json
import os
import re
import socket
import threading
import time
import uuid
import zipfile
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import ProxyHandler, build_opener

import psutil
from flask import Flask, abort, jsonify, request, send_file, send_from_directory
from flask_sock import Sock
from simple_websocket import ConnectionClosed
from werkzeug.exceptions import HTTPException

from assistant_state import Assistant
from avatars import MAX_BYTES as AVATAR_MAX, AvatarLibrary
from updater import Updater
from config_store import (DEFAULTS, ID, MEDIA_EXTENSIONS, clean_config, obj, read_json,
                          revision, text, write_json)
from win_audio import AudioSpectrum

VERSION = '4.0.8-beta'
SUPPORT_EMAIL = 'henrique.vilela.f159@gmail.com'
root = Path(__file__).resolve().parent
data_dir = Path(os.environ.get('SKY_DATA_DIR', root))
media = data_dir / 'media'
media.mkdir(parents=True, exist_ok=True)
settings = data_dir / 'settings.json'
profiles_path = data_dir / 'profiles.json'
catalog_path = data_dir / 'media-library.json'
lock = threading.RLock()
loopback = ('127.0.0.1', '::1', '::ffff:127.0.0.1')
display_clients = {}
audio = AudioSpectrum()
assistant = Assistant(data_dir / 'assistant.json')
avatars = AvatarLibrary(data_dir / 'avatars')
assistant.custom_skins = avatars.names
DISPLAY_FILES = ('index.html', 'assets/fonts.css', 'assets/display.css', 'assets/scene.js',
                 'assets/display.js', 'assets/assistant-display.js', 'assets/companion-brain.js', 'assets/app-icons.js', 'assets/assistant-display.css',
                 'assets/assistant-avatar.js', 'assets/vendor/three.module.min.js',
                 'assets/vendor/loaders/GLTFLoader.js', 'assets/vendor/utils/BufferGeometryUtils.js',
                 )

app = Flask(__name__, static_folder='assets', static_url_path='/assets')
# Arquivos são sempre revalidados (304 quando não mudaram): depois de atualizar, ninguém fica com versão velha.
app.config.update(MAX_CONTENT_LENGTH=101*1024*1024, SOCK_SERVER_OPTIONS={'ping_interval': 15}, SEND_FILE_MAX_AGE_DEFAULT=0)
sock = Sock(app)
updater = Updater(root, data_dir, VERSION, app.logger)

BUILTIN_WALLS = (
    ('aurora-viva.mp4', 'Aurora viva', 'aurora'),
    ('neon.webp', 'Noite Neon', 'neon'),
    ('aurora.webp', 'Aurora Boreal', 'aurora'),
    ('pulso-neon.mp4', 'Pulso Neon', 'neon'),
    ('sky-abertura-retrato-m51.mp4', 'Abertura Sky · Retrato', 'sky-abertura-retrato-m51'),
)
OLDER_MEDIA = {
    '69a809aa1f1444f2907310cff26ee12f': 'Onda azul',
    'b17fc3b996be4d089b3bc587dc68687c': 'Abertura Sky Intel',
    'ce59a9323f964aea979a9074594c5552': 'Abertura Sky Intel (configurada)',
    'e5d2bf37df2941d7847849955ce39ee6': 'Costa neon',
    'eb6059ca85094f4e9f2f855d9b06f5fd': 'Drift noturno',
}


def local():
    if request.remote_addr not in loopback:
        abort(403)
    origin = request.headers.get('Origin')
    if origin:
        try:
            parsed = urlsplit(origin)
            allowed = (parsed.scheme == request.scheme and parsed.port == urlsplit(request.host_url).port
                       and parsed.hostname in ('localhost', '127.0.0.1', '::1'))
        except ValueError:
            allowed = False
        if not allowed:
            abort(403)


def same_origin():
    origin = request.headers.get('Origin')
    if origin and origin != request.host_url.rstrip('/'):
        abort(403)


def no_cache(response):
    response.headers['Cache-Control'] = 'no-store'
    return response


_hosts = {'at': 0.0, 'names': set()}


def allowed_hosts():
    """Nomes pelos quais o Sky Monitor pode ser acessado: o próprio PC e os endereços dele na rede."""
    now = time.monotonic()
    if now - _hosts['at'] > 30:
        names = {'localhost', '127.0.0.1', '::1'}
        names.update(addresses())
        computer = socket.gethostname().lower()
        names.update({computer, computer + '.local', computer + '.lan'})
        if os.environ.get('SKY_HTTPS_HOST'):
            names.add(os.environ['SKY_HTTPS_HOST'].lower())
        _hosts.update(at=now, names=names)
    return _hosts['names']


@app.before_request
def check_host():
    """Bloqueia o "DNS rebinding": um site malicioso que finge ser o PC para ler dados locais."""
    host = (request.host or '').lower()
    name = host[1:host.index(']')] if host.startswith('[') else host.rsplit(':', 1)[0]
    if name not in allowed_hosts():
        _hosts['at'] = 0  # a rede pode ter mudado: confere de novo no próximo pedido
        if name not in allowed_hosts():
            abort(403)


@app.after_request
def security_headers(response):
    """Outros sites não podem embutir o Studio (clickjacking) nem fazer o navegador adivinhar tipos."""
    response.headers.setdefault('X-Content-Type-Options', 'nosniff')
    response.headers.setdefault('X-Frame-Options', 'SAMEORIGIN')
    response.headers.setdefault('Referrer-Policy', 'same-origin')
    if not response.headers.get('Content-Security-Policy'):
        response.headers['Content-Security-Policy'] = "frame-ancestors 'self'"
    return response


@app.errorhandler(HTTPException)
def api_error(error):
    messages = {403: 'Abra o Sky Studio no próprio computador.', 413: 'O arquivo excede o limite de 100 MB.'}
    return no_cache(jsonify(error=messages.get(error.code, error.description))), error.code


@app.errorhandler(ValueError)
def invalid(error):
    return no_cache(jsonify(error=str(error))), 400


@app.errorhandler(OSError)
def io_error(error):
    app.logger.error('Armazenamento: %s', error)
    return no_cache(jsonify(error='Falha ao acessar os arquivos do Sky Monitor.')), 503


def load_config():
    raw = read_json(settings, {})
    values = {**DEFAULTS}
    # A bad legacy value must not keep the rest of a saved display from loading.
    for name in DEFAULTS.keys() & raw.keys():
        try:
            values.update(clean_config({name: raw[name]}))
        except ValueError as exc:
            app.logger.warning('Configuração %s ignorada: %s', name, exc)
    phase = raw.get('_phase', 0)
    values['_phase'] = phase if type(phase) in (int, float) and 0 <= phase <= 10**14 else 0
    values['_revision'] = revision(values)
    return raw, values


def display_build():
    assets = [root / name for name in DISPLAY_FILES]
    assets.extend(sorted((root / 'assets' / 'models').glob('avatar-*.*')))
    files = [path.stat() for path in assets]
    return revision([(file.st_mtime_ns, file.st_size) for file in files])


def effective_config(base):
    profile_id, reason = assistant.automatic_profile(audio)
    if not profile_id:
        return base, None
    profiles = read_json(profiles_path, [])
    for profile in profiles:
        if profile['id'] == profile_id:
            values = clean_config(profile['config'])
            if profile.get('imported'):
                for key in ('background', 'startup'):
                    values.pop(key, None)
            result = {**base, **values}
            result.pop('_revision', None)
            result['_revision'] = revision(result)
            return result, {'name': profile['name'], 'reason': reason}
    return base, None


@app.get('/')
def index():
    page = (root / 'index.html').read_text(encoding='utf-8')
    html = page.replace('__SKY_DISPLAY_BUILD__', display_build())
    response = no_cache(app.response_class(html, mimetype='text/html'))
    response.headers['Permissions-Policy'] = 'camera=(), microphone=()'
    return response


@app.get('/editor')
def editor():
    local()
    # Carimba os arquivos do Studio com a versão atual, para o navegador nunca usar um estilo antigo.
    stamp = revision([(path.name, path.stat().st_mtime_ns) for path in sorted((root / 'assets').glob('*.*'))])
    html = re.sub(r'(/assets/[\w./-]+\.(?:css|js))\?v=[\w.]+', r'\1?v=' + stamp, (root / 'editor.html').read_text(encoding='utf-8'))
    return no_cache(app.response_class(html, mimetype='text/html'))


@app.get('/config')
def get_config():
    with lock:
        _, data = load_config()
        client = request.args.get('display', '')
        applied = request.args.get('applied', '')
        build = request.args.get('build', '')
        if ID.fullmatch(client) or request.args.get('effective') == '1':
            data, _ = effective_config(data)
            if ID.fullmatch(client) and request.remote_addr not in loopback:
                now = time.monotonic()
                if len(display_clients) < 64 or client in display_clients:
                    apple = bool(re.search(r'iPhone|iPad|Macintosh.*Mobile', request.headers.get('User-Agent', '')))
                    display_clients[client] = (now, request.remote_addr, applied[:20], build[:20],
                                               request.args.get('fully') == '1', apple)
        response = jsonify(data) if request.args.get('revision') != data['_revision'] else app.response_class(status=304)
    response.headers['X-Sky-Time'] = str(round(time.time()*1000))
    response.headers['X-Sky-Display-Build'] = display_build()
    return no_cache(response)


@app.post('/config')
def save_config():
    local()
    incoming = obj(request.get_json())
    updates = clean_config(incoming)
    with lock:
        raw, previous = load_config()
        expected = incoming.get('_revision')
        if expected is not None and expected != previous['_revision']:
            return no_cache(jsonify(error='A configuração mudou em outra janela.', current=previous)), 409
        if any(key in updates and updates[key] != previous[key] for key in ('mode', 'seconds')):
            raw['_phase'] = round(time.time()*1000)
        write_json(settings, {**raw, **previous_without_meta(previous), **updates})
        _, data = load_config()
    return no_cache(jsonify(data))


def previous_without_meta(data):
    return {key: data[key] for key in DEFAULTS}


def addresses():
    ips = set()
    for entries in psutil.net_if_addrs().values():
        for address in entries:
            if address.family == socket.AF_INET and not address.address.startswith(('127.', '169.254.')):
                ips.add(address.address)
    # Route selection picks the address used on the regular LAN over virtual adapters.
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
            client.connect(('192.0.2.1', 9))
            primary = client.getsockname()[0]
            if primary in ips:
                return [primary, *sorted(ips - {primary})]
    except OSError:
        pass
    return sorted(ips)


@app.get('/studio/disks')
def studio_disks():
    return jsonify(list_disks())


@app.get('/studio/status')
def studio_status():
    local()
    now = time.monotonic()
    current_build = display_build()
    with lock:
        _, data = load_config()
        display, automatic = effective_config(data)
        for key, (seen, *_) in list(display_clients.items()):
            if now - seen > 15:
                del display_clients[key]
        displays = [{'id': key, 'ip': ip, 'synced': applied == display['_revision'],
                     'upToDate': build == current_build}
                    for key, (_, ip, applied, build, *_) in display_clients.items()]
    port = urlsplit(request.host_url).port or 80
    return no_cache(jsonify(version=VERSION, revision=data['_revision'], displays=displays,
                            displayRevision=display['_revision'], automatic=automatic,
                            urls=[f'http://{ip}:{port}/' for ip in addresses()]))


@app.get('/assistant/display')
def assistant_display():
    hardware.sample()
    return no_cache(jsonify(assistant.state()))


@app.route('/assistant/settings', methods=['GET', 'POST'])
def assistant_settings():
    local()
    if request.method == 'POST':
        assistant.preferences(request.get_json())
    return no_cache(jsonify(assistant.state(admin=True)))


@app.post('/assistant/command')
def assistant_command():
    local()
    data = obj(request.get_json())
    action = data.get('action')
    answer = assistant.timer_action(action, data.get('minutes')) if action else assistant.command(data.get('text'))
    return no_cache(jsonify(answer=answer, state=assistant.state(admin=True)))


def extension_request(handler):
    """Requests from the browser extension: loopback only, from an extension origin, with the key."""
    if request.remote_addr not in loopback:
        abort(403)
    origin = request.headers.get('Origin', '')
    if origin and not re.fullmatch(r'chrome-extension://[a-p]{32}', origin):
        abort(403)
    if request.method == 'POST':
        auth = request.headers.get('Authorization', '')
        if not auth.startswith('Bearer ') or not handler(auth[7:], request.get_json(silent=True)):
            abort(403)
    response = no_cache(app.response_class(status=204))
    if origin:
        response.headers.update({'Access-Control-Allow-Origin': origin, 'Vary': 'Origin',
                                 'Access-Control-Allow-Headers': 'Authorization, Content-Type',
                                 'Access-Control-Allow-Methods': 'POST, OPTIONS'})
    return response


@app.route('/assistant/event', methods=['POST', 'OPTIONS'])
def assistant_event():
    return extension_request(assistant.event)


@app.route('/extension/ping', methods=['POST', 'OPTIONS'])
def extension_ping():
    return extension_request(assistant.ping)


EXTENSION_DIR = root / 'integrations' / 'browser'


def extension_version():
    return read_json(EXTENSION_DIR / 'manifest.json', {}).get('version', '')


def prepare_extension():
    """Grava a chave deste PC na pasta da extensão: ao instalar, ela já se conecta sozinha."""
    config = {'token': assistant.token, 'server': 'http://127.0.0.1:8765'}
    target = EXTENSION_DIR / 'sky-config.json'
    if read_json(target, {}) != config:
        write_json(target, config)


@app.post('/extension/open-folder')
def extension_open_folder():
    local()
    prepare_extension()
    if os.name == 'nt':
        os.startfile(EXTENSION_DIR)
    return no_cache(jsonify(path=str(EXTENSION_DIR)))


def startup_registered():
    """O atalho existe e aponta para esta pasta (não para uma instalação antiga)."""
    startup = Path(os.environ.get('APPDATA', '')) / 'Microsoft/Windows/Start Menu/Programs/Startup'
    link = startup / 'Sky Monitor.lnk'
    if not link.is_file():
        return False
    try:
        import pythoncom
        import win32com.client
        pythoncom.CoInitialize()  # cada linha de execução do servidor precisa iniciar o COM
        shortcut = win32com.client.Dispatch('WScript.Shell').CreateShortcut(str(link))
        return str(root).casefold() in (shortcut.Arguments + shortcut.WorkingDirectory).casefold()
    except Exception:
        return False


_public_cache = [0.0, []]


def public_networks():
    """Redes do Windows marcadas como Públicas: nelas o firewall bloqueia o celular."""
    if os.name != 'nt':
        return []
    if time.monotonic() - _public_cache[0] < 20:
        return _public_cache[1]
    import subprocess
    found = []
    try:
        out = subprocess.run(['powershell', '-NoProfile', '-Command',
                              "Get-NetConnectionProfile | Where-Object {$_.NetworkCategory -eq 'Public' -and "
                              "$_.IPv4Connectivity -eq 'Internet'} | ForEach-Object {$_.InterfaceAlias}"],
                             capture_output=True, text=True, timeout=10,
                             creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0)).stdout
        found = [line.strip()[:60] for line in out.splitlines() if line.strip()][:4]
    except (OSError, subprocess.SubprocessError):
        pass
    _public_cache[:] = [time.monotonic(), found]
    return found


@app.get('/setup/status')
def setup_status():
    """Checklist do tutorial: cada item é detectado sozinho, sem a pessoa marcar nada."""
    local()
    now = time.monotonic()
    with lock:
        screens = [item for item in display_clients.values() if now - item[0] <= 15]
    sensors = hardware.sample()
    extension = assistant.extension_status(extension_version())
    port = urlsplit(request.host_url).port or 80
    steps = [
        {'id': 'autostart', 'done': startup_registered(), 'optional': False},
        {'id': 'phone', 'done': bool(screens), 'optional': False},
        {'id': 'screen-off', 'done': any(item[4] for item in screens), 'optional': True},
        {'id': 'mount', 'done': False, 'optional': True},  # marcado à mão no Studio
        {'id': 'sensors', 'done': bool(sensors.get('lhm')), 'optional': True},
        {'id': 'audio', 'done': audio.frame()['status'] == 'ready', 'optional': True},
        {'id': 'extension', 'done': extension['connected'], 'optional': True},
    ]
    return no_cache(jsonify(steps=steps, urls=[f'http://{ip}:{port}/' for ip in addresses()],
                            phoneSeen=bool(display_clients),
                            iphoneSeen=any(item[5] for item in display_clients.values()),
                            publicNetworks=public_networks()))


@app.post('/setup/open-network')
def setup_open_network():
    """Abre Configurações → Rede e Internet, onde a pessoa troca a rede para Privada."""
    local()
    if os.name == 'nt':
        os.startfile('ms-settings:network-status')
    return no_cache(jsonify(ok=True))


@app.post('/setup/autostart')
def setup_autostart():
    """Liga o início automático pelo próprio tutorial, se o instalador não tiver feito."""
    local()
    import subprocess
    subprocess.run(['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
                    str(root / 'iniciar-com-windows.ps1')], check=False, timeout=30,
                   creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    return no_cache(jsonify(done=startup_registered()))


ACCESS_LINE = re.compile(r'"(?:GET|POST|OPTIONS|DELETE|PUT) \S+ HTTP/[\d.]+" [1-4]\d\d ')
EMAIL = re.compile(r'[\w.+-]+@[\w-]+\.[\w.]+')


def recent_problems(limit=25):
    """Últimas linhas de aviso e erro do log, sem as linhas comuns de acesso e sem dados sensíveis."""
    lines = []
    for name in ('sky-server.log', 'desktop-server.log'):
        path = data_dir / name
        try:
            with open(path, encoding='utf-8', errors='replace') as handle:
                lines.extend(handle.readlines()[-3000:])
        except OSError:
            continue
    noise = (' * ', 'Press CTRL+C', 'WARNING: This is a development server', 'Sky Monitor ', 'Fully Kiosk:')
    keep = [line.rstrip() for line in lines
            if line.strip() and not ACCESS_LINE.search(line) and not line.startswith(noise)]
    cleaned = []
    for line in keep[-limit:]:
        line = line.replace(assistant.token, '[chave]')
        cleaned.append(EMAIL.sub('[e-mail]', line)[:220])
    return cleaned


@app.get('/support/report')
def support_report():
    """Texto de diagnóstico para o e-mail de suporte (gerado só quando a pessoa pede)."""
    local()
    import platform
    now = time.monotonic()
    with lock:
        screens = [item for item in display_clients.values() if now - item[0] <= 15]
        _, config = load_config()
    sensors = hardware.sample()
    ext = assistant.extension_status(extension_version())
    prefs = assistant.state(admin=True)['preferences']
    names = {'modPc': 'PC', 'modRoutine': 'Rotina', 'modMusic': 'Música', 'modReminders': 'Lembretes',
             'modWeather': 'Clima', 'modSites': 'Sites', 'modPomodoro': 'Pomodoro'}
    mods = [label for key, label in names.items() if prefs.get(key)]
    summary = [
        f'Sky Monitor {VERSION} · extensão {extension_version()}',
        f'Windows: {platform.platform()} · Python {platform.python_version()}',
        f'Início automático: {"sim" if startup_registered() else "não"}',
        f'Telas conectadas: {len(screens)} (Fully com controle de tela: {"sim" if any(i[4] for i in screens) else "não"})',
        f'Temperaturas (LibreHardwareMonitor): {"ok" if sensors.get("lhm") else "sem dados"}',
        f'Áudio: {audio.frame()["status"]}',
        f'Extensão: {"conectada" if ext["connected"] else "sem sinal"} {ext["browser"]} {ext["version"]}'.strip(),
        f'Personagem: {prefs["robotSkin"]} · {prefs["personality"]} · módulos: {", ".join(mods)}',
        f'Layout: {config.get("preset", "")} · modo {config.get("mode", "")}',
    ]
    return no_cache(jsonify(email=SUPPORT_EMAIL, version=VERSION, summary=summary, problems=recent_problems(),
                            logFolder=str(data_dir)))


@app.post('/support/open-logs')
def support_open_logs():
    local()
    if os.name == 'nt':
        os.startfile(data_dir)
    return no_cache(jsonify(ok=True))


def fix_shortcut_icons():
    """Coloca o ícone do Sky Monitor nos atalhos desta instalação (também em quem instalou antes)."""
    if os.name != 'nt':
        return
    icon = root / 'assets' / 'brand' / 'icone.ico'
    if not icon.is_file():
        return
    try:
        import pythoncom
        import win32com.client
        pythoncom.CoInitialize()
        shell = win32com.client.Dispatch('WScript.Shell')
        places = [Path(shell.SpecialFolders('Desktop')) / 'Sky Studio.lnk',
                  Path(os.environ.get('APPDATA', '')) / 'Microsoft/Windows/Start Menu/Programs/Startup/Sky Monitor.lnk']
        for link in places:
            if not link.is_file():
                continue
            shortcut = shell.CreateShortcut(str(link))
            mine = str(root).casefold() in (shortcut.Arguments + shortcut.WorkingDirectory).casefold()
            if mine and shortcut.IconLocation.split(',')[0].casefold() != str(icon).casefold():
                shortcut.IconLocation = str(icon)
                shortcut.Save()
    except Exception as error:  # ícone é só visual: nunca pode atrapalhar o servidor
        app.logger.warning('Atalhos: %s', error)


@app.get('/extension/status')
def extension_status():
    local()
    return no_cache(jsonify(**assistant.extension_status(extension_version()), path=str(EXTENSION_DIR)))


@app.get('/extension/download')
def extension_download():
    """Zip of the extension with this PC's key inside, so nothing has to be pasted."""
    local()
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w', zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(EXTENSION_DIR.iterdir()):
            if path.is_file() and path.name != 'sky-config.json':
                archive.write(path, 'sky-monitor-extensao/' + path.name)
        archive.writestr('sky-monitor-extensao/sky-config.json',
                         json.dumps({'token': assistant.token, 'server': 'http://127.0.0.1:8765'}))
    buffer.seek(0)
    return no_cache(send_file(buffer, mimetype='application/zip', as_attachment=True,
                              download_name='sky-monitor-extensao.zip'))


@app.post('/assistant/test-reminder')
def assistant_test_reminder():
    local()
    label = obj(request.get_json()).get('text')
    assistant.companion.test_reminder(text(label, 80).strip() or 'Lembrete de teste ⏰')
    return no_cache(jsonify(ok=True))


@app.get('/update/status')
def update_status():
    local()
    return no_cache(jsonify(updater.status()))


@app.post('/update/check')
def update_check():
    local()
    updater.check()
    return no_cache(jsonify(updater.status()))


@app.post('/update/apply')
def update_apply():
    """Baixa e instala a versão nova em segundo plano; o servidor reinicia sozinho."""
    local()
    status = updater.status()
    if status['dev']:
        abort(409, 'Esta é uma pasta de desenvolvimento (Git). Atualize com git pull.')
    if not status['available']:
        abort(409, 'Você já está na versão mais recente.')
    threading.Thread(target=updater.apply, name='Atualizando', daemon=True).start()
    return no_cache(jsonify(applying=True, version=status['available']))


@app.post('/update/settings')
def update_settings():
    local()
    updater.set_auto(obj(request.get_json()).get('auto'))
    return no_cache(jsonify(updater.status()))


@app.post('/avatar/upload')
def avatar_upload():
    """Recebe um personagem 3D (.glb) enviado pela pessoa no Studio."""
    local()
    upload_file = request.files.get('file')
    if not upload_file or not upload_file.filename:
        abort(400, 'Selecione um arquivo .glb.')
    if Path(upload_file.filename).suffix.lower() != '.glb':
        abort(400, 'Use um arquivo .glb (glTF binário). No Sketchfab, baixe como "glTF Binary".')
    data = upload_file.stream.read(AVATAR_MAX + 1)
    key, name, details = avatars.add(data, upload_file.filename)
    return no_cache(jsonify(id=key, name=name, **details))


@app.get('/avatar/custom/<key>.glb')
def avatar_file(key):
    path = avatars.path(key)
    if path is None:
        abort(404)
    response = send_file(path, mimetype='model/gltf-binary', conditional=True)
    response.headers['Cache-Control'] = 'no-cache'
    response.headers['X-Sky-Flip'] = '1' if (avatars.info(key) or {}).get('flip') else '0'
    return response


@app.get('/avatar/custom')
def avatar_list():
    local()
    return no_cache(jsonify([{'id': key, **value} for key, value in avatars.catalog().items() if value.get('saved', True)]))


@app.post('/avatar/custom/<key>')
def avatar_save(key):
    """Salva o personagem testado no provador com o nome escolhido (ou renomeia)."""
    local()
    saved = avatars.save(key, obj(request.get_json()).get('name'))
    if saved is None:
        abort(404)
    return no_cache(jsonify(id=key, **saved))


@app.post('/avatar/custom/<key>/flip')
def avatar_flip(key):
    local()
    saved = avatars.set_flip(key, obj(request.get_json()).get('flip'))
    if saved is None:
        abort(404)
    return no_cache(jsonify(id=key, **saved))


@app.delete('/avatar/custom/<key>')
def avatar_delete(key):
    local()
    if not avatars.remove(key):
        abort(404)
    assistant.forget_skin(key)
    return no_cache(jsonify(ok=True))


@app.route('/profiles', methods=['GET', 'POST'])
def profiles():
    local()
    with lock:
        saved = read_json(profiles_path, [])
        if request.method == 'GET':
            return no_cache(jsonify(saved))
        payload = obj(request.get_json())
        name = text(payload.get('name'), 64).strip()
        if not name:
            raise ValueError('Informe um nome para o perfil.')
        values = clean_config(payload.get('config'))
        matching = next((i for i, item in enumerate(saved) if item['name'].casefold() == name.casefold()), None)
        if matching is None and len(saved) >= 100:
            raise ValueError('A biblioteca aceita até 100 perfis.')
        if payload.get('imported') is True and matching is not None:
            return no_cache(jsonify(saved[matching]))
        profile = dict(id=uuid.uuid4().hex if matching is None else saved[matching]['id'],
                       name=name, config={**values, 'themeName': name},
                       imported=payload.get('imported') is True)
        if matching is None:
            saved.append(profile)
        else:
            saved[matching] = profile
        write_json(profiles_path, saved)
    return no_cache(jsonify(profile))


@app.delete('/profiles/<identifier>')
def delete_profile(identifier):
    local()
    with lock:
        saved = read_json(profiles_path, [])
        remaining = [item for item in saved if item['id'] != identifier]
        if len(remaining) == len(saved):
            abort(404)
        write_json(profiles_path, remaining)
    return no_cache(jsonify(remaining))


def media_entry(name, label, base='/media', poster=None):
    extension = Path(name).suffix.lower()
    kind = 'video' if extension in ('.mp4', '.webm') else 'gif' if extension == '.gif' else 'image'
    return dict(url=f'{base}/{name}', name=label, kind=kind, poster=poster,
                builtin=base == '/assets/walls')


@app.get('/library')
def library():
    local()
    with lock:
        stored = read_json(catalog_path, {})
    entries = [media_entry(name, label, '/assets/walls', f'/assets/posters/{poster}.webp')
               for name, label, poster in BUILTIN_WALLS if (root/'assets'/'walls'/name).is_file()]
    for item in sorted(media.iterdir(), key=lambda path: path.stat().st_mtime, reverse=True):
        if item.is_file() and item.suffix.lower() in MEDIA_EXTENSIONS:
            label = stored.get(item.name) or OLDER_MEDIA.get(item.stem, item.name)
            has_poster = (root/'assets'/'posters'/f'{item.stem}.webp').is_file()
            poster = f'/assets/posters/{item.stem}.webp' if has_poster else None
            entries.append(media_entry(item.name, label, poster=poster))
    return no_cache(jsonify(entries))


@app.get('/media/<name>')
def get_media(name):
    if Path(name).suffix.lower() not in MEDIA_EXTENSIONS:
        abort(404)
    return send_from_directory(media, name, conditional=True)


@app.post('/upload')
def upload():
    local()
    upload_file = request.files.get('file')
    if not upload_file or not upload_file.filename:
        abort(400, 'Selecione um arquivo.')
    label = Path(upload_file.filename.replace('\\', '/')).name
    extension = Path(label).suffix.lower()
    if extension not in MEDIA_EXTENSIONS:
        abort(400, 'Use MP4, WebM, GIF, PNG, JPG ou WebP.')
    upload_file.stream.seek(0, os.SEEK_END)
    size = upload_file.stream.tell()
    upload_file.stream.seek(0)
    if not size:
        abort(400, 'O arquivo está vazio.')
    if size > 100*1024*1024:
        abort(413)
    name = uuid.uuid4().hex + extension
    staged = media / (name + '.part')
    try:
        upload_file.save(staged)
        with lock:
            catalog = read_json(catalog_path, {})
            catalog[name] = label[:140]
            staged.replace(media / name)
            try:
                write_json(catalog_path, catalog)
            except OSError:
                (media / name).unlink(missing_ok=True)
                raise
    finally:
        staged.unlink(missing_ok=True)
    return no_cache(jsonify(media_entry(name, label[:140])))


def parse_sensors(tree):
    out = {}
    priorities = {}

    def walk(node):
        hardware = node.get('HardwareId', '').lower()
        cpu_prefix = ('/intelcpu/', '/amdcpu/', '/cpu/')
        gpu_prefix = ('/gpu', '/atigpu', '/nvidiagpu', '/intelgpu')
        if hardware.startswith(cpu_prefix):
            out.setdefault('cpu_name', node.get('Text'))
        elif hardware.startswith(gpu_prefix):
            out.setdefault('gpu_name', node.get('Text'))
        ident = node.get('SensorId', '').lower()
        name = node.get('Text', '').lower()
        typ = node.get('Type', '').lower()
        key, priority = None, 0
        if ident.startswith(cpu_prefix) and typ == 'temperature':
            priority = {'cpu package': 5, 'core (tctl/tdie)': 5, 'cpu (tctl/tdie)': 5,
                        'core average': 3, 'core max': 2}.get(name, 0)
            if priority:
                key = 'cpu_temp'
        elif ident.startswith(gpu_prefix):
            if typ == 'temperature' and name in ('gpu core', 'gpu temperature'):
                key = 'gpu_temp'
            elif typ == 'load' and name == 'gpu core':
                key = 'gpu_load'
        if key:
            try:
                raw = node.get('RawValue', node.get('Value', ''))
                value = float(str(raw).split()[0].replace(',', '.'))
                if -273 < value < 1000 and priority >= priorities.get(key, -1):
                    out[key] = round(value, 1)
                    priorities[key] = priority
            except (ValueError, TypeError, IndexError):
                pass
        for child in node.get('Children', []):
            walk(child)

    walk(tree)
    return out


def list_disks():
    """Discos fixos do PC (C:, D:...), sem leitor de CD, pendrive ou unidade de rede."""
    system = (os.environ.get('SystemDrive', 'C:') if os.name == 'nt' else '/').upper()
    found = []
    for part in psutil.disk_partitions(all=False):
        if os.name == 'nt' and ('cdrom' in part.opts or 'removable' in part.opts or not part.fstype):
            continue
        name = part.device.rstrip('\\/').upper() if os.name == 'nt' else part.mountpoint
        try:
            use = psutil.disk_usage(part.mountpoint)
        except OSError:
            continue
        if any(d['name'] == name for d in found) or use.total < 2**30:
            continue
        found.append(dict(name=name, percent=use.percent, total=round(use.total/2**30), system=name == system))
    found.sort(key=lambda d: (not d['system'], d['name']))
    return found[:8]


class HardwareSampler:
    def __init__(self):
        self.latest = None
        self.sensors = {}
        self.lock = threading.Lock()
        self.started = False

    def collect_local(self):
        ram = psutil.virtual_memory()
        disk = psutil.disk_usage(os.environ.get('SystemDrive', 'C:')+'\\' if os.name == 'nt' else '/')
        return dict(cpu_load=psutil.cpu_percent(), ram=ram.percent, ram_used=round(ram.used/2**30, 1),
                    ram_total=round(ram.total/2**30, 1), disk=disk.percent, disk_total=round(disk.total/2**30),
                    disks=list_disks())

    def sensors_worker(self):
        target = os.environ.get('SKY_LHM_URL')
        urls = [target] if target else ['http://127.0.0.1:8085/data.json']
        opener = build_opener(ProxyHandler({}))
        warned = False
        while True:
            failure = None
            for url in urls:
                try:
                    with opener.open(url, timeout=1.5) as response:
                        self.sensors = parse_sensors(json.load(response))
                    warned = False
                    break
                except (OSError, ValueError, TypeError, AttributeError) as exc:
                    failure = exc
            else:
                self.sensors = {}
                if not warned:
                    app.logger.warning('LibreHardwareMonitor: %s', failure)
                    warned = True
            time.sleep(2)

    def local_worker(self):
        psutil.cpu_percent()
        while True:
            time.sleep(1)
            self.latest = self.collect_local()
            assistant.record(self.sensors)
            assistant.track_headphones(audio)

    def sample(self):
        if not self.started:
            with self.lock:
                if not self.started:
                    self.latest = self.collect_local()
                    threading.Thread(target=self.local_worker, name='Hardware', daemon=True).start()
                    threading.Thread(target=self.sensors_worker, name='LibreHardwareMonitor', daemon=True).start()
                    self.started = True
        return {**self.latest, **self.sensors, 'lhm': bool(self.sensors)}


hardware = HardwareSampler()


@app.get('/api')
def api():
    return no_cache(jsonify(hardware.sample()))


@sock.route('/live')
def live(ws):
    same_origin()
    try:
        while True:
            ws.send(json.dumps(hardware.sample()))
            time.sleep(1)
    except (ConnectionClosed, OSError):
        pass


@sock.route('/audio/live')
def signals(ws):
    same_origin()
    is_local = request.remote_addr in loopback
    next_check = 0
    try:
        while True:
            if not is_local and time.monotonic() >= next_check:
                with lock:
                    _, data = load_config()
                if not data['audioEnabled'] and not assistant.avatar_audio():
                    return
                next_check = time.monotonic() + 1.5
            ws.send(json.dumps(audio.frame(), separators=(',', ':')))
            time.sleep(.04)
    except (ConnectionClosed, OSError):
        pass


if __name__ == '__main__':
    port = int(os.environ.get('SKY_PORT', '8765'))
    # Started with Windows, the network may still be coming up. Wait for the LAN address
    # so the log shows the address for Fully Kiosk.
    for _ in range(60):
        if addresses():
            break
        time.sleep(1)
    print(f'Sky Monitor {VERSION} em http://localhost:{port} | Sky Studio em /editor', flush=True)
    for address in addresses():
        print(f'Fully Kiosk: http://{address}:{port}/', flush=True)
    hardware.sample()
    try:
        prepare_extension()
    except OSError as error:
        app.logger.warning('Extensão: %s', error)
    updater.start()
    threading.Thread(target=fix_shortcut_icons, name='Atalhos', daemon=True).start()
    app.run(host='0.0.0.0', port=port, threaded=True)

