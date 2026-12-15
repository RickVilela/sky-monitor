import * as T from './vendor/three.module.min.js';

const isImported = skin => /^avatar-(?:[1-4]|x|batman)$/.test(skin);
const supports = isImported;

function makeHeadphones(radius, height) {
  const group = new T.Group();
  const shell = new T.MeshStandardMaterial({color:0x18263c,roughness:.38,metalness:.23});
  const pad = new T.MeshStandardMaterial({color:0x334861,roughness:.82});
  const light = new T.MeshStandardMaterial({color:0x70ddff,emissive:0x408ab8,emissiveIntensity:.6});
  const band = new T.Mesh(new T.TorusGeometry(radius,radius*.085,8,25,Math.PI),shell);
  band.scale.y = height/radius;
  group.add(band);
  for (const side of [-1,1]) {
    for (const [material, thickness, size, offset] of [[pad,.17,.31,-.01],[shell,.22,.34,.12],[light,.052,.18,.25]]) {
      const cup = new T.Mesh(new T.CylinderGeometry(radius*size,radius*size,radius*thickness,16),material);
      cup.rotation.z = Math.PI/2;
      cup.position.set(side*radius*(.99+offset),-radius*.015,0);
      group.add(cup);
    }
  }
  group.visible = false;
  return group;
}

const boneName = name => name.toLowerCase().replace(/^(?:mixamorig|wolf3d)[_:\-]?/,'').replace(/_\d+$/,'');

async function loadImported(skin, signal) {
  const {GLTFLoader} = await import('./vendor/loaders/GLTFLoader.js');
  const url = new URL('/assets/models/'+skin+'.glb',location.origin);
  const manager = new T.LoadingManager();
  manager.setURLModifier(source => {
    const resolved = new URL(source,location.href);
    if (resolved.href === url.href || (resolved.protocol === 'blob:' && resolved.origin === location.origin)) return source;
    throw new Error('O avatar precisa conter todos os próprios arquivos.');
  });
  const response = await fetch(url,{signal,cache:'force-cache'});
  if (!response.ok) throw new Error('Modelo 3D indisponível.');
  const gltf = await new GLTFLoader(manager).parseAsync(await response.arrayBuffer(),new URL('.',url).href);
  const figure = new T.Group(), pivot = new T.Group();
  pivot.add(gltf.scene);
  figure.add(pivot);
  const bounds = new T.Box3().setFromObject(gltf.scene,true);
  const size = bounds.getSize(new T.Vector3()), center = bounds.getCenter(new T.Vector3());
  const height = Math.max(.01,size.y);
  const faces = [];
  const bones = new Map();
  let headMesh;
  gltf.scene.traverse(part => {
    if (part.isBone) bones.set(boneName(part.name),part);
    if (part.isMesh && boneName(part.name) === 'head') headMesh = part;
    if (part.morphTargetDictionary && part.morphTargetInfluences) faces.push(part);
  });
  const head = bones.get('head'), spine = bones.get('spine2') || bones.get('spine');
  const faceBounds = headMesh && new T.Box3().setFromObject(headMesh,true);
  const faceSize = faceBounds?.getSize(new T.Vector3());
  const faceCenter = faceBounds?.getCenter(new T.Vector3());
  const portraitY = faceCenter ? faceCenter.y-faceSize.y*.44 : bounds.min.y+height*.81;
  const portraitZoom = faceSize ? Math.min(6.8/height,2.48/Math.max(faceSize.y*2.3,faceSize.x*2.4)) : 5.6/height;
  const frameModel = full => {
    const factor = full ? 2.37 / Math.max(height,size.x,size.z) : portraitZoom;
    pivot.scale.setScalar(factor);
    pivot.position.set(-center.x*factor,.1-(full ? center.y : portraitY)*factor,-center.z*factor);
  };
  const headphones = makeHeadphones(faceSize ? faceSize.x*.56 : height*.061,
                                    faceSize ? faceSize.y*.65 : height*.076);
  headphones.position.copy(faceCenter || new T.Vector3(center.x,bounds.max.y-height*.085,center.z));
  headphones.position.z -= faceSize ? faceSize.z*.11 : 0;
  pivot.add(headphones);
  if (head) head.attach(headphones);
  frameModel(false);

  let mixer;
  if (gltf.animations.length) {
    mixer = new T.AnimationMixer(gltf.scene);
    const clip = gltf.animations.find(animation => /idle|stand/i.test(animation.name)) || gltf.animations[0];
    mixer.clipAction(clip).play();
  }
  const arms = ['right','left'].map((side,index) => ({side:index ? 1 : -1,
    upper:bones.get(side+'arm'),forearm:bones.get(side+'forearm'),hand:bones.get(side+'hand'),
  })).filter(({upper,forearm,hand}) => upper && forearm && hand);
  const controlled = [head,spine,...arms.flatMap(({upper,forearm,hand}) => [upper,forearm,hand])].filter(Boolean);
  const basePose = new Map(controlled.map(bone => [bone,bone.quaternion.clone()]));
  const modelRotation = new T.Quaternion(), parentRotation = new T.Quaternion();
  const wanted = new T.Vector3(), axis = new T.Vector3(), turn = new T.Quaternion();
  const localTurn = new T.Quaternion(), angles = new T.Euler();

  function aim(bone, child, direction, blend) {
    const local = wanted.copy(direction).applyQuaternion(modelRotation)
      .applyQuaternion(bone.parent.getWorldQuaternion(parentRotation).invert()).normalize();
    axis.copy(child.position).normalize().applyQuaternion(bone.quaternion);
    turn.setFromUnitVectors(axis,local).multiply(bone.quaternion);
    bone.quaternion.slerp(turn,blend);
  }

  function rotate(bone, x, y, z) {
    if (bone) bone.quaternion.multiply(localTurn.setFromEuler(angles.set(x,y,z)));
  }

  const outer = new T.Vector3(), raised = new T.Vector3();
  function react({mood, blink, time, elapsed, animated, pose}) {
    for (const bone of controlled) bone.quaternion.copy(basePose.get(bone));
    if (mixer && animated) {
      mixer.update(elapsed);
      for (const bone of controlled) basePose.get(bone).copy(bone.quaternion);
    }
    rotate(spine,pose.lean,pose.look*.28,pose.sway*.48);
    rotate(head,pose.nod,pose.look,pose.sway);
    if (!head) {
      figure.rotation.x += pose.nod*.65;
      figure.rotation.z += pose.wave*pose.waveSwing*.09;
      figure.position.y += pose.wave*.04;
    }
    figure.getWorldQuaternion(modelRotation);
    for (const {side,upper,forearm,hand} of arms) {
      const motion = side === -1 ? pose.wave : 0;
      const lift = Math.max(motion,pose.cheer);
      if (!mixer) {
        aim(upper,forearm,outer.set(side*.24,-1,.06),.91);
        aim(forearm,hand,raised.set(side*.04,-1,.22),.91);
      }
      if (lift > 0) {
        const swing = motion ? pose.waveSwing : 0;
        aim(upper,forearm,outer.set(side*(motion ? .20 : .32),.29,.64),lift);
        aim(forearm,hand,raised.set(side*(motion ? -.41+swing*.15 : -.22),motion ? .90 : .65,motion ? .29 : .47),lift);
        rotate(hand,swing*.13,swing*.16,swing*.26);
      }
    }
    const weights = {
      eyeBlinkLeft:blink || pose.sleep ? 1 : 0, eyeBlinkRight:blink || pose.sleep ? 1 : 0,
      mouthSmile:Math.max(pose.wave*.82,pose.cheer*.9,mood === 'ready' || mood === 'greeting' ? .53 : .13),
      browInnerUp:mood === 'attention' ? .65 : pose.wave*.38,
      eyeWideLeft:pose.notice*.45,eyeWideRight:pose.notice*.45,
      mouthOpen:Math.max(pose.yawn*.85,pose.sleep*.12,mood === 'speaking' ? .18 + .19*Math.abs(Math.sin(time/80)) : 0),
    };
    for (const mesh of faces) {
      for (const [name,value] of Object.entries(weights)) {
        const index = mesh.morphTargetDictionary[name];
        if (index != null) mesh.morphTargetInfluences[index] = value;
      }
    }
  }
  return {figure,frameModel,react,mixer,root:gltf.scene,headphones};
}

function dispose(model) {
  const materials = new Set();
  const textures = new Set(), bitmaps = new Set(), skeletons = new Set();
  if (model.mixer) {
    model.mixer.stopAllAction();
    model.mixer.uncacheRoot(model.root);
  }
  model.figure.traverse(part => {
    if (part.geometry) part.geometry.dispose();
    if (part.skeleton) skeletons.add(part.skeleton);
    if (part.material) for (const mat of [].concat(part.material)) materials.add(mat);
  });
  for (const material of materials) {
    for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
    material.dispose();
  }
  for (const texture of textures) {
    if (texture.image?.close) bitmaps.add(texture.image);
    texture.dispose();
  }
  for (const bitmap of bitmaps) bitmap.close();
  for (const skeleton of skeletons) skeleton.dispose();
}

const controllers = new WeakMap();
const moodColors = {sleep:0x5b6b9a, idle:0x87c9ff, focus:0xb49eff, ready:0x85f6be, greeting:0x86f2c1, attention:0xffa566};
const reactionDurations = {wave:2.55,celebrate:2.05,attention:1.2,
  // Ações espontâneas, tocadas de tempos em tempos pelo painel.
  spin:1.9,jump:1.9,stretch:3.4,lookaround:3.6,dance:4.6,nod:2.2};
let audioPower = 0, audioAt = -Infinity;

function reactionPose(time, kind, phase, music, mood) {
  const duration = reactionDurations[kind];
  const weight = duration
    ? T.MathUtils.smoothstep(phase,0,.24)*(1-T.MathUtils.smoothstep(phase,duration-.38,duration)) : 0;
  const wave = kind === 'wave' ? weight : 0;
  const cheer = kind === 'celebrate' ? weight : 0;
  const notice = kind === 'attention' ? weight : 0;
  const is = name => kind === name ? weight : 0;
  const jump = is('jump'), stretch = is('stretch'), look = is('lookaround'), dance = is('dance'), agree = is('nod');
  // Giro completo com início e fim suaves.
  const spin = kind === 'spin' ? T.MathUtils.smoothstep(phase,.15,duration-.2)*Math.PI*2 : 0;
  const hop = jump ? jump*Math.max(0,Math.sin(phase*Math.PI*3/(duration-.3))) : 0;
  const groove = Math.sin(phase*8.4);
  const beat = music*Math.sin(time/178);
  // Dormindo: cabeça baixa e respiração lenta.
  const sleep = mood === 'sleep' && !kind ? 1 : 0;
  return {
    sleep,
    wave, waveSwing:Math.sin(phase*10), notice, spin,
    cheer:Math.max(cheer,stretch,hop*.7,dance*(.45+.45*Math.abs(groove))),
    yawn:stretch*T.MathUtils.smoothstep(phase,.9,1.6)*(1-T.MathUtils.smoothstep(phase,2.5,3.1)),
    nod:Math.sin(time/1100)*.055+beat*.20+cheer*.073
      +agree*Math.sin(phase*9)*.3-stretch*.22+look*.08+sleep*(.38+Math.sin(time/1700)*.04),
    look:Math.sin(time/1700)*.15+notice*.16-wave*.10+look*Math.sin(phase*2.6)*.75,
    sway:Math.sin(time/1350)*.055+beat*.09+wave*.12-notice*.15+dance*groove*.32,
    lean:Math.sin(time/960)*.025+beat*.075+(mood === 'focus' ? .075 : 0)-stretch*.12+sleep*.12,
    rise:Math.sin(time/830)*.025+Math.abs(beat)*.043+cheer*Math.abs(Math.sin(phase*8))*.14
      +hop*.32+dance*Math.abs(groove)*.07,
  };
}

function mount(host, interactive) {
  let renderer;
  try {
    renderer = new T.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power'});
  } catch (_) {
    return null;
  }
  const canvas = renderer.domElement;
  renderer.setClearColor(0x000000,0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1,2));
  canvas.className = 'avatar-canvas';
  canvas.hidden = true;
  if (interactive) {
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label','Avatar 3D. Arraste ou use as setas para girar.');
    canvas.title = 'Arraste ou use as setas para girar';
  } else canvas.setAttribute('aria-hidden','true');
  host.append(canvas);

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(36,1,.1,30);
  const key = new T.DirectionalLight(0xffe0cd,2.6);
  key.position.set(2.4,3.2,4.7);
  const edge = new T.DirectionalLight(moodColors.idle,2.3);
  edge.position.set(-2.4,1.6,-1.5);
  const fill = new T.DirectionalLight(0xbad6fe,1.25);
  fill.position.set(-2,1.1,4);
  scene.add(new T.HemisphereLight(0xddecff,0x727d9b,1.65),key,edge,fill);
  let active = false, intersecting = true, lost = false, model, lastSkin, width = 0, height = 0;
  let renderAt = 0, mood = 'idle', yaw = -.18, pitch = .04, drag, frame = 0, generation = 0, full = false, loading;
  let headphones = false, playback, music = 0;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');

  function resize() {
    width = host.clientWidth;
    height = host.clientHeight;
    if (!width || !height) return;
    camera.aspect = width/height;
    camera.position.set(0,.43,4.48/Math.min(1,camera.aspect));
    camera.lookAt(0,.16,0);
    camera.updateProjectionMatrix();
    renderer.setSize(width,height,false);
  }

  function draw(ts) {
    frame = 0;
    if (!active || !intersecting || lost || document.hidden || !model || !width || !height) return;
    const animated = !motion.matches;
    const reacting = playback && (playback.started == null || ts-playback.started < 1000*reactionDurations[playback.kind]);
    const cadence = interactive || reacting || headphones ? 40 : 75;
    if (!animated || ts-renderAt >= cadence) {
      const elapsed = Math.min(.15,(ts-renderAt)/1000);
      renderAt = ts;
      if (playback && playback.started == null) playback.started = ts;
      const moving = animated && !drag;
      const kind = moving && reacting ? playback.kind : null;
      const phase = kind ? (ts-playback.started)/1000 : 0;
      const target = moving && headphones && ts-audioAt < 650 ? audioPower : 0;
      music = T.MathUtils.lerp(music,target,target > music ? .54 : .21);
      const pose = reactionPose(moving ? ts : 0,kind,phase,moving ? music : 0,mood);
      model.figure.rotation.set(pitch+pose.lean,yaw+pose.look*.34+pose.spin,pose.sway*.45);
      model.figure.position.y = pose.rise;
      const blink = (ts % 4340) > 4100 && (ts % 4340) < 4270;
      model.headphones.visible = headphones;
      model.react({mood,blink:blink && animated,time:animated ? ts : 0,elapsed,animated,pose});
      renderer.render(scene,camera);
    }
    if (animated) requestDraw();
  }

  function requestDraw() {
    if (!frame && active && intersecting && !document.hidden && !lost) frame = requestAnimationFrame(draw);
  }

  const observer = new ResizeObserver(() => {resize(); requestDraw();});
  observer.observe(host);
  const visibility = new IntersectionObserver(entries => {
    intersecting = entries[0].isIntersecting;
    requestDraw();
  });
  visibility.observe(host);
  document.addEventListener('visibilitychange',requestDraw);
  motion.addEventListener?.('change',requestDraw);
  canvas.addEventListener('webglcontextlost',event => {
    event.preventDefault();
    lost = true;
    host.dataset.render = '2d';
  });
  canvas.addEventListener('webglcontextrestored',() => {
    lost = false;
    showRender();
    requestDraw();
  });

  if (interactive) {
    canvas.addEventListener('pointerdown',event => {
      if (event.button !== 0) return;
      drag = {id:event.pointerId,x:event.clientX,y:event.clientY, yaw,pitch};
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove',event => {
      if (!drag || drag.id !== event.pointerId) return;
      yaw = drag.yaw+(event.clientX-drag.x)*.018;
      pitch = T.MathUtils.clamp(drag.pitch+(event.clientY-drag.y)*.013,-.42,.42);
      requestDraw();
    });
    canvas.addEventListener('lostpointercapture',() => {drag = null;});
    canvas.addEventListener('keydown',event => {
      const arrow = {ArrowLeft:[-.18,0], ArrowRight:[.18,0], ArrowUp:[0,-.12], ArrowDown:[0,.12]}[event.key];
      if (!arrow) return;
      event.preventDefault();
      yaw += arrow[0];
      pitch = T.MathUtils.clamp(pitch+arrow[1],-.42,.42);
      requestDraw();
    });
    canvas.addEventListener('dblclick',() => {
      yaw = -.18;
      pitch = .04;
      if (model?.frameModel) {
        full = !full;
        model.frameModel(full);
      }
      requestDraw();
    });
  }

  function showRender() {
    canvas.hidden = !active || lost || !model;
    host.dataset.render = canvas.hidden ? '2d' : '3d';
  }

  return ({skin, mood:state, enabled, headphones:wearing, reaction}) => {
    headphones = Boolean(wearing);
    if (reaction && Object.hasOwn(reactionDurations,reaction.kind)) {
      const key = reaction.kind+':'+reaction.at;
      if (key !== playback?.key) playback = {key,kind:reaction.kind,started:null};
    }
    active = Boolean(enabled && supports(skin));
    if (active && skin !== lastSkin) {
      const turn = ++generation;
      loading?.abort();
      if (model) {
        scene.remove(model.figure);
        dispose(model);
        model = undefined;
      }
      lastSkin = skin;
      full = false;
      if (interactive) canvas.title = 'Arraste para girar. Dê dois cliques para alternar o enquadramento.';
      {
        loading = new AbortController();
        loadImported(skin,loading.signal).then(imported => {
          if (turn !== generation) {dispose(imported); return;}
          model = imported;
          scene.add(model.figure);
          resize();
          showRender();
          requestDraw();
        }).catch(() => {if (turn === generation) showRender();});
      }
    }
    showRender();
    mood = state || 'idle';
    edge.color.setHex(moodColors[mood] || moodColors.idle);
    requestDraw();
  };
}

window.SkyAvatar3D = {
  actions:Object.keys(reactionDurations),
  show(host, options) {
    if (!host) return;
    if (!controllers.has(host) && options.enabled && supports(options.skin)) controllers.set(host,mount(host,Boolean(options.interactive)));
    const controller = controllers.get(host);
    if (controller) controller(options);
  },
  audioFrame(signal) {
    const bass = signal?.bands?.slice(0,6) || [];
    const low = bass.reduce((total,value)=>total+value,0)/Math.max(1,bass.length);
    audioPower = signal?.level > .0015
      ? T.MathUtils.clamp(Math.sqrt(signal.level)*2.7+low*.35,0,1) : 0;
    audioAt = performance.now();
  },
};
window.dispatchEvent(new Event('sky-avatar-ready'));

