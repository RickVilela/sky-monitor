/* Atualizações no Studio: aviso de versão nova, botão "Atualizar agora" e preferências. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  let ui, status, waiting = false;

  async function api(path, body) {
    const options = body === undefined ? {cache:'no-store'}
      : {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)};
    const response = await fetch(path, options);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Não foi possível falar com o Sky Monitor.');
    return data;
  }

  function banner() {
    const box = $('update-banner');
    if (!box || !status) return;
    const show = !status.dev && (status.available || status.applying || waiting);
    box.hidden = !show;
    if (!show) return;
    if (status.applying || waiting) {
      box.dataset.state = 'busy';
      box.replaceChildren(Object.assign(document.createElement('span'), {className:'update-spin'}),
        Object.assign(document.createElement('p'), {textContent:'Atualizando para a versão ' + (status.available || '') + '… Leva cerca de 1 minuto. O Studio recarrega sozinho.'}));
      return;
    }
    box.dataset.state = 'ready';
    const text = document.createElement('p');
    const strong = document.createElement('b');
    strong.textContent = 'Nova versão ' + status.available + ' disponível.';
    text.append(strong, ' Suas configurações e personagens são mantidos.');
    const go = document.createElement('button');
    go.className = 'button primary';
    go.type = 'button';
    go.textContent = 'Atualizar agora';
    go.onclick = apply;
    const notes = document.createElement('a');
    notes.className = 'button quiet';
    notes.textContent = 'O que mudou';
    notes.href = status.page;
    notes.target = '_blank';
    notes.rel = 'noopener';
    box.replaceChildren(text, notes, go);
  }

  async function apply() {
    try {
      await api('/update/apply', {});
      waiting = true;
      banner();
      const from = status.current;
      // Espera o servidor reiniciar já na versão nova e recarrega o Studio.
      const started = Date.now();
      const poll = setInterval(async () => {
        try {
          const now = await api('/update/status');
          if (now.current !== from) {clearInterval(poll); location.reload();}
          else if (now.error && !now.applying) {clearInterval(poll); waiting = false; status = now; banner(); ui?.message(now.error, true);}
        } catch (_) {/* reiniciando */}
        if (Date.now() - started > 10 * 60000) {clearInterval(poll); location.reload();}
      }, 3000);
    } catch (error) {ui?.message(error.message, true);}
  }

  // Servidor antigo (aberto antes de existir o atualizador): explica em vez de ficar "Verificando…".
  let outdatedServer = false;
  async function refresh() {
    try {status = await api('/update/status'); outdatedServer = false; banner(); paintGroup();}
    catch (_) {outdatedServer = true; paintGroup();}
  }

  function paintGroup() {
    const line = $('update-line');
    if (line && outdatedServer && !status) {
      line.firstElementChild.dataset.state = 'wait';
      line.lastElementChild.textContent = 'O Sky Monitor que está rodando é de antes das atualizações automáticas. Reinicie o PC (ou o Sky Monitor) para ativar.';
      return;
    }
    if (!line || !status) return;
    line.firstElementChild.dataset.state = status.available ? 'wait' : 'ok';
    line.lastElementChild.textContent = status.dev ? 'Versão ' + status.current + ' · pasta de desenvolvimento (atualize com git pull)'
      : status.available ? 'Versão ' + status.current + ' · nova versão ' + status.available + ' disponível'
      : 'Versão ' + status.current + ' · você está na versão mais recente';
    const auto = $('update-auto');
    if (auto) auto.checked = status.auto;
  }

  // Grupo para o painel lateral de Primeiros passos.
  function group(helpers) {
    ui = helpers || ui;
    const box = ui.group('Atualizações');
    const line = ui.create('p', 'status-line');
    line.id = 'update-line';
    line.append(ui.create('i', 'status-dot'), ui.create('span', '', 'Verificando…'));
    const label = ui.create('label', 'update-auto');
    const auto = ui.create('input');
    auto.type = 'checkbox';
    auto.id = 'update-auto';
    auto.onchange = async () => {
      try {status = await api('/update/settings', {auto:auto.checked}); ui.message(auto.checked ? 'Atualização automática ligada.' : 'Atualização automática desligada.');}
      catch (error) {ui.message(error.message, true);}
    };
    label.append(auto, ui.create('span', '', 'Atualizar sozinho quando sair versão nova'));
    box.append(line, label, ui.button('Procurar atualização agora', async () => {
      try {status = await api('/update/check', {}); banner(); paintGroup(); ui.message(status.available ? 'Nova versão ' + status.available + ' encontrada.' : status.error || 'Você está na versão mais recente.', Boolean(status.error));}
      catch (error) {ui.message(error.message, true);}
    }, 'quiet'));
    queueMicrotask(paintGroup);
    return box;
  }

  window.SkyUpdates = {group, connect:helpers => {ui = helpers;}};
  refresh();
  setInterval(refresh, 10 * 60000);
})();
