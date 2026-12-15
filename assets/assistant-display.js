(() => {
  const $ = id => document.getElementById(id);
  const names = {claude:'Claude', chatgpt:'ChatGPT', codex:'Codex', whatsapp:'WhatsApp', gmail:'Gmail',
    discord:'Discord', telegram:'Telegram', foco:'Pomodoro'};
  const COUNTERS = ['whatsapp','gmail','discord','telegram'];
  let state;
  let offset = 0;
  let pending = false;
  let lastTimerPhase, timerReaction;
  let idleAction = null;

  function visible(id) {
    return Boolean(state && state[id === 'assistant' ? 'robot' : 'graph']);
  }

  function timerText() {
    if (!state) return;
    const {phase,deadline,remaining} = state.timer;
    const timer = $('robot-timer');
    timer.hidden = phase === 'idle';
    if (timer.hidden) return;
    const seconds = Math.ceil(Math.max(0, phase === 'paused' ? remaining : deadline-Date.now()-offset)/1000);
    timer.textContent = Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
  }

  function drawHistory() {
    const canvas = $('temperature-chart');
    if (!state || !visible('history') || !canvas.clientWidth) return;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    const scale = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(width*scale) || canvas.height !== Math.round(height*scale)) {
      canvas.width = Math.round(width*scale);
      canvas.height = Math.round(height*scale);
    }
    const context = canvas.getContext('2d');
    context.setTransform(scale,0,0,scale,0,0);
    context.clearRect(0,0,width,height);
    context.strokeStyle = '#91aace33';
    context.lineWidth = 1;
    for (let i=1;i<4;i++) {
      context.beginPath();
      context.moveTo(0,height*i/4);
      context.lineTo(width,height*i/4);
      context.stroke();
    }
    const samples = state.history;
    // CPU na cor de destaque do tema; GPU em branco suave para diferenciar.
    const accent = getComputedStyle($('history')).getPropertyValue('--indicator').trim() || '#78e5fa';
    for (const [key,color] of [['cpu',accent],['gpu','#e8eefb']]) {
      context.strokeStyle = context.fillStyle = color;
      context.lineWidth = 1.35;
      context.beginPath();
      let ongoing = false;
      samples.forEach((sample,index) => {
        const value = sample[key];
        if (value == null) {ongoing = false; return;}
        const x = 2 + (width-4)*index/Math.max(1,samples.length-1);
        const y = 2 + (height-4)*(1-Math.max(0, Math.min(1,(value-20)/90)));
        if (ongoing) context.lineTo(x,y);
        else context.moveTo(x,y);
        ongoing = true;
      });
      context.stroke();
    }
  }

  // Notificações como ícones de app com contador, no estilo do celular.
  function paintApps(sources) {
    const icons = window.SkyAppIcons || {};
    const chips = [];
    for (const [name, item] of Object.entries(sources)) {
      const icon = icons[name];
      if (!icon) continue;
      const counter = COUNTERS.includes(name);
      if (counter ? !(item.count > 0) : !['working','attention','ready'].includes(item.status)) continue;
      const chip = document.createElement('div');
      chip.className = 'app-chip';
      chip.dataset.status = counter ? 'unread' : item.status;
      chip.style.setProperty('--app', icon.color);
      chip.title = icon.name;
      chip.innerHTML = '<div class="app-icon">'+icon.svg+'</div>';
      const label = document.createElement('b');
      label.textContent = counter ? (item.count > 99 ? '99+' : item.count)
        : item.status === 'working' ? '…' : item.status === 'ready' ? '✓' : '!';
      chip.append(label);
      chips.push(chip);
    }
    const row = $('robot-apps');
    const signature = chips.map(chip => chip.title+chip.lastChild.textContent).join();
    if (row.dataset.signature !== signature) {
      row.dataset.signature = signature;
      row.replaceChildren(...chips);
      for (const chip of chips) chip.classList.add('app-chip-new');
    }
    row.hidden = !chips.length;
  }

  function render() {
    const robot = $('assistant'), alert = $('temperature-alert');
    const face = robot.querySelector('.robot-face');
    const {sources, recent, alerts, latest, peak} = state;
    // Com o Pomodoro desligado, o temporizador não aparece nem muda o personagem.
    const timer = state.modules?.modPomodoro === false ? {phase:'idle', cycles:0} : state.timer;
    const active = Object.values(sources);
    const attention = active.find(item => !COUNTERS.includes(item.source) && item.status === 'attention');
    const working = active.find(item => item.status === 'working');
    const finished = recent.find(item => item.status === 'ready' && state.now-item.at < 90000);
    let mood = 'idle', title = state.skinName, details = 'Tudo em ordem';
    const steady = window.SkyCompanion?.status(state);
    if (steady) ({mood, title, details} = steady);
    if (timer.phase === 'focus') {mood = 'focus'; title = 'Em foco'; details = 'Pomodoro';}
    if (timer.phase === 'break') {mood = 'ready'; title = 'Hora da pausa'; details = 'Pomodoro';}
    if (timer.phase === 'paused') {title = 'Temporizador pausado'; details = 'Pomodoro';}
    if (working && timer.phase === 'idle') {mood = 'focus'; title = names[working.source]+' trabalhando'; details = '';}
    if (finished) {mood = 'ready'; title = names[finished.source]+' terminou';}
    if (attention) {mood = 'attention'; title = names[attention.source]+' precisa de você';}
    const now = Date.now()+offset;
    if (lastTimerPhase && lastTimerPhase !== timer.phase && timer.phase !== 'idle') {
      timerReaction = {kind:timer.phase === 'break' ? 'celebrate' : 'palm',at:state.now};
    }
    lastTimerPhase = timer.phase;
    if (alerts.length) {mood = 'attention'; details = 'Temperatura alta';}
    const newNotice = recent.find(item => item.status === 'attention' && now-item.at < 6500);
    const notice = newNotice ? {kind:'attention',at:newNotice.at} : null;
    const celebration = finished && now-finished.at < 6500 ? {kind:'celebrate',at:finished.at} : null;
    const timerMotion = timerReaction && now-timerReaction.at < 4000 ? timerReaction : null;
    let motion = notice || celebration || timerMotion;
    const calm = (mood === 'idle' || (steady && mood !== 'sleep')) && !alerts.length && timer.phase !== 'focus'
      && !attention && !finished && !working;
    const wall = Date.now();
    if (idleAction && idleAction.until <= wall) idleAction = null;
    const proposal = state.robot && !document.hidden ? window.SkyCompanion?.next(state, wall, Boolean(motion) || !calm) : null;
    if (proposal) idleAction = proposal;
    const fun = idleAction && (calm || idleAction.reminder) ? idleAction : null;
    if (fun) {
      motion = fun;
      title = fun.title;
      details = fun.details;
    }
    robot.dataset.mood = mood;
    robot.dataset.reaction = motion?.kind || '';
    face.dataset.skin = state.skin;
    face.style.backgroundImage = 'url("'+(state.skin.startsWith('custom-') ? '/assets/brand/icone.svg' : '/assets/models/'+state.skin+'.png')+'")';
    window.SkyAvatar3D?.show($('cabinet-avatar'),{
      skin:state.skin,mood,enabled:state.robot && state.avatar3d,music:state.music,reaction:motion,
    });
    paintApps(sources);
    $('robot-message').textContent = title;
    $('robot-detail').textContent = details;
    $('temperature-peaks').textContent = ['cpu','gpu'].filter(key => peak[key] != null)
      .map(key => key.toUpperCase()+' '+Math.round(peak[key])+'° máx.').join('   ') || 'Aguardando sensores';
    alert.hidden = !alerts.length;
    alert.textContent = alerts.length ? 'TEMPERATURA ALTA · '+alerts.map(name=>name.toUpperCase()+' '+Math.round(latest[name])+'°').join('  /  ') : '';
    $('night-screen').style.opacity = state.nightDim/100;
    window.dispatchEvent(new Event('sky-panel-assistant'));
    timerText();
    requestAnimationFrame(drawHistory);
  }

  async function update() {
    if (pending) return;
    pending = true;
    const began = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(),3500);
    try {
      const response = await fetch('/assistant/display',{cache:'no-store',signal:controller.signal});
      if (!response.ok) return;
      const next = await response.json();
      if (state && next.now < state.now) return;
      state = next;
      offset = state.now-(began+Date.now())/2;
      render();
    } catch (_) {
      // Keep the latest local timer and readings during a brief network interruption.
    } finally {
      clearTimeout(timeout);
      pending = false;
    }
  }

  window.SkyPanelAssistant = {visible,usesAudio:() => Boolean(state?.avatarAudio)};
  window.addEventListener('sky-avatar-ready',() => {if (state) render();});
  window.addEventListener('resize', () => requestAnimationFrame(drawHistory));
  window.addEventListener('sky-theme', () => requestAnimationFrame(drawHistory));
  window.addEventListener('online',update);
  setInterval(update,2600);
  // Repinta mais vezes para a ação começar e terminar na hora certa.
  setInterval(() => {if (state) render();},1000);
  setInterval(timerText,1000);
  update();
})();

