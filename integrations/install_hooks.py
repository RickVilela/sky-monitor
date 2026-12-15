"""Install the local event hooks without replacing existing Claude or Codex hooks."""
import os
import shutil
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from config_store import read_json, write_json


def install(target, source):
    path = Path(__file__).resolve().with_name('sky_event.py').as_posix()
    command = f'py -3 "{path}" {source}'
    config = read_json(target, {})
    hooks = config.setdefault('hooks', {})
    changes = False
    events = ['UserPromptSubmit', 'Stop', 'PermissionRequest', 'Interrupt']
    if source == 'claude':
        events.append('Notification')
    for event in events:
        groups = hooks.setdefault(event, [])
        if any(hook.get('command') == command for group in groups for hook in group.get('hooks', [])):
            continue
        group = {'hooks': [{'type': 'command', 'command': command, 'timeout': 5}]}
        if event == 'Notification':
            group['matcher'] = 'permission_prompt|elicitation_dialog'
        groups.append(group)
        changes = True
    if changes:
        if target.exists():
            stamp = datetime.now().strftime('%Y%m%d-%H%M%S-%f')
            shutil.copy2(target, target.with_name(target.name+'.backup-'+stamp))
        write_json(target, config)
    print(f'{source}: {"hooks instalados" if changes else "hooks existentes"} em {target}')


if __name__ == '__main__':
    home = Path.home()
    install(home / '.claude' / 'settings.json', 'claude')
    codex_dir = Path(os.environ.get('CODEX_HOME') or home / '.codex')
    install(codex_dir / 'hooks.json', 'codex')

