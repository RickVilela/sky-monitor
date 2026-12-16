(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const create = (tag, className, label) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (label !== undefined) element.textContent = label;
    return element;
  };
  const icons = {clock:'clock',cpu:'cpu',gpu:'gpu',ram:'ram',disk:'disk',audio:'audio',assistant:'robot',history:'history'};
  const pages = {
    setup:['Primeiros passos','Um checklist guiado: cada item se marca sozinho quando estiver funcionando.','Ajuda','flag'],
    edit:['Editor visual','Personalize o painel e acompanhe as alterações na prévia.','Propriedades','edit'],
    layouts:['Layouts','Escolha a composição do painel.','Layout selecionado','grid'],
    walls:['Wallpapers','Escolha o fundo e a abertura do painel.','Mídia do painel','image'],
    clock:['Relógio','Personalize o relógio e a data exibidos na tela.','Relógio e data','clock'],
    audio:['Áudio','Visualize o som reproduzido no Windows.','Visualizador musical','audio'],
    profiles:['Perfis','Guarde diferentes configurações para o painel.','Meus perfis','profile'],
    companion:['Personagem','Escolha a personalidade e o que o personagem acompanha no seu dia.','Ao vivo','robot'],
    assistant:['Assistente','Acompanhe sessões de foco, avisos e temperaturas.','Preferências do assistente','robot'],
    extension:['Extensão','Mensagens não lidas (WhatsApp, Gmail, Discord, Telegram) e avisos do Claude e do ChatGPT no painel.','Situação da extensão','puzzle'],
    device:['Dispositivo','Acompanhe a conexão com o celular ou tablet do painel.','Conexão local','phone'],
  };
  const choices = {
    clockType:[['digital','Digital'],['analog','Analógico']],
    clockStyle:[['shadow','Sombra'],['card','Cartão escuro'],['outline','Contorno'],['neon','Neon']],
    clockFont:[['manrope','Manrope'],['space','Space Grotesk'],['mono','IBM Plex Mono'],['serif','Fraunces']],
    clockFormat:[['24','24 horas'],['12','12 horas']],
    clockFace:[['marks','Traços'],['numbers','Números'],['roman','Romanos'],['clean','Sem marcas']],
    cardStyle:[['glass','Vidro'],['tech','Tecnológico'],['minimal','Minimalista']],
    mode:[['mixed','Telemetria e mídia'],['monitor','Somente telemetria'],['decor','Somente mídia'],['alternate','Alternar']],
    mediaFit:[['cover','Preencher'],['contain','Mostrar inteiro']],
    bootFit:[['contain','Mostrar inteiro'],['cover','Preencher']],
    bootDuration:[['full','Vídeo inteiro'],['fixed','Duração definida']],
    bootEffect:[['fade','Dissolver'],['rise','Subida suave da marca'],['none','Instantânea']],
    audioStyle:[['bars','Barras'],['circle','Circular'],['wave','Ondas'],['particles','Partículas']],
    presentation:[['ring','Anel'],['bar','Barra'],['number','Número']],
  };
  const captions = {
    color:'Cor de destaque', mode:'Modo', opacity:'Opacidade dos cartões', scale:'Escala do painel',
    seconds:'Intervalo (segundos)', dim:'Escurecimento', cardStyle:'Estilo dos cartões',
    clockType:'Tipo', clockStyle:'Estilo', clockFont:'Fonte', clockFormat:'Formato',
    clockFace:'Mostrador', clockColor:'Cor', clockSize:'Tamanho', clockOpacity:'Opacidade do cartão',
    clockSeconds:'Exibir segundos', clockDate:'Exibir data', mediaFit:'Enquadramento do fundo',
    bootFit:'Enquadramento da abertura', bootEffect:'Transição', bootDuration:'Reprodução do vídeo',
    bootSeconds:'Duração fixa e imagens (segundos)', audioEnabled:'Ativar visualizador',
    audioStyle:'Espectro', audioColor:'Cor do espectro', audioGain:'Sensibilidade',
    audioOpacity:'Opacidade', displayShift:'Deslocamento contra retenção',
  };
  const numeric = {
    opacity:[0,100], scale:[65,110], dim:[0,85], seconds:[5,300], clockSize:[70,130],
    clockOpacity:[0,100], bootSeconds:[1,30], audioGain:[25,250], audioOpacity:[0,100],
  };
  const pageMode = () => page === 'edit' && guides;
  const initialPage = new URLSearchParams(location.search).get('page');
  let config, selected = 'clock', page = Object.hasOwn(pages,initialPage) ? initialPage : 'edit', editTab = 'layers', guides = true;
  let ready = false, dirty = false, saving = false, editIndex = 0, timeOffset = 0, bootPreviewAction;
  let library = [], wallFilter = 'all', wallTarget = 'background', selectedWall = '', profiles = [], selectedProfile = '';
  let studioStatus, noticeTimer, frameRequest, audioState = 'starting', audioActive = false, telemetryState;
  let statusPending = false, automaticPreview;
  // Orientação editada na prévia: cada uma tem o próprio layout (layout / layoutLandscape).
  let orientation = 'portrait';
  const layoutKey = () => orientation === 'landscape' ? 'layoutLandscape' : 'layout';
  const boxOf = id => Sky.place(config, id, orientation === 'landscape');
  let legacyThemes = {};
  try {legacyThemes = JSON.parse(localStorage.skyThemes || '{}') || {};} catch (_) {}

  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('aria-hidden','true');
    const use = document.createElementNS(svg.namespaceURI,'use');
    use.setAttribute('href','#i-'+name);
    svg.append(use);
    return svg;
  }

  function button(label, action, visual = '', symbol) {
    const element = create('button','button '+visual);
    element.type = 'button';
    if (symbol) element.append(icon(symbol));
    element.append(document.createTextNode(label));
    element.addEventListener('click', action);
    return element;
  }

  function message(label, error = false) {
    const notice = $('notice');
    notice.textContent = label;
    notice.dataset.error = String(error);
    notice.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {notice.hidden = true;}, 4600);
  }

  async function request(url, options = {}) {
    const controller = new AbortController();
    const {timeout = options.body instanceof FormData ? 150000 : 6500, ...fetchOptions} = options;
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(url, {cache:'no-store', signal:controller.signal, ...fetchOptions});
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const error = new Error(data.error || 'Falha de comunicação ('+response.status+').');
        error.code = response.status;
        error.current = data.current;
        throw error;
      }
      return data;
    } catch (error) {
      if (error.name === 'AbortError') throw Error('O servidor demorou a responder.');
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  const jsonOptions = value => ({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)});
  const send = value => $('preview').contentWindow.postMessage(value, location.origin);

  function syncState() {
    const node = $('save-state');
    let state = '';
    let text = 'Conectando';
    if (saving) {state = 'wait'; text = 'Aplicando…';}
    else if (dirty) {state = 'wait'; text = 'Alterações pendentes';}
    else if (ready) {state = 'ok'; text = 'Salvo no PC';}
    else if (studioStatus === null) {state = 'error'; text = 'Servidor indisponível';}
    node.dataset.state = state;
    node.lastElementChild.textContent = text;
    $('save').disabled = !ready || saving;
    if (config) $('current-profile').textContent = config.themeName || 'Sem nome';
  }

  function preview(bootAction) {
    if (bootAction) bootPreviewAction = bootAction;
    if (!ready || frameRequest) return;
    frameRequest = requestAnimationFrame(() => {
      frameRequest = null;
      let displayConfig = config;
      if (page === 'device' && automaticPreview) displayConfig = automaticPreview;
      if (page === 'walls' && selectedWall) {
        displayConfig = {...config,[wallTarget]:selectedWall};
        if (wallTarget === 'background' && ['monitor','alternate'].includes(config.mode)) displayConfig.mode = 'mixed';
      }
      send({type:'sky-preview',config:displayConfig,edit:pageMode(),selected,timeOffset,bootAction:bootPreviewAction,orientation});
      bootPreviewAction = undefined;
    });
  }

  function edited() {
    dirty = true;
    editIndex++;
    syncState();
    preview();
  }

  function setPage(name) {
    if (!pages[name]) return;
    if (page === 'walls' && name !== page && selectedWall) {
      selectedWall = '';
      preview('stop');
    }
    page = name;
    const [title, description, inspector, symbol] = pages[page];
    $('location-label').textContent = $('page-title').textContent = title;
    $('page-detail').textContent = description;
    $('inspector-title').textContent = inspector;
    $('inspector-icon').replaceChildren(icon(symbol));
    document.querySelector('.work-grid').classList.toggle('catalog-page', ['layouts','walls','assistant','extension','setup','companion'].includes(name));
    for (const link of document.querySelectorAll('nav [data-page]')) {
      if (link.dataset.page === page) link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    }
    $('layout-panel').hidden = page !== 'layouts';
    $('wall-panel').hidden = page !== 'walls';
    $('assistant-panel').hidden = page !== 'assistant';
    $('extension-panel').hidden = page !== 'extension';
    $('setup-panel').hidden = page !== 'setup';
    $('companion-panel').hidden = page !== 'companion';
    SkyCompanionStudio.watch(page === 'companion');
    SkySetup.watch(page === 'setup');
    SkyExtension.watch(page === 'extension');
    $('edit-toggle').setAttribute('aria-pressed',String(pageMode()));
    $('view-toggle').setAttribute('aria-pressed',String(!pageMode()));
    if (ready) {
      if (page === 'layouts') drawGallery();
      if (page === 'walls') {drawLibrary(); refreshLibrary();}
      if (page === 'profiles') refreshProfiles();
      if (page === 'assistant') SkyStudioAssistant.open();
      if (page === 'device') checkDevice();
    }
    renderInspector();
    preview();
  }

  function group(title, hint) {
    const container = create('section','inspector-group');
    if (title) {
      const heading = create('div','group-heading');
      heading.append(create('h3','',title));
      if (hint) heading.append(create('small','',hint));
      container.append(heading);
    }
    return container;
  }

  function pair(...elements) {
    const row = create('div','fields-pair');
    row.append(...elements);
    return row;
  }

  function field(label, value, options, onUpdate) {
    const type = options.type || 'text';
    const isToggle = type === 'checkbox';
    const wrapper = create('label',isToggle ? 'toggle' : 'field');
    const caption = create('span',isToggle ? '' : 'field-caption',label);
    const input = create(options.choices ? 'select' : 'input');
    if (options.id) input.id = options.id;
    if (options.choices) {
      for (const [item, name] of options.choices) input.append(new Option(name,item));
    } else input.type = type;
    if (options.bounds) [input.min,input.max] = options.bounds;
    if (options.step) input.step = options.step;
    if (options.maxLength) input.maxLength = options.maxLength;
    if (isToggle) input.checked = value;
    else input.value = value;
    let output;
    if (type === 'range') {
      output = create('output','',value+'%');
      caption.append(output);
    }
    input.addEventListener(options.choices || isToggle || type === 'number' ? 'change' : 'input', () => {
      let updated = isToggle ? input.checked : input.value;
      if (options.bounds) {
        if (input.value === '' || !Number.isFinite(input.valueAsNumber)) {
          input.value = value;
          return;
        }
        updated = Sky.clamp(input.valueAsNumber,...options.bounds);
        input.value = updated;
      }
      if (output) output.textContent = updated+'%';
      value = updated;
      onUpdate(updated);
    });
    wrapper.append(caption,input);
    return wrapper;
  }

  function setting(key, rerender = false) {
    let type = typeof config[key] === 'boolean' ? 'checkbox' : 'text';
    if (key.toLowerCase().endsWith('color')) type = 'color';
    if (numeric[key]) type = key === 'seconds' || key === 'bootSeconds' ? 'number' : 'range';
    return field(captions[key], config[key], {id:key,type,choices:choices[key],bounds:numeric[key]}, value => {
      config[key] = value;
      edited();
      if (rerender) renderInspector(key);
    });
  }

  function geometryFields() {
    const wrap = group('Posição e tamanho','% da tela');
    const fields = create('div','geometry-fields');
    const box = boxOf(selected);
    for (const [key, label, min] of [['x','X',0],['y','Y',0],['w','Larg.',12],['h','Alt.',5]]) {
      fields.append(field(label, box[key], {id:'geo-'+key,type:'number',bounds:[min,100],step:'.01'}, value => {
        const old = boxOf(selected);
        const target = layoutKey();
        config[target] = {...config[target], [selected]:Sky.fit({...old, [key]:value})};
        if (target === 'layout') config.preset = 'custom';
        edited();
        fillGeometry();
      }));
    }
    const actions = create('div','actions-row');
    actions.append(button('Restaurar elemento', () => {
      const target = layoutKey();
      config[target] = {...config[target]};
      delete config[target][selected];
      if (target === 'layout') {
        const legacy = {clock:'clockBlock',cpu:'cpuBlock',gpu:'gpuBlock',ram:'memoryBlock',disk:'memoryBlock'};
        delete config.positions[legacy[selected]];
        config.preset = 'custom';
      }
      edited();
      fillGeometry();
    }, 'quiet', 'back'));
    wrap.append(fields,actions);
    return wrap;
  }

  function fillGeometry() {
    const box = boxOf(selected);
    for (const [key,value] of Object.entries(box)) {
      const input = $('geo-'+key);
      if (input) input.value = value;
    }
  }

  function editInspector() {
    const summary = group();
    const tabs = create('div','editor-tabs');
    for (const [id, name] of [['layers','Elementos'],['screen','Exibição']]) {
      const tab = create('button','',name);
      tab.type = 'button';
      tab.setAttribute('aria-pressed',String(editTab === id));
      tab.onclick = () => {editTab = id; renderInspector();};
      tabs.append(tab);
    }
    summary.append(tabs);
    if (editTab === 'screen') {
      const screen = group('Exibição');
      screen.append(setting('mode',true));
      if (config.mode === 'alternate') screen.append(setting('seconds'));
      screen.append(setting('scale'),setting('displayShift'));
      const visual = group('Aparência geral');
      visual.append(pair(setting('color'),setting('cardStyle')),setting('opacity'),setting('dim'));
      const reset = group('Posições');
      reset.append(button(orientation === 'landscape' ? 'Restaurar posições da tela deitada' : 'Restaurar todas as posições', () => {
        if (orientation === 'landscape') config.layoutLandscape = {};
        else {config.layout = {}; config.positions = {}; config.preset = 'custom';}
        edited();
        message('Posições padrão restauradas na prévia.');
      },'quiet','back'));
      return [summary,screen,visual,reset];
    }

    const elements = group('Camadas');
    const list = create('div','element-list');
    for (const id of Sky.ids) {
      const row = create('button','layer-option');
      row.type = 'button';
      row.dataset.element = id;
      row.setAttribute('aria-pressed',String(id === selected));
      let visible = true;
      if (id === 'audio') visible = config.audioEnabled;
      else if (id === 'assistant' || id === 'history') visible = SkyStudioAssistant.visible(id);
      else if (id !== 'clock') visible = Sky.indicator(config,id).visible;
      row.append(icon(icons[id]),create('span','',Sky.labels[id]),
        create('span','layer-state',visible ? (id === selected ? 'Selecionado' : '') : 'Oculto'));
      row.onclick = () => chooseLayer(id);
      list.append(row);
    }
    elements.append(list);
    const styles = group(Sky.labels[selected]);
    if (selected === 'clock') {
      styles.append(pair(setting('clockType',true),setting('clockStyle')));
      styles.append(button('Personalizar relógio',() => setPage('clock'),'quiet','clock'));
    } else if (selected === 'audio') {
      styles.append(setting('audioEnabled',true),setting('audioStyle'));
      styles.append(button('Configurar áudio',() => setPage('audio'),'quiet','audio'));
    } else if (selected === 'assistant' || selected === 'history') {
      styles.append(button('Configurar Assistente',() => setPage('assistant'),'quiet','robot'));
    } else {
      const id = selected;
      const current = Sky.indicator(config,id);
      const nested = (key,label,options) => field(label,current[key],{id:'indicator-'+key,...options},value => {
        config.indicators = {...config.indicators,[id]:{...config.indicators[id],[key]:value}};
        edited();
        if (key === 'visible') renderInspector('indicator-visible');
      });
      styles.append(
        nested('visible','Exibir indicador',{type:'checkbox'}),
        nested('label','Rótulo',{maxLength:32}),
        pair(nested('color','Cor principal',{type:'color'}),nested('secondaryColor','Cor secundária',{type:'color'})),
        pair(nested('style','Cartão',{choices:[...choices.cardStyle,['solid','Sólido']]}),nested('presentation','Formato',{choices:choices.presentation})),
        nested('opacity','Opacidade',{type:'range',bounds:[0,100]}),
        nested('showPrimary',id === 'cpu' || id === 'gpu' ? 'Exibir temperatura' : 'Exibir leitura principal',{type:'checkbox'}),
        nested('showSecondary',id === 'cpu' || id === 'gpu' ? 'Exibir utilização' : 'Exibir leitura secundária',{type:'checkbox'}),
      );
      if (id === 'cpu' || id === 'gpu') styles.append(nested('showModel','Exibir modelo',{type:'checkbox'}));
      if (id === 'disk') styles.append(driveChooser(current));
    }
    return [summary,elements,geometryFields(),styles];
  }

  // Escolha dos discos: com mais de um marcado, o cartão alterna entre eles.
  function driveChooser(current) {
    const box = create('div','drive-chooser');
    box.append(create('strong','','Discos mostrados'),
      create('small','','Marque mais de um e o cartão alterna entre eles a cada 6 segundos.'));
    const list = create('div','drive-list','Procurando discos…');
    box.append(list);
    fetch('/studio/disks').then(r => r.json()).then(disks => {
      list.textContent = '';
      const chosen = current.drives?.length ? current.drives : disks.filter(d => d.system).map(d => d.name);
      for (const disk of disks) {
        const row = create('label','drive-row');
        const check = create('input');
        check.type = 'checkbox';
        check.checked = chosen.includes(disk.name);
        check.onchange = () => {
          const marked = [...list.querySelectorAll('input')].filter(i => i.checked).map(i => i.dataset.name);
          config.indicators = {...config.indicators,disk:{...config.indicators.disk,drives:marked}};
          edited();
        };
        check.dataset.name = disk.name;
        row.append(check,create('span','',disk.name+(disk.system ? ' (sistema)' : '')),
          create('small','',disk.total+' GB · '+Math.round(disk.percent)+'% usado'));
        list.append(row);
      }
      if (!disks.length) list.textContent = 'Nenhum disco encontrado.';
    }).catch(() => {list.textContent = 'Não foi possível listar os discos.';});
    return box;
  }

  function chooseLayer(id) {
    if (!Sky.ids.includes(id) || selected === id) return;
    selected = id;
    renderInspector();
    send({type:'sky-select',id,edit:pageMode()});
  }

  function clockInspector() {
    const look = group('Mostrador');
    look.append(setting('clockType',true),pair(setting('clockStyle'),setting('clockFont')),
      setting(config.clockType === 'digital' ? 'clockFormat' : 'clockFace'),
      setting('clockSize'),setting('clockColor'),setting('clockOpacity'));
    const date = group('Hora e data');
    date.append(setting('clockSeconds'),setting('clockDate'));
    const position = group();
    position.append(button('Ajustar posição e tamanho',() => {selected = 'clock'; editTab = 'layers'; setPage('edit');},'quiet','edit'));
    return [look,date,position];
  }

  function statusLine(id) {
    const line = create('p','status-line');
    line.id = id;
    line.append(create('i','status-dot'),create('span'));
    return line;
  }

  function audioSummary() {
    const state = $('audio-status');
    if (!state) return;
    let text = 'Ative para visualizar o áudio do Windows.', color = '';
    if (config.audioEnabled) {
      const names = {starting:'Conectando ao WASAPI Loopback',unavailable:'Saída de áudio indisponível',
        dependency:'Suporte WASAPI ausente no PC',unsupported:'Disponível no Windows',
        ready:audioActive ? 'Capturando a reprodução do Windows' : 'Conectado · aguardando áudio'};
      text = names[audioState] || names.starting;
      color = audioState === 'ready' ? 'ok' : 'wait';
    }
    state.firstElementChild.dataset.state = color;
    state.lastElementChild.textContent = text;
  }

  function audioInspector() {
    const settings = group('WASAPI Loopback');
    settings.append(setting('audioEnabled',true),statusLine('audio-status'));
    const style = group('Espectro');
    style.append(setting('audioStyle'),setting('audioColor'),setting('audioGain'),setting('audioOpacity'));
    const position = group();
    position.append(button('Ajustar posição e tamanho',() => {selected = 'audio'; editTab = 'layers'; setPage('edit');},'quiet','edit'));
    return [settings,style,position];
  }


  function drawGallery() {
    const tiles = Sky.gallery.map(preset => {
      const tile = create('button','preset-tile');
      tile.type = 'button';
      tile.dataset.preset = preset.name;
      tile.setAttribute('aria-pressed',String(config.preset === preset.name));
      const image = preset.wall === 'black' ? '' : 'url(/assets/posters/'+preset.wall+'.webp)';
      const thumb = create('div','miniature');
      thumb.setAttribute('aria-hidden','true');
      thumb.style.backgroundImage = image;
      const little = create('div','mini-stage');
      little.style.backgroundImage = image;
      little.style.setProperty('--tint',preset.color);
      for (const [id, box] of Object.entries(preset.layout)) {
        if (id === 'audio' && preset.name !== 'Cyberpunk') continue;
        if (id === 'assistant' || id === 'history') continue;
        const marker = create('span','mini-layer'+(id === 'clock' ? ' mini-clock' : ''),
          id === 'clock' ? (preset.clockType === 'analog' ? '' : '21:48') : id === 'audio' ? '≋' : id.toUpperCase());
        if (id === 'clock' && preset.clockType === 'analog') marker.append(create('span','mini-analog','◷'));
        for (const [key,val] of Object.entries({left:box.x, top:box.y, width:box.w, height:box.h})) marker.style[key] = val+'%';
        little.append(marker);
      }
      const label = create('span','tile-info');
      label.append(create('strong','',preset.name),create('small','',preset.detail));
      thumb.append(little);
      tile.append(thumb,label);
      tile.onclick = () => {
        config = {...config, preset:preset.name, color:preset.color, dim:preset.dim,
          opacity:preset.opacity, clockStyle:preset.clockStyle, clockType:preset.clockType || 'digital',
          cardStyle:preset.cardStyle, layout:structuredClone(preset.layout), positions:{}};
        edited();
        drawGallery();
        renderInspector();
        $('presets').querySelector('[aria-pressed=true]').focus();
      };
      return tile;
    });
    $('presets').replaceChildren(...tiles);
  }

  function layoutsInspector() {
    const layout = group('Composição');
    const preset = Sky.gallery.find(item => item.name === config.preset);
    layout.append(create('p','status-line',preset ? preset.name : 'Personalizado'));
    const appearance = group('Aparência geral');
    appearance.append(pair(setting('color'),setting('cardStyle')),setting('opacity'),setting('dim'));
    const next = group();
    next.append(button('Editar elementos',() => setPage('edit'),'quiet','edit'));
    return [layout,appearance,next];
  }

  async function refreshLibrary() {
    try {
      library = await request('/library');
      if (page === 'walls') {drawLibrary(); renderInspector();}
    } catch (error) {message(error.message,true);}
  }

  function highlightWallpaper() {
    for (const tile of $('library').querySelectorAll('.wall-tile')) {
      tile.setAttribute('aria-pressed',String(tile.dataset.url === selectedWall));
    }
  }

  function auditionWallpaper(url) {
    selectedWall = url;
    highlightWallpaper();
    renderInspector();
    preview(url && wallTarget === 'startup' ? 'play' : 'stop');
  }

  function drawLibrary() {
    const filtered = library.filter(item => wallFilter === 'all' || (wallFilter === 'image') === (item.kind === 'image'));
    const tiles = filtered.map(item => {
      const card = create('button','wall-tile');
      card.type = 'button';
      card.dataset.url = item.url;
      card.setAttribute('aria-pressed',String(item.url === selectedWall));
      card.title = item.name;
      const shot = create('span','wall-shot');
      if (item.poster || item.kind !== 'video') {
        const picture = create('img');
        picture.src = item.poster || item.url;
        picture.alt = '';
        picture.loading = 'lazy';
        shot.append(picture);
      } else {
        const movie = create('video');
        movie.preload = 'metadata';
        movie.muted = true;
        movie.playsInline = true;
        movie.src = item.url+'#t=0.15';
        movie.setAttribute('aria-hidden','true');
        shot.append(movie);
      }
      shot.append(create('span','',item.kind === 'image' ? 'Estático' : 'Animado'));
      const label = create('span','tile-info');
      label.append(create('strong','',item.name));
      card.append(shot,label);
      card.onclick = () => auditionWallpaper(item.url);
      return card;
    });
    $('library').replaceChildren(...(tiles.length ? tiles : [create('p','hint','Nenhum arquivo neste filtro.')]));
  }

  function mediaCard(key) {
    const source = config[key];
    const item = library.find(wall => wall.url === source);
    const card = create('div','preview-card-media');
    if (item && (item.poster || item.kind !== 'video')) card.style.backgroundImage = 'url("'+(item.poster || item.url)+'")';
    const fileName = source ? source.split('/').pop() : (key === 'startup' ? 'Abertura padrão do Sky Monitor' : 'Sem wallpaper');
    card.append(create('span','',item ? item.name : fileName));
    return card;
  }

  function wallsInspector() {
    const tabs = create('div','editor-tabs');
    for (const [id,name] of [['background','Fundo'],['startup','Abertura']]) {
      const tab = create('button','',name);
      tab.type = 'button';
      tab.setAttribute('aria-pressed',String(wallTarget === id));
      tab.onclick = () => {
        if (wallTarget === id) return;
        wallTarget = id;
        auditionWallpaper('');
      };
      tabs.append(tab);
    }
    const target = group('Arquivo configurado');
    target.append(tabs,mediaCard(wallTarget));
    const actions = create('div','actions-row');
    const chosen = library.find(w => w.url === selectedWall);
    if (chosen) {
      target.append(create('p','hint','Em prévia · '+chosen.name));
      actions.append(button(wallTarget === 'background' ? 'Usar como fundo' : 'Usar na abertura', () => {
        const changed = config[wallTarget] !== chosen.url;
        config[wallTarget] = chosen.url;
        selectedWall = '';
        highlightWallpaper();
        renderInspector();
        if (changed) edited();
        else preview();
      },'primary','check'),button('Cancelar prévia',() => auditionWallpaper(''),'quiet'));
    } else if (config[wallTarget]) {
      actions.append(button('Remover', () => {
        config[wallTarget] = '';
        edited();
        renderInspector();
      },'quiet'));
    }
    if (actions.childElementCount) target.append(actions);
    const settings = group(wallTarget === 'background' ? 'Plano de fundo' : 'Animação de abertura');
    if (wallTarget === 'background') settings.append(setting('mediaFit'),setting('dim'));
    else settings.append(setting('bootFit'),setting('bootDuration'),setting('bootEffect'),setting('bootSeconds'));
    return [target,settings];
  }

  async function upload(file) {
    if (!file) return;
    if (file.size > 100*1024*1024) {message('O arquivo excede 100 MB.',true); return;}
    const form = new FormData();
    form.append('file',file);
    $('media-file').disabled = true;
    message('Importando para a biblioteca…');
    try {
      const item = await request('/upload',{method:'POST',body:form});
      if (page === 'walls') {
        wallFilter = 'all';
        selectedWall = item.url;
        filterButtons();
        preview(wallTarget === 'startup' ? 'play' : 'stop');
      }
      await refreshLibrary();
      message('Arquivo importado para a biblioteca.');
    } catch (error) {message(error.message,true);}
    finally {$('media-file').disabled = false; $('media-file').value = '';}
  }

  async function refreshProfiles() {
    try {
      profiles = await request('/profiles');
      if (page === 'profiles') renderInspector();
    } catch (error) {message(error.message,true);}
  }

  function profilesInspector() {
    const saveGroup = group('Guardar configuração');
    saveGroup.append(field('Nome do perfil',config.themeName,{id:'themeName',maxLength:64},value => {
      config.themeName = value; edited();
    }));
    saveGroup.append(button('Guardar perfil',async () => {
      try {
        const stored = await request('/profiles',jsonOptions({name:config.themeName,config}));
        selectedProfile = stored.id;
        await refreshProfiles();
        message('Perfil guardado no PC.');
      } catch (error) {message(error.message,true);}
    },'primary','profile'));
    const list = group('Perfis guardados');
    if (profiles.length) {
      if (!profiles.some(p => p.id === selectedProfile)) selectedProfile = profiles[0].id;
      const items = profiles.map(item => [item.id,item.name]);
      list.append(field('Perfil',selectedProfile,{id:'profiles',choices:items},value => {selectedProfile = value;}));
      const actions = create('div','actions-row');
      actions.append(button('Carregar na prévia',() => {
        const item = profiles.find(p => p.id === selectedProfile);
        if (!item) return;
        const snapshot = structuredClone(item.config);
        if (item.imported) {delete snapshot.background; delete snapshot.startup;}
        config = {...config,...snapshot};
        edited();
        renderInspector();
        message('Perfil carregado na prévia.');
      },'quiet'),button('Excluir perfil', async () => {
        const item = profiles.find(p => p.id === selectedProfile);
        if (!item || !window.confirm('Excluir o perfil “'+item.name+'”?')) return;
        try {
          profiles = await request('/profiles/'+item.id,{method:'DELETE'});
          renderInspector();
          message('Perfil excluído.');
        } catch (error) {message(error.message,true);}
      },'quiet danger'));
      list.append(actions);
    } else list.append(create('p','hint','Nenhum perfil guardado.'));
    if (Object.keys(legacyThemes).length) {
      list.append(button('Importar temas antigos',async () => {
        try {
          for (const [name,data] of Object.entries(legacyThemes)) {
            await request('/profiles',jsonOptions({name,config:data,imported:true}));
          }
          legacyThemes = {};
          await refreshProfiles();
          message('Temas antigos importados deste navegador.');
        } catch (error) {message(error.message,true);}
      },'quiet','upload'));
    }
    return [saveGroup,list];
  }

  function renderDeviceStatus() {
    if (!studioStatus) {
      $('device-dot').dataset.state = 'wait';
      $('device-short').textContent = 'Aguardando conexão';
      return;
    }
    const count = studioStatus.displays.filter(item => item.synced).length;
    const text = count ? 'Sincronizado' : studioStatus.displays.length ? 'Sincronizando' : 'Aguardando conexão';
    $('device-short').textContent = text;
    $('device-dot').dataset.state = count ? 'ok' : studioStatus.displays.length ? 'wait' : '';
    const state = $('device-status');
    if (state) {
      state.firstElementChild.dataset.state = $('device-dot').dataset.state;
      state.lastElementChild.textContent = count === 1 ? '1 tela confirmou a configuração aplicada' :
        count ? count+' telas confirmaram a configuração aplicada' : text;
    }
    const sensor = $('telemetry-status');
    if (sensor) {
      sensor.firstElementChild.dataset.state = telemetryState && telemetryState.lhm ? 'ok' : 'wait';
      sensor.lastElementChild.textContent = telemetryState && telemetryState.lhm ? 'LibreHardwareMonitor conectado' :
        telemetryState && telemetryState.online ? 'Telemetria local · aguardando LibreHardwareMonitor' : 'Aguardando telemetria do PC';
    }
    const version = $('panel-version-status');
    if (version) {
      const screens = studioStatus.displays;
      const current = screens.length > 0 && screens.every(display => display.upToDate);
      version.firstElementChild.dataset.state = current ? 'ok' : screens.length ? 'wait' : '';
      version.lastElementChild.textContent = current ? 'Painel com atualização automática' :
        screens.length ? 'Recarregue a versão anterior uma vez para ativar a atualização automática.' : 'Aguardando a versão do painel.';
    }
    const automatic = $('automatic-profile-status');
    if (automatic) {
      automatic.firstElementChild.dataset.state = studioStatus.automatic ? 'ok' : '';
      automatic.lastElementChild.textContent = studioStatus.automatic
        ? 'Perfil automático · '+studioStatus.automatic.name+' ('+studioStatus.automatic.reason+')'
        : 'Perfil padrão ativo';
    }
  }

  function deviceInspector() {
    const connection = group('Celular do painel');
    connection.append(statusLine('device-status'),statusLine('panel-version-status'),statusLine('automatic-profile-status'));
    connection.append(create('p','hint','Abra este endereço como Start URL no Fully Kiosk Browser, na mesma rede do PC.'));
    if (studioStatus && studioStatus.urls.length) {
      const box = create('div','connection-url');
      for (const url of studioStatus.urls) {
        const link = create('a','url-field',url);
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener';
        box.append(link);
      }
      box.append(button('Copiar endereço principal',async () => {
        try {await navigator.clipboard.writeText(studioStatus.urls[0]); message('Endereço copiado.');}
        catch (_) {message('Selecione e copie o endereço exibido acima.',true);}
      },'quiet'));
      connection.append(box);
    }
    const source = group('Telemetria');
    source.append(statusLine('telemetry-status'));
    return [connection,source];
  }

  function renderInspector(focusId) {
    if (!ready) {
      $('inspector-content').replaceChildren(create('section','inspector-group hint','Carregando configurações…'));
      return;
    }
    const factory = {edit:editInspector,layouts:layoutsInspector,walls:wallsInspector,clock:clockInspector,
      audio:audioInspector,profiles:profilesInspector,extension:() => SkyExtension.inspector(),setup:() => SkySetup.inspector(),companion:() => SkyCompanionStudio.inspector(),assistant:SkyStudioAssistant.inspector,device:deviceInspector}[page];
    $('inspector-content').replaceChildren(...factory());
    if (focusId && $(focusId)) $(focusId).focus({preventScroll:true});
    audioSummary();
    renderDeviceStatus();
  }

  async function save() {
    if (!ready || saving) return;
    saving = true;
    syncState();
    const snapshot = structuredClone(config);
    const index = editIndex;
    try {
      const saved = await request('/config',jsonOptions(snapshot));
      if (editIndex === index) {
        config = saved;
        dirty = false;
      } else {
        config._revision = saved._revision;
        config._phase = saved._phase;
      }
      preview();
      checkDevice();
      message('Configuração salva no PC.');
    } catch (error) {
      if (error.code === 409 && error.current) {
        if (window.confirm('Outra janela aplicou uma configuração. Carregar a versão do PC e descartar o rascunho desta janela?')) {
          config = error.current; dirty = false; setPage(page);
        } else message('O rascunho permanece nesta janela.',true);
      } else message(error.message,true);
    } finally {
      saving = false;
      syncState();
    }
  }

  async function checkDevice() {
    if (statusPending) return;
    statusPending = true;
    try {
      const redraw = !studioStatus;
      const displaysBefore = studioStatus?.displays.map(display => display.id).join();
      studioStatus = await request('/studio/status');
      const displaysChanged = displaysBefore !== studioStatus.displays.map(display => display.id).join();
      if (page === 'device') {
        if (studioStatus.automatic && (!automaticPreview || automaticPreview._revision !== studioStatus.displayRevision)) {
          automaticPreview = await request('/config?effective=1');
          preview();
        } else if (!studioStatus.automatic && automaticPreview) {
          automaticPreview = undefined;
          preview();
        }
      }
      if (page === 'device' && (redraw || displaysChanged)) renderInspector();
      else renderDeviceStatus();
      if (!dirty && !saving && ready && studioStatus.revision !== config._revision) {
        const newer = await request('/config');
        if (!dirty && !saving && newer._revision !== config._revision) {
          config = newer;
          setPage(page);
          syncState();
        }
      }
    } catch (_) {
      studioStatus = null;
      renderDeviceStatus();
    } finally {statusPending = false;}
  }

  function filterButtons() {
    for (const control of $('wall-filters').querySelectorAll('[data-filter]')) {
      control.setAttribute('aria-pressed',String(control.dataset.filter === wallFilter));
    }
  }

  for (const link of document.querySelectorAll('[data-page]')) {
    if (!link.classList.contains('device-card')) link.setAttribute('aria-label',pages[link.dataset.page][0]);
    link.onclick = () => setPage(link.dataset.page);
  }
  $('wall-filters').addEventListener('click',event => {
    const filter = event.target.closest('[data-filter]');
    if (!filter) return;
    wallFilter = filter.dataset.filter;
    filterButtons();
    drawLibrary();
  });
  $('media-file').addEventListener('change',event => upload(event.target.files[0]));
  $('save').addEventListener('click',save);
  $('edit-toggle').addEventListener('click',() => {guides = true; setPage('edit');});
  $('view-toggle').addEventListener('click',() => {guides = false; setPage(page);});
  $('boot-preview').addEventListener('click',() => preview('play'));
  $('preview').addEventListener('load',() => preview());
  function setOrientation(value) {
    orientation = value;
    $('orient-portrait').setAttribute('aria-pressed', String(value === 'portrait'));
    $('orient-landscape').setAttribute('aria-pressed', String(value === 'landscape'));
    document.querySelector('.stage-area .phone').classList.toggle('landscape', value === 'landscape');
    $('orient-label').textContent = value === 'landscape' ? 'Prévia deitada · layout próprio' : 'Prévia em pé';
    if (page === 'edit') renderInspector();
    preview();
  }
  $('orient-portrait').addEventListener('click', () => setOrientation('portrait'));
  $('orient-landscape').addEventListener('click', () => setOrientation('landscape'));
  window.addEventListener('message',event => {
    if (event.origin !== location.origin || event.source !== $('preview').contentWindow || !event.data) return;
    const data = event.data;
    if (data.type === 'sky-ready') preview();
    if (data.type === 'sky-select' && ready && pageMode()) chooseLayer(data.id);
    if (data.type === 'sky-transform' && ready && pageMode() && Sky.ids.includes(data.id)) {
      const target = data.orientation === 'landscape' ? 'layoutLandscape' : 'layout';
      config[target] = {...config[target],[data.id]:data.box};
      if (target === 'layout') config.preset = 'custom';
      dirty = true;
      editIndex++;
      syncState();
      if (data.id === selected) fillGeometry();
    }
    if (data.type === 'sky-audio' && (audioState !== data.status || audioActive !== data.active)) {
      audioState = data.status; audioActive = data.active; audioSummary();
    }
    if (data.type === 'sky-telemetry') {
      telemetryState = data;
      $('preview-dot').dataset.state = data.online ? 'ok' : 'wait';
      renderDeviceStatus();
    }
    if (data.type === 'sky-server-offline') $('preview-dot').dataset.state = 'wait';
  });

  async function initialize() {
    try {
      const data = await request('/config');
      if (!data._revision) throw Error('Reinicie o Sky Monitor para carregar a versão 4.0.');
      config = data;
      ready = true;
      $('boot-preview').disabled = false;
      setPage(page);
      syncState();
      checkDevice();
    } catch (error) {
      studioStatus = null;
      syncState();
      $('inspector-content').replaceChildren(create('section','inspector-group hint',error.message));
      setTimeout(initialize,3000);
    }
  }

  SkyStudioAssistant.connect({create, button, field, pair, group, request, jsonOptions, message, renderInspector});
  SkyExtension.connect({create, button, group, request, jsonOptions, message});
  SkyCompanionStudio.connect({create, button, group, request, jsonOptions, message});
  SkySetup.connect({create, button, group, request, jsonOptions, message}, setPage);
  window.SkyUpdates?.connect({create, button, group, request, jsonOptions, message});
  // Na primeira vez (ou enquanto faltar algo essencial), o Studio abre no tutorial.
  if (!initialPage) SkySetup.firstRun().then(pending => {if (pending && page === 'edit') setPage('setup');});
  setPage(page);
  initialize();
  setInterval(checkDevice,2200);
})();
