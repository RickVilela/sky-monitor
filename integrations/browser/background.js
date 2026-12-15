const server = 'http://127.0.0.1:8765';
const names = {claude:'Claude',chatgpt:'ChatGPT',codex:'Codex',whatsapp:'WhatsApp Web',gmail:'Gmail',discord:'Discord',telegram:'Telegram'};
const counters = {'web.whatsapp.com':'whatsapp','mail.google.com':'gmail','discord.com':'discord','web.telegram.org':'telegram'};
const states = ['idle','working','ready','attention'];

// A chave vem dentro do arquivo baixado no Sky Studio (sky-config.json): nada para colar.
async function settings() {
  const saved = await chrome.storage.local.get(['token','desktopAlerts']);
  if (saved.token) return saved;
  try {
    const bundled = await (await fetch(chrome.runtime.getURL('sky-config.json'))).json();
    if (bundled.token) {
      await chrome.storage.local.set({token:bundled.token});
      return {...saved, token:bundled.token};
    }
  } catch (_) {}
  return saved;
}

function origin(url) {
  if (!url) return '';
  const page = new URL(url);
  if (page.hostname === 'claude.ai') return 'claude';
  if (counters[page.hostname]) return counters[page.hostname];
  if (page.hostname === 'chatgpt.com' || page.hostname === 'chat.openai.com') {
    return page.pathname.startsWith('/codex') ? 'codex' : 'chatgpt';
  }
  return '';
}

async function post(path, token, body) {
  const response = await fetch(server+path,{method:'POST', headers:{
    'Authorization':'Bearer '+token,'Content-Type':'application/json',
  }, body:JSON.stringify(body)});
  return response.ok;
}

// Sinal de vida: o Studio mostra "Extensão conectada" enquanto ele chega.
async function ping() {
  const {token} = await settings();
  if (!token) return {ok:false, reason:'token'};
  const browser = navigator.userAgent.includes('Edg/') ? 'Edge' : 'Chrome';
  try {
    return {ok:await post('/extension/ping',token,{version:chrome.runtime.getManifest().version,browser})};
  } catch (_) {
    return {ok:false, reason:'server'};
  }
}

async function report(event, sender) {
  const {token, desktopAlerts} = await settings();
  const source = origin(sender.url);
  if (!token || !source) return false;
  const payload = {source,client:'browser-'+sender.tab.id,
    status:states.includes(event.status) ? event.status : 'idle'};
  if (Object.values(counters).includes(source)) payload.count = Math.max(0,Math.min(9999,Number(event.count) || 0));
  const ok = await post('/assistant/event',token,payload);
  if (ok && desktopAlerts && event.changed && !Object.values(counters).includes(source) &&
      (payload.status === 'ready' || payload.status === 'attention')) {
    await chrome.notifications.create({
      type:'basic', iconUrl:'icon.png', title:names[source],
      message:payload.status === 'ready' ? 'A tarefa terminou.' : 'Precisa da sua atenção.',
    });
  }
  return ok;
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create('sky-ping',{periodInMinutes:1});
  ping();
});
chrome.runtime.onStartup.addListener(ping);
chrome.alarms.onAlarm.addListener(alarm => {if (alarm.name === 'sky-ping') ping();});

chrome.runtime.onMessage.addListener((data,sender,respond) => {
  if (data.type === 'sky-status' && sender.url === chrome.runtime.getURL('popup.html')) {
    ping().then(respond,() => respond({ok:false, reason:'server'}));
    return true;
  }
  if (data.type !== 'sky-event' || !sender.tab) return false;
  report(data,sender).then(ok=>respond({ok}),()=>respond({ok:false}));
  return true;
});
