(() => {
  const ids = ['clock', 'cpu', 'gpu', 'ram', 'disk', 'audio', 'assistant', 'history'];
  const labels = {clock: 'Relógio', cpu: 'Processador', gpu: 'Placa de vídeo', ram: 'Memória', disk: 'SSD / Sistema',
    audio: 'Visualizador', assistant: 'Robô', history: 'Temperaturas'};
  const box = (x, y, w, h) => ({x, y, w, h});
  const base = {
    clock: box(6, 9, 88, 14), cpu: box(7, 53, 86, 11), gpu: box(7, 65, 86, 11),
    ram: box(7, 77, 42, 8), disk: box(51, 77, 42, 8), audio: box(8, 86, 84, 8),
    assistant:box(7,26.5,86,15), history:box(7,42.5,86,10),
  };
  const gallery = [
    {name:'Ocean', detail:'Telemetria empilhada', color:'#6ce5ff', wall:'aurora', clockStyle:'shadow', cardStyle:'glass', dim:25, opacity:75, layout:base},
    {name:'Radeon', detail:'Painel de alto contraste', color:'#ff607f', wall:'neon', clockStyle:'card', cardStyle:'tech', dim:35, opacity:85,
      layout:{...base, clock:box(7, 12, 86, 14), cpu:box(5, 61, 44, 15), gpu:box(51, 61, 44, 15), ram:box(5, 77, 44, 8), disk:box(51, 77, 44, 8)}},
    {name:'Intel', detail:'Instrumentos técnicos', color:'#42beff', wall:'aurora', clockStyle:'neon', cardStyle:'tech', dim:30, opacity:85,
      layout:{...base, clock:box(6, 8, 88, 14), cpu:box(7, 46, 86, 12), gpu:box(7, 60, 86, 12), ram:box(7, 74, 86, 7), disk:box(7, 82, 86, 7), audio:box(10, 90, 80, 6), assistant:box(7,23,86,13), history:box(7,37,86,8)}},
    {name:'Cyberpunk', detail:'Relógio neon e espaço para áudio', color:'#e49eff', wall:'neon', clockStyle:'neon', cardStyle:'glass', dim:35, opacity:75,
      layout:{...base, clock:box(6, 8, 88, 13), cpu:box(7, 62, 86, 9), gpu:box(7, 72, 86, 9), ram:box(7, 82, 42, 7), disk:box(51, 82, 42, 7), audio:box(13, 34, 74, 26), assistant:box(7,22,86,11), history:box(7,90,86,8)}},
    {name:'Minimal', detail:'Relógio leve e cartões compactos', color:'#f6eadf', wall:'aurora', clockStyle:'shadow', cardStyle:'minimal', dim:45, opacity:60,
      layout:{...base, clock:box(6, 19, 88, 12), cpu:box(7, 63, 42, 12), gpu:box(51, 63, 42, 12), ram:box(7, 77, 42, 8), disk:box(51, 77, 42, 8), assistant:box(7,32,86,14), history:box(7,47,86,9)}},
    {name:'AMOLED', detail:'Mostrador analógico e fundo escuro', color:'#f1eaff', wall:'black', clockType:'analog', clockStyle:'shadow', cardStyle:'minimal', dim:65, opacity:95,
      layout:{...base, clock:box(15, 10, 70, 32), cpu:box(7, 54, 86, 10), gpu:box(7, 65, 86, 10), assistant:box(7,43,86,10), history:box(7,86,86,6), audio:box(8,93,84,6)}},
  ];
  const legacy = {clock:'clockBlock', cpu:'cpuBlock', gpu:'gpuBlock', ram:'memoryBlock', disk:'memoryBlock'};
  const defaults = {clockType:'digital', clockFont:'manrope', clockFormat:'24', clockSeconds:false, clockDate:true, clockFace:'marks'};
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const fit = ({x, y, w, h}) => {
    w = clamp(w, 12, 100);
    h = clamp(h, 5, 100);
    const round = v => Math.round(v * 100) / 100;
    return {x:round(clamp(x, 0, 100-w)), y:round(clamp(y, 0, 100-h)), w:round(w), h:round(h)};
  };

  function geometry(config, id) {
    if (config.layout && config.layout[id]) return fit(config.layout[id]);
    const original = base[id];
    const offset = config.positions && config.positions[legacy[id]];
    const analog = id === 'clock' && config.clockType === 'analog';
    const target = analog ? box(15, 8, 70, 30) : original;
    if (!offset) return {...target};
    return fit({...target, x:target.x + (offset.x || 0)/3.6, y:target.y + (offset.y || 0)/8});
  }

  function indicator(config, id) {
    return {
      visible:true, label:{cpu:'CPU', gpu:'GPU', ram:'MEMÓRIA', disk:'SSD / SISTEMA'}[id],
      color:config.color, secondaryColor:'#f5f8ff', style:config.cardStyle, opacity:config.opacity,
      presentation:id === 'cpu' || id === 'gpu' ? 'ring' : 'bar',
      showModel:true, showPrimary:true, showSecondary:true,
      ...(config.indicators && config.indicators[id]),
    };
  }

  // Tela deitada (TV, tablet ou monitor na horizontal): arranjo automático em duas colunas.
  const landscape = {
    clock:box(3, 7, 44, 30), assistant:box(3, 40, 44, 27), history:box(3, 70, 44, 22),
    cpu:box(51, 7, 46, 27), gpu:box(51, 37, 46, 27), ram:box(51, 67, 22.5, 15),
    disk:box(74.5, 67, 22.5, 15), audio:box(51, 85, 46, 9),
  };
  // Posição de um elemento: em pé usa o layout do perfil; deitado usa o layout deitado salvo
  // no Studio e, para o que não foi mexido, o arranjo automático.
  function place(config, id, horizontal) {
    if (!horizontal) return geometry(config, id);
    const saved = config.layoutLandscape && config.layoutLandscape[id];
    return fit(saved || landscape[id]);
  }
  const socketURL = path => (location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + path;
  window.Sky = {ids, labels, base, landscape, gallery, defaults, box, fit, geometry, place, indicator, clamp, socketURL};
})();

