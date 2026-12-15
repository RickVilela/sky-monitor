"""O que o personagem sabe sobre o PC e o dia: jogo aberto, uso, pausas, lembretes e clima.

Tudo roda localmente. Só o clima consulta a internet (Open-Meteo, gratuito e sem conta),
e apenas quando a pessoa liga o módulo e informa a cidade.
"""
import json
import threading
import time
from datetime import datetime
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

import psutil

# Pastas típicas de lojas de jogos: um programa aberto daqui conta como jogo.
GAME_FOLDERS = ('steamapps', 'epic games', 'riot games', 'gog galaxy', 'ea games', 'ubisoft game launcher',
                'xboxgames', 'battle.net', 'rockstar games', 'minecraft')
NOT_GAMES = {'steam.exe', 'steamwebhelper.exe', 'epicgameslauncher.exe', 'riotclientservices.exe',
             'battle.net.exe', 'galaxyclient.exe', 'eadesktop.exe', 'upc.exe'}
# Códigos WMO do Open-Meteo agrupados no que o personagem consegue mostrar.
WEATHER_KINDS = ((0, 'sun'), (3, 'cloud'), (48, 'fog'), (67, 'rain'), (77, 'snow'), (82, 'rain'),
                 (86, 'snow'), (99, 'storm'))


def weather_kind(code):
    for limit, kind in WEATHER_KINDS:
        if code <= limit:
            return kind
    return 'cloud'


def foreground():
    """Nome e caminho do programa em primeiro plano, e há quantos segundos não há uso do PC."""
    try:
        import ctypes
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
        title = win32gui.GetWindowText(handle) if handle else ''
        if handle:
            _, pid = win32process.GetWindowThreadProcessId(handle)
            try:
                process = psutil.Process(pid)
                return process.name().casefold(), process.exe().casefold(), title, idle
            except (psutil.Error, OSError):
                pass
        return '', '', title, idle
    except (ImportError, AttributeError, OSError):
        return '', '', '', 0


class Companion:
    def __init__(self, preferences):
        self.preferences = preferences  # função que devolve as preferências atuais
        self.lock = threading.Lock()
        self.activity = {'game': '', 'gameMinutes': 0, 'idleSeconds': 0, 'sessionMinutes': 0, 'cpu': 0}
        self.game_since = None
        self.session_since = time.monotonic()
        self.fired = {}
        self.reminder = None
        self.weather = None
        self.weather_key = None
        self.weather_at = 0
        self.weather_error = ''
        threading.Thread(target=self.watch, name='Companheiro', daemon=True).start()

    def is_game(self, name, path, extra):
        if not name or name in NOT_GAMES:
            return False
        return Path(name).stem in extra or any(folder in path for folder in GAME_FOLDERS)

    def watch(self):
        psutil.cpu_percent()
        while True:
            time.sleep(2)
            try:
                self.sample()
            except Exception:  # um erro de leitura não pode derrubar o servidor
                time.sleep(5)

    def sample(self):
        prefs = self.preferences()
        name, path, title, idle = foreground()
        extra = {Path(item.strip().casefold()).stem for item in prefs['gamePrograms'].replace(';', ',').split(',')
                 if item.strip()}
        now = time.monotonic()
        game = ''
        if self.is_game(name, path, extra):
            game = (title or Path(name).stem).strip()[:40]
            self.game_since = self.game_since or now
        else:
            self.game_since = None
        # Uma pausa de 5 minutos sem mexer no PC zera o tempo de uso contínuo.
        if idle >= 300:
            self.session_since = now
        with self.lock:
            self.activity = {
                'game': game, 'gameMinutes': int((now - self.game_since) / 60) if self.game_since else 0,
                'idleSeconds': int(idle), 'sessionMinutes': int((now - self.session_since) / 60),
                'cpu': round(psutil.cpu_percent()),
            }
        self.check_reminders(prefs)
        if prefs['modWeather'] and prefs['weatherCity']:
            self.refresh_weather(prefs['weatherCity'])

    def check_reminders(self, prefs):
        if not prefs['modReminders']:
            return
        clock = datetime.now()
        hhmm, today = clock.strftime('%H:%M'), clock.strftime('%Y-%m-%d')
        now = time.time()
        for item in prefs['reminders']:
            key = item['id']
            if item.get('at'):
                due = item['at'] == hhmm and self.fired.get(key) != today
                stamp = today
            else:
                last = self.fired.setdefault(key, now)
                due = now - last >= item['every'] * 60
                stamp = now
            if due:
                self.fired[key] = stamp
                with self.lock:
                    self.reminder = {'id': key, 'text': item['text'], 'at': int(now * 1000)}

    def refresh_weather(self, city):
        if city == self.weather_key and time.time() - self.weather_at < 1800:
            return
        self.weather_key, self.weather_at = city, time.time()
        try:
            place = self.get('https://geocoding-api.open-meteo.com/v1/search',
                             {'name': city, 'count': 1, 'language': 'pt'}).get('results') or []
            if not place:
                self.weather, self.weather_error = None, 'Cidade não encontrada.'
                return
            place = place[0]
            current = self.get('https://api.open-meteo.com/v1/forecast', {
                'latitude': place['latitude'], 'longitude': place['longitude'],
                'current': 'temperature_2m,weather_code', 'daily': 'precipitation_probability_max',
                'forecast_days': 1, 'timezone': 'auto'})
            code = int(current['current']['weather_code'])
            rain = (current.get('daily', {}).get('precipitation_probability_max') or [0])[0] or 0
            with self.lock:
                self.weather = {'city': place['name'], 'temp': round(current['current']['temperature_2m']),
                                'kind': weather_kind(code), 'rainChance': int(rain)}
            self.weather_error = ''
        except (OSError, ValueError, KeyError, TypeError):
            self.weather_at = time.time() - 1500  # tenta de novo em 5 minutos
            self.weather_error = 'Sem conexão com o serviço de clima.'

    @staticmethod
    def get(url, params):
        request = Request(url + '?' + urlencode(params), headers={'User-Agent': 'SkyMonitor/4'})
        with urlopen(request, timeout=8) as response:
            return json.load(response)

    def snapshot(self, prefs):
        with self.lock:
            reminder = self.reminder
            if reminder and time.time() * 1000 - reminder['at'] > 90000:
                reminder = self.reminder = None
            return {
                'activity': dict(self.activity) if prefs['modPc'] or prefs['modRoutine'] else None,
                'reminder': reminder if prefs['modReminders'] else None,
                'weather': self.weather if prefs['modWeather'] else None,
            }

    def test_reminder(self, text):
        with self.lock:
            self.reminder = {'id': 'teste', 'text': text, 'at': int(time.time() * 1000)}
