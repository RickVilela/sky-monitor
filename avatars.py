"""Personagens 3D enviados pela própria pessoa (arquivos .glb guardados só neste PC)."""
import json
import re
import struct
import threading
import time
import uuid
from pathlib import Path

from config_store import read_json, write_json

MAX_BYTES = 30 * 1024 * 1024
CUSTOM = re.compile(r'custom-[a-f0-9]{12}')


def check_glb(data):
    """Confere se é um glTF binário (.glb) válido, com malha e sem arquivos externos."""
    if len(data) < 20 or data[:4] != b'glTF':
        raise ValueError('O arquivo não é um modelo .glb. Exporte como "glTF Binary (.glb)".')
    version, total = struct.unpack('<II', data[4:12])
    if version != 2:
        raise ValueError('Use um modelo glTF versão 2 (o padrão atual do Blender e do Sketchfab).')
    if total != len(data):
        raise ValueError('O arquivo .glb está incompleto ou corrompido. Baixe ou exporte de novo.')
    size, kind = struct.unpack('<II', data[12:20])
    if kind != 0x4E4F534A:
        raise ValueError('O arquivo .glb não tem a descrição do modelo.')
    try:
        info = json.loads(data[20:20 + size])
    except ValueError:
        raise ValueError('A descrição do modelo está corrompida.') from None
    if not info.get('meshes'):
        raise ValueError('O arquivo não tem nenhuma forma 3D (malha).')
    for item in info.get('buffers', []) + info.get('images', []):
        uri = item.get('uri')
        if uri and not uri.startswith('data:'):
            raise ValueError('O modelo depende de arquivos separados. Exporte como .glb, com tudo embutido.')
    return {'animated': bool(info.get('animations')), 'skinned': bool(info.get('skins'))}


class AvatarLibrary:
    def __init__(self, directory):
        self.directory = Path(directory)
        self.catalog_path = self.directory / 'avatars.json'
        self.lock = threading.Lock()

    def catalog(self):
        entries = read_json(self.catalog_path, {})
        return {key: value for key, value in entries.items()
                if CUSTOM.fullmatch(key) and (self.directory / f'{key}.glb').is_file()}

    def names(self):
        """Só os personagens salvos aparecem como skin; os em teste (rascunho) não."""
        return {key: value['name'] for key, value in self.catalog().items() if value.get('saved', True)}

    def info(self, key):
        return self.catalog().get(key)

    def add(self, data, filename):
        if len(data) > MAX_BYTES:
            raise ValueError('O modelo passa de 30 MB. Reduza as texturas ou use outro modelo.')
        details = check_glb(data)
        name = Path(filename.replace('\\', '/')).stem.replace('_', ' ').replace('-', ' ').strip()[:40] or 'Meu personagem'
        key = 'custom-' + uuid.uuid4().hex[:12]
        with self.lock:
            entries = self.catalog()
            # Rascunhos abandonados há mais de um dia são apagados.
            for old, value in list(entries.items()):
                if not value.get('saved', True) and time.time() - value.get('created', 0) > 86400:
                    entries.pop(old)
                    (self.directory / f'{old}.glb').unlink(missing_ok=True)
            if len(entries) >= 20:
                raise ValueError('A biblioteca aceita até 20 personagens enviados. Remova algum antes.')
            self.directory.mkdir(parents=True, exist_ok=True)
            (self.directory / f'{key}.glb').write_bytes(data)
            entries[key] = {'name': name, 'saved': False, 'created': int(time.time()), **details}
            write_json(self.catalog_path, entries)
        return key, name, details

    def save(self, key, name):
        """Confirma o personagem testado (ou renomeia um já salvo)."""
        name = re.sub(r'\s+', ' ', str(name or '')).strip()[:40]
        if not name:
            raise ValueError('Dê um nome para o personagem.')
        if not CUSTOM.fullmatch(key):
            return None
        with self.lock:
            entries = self.catalog()
            if key not in entries:
                return None
            entries[key].update(name=name, saved=True)
            write_json(self.catalog_path, entries)
            return entries[key]

    def set_flip(self, key, flip):
        """Guarda se o personagem deve ser virado (escolha do botão Virar no provador)."""
        if not CUSTOM.fullmatch(key):
            return None
        with self.lock:
            entries = self.catalog()
            if key not in entries:
                return None
            entries[key]['flip'] = bool(flip)
            write_json(self.catalog_path, entries)
            return entries[key]

    def remove(self, key):
        if not CUSTOM.fullmatch(key):
            return False
        with self.lock:
            entries = self.catalog()
            if key not in entries:
                return False
            entries.pop(key)
            write_json(self.catalog_path, entries)
            (self.directory / f'{key}.glb').unlink(missing_ok=True)
        return True

    def path(self, key):
        if CUSTOM.fullmatch(key) and key in self.catalog():
            return self.directory / f'{key}.glb'
        return None
