"""Atualização automática: busca a última versão no GitHub e troca só os arquivos do programa.

Configurações, personagens enviados, mídia, chave da extensão e registros ficam intactos.
Antes de trocar, os arquivos antigos vão para .atualizacoes/<versão>/ (cópia de segurança).
"""
import base64
import io
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import zipfile
from pathlib import Path
from urllib.request import Request, urlopen

from config_store import read_json, write_json

REPO = 'RickVilela/sky-monitor'
API = f'https://api.github.com/repos/{REPO}/releases/latest'
DOWNLOAD_PREFIX = f'https://github.com/{REPO}/releases/download/'
CHECK_EVERY = 6 * 3600
# Chave pública de quem publica as versões. Só instalamos um .zip assinado pela chave privada
# correspondente (guardada fora do repositório). Uma conta do GitHub invadida não basta.
PUBLIC_KEY = 'NyR+RsBO7JD167/IYNeIo5eJdLGuHcJEr9EXfQQBdjA='
MAX_ZIP = 300 * 1024 * 1024
# Nunca sobrescritos nem apagados: dados de quem usa.
KEEP = {'settings.json', 'assistant.json', 'profiles.json', 'media-library.json', 'camera.json', 'updates.json',
        'media', 'avatars', 'desktop-profile', 'camera-tls', '.venv', '.atualizacoes', '.git',
        'sky-config.json', 'sky-server.log', 'sky-server.log.old', 'desktop-server.log'}


def version_key(text):
    """'v4.0.1-beta' -> ((4, 0, 1), 0); versões finais ficam acima das beta de mesmo número."""
    match = re.match(r'v?(\d+(?:\.\d+)*)(?:-([a-z]+)(\d*))?', (text or '').strip().lower())
    if not match:
        return ((0,), 0)
    numbers = tuple(int(part) for part in match.group(1).split('.'))
    numbers += (0,) * (3 - len(numbers))
    return (numbers, 1 if not match.group(2) else 0)


class Updater:
    def __init__(self, root, data_dir, version, logger):
        self.root = Path(root)
        self.version = version
        self.log = logger
        self.path = Path(data_dir) / 'updates.json'
        self.lock = threading.Lock()
        self.state = {'checking': False, 'available': None, 'notes': '', 'url': '', 'sig': '', 'page': '',
                      'error': '', 'applying': False, 'checkedAt': 0}
        self.dev = (self.root / '.git').exists()  # pasta de desenvolvimento: nunca se atualiza sozinha

    # Preferências
    def settings(self):
        return {'auto': True, **read_json(self.path, {})}

    def set_auto(self, value):
        data = self.settings()
        data['auto'] = bool(value)
        write_json(self.path, data)

    def status(self):
        with self.lock:
            return {**self.state, 'current': self.version, 'auto': self.settings()['auto'], 'dev': self.dev}

    # Verificação
    def start(self):
        threading.Thread(target=self.loop, name='Atualizações', daemon=True).start()

    def loop(self):
        time.sleep(20)  # deixa o PC terminar de ligar
        while True:
            self.check()
            with self.lock:
                ready = self.state['available'] and self.state['url']
            if ready and self.settings()['auto'] and not self.dev:
                self.apply()
            time.sleep(CHECK_EVERY)

    def check(self):
        with self.lock:
            self.state.update(checking=True, error='')
        try:
            request = Request(API, headers={'User-Agent': 'SkyMonitor-updater', 'Accept': 'application/vnd.github+json'})
            with urlopen(request, timeout=15) as response:
                release = json.load(response)
            tag = release.get('tag_name', '')
            assets = release.get('assets', [])
            asset = next((a for a in assets if a.get('name', '').endswith('.zip')), None)
            sig = next((a for a in assets if asset and a.get('name') == asset['name'] + '.sig'), None)
            newer = version_key(tag) > version_key(self.version)
            with self.lock:
                self.state.update(available=tag.lstrip('v') if newer else None,
                                  notes=(release.get('body') or '')[:4000], page=release.get('html_url', ''),
                                  url=asset['browser_download_url'] if (asset and newer) else '',
                                  sig=sig['browser_download_url'] if (sig and newer) else '')
        except (OSError, ValueError, KeyError) as error:
            with self.lock:
                self.state['error'] = 'Não foi possível verificar atualizações agora.'
            self.log.warning('Atualizações: %s', error)
        finally:
            with self.lock:
                self.state.update(checking=False, checkedAt=int(time.time()))

    # Aplicação
    def apply(self):
        with self.lock:
            if self.state['applying']:
                return False
            url, sig = self.state['url'], self.state['sig']
            if not url:
                return False
            self.state.update(applying=True, error='')
        try:
            if self.dev:
                raise RuntimeError('Esta é uma pasta de desenvolvimento (Git). Atualize com git pull.')
            if not url.startswith(DOWNLOAD_PREFIX) or not sig.startswith(DOWNLOAD_PREFIX):
                raise RuntimeError('Endereço de atualização inesperado ou versão sem assinatura.')
            data = self.download(url)
            self.verify(data, self.download(sig))
            files = self.extract(data)
            self.backup_and_replace(files)
            self.install_requirements()
            self.log.warning('Atualizado para %s. Reiniciando.', self.state['available'])
            self.restart()
            return True
        except Exception as error:  # qualquer falha: o programa antigo continua funcionando
            self.log.warning('Atualização falhou: %s', error)
            with self.lock:
                self.state.update(applying=False, error=f'A atualização falhou: {error}')
            return False

    def download(self, url):
        request = Request(url, headers={'User-Agent': 'SkyMonitor-updater'})
        with urlopen(request, timeout=60) as response:
            data = response.read(MAX_ZIP + 1)
        if len(data) > MAX_ZIP:
            raise RuntimeError('Arquivo de atualização grande demais.')
        return data

    @staticmethod
    def verify(data, signature):
        """Confere a assinatura digital do .zip. Sem assinatura válida, nada é instalado."""
        from cryptography.exceptions import InvalidSignature
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
        try:
            key = Ed25519PublicKey.from_public_bytes(base64.b64decode(PUBLIC_KEY))
            key.verify(base64.b64decode(signature.strip()), data)
        except (InvalidSignature, ValueError):
            raise RuntimeError('Assinatura da atualização inválida. Por segurança, nada foi instalado.') from None

    def extract(self, data):
        """Lê o .zip e devolve {caminho relativo: conteúdo}, sem a pasta de topo 'Sky Monitor/'."""
        files = {}
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            names = [n for n in archive.namelist() if not n.endswith('/')]
            prefix = os.path.commonprefix(names)
            prefix = prefix[:prefix.rfind('/') + 1] if '/' in prefix else ''
            for name in names:
                relative = name[len(prefix):]
                parts = Path(relative).parts
                if not relative or relative.startswith('/') or '..' in parts or ':' in relative:
                    raise RuntimeError('Arquivo de atualização com caminho inválido.')
                if parts[0] in KEEP or Path(relative).name in KEEP:
                    continue
                files[relative] = archive.read(name)
        for required in ('server.py', 'servidor.pyw', 'requirements.txt', 'index.html', 'editor.html'):
            if required not in files:
                raise RuntimeError(f'Atualização incompleta (falta {required}).')
        return files

    def backup_and_replace(self, files):
        backup = self.root / '.atualizacoes' / self.version
        for relative, content in files.items():
            target = self.root / relative
            if target.is_file():
                saved = backup / relative
                saved.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(target, saved)
        for relative, content in files.items():
            target = self.root / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            temporary = target.with_name(target.name + '.novo')
            temporary.write_bytes(content)
            os.replace(temporary, target)

    def install_requirements(self):
        python = Path(sys.executable).with_name('python.exe')
        if not python.exists():
            python = Path(sys.executable)
        result = subprocess.run([str(python), '-m', 'pip', 'install', '--disable-pip-version-check', '-q',
                                 '-r', str(self.root / 'requirements.txt')],
                                cwd=self.root, capture_output=True, text=True, timeout=900,
                                creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        if result.returncode:
            self.log.warning('Atualizações: pip terminou com erro: %s', result.stderr[-500:])

    def restart(self):
        """Abre o servidor novo (que espera esta porta liberar) e encerra este."""
        python = Path(sys.executable).with_name('pythonw.exe')
        if not python.exists():
            python = Path(sys.executable)
        flags = getattr(subprocess, 'CREATE_NO_WINDOW', 0) | getattr(subprocess, 'DETACHED_PROCESS', 0)
        subprocess.Popen([str(python), str(self.root / 'servidor.pyw'), '--esperar-porta'],
                         cwd=self.root, creationflags=flags, close_fds=True)
        threading.Timer(1.5, lambda: os._exit(0)).start()
