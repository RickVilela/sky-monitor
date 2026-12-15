/* Aba Extensão do Sky Studio: instalar a extensão do navegador e ver se ela está conectada. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const SITES = [
    ['whatsapp','WhatsApp Web','https://web.whatsapp.com/','mostra quantas mensagens não lidas você tem'],
    ['gmail','Gmail','https://mail.google.com/','mostra quantos e-mails não lidos você tem'],
    ['discord','Discord','https://discord.com/app','mostra menções e mensagens não lidas'],
    ['telegram','Telegram Web','https://web.telegram.org/','mostra quantas mensagens não lidas você tem'],
    ['claude','Claude','https://claude.ai/','avisa quando uma resposta termina'],
    ['chatgpt','ChatGPT','https://chatgpt.com/','avisa quando uma resposta termina'],
  ];
  let ui, status, timer;

  async function copy(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      ui.message(label+' copiado. Agora cole com Ctrl+V.');
    } catch (_) {
      ui.message('Não foi possível copiar. Selecione o texto e use Ctrl+C.',true);
    }
  }

  function render() {
    if (!status) return;
    const hero = $('ext-hero');
    let state = 'off', title = 'Extensão não instalada', detail = 'Siga os 3 passos abaixo. Leva menos de um minuto.';
    if (status.outdated) {
      state = 'wait';
      title = 'Tem uma versão nova da extensão';
      detail = 'Em chrome://extensions, clique no botão ↻ (recarregar) do cartão “Sky Monitor · Avisos”.';
    } else if (status.connected) {
      state = 'ok';
      title = 'Extensão conectada';
      detail = (status.browser ? 'No '+status.browser : 'No navegador')+' · versão '+status.version+'. Tudo funcionando.';
    } else if (status.everConnected) {
      state = 'wait';
      title = 'Extensão sem sinal';
      detail = 'Abra o Chrome ou o Edge onde ela foi instalada. O sinal volta em até 1 minuto.';
    }
    hero.dataset.state = state;
    $('ext-title').textContent = title;
    $('ext-detail').textContent = detail;
    $('ext-steps').hidden = status.connected;
    $('ext-path').textContent = status.path;

    const sites = $('ext-sites');
    sites.replaceChildren(...SITES.map(([id,name,url,what]) => {
      const site = status.sites[id];
      const row = ui.create('div','ext-site');
      const text = ui.create('div','ext-site-text');
      const info = window.SkyAppIcons?.[id];
      if (info) {
        const icon = ui.create('i','ext-app-icon');
        icon.style.background = info.color;
        icon.innerHTML = info.svg;
        text.append(icon);
      }
      const words = ui.create('div');
      words.append(ui.create('strong','',name),ui.create('small','',what));
      text.append(words);
      const dot = ui.create('i','status-dot');
      let label;
      if (site) {
        dot.dataset.state = 'ok';
        label = ['whatsapp','gmail','discord','telegram'].includes(id) ? (site.count ? site.count+(site.count === 1 ? ' não lida' : ' não lidas') : 'Aberto · nada novo')
          : site.status === 'working' ? 'Respondendo…' : 'Aberto';
      } else {
        label = status.connected ? 'Aba fechada' : '—';
      }
      const right = ui.create('div','ext-site-state');
      right.append(dot,ui.create('span','',label));
      if (!site && status.connected) {
        const open = ui.create('a','button quiet','Abrir');
        open.href = url;
        open.target = '_blank';
        open.rel = 'noopener';
        right.append(open);
      }
      row.append(text,right);
      return row;
    }));
    if (!$('inspector-content').querySelector('#ext-inspector-state')) return;
    paintInspector();
  }

  function paintInspector() {
    const line = $('ext-inspector-state');
    if (!line || !status) return;
    line.firstElementChild.dataset.state = status.connected ? (status.outdated ? 'wait' : 'ok') : '';
    line.lastElementChild.textContent = status.outdated ? 'Conectada · atualização disponível'
      : status.connected ? 'Conectada'+(status.browser ? ' no '+status.browser : '')
      : status.everConnected ? 'Sem sinal no momento' : 'Ainda não instalada';
  }

  async function refresh() {
    try {
      status = await ui.request('/extension/status');
      render();
    } catch (_) {}
  }

  function watch(active) {
    clearInterval(timer);
    if (active) {
      refresh();
      timer = setInterval(refresh,3000);
    }
  }

  function inspector() {
    const box = ui.group('Situação');
    const line = ui.create('p','status-line');
    line.id = 'ext-inspector-state';
    line.append(ui.create('i','status-dot'),ui.create('span','','Verificando…'));
    box.append(line,
      ui.create('p','hint','A extensão manda para o painel só a contagem de não lidas do WhatsApp e o estado das respostas. Nenhuma mensagem é lida.'),
      ui.create('p','hint','Para ligar avisos no Windows quando o Claude ou o ChatGPT terminar, clique no ícone da extensão no navegador.'));
    const help = ui.group('Problemas?');
    help.append(
      ui.create('p','hint','Não aparece “Carregar sem compactação”? Ligue o Modo do desenvolvedor no canto da página de extensões.'),
      ui.create('p','hint','Trocou o Sky Monitor de pasta? Remova a extensão no navegador e faça os 3 passos de novo.'),
      ui.button('Abrir pasta da extensão',openFolder,'quiet','upload'));
    queueMicrotask(paintInspector);
    return [box,help];
  }

  async function openFolder() {
    try {
      const result = await ui.request('/extension/open-folder',ui.jsonOptions({}));
      ui.message('Pasta aberta no Windows. Agora vá para o passo 2.');
      if (status) status.path = result.path;
    } catch (error) {ui.message(error.message,true);}
  }

  function connect(helpers) {
    ui = helpers;
    $('ext-open').addEventListener('click',openFolder);
    $('ext-copy-path').addEventListener('click',() => status && copy(status.path,'Caminho'));
    for (const button of document.querySelectorAll('#extension-panel [data-copy]')) {
      button.addEventListener('click',() => copy(button.dataset.copy,'Endereço'));
    }
  }

  window.SkyExtension = {connect,watch,inspector};
})();
