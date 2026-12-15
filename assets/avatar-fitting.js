/* Provador de personagens: importa um .glb, mostra as ações em sequência e, se a pessoa gostar, salva com um nome. */
(() => {
  'use strict';
  const ACTIONS = [
    ['wave','Acenando'], ['dance','Dançando'], ['jump','Pulando'], ['spin','Girando'],
    ['stretch','Espreguiçando'], ['lookaround','Olhando em volta'], ['nod','Concordando'], ['celebrate','Comemorando'],
  ];
  // Só modelos que podem ser baixados E têm animação (logo, têm esqueleto e se mexem de verdade).
  const SEARCH = 'https://sketchfab.com/search?features=downloadable+animated&type=models&q=character&sort_by=-likeCount';
  let dialog, timer;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function quality(info) {
    if (info.animated) return ['ok', 'Ótimo: tem esqueleto e animação própria. Vai se mexer bem.'];
    if (info.skinned) return ['ok', 'Bom: tem esqueleto. Braços, cabeça e corpo se mexem nas ações.'];
    return ['wait', 'Modelo sem esqueleto: o corpo inteiro balança e se deforma nas ações, mas os braços não se mexem sozinhos.'];
  }

  function close() {
    clearInterval(timer);
    dialog?.close();
    dialog?.remove();
    dialog = null;
  }

  // info: {id, name, animated, skinned, saved}
  function open(ui, info, onDone) {
    close();
    dialog = el('dialog', 'fitting');
    dialog.setAttribute('aria-label', 'Provador de personagem');
    const stage = el('div', 'fitting-stage');
    const host = el('span', 'fitting-avatar');
    const caption = el('p', 'fitting-caption', 'Carregando o modelo…');
    stage.append(host, caption);

    const side = el('div', 'fitting-side');
    side.append(el('h2', '', info.saved ? 'Renomear personagem' : 'Provador'));
    const [state, text] = quality(info);
    const line = el('p', 'status-line');
    const dot = el('i', 'status-dot'); dot.dataset.state = state;
    line.append(dot, el('span', '', text));
    side.append(line);
    if (!info.saved) side.append(el('p', 'hint', 'Veja as ações ao lado. Gostou? Dê um nome e salve. Não gostou? Descarte — nada fica guardado.'));
    const label = el('label', 'fitting-label', 'Nome do personagem');
    const input = el('input', 'companion-input');
    input.maxLength = 40;
    input.value = info.name || '';
    input.placeholder = 'Ex.: Cowboy';
    label.append(input);
    side.append(label);
    // De costas ou de lado? Um clique vira o personagem; a escolha fica salva com ele.
    let flipped = Boolean(info.flip);
    if (info.id.startsWith('custom-')) {
      const turn = el('button', 'button quiet', '↻ Virar de frente');
      turn.type = 'button';
      turn.onclick = async () => {
        flipped = !flipped;
        try {
          await ui.request('/avatar/custom/' + info.id + '/flip', ui.jsonOptions({flip:flipped}));
          version++;
          show(null);
        } catch (error) {ui.message(error.message, true);}
      };
      side.append(el('p', 'hint', 'Está de costas ou de lado?'), turn);
    }
    const actions = el('div', 'fitting-actions');
    const save = el('button', 'button primary', info.saved ? 'Salvar nome' : 'Salvar personagem');
    save.type = 'button';
    const discard = el('button', 'button quiet', info.saved ? 'Cancelar' : 'Descartar');
    discard.type = 'button';
    actions.append(discard, save);
    side.append(actions);
    dialog.append(stage, side);
    document.body.append(dialog);
    dialog.showModal();
    input.focus();

    let version = 0;
    const show = reaction => window.SkyAvatar3D?.show(host, {skin:info.id, mood:'idle', enabled:true, interactive:true, fullBody:true, reaction, version});
    show(null);
    let step = 0;
    const play = () => {
      const [kind, name] = ACTIONS[step++ % ACTIONS.length];
      caption.textContent = name;
      show({kind, at:Date.now()});
    };
    setTimeout(play, 1200);
    timer = setInterval(play, 3400);

    save.onclick = async () => {
      const name = input.value.trim();
      if (!name) {ui.message('Dê um nome para o personagem.', true); input.focus(); return;}
      save.disabled = true;
      try {
        await ui.request('/avatar/custom/' + info.id, ui.jsonOptions({name}));
        close();
        ui.message(info.saved ? 'Nome atualizado.' : name + ' salvo! Escolha-o em Skin do assistente e clique em Salvar preferências.');
        onDone?.(info.id);
      } catch (error) {save.disabled = false; ui.message(error.message, true);}
    };
    discard.onclick = async () => {
      if (!info.saved) {try {await ui.request('/avatar/custom/' + info.id, {method:'DELETE'});} catch (_) {}}
      close();
      onDone?.(null);
    };
    input.addEventListener('keydown', event => {if (event.key === 'Enter') save.click();});
    dialog.addEventListener('cancel', event => {event.preventDefault(); discard.click();});
  }

  // Escolher o arquivo, enviar como rascunho e abrir o provador.
  function importFile(ui, onDone) {
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = '.glb';
    picker.onchange = async () => {
      const file = picker.files[0];
      if (!file) return;
      if (file.size > 30 * 1024 * 1024) {ui.message('O modelo passa de 30 MB. Escolha outro ou reduza as texturas.', true); return;}
      ui.message('Carregando ' + file.name + '…');
      try {
        const form = new FormData();
        form.append('file', file);
        const added = await ui.request('/avatar/upload', {method:'POST', body:form});
        open(ui, {...added, saved:false}, onDone);
      } catch (error) {ui.message(error.message, true);}
    };
    picker.click();
  }

  window.SkyFitting = {open, importFile, SEARCH};
})();
