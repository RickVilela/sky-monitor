/* Ícones dos apps acompanhados (desenhos simplificados, só para identificar cada um). */
(() => {
  const svg = (paths, view = '0 0 24 24') => '<svg viewBox="' + view + '" aria-hidden="true">' + paths + '</svg>';
  const ICONS = {
    whatsapp: {name:'WhatsApp', color:'#25d366', svg:svg(
      '<path fill="#fff" d="M12 3.2a8.7 8.7 0 0 0-7.5 13.1L3.3 20.8l4.6-1.2A8.7 8.7 0 1 0 12 3.2Zm0 1.6a7.1 7.1 0 1 1-3.6 13.2l-.3-.2-2.7.7.7-2.6-.2-.3A7.1 7.1 0 0 1 12 4.8Z"/>' +
      '<path fill="#fff" d="M9.2 7.9c-.2 0-.5 0-.7.3-.3.3-.9.9-.9 2.1s.9 2.5 1 2.6c.1.2 1.8 2.8 4.4 3.8 2.2.9 2.6.7 3.1.6.5 0 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2l-.4-.3-1.6-.8c-.2-.1-.4-.1-.6.1l-.7.9c-.1.2-.3.2-.5.1-.3-.1-1-.4-2-1.2-.7-.7-1.2-1.5-1.3-1.7-.1-.3 0-.4.1-.5l.4-.4.2-.4v-.4l-.7-1.8c-.2-.4-.4-.4-.5-.4h-.4Z"/>')},
    gmail: {name:'Gmail', color:'#ea4335', svg:svg(
      '<path fill="#fff" d="M4 6.5h16v11H4z" opacity=".18"/><path fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round" d="M4 7.5v10h16v-10L12 13.5Z"/>')},
    discord: {name:'Discord', color:'#5865f2', svg:svg(
      '<path fill="#fff" d="M18.6 6.3A15 15 0 0 0 15 5.2l-.5 1a13.6 13.6 0 0 0-5 0l-.5-1a15 15 0 0 0-3.6 1.1C3.1 9.8 2.5 13.2 2.8 16.5a15 15 0 0 0 4.5 2.3l1-1.5-1.6-.8.4-.3a10.6 10.6 0 0 0 9.8 0l.4.3-1.6.8 1 1.5a15 15 0 0 0 4.5-2.3c.4-3.8-.6-7.2-2.6-10.2ZM9.2 14.5c-.9 0-1.6-.8-1.6-1.8s.7-1.8 1.6-1.8 1.6.8 1.6 1.8-.7 1.8-1.6 1.8Zm5.6 0c-.9 0-1.6-.8-1.6-1.8s.7-1.8 1.6-1.8 1.6.8 1.6 1.8-.7 1.8-1.6 1.8Z"/>')},
    telegram: {name:'Telegram', color:'#2aabee', svg:svg(
      '<path fill="#fff" d="m4.5 11.6 13.6-5.3c.6-.2 1.2.2 1 1.1l-2.3 10.9c-.2.8-.6 1-1.3.6l-3.5-2.6-1.7 1.6c-.2.2-.3.3-.7.3l.3-3.6 6.4-5.8c.3-.3-.1-.4-.4-.2l-8 5-3.4-1.1c-.8-.2-.8-.7.1-1Z"/>')},
    claude: {name:'Claude', color:'#d97757', svg:svg(
      '<path fill="#fff" d="M12 3.5 13.3 9l5-2.7-3.1 4.7 5.3.9-5.3 1.1 3.3 4.5-5-2.5L12 20.5 10.6 15l-5 2.6L8.9 13l-5.3-1 5.3-1L5.6 6.4l5 2.7Z"/>')},
    chatgpt: {name:'ChatGPT', color:'#10a37f', svg:svg(
      '<circle cx="12" cy="12" r="6.2" fill="none" stroke="#fff" stroke-width="2"/><circle cx="12" cy="12" r="2.2" fill="#fff"/>')},
    codex: {name:'Codex', color:'#10a37f', svg:svg('<path fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" d="m9 8-4 4 4 4m6-8 4 4-4 4"/>')},
  };
  window.SkyAppIcons = ICONS;
})();
