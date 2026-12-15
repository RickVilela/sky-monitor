(() => {
  const $ = id => document.getElementById(id);
  const labels = {claude:'Claude',chatgpt:'ChatGPT',codex:'Codex',whatsapp:'WhatsApp Web',gmail:'Gmail',discord:'Discord',telegram:'Telegram',foco:'Pomodoro'};
  const states = {ready:'Pronto',working:'Trabalhando',attention:'Precisa de você',idle:'Disponível'};
  let ui, data, draft, profiles = [], polling = false, busy = false, voice = false, speaking = false;
  let clockOffset = 0, testReaction;
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  function visible(id) {
    return data ? data.preferences[id === 'assistant' ? 'robot' : 'graph'] : id === 'assistant';
  }

  function readTime() {
    if (!data) return;
    const timer = data.timer;
    const duration = timer.phase === 'idle' ? data.preferences.focusMinutes*60000 :
      timer.phase === 'paused' ? timer.remaining : Math.max(0,timer.deadline-Date.now()-clockOffset);
    const seconds = Math.ceil(duration/1000);
    $('focus-time').textContent = Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
  }

  function paintAvatar(avatar, skin) {
    avatar.dataset.skin = skin;
    avatar.style.backgroundImage = 'url("'+(skin.startsWith('custom-') ? '/assets/brand/icone.svg' : '/assets/models/'+skin+'.png')+'")';
    if (avatar.id === 'studio-robot-face') {
      const mood = speaking ? 'speaking' : data && data.alerts.length ? 'attention' :
        data && data.timer.phase === 'focus' ? 'focus' : data && data.timer.phase === 'break' ? 'ready' : 'idle';
      window.SkyAvatar3D?.show($('studio-avatar'),{
        skin,mood,enabled:draft?.avatar3d,interactive:true,music:data?.music,
        reaction:testReaction?.until > Date.now() ? testReaction : null,
      });
    }
  }

  function renderLive() {
    const timer = data.timer;
    const names = {idle:'Pomodoro',focus:'Foco',break:'Pausa',paused:'Pausado'};
    $('focus-phase').textContent = names[timer.phase]+(timer.cycles ? ' · '+timer.cycles+' concluído(s)' : '');
    const actions = $('focus-actions');
    if (actions.dataset.phase !== timer.phase) {
      actions.dataset.phase = timer.phase;
      const controls = [];
      if (timer.phase === 'idle') controls.push(ui.button('Começar foco',() => action('focus'),'primary'),ui.button('Começar pausa',() => action('break'),'quiet'));
      else {
        controls.push(timer.phase === 'paused'
          ? ui.button('Retomar',() => action('resume'),'primary')
          : ui.button('Pausar',() => action('pause'),'quiet'));
        controls.push(ui.button('Encerrar',() => action('stop'),'quiet'));
      }
      actions.replaceChildren(...controls);
    }
    const sourceRows = [];
    for (const name of ['claude','chatgpt','codex','whatsapp']) {
      const source = data.sources[name];
      const row = ui.create('div','assistant-source');
      let label = source ? states[source.status] : 'Sem conexão';
      if (name === 'whatsapp' && source) label = source.count+' não lida(s)'+(data.quiet ? ' · silenciado' : '');
      row.append(ui.create('strong','',labels[name]),ui.create('span','',label));
      row.dataset.state = source ? source.status : '';
      sourceRows.push(row);
    }
    $('assistant-sources').replaceChildren(...sourceRows);
    const recent = data.recent.slice(0,5).map(item => ui.create('li','',
      new Date(item.at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})+' · '+
      labels[item.source]+' · '+(item.source === 'whatsapp' ? 'Novas conversas' : states[item.status])));
    $('assistant-recent').replaceChildren(...(recent.length ? recent : [ui.create('li','hint','Nenhum aviso recente.')]));
    const warning = data.alerts.map(key=>key.toUpperCase()+' '+Math.round(data.latest[key])+'°C');
    $('assistant-message').textContent = warning.length ? 'Temperatura alta · '+warning.join(' e ') : 'Pronto para ajudar.';
    paintAvatar($('studio-robot-face'),draft ? draft.robotSkin : data.skin);
    readTime();
  }

  function apply(dataResult) {
    data = dataResult;
    clockOffset = data.now-Date.now();
    if (!draft) draft = {...data.preferences};
    renderLive();
  }

  async function refresh() {
    if (polling) return;
    polling = true;
    try {
      const needsInspector = !data;
      apply(await ui.request('/assistant/settings'));
      if (needsInspector && !$('assistant-panel').hidden) ui.renderInspector();
    } catch (_) {
      if (!$('assistant-panel').hidden) $('assistant-message').textContent = 'Aguardando o servidor local.';
    } finally {polling = false;}
  }

  async function open() {
    refresh();
    try {
      profiles = await ui.request('/profiles');
      if (!$('assistant-panel').hidden && data) ui.renderInspector();
    } catch (error) {
      if (!$('assistant-panel').hidden) ui.message(error.message,true);
    }
  }

  function answer(text) {
    const line = ui.create('p','assistant-answer',text);
    const chat = $('assistant-chat');
    chat.append(line);
    chat.scrollTop = chat.scrollHeight;
    if (voice) {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'pt-BR';
      utterance.onstart = () => {speaking = true; renderLive();};
      utterance.onend = utterance.onerror = () => {speaking = false; renderLive();};
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utterance);
    }
  }

  async function action(actionName, prompt) {
    if (busy) return;
    busy = true;
    $('assistant-send').disabled = true;
    try {
      const response = await ui.request('/assistant/command',{...ui.jsonOptions(actionName ? {action:actionName} : {text:prompt}),timeout:22000});
      apply(response.state);
      answer(response.answer);
    } catch (error) {ui.message(error.message,true);}
    finally {busy = false; $('assistant-send').disabled = false;}
  }

  function inspector() {
    if (!data || !draft) {
      const wait = ui.group();
      wait.append(ui.create('p','hint','Carregando preferências…'));
      return [wait];
    }
    const save = ui.group();
    const appearance = ui.group('Tela do gabinete');
    const night = ui.group('Modo noturno');
    const focus = ui.group('Pomodoro');
    const automation = ui.group('Perfis automáticos');
    const integrations = ui.group('Integrações');
    const model = ui.group('Conversa livre');
    const control = (key,caption,options) => ui.field(caption,draft[key],{id:'assistant-'+key,...options},value=>{draft[key]=value;});
    const toggle = (key,caption) => control(key,caption,{type:'checkbox'});
    const number = (key,caption,bounds) => control(key,caption,{type:'number',bounds});
    const profile = (key,caption) => control(key,caption,{choices:[['','Nenhum'],...profiles.map(p=>[p.id,p.name])]});
    appearance.append(toggle('robot','Mostrar assistente no painel'),
      toggle('graph','Mostrar histórico de temperatura'),
      toggle('alerts','Mostrar alertas térmicos'),ui.pair(number('cpuLimit','Alerta CPU (°C)',[40,110]),number('gpuLimit','Alerta GPU (°C)',[40,110])));
    const skin = ui.group('Skin do assistente');
    const actions = ['wave','spin','jump','dance','stretch','lookaround','nod','celebrate'];
    let nextAction = 0;
    skin.append(ui.button('Testar ação na prévia',() => {
      const now = Date.now();
      testReaction = {kind:actions[nextAction++ % actions.length],at:now,until:now+5000};
      paintAvatar($('studio-robot-face'),draft.robotSkin);
    },'quiet'));
    const skins = ui.create('div','assistant-skins');
    for (const [id,name] of data.skins) {
      const avatar = ui.create('span','robot-face');
      avatar.setAttribute('aria-hidden','true');
      avatar.append(ui.create('i'),ui.create('i'),ui.create('small'));
      paintAvatar(avatar,id);
      const option = ui.create('button','assistant-skin');
      option.type = 'button';
      option.dataset.skin = id;
      option.setAttribute('aria-pressed',String(draft.robotSkin === id));
      option.append(avatar,ui.create('span','',name));
      option.onclick = () => {
        draft.robotSkin = id;
        paintAvatar($('studio-robot-face'),id);
        for (const item of skins.children) item.setAttribute('aria-pressed',String(item === option));
      };
      skins.append(option);
    }
    skin.append(skins);
    // Personagem próprio: a pessoa envia um modelo .glb e ele vira mais uma skin.
    const upload = document.createElement('input');
    upload.type = 'file';
    upload.accept = '.glb';
    upload.hidden = true;
    upload.onchange = async () => {
      const file = upload.files[0];
      upload.value = '';
      if (!file) return;
      if (file.size > 30*1024*1024) {ui.message('O modelo passa de 30 MB. Reduza as texturas ou use outro modelo.',true); return;}
      ui.message('Enviando '+file.name+'…');
      try {
        const form = new FormData();
        form.append('file',file);
        const added = await ui.request('/avatar/upload',{method:'POST',body:form});
        const fresh = await ui.request('/assistant/settings');
        apply(fresh);
        draft.robotSkin = added.id;
        paintAvatar($('studio-robot-face'),added.id);
        ui.renderInspector();
        ui.message(added.animated
          ? added.name+' adicionado. Clique em Salvar preferências para usar no painel.'
          : added.name+' adicionado. Ele não tem animação própria, então fica mais parado. Clique em Salvar preferências para usar.');
      } catch (error) {ui.message(error.message,true);}
    };
    const own = ui.create('div','own-avatars');
    own.append(ui.create('p','hint','Tem um personagem 3D? Envie um arquivo .glb (até 30 MB). No Sketchfab, baixe como “glTF Binary”; no Blender, exporte como .glb; o Ready Player Me também gera .glb.'),
      ui.button('Enviar meu personagem (.glb)',() => upload.click(),'quiet','upload'),upload);
    for (const [id,name] of data.skins.filter(([id]) => id.startsWith('custom-'))) {
      own.append(ui.button('Remover “'+name+'”',async () => {
        if (!confirm('Remover o personagem “'+name+'” deste PC?')) return;
        try {
          await ui.request('/avatar/custom/'+id,{method:'DELETE'});
          const fresh = await ui.request('/assistant/settings');
          if (draft.robotSkin === id) draft.robotSkin = fresh.preferences.robotSkin;
          apply(fresh);
          paintAvatar($('studio-robot-face'),draft.robotSkin);
          ui.renderInspector();
          ui.message(name+' removido.');
        } catch (error) {ui.message(error.message,true);}
      },'quiet danger'));
    }
    skin.append(own);
    night.append(toggle('night','Ativar por horário'),ui.pair(control('nightStart','Início',{type:'time'}),control('nightEnd','Fim',{type:'time'})),
      control('nightDim','Escurecimento',{type:'range',bounds:[10,80]}));
    focus.append(ui.pair(number('focusMinutes','Foco (min)',[1,180]),number('breakMinutes','Pausa (min)',[1,60])),
      toggle('muteDuringFocus','Silenciar WhatsApp durante o foco'));
    automation.append(toggle('automation','Alternar perfis sozinho'),profile('gameProfile','Ao abrir um jogo'),
      control('gamePrograms','Executáveis separados por vírgula',{maxLength:240}),
      profile('musicProfile','Ao tocar áudio'),profile('restProfile','Quando o PC ficar ocioso'),
      number('idleMinutes','Tempo ocioso (min)',[1,180]));
    const goExtension = ui.button('Abrir aba Extensão',() => document.querySelector('nav [data-page=extension]').click(),'quiet');
    integrations.append(ui.create('p','hint','WhatsApp, Gmail, Discord, Telegram, Claude e ChatGPT chegam ao painel pela extensão do navegador.'),goExtension);
    model.append(control('model','Modelo local do Ollama',{maxLength:80}),
      ui.create('p','hint','Os comandos de foco, avisos e temperatura funcionam sem modelo.'));
    const store = ui.button('Salvar preferências',async () => {
      store.disabled = true;
      try {
        const result = await ui.request('/assistant/settings',ui.jsonOptions(draft));
        apply(result);
        draft = {...result.preferences};
        ui.message('Preferências do assistente salvas no PC.');
      } catch (error) {ui.message(error.message,true);}
      finally {store.disabled = false;}
    },'primary','check');
    save.append(store);
    return [save,skin,appearance,night,focus,automation,integrations,model];
  }

  function connect(helpers) {
    ui = helpers;
    const input = $('assistant-prompt');
    $('assistant-form').addEventListener('submit',event => {
      event.preventDefault();
      const prompt = input.value.trim();
      if (!prompt || busy) return;
      $('assistant-chat').append(ui.create('p','assistant-user',prompt));
      input.value = '';
      action(null,prompt);
    });
    if (Recognition) {
      const mic = $('assistant-mic');
      mic.hidden = false;
      const listener = new Recognition();
      listener.lang = 'pt-BR';
      listener.onresult = event => {
        input.value = event.results[0][0].transcript;
        input.focus();
      };
      listener.onend = () => {mic.disabled = false;};
      listener.onerror = () => ui.message('O ditado não está disponível agora. Você pode digitar a mensagem.',true);
      mic.onclick = () => {
        try {listener.start(); mic.disabled = true;}
        catch (_) {ui.message('O navegador não iniciou o ditado.',true);}
      };
    }
    if (window.speechSynthesis) {
      const control = $('assistant-voice');
      control.hidden = false;
      control.onclick = () => {
        voice = !voice;
        control.setAttribute('aria-pressed',String(voice));
        if (!voice) {
          window.speechSynthesis.cancel();
          speaking = false;
          if (data) renderLive();
        }
      };
    }
    setInterval(readTime,1000);
    window.addEventListener('sky-avatar-ready',() => {if (draft) paintAvatar($('studio-robot-face'),draft.robotSkin);});
    setInterval(() => {if (!$('assistant-panel').hidden) refresh();},2700);
  }

  window.SkyStudioAssistant = {connect,open,inspector,visible};
})();

