/* Aba Personagem: personalidade, módulos, lembretes e clima. Tudo salva sozinho. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const PERSONALITIES = [
    ['animado','Animado','“Bora jogar! 🎮”'],
    ['fofo','Fofo','“Descansa um pouquinho 💕”'],
    ['sarcastico','Sarcástico','“Sua coluna manda lembranças.”'],
    ['calmo','Calmo','Fala pouco. Só o essencial.'],
  ];
  const MODULES = [
    ['modPc','Reações ao PC','Percebe jogos abertos (Steam, Epic, Riot…), PC quente, CPU no máximo e dorme quando você sai.'],
    ['modRoutine','Rotina','Bom dia e boa noite, e avisa quando você passa 2h seguidas no PC.'],
    ['modMusic','Música','Dança e coloca fone quando toca som no PC.'],
    ['modReminders','Lembretes','Água, alongar, remédio… você escolhe abaixo.'],
    ['modWeather','Clima','Avisa chuva, frio e calor da sua cidade.'],
    ['modSites','Avisos de sites','WhatsApp, Gmail, Discord, Telegram, Claude e ChatGPT (precisa da extensão).'],
    ['modPomodoro','Pomodoro','Temporizador de foco e pausa na aba Assistente.'],
  ];
  let ui, prefs, saveTimer, liveTimer, live;

  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try {
        const result = await ui.request('/assistant/settings', ui.jsonOptions({
          personality:prefs.personality, reminders:prefs.reminders, weatherCity:prefs.weatherCity,
          gamePrograms:prefs.gamePrograms, ...Object.fromEntries(MODULES.map(([key]) => [key, prefs[key]])),
        }));
        // Mantém as linhas de lembrete que ainda estão sendo digitadas.
        prefs = {...result.preferences, reminders:prefs.reminders};
        live = result;
        $('companion-saved').textContent = 'Salvo ✓';
        paintLive();
      } catch (error) {ui.message(error.message, true);}
    }, 500);
    $('companion-saved').textContent = 'Salvando…';
  }

  function toggle(key, label, hint) {
    const row = ui.create('label', 'companion-toggle');
    const input = ui.create('input');
    input.type = 'checkbox';
    input.checked = Boolean(prefs[key]);
    input.onchange = () => {prefs[key] = input.checked; save(); render();};
    const text = ui.create('span');
    text.append(ui.create('strong', '', label), ui.create('small', '', hint));
    row.append(text, input);
    return row;
  }

  function reminderRow(item, index) {
    const row = ui.create('div', 'reminder-row');
    const label = ui.create('input', 'companion-input');
    label.value = item.text;
    label.maxLength = 80;
    label.placeholder = 'Ex.: Tomar remédio 💊';
    label.setAttribute('aria-label', 'Texto do lembrete');
    label.oninput = () => {item.text = label.value; save();};
    const mode = ui.create('select', 'companion-input');
    for (const [value, caption] of [['every','A cada'],['at','Todo dia às']]) {
      const option = ui.create('option', '', caption);
      option.value = value;
      mode.append(option);
    }
    mode.value = item.at ? 'at' : 'every';
    const amount = ui.create('input', 'companion-input');
    const paintAmount = () => {
      if (mode.value === 'at') {amount.type = 'time'; amount.value = item.at || '09:00';}
      else {amount.type = 'number'; amount.min = 5; amount.max = 720; amount.value = item.every || 60;}
      amount.title = mode.value === 'at' ? 'Horário' : 'Minutos';
    };
    paintAmount();
    const unit = ui.create('span', 'reminder-unit', mode.value === 'at' ? '' : 'min');
    mode.onchange = () => {
      if (mode.value === 'at') {item.at = '09:00'; item.every = 0;} else {item.at = ''; item.every = 60;}
      paintAmount();
      unit.textContent = mode.value === 'at' ? '' : 'min';
      save();
    };
    amount.onchange = () => {
      if (mode.value === 'at') item.at = amount.value;
      else item.every = Math.max(5, Math.min(720, Number(amount.value) || 60));
      save();
    };
    const remove = ui.button('Remover', () => {prefs.reminders.splice(index, 1); save(); render();}, 'quiet');
    row.append(label, mode, amount, unit, remove);
    return row;
  }

  function render() {
    if (!prefs) return;
    const personalities = $('companion-personality');
    personalities.replaceChildren(...PERSONALITIES.map(([id, name, sample]) => {
      const card = ui.create('button', 'personality-card');
      card.type = 'button';
      card.setAttribute('aria-pressed', String(prefs.personality === id));
      card.append(ui.create('strong', '', name), ui.create('small', '', sample));
      card.onclick = () => {prefs.personality = id; save(); render();};
      return card;
    }));
    $('companion-modules').replaceChildren(...MODULES.map(([key, label, hint]) => toggle(key, label, hint)));

    const reminders = $('companion-reminders');
    reminders.hidden = !prefs.modReminders;
    const list = $('reminder-list');
    list.replaceChildren(...prefs.reminders.map(reminderRow));
    $('reminder-add').disabled = prefs.reminders.length >= 20;

    const weather = $('companion-weather');
    weather.hidden = !prefs.modWeather;
    const city = $('weather-city');
    if (document.activeElement !== city) city.value = prefs.weatherCity || '';

    const games = $('companion-games');
    games.hidden = !prefs.modPc;
    const extra = $('game-programs');
    if (document.activeElement !== extra) extra.value = prefs.gamePrograms || '';
    paintLive();
  }

  // O que o personagem está percebendo agora: ajuda a pessoa a confiar que funciona.
  function paintLive() {
    const box = $('companion-live');
    if (!box || !live) return;
    const activity = live.activity, weather = live.weather;
    const rows = [];
    if (activity) {
      rows.push(['Jogo aberto', activity.game || 'Nenhum']);
      rows.push(['Uso contínuo', activity.sessionMinutes+' min']);
      rows.push(['CPU', activity.cpu+'%']);
      rows.push(['Você está', activity.idleSeconds >= 600 ? 'Ausente (ele dorme)' : 'Usando o PC']);
    }
    if (prefs.modWeather) {
      rows.push(['Clima', weather ? weather.temp+'° em '+weather.city+' · chuva '+weather.rainChance+'%'
        : live.weatherError || (prefs.weatherCity ? 'Buscando…' : 'Informe sua cidade')]);
    }
    box.replaceChildren(...rows.map(([label, value]) => {
      const row = ui.create('p', 'companion-live-row');
      row.append(ui.create('span', '', label), ui.create('strong', '', value));
      return row;
    }));
  }

  async function load() {
    try {
      live = await ui.request('/assistant/settings');
      prefs = live.preferences;
      render();
    } catch (error) {ui.message(error.message, true);}
  }

  function watch(active) {
    clearInterval(liveTimer);
    if (!active) return;
    load();
    liveTimer = setInterval(async () => {
      try {live = await ui.request('/assistant/settings'); paintLive();} catch (_) {}
    }, 4000);
  }

  function inspector() {
    const now = ui.group('O que ele está vendo agora');
    const box = ui.create('div');
    box.id = 'companion-live';
    now.append(box, ui.create('p', 'hint', 'Tudo é lido só neste PC. O clima usa o serviço gratuito Open-Meteo com o nome da cidade.'));
    const test = ui.group('Testar no painel');
    test.append(ui.button('Mostrar um lembrete agora', async () => {
      const first = prefs?.reminders.find(item => item.text);
      await ui.request('/assistant/test-reminder', ui.jsonOptions({text:first?.text || ''}));
      ui.message('Olhe o painel: o personagem vai acenar com o lembrete.');
    }, 'quiet'));
    queueMicrotask(paintLive);
    return [now, test];
  }

  function connect(helpers) {
    ui = helpers;
    $('reminder-add').addEventListener('click', () => {
      prefs.reminders.push({id:'r'+Date.now(), text:'', every:60, at:''});
      render();
      const inputs = document.querySelectorAll('#reminder-list .companion-input');
      inputs[inputs.length-3]?.focus();
    });
    $('weather-city').addEventListener('input', event => {prefs.weatherCity = event.target.value.trim(); save();});
    $('game-programs').addEventListener('input', event => {prefs.gamePrograms = event.target.value; save();});
  }

  window.SkyCompanionStudio = {connect, watch, inspector};
})();
