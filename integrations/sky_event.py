"""Forward only lifecycle state from supported command-line assistants."""
import json
import os
import re
import sys
from pathlib import Path
from urllib.request import ProxyHandler, Request, build_opener


def main():
    if len(sys.argv) < 2:
        return
    source = sys.argv[1]
    if source == 'claude':
        event = json.load(sys.stdin)
        name = event.get('hook_event_name')
        status = {'UserPromptSubmit': 'working', 'Stop': 'ready',
                  'Notification': 'attention', 'PermissionRequest': 'attention',
                  'Interrupt': 'idle'}.get(name)
        identifier = event.get('session_id', 'claude')
        if name == 'Notification' and event.get('notification_type') not in ('permission_prompt', 'elicitation_dialog'):
            return
    elif source == 'codex':
        event = json.loads(sys.argv[2]) if len(sys.argv) > 2 else json.load(sys.stdin)
        name = event.get('hook_event_name')
        if event.get('type') == 'agent-turn-complete':
            status = 'ready'
        else:
            status = {'UserPromptSubmit': 'working', 'Stop': 'ready',
                      'PermissionRequest': 'attention'}.get(name)
        identifier = event.get('thread_id') or event.get('thread-id') or event.get('session_id', 'codex')
    else:
        return
    if not status:
        return
    project = Path(__file__).resolve().parents[1]
    settings = Path(os.environ.get('SKY_DATA_DIR', project)) / 'assistant.json'
    token = os.environ.get('SKY_ASSISTANT_TOKEN') or json.loads(settings.read_text(encoding='utf-8'))['token']
    port = int(os.environ.get('SKY_PORT', '8765'))
    client = re.sub(r'[^a-zA-Z0-9_-]', '', str(identifier))[:55] or source
    payload = json.dumps({'source': source, 'status': status, 'client': 'hook-'+client}).encode()
    request = Request(f'http://127.0.0.1:{port}/assistant/event', data=payload,
                      headers={'Authorization': 'Bearer '+token, 'Content-Type': 'application/json'})
    with build_opener(ProxyHandler({})).open(request, timeout=2):
        pass


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, KeyError, TypeError):
        pass  # An unavailable dashboard must not affect the working assistant.

