(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const preview = new URLSearchParams(location.search).has('preview') && window.parent !== window;
  const displayBuild = document.querySelector('meta[name="sky-display-build"]').content;
  const stage = $('stage'), scene = $('scene'), body = document.body;
  const fonts = {manrope:'Manrope', space:'Space Grotesk', mono:'IBM Plex Mono', serif:'Fraunces'};
  const time24 = new Intl.DateTimeFormat('pt-BR', {hour:'2-digit', minute:'2-digit', hour12:false});
  const time12 = new Intl.DateTimeFormat('en-US', {hour:'2-digit', minute:'2-digit', hour12:true});
  const seconds24 = new Intl.DateTimeFormat('pt-BR', {hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false});
  const seconds12 = new Intl.DateTimeFormat('en-US', {hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:true});
  const dateFormat = new Intl.DateTimeFormat('pt-BR', {weekday:'long', day:'numeric', month:'long'});
  const isVideo = src => /\.(mp4|webm)$/i.test(src);
  const send = data => parent.postMessage(data, location.origin);
  const css = (element, vars) => Object.entries(vars).forEach(([key, value]) => element.style.setProperty(key, value));
  const bounded = (value, min, max) => Sky.clamp(value, min, max);
  let cfg, editMode = false, selected = '', draftReceived = false;
  let wall = null, booted = false, bootRun = null, clockFace, formatter;
  let pollTimer, syncing = false, timeOffset = 0, telemetry, telemetryAt = 0, telemetryWS, latestSignal;
  let pendingBuild = '';
  let audioWS, audioWanted = false, reconnectAudio, audioDraw = 0, drag, wallpaperBlocked = false;
  let sentAudioState = '';
  // The phone stays powered by USB after the PC shuts down. Without contact with the
  // server, the panel goes black and asks Fully Kiosk to turn the screen off.
  const PC_OFF_AFTER = 15000;
  let lastContact = Date.now(), pcAsleep = false;
  let sceneWidth = 360, sceneHeight = 800;
  const layers = {};
  const readables = {};
  let displayId = Array.from({length:32}, () => Math.floor(Math.random()*16).toString(16)).join('');
  try {
    displayId = sessionStorage.skyDisplayId || displayId;
    sessionStorage.skyDisplayId = displayId;
    if (!preview && sessionStorage.skySkipBootBuild === displayBuild) {
      booted = true;
      sessionStorage.removeItem('skySkipBootBuild');
    }
  } catch (_) {}

  const twoReadings = new Set(['cpu','gpu']);
  const capsule = document.createElement('template');
  capsule.innerHTML = '<div class="metric-card"><div class="metric-head"><span class="metric-label"></span><span class="model-name"></span></div><div class="metric-numbers"><div class="metric-stat primary"><span class="meter"><b></b></span><b class="reading"></b><small></small></div><div class="metric-stat secondary"><b></b><small></small></div></div><div class="meter-bar"><i></i></div></div>';
  for (const id of Sky.ids) {
    if (twoReadings.has(id) || id === 'ram' || id === 'disk') {
      const node = document.createElement('section');
      node.id = id;
      node.className = 'layer ' + (twoReadings.has(id) ? 'paired' : 'simple');
      node.dataset.layer = id;
      node.setAttribute('aria-label', Sky.labels[id]);
      node.append(capsule.content.cloneNode(true));
      $('metrics').append(node);
      const look = selector => node.querySelector(selector);
      readables[id] = {
        primary:look('.primary'), secondary:look('.secondary'), model:look('.model-name'),
        label:look('.metric-label'), ring:look('.meter b'), value:look('.reading'), other:look('.secondary b'),
        primaryLabel:look('.primary small'), secondaryLabel:look('.secondary small'),
      };
    }
    layers[id] = $(id);
    if (preview) {
      const resizeHandle = document.createElement('button');
      resizeHandle.type = 'button';
      resizeHandle.tabIndex = -1;
      resizeHandle.className = 'resize';
      resizeHandle.setAttribute('aria-label','Redimensionar '+Sky.labels[id].toLowerCase());
      layers[id].append(resizeHandle);
    }
  }

  function fitLayer(id, box) {
    const node = layers[id];
    const w = sceneWidth*box.w/100, h = sceneHeight*box.h/100;
    const paired = twoReadings.has(id);
    const compact = paired && box.w < 62;
    if (paired) node.dataset.compact = String(compact);
    const fontSize = paired
      ? Math.min(sceneWidth/25, (h-2)/(compact ? 5.8 : 5.1), (w-2)/(compact ? 10 : 13))
      : Math.min(sceneWidth/25, h/3.7, w/8.3);
    css(node, {'--x':box.x+'%', '--y':box.y+'%', '--w':box.w+'%', '--h':box.h+'%',
      '--u':fontSize+'px'});
    if (id === 'clock') {
      const multiplier = cfg.clockSize/130;
      const glyphs = (cfg.clockSeconds ? 5.27 : 3.28) + (cfg.clockFormat === '12' ? 1.1 : 0);
      const dateSize = Math.min(sceneWidth*.04, h*.18, w*.057);
      const reserved = cfg.clockDate ? dateSize*1.85 : 0;
      const digitalSize = Math.min(w*.97/glyphs, (h-reserved)*.9, sceneWidth*.25)*multiplier;
      const dialSize = Math.min(w*.91, (h-reserved)*.97, sceneWidth*.7)*multiplier;
      css(node, {'--digital-size':digitalSize+'px','--date-size':dateSize+'px',
        '--dial-size':dialSize+'px','--dial-label':Math.max(4, dialSize*.085)+'px'});
    }
    // Ícones de apps no cartão do personagem: seguem a altura do cartão, para não estourar em telas deitadas.
    if (id === 'assistant') css(node, {'--chip':Math.min(fontSize*2.25, h*.26)+'px'});
    if (id === 'audio' && cfg.audioEnabled) scheduleAudio();
  }

  // Tela deitada: no aparelho, pela proporção da tela; na prévia do Studio, pela chave Em pé / Deitado.
  let previewLandscape = false;
  const isLandscape = () => preview ? previewLandscape : innerWidth > innerHeight*1.15;
  const place = id => Sky.place(cfg, id, isLandscape());
  const layoutKey = () => isLandscape() ? 'layoutLandscape' : 'layout';

  function resize() {
    document.documentElement.classList.toggle('landscape', isLandscape());
    sceneWidth = stage.clientWidth || 360;
    sceneHeight = stage.clientHeight || 800;
    css(body, {'--unit':Math.min(sceneWidth, sceneHeight*.5)/360+'px'});
    if (cfg) for (const id of Sky.ids) fitLayer(id, place(id));
  }
  window.addEventListener('resize', resize);
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(stage);

  function tick() {
    const now = new Date(Date.now() + timeOffset);
    if (cfg) {
      $('digital').textContent = formatter.format(now);
      $('date').textContent = dateFormat.format(now);
      css($('hour-hand'), {'--angle':(now.getHours()%12*30 + now.getMinutes()/2)+'deg'});
      css($('minute-hand'), {'--angle':(now.getMinutes()*6 + now.getSeconds()/10)+'deg'});
      css($('second-hand'), {'--angle':now.getSeconds()*6+'deg'});
      syncMode(now.getTime());
      if (!preview && cfg.displayShift) {
        const phase = Math.floor(now.getTime()/60000)%4;
        css(scene, {'--shift-x':[0,2,0,-2][phase]+'px','--shift-y':[-1,0,1,0][phase]+'px'});
      }
    }
    if (telemetryAt && Date.now()-telemetryAt > 7000) {
      telemetryAt = 0;
      telemetry = null;
      updateMetrics();
    }
  }

  function clockMarks() {
    if (clockFace === cfg.clockFace) return;
    clockFace = cfg.clockFace;
    $('dial-marks').replaceChildren();
    if (clockFace === 'clean') return;
    const roman = ['XII','I','II','III','IV','V','VI','VII','VIII','IX','X','XI'];
    for (let i=0; i<12; i++) {
      const item = document.createElement('span');
      item.className = 'dial-mark' + (i%3 === 0 ? ' major' : '');
      const angle = i*Math.PI/6;
      item.style.left = 50+38*Math.sin(angle)+'%';
      item.style.top = 50-38*Math.cos(angle)+'%';
      if (clockFace === 'marks') {
        const mark = document.createElement('i');
        mark.style.transform = 'rotate('+i*30+'deg)';
        item.append(mark);
      } else {
        item.textContent = clockFace === 'roman' ? roman[i] : String(i||12);
      }
      $('dial-marks').append(item);
    }
  }

  function updateMetrics() {
    let d = telemetry || {};
    $('connection').dataset.online = String(Boolean(telemetry));
    $('connection-label').textContent = telemetry ? 'ONLINE' : 'OFFLINE';
    // Vários discos: o cartão alterna entre os escolhidos a cada 6 segundos.
    const diskStyle = Sky.indicator(cfg, 'disk');
    const wanted = diskStyle.drives || [];
    const drives = (d.disks || []).filter(item => wanted.includes(item.name));
    const drive = drives.length ? drives[Math.floor(Date.now()/6000) % drives.length] : null;
    if (drive) d = {...d, disk:drive.percent, disk_total:drive.total};
    readables.disk.label.textContent = !drive || (drive.system && drives.length === 1) ? diskStyle.label
      : drive.system ? 'SISTEMA '+drive.name : 'DISCO '+drive.name;
    for (const [id, fields] of Object.entries(readables)) {
      const hasTwo = twoReadings.has(id);
      const disk = id === 'disk';
      const measure = hasTwo ? d[id+'_temp'] : d[id];
      let mainValue = '—', secondValue = '—';
      if (measure != null) {
        if (hasTwo) mainValue = Math.round(measure)+'°';
        else if (disk) mainValue = Math.round(measure)+'%';
        else mainValue = d.ram_used+' / '+d.ram_total+' GB';
      }
      if (hasTwo && d[id+'_load'] != null) secondValue = Math.round(d[id+'_load'])+'%';
      else if (disk && d.disk_total != null) secondValue = d.disk_total+' GB';
      else if (!hasTwo && measure != null) secondValue = Math.round(measure)+'%';
      fields.value.textContent = mainValue;
      fields.ring.textContent = hasTwo ? mainValue : measure == null ? '—' : Math.round(measure)+'%';
      fields.other.textContent = secondValue;
      fields.primaryLabel.textContent = hasTwo ? 'Temp.' : '';
      fields.secondaryLabel.textContent = hasTwo ? 'Carga' : '';
      fields.model.textContent = hasTwo && telemetry ? (d[id+'_name'] || (id === 'cpu' ? 'CPU' : 'GPU não detectada')) : '';
      css(layers[id], {'--progress':bounded(measure || 0,0,100)+'%'});
    }
  }

  function active(id) {
    if (id === 'clock') return true;
    if (id === 'audio') return cfg.audioEnabled;
    if (id === 'assistant' || id === 'history') return SkyPanelAssistant.visible(id);
    return Sky.indicator(cfg, id).visible;
  }

  function refreshSelection() {
    body.classList.toggle('is-editing', editMode);
    for (const [id, node] of Object.entries(layers)) {
      const on = active(id);
      node.dataset.inactive = String(!on);
      node.classList.toggle('selected', editMode && selected === id);
      node.hidden = !on && !(editMode && id === selected);
      node.tabIndex = editMode && !node.hidden ? 0 : -1;
    }
  }

  function updateWall() {
    if (wall === cfg.background) return;
    wall = cfg.background;
    const video = $('wall-video'), still = $('wall-still');
    video.pause();
    video.removeAttribute('src');
    video.load();
    still.removeAttribute('src');
    wallpaperBlocked = false;
    const movie = Boolean(wall && isVideo(wall));
    video.hidden = !movie;
    still.hidden = !wall || movie;
    if (!wall) return;
    if (movie) {
      const stem = wall.split('/').pop().replace(/\.[^.]+$/, '');
      const poster = {'aurora-viva':'aurora', 'pulso-neon':'neon',
        '69a809aa1f1444f2907310cff26ee12f':stem, 'b17fc3b996be4d089b3bc587dc68687c':stem,
        'ce59a9323f964aea979a9074594c5552':stem, 'e5d2bf37df2941d7847849955ce39ee6':stem,
        'eb6059ca85094f4e9f2f855d9b06f5fd':stem}[stem];
      if (poster) video.poster = '/assets/posters/'+poster+'.webp';
      else video.removeAttribute('poster');
      video.autoplay = preview && !bootRun;
      video.preload = preview || booted ? 'auto' : 'metadata';
      video.defaultMuted = video.muted = true;
      const hevc = stem === 'eb6059ca85094f4e9f2f855d9b06f5fd';
      video.src = hevc && !video.canPlayType('video/mp4; codecs="hvc1"') ? '/assets/compat/drift-noturno.mp4' : wall;
    } else still.src = wall;
  }

  function tryWallpaper() {
    const video = $('wall-video');
    if (video.hidden || body.dataset.mode === 'monitor' || document.hidden) return;
    if ((!preview && !booted) || bootRun) return;
    video.preload = 'auto';
    video.play().then(() => {wallpaperBlocked = false;}).catch(error => {
      if (error.name === 'NotAllowedError') wallpaperBlocked = true;
    });
  }

  function syncMode(now) {
    let mode = cfg.mode;
    if (mode === 'alternate') mode = Math.floor(Math.max(0, now-cfg._phase)/(1000*cfg.seconds))%2 ? 'decor' : 'monitor';
    if (body.dataset.mode === mode) return;
    body.dataset.mode = mode;
    if (mode === 'monitor') $('wall-video').pause();
    else tryWallpaper();
  }

  function applyConfig(incoming) {
    cfg = {...Sky.defaults, ...incoming};
    css(body, {'--accent':cfg.color, '--dim':cfg.dim/100, '--fit':cfg.mediaFit});
    css(scene, {'--global-scale':cfg.scale/100});
    if (!cfg.displayShift) css(scene, {'--shift-x':'0px','--shift-y':'0px'});
    const clock = $('clock');
    clock.dataset.style = cfg.clockStyle;
    clock.dataset.font = cfg.clockFont;
    clock.dataset.type = cfg.clockType;
    css(clock, {'--clock-color':cfg.clockColor,'--clock-opacity':cfg.clockOpacity/100,
      '--clock-font':'"'+fonts[cfg.clockFont]+'",sans-serif'});
    $('digital').hidden = cfg.clockType === 'analog';
    $('dial').hidden = cfg.clockType !== 'analog';
    $('second-hand').hidden = !cfg.clockSeconds;
    $('date').hidden = !cfg.clockDate;
    formatter = cfg.clockFormat === '12' ? (cfg.clockSeconds ? seconds12 : time12) : (cfg.clockSeconds ? seconds24 : time24);
    clockMarks();
    // Cartão do personagem e gráfico de temperatura seguem o mesmo tema dos cartões de CPU/GPU.
    for (const id of ['assistant','history']) {
      layers[id].dataset.style = cfg.cardStyle;
      css(layers[id], {'--indicator':cfg.color, '--card-opacity':cfg.opacity/100});
    }
    window.dispatchEvent(new Event('sky-theme'));
    for (const [id, fields] of Object.entries(readables)) {
      const style = Sky.indicator(cfg, id);
      const node = layers[id];
      node.dataset.style = style.style;
      node.dataset.presentation = style.presentation;
      css(node, {'--indicator':style.color,
        '--secondary':style.secondaryColor,'--card-opacity':style.opacity/100});
      fields.label.textContent = style.label;
      fields.model.hidden = !style.showModel;
      fields.primary.hidden = !style.showPrimary;
      fields.secondary.hidden = !style.showSecondary;
      node.querySelector('.meter-bar').hidden = !style.showPrimary;
    }
    css(layers.audio, {'--audio-opacity':cfg.audioOpacity/100});
    refreshSelection();
    updateMetrics();
    resize();
    updateWall();
    tick();
    tryWallpaper();
    manageAudio();
    if (cfg.audioEnabled) scheduleAudio();
    body.dataset.revision = cfg._revision || '';
  }

  function finishBoot(run, immediate = false) {
    if (bootRun !== run) return;
    for (const timer of run.timers) clearTimeout(timer);
    const overlay = $('boot'), video = $('boot-video'), still = $('boot-still');
    overlay.classList.remove('open');
    const discard = () => {
      if (bootRun !== run) return;
      bootRun = null;
      overlay.hidden = true;
      video.onplaying = video.onended = video.onerror = null;
      still.onload = still.onerror = null;
      video.pause();
      video.removeAttribute('src');
      video.load();
      still.removeAttribute('src');
      tryWallpaper();
    };
    if (immediate || overlay.dataset.effect === 'none') discard();
    else run.timers.push(setTimeout(discard, 680));
  }

  function startBoot() {
    if (!cfg) return;
    if (bootRun) finishBoot(bootRun, true);
    const overlay = $('boot'), video = $('boot-video'), still = $('boot-still'), brand = $('boot-brand');
    const run = bootRun = {timers:[]};
    const later = (fn, delay) => run.timers.push(setTimeout(() => {if (bootRun === run) fn();}, delay));
    const end = () => finishBoot(run);
    const duration = cfg.bootSeconds*1000;
    const ready = () => {brand.hidden = true;};
    let started = false;
    overlay.dataset.effect = cfg.bootEffect;
    css(overlay, {'--fit':cfg.bootFit});
    overlay.hidden = false;
    brand.hidden = false;
    video.hidden = true;
    still.hidden = true;
    requestAnimationFrame(() => {if (bootRun === run) overlay.classList.add('open');});
    if (!cfg.startup) {
      later(end, duration);
      return;
    }
    if (isVideo(cfg.startup)) {
      const url = cfg.startup;
      const fixed = cfg.bootDuration === 'fixed';
      video.hidden = false;
      $('wall-video').pause();
      video.defaultMuted = video.muted = true;
      video.onplaying = () => {
        if (started || bootRun !== run) return;
        started = true;
        run.motionAt = Date.now();
        run.videoTime = video.currentTime;
        ready();
        later(watchdog, 2500);
        if (fixed) later(end, duration);
      };
      video.onended = end;
      video.onerror = () => {video.hidden = true; brand.hidden = false; later(end, Math.min(duration,1500));};
      video.src = url;
      video.play().catch(() => {});
      later(() => {if (!started) end();}, 8500);
      const watchdog = () => {
        if (!started || video.ended) return;
        if (video.currentTime !== run.videoTime) {
          run.videoTime = video.currentTime;
          run.motionAt = Date.now();
        } else if (Date.now()-run.motionAt > 6000) {
          end();
          return;
        }
        later(watchdog, 2500);
      };
    } else {
      still.hidden = false;
      still.onload = () => {started = true; ready(); later(end, duration);};
      still.onerror = () => {still.hidden = true; later(end, Math.min(duration,1500));};
      still.src = cfg.startup;
      later(() => {if (!started) end();}, 8500);
    }
  }

  function scheduleAudio() {
    if (!audioDraw) audioDraw = requestAnimationFrame(drawAudio);
  }

  const audioLabels = {starting:'Conectando ao áudio do Windows', unavailable:'Saída de áudio indisponível',
    dependency:'Instale o suporte a WASAPI no PC', unsupported:'WASAPI disponível no Windows'};
  function drawAudio(time) {
    audioDraw = 0;
    const canvas = $('spectrum');
    if (!cfg || layers.audio.hidden) return;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(devicePixelRatio || 1, 1.5);
    if (canvas.width !== Math.round(width*ratio) || canvas.height !== Math.round(height*ratio)) {
      canvas.width = Math.round(width*ratio);
      canvas.height = Math.round(height*ratio);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.clearRect(0,0,width,height);
    const packet = latestSignal;
    const state = cfg.audioEnabled ? (packet ? packet.status : 'starting') : '';
    $('audio-state').textContent = audioLabels[state] || '';
    const gain = cfg.audioGain/100;
    const bands = packet && packet.bands ? packet.bands.map(value => bounded(value*gain,0,1)) : Array(40).fill(0);
    const wave = packet && packet.wave ? packet.wave : Array(72).fill(0);
    const level = packet ? bounded(packet.level*gain*2.4,0,1) : 0;
    ctx.fillStyle = ctx.strokeStyle = cfg.audioColor;
    const half = width/2, center = height/2;
    if (cfg.audioStyle === 'circle') {
      const radius = Math.min(half,center)*.55;
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1, radius*.07);
      bands.forEach((value, i) => {
        const angle = i*2*Math.PI/bands.length - Math.PI/2;
        const end = radius*(1.05+.64*value);
        ctx.globalAlpha = .24 + value*.76;
        ctx.beginPath();
        ctx.moveTo(half+Math.cos(angle)*radius,center+Math.sin(angle)*radius);
        ctx.lineTo(half+Math.cos(angle)*end,center+Math.sin(angle)*end);
        ctx.stroke();
      });
    } else if (cfg.audioStyle === 'wave') {
      ctx.lineWidth = Math.max(1.3,width/125);
      ctx.globalAlpha = level ? .94 : .32;
      ctx.beginPath();
      wave.forEach((value,i) => {
        const x = i*width/(wave.length-1);
        const y = center - bounded(value*gain*1.8,-1,1)*height*.45;
        if (i === 0) ctx.moveTo(x,y);
        else ctx.lineTo(x,y);
      });
      ctx.stroke();
    } else if (cfg.audioStyle === 'particles') {
      bands.forEach((value,i) => {
        const span = (i+1)*2.39996 + time*.00038*(i%2 ? -1 : 1);
        const distance = ((i*17%43)/43)*(.52+.35*level) + value*.11;
        const x = half+Math.cos(span)*width*distance*.53;
        const y = center+Math.sin(span)*height*distance*.52;
        ctx.globalAlpha = .2 + .7*value;
        ctx.beginPath();
        ctx.arc(x,y,Math.max(.7, width*.008)*(1+value*1.6),0,Math.PI*2);
        ctx.fill();
      });
    } else {
      const step = width/bands.length;
      bands.forEach((value,i) => {
        const bar = Math.max(1.2, (height-3)*value);
        ctx.globalAlpha = .32 + value*.68;
        ctx.fillRect(i*step+step*.18,height-bar-1,step*.64,bar);
      });
    }
    if (cfg.audioEnabled && cfg.audioStyle === 'particles' && document.visibilityState === 'visible') scheduleAudio();
  }

  function connectAudio() {
    if (!audioWanted || audioWS) return;
    const ws = audioWS = new WebSocket(Sky.socketURL('/audio/live'));
    ws.onmessage = event => {
      if (audioWS !== ws) return;
      latestSignal = JSON.parse(event.data);
      window.SkyAvatar3D?.audioFrame(latestSignal);
      const active = latestSignal.level > .001;
      const state = latestSignal.status+active;
      if (preview && sentAudioState !== state) {
        sentAudioState = state;
        send({type:'sky-audio', status:latestSignal.status, active});
      }
      scheduleAudio();
    };
    ws.onerror = () => ws.close();
    ws.onclose = () => {
      if (audioWS !== ws) return;
      audioWS = null;
      latestSignal = null;
      scheduleAudio();
      sentAudioState = '';
      if (preview) send({type:'sky-audio', status:'starting', active:false});
      if (audioWanted) reconnectAudio = setTimeout(() => {
        reconnectAudio = null;
        connectAudio();
      }, 1600);
    };
  }

  function manageAudio() {
    audioWanted = (cfg.audioEnabled || window.SkyPanelAssistant?.usesAudio()) && !document.hidden;
    if (audioWanted) {
      if (!reconnectAudio) connectAudio();
    } else {
      clearTimeout(reconnectAudio);
      reconnectAudio = null;
      if (audioWS) audioWS.close();
      audioWS = null;
      latestSignal = null;
      sentAudioState = '';
    }
  }

  function connectTelemetry() {
    const ws = telemetryWS = new WebSocket(Sky.socketURL('/live'));
    ws.onmessage = event => acceptTelemetry(JSON.parse(event.data));
    ws.onerror = () => ws.close();
    ws.onclose = () => {
      if (ws !== telemetryWS) return;
      telemetryWS = null;
      setTimeout(connectTelemetry, 2500);
    };
  }

  function contact() {
    lastContact = Date.now();
    if (pcAsleep) setPcAsleep(false);
  }

  function setPcAsleep(asleep) {
    pcAsleep = asleep;
    document.documentElement.classList.toggle('pc-off', asleep);
    const fully = window.fully;
    try {
      if (asleep) {
        $('wall-video').pause();
        fully?.turnScreenOff?.(true);
      } else {
        fully?.turnScreenOn?.();
        tryWallpaper();
      }
    } catch (_) {}
  }

  function watchPc() {
    if (!preview && !pcAsleep && Date.now()-lastContact > PC_OFF_AFTER) setPcAsleep(true);
  }

  function acceptTelemetry(data) {
    contact();
    telemetry = data;
    telemetryAt = Date.now();
    updateMetrics();
    if (preview) send({type:'sky-telemetry', online:true, lhm:data.lhm});
  }

  async function fetchTimed(path) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      return await fetch(path, {cache:'no-store', signal:controller.signal});
    } finally {
      clearTimeout(timer);
    }
  }

  function refreshDisplay(response) {
    const current = response.headers.get('X-Sky-Display-Build');
    if (!current || current === displayBuild) {
      pendingBuild = '';
      return false;
    }
    if (current !== pendingBuild) {
      pendingBuild = current;
      return false;
    }
    try {sessionStorage.skySkipBootBuild = current;} catch (_) {}
    location.reload();
    return true;
  }

  async function sync() {
    if (syncing || (preview && draftReceived)) return;
    syncing = true;
    clearTimeout(pollTimer);
    const began = Date.now();
    const revision = (cfg && cfg._revision) || '';
    const query = new URLSearchParams({revision});
    if (!preview) {
      query.set('display', displayId);
      query.set('applied', revision);
      query.set('build', displayBuild);
      // O Studio usa isto para saber se o Fully Kiosk pode apagar a tela.
      if (typeof window.fully?.turnScreenOff === 'function') query.set('fully', '1');
    }
    try {
      const response = await fetchTimed('/config?'+query);
      contact();
      const serverTime = Number(response.headers.get('X-Sky-Time'));
      if (serverTime) timeOffset = serverTime - (began+Date.now())/2;
      if (!preview && (response.ok || response.status === 304) && refreshDisplay(response)) return;
      if (response.status !== 304) {
        if (!response.ok) throw Error(response.status);
        const documentConfig = await response.json();
        if (preview && draftReceived) return;
        applyConfig(documentConfig);
      }
      if (!booted && !preview && cfg) {
        booted = true;
        startBoot();
      }
    } catch (_) {
      if (preview) send({type:'sky-server-offline'});
    } finally {
      syncing = false;
      if (!preview || !draftReceived) pollTimer = setTimeout(sync, 1500);
    }
  }

  function setBox(id, box) {
    const fitted = Sky.fit(box);
    const key = layoutKey();
    cfg[key] = {...cfg[key], [id]:fitted};
    fitLayer(id, fitted);
    send({type:'sky-transform', id, box:fitted, orientation:isLandscape() ? 'landscape' : 'portrait'});
  }

  function beginDrag(event) {
    const node = event.target.closest('[data-layer]');
    if (!editMode || !node || event.button !== 0) return;
    event.preventDefault();
    const id = node.dataset.layer;
    selected = id;
    refreshSelection();
    node.focus({preventScroll:true});
    send({type:'sky-select', id});
    drag = {id, pointer:event.pointerId, x:event.clientX, y:event.clientY, initial:place(id),
      resize:event.target.classList.contains('resize'), rect:scene.getBoundingClientRect(), node};
    node.setPointerCapture(event.pointerId);
  }

  function moveDrag(event) {
    if (!drag || event.pointerId !== drag.pointer) return;
    const dx = (event.clientX-drag.x)*100/drag.rect.width, dy = (event.clientY-drag.y)*100/drag.rect.height;
    if (Math.abs(dx)+Math.abs(dy) < .1) return;
    const b = {...drag.initial};
    if (drag.resize) {
      b.w = bounded(b.w+dx,12,100-b.x);
      b.h = bounded(b.h+dy,5,100-b.y);
    } else {
      b.x += dx;
      b.y += dy;
    }
    setBox(drag.id, b);
  }

  function endDrag(event) {
    if (drag && event.pointerId === drag.pointer) drag = null;
  }

  if (preview) {
    scene.addEventListener('pointerdown', beginDrag);
    scene.addEventListener('pointermove', moveDrag);
    for (const event of ['pointerup','pointercancel','lostpointercapture']) scene.addEventListener(event, endDrag);
    scene.addEventListener('keydown', event => {
      const vectors = {ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1]};
      const direction = vectors[event.key], node = event.target.closest('[data-layer]');
      if (!editMode || !direction || !node) return;
      event.preventDefault();
      const id = node.dataset.layer;
      const box = place(id);
      const keys = event.shiftKey ? ['w','h'] : ['x','y'];
      keys.forEach((key,i) => {box[key] += direction[i];});
      setBox(id, box);
    });
    window.addEventListener('message', event => {
      if (event.origin !== location.origin || event.source !== parent || !event.data) return;
      const data = event.data;
      if (data.type === 'sky-preview') {
        draftReceived = true;
        clearTimeout(pollTimer);
        editMode = Boolean(data.edit);
        selected = data.selected;
        if (Number.isFinite(data.timeOffset)) timeOffset = data.timeOffset;
        previewLandscape = data.orientation === 'landscape';
        applyConfig(data.config);
        resize();
        if (data.bootAction === 'play') startBoot();
        else if (data.bootAction === 'stop' && bootRun) finishBoot(bootRun, true);
      } else if (data.type === 'sky-select' && cfg) {
        selected = data.id;
        editMode = data.edit;
        refreshSelection();
      } else if (data.type === 'sky-boot') startBoot();
    });
    send({type:'sky-ready'});
  }

  document.addEventListener('visibilitychange', () => {
    if (cfg) manageAudio();
    if (document.hidden) $('wall-video').pause();
    else {
      sync();
      tryWallpaper();
    }
  });
  window.addEventListener('sky-panel-assistant', () => {
    if (cfg) {
      refreshSelection();
      manageAudio();
    }
  });
  window.addEventListener('online', sync);
  document.addEventListener('pointerdown', () => {
    if (wallpaperBlocked) tryWallpaper();
    const openVideo = $('boot-video');
    if (bootRun && !openVideo.hidden && openVideo.paused) openVideo.play().catch(() => {});
  });
  connectTelemetry();
  setInterval(async () => {
    if (!telemetryWS || Date.now()-telemetryAt > 4000) {
      try {
        const response = await fetchTimed('/api');
        if (response.ok) acceptTelemetry(await response.json());
      } catch (_) {
        if (preview && !telemetryAt) send({type:'sky-telemetry', online:false, lhm:false});
      }
    }
  }, 3000);
  setInterval(tick,500);
  setInterval(watchPc,1000);
  sync();
})();
