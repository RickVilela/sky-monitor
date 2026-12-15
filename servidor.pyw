"""Inicia o servidor do Sky Monitor sem janela (usado ao ligar o Windows)."""
import os
import runpy
import socket
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
LOG = ROOT / 'sky-server.log'
PORT = int(os.environ.get('SKY_PORT', '8765'))


def already_running():
    try:
        with socket.create_connection(('127.0.0.1', PORT), timeout=1):
            return True
    except OSError:
        return False


def main():
    # Depois de uma atualização, o servidor antigo ainda está fechando: espera a porta liberar.
    if '--esperar-porta' in sys.argv:
        for _ in range(60):
            if not already_running():
                break
            time.sleep(1)
    if already_running():
        return
    try:
        if LOG.exists() and LOG.stat().st_size > 5 * 2**20:
            LOG.replace(LOG.with_suffix('.log.old'))
    except OSError:
        pass
    # pythonw has no console: send the server output to a log file.
    log = open(LOG, 'a', encoding='utf-8', buffering=1)
    sys.stdout = sys.stderr = log
    os.chdir(ROOT)
    sys.path.insert(0, str(ROOT))
    runpy.run_path(str(ROOT / 'server.py'), run_name='__main__')


if __name__ == '__main__':
    main()
