/* O "cérebro" do personagem: decide o que ele faz e fala, conforme o PC, o dia e a personalidade.
   Para mudar ou traduzir falas, edite LINES. {x} é trocado pelo valor do momento. */
(() => {
  'use strict';
  const MS = {wave:3000, spin:2400, jump:2400, stretch:3800, lookaround:4000, dance:5000, nod:2600, celebrate:2600, attention:2400};
  // Intervalo entre ações espontâneas, em segundos, por personalidade.
  const PACE = {animado:[25,60], fofo:[30,70], sarcastico:[40,90], calmo:[90,180]};

  const LINES = {
    animado: {
      morning:[['Bom dia! ☀️','Bora fazer um dia incrível!']], afternoon:[['Boa tarde! 👋','Que bom te ver!']],
      evening:[['Boa noite! 🌙','Partiu aproveitar a noite?']],
      random:[['Oi! 👋','Passando pra dar um alô'],['Wheee! 🌀','Um giro pra animar'],['Hop, hop!','Pulando de alegria'],
        ['Dancinha! 💃','Ninguém está olhando'],['Isso aí! 👍','Mandando bem hoje']],
      music:[['Que som! 🎧','Não consigo parar de dançar'],['Aumenta aí! 🎶','Esse beat é bom']],
      late:[['Que soninho… 😴','Já está tarde, hein?']],
      hot:[['Tá quente aqui! 🥵','{x}° — cadê o ventilador?']],
      cpu:[['Tô suando! 💦','CPU a {x}%']],
      gameStart:[['Bora jogar! 🎮','{x}']], game:[['Vai, vai, vai! 🎮','{x} há {m} min']],
      gameLong:[['Pausa rápida? 🎮','{m} min de {x}. Bebe uma água!']],
      session:[['Ei, faz uma pausa! 🙆','Você está há {x} sem parar']],
      back:[['Voltou! 🎉','Senti sua falta']],
      rain:[['Vai chover! ☔','{x}% de chance hoje em {c}']], sun:[['Dia de sol! 😎','{x}° em {c}']],
      cold:[['Brrr! 🥶','{x}° em {c}. Pega um casaco']], heat:[['Que calor! 🌡️','{x}° em {c}']],
    },
    fofo: {
      morning:[['Bom diaaa 🌸','Dormiu bem?']], afternoon:[['Oi, oi! 💕','Tava com saudade']],
      evening:[['Boa noitinha 🌙','Como foi seu dia?']],
      random:[['Oiê! 🥰','Só queria dizer oi'],['Abraço! 🤗','Você é demais'],['Eba! ✨','Que dia gostoso'],
        ['Hihi 💫','Dei uma voltinha']],
      music:[['Amei essa! 🎶','Dancinha fofa']], late:[['Tá tardinho… 🥱','Vai descansar, tá?']],
      hot:[['Tô derretendo 🫠','{x}° aqui dentro']], cpu:[['Ufa, que esforço 😵','CPU a {x}%']],
      gameStart:[['Vamos jogar? 🎮','{x}, que legal!']], game:[['Torcendo por você! 💖','{x}']],
      gameLong:[['Já são {m} min 🥺','Que tal uma pausinha?']],
      session:[['Descansa um pouquinho 💕','{x} seguidos no PC']], back:[['Você voltou! 🥳','Que alegria']],
      rain:[['Vai chover 🌧️','Leva o guarda-chuva! ({x}%)']], sun:[['Solzinho! 🌞','{x}° em {c}']],
      cold:[['Friozinho 🧣','{x}° em {c}']], heat:[['Calorzão 🍦','{x}° em {c}']],
    },
    sarcastico: {
      morning:[['Ah, acordou. ☕','Que milagre.']], afternoon:[['Boa tarde…','Achei que não vinha.']],
      evening:[['Noite de novo.','E lá vamos nós.']],
      random:[['Tô aqui ó. 🙄','Fingindo trabalhar'],['Olha eu girando.','Impressionado?'],['Uau. Que emoção.','Nada acontecendo'],
        ['Hmm… 👀','Vigiando suas abas']],
      music:[['Gosto duvidoso… 🎧','mas vou dançar mesmo assim']], late:[['Dormir é pra fracos?','Já passou da hora']],
      hot:[['Isso é um forno?','{x}° de pura eficiência']], cpu:[['Calma, campeão.','CPU a {x}%']],
      gameStart:[['Ah, {x}. Clássico.','Tenta não perder']], game:[['Ainda no {x}?','{m} min. Ok.']],
      gameLong:[['{m} min de {x}.','A vida lá fora te espera']],
      session:[['{x} sem levantar.','Sua coluna manda lembranças']], back:[['Ah, voltou.','Nem senti falta. Mentira.']],
      rain:[['Chuva hoje. ☔','{x}% — não diga que não avisei']], sun:[['Sol lá fora.','Mas você vai ficar aqui, né?']],
      cold:[['{x}° lá fora.','Ótimo motivo pra ficar no PC']], heat:[['{x}° lá fora.','O PC agradece o ar-condicionado']],
    },
    calmo: {
      morning:[['Bom dia.','Tudo tranquilo por aqui']], afternoon:[['Boa tarde.','Tudo em ordem']],
      evening:[['Boa noite.','Tudo em ordem']],
      random:[['Tudo em ordem.','Sistema estável'],['Respira fundo.','Um momento de calma']],
      music:[['Boa música.','Acompanhando o ritmo']], late:[['Já é tarde.','Considere descansar']],
      hot:[['Temperatura alta.','{x}°']], cpu:[['PC exigido.','CPU a {x}%']],
      gameStart:[['Bom jogo.','{x}']], game:[['Em jogo.','{x}']], gameLong:[['Pausa sugerida.','{m} min de jogo']],
      session:[['Hora de uma pausa.','{x} de uso contínuo']], back:[['Bem-vindo de volta.','']],
      rain:[['Previsão de chuva.','{x}% em {c}']], sun:[['Tempo aberto.','{x}° em {c}']],
      cold:[['Frio lá fora.','{x}° em {c}']], heat:[['Calor lá fora.','{x}° em {c}']],
    },
  };
  // Ação do corpo para cada situação.
  const MOVES = {morning:'wave', afternoon:'wave', evening:'wave', music:'dance', late:'stretch', hot:'lookaround',
    cpu:'lookaround', gameStart:'celebrate', game:'jump', gameLong:'stretch', session:'stretch', back:'celebrate',
    rain:'lookaround', sun:'spin', cold:'nod', heat:'stretch', reminder:'wave'};
  const RANDOM_MOVES = ['wave','spin','jump','dance','nod','lookaround'];

  const pick = list => list[Math.floor(Math.random()*list.length)];
  const fill = (text, values) => text.replace(/\{(\w)\}/g, (_, key) => values[key] ?? '');
  const hours = minutes => minutes >= 60 ? Math.floor(minutes/60)+'h'+(minutes%60 ? String(minutes%60).padStart(2,'0') : '') : minutes+' min';

  let nextAt = Date.now()+6000, greeted = false, lastGame = '', lastSession = 0, lastWeather = 0, wasAway = false;
  let lastReminder = '', lastKind = '';

  function say(state, situation, values, now) {
    const bank = LINES[state.personality] || LINES.animado;
    const [title, details] = pick(bank[situation] || bank.random);
    let kind = MOVES[situation] || pick(RANDOM_MOVES.filter(move => move !== lastKind));
    lastKind = kind;
    return {kind, at:now, until:now+MS[kind], title:fill(title, values), details:fill(details, values)};
  }

  // Estado contínuo (não é uma ação): dormindo quando o PC está parado.
  function status(state) {
    const activity = state.activity;
    if (state.modules?.modPc && activity && activity.idleSeconds >= 600 && !activity.game) {
      return {mood:'sleep', title:'Zzz… 😴', details:'Acordo quando você voltar'};
    }
    if (state.modules?.modPc && activity?.game) {
      return {mood:'focus', title:activity.game, details:'Jogando há '+hours(activity.gameMinutes)};
    }
    return null;
  }

  // Decide a próxima ação. "busy" = há algo mais importante na tela (aviso, alerta, foco).
  function next(state, now, busy) {
    const mods = state.modules || {};
    const activity = state.activity;
    const reminder = state.reminder;
    // Lembrete: aparece na hora, mesmo com outra coisa na tela.
    if (reminder && reminder.at+'' !== lastReminder) {
      lastReminder = reminder.at+'';
      return {kind:'wave', at:now, until:now+8000, title:reminder.text, details:'Lembrete', reminder:true};
    }
    if (busy || now < nextAt) return null;
    const [low, high] = PACE[state.personality] || PACE.animado;
    nextAt = now+(low+Math.random()*(high-low))*1000;
    const hour = new Date(now).getHours();
    const temps = Object.values(state.latest || {}).filter(value => value != null);
    const hottest = temps.length ? Math.max(...temps) : 0;

    if (mods.modPc && activity) {
      if (activity.idleSeconds >= 600) {wasAway = true; return null;}
      if (wasAway && activity.idleSeconds < 30) {wasAway = false; return say(state, 'back', {}, now);}
      if (activity.game && activity.game !== lastGame) {lastGame = activity.game; return say(state, 'gameStart', {x:activity.game}, now);}
      if (!activity.game) lastGame = '';
      if (activity.game && activity.gameMinutes >= 90 && activity.gameMinutes % 60 < 2) {
        return say(state, 'gameLong', {x:activity.game, m:activity.gameMinutes}, now);
      }
      if (activity.game) return say(state, 'game', {x:activity.game, m:activity.gameMinutes}, now);
      if (hottest >= 80 && Math.random() < .5) return say(state, 'hot', {x:Math.round(hottest)}, now);
      if (activity.cpu >= 85 && Math.random() < .5) return say(state, 'cpu', {x:activity.cpu}, now);
    }
    if (mods.modRoutine) {
      if (!greeted) {
        greeted = true;
        return say(state, hour < 12 && hour >= 5 ? 'morning' : hour < 18 && hour >= 12 ? 'afternoon' : 'evening', {}, now);
      }
      if (activity && activity.sessionMinutes >= 120 && activity.sessionMinutes-lastSession >= 60) {
        lastSession = activity.sessionMinutes;
        return say(state, 'session', {x:hours(activity.sessionMinutes)}, now);
      }
      if ((hour >= 23 || hour < 5) && Math.random() < .4) return say(state, 'late', {}, now);
    }
    if (mods.modMusic && state.headphones && Math.random() < .6) return say(state, 'music', {}, now);
    const weather = state.weather;
    if (mods.modWeather && weather && now-lastWeather > 40*60000 && Math.random() < .5) {
      lastWeather = now;
      const situation = weather.rainChance >= 50 || weather.kind === 'rain' || weather.kind === 'storm' ? 'rain'
        : weather.temp <= 14 ? 'cold' : weather.temp >= 30 ? 'heat' : weather.kind === 'sun' ? 'sun' : '';
      if (situation) {
        return say(state, situation, {x:situation === 'rain' ? weather.rainChance : weather.temp, c:weather.city}, now);
      }
    }
    return say(state, 'random', {}, now);
  }

  window.SkyCompanion = {next, status, personalities:Object.keys(LINES)};
})();
