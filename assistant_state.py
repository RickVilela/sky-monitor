"""Local dashboard assistant, timer, integrations, and automatic display state."""
import ctypes
import hmac
import json
import re
import secrets
import threading
import time
import unicodedata
from collections import deque
from datetime import datetime
from pathlib import Path
from urllib.request import ProxyHandler, Request, build_opener

import psutil

from companion import Companion
from config_store import boolean, choice, number, obj, read_json, text, write_json

SOURCES = {'claude': 'Claude', 'chatgpt': 'ChatGPT', 'codex': 'Codex', 'whatsapp': 'WhatsApp',
           'gmail': 'Gmail', 'discord': 'Discord', 'telegram': 'Telegram'}
# Sites que só informam a contagem de não lidas pelo título da aba.
COUNTERS = ('whatsapp', 'gmail', 'discord', 'telegram')
PERSONALITIES = ('animado', 'fofo', 'sarcastico', 'calmo')
SKINS = {
    # Somente personagens 3D completos (modelos .glb em assets/models).
    'avatar-1': 'Luma', 'avatar-2': 'Atlas', 'avatar-3': 'Vanta',
    'avatar-4': 'Nox', 'avatar-x': 'Flux', 'avatar-batman': 'Batman · Armadura',
}
AI_STATES = ('idle', 'working', 'ready', 'attention')
DEFAULTS = {
    'robot': True, 'robotSkin': 'avatar-2', 'avatar3d': True, 'audioHeadphones': True,
    'graph': False, 'alerts': True, 'cpuLimit': 85, 'gpuLimit': 85,
    'night': False, 'nightStart': '22:00', 'nightEnd': '07:00', 'nightDim': 45,
    'focusMinutes': 25, 'breakMinutes': 5, 'muteDuringFocus': True,
    'automation': False, 'gamePrograms': '', 'gameProfile': '', 'musicProfile': '',
    'restProfile': '', 'idleMinutes': 10, 'model': '',
    # Módulos do personagem: cada pessoa liga só o que faz sentido para ela.
    'modPc': True, 'modMusic': True, 'modRoutine': True, 'modReminders': True,
    'modPomodoro': True, 'modSites': True, 'modWeather': False,
    'personality': 'animado', 'weatherCity': '',
    'reminders': [
        {'id': 'agua', 'text': 'Hora de beber água 💧', 'every': 60, 'at': ''},
        {'id': 'alongar', 'text': 'Levanta e alonga um pouco 🙆', 'every': 120, 'at': ''},
    ],
}
RANGES = {
    'cpuLimit': (40, 110), 'gpuLimit': (40, 110), 'nightDim': (10, 80),
    'focusMinutes': (1, 180), 'breakMinutes': (1, 60), 'idleMinutes': (1, 180),
}
CLOCK = re.compile(r'(?:[01]\d|2[0-3]):[0-5]\d')
CLIENT = re.compile(r'[a-zA-Z0-9_-]{1,64}')
MODEL = re.compile(r'[a-zA-Z0-9:._/-]{0,80}')
local_http = build_opener(ProxyHandler({}))


def milliseconds():
    return time.time_ns() // 1_000_000


def normalize(text_value):
    decomposed = unicodedata.normalize('NFKD', text_value)
    return ''.join(c for c in decomposed if not unicodedata.combining(c)).lower().strip()


def clean_reminders(items):
    if not isinstance(items, list) or len(items) > 20:
        raise ValueError('Use até 20 lembretes.')
    result = []
    for index, item in enumerate(items):
        item = obj(item)
        label = text(item.get('text'), 80).strip()
        if not label:
            continue
        at = text(item.get('at', ''), 5).strip()
        if at and not CLOCK.fullmatch(at):
            raise ValueError('Informe o horário do lembrete no formato HH:MM.')
        every = 0 if at else int(number(item.get('every', 60), 5, 720))
        ident = text(item.get('id', ''), 20) or f'r{index}-{int(time.time())}'
        result.append({'id': ident, 'text': label, 'every': every, 'at': at})
    return result


def desktop_context():
    """Read only the foreground executable name and the idle duration."""
    try:
        from ctypes import wintypes
        import win32gui
        import win32process

        class LastInput(ctypes.Structure):
            _fields_ = [('size', wintypes.UINT), ('tick', wintypes.DWORD)]

        last = LastInput(ctypes.sizeof(LastInput), 0)
        idle = 0
        if ctypes.windll.user32.GetLastInputInfo(ctypes.byref(last)):
            idle = ((ctypes.windll.kernel32.GetTickCount() - last.tick) & 0xffffffff) / 1000
        handle = win32gui.GetForegroundWindow()
        if handle:
            _, pid = win32process.GetWindowThreadProcessId(handle)
            try:
                return psutil.Process(pid).name().casefold(), idle
            except (psutil.Error, OSError):
                pass
        return '', idle
    except (ImportError, AttributeError, OSError):
        return '', 0


class Assistant:
    def __init__(self, path):
        self.path = path
        self.lock = threading.RLock()
        saved = read_json(path, {})
        stored = saved.get('preferences', {})
        self.prefs = {key: stored.get(key, value) for key, value in DEFAULTS.items()}
        # Skins 2D antigas foram removidas: quem usava uma passa para o Atlas, sempre em 3D.
        self.custom_skins = dict  # trocado pelo servidor: personagens enviados pela pessoa
        if self.prefs['robotSkin'] not in SKINS and not self.prefs['robotSkin'].startswith('custom-'):
            self.prefs['robotSkin'] = DEFAULTS['robotSkin']
        self.prefs['avatar3d'] = True
        self.timer = saved.get('timer', {'phase': 'idle', 'cycles': 0})
        self.muted = bool(saved.get('muted', False))
        self.token = saved.get('token') or secrets.token_urlsafe(32)
        self.extension = None
        self.companion = Companion(lambda: self.prefs)
        self.recent = deque(saved.get('recent', []), maxlen=24)
        self.sources = {}
        self.history = deque(maxlen=120)
        self.peak = {'cpu': None, 'gpu': None}
        self.latest = {'cpu': None, 'gpu': None}
        self.recorded = 0
        self.last_music = -100
        self.last_sound = -100
        self.context_at = -100
        self.context = ('', 0)
        self.ready = path.exists()

    def skins(self):
        return {**SKINS, **self.custom_skins()}

    def forget_skin(self, key):
        """Personagem removido: quem o usava volta para o padrão."""
        with self.lock:
            if self.prefs['robotSkin'] == key:
                self.prefs['robotSkin'] = DEFAULTS['robotSkin']
                self.persist()

    def persist(self):
        write_json(self.path, {'preferences': self.prefs, 'timer': self.timer, 'muted': self.muted,
                              'token': self.token, 'recent': list(self.recent)})
        self.ready = True

    def preferences(self, changes):
        validated = {}
        for key, value in obj(changes).items():
            if key not in DEFAULTS:
                continue
            if key in RANGES:
                validated[key] = int(number(value, *RANGES[key]))
            elif key == 'avatar3d':
                validated[key] = True
            elif isinstance(DEFAULTS[key], bool):
                validated[key] = boolean(value)
            elif key == 'personality':
                validated[key] = choice(value, PERSONALITIES)
            elif key == 'reminders':
                validated[key] = clean_reminders(value)
            elif key == 'robotSkin':
                validated[key] = choice(value, tuple(self.skins()))
            else:
                value = text(value, 240 if key == 'gamePrograms' else 80).strip()
                if key in ('nightStart', 'nightEnd') and not CLOCK.fullmatch(value):
                    raise ValueError('Informe o horário no formato HH:MM.')
                if key == 'model' and not MODEL.fullmatch(value):
                    raise ValueError('Informe o nome de um modelo do Ollama.')
                validated[key] = value
        with self.lock:
            self.prefs = {**self.prefs, **validated}
            self.persist()

    def record(self, telemetry):
        now = milliseconds()
        with self.lock:
            for name in self.latest:
                value = telemetry.get(name+'_temp')
                self.latest[name] = value
                if value is not None:
                    self.peak[name] = value if self.peak[name] is None else max(value, self.peak[name])
            if now - self.recorded >= 10000:
                self.history.append({'at': now, **self.latest})
                self.recorded = now

    def track_headphones(self, audio):
        with self.lock:
            if self.prefs['robot'] and self.prefs['modMusic']:
                if audio.frame()['level'] >= .0015:
                    self.last_sound = time.monotonic()

    def avatar_audio(self):
        with self.lock:
            return self.prefs['robot'] and self.prefs['avatar3d'] and self.prefs['modMusic']

    def advance(self, now):
        timer = self.timer
        if not timer.get('deadline') or timer['deadline'] > now:
            return
        if timer['phase'] == 'focus':
            end = timer['deadline'] + self.prefs['breakMinutes']*60000
            self.recent.appendleft({'source': 'foco', 'status': 'ready', 'at': timer['deadline']})
            timer = {'phase': 'break', 'deadline': end, 'cycles': timer['cycles']+1}
        if timer['phase'] == 'break' and timer['deadline'] <= now:
            timer = {'phase': 'idle', 'cycles': timer['cycles']}
        self.timer = timer
        self.persist()

    def event(self, token, data):
        if not hmac.compare_digest(token, self.token):
            return False
        data = obj(data)
        source, client = data.get('source'), data.get('client')
        if not isinstance(source, str) or source not in SOURCES or not isinstance(client, str) or not CLIENT.fullmatch(client):
            raise ValueError('Origem ou sessão inválida.')
        now = milliseconds()
        status = data.get('status', 'idle')
        count = 0
        if source in COUNTERS:
            count = int(number(data.get('count', 0), 0, 9999))
            status = 'attention' if count else 'idle'
        elif status not in AI_STATES:
            raise ValueError('Estado da integração inválido.')
        with self.lock:
            self.prune_sources(now)
            key = source, client
            if key not in self.sources and len(self.sources) >= 64:
                raise ValueError('Muitas sessões conectadas. Feche abas antigas e tente novamente.')
            previous = self.sources.get(key, {})
            self.sources[key] = {'source': source, 'status': status, 'count': count, 'at': now}
            changed = status != previous.get('status') or count > previous.get('count', 0)
            if changed and status in ('ready', 'attention') and any(
                item['source'] == source and item['status'] == status and now-item['at'] < 3500
                for item in list(self.recent)[:5]
            ):
                changed = False
            if changed and status in ('ready', 'attention'):
                self.recent.appendleft({'source': source, 'status': status, 'at': now})
                self.persist()
        return True

    def ping(self, token, data):
        """Sinal periódico da extensão do navegador: mostra no Studio que ela está conectada."""
        if not hmac.compare_digest(token, self.token):
            return False
        data = obj(data)
        with self.lock:
            self.extension = {'at': milliseconds(), 'version': text(data.get('version', ''), 20),
                              'browser': text(data.get('browser', ''), 20)}
        return True

    def extension_status(self, latest_version):
        now = milliseconds()
        with self.lock:
            self.prune_sources(now)
            ext = self.extension
            sites = {}
            for (source, _), item in self.sources.items():
                previous = sites.get(source)
                if previous is None or item['at'] > previous['at']:
                    sites[source] = {'at': item['at'], 'count': item['count'], 'status': item['status']}
        connected = bool(ext) and now - ext['at'] < 150000
        return {'connected': connected, 'everConnected': bool(ext), 'now': now,
                'version': ext['version'] if ext else '', 'browser': ext['browser'] if ext else '',
                'latestVersion': latest_version,
                'outdated': connected and ext['version'] != latest_version,
                'sites': sites}

    def prune_sources(self, now):
        self.sources = {key: item for key, item in self.sources.items()
                        if now-item['at'] < (45000 if item['status'] in ('working', 'idle') or key[0] in COUNTERS else 900000)}

    def state(self, admin=False):
        now = milliseconds()
        with self.lock:
            self.advance(now)
            self.prune_sources(now)
            style = self.prefs
            clock = datetime.now().strftime('%H:%M')
            lower, upper = style['nightStart'], style['nightEnd']
            is_night = style['night'] and (lower <= clock < upper if lower <= upper else clock >= lower or clock < upper)
            focus = self.timer['phase'] == 'focus' or (self.timer['phase'] == 'paused' and self.timer.get('resume') == 'focus')
            quiet = self.muted or (style['muteDuringFocus'] and focus)
            alerts = [name for name, value in self.latest.items()
                      if style['alerts'] and value is not None and value >= style[name+'Limit']]
            priority = {'idle': 0, 'ready': 1, 'working': 2, 'attention': 3}
            sources = {}
            for item in self.sources.values():
                name = item['source']
                previous = sources.get(name)
                if previous is None or (priority[item['status']], item['count'], item['at']) > (
                        priority[previous['status']], previous['count'], previous['at']):
                    sources[name] = item
            result = {
                'now': now, 'robot': style['robot'], 'skin': style['robotSkin'],
                'skinName': self.skins().get(style['robotSkin'], 'Sky'), 'avatar3d': style['avatar3d'],
                'music': style['modMusic'] and time.monotonic()-self.last_sound < 3.2,
                'avatarAudio': self.avatar_audio(),
                'graph': style['graph'], 'nightDim': style['nightDim'] if is_night else 0,
                'timer': dict(self.timer), 'quiet': quiet, 'whatsappMuted': self.muted, 'alerts': alerts,
                'latest': dict(self.latest), 'peak': dict(self.peak),
                'history': list(self.history) if style['graph'] or admin else [],
                'sources': {name: value for name, value in sources.items()
                            if admin or (style['modSites'] and (name not in COUNTERS or not quiet))},
                'recent': [item for item in self.recent
                           if admin or item['source'] == 'foco' or (style['modSites'] and (item['source'] not in COUNTERS or not quiet))][:8],
                'personality': style['personality'],
                'modules': {key: style[key] for key in ('modPc', 'modMusic', 'modRoutine', 'modReminders',
                                                        'modPomodoro', 'modSites', 'modWeather')},
                **self.companion.snapshot(style),
            }
            if admin:
                if not self.ready:
                    self.persist()
                result.update(preferences=dict(style), token=self.token, skins=list(self.skins().items()),
                              weatherError=self.companion.weather_error)
            return result

    def automatic_profile(self, audio):
        with self.lock:
            style = self.prefs
            if not style['automation']:
                return '', ''
            now = time.monotonic()
            if now-self.context_at >= 2:
                self.context = desktop_context()
                self.context_at = now
            program, idle = self.context
            programs = {Path(name.strip().casefold()).stem for name in re.split(r'[,;\n]', style['gamePrograms']) if name.strip()}
            if style['gameProfile'] and program and Path(program).stem in programs:
                return style['gameProfile'], 'Jogo'
            if style['musicProfile']:
                if audio.frame()['level'] >= .005:
                    self.last_music = now
                if now-self.last_music < 8:
                    return style['musicProfile'], 'Música'
            if style['restProfile'] and idle >= style['idleMinutes']*60:
                return style['restProfile'], 'Descanso'
            return '', ''

    def timer_action(self, action, minutes=None):
        now = milliseconds()
        with self.lock:
            self.advance(now)
            timer = self.timer
            cycles = timer['cycles']
            if action in ('focus', 'break'):
                default = self.prefs['focusMinutes' if action == 'focus' else 'breakMinutes']
                minutes = default if minutes is None else int(number(minutes, 1, 180))
                self.timer = {'phase': action, 'deadline': now + minutes*60000, 'cycles': cycles}
                answer = f'{minutes} min de {"foco" if action == "focus" else "pausa"} iniciados.'
            elif action == 'pause' and timer['phase'] in ('focus', 'break'):
                self.timer = {'phase': 'paused', 'resume': timer['phase'],
                              'remaining': max(1000, timer['deadline']-now), 'cycles': cycles}
                answer = 'Temporizador pausado.'
            elif action == 'resume' and timer['phase'] == 'paused':
                self.timer = {'phase': timer['resume'], 'deadline': now+timer['remaining'], 'cycles': cycles}
                answer = 'Temporizador retomado.'
            elif action == 'stop':
                self.timer = {'phase': 'idle', 'cycles': cycles}
                answer = 'Temporizador encerrado.'
            elif action in ('silence', 'unmute'):
                self.muted = action == 'silence'
                answer = 'Avisos do WhatsApp silenciados no painel.' if self.muted else 'Avisos do WhatsApp reativados.'
            else:
                return 'O temporizador não está nesse estado.'
            self.persist()
            return answer


    def command(self, prompt):
        phrase = normalize(text(prompt, 300))
        if not phrase:
            raise ValueError('Digite uma mensagem para o robô.')
        intent = re.sub(r'^(?:(?:sky|batman|por favor|voce pode|pode)[,\s]+)+', '', phrase)
        starts = re.match(r'(?:comec\w*|inici\w*|lig\w*|faz|bota|quero)\b', intent)
        duration = re.search(r'\b(\d{1,3})\s*(?:min(?:utos?)?\b|$)', phrase)
        if starts and ('foco' in phrase or 'pomodoro' in phrase or 'pausa' in phrase or duration):
            interval = int(duration[1]) if duration else None
            return self.timer_action('break' if 'pausa' in phrase else 'focus', interval)
        if 'whatsapp' in phrase:
            if re.match(r'(silenci\w*|mute|desativ\w*)\b', intent):
                if 'ate a pausa' in phrase or 'durante o foco' in phrase:
                    with self.lock:
                        self.muted = False
                        self.preferences({'muteDuringFocus': True})
                    return 'Os avisos do WhatsApp ficam silenciados durante o foco e voltam na pausa.'
                return self.timer_action('silence')
            if re.match(r'(reativ\w*|ativ\w*|liber\w*)\b', intent):
                return self.timer_action('unmute')
            item = self.state(True)['sources'].get('whatsapp')
            return f'WhatsApp Web tem {item["count"]} conversa(s) não lida(s).' if item else 'O WhatsApp Web ainda não enviou uma contagem.'
        if re.match(r'(pausa|pause|pausar|segura)\b', intent):
            return self.timer_action('pause')
        if re.match(r'(retoma|retome|retomar|continua|continue|continuar)\b', intent):
            return self.timer_action('resume')
        if re.match(r'(parar|pare|encerrar|encerra|encerre|cancela|cancelar|cancele)\b', intent) or re.fullmatch(
                r'para(?:\s+(?:o|a)\s+(?:pomodoro|temporizador|foco|pausa))?[.!]?', intent):
            return self.timer_action('stop')
        state = self.state()
        if any(word in phrase for word in ('pronto', 'terminou', 'finalizou', 'notificac', 'avisos', 'atencao')):
            recent = [f'{SOURCES.get(item["source"], "Pomodoro")} '
                      f'{"precisa de atenção" if item["status"] == "attention" else "terminou"}'
                      for item in state['recent']]
            return 'Avisos recentes. ' + '. '.join(recent[:4]) + '.' if recent else 'Ainda não há avisos recentes.'
        if 'temperatura' in phrase or 'pico' in phrase:
            values = [f'{name.upper()} a {value:g} °C, pico de {state["peak"][name]:g} °C'
                      for name, value in state['latest'].items() if value is not None]
            return '. '.join(values) + '.' if values else 'Aguardando as temperaturas do LibreHardwareMonitor.'
        with self.lock:
            model = self.prefs['model']
        if model:
            request = Request(
                'http://127.0.0.1:11434/api/chat', method='POST',
                headers={'Content-Type': 'application/json'},
                data=json.dumps({
                    'model': model, 'stream': False, 'options': {'num_predict': 160},
                    'messages': [
                        {'role': 'system', 'content': 'Você é o robô do Sky Studio. Responda em português, de forma breve. '
                         'Você não tem ferramentas. Não afirme que mudou configurações ou leu conversas. '
                         f'Estado do painel: {state["timer"]["phase"]}. '
                         f'Ciclos de foco concluídos: {state["timer"]["cycles"]}.'},
                        {'role': 'user', 'content': prompt},
                    ],
                }).encode(),
            )
            try:
                with local_http.open(request, timeout=18) as reply:
                    answer = json.load(reply)['message']['content'].strip()
                if answer:
                    return answer[:900]
            except (OSError, ValueError, KeyError, AttributeError):
                return 'Não consegui falar com o Ollama local. Os comandos de foco, avisos e temperatura continuam disponíveis.'
        return 'Experimente “começa 25 minutos de foco”, “o que ficou pronto?” ou “quais foram os picos de temperatura?”. Configure um modelo no Ollama para conversa livre.'

