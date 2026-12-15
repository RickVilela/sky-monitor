import * as T from './vendor/three.module.min.js';

// Personagens que vêm com o Sky Monitor e os enviados pela pessoa no Studio.
const isImported = skin => /^avatar-(?:[1-4]|x|batman)$/.test(skin) || /^custom-[a-f0-9]{12}$/.test(skin);
const modelPath = skin => skin.startsWith('custom-') ? '/avatar/custom/'+skin+'.glb' : '/assets/models/'+skin+'.glb';
const supports = isImported;

const boneName = name => name.toLowerCase().replace(/^(?:mixamorig|wolf3d)[_:\-]?/,'').replace(/_\d+$/,'');

// Esqueletos vêm com nomes diferentes (Mixamo, Blender, Ready Player Me, VRM, jogos).
// Traduz o nome do osso para uma peça conhecida: 'leftarm', 'head', 'hips'...
function bonePart(raw) {
  let name = raw.toLowerCase().replace(/^(?:mixamorig\d*|wolf3d|bip\d*|j_bip|def|valvebiped\.bip01|cc_base|rig(?=[_:\-. ]))[_:\-. ]*/,'')
    .replace(/[_.]\d+$/,'').replace(/[\s_.:\-]+/g,' ').trim();
  let side = '';
  if (/\b(left|l)\b|^l |left/.test(name)) side = 'left';
  else if (/\b(right|r)\b|^r |right/.test(name)) side = 'right';
  name = name.replace(/\b(left|right|l|r|c)\b/g,'').replace(/left|right/g,'').replace(/\s+/g,'');
  const part = /^(head)$/.test(name) ? 'head'
    : /^neck/.test(name) ? 'neck'
    : /(upperchest|spine2|chest)$/.test(name) ? 'chest'
    : /^spine1$/.test(name) ? 'spine1'
    : /^spine$/.test(name) ? 'spine'
    : /^(hips|pelvis|hip)$/.test(name) ? 'hips'
    : /(forearm|lowerarm|elbow)/.test(name) ? 'forearm'
    : /(upperarm|^arm)$/.test(name) ? 'arm'
    : /^hand$/.test(name) ? 'hand'
    : /(upleg|thigh|upperleg)$/.test(name) ? 'upleg'
    : /(^leg|calf|shin|lowerleg|knee)$/.test(name) ? 'leg'
    : '';
  if (!part) return '';
  return ['arm','forearm','hand','upleg','leg'].includes(part) ? (side ? side+part : '') : part;
}

function deformStatic(scene, pivot, bounds) {
  const height = Math.max(.01, bounds.max.y - bounds.min.y);
  const center = bounds.getCenter(new T.Vector3());
  const shared = {
    uBend:{value:new T.Vector2()}, uSquash:{value:0}, uTwist:{value:0}, uBreath:{value:0},
    uMinY:{value:bounds.min.y}, uHeight:{value:height}, uCenter:{value:new T.Vector2(center.x, center.z)},
  };
  scene.updateMatrixWorld(true);
  scene.traverse(mesh => {
    if (!mesh.isMesh) return;
    // Posição de cada vértice em relação ao modelo inteiro (a altura decide quanto ele se move).
    const toModel = mesh.matrixWorld.clone();
    const fromModel = toModel.clone().invert();
    const materials = [].concat(mesh.material).map(material => {
      const copy = material.clone();
      copy.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, shared, {uToModel:{value:toModel}, uFromModel:{value:fromModel}});
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>
uniform vec2 uBend; uniform float uSquash, uTwist, uBreath, uMinY, uHeight; uniform vec2 uCenter;
uniform mat4 uToModel, uFromModel;`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  vec4 sp = uToModel * vec4(transformed, 1.0);
  float h = clamp((sp.y - uMinY) / uHeight, 0.0, 1.0);
  vec2 off = sp.xz - uCenter;
  float chest = smoothstep(0.42, 0.62, h) * (1.0 - smoothstep(0.72, 0.9, h));
  off *= 1.0 + uBreath * chest;
  float sy = 1.0 + uSquash;
  sp.y = uMinY + (sp.y - uMinY) * sy;
  off *= inversesqrt(max(sy, 0.3));
  float a = uTwist * h * h;
  off = vec2(off.x * cos(a) - off.y * sin(a), off.x * sin(a) + off.y * cos(a));
  sp.xz = uCenter + off;
  sp.x += uBend.x * h * h * uHeight;
  sp.z += uBend.y * h * h * uHeight;
  transformed = (uFromModel * sp).xyz;
}`);
      };
      copy.customProgramCacheKey = () => 'sky-statue';
      return copy;
    });
    mesh.material = Array.isArray(mesh.material) ? materials : materials[0];
  });
  let bendX = 0, bendZ = 0;
  return {
    update(pose, t, breath, shift, gaze) {
      // Sem esqueleto, o corpo NÃO se dobra (ficava com cara de gelatina): só uma respiração leve
      // e um amortecimento mínimo ao pousar do pulo. O movimento vem do corpo inteiro (ver react).
      const crouch = pose.crouch || 0;
      shared.uBend.value.set(0, 0);
      shared.uTwist.value = 0;
      shared.uSquash.value = -crouch*.035 + breath*.004;
      shared.uBreath.value = breath*.012;
    },
  };
}

// Modelos antigos do Sketchfab usam o material "specular-glossiness", que a biblioteca 3D não lê mais
// (o modelo ficaria cinza). Converte para o material atual mantendo a textura de cor.
class SpecularGlossiness {
  constructor(parser) {
    this.parser = parser;
    this.name = 'KHR_materials_pbrSpecularGlossiness';
  }
  extendMaterialParams(index, params) {
    const ext = this.parser.json.materials[index]?.extensions?.[this.name];
    if (!ext) return Promise.resolve();
    const pending = [];
    params.color = new T.Color(1, 1, 1);
    params.opacity = 1;
    if (Array.isArray(ext.diffuseFactor)) {
      params.color.setRGB(ext.diffuseFactor[0], ext.diffuseFactor[1], ext.diffuseFactor[2], T.LinearSRGBColorSpace);
      params.opacity = ext.diffuseFactor[3] ?? 1;
    }
    if (ext.diffuseTexture) pending.push(this.parser.assignTexture(params, 'map', ext.diffuseTexture, T.SRGBColorSpace));
    params.metalness = 0;
    params.roughness = 1 - Math.min(1, ext.glossinessFactor ?? 1) * .75;
    return Promise.all(pending);
  }
}

// Personagem de costas: num personagem de frente para a câmera, o braço esquerdo fica à direita da tela.
// "flip" é a escolha manual salva no provador e inverte o resultado automático.
function orientFront(scene, flip) {
  scene.updateMatrixWorld(true);
  let left, right;
  scene.traverse(bone => {
    if (!bone.isBone) return;
    const part = bonePart(bone.name);
    if (!left && /^left(arm|hand|upleg)$/.test(part)) left = bone;
    if (!right && /^right(arm|hand|upleg)$/.test(part)) right = bone;
  });
  const backwards = Boolean(left && right
    && left.getWorldPosition(new T.Vector3()).x < right.getWorldPosition(new T.Vector3()).x);
  if (backwards !== flip) {
    scene.rotation.y += Math.PI;
    scene.updateMatrixWorld(true);
  }
}

// Base, chão ou pedestal que vem junto com o personagem: esconde para enquadrar só ele.
function hideBase(scene) {
  scene.updateMatrixWorld(true);
  const meshes = [];
  scene.traverse(part => {if (part.isMesh) meshes.push(part);});
  if (meshes.length < 2) return;
  const boxes = meshes.map(mesh => new T.Box3().setFromObject(mesh, true));
  const all = boxes.reduce((box, item) => box.union(item), new T.Box3());
  const total = all.getSize(new T.Vector3());
  meshes.forEach((mesh, index) => {
    const box = boxes[index], size = box.getSize(new T.Vector3());
    const named = /(ground|floor|base|pedestal|platform|plinth|podium|stand|stage|plane|shadow)/i.test(mesh.name + ' ' + (mesh.parent?.name || ''));
    const flatAtBottom = size.y < total.y * .12 && box.max.y <= all.min.y + total.y * .15
      && Math.max(size.x, size.z) >= Math.max(total.x, total.z) * .7;
    if ((named && size.y < total.y * .3) || flatAtBottom) mesh.visible = false;
  });
}

async function loadImported(skin, signal, fresh) {
  const {GLTFLoader} = await import('./vendor/loaders/GLTFLoader.js');
  const url = new URL(modelPath(skin),location.origin);
  const manager = new T.LoadingManager();
  manager.setURLModifier(source => {
    const resolved = new URL(source,location.href);
    if (resolved.href === url.href || (resolved.protocol === 'blob:' && resolved.origin === location.origin)) return source;
    throw new Error('O avatar precisa conter todos os próprios arquivos.');
  });
  const response = await fetch(url,{signal,cache:fresh ? 'no-store' : skin.startsWith('custom-') ? 'no-cache' : 'force-cache'});
  if (!response.ok) throw new Error('Modelo 3D indisponível.');
  const loader = new GLTFLoader(manager);
  loader.register(parser => new SpecularGlossiness(parser));
  const gltf = await loader.parseAsync(await response.arrayBuffer(),new URL('.',url).href);
  hideBase(gltf.scene);
  orientFront(gltf.scene, response.headers.get('X-Sky-Flip') === '1');
  const figure = new T.Group(), pivot = new T.Group();
  pivot.add(gltf.scene);
  figure.add(pivot);
  const bounds = new T.Box3();
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse(part => {if (part.isMesh && part.visible) bounds.union(new T.Box3().setFromObject(part,true));});
  if (bounds.isEmpty()) bounds.setFromObject(gltf.scene,true);
  const size = bounds.getSize(new T.Vector3()), center = bounds.getCenter(new T.Vector3());
  const height = Math.max(.01,size.y);
  const faces = [];
  const bones = new Map();
  let headMesh;
  const parts = new Map();
  gltf.scene.traverse(part => {
    if (part.isBone) {
      bones.set(boneName(part.name),part);
      const known = bonePart(part.name);
      if (known && !parts.has(known)) parts.set(known,part);
    }
    if (part.isMesh && boneName(part.name) === 'head') headMesh = part;
    if (part.morphTargetDictionary && part.morphTargetInfluences) faces.push(part);
  });
  const head = parts.get('head'), spine = parts.get('chest') || parts.get('spine1') || parts.get('spine');
  const neck = parts.get('neck'), hips = parts.get('hips'), lowerSpine = parts.get('spine');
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
  frameModel(false);

  // Muitos modelos dizem ser "animados" mas só trazem uma pose parada (A-pose, T-pose, duração zero).
  // Essas são ignoradas: o personagem usa os movimentos do próprio Sky Monitor.
  let mixer;
  const real = gltf.animations.filter(clip => clip.duration > .25 && !/\b[at][-_ ]?pose\b|bind|rest|reference/i.test(clip.name));
  if (real.length) {
    mixer = new T.AnimationMixer(gltf.scene);
    const clip = real.find(animation => /idle|stand|breath/i.test(animation.name)) || real[0];
    mixer.clipAction(clip).play();
  }
  const arms = ['right','left'].map((side,index) => ({side:index ? 1 : -1,
    upper:parts.get(side+'arm'),forearm:parts.get(side+'forearm'),hand:parts.get(side+'hand'),
  })).filter(({upper,forearm,hand}) => upper && forearm && hand);
  const legs = ['right','left'].map((side,index) => ({side:index ? 1 : -1,
    upper:parts.get(side+'upleg'),lower:parts.get(side+'leg')})).filter(({upper,lower}) => upper && lower);
  const controlled = [head,neck,spine,lowerSpine,hips,...arms.flatMap(({upper,forearm,hand}) => [upper,forearm,hand]),
    ...legs.flatMap(({upper,lower}) => [upper,lower])].filter((bone,index,all) => bone && all.indexOf(bone) === index);
  const basePose = new Map(controlled.map(bone => [bone,bone.quaternion.clone()]));
  const modelRotation = new T.Quaternion(), parentRotation = new T.Quaternion();
  const wanted = new T.Vector3(), axis = new T.Vector3(), turn = new T.Quaternion();
  const localTurn = new T.Quaternion(), angles = new T.Euler();
  // Sem ossos de braço não dá para mexer braços: o corpo inteiro se deforma (ver deformStatic).
  const rigged = arms.length > 0 || Boolean(head && spine);
  const statue = rigged ? null : deformStatic(gltf.scene, pivot, bounds);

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

  // Olhar: escolhe um ponto, vai até ele com suavidade e para um pouco, como uma pessoa.
  const gaze = {x:0, y:0, tx:0, ty:0, next:0};
  function updateGaze(time, elapsed) {
    if (time > gaze.next) {
      gaze.tx = (Math.random()-.5)*.9; gaze.ty = (Math.random()-.5)*.35;
      if (Math.random() < .35) {gaze.tx = 0; gaze.ty = 0;}
      gaze.next = time + 1800 + Math.random()*3200;
    }
    const k = 1 - Math.exp(-elapsed*4.5);
    gaze.x += (gaze.tx-gaze.x)*k; gaze.y += (gaze.ty-gaze.y)*k;
  }

  const outer = new T.Vector3(), raised = new T.Vector3();
  function react({mood, blink, time, elapsed, animated, pose}) {
    const t = time/1000;
    updateGaze(time, elapsed || 0);
    const breath = Math.sin(t*Math.PI*2/4.2) * (pose.sleep ? 1.6 : 1);
    const shift = Math.sin(t*Math.PI*2/7.5);
    if (statue) {
      statue.update(pose, t, breath, shift, gaze);
      const dance = pose.dance || 0, groove = pose.groove || 0, crouch = pose.crouch || 0;
      // Como um boneco de ação: inclina, gira e balança inteiro, com movimentos curtos e firmes.
      figure.rotation.z += pose.sway*.35 + dance*groove*.1 + pose.wave*pose.waveSwing*.07 + shift*.012;
      figure.rotation.x += pose.nod*.35 + pose.lean*.5 + crouch*.06;
      figure.rotation.y += gaze.x*.25 + pose.look*.4 + dance*groove*.12;
      figure.position.y -= crouch*.05;
      applyFaces();
      return;
    }

    for (const bone of controlled) bone.quaternion.copy(basePose.get(bone));
    if (mixer && animated) {
      mixer.update(elapsed);
      for (const bone of controlled) basePose.get(bone).copy(bone.quaternion);
    }
    const sway = pose.sway, dance = pose.dance || 0, groove = pose.groove || 0, crouch = pose.crouch || 0;
    // Quadril: o peso passa de uma perna para a outra; na dança, o quadril balança.
    rotate(hips, crouch*.18, dance*groove*.12, shift*.035 + dance*groove*.16);
    // Coluna: respiração, inclinação e o contrapeso do quadril.
    rotate(lowerSpine, -breath*.012 + pose.lean*.4, pose.look*.12 + gaze.x*.08, -shift*.03 - dance*groove*.08);
    rotate(spine, -breath*.03 + pose.lean*.6 - crouch*.12, pose.look*.22 + gaze.x*.12, sway*.4 - shift*.02);
    rotate(neck, pose.nod*.35, gaze.x*.2 + pose.look*.3, sway*.2);
    rotate(head, pose.nod*.65 + gaze.y + breath*.01, gaze.x*.45 + pose.look*.55, sway*.35 + dance*groove*.12);
    if (!head) {
      figure.rotation.x += pose.nod*.65;
      figure.rotation.z += pose.wave*pose.waveSwing*.09;
    }
    figure.getWorldQuaternion(modelRotation);
    for (const {side,upper,forearm,hand} of arms) {
      const waving = side === -1 ? pose.wave : 0;
      // Na dança, um braço sobe enquanto o outro desce.
      const pump = dance*Math.max(0, side*groove);
      const lift = Math.max(waving, pose.cheer*(1-dance), pump);
      if (!mixer) {
        // Braços soltos ao lado do corpo, com um leve balanço e o cotovelo relaxado.
        const swing = shift*.05*side + breath*.015;
        aim(upper,forearm,outer.set(side*.2,-1,.05+swing),.92);
        aim(forearm,hand,raised.set(side*.05,-1,.28+swing*2),.92);
      }
      if (lift > 0) {
        const wiggle = waving ? pose.waveSwing : pump ? Math.sin(t*9)*.4 : 0;
        aim(upper,forearm,outer.set(side*(waving ? .22 : .34),.32,.6),lift);
        aim(forearm,hand,raised.set(side*(waving ? -.38+wiggle*.18 : -.2),waving ? .9 : .7,waving ? .3 : .45),lift);
        rotate(hand,wiggle*.13,wiggle*.16,wiggle*.28);
      }
    }
    for (const {side,upper,lower} of legs) {
      // Agachar antes do pulo e dobrar o joelho de apoio na troca de peso.
      const bend = crouch + Math.max(0, shift*side)*.04 + dance*Math.max(0,-side*groove)*.25;
      rotate(upper, -bend*.9, 0, 0);
      rotate(lower, bend*1.6, 0, 0);
    }
    applyFaces();

    function applyFaces() {
      const weights = {
        eyeBlinkLeft:blink || pose.sleep ? 1 : 0, eyeBlinkRight:blink || pose.sleep ? 1 : 0,
        mouthSmile:Math.max(pose.wave*.82,pose.cheer*.9,mood === 'ready' || mood === 'greeting' ? .53 : .13),
        browInnerUp:mood === 'attention' ? .65 : pose.wave*.38,
        eyeWideLeft:pose.notice*.45,eyeWideRight:pose.notice*.45,
        eyeLookOutLeft:Math.max(0,-gaze.x), eyeLookInRight:Math.max(0,-gaze.x),
        eyeLookInLeft:Math.max(0,gaze.x), eyeLookOutRight:Math.max(0,gaze.x),
        mouthOpen:Math.max(pose.yawn*.85,pose.sleep*.12,mood === 'speaking' ? .18 + .19*Math.abs(Math.sin(time/80)) : 0),
      };
      for (const mesh of faces) {
        for (const [name,value] of Object.entries(weights)) {
          const index = mesh.morphTargetDictionary[name];
          if (index != null) mesh.morphTargetInfluences[index] = value;
        }
      }
    }
  }
  return {figure,frameModel,react,mixer,root:gltf.scene};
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
  // Pulo: agacha antes de cada salto e amortece na volta.
  const jumpWave = jump ? Math.sin(phase*Math.PI*3/(duration-.3)) : 0;
  const crouch = jump ? jump*Math.max(0,-jumpWave)*.7 : 0;
  return {
    sleep, dance, groove, crouch, hop,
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
  let musicOn = false, playback, music = 0;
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
    const cadence = interactive || reacting || musicOn ? 40 : 75;
    if (!animated || ts-renderAt >= cadence) {
      const elapsed = Math.min(.15,(ts-renderAt)/1000);
      renderAt = ts;
      if (playback && playback.started == null) playback.started = ts;
      const moving = animated && !drag;
      const kind = moving && reacting ? playback.kind : null;
      const phase = kind ? (ts-playback.started)/1000 : 0;
      const target = moving && musicOn && ts-audioAt < 650 ? audioPower : 0;
      music = T.MathUtils.lerp(music,target,target > music ? .54 : .21);
      const pose = reactionPose(moving ? ts : 0,kind,phase,moving ? music : 0,mood);
      model.figure.rotation.set(pitch+pose.lean,yaw+pose.look*.34+pose.spin,pose.sway*.45);
      model.figure.position.y = pose.rise;
      const blink = (ts % 4340) > 4100 && (ts % 4340) < 4270;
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

  let wantFull = false;
  let lastVersion;
  return ({skin, mood:state, enabled, music:playing, reaction, fullBody, version}) => {
    wantFull = Boolean(fullBody);
    musicOn = Boolean(playing);
    if (reaction && Object.hasOwn(reactionDurations,reaction.kind)) {
      const key = reaction.kind+':'+reaction.at;
      if (key !== playback?.key) playback = {key,kind:reaction.kind,started:null};
    }
    active = Boolean(enabled && supports(skin));
    if (active && (skin !== lastSkin || (version !== undefined && version !== lastVersion))) {
      const fresh = version !== undefined && version !== lastVersion && skin === lastSkin;
      lastVersion = version;
      const turn = ++generation;
      loading?.abort();
      if (model) {
        scene.remove(model.figure);
        dispose(model);
        model = undefined;
      }
      lastSkin = skin;
      full = wantFull;
      if (interactive) canvas.title = 'Arraste para girar. Dê dois cliques para alternar o enquadramento.';
      {
        loading = new AbortController();
        loadImported(skin,loading.signal,fresh).then(imported => {
          if (turn !== generation) {dispose(imported); return;}
          model = imported;
          if (wantFull) model.frameModel(true);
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

