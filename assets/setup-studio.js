/* Primeiros passos: tutorial guiado com checklist que se marca sozinho. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  let ui, status, timer, openStep = '', go;

  const copyButton = (label, text) => ui.button(label, async () => {
    try {await navigator.clipboard.writeText(text); ui.message('Copiado. Agora cole com Ctrl+V.');}
    catch (_) {ui.message('Selecione o texto e use Ctrl+C.', true);}
  }, 'quiet');

  const link = (label, href) => {
    const a = ui.create('a', 'button quiet', label);
    a.href = href; a.target = '_blank'; a.rel = 'noopener';
    return a;
  };

  const p = text => ui.create('p', '', text);
  const list = items => {
    const ol = ui.create('ol', 'setup-substeps');
    for (const item of items) ol.append(ui.create('li', '', item));
    return ol;
  };

  // Cada passo: título, por que importa e como fazer. O "feito" vem do servidor.
  const STEPS = {
    autostart: {
      title: 'Ligar o Sky Monitor junto com o Windows',
      why: 'Assim você nunca precisa abrir nada: ao ligar o PC, o painel do celular volta sozinho.',
      body: () => [p('Clique no botão. É só uma vez.'),
        ui.button('Ligar início automático', async () => {
          const result = await ui.request('/setup/autostart', ui.jsonOptions({}));
          ui.message(result.done ? 'Pronto! O Sky Monitor vai abrir sozinho com o Windows.' : 'Não deu certo. Rode o instalar.bat de novo.', !result.done);
          refresh();
        }, 'primary')],
    },
    phone: {
      title: 'Abrir o painel no celular ou tablet',
      why: () => device() === 'iphone'
        ? 'No iPhone e no iPad o painel abre pelo Safari, como um app na Tela de Início.'
        : 'No Android o painel abre pelo app Fully Kiosk Browser. A versão grátis funciona; a PLUS (paga uma vez só) dá a melhor experiência.',
      body: () => {
        const url = status?.urls[0] || '';
        const box = ui.create('code', 'setup-code', url || 'Conecte o PC à rede para ver o endereço.');
        const steps = device() === 'iphone' ? [
          'Deixe o iPhone/iPad no mesmo Wi-Fi do PC.',
          'Abra o Safari e digite o endereço abaixo.',
          'Toque em Compartilhar (quadrado com seta) → Adicionar à Tela de Início → Adicionar.',
          'Abra o Sky Monitor pelo ícone novo na Tela de Início: ele abre em tela cheia. Este item fica verde sozinho.',
        ] : [
          'Deixe o celular no mesmo Wi-Fi do PC.',
          'Instale o Fully Kiosk Browser pela Play Store e abra.',
          'Deslize da borda esquerda da tela para abrir o menu e toque em Settings.',
          'Em Web Content Settings → Start URL, cole o endereço abaixo.',
          'Volte para o início do Fully. Este item fica verde sozinho.',
        ];
        return [devicePicker(), list(steps), box, url ? copyButton('Copiar endereço', url) : '', troubleshoot()];
      },
    },
    'screen-off': {
      title: () => device() === 'iphone' ? 'Ajustar o iPhone/iPad para funcionar sozinho' : 'Configurar o Fully para funcionar sozinho',
      why: () => device() === 'iphone'
        ? 'São ajustes de uma vez só, nos Ajustes do iPhone/iPad. Marque cada um conforme for fazendo.'
        : 'São ajustes de uma vez só. Marque cada um conforme for fazendo. Os nomes ficam no menu Settings do Fully (em inglês).',
      body: () => device() === 'iphone'
        ? [checklist(IPHONE, 'skyIphoneChecks'),
          p('No iPhone, uma página não consegue desligar a tela. Quando o PC desliga, o painel fica todo preto: nos modelos com tela OLED (iPhone X em diante, menos XR e 11) isso parece tela apagada.'),
          p('Depois de reiniciar o iPhone/iPad, toque uma vez no ícone do Sky Monitor para reabrir o painel.')]
        : [checklist(FULLY, 'skyFullyChecks'),
          p('Este item fica verde sozinho quando o Fully libera o controle da tela (os dois itens PLUS de “Tela”). Sem a PLUS, a tela fica toda preta quando o PC desliga, o que no AMOLED parece apagada.')],
    },
    mount: {
      title: 'Montar o celular no gabinete',
      why: 'Fixo, sempre carregando e com a bateria protegida: assim ele pode ficar ligado por anos.',
      body: () => [checklist(MOUNT, 'skyMountChecks'),
        p('Sem a proteção de carregamento, a bateria fica sempre em 100% e esquentando, o que pode estufá-la com o tempo.')],
    },
    sensors: {
      title: 'Mostrar as temperaturas da CPU e da GPU',
      why: 'O Windows não informa temperaturas sozinho. O LibreHardwareMonitor faz isso.',
      body: () => [list([
        'Baixe e abra o LibreHardwareMonitor.',
        'No menu Options, marque Run On Windows Startup e Start Minimized.',
        'No menu Options → Remote Web Server, clique em Run.',
      ]), link('Baixar LibreHardwareMonitor', 'https://github.com/LibreHardwareMonitor/LibreHardwareMonitor/releases')],
    },
    audio: {
      title: 'Visualizador de música',
      why: 'O espectro e a dancinha do personagem seguem o som do PC.',
      body: () => [p('Toque qualquer música no PC. Se este item não ficar verde, abra a aba Áudio e ligue "Ativar visualizador".'),
        ui.button('Abrir aba Áudio', () => go('audio'), 'quiet')],
    },
    extension: {
      title: 'Avisos do WhatsApp Web, Claude e ChatGPT',
      why: 'Mostra no painel as mensagens não lidas e quando uma resposta termina.',
      body: () => [p('A aba Extensão tem os 3 passos com botões.'), ui.button('Abrir aba Extensão', () => go('extension'), 'primary')],
    },
  };

  // Ajustes do Fully, agrupados como aparecem no menu Settings. "plus" = só na licença paga.
  const FULLY = [
    ['Painel em tela cheia', [
      ['Toolbars & Appearance → Hide Status Bar: ligado', false],
      ['Toolbars & Appearance → Hide Navigation Bar: ligado', false],
      ['Toolbars & Appearance → Show Action Bar: desligado', false],
      ['Device Management → Screen Orientation: Portrait (em pé) ou Auto', false],
    ]],
    ['Vídeos e animações', [
      ['Web Content Settings → Autoplay Videos: ligado', false],
      ['Advanced Web Settings → Enable Hardware Acceleration: ligado', false],
    ]],
    ['Sempre ligado e sempre conectado', [
      ['Device Management → Keep Screen On: ligado', false],
      ['Device Management → Launch on Boot: ligado (abre o Fully quando o celular liga)', false],
      ['Web Auto Reload → Auto Reload on Network Reconnect: ligado', false],
      ['Web Auto Reload → Auto Reload on Page Error: ligado (ou “Reload on Error”)', false],
      ['Android → Configurações → Bateria → Fully Kiosk: “Sem restrições”', false],
    ]],
    ['Tela apaga com o PC desligado', [
      ['Advanced Web Settings → Enable JavaScript Interface: ligado', true],
      ['Device Management → Device Admin (ou “Enable Device Admin”): ligado', true],
      ['Power Settings → Prevent Sleep while Screen Off: ligado (sem isto o celular dorme, perde o Wi-Fi e não acende quando o PC liga)', true],
      ['Android → Wi-Fi → Avançado → Manter Wi-Fi ligado durante a suspensão: Sempre (se o seu celular tiver essa opção)', false],
      ['Screensaver / Motion Detection: desligados (o Sky Monitor controla a tela)', false],
    ]],
  ];

  function troubleshoot() {
    const details = ui.create('details', 'setup-help');
    details.append(ui.create('summary', '', 'Não abriu no celular? Veja o que conferir'),
      list([
        'O celular está no mesmo Wi-Fi do PC (não nos dados móveis).',
        'No Windows: Configurações → Rede e Internet → propriedades da sua conexão → Perfil de rede: Privada. Em rede “Pública”, o Windows bloqueia o celular.',
        'Na instalação, aceite o pedido de permissão do Windows (firewall). Recusou? Rode o instalar.bat de novo e clique em Sim.',
        'Digite o endereço exatamente como aparece aqui, com o número da porta no final.',
      ]));
    return details;
  }

  const MOUNT = [
    ['Fixar', [
      ['Limpe com álcool o ponto do gabinete e o verso do celular (ou da capinha)', false],
      ['Prenda com fita dupla face 3M (tipo VHB). Duas tiras nas pontas bastam', false],
      ['Longe da saída de ar quente da placa de vídeo e sem tampar ventoinhas', false],
    ]],
    ['Energia', [
      ['Cabo USB ligado o tempo todo: numa ponta o PC, na outra o celular', false],
      ['Use uma porta USB interna ou traseira, para o cabo não ficar à mostra', false],
    ]],
    ['Proteção da bateria (recomendado)', [
      ['Samsung: Configurações → Bateria → Proteção da bateria → ligada (para em 85%)', false],
      ['Outros Android: procure “Proteção da bateria” ou “Carregamento otimizado” em Bateria', false],
      ['iPhone: Ajustes → Bateria → Carregamento → Limite de 80% (ou Carregamento Otimizado)', false],
    ]],
  ];
  const IPHONE = [
    ['Tela cheia (sem a barra do Safari)', [
      ['No iPhone, abra o endereço do painel no Safari (o mesmo que aparece aqui no Studio)', false],
      ['Toque em Compartilhar (quadrado com a seta para cima) → “Adicionar à Tela de Início” → Adicionar', false],
      ['Abra sempre pelo ícone novo do Sky Monitor: ele abre em tela cheia, sem barra', false],
    ]],
    ['Tela sempre acesa', [
      ['Ajustes → Tela e Brilho → Bloqueio Automático: Nunca', false],
      ['Ajustes → Bateria → Modo de Pouca Energia: desligado (ele força o bloqueio da tela)', false],
    ]],
    ['Ficar só no painel', [
      ['Ajustes → Acessibilidade → Acesso Guiado: ligado (defina um código)', false],
      ['Abra o Sky Monitor e toque 3 vezes no botão lateral (ou de Início) → Iniciar', false],
    ]],
    ['Sem interrupções', [
      ['Central de Controle → Foco → Não Perturbe: ligado (esconde notificações sobre o painel)', false],
      ['Ajustes → Geral → Atualização em 2º Plano: deixe ligada para o Safari', false],
    ]],
  ];
  let chosen = '';
  // A escolha da pessoa vale; sem escolha, segue o aparelho que abriu o painel.
  function device() {
    if (!chosen) {try {chosen = localStorage.skyDevice || '';} catch (_) {}}
    return chosen || (status?.iphoneSeen ? 'iphone' : 'android');
  }
  function devicePicker() {
    const row = ui.create('div', 'device-picker');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Tipo de aparelho');
    for (const [id, label] of [['android', '🤖 Android'], ['iphone', '📱 iPhone / iPad']]) {
      const b = ui.create('button', 'device-option', label);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(device() === id));
      b.onclick = () => {chosen = id; try {localStorage.skyDevice = id;} catch (_) {} render();};
      row.append(b);
    }
    return row;
  }
  // Montagem: pronta quando "Fixar" e "Energia" estiverem marcados (proteção da bateria é só do aparelho dela).
  function mountDone() {
    return allChecked(MOUNT.slice(0, 2), 'skyMountChecks');
  }
  function allChecked(groups, key) {
    let saved = {};
    try {saved = JSON.parse(localStorage[key] || '{}') || {};} catch (_) {}
    return groups.every(([, items]) => items.every(([label]) => saved[label]));
  }

  function checklist(FULLY, storageKey) {
    let saved = {};
    try {saved = JSON.parse(localStorage[storageKey] || '{}') || {};} catch (_) {}
    const wrap = ui.create('div', 'fully-checklist');
    for (const [group, items] of FULLY) {
      wrap.append(ui.create('h4', '', group));
      for (const [label, plus] of items) {
        const row = ui.create('label', 'fully-check');
        const box = ui.create('input');
        box.type = 'checkbox';
        box.checked = Boolean(saved[label]);
        box.onchange = () => {
          saved[label] = box.checked;
          try {localStorage[storageKey] = JSON.stringify(saved);} catch (_) {}
          count.textContent = progress();
          if (storageKey === 'skyIphoneChecks' || storageKey === 'skyMountChecks') render();
        };
        const text = ui.create('span', '', label);
        if (plus) text.append(ui.create('em', 'plus-tag', 'PLUS'));
        row.append(box, text);
        wrap.append(row);
      }
    }
    const total = FULLY.reduce((sum, [, items]) => sum + items.length, 0);
    const progress = () => Object.values(saved).filter(Boolean).length + ' de ' + total + ' ajustes marcados';
    const count = ui.create('p', 'fully-count', progress());
    wrap.prepend(count);
    const tip = ui.create('p', 'hint', {
      skyIphoneChecks:'Não achou algum ajuste? Use a busca no topo do app Ajustes.',
      skyMountChecks:'A fita 3M VHB segura bem e sai sem marcas puxando devagar, de lado.',
    }[storageKey] || 'Não achou algum nome? Use a lupa (busca) no topo do menu Settings do Fully e digite o nome em inglês.');
    wrap.append(tip);
    return wrap;
  }

  function render() {
    if (!status) return;
    // No iPhone, o ajuste da tela é manual: fica pronto quando todos os itens forem marcados.
    const steps = status.steps.map(step => step.id === 'screen-off' && device() === 'iphone'
      ? {...step, done: allChecked(IPHONE, 'skyIphoneChecks')}
      : step.id === 'mount' ? {...step, done: mountDone()} : step);
    const required = steps.filter(step => !step.optional);
    const done = steps.filter(step => step.done).length;
    $('setup-progress-label').textContent = done + ' de ' + steps.length + ' prontos';
    $('setup-progress-bar').style.width = (done / steps.length * 100) + '%';
    const essentials = required.every(step => step.done);
    $('setup-title').textContent = essentials ? 'O essencial está pronto 🎉' : 'Vamos configurar em poucos minutos';
    $('setup-detail').textContent = essentials
      ? 'O painel já funciona sozinho. Os itens opcionais deixam tudo mais completo.'
      : 'Siga os itens na ordem. Cada um fica verde sozinho quando estiver certo.';
    if (!openStep || steps.find(step => step.id === openStep)?.done) {
      openStep = steps.find(step => !step.done)?.id || '';
    }
    const container = $('setup-steps');
    networkWarning(container);
    container.replaceChildren(...steps.map((step, index) => {
      const info = STEPS[step.id];
      const item = ui.create('section', 'setup-step');
      item.dataset.done = String(step.done);
      item.dataset.open = String(step.id === openStep);
      const head = ui.create('button', 'setup-step-head');
      head.type = 'button';
      head.setAttribute('aria-expanded', String(step.id === openStep));
      const mark = ui.create('span', 'setup-mark', step.done ? '✓' : String(index + 1));
      const text = ui.create('span', 'setup-step-text');
      const pick = value => typeof value === 'function' ? value() : value;
      text.append(ui.create('strong', '', pick(info.title)), ui.create('small', '', step.done ? 'Pronto' : step.optional ? 'Opcional' : 'Necessário'));
      head.append(mark, text);
      head.onclick = () => {openStep = step.id === openStep ? '-' : step.id; render();};
      item.append(head);
      if (step.id === openStep) {
        const body = ui.create('div', 'setup-step-body');
        body.append(ui.create('p', 'setup-why', pick(info.why)), ...info.body().filter(Boolean));
        item.append(body);
      }
      return item;
    }));
    const summary = $('setup-summary');
    if (summary) {
      summary.firstElementChild.dataset.state = essentials ? 'ok' : 'wait';
      summary.lastElementChild.textContent = done + ' de ' + steps.length + ' prontos';
    }
    window.dispatchEvent(new CustomEvent('sky-setup', {detail: {done, total: steps.length, essentials}}));
  }

  // Rede "Pública" no Windows: o firewall bloqueia o celular (comum depois de atualização do Windows).
  function networkWarning(container) {
    let box = $('setup-network');
    const names = status.publicNetworks || [];
    if (!names.length) {box?.remove(); return;}
    if (!box) {
      box = ui.create('div', 'network-alert');
      box.id = 'setup-network';
      box.setAttribute('role', 'alert');
      container.before(box);
    }
    const key = names.join('|');
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.replaceChildren(
      ui.create('strong', '', '⚠️ O Windows está bloqueando o celular'),
      ui.create('p', '', 'A rede “' + names.join('”, “') + '” está como Pública. Nesse modo o Windows não deixa o celular falar com o PC e o painel mostra “address unreachable”. Isso costuma acontecer depois de uma atualização do Windows ou ao trocar de roteador.'),
      list([
        'Abra Configurações → Rede e Internet.',
        'Clique na sua conexão (Wi-Fi ou Ethernet).',
        'Em “Tipo de perfil de rede”, marque Rede privada.',
        'Recarregue o painel no celular. Este aviso some sozinho.',
      ]));
    const open = ui.create('button', 'button', 'Abrir configurações de rede');
    open.type = 'button';
    open.onclick = () => ui.request('/setup/open-network', {method: 'POST'}).catch(() => {});
    box.append(open);
  }

  async function refresh() {
    try {status = await ui.request('/setup/status'); render();} catch (_) {}
  }

  function watch(active) {
    clearInterval(timer);
    if (active) {refresh(); timer = setInterval(refresh, 3000);}
  }

  function inspector() {
    const box = ui.group('Seu progresso');
    const line = ui.create('p', 'status-line');
    line.id = 'setup-summary';
    line.append(ui.create('i', 'status-dot'), ui.create('span', '', 'Verificando…'));
    const usb = ui.group('Abre uma janela do celular sozinha?');
    usb.append(ui.create('p', 'hint', 'É o Windows abrindo o celular quando o USB reconecta. Para parar:'),
      list(['Abra Configurações do Windows → Dispositivos → Reprodução Automática.',
        'Em "Telefone" (ou no nome do seu celular), escolha "Não executar nenhuma ação".']),
      ui.create('p', 'hint', 'Outra opção: no celular, na notificação de USB, escolha "Somente carregar".'));
    box.append(line, ui.create('p', 'hint', 'Os itens se marcam sozinhos quando o Sky Monitor detecta que estão funcionando.'));
    queueMicrotask(render);
    return [support(), window.SkyUpdates ? SkyUpdates.group(ui) : '', box, usb].filter(Boolean);
  }

  // Suporte: o e-mail abre pronto com o diagnóstico e os últimos erros do log.
  function support() {
    const box = ui.group('Suporte');
    box.append(ui.create('p', 'hint', 'O Sky Monitor está em versão de testes (beta). Achou um erro ou travou em algum passo? Fale com a gente.'));
    let report;
    const load = async () => report || (report = await ui.request('/support/report'));
    const body = (data, full) => {
      const problems = full ? data.problems : data.problems.slice(-8);
      return 'Descreva o que aconteceu:\n\n\nO que você esperava:\n\n\n' +
        '---- Diagnóstico gerado pelo Sky Studio ----\n' + data.summary.join('\n') +
        '\n\nÚltimos avisos e erros:\n' + (problems.length ? problems.join('\n') : '(nenhum)');
    };
    box.append(ui.button('Enviar e-mail ao suporte', async () => {
      try {
        report = null;
        const data = await load();
        let text = body(data, false);
        if (text.length > 1700) text = text.slice(0, 1700) + '\n[…]';  // limite dos links de e-mail no Windows
        location.href = 'mailto:' + data.email + '?subject=' + encodeURIComponent('[Sky Monitor ' + data.version + '] Suporte') +
          '&body=' + encodeURIComponent(text);
        ui.message('Seu e-mail abriu com o diagnóstico. Descreva o problema e envie.');
      } catch (error) {ui.message(error.message, true);}
    }, 'primary'),
    ui.button('Copiar diagnóstico completo', async () => {
      try {
        report = null;
        await navigator.clipboard.writeText(body(await load(), true));
        ui.message('Diagnóstico copiado. Cole no e-mail se ele não abrir sozinho.');
      } catch (error) {ui.message('Não foi possível copiar.', true);}
    }, 'quiet'),
    ui.button('Abrir pasta dos registros', async () => {
      await ui.request('/support/open-logs', ui.jsonOptions({}));
      ui.message('Anexe o arquivo sky-server.log ao e-mail, se quiser mandar tudo.');
    }, 'quiet'),
    ui.create('p', 'hint', 'O diagnóstico não inclui suas mensagens, sua chave nem e-mails. Você vê tudo antes de enviar.'));
    return box;
  }

  async function firstRun() {
    try {
      const result = await ui.request('/setup/status');
      return result.steps.some(step => !step.optional && !step.done);
    } catch (_) {return false;}
  }

  function connect(helpers, navigate) {
    ui = helpers;
    go = navigate;
  }

  window.SkySetup = {connect, watch, inspector, firstRun};
})();
