"""Validation and backwards-compatible storage for the Studio and the display."""
import hashlib
import json
import math
import os
import re
import tempfile
from pathlib import Path

DEFAULTS = {
    'color': '#00c8ff', 'background': '/assets/walls/aurora-viva.mp4', 'startup': '', 'mode': 'mixed',
    'opacity': 85, 'scale': 100, 'seconds': 20, 'bootSeconds': 4, 'positions': {},
    'themeName': 'Azul', 'preset': 'custom', 'clockStyle': 'shadow',
    'clockColor': '#ffffff', 'clockSize': 100, 'clockOpacity': 65, 'dim': 20,
    'cardStyle': 'glass', 'mediaFit': 'cover', 'bootFit': 'contain',
    'bootDuration': 'full', 'bootEffect': 'fade', 'clockType': 'digital',
    'clockFont': 'manrope', 'clockFormat': '24', 'clockSeconds': False,
    'clockDate': True, 'clockFace': 'marks', 'layout': {}, 'layoutLandscape': {}, 'indicators': {},
    'audioEnabled': False, 'audioStyle': 'bars', 'audioColor': '#50d9f5',
    'audioGain': 100, 'audioOpacity': 90, 'displayShift': True,
}
CHOICES = {
    'mode': ('mixed', 'monitor', 'decor', 'alternate'),
    'clockStyle': ('shadow', 'card', 'outline', 'neon'),
    'cardStyle': ('glass', 'minimal', 'tech'),
    'bootFit': ('contain', 'cover'), 'mediaFit': ('contain', 'cover'),
    'bootDuration': ('full', 'fixed'), 'bootEffect': ('fade', 'rise', 'none'),
    'clockType': ('digital', 'analog'),
    'clockFont': ('manrope', 'space', 'mono', 'serif'),
    'clockFormat': ('12', '24'), 'clockFace': ('marks', 'numbers', 'roman', 'clean'),
    'audioStyle': ('bars', 'circle', 'wave', 'particles'),
}
RANGES = {
    'opacity': (0, 100), 'scale': (65, 110), 'seconds': (5, 300),
    'bootSeconds': (1, 30), 'clockSize': (70, 130), 'clockOpacity': (0, 100),
    'dim': (0, 85), 'audioGain': (25, 250), 'audioOpacity': (0, 100),
}
ELEMENTS = ('clock', 'cpu', 'gpu', 'ram', 'disk', 'audio', 'assistant', 'history')
LEGACY = ('clockBlock', 'cpuBlock', 'gpuBlock', 'memoryBlock')
MEDIA_EXTENSIONS = ('.mp4', '.webm', '.gif', '.png', '.jpg', '.jpeg', '.webp')
HEX = re.compile(r'#[0-9a-fA-F]{6}')
MEDIA_URL = re.compile(r'/(?:media|assets/walls)/[a-zA-Z0-9_.-]+')
ID = re.compile(r'[a-f0-9]{32}')


def read_json(path, fallback):
    try:
        result = json.loads(path.read_text(encoding='utf-8-sig'))
    except FileNotFoundError:
        return fallback
    if not isinstance(result, type(fallback)):
        raise ValueError(f'Formato inválido em {path.name}.')
    return result


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    # Keep the old complete file available until the new content reaches disk.
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False, suffix='.tmp',
                                     mode='w', encoding='utf-8') as handle:
        temporary = Path(handle.name)
        try:
            json.dump(value, handle, ensure_ascii=False, indent=2, allow_nan=False)
            handle.write('\n')
            handle.flush()
            os.fsync(handle.fileno())
        except BaseException:
            handle.close()
            temporary.unlink(missing_ok=True)
            raise
    try:
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def obj(value):
    if not isinstance(value, dict):
        raise ValueError('Era esperado um objeto de configurações.')
    return value


def number(value, minimum, maximum):
    if type(value) not in (int, float) or not minimum <= value <= maximum or not math.isfinite(value):
        raise ValueError(f'Use um número de {minimum} a {maximum}.')
    return value


def text(value, length):
    if not isinstance(value, str) or len(value) > length:
        raise ValueError(f'Use um texto com até {length} caracteres.')
    return value


def choice(value, options):
    if value not in options:
        raise ValueError('A opção selecionada é inválida.')
    return value


def boolean(value):
    if type(value) is not bool:
        raise ValueError('A opção precisa ser verdadeira ou falsa.')
    return value


def color(value):
    if not isinstance(value, str) or not HEX.fullmatch(value):
        raise ValueError('Selecione uma cor hexadecimal válida.')
    return value


def media_url(value):
    value = text(value, 140)
    if value and (not MEDIA_URL.fullmatch(value) or Path(value).suffix.lower() not in MEDIA_EXTENSIONS):
        raise ValueError('Selecione um arquivo da biblioteca local.')
    return value


def layout(value):
    result = {}
    for name, data in obj(value).items():
        if name not in ELEMENTS:
            continue
        box = obj(data)
        if not all(key in box for key in ('x', 'y', 'w', 'h')):
            raise ValueError('Informe a posição e o tamanho do elemento.')
        w, h = number(box['w'], 12, 100), number(box['h'], 5, 100)
        x, y = number(box['x'], 0, 100), number(box['y'], 0, 100)
        result[name] = dict(x=round(min(x, 100-w), 2), y=round(min(y, 100-h), 2),
                            w=round(w, 2), h=round(h, 2))
    return result


def legacy_positions(value):
    return {
        key: {axis: number(val, -10000, 10000) for axis, val in obj(item).items() if axis in ('x', 'y')}
        for key, item in obj(value).items() if key in LEGACY
    }


def indicators(value):
    validators = {
        'visible': boolean, 'label': lambda v: text(v, 32), 'color': color,
        'style': lambda v: choice(v, ('glass', 'minimal', 'tech', 'solid')),
        'opacity': lambda v: number(v, 0, 100),
        'showModel': boolean, 'showPrimary': boolean, 'showSecondary': boolean,
        'secondaryColor': color,
        'presentation': lambda v: choice(v, ('ring', 'bar', 'number')),
        'drives': lambda v: [str(d)[:24] for d in v if isinstance(d, str)][:8] if isinstance(v, list) else [],
    }
    return {
        key: {name: validators[name](val) for name, val in obj(item).items() if name in validators}
        for key, item in obj(value).items() if key in ('cpu', 'gpu', 'ram', 'disk')
    }


def clean_config(value):
    data = {}
    handlers = {
        **{key: color for key in ('color', 'clockColor', 'audioColor')},
        **{key: media_url for key in ('background', 'startup')},
        'positions': legacy_positions, 'layout': layout, 'layoutLandscape': layout, 'indicators': indicators,
        'themeName': lambda v: text(v, 64), 'preset': lambda v: text(v, 40),
    }
    for key, val in obj(value).items():
        if key not in DEFAULTS:
            continue
        if key in CHOICES:
            data[key] = choice(val, CHOICES[key])
        elif key in RANGES:
            data[key] = number(val, *RANGES[key])
        elif isinstance(DEFAULTS[key], bool):
            data[key] = boolean(val)
        else:
            data[key] = handlers[key](val)
    return data


def revision(data):
    encoded = json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
    return hashlib.sha256(encoded.encode()).hexdigest()[:20]

