const state = document.getElementById('state');
const hint = document.getElementById('hint');
const desktop = document.getElementById('desktop');
chrome.storage.local.get('desktopAlerts').then(data => {desktop.checked = Boolean(data.desktopAlerts);});
desktop.onchange = () => chrome.storage.local.set({desktopAlerts:desktop.checked});
chrome.runtime.sendMessage({type:'sky-status'}).catch(() => ({ok:false})).then(result => {
  state.dataset.ok = String(result.ok);
  state.lastElementChild.textContent = result.ok ? 'Conectado ao Sky Monitor' : 'Sem conexão';
  hint.textContent = result.ok
    ? 'Deixe o WhatsApp, Gmail, Discord ou Telegram abertos numa aba para ver as não lidas no painel.'
    : result.reason === 'token'
      ? 'Baixe a extensão de novo no Sky Studio, na aba Extensão, e instale este arquivo.'
      : 'O Sky Monitor não está rodando neste PC. Ele abre sozinho ao ligar o Windows.';
});
