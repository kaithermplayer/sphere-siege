// main.js - rendering (Three.js), input, sound hookup and HUD. All game rules live in logic.js.
import * as THREE from 'three';
import * as L from './logic.js';
import * as Snd from './audio.js';

const { CFG, CLASSES, G, tanks, bullets, loaded, player, UPGRADES, UPGRADE_NAMES, MAX_UPG } = L;
const ARENA = CFG.ARENA;
const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---------------------------------------------------------------------------
// Saved settings
// ---------------------------------------------------------------------------
const store = {
  get(k, d) { try { const v = localStorage.getItem('spheresiege.' + k); return v === null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('spheresiege.' + k, String(v)); } catch (e) { /* private mode */ } },
};
L.setRender(Number(store.get('render', CFG.RENDER_DEFAULT)));
let sens = Number(store.get('sens', 22)) / 100;     // degrees of camera turn per pixel of mouse movement
let sfxVol = Number(store.get('sfx', 70)), musicVol = Number(store.get('music', 30));
Snd.setVolumes(sfxVol / 100, musicVol / 100);

// ---------------------------------------------------------------------------
// Three.js scene
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xffffff);
scene.fog = new THREE.Fog(0xffffff, 100, 200);
const camera = new THREE.PerspectiveCamera(45, 1, 1, 500);

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// (Three.js r155+ lights are physically scaled, so these look high but give roughly 1.0 total on top faces.
//  If the world looks too dark or washed out, tweak these two numbers.)
scene.add(new THREE.HemisphereLight(0xffffff, 0x6a7496, 1.9));
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(40, 90, 30);
scene.add(sun);

// ground with a grid texture (one cell = 4 world units). One texture per theme.
function gridTexture(fill, line) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = fill; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = line; g.lineWidth = 4; g.strokeRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(ARENA / 2, ARENA / 2);
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// Light (default): white floor + white fog.  Dark: dark floor + the dark navy fog.
const THEMES = {
  light: { sky: 0xffffff, fill: '#cfd2da', line: '#b3b7c3', void: 0xe9ecf3 },
  dark:  { sky: 0x14182a, fill: '#272d4b', line: '#1b2140', void: 0x0d1122 },
};
const groundTex = {
  light: gridTexture(THEMES.light.fill, THEMES.light.line),
  dark: gridTexture(THEMES.dark.fill, THEMES.dark.line),
};
let theme = store.get('theme', 'light') === 'dark' ? 'dark' : 'light';
const ground = new THREE.Mesh(new THREE.PlaneGeometry(ARENA * 2, ARENA * 2).rotateX(-Math.PI / 2),
  new THREE.MeshLambertMaterial({ map: groundTex[theme] }));
scene.add(ground);
const voidPlane = new THREE.Mesh(new THREE.PlaneGeometry(ARENA * 8, ARENA * 8).rotateX(-Math.PI / 2),
  new THREE.MeshLambertMaterial({ color: THEMES[theme].void }));
voidPlane.position.y = -.2;
scene.add(voidPlane);
function applyTheme(name) {
  theme = name;
  const t = THEMES[name];
  scene.background.set(t.sky);
  scene.fog.color.set(t.sky);
  ground.material.map = groundTex[name];
  ground.material.needsUpdate = true;
  voidPlane.material.color.set(t.void);
  store.set('theme', name);
  syncThemeUI();
}
const wallMat = new THREE.MeshLambertMaterial({ color: 0x3b4a7a });
for (const [x, z, sx, sz] of [[0, ARENA + .5, ARENA * 2 + 2, 1], [0, -ARENA - .5, ARENA * 2 + 2, 1],
                              [ARENA + .5, 0, 1, ARENA * 2 + 2], [-ARENA - .5, 0, 1, ARENA * 2 + 2]]) {
  const w = new THREE.Mesh(new THREE.BoxGeometry(sx, 1.4, sz), wallMat);
  w.position.set(x, .7, z);
  scene.add(w);
}

// ---------------------------------------------------------------------------
// Shapes: one InstancedMesh pair per shape kind (outline + body)
// ---------------------------------------------------------------------------
const SHAPE_CAP = CFG.NUM_SHAPES + 300;
const shapeMeshes = L.SHAPE_SPECS.map((sp) => {
  const gBody = new THREE.CylinderGeometry(.5, .5, 1.1, sp.sides).translate(0, .55, 0);
  const gRim = new THREE.CylinderGeometry(.5, .5, .9, sp.sides).translate(0, .45, 0);
  if (sp.sides === 4) { gBody.rotateY(Math.PI / 4); gRim.rotateY(Math.PI / 4); }
  const [h, s, v] = sp.hsv;
  const cMain = L.hsv(h, s, v), cRim = L.hsv(h, s, v * .6);
  const main = new THREE.InstancedMesh(gBody, new THREE.MeshLambertMaterial({ color: cMain }), SHAPE_CAP);
  const outline = new THREE.InstancedMesh(gRim, new THREE.MeshLambertMaterial({ color: cRim }), SHAPE_CAP);
  for (const m of [main, outline]) { m.frustumCulled = false; m.count = 0; scene.add(m); }
  return { main, outline, r: sp.r, gBody, gRim, cMain, cRim, pool: [], made: 0 };
});
const dummy = new THREE.Object3D();
const shapeCounts = new Array(shapeMeshes.length).fill(0);

function syncShapes() {
  shapeCounts.fill(0);
  for (const s of loaded) {
    const m = shapeMeshes[s.k];
    const i = shapeCounts[s.k];
    if (i >= SHAPE_CAP) continue;
    shapeCounts[s.k]++;
    const d = 2 * m.r;
    dummy.position.set(s.x, 0, s.z);
    dummy.rotation.set(0, s.rot, 0);
    dummy.scale.set(d, 1, d);
    dummy.updateMatrix();
    m.main.setMatrixAt(i, dummy.matrix);
    dummy.scale.set(d * 1.12, 1, d * 1.12);
    dummy.updateMatrix();
    m.outline.setMatrixAt(i, dummy.matrix);
  }
  for (let k = 0; k < shapeMeshes.length; k++) {
    const m = shapeMeshes[k];
    m.main.count = m.outline.count = shapeCounts[k];
    m.main.instanceMatrix.needsUpdate = true;
    m.outline.instanceMatrix.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------
// Bullets: a single InstancedMesh, only bullets near the player are drawn
// ---------------------------------------------------------------------------
const bulletMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(.5, 10, 8),
  new THREE.MeshLambertMaterial({ color: 0xffffff }), CFG.MAX_BULLETS);
bulletMesh.frustumCulled = false;
bulletMesh.count = 0;
bulletMesh.setColorAt(0, new THREE.Color(0xffffff));   // allocates instanceColor
scene.add(bulletMesh);
const tmpColor = new THREE.Color();

function syncBullets() {
  const r2 = (G.render + 4) * (G.render + 4);
  let n = 0;
  for (const b of bullets) {
    const dx = b.x - player.px, dz = b.z - player.pz;
    if (dx * dx + dz * dz > r2) continue;
    dummy.position.set(b.x, b.y, b.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(b.size);
    dummy.updateMatrix();
    bulletMesh.setMatrixAt(n, dummy.matrix);
    tmpColor.setHex(b.hex);
    bulletMesh.setColorAt(n, tmpColor);
    n++;
  }
  bulletMesh.count = n;
  bulletMesh.instanceMatrix.needsUpdate = true;
  bulletMesh.instanceColor.needsUpdate = true;
}

// ---------------------------------------------------------------------------
// Pop effects (like Roblox Tank Game): the thing swells a little, turns see-through and vanishes
// ---------------------------------------------------------------------------
const fxActive = [];
const easeOut = (t) => 1 - (1 - t) * (1 - t) * (1 - t);
const fadeMat = (hex) => new THREE.MeshLambertMaterial({ color: hex, transparent: true, depthWrite: false });

function spawnShapePop(e) {
  const sm = shapeMeshes[e.k];
  let fx = sm.pool.pop();
  if (!fx) {
    if (sm.made >= 28) return;
    sm.made++;
    const g = new THREE.Group();
    const mBody = fadeMat(sm.cMain), mRim = fadeMat(sm.cRim);
    const body = new THREE.Mesh(sm.gBody, mBody), rim = new THREE.Mesh(sm.gRim, mRim);
    const d = 2 * sm.r;
    body.scale.set(d, 1, d);
    rim.scale.set(d * 1.12, 1, d * 1.12);
    g.add(rim, body);
    scene.add(g);
    fx = { kind: 'shape', g, mats: [mBody, mRim], sm, age: 0, dur: .26 };
  }
  fx.age = 0;
  fx.g.position.set(e.x, 0, e.z);
  fx.g.rotation.y = e.rot;
  fx.g.scale.setScalar(1);
  fx.g.visible = true;
  fx.mats[0].opacity = fx.mats[1].opacity = 1;
  fxActive.push(fx);
}

const bulletPopGeo = new THREE.SphereGeometry(.5, 10, 8);
const bulletPopPool = []; let bulletPopMade = 0;
function spawnBulletPop(e) {
  let fx = bulletPopPool.pop();
  if (!fx) {
    if (bulletPopMade >= 150) return;
    bulletPopMade++;
    const mat = fadeMat(0xffffff);
    const mesh = new THREE.Mesh(bulletPopGeo, mat);
    scene.add(mesh);
    fx = { kind: 'bullet', mesh, mat, age: 0, dur: .17, size: 1 };
  }
  fx.age = 0; fx.size = e.size;
  fx.mat.color.setHex(e.hex);
  fx.mat.opacity = .9;
  fx.mesh.position.set(e.x, e.y, e.z);
  fx.mesh.scale.setScalar(e.size);
  fx.mesh.visible = true;
  fxActive.push(fx);
}

const tankPopGeo = new THREE.CylinderGeometry(1, 1, .9, 28).translate(0, .45, 0);
const tankPopPool = []; let tankPopMade = 0;
function spawnTankPop(e) {
  let fx = tankPopPool.pop();
  if (!fx) {
    if (tankPopMade >= 12) return;
    tankPopMade++;
    const mat = fadeMat(0xffffff);
    const mesh = new THREE.Mesh(tankPopGeo, mat);
    scene.add(mesh);
    fx = { kind: 'tank', mesh, mat, age: 0, dur: .5, r: 1 };
  }
  fx.age = 0; fx.r = e.r;
  fx.mat.color.setHex(e.hex);
  fx.mat.opacity = .85;
  fx.mesh.position.set(e.x, 0, e.z);
  fx.mesh.scale.set(e.r, 1, e.r);
  fx.mesh.visible = true;
  fxActive.push(fx);
}

function updateFx(dt) {
  for (let i = fxActive.length - 1; i >= 0; i--) {
    const fx = fxActive[i];
    fx.age += dt;
    const t = fx.age / fx.dur;
    if (t >= 1) {
      if (fx.kind === 'shape') { fx.g.visible = false; fx.sm.pool.push(fx); }
      else if (fx.kind === 'bullet') { fx.mesh.visible = false; bulletPopPool.push(fx); }
      else { fx.mesh.visible = false; tankPopPool.push(fx); }
      fxActive.splice(i, 1);
      continue;
    }
    const e = easeOut(t);
    if (fx.kind === 'shape') {
      fx.g.scale.setScalar(1 + .55 * e);
      fx.mats[0].opacity = fx.mats[1].opacity = 1 - t;
    } else if (fx.kind === 'bullet') {
      fx.mesh.scale.setScalar(fx.size * (1 + 1.3 * e));
      fx.mat.opacity = (1 - t) * .9;
    } else {
      const s = fx.r * (1 + .8 * e);
      fx.mesh.scale.set(s, 1 + .5 * e, s);
      fx.mat.opacity = (1 - t) * .85;
    }
  }
}

// Turn this frame's simulation events into pops and sounds.
function handleEvents() {
  for (const e of L.events) {
    const dist = e.x === undefined ? 0 : Math.hypot(e.x - player.px, e.z - player.pz);
    const near = Math.pow(Math.max(0, 1 - dist / (G.render * .85)), 1.5);
    const vol = e.mine ? 1 : near * .8;
    switch (e.t) {
      case 'shapePop': spawnShapePop(e); Snd.shapePop(e.k, vol); break;
      case 'bulletPop': spawnBulletPop(e); Snd.bulletPop(vol); break;
      case 'tankPop': spawnTankPop(e); Snd.tankPop(vol); break;
      case 'hit': Snd.hit(vol); break;
      case 'shot': Snd.shot(e.heavy, e.rapid, e.mine ? 1 : vol * .08); break;      // other tanks' guns are very quiet
      case 'clash': Snd.clash(vol * .6); break;
      case 'levelUp': Snd.levelUp(); break;
      case 'evolve': Snd.evolve(); break;
      default: break;
    }
  }
  L.events.length = 0;
}

// ---------------------------------------------------------------------------
// Tanks (Roblox Tank Game look: round coloured body, scalloped rim, raised contrasting cap)
// ---------------------------------------------------------------------------
const matCache = new Map();
const mat = (hex) => {
  let m = matCache.get(hex);
  if (!m) { m = new THREE.MeshLambertMaterial({ color: hex }); matCache.set(hex, m); }
  return m;
};
const geoCache = new Map();
const geo = (key, make) => {
  let g = geoCache.get(key);
  if (!g) { g = make(); geoCache.set(key, g); }
  return g;
};
function addCyl(parent, r, h, seg, hex, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo(`c${r}|${h}|${seg}`, () => new THREE.CylinderGeometry(r, r, h, seg)), mat(hex));
  m.position.set(x, y + h / 2, z);
  parent.add(m);
  return m;
}

function buildTankView(t) {
  const g = new THREE.Group();
  const { body, cap } = t.style;
  const B = (k) => L.hsv(body[0], body[1], body[2] * k);
  const C = (k) => L.hsv(cap[0], cap[1], cap[2] * k);
  addCyl(g, 1.175, .35, 32, B(.5));          // dark underlay = outline
  addCyl(g, .925, .6, 32, B(1));             // body disc
  for (let i = 0; i < 14; i++) {             // scalloped rim
    const a = (i / 14) * Math.PI * 2;
    addCyl(g, .31, .55, 10, B(.9), Math.cos(a) * .92, 0, Math.sin(a) * .92);
  }
  addCyl(g, .69, .7, 28, C(.6));             // cap collar
  addCyl(g, .6, .85, 28, C(1));              // raised centre cap
  const pivot = new THREE.Group();           // barrels rotate with this
  pivot.position.y = .55;
  g.add(pivot);
  const spikes = new THREE.Group();          // rammer spikes spin with this
  spikes.position.y = .45;
  g.add(spikes);
  scene.add(g);
  return { g, pivot, spikes, ver: -1, spin: 0 };
}

function buildBarrels(v, t) {
  while (v.pivot.children.length) v.pivot.remove(v.pivot.children[0]);
  while (v.spikes.children.length) v.spikes.remove(v.spikes.children[0]);
  const c = CLASSES[t.cls];
  const w = c.bw, ln = c.bl;
  const barrelGeo = geo(`b${w}|${ln}`, () => new THREE.CylinderGeometry(w / 2, w / 2, ln, 12).rotateX(Math.PI / 2).translate(0, 0, .35 + ln / 2));
  const tipGeo = geo(`t${w}|${ln}`, () => new THREE.CylinderGeometry(w * .64, w * .64, .3, 12).rotateX(Math.PI / 2).translate(0, 0, .35 + ln - .15));
  for (const [off, ang] of c.barrels) {
    const arm = new THREE.Group();
    arm.rotation.y = ang * Math.PI / 180;
    const barrel = new THREE.Mesh(barrelGeo, mat(L.hsv(0, 0, .17)));
    const tip = new THREE.Mesh(tipGeo, mat(L.hsv(0, 0, .42)));
    barrel.position.x = tip.position.x = off;
    arm.add(barrel, tip);
    v.pivot.add(arm);
  }
  const spikeGeo = geo('spike', () => new THREE.BoxGeometry(.8, .5, .8));
  for (let i = 0; i < c.spikes; i++) {
    const arm = new THREE.Group();
    arm.rotation.y = (i / c.spikes) * Math.PI * 2;
    const spike = new THREE.Mesh(spikeGeo, mat(L.hsv(0, 0, .3)));
    spike.position.z = 1.2;
    spike.rotation.y = Math.PI / 4;
    arm.add(spike);
    v.spikes.add(arm);
  }
}

const views = new Map();
function syncTanks(dt) {
  const current = new Set(tanks);
  for (const [t, v] of views) if (!current.has(t)) { scene.remove(v.g); views.delete(t); }
  for (const t of tanks) {
    let v = views.get(t);
    if (!v) { v = buildTankView(t); views.set(t, v); }
    if (v.ver !== t.clsVer) { buildBarrels(v, t); v.ver = t.clsVer; }
    v.g.visible = t.shown;
    if (!t.shown) continue;
    v.g.position.set(t.px, 0, t.pz);
    v.g.scale.setScalar(t.sizeF);
    v.pivot.rotation.y = t.aim;
    if (v.spikes.children.length) { v.spin += dt * 2.4; v.spikes.rotation.y = v.spin; }
  }
}

// ---------------------------------------------------------------------------
// Name + level tags above every tank (HTML elements moved to the tank's screen position)
// ---------------------------------------------------------------------------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tagBox = $('tags');
const tagMap = new Map();
const tagV = new THREE.Vector3();
function syncTags() {
  const current = new Set(tanks);
  for (const [t, tg] of tagMap) if (!current.has(t)) { tg.el.remove(); tagMap.delete(t); }
  const W = window.innerWidth, H = window.innerHeight;
  for (const t of tanks) {
    let tg = tagMap.get(t);
    if (!tg) {
      const el = document.createElement('div');
      el.className = 'tag' + (t === player ? ' me' : '');
      tagBox.appendChild(el);
      tg = { el, key: '', vis: true };
      tagMap.set(t, tg);
    }
    const key = t.label + '|' + t.level;
    if (tg.key !== key) { tg.key = key; tg.el.innerHTML = `<span class="nm">${esc(t.label)}</span><span class="lv">Lv ${t.level}</span>`; }
    let vis = t.shown;
    if (vis) {
      tagV.set(t.px, 1.2 * t.sizeF + .9, t.pz).project(camera);
      vis = tagV.z < 1 && Math.abs(tagV.x) < 1.1 && Math.abs(tagV.y) < 1.1;
      if (vis) tg.el.style.transform = `translate(${((tagV.x * .5 + .5) * W).toFixed(1)}px, ${((-tagV.y * .5 + .5) * H).toFixed(1)}px) translate(-50%, -100%)`;
    }
    if (vis !== tg.vis) { tg.vis = vis; tg.el.style.display = vis ? '' : 'none'; }
  }
}

// ---------------------------------------------------------------------------
// Health bars: pooled sprites, only for damaged things you can see
// ---------------------------------------------------------------------------
const barPool = [];
function getBar(i) {
  if (!barPool[i]) {
    const opts = { fog: false, depthTest: false, depthWrite: false, transparent: true };
    const bg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x12141f, ...opts }));
    const fg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x5ee27a, ...opts }));
    bg.center.set(0, .5); fg.center.set(0, .5);
    bg.renderOrder = 10; fg.renderOrder = 11;
    scene.add(bg, fg);
    barPool[i] = { bg, fg };
  }
  return barPool[i];
}
let barsUsed = 0;
function placeBar(i, x, z, back, width, pct, fwd, right) {
  const b = getBar(i);
  const px = x - fwd.x * back - right.x * width / 2, pz = z - fwd.z * back - right.z * width / 2;
  b.bg.position.set(px, .4, pz);
  b.fg.position.set(px, .4, pz);
  b.bg.scale.set(width + .16, .42, 1);
  b.fg.scale.set(Math.max(.01, width * pct), .3, 1);
  b.bg.visible = b.fg.visible = true;
}
function syncBars(fwd, right) {
  let i = 0;
  for (const t of tanks) {
    if (t.shown && t.hp < t.maxHp) placeBar(i++, t.px, t.pz, t.radius + .9, 2.8 * t.sizeF, Math.max(0, t.hp / t.maxHp), fwd, right);
  }
  for (const s of loaded) {
    if (s.hp < s.maxHp) placeBar(i++, s.x, s.z, s.radius + .6, s.radius * 2, Math.max(0, s.hp / s.maxHp), fwd, right);
  }
  for (let j = i; j < barsUsed; j++) barPool[j].bg.visible = barPool[j].fg.visible = false;
  barsUsed = i;
}

// ---------------------------------------------------------------------------
// Camera (orbit around the player). yaw 0 looks toward -z.
// ---------------------------------------------------------------------------
const cam = { yaw: 0, pitch: 59, dist: 49.4 };
let lastFar = 0;
function updateCamera() {
  const zoom = 1 + (player.sizeF - 1) * .7;                 // zoom out as your tank grows
  const dist = cam.dist * zoom;
  const y = cam.yaw * Math.PI / 180, p = cam.pitch * Math.PI / 180;
  const lx = Math.sin(y) * Math.cos(p), ly = -Math.sin(p), lz = -Math.cos(y) * Math.cos(p);
  camera.position.set(player.px - lx * dist, -ly * dist, player.pz - lz * dist);
  camera.lookAt(player.px, 0, player.pz);
  const want = dist + G.render + 25;
  if (Math.abs(want - lastFar) > 3) {
    lastFar = want;
    camera.far = want;
    camera.updateProjectionMatrix();
    scene.fog.near = dist + G.render * .55;
    scene.fog.far = dist + G.render;
  }
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
const keys = {};
const mouse = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
let shooting = false, rmb = false, shiftLock = false, spin = false, flip = false;
let phase = 'menu';                       // 'menu' | 'playing' | 'dead'
let settingsOpen = false;
const canvas = $('c');

// browsers only allow sound after a click or key press
const unlockAudio = () => Snd.unlock();
window.addEventListener('pointerdown', unlockAudio);
window.addEventListener('keydown', unlockAudio);

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  if (e.button === 0) shooting = true;
  if (e.button === 2) { rmb = true; try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } }
});
window.addEventListener('pointerup', (e) => {
  if (e.button === 0) shooting = false;
  if (e.button === 2) rmb = false;
});
window.addEventListener('pointermove', (e) => {
  mouse.x = e.clientX; mouse.y = e.clientY;
  if (settingsOpen || phase === 'menu') return;
  // Camera turns with right-drag or shift lock. Like Roblox: dragging down moves the camera up,
  // dragging right turns the view right.
  if (rmb || shiftLock) {
    cam.yaw += (e.movementX || 0) * sens;
    cam.pitch = clamp(cam.pitch + (e.movementY || 0) * sens, 20, 85);
  }
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  cam.dist = clamp(cam.dist + Math.sign(e.deltaY) * 4, 20, 110);
}, { passive: false });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; shooting = false; rmb = false; });

// Shift lock: the cursor is hidden (pointer lock), the camera follows the mouse, and the tank
// shoots where the crosshair points - like Roblox.
function setShiftLock(on, quiet = false) {
  if (on === shiftLock) return;
  if (on) {
    if (phase !== 'playing' || settingsOpen) return;
    shiftLock = true;
    try {
      const p = canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => { shiftLock = false; });
    } catch (err) { shiftLock = false; }
  } else {
    shiftLock = false;
    if (document.pointerLockElement === canvas) document.exitPointerLock();
  }
  if (!quiet) Snd.toggle(shiftLock);
}
document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement !== canvas) shiftLock = false; });
document.addEventListener('pointerlockerror', () => { shiftLock = false; });

function toggleAuto() { if (phase !== 'playing') return; G.auto = !G.auto; Snd.toggle(G.auto); }
function toggleSpin() { if (phase !== 'playing') return; spin = !spin; Snd.toggle(spin); }
function toggleFlip() { if (phase !== 'playing') return; flip = !flip; Snd.toggle(flip); }
function toggleMap() { const hidden = $('mapWrap').classList.toggle('hidden'); Snd.toggle(!hidden); }
function toggleMute() { const m = Snd.toggleMute(); L.addPopup(m ? 'Sound muted (M)' : 'Sound on'); if (!m) Snd.click(); }

function startGame() {
  const name = $('nameInput').value.trim() || 'You';
  store.set('name', name);
  L.spawnPlayer(name);
  phase = 'playing';
  $('menu').classList.add('hidden');
  $('dead').classList.add('hidden');
  cam.yaw = 0;
  Snd.spawn();
}
function respawn() {
  L.spawnPlayer(player.label);
  phase = 'playing';
  $('dead').classList.add('hidden');
  Snd.spawn();
}
function toggleSettings(open) {
  settingsOpen = open === undefined ? !settingsOpen : open;
  if (settingsOpen) { setShiftLock(false, true); rmb = false; }
  $('settings').classList.toggle('hidden', !settingsOpen);
  if (settingsOpen) Snd.open(); else Snd.close();
}

window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') { toggleSettings(); return; }
  if (e.target && e.target.tagName === 'INPUT') return;           // typing in a text/number box
  if (settingsOpen) return;
  if (e.code === 'Space') e.preventDefault();
  keys[e.code] = true;
  if (e.repeat) return;
  if (e.code === 'KeyT') { applyTheme(theme === 'dark' ? 'light' : 'dark'); Snd.toggle(theme === 'dark'); }
  if (e.code === 'KeyZ') toggleMap();
  if (e.code === 'KeyM') toggleMute();
  if (phase === 'playing' && !player.dead) {
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') setShiftLock(!shiftLock);
    else if (e.key.length === 1 && e.key >= '1' && e.key <= '6') { if (player.upgrade(UPGRADES[Number(e.key) - 1])) Snd.upgrade(); }
    else if (e.key === '7' || e.key === '8' || e.key === '9') {
      const opts = player.evolveOptions(), i = Number(e.key) - 7;
      if (i < opts.length) player.evolve(opts[i]);
    } else if (e.code === 'KeyE') toggleAuto();
    else if (e.code === 'KeyQ') toggleSpin();
    else if (e.code === 'KeyF') toggleFlip();
  }
  if (phase === 'dead' && (e.code === 'KeyR' || e.code === 'Enter')) respawn();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });

$('playForm').addEventListener('submit', (e) => { e.preventDefault(); startGame(); });
$('respawnBtn').addEventListener('click', respawn);
$('nameInput').value = store.get('name', '');
$('nameInput').focus();

// every button gets a click sound and a soft hover tick (the square tool buttons make toggle sounds instead)
document.addEventListener('click', (e) => {
  const b = e.target && e.target.closest ? e.target.closest('button') : null;
  if (b && !b.classList.contains('tool')) Snd.click();
}, true);
let lastHover = null;
document.addEventListener('pointerover', (e) => {
  const b = e.target && e.target.closest ? e.target.closest('button') : null;
  if (b && b !== lastHover && !b.disabled) Snd.hover();
  lastHover = b;
});

// ---------------------------------------------------------------------------
// Settings panel + tool buttons
// ---------------------------------------------------------------------------
const rdRange = $('rdRange'), rdNum = $('rdNum'), sensRange = $('sensRange');
const sfxRange = $('sfxRange'), musicRange = $('musicRange');
function syncSettingsUI() {
  rdRange.value = rdNum.value = G.render;
  $('rdOut').textContent = `${G.render} units`;
  sensRange.value = Math.round(sens * 100);
  $('sensOut').textContent = `${Math.round(sens * 100)}`;
  sfxRange.value = sfxVol; $('sfxOut').textContent = `${Math.round(sfxVol)}%`;
  musicRange.value = musicVol; $('musicOut').textContent = `${Math.round(musicVol)}%`;
}
function applyRender(v) { L.setRender(Number(v)); store.set('render', G.render); syncSettingsUI(); }
rdRange.addEventListener('input', () => applyRender(rdRange.value));
rdNum.addEventListener('change', () => applyRender(rdNum.value));
sensRange.addEventListener('input', () => { sens = Number(sensRange.value) / 100; store.set('sens', sensRange.value); syncSettingsUI(); });
sfxRange.addEventListener('input', () => { sfxVol = Number(sfxRange.value); store.set('sfx', sfxVol); Snd.setVolumes(sfxVol / 100, musicVol / 100); syncSettingsUI(); });
sfxRange.addEventListener('change', () => Snd.shapePop(1, 1));      // preview
musicRange.addEventListener('input', () => { musicVol = Number(musicRange.value); store.set('music', musicVol); Snd.setVolumes(sfxVol / 100, musicVol / 100); syncSettingsUI(); });
$('closeSettings').addEventListener('click', () => toggleSettings(false));
syncSettingsUI();

const themeBtns = [...document.querySelectorAll('[data-set-theme]')];
function syncThemeUI() {
  themeBtns.forEach((b) => {
    const on = b.dataset.setTheme === theme;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
}
themeBtns.forEach((b) => b.addEventListener('click', () => applyTheme(b.dataset.setTheme)));
applyTheme(theme);

// the four square buttons (bottom-right)
const toolLock = $('toolLock'), toolAuto = $('toolAuto'), toolRot = $('toolRot'), toolFlip = $('toolFlip');
toolLock.addEventListener('click', () => { setShiftLock(!shiftLock); toolLock.blur(); });
toolAuto.addEventListener('click', () => { toggleAuto(); toolAuto.blur(); });
toolRot.addEventListener('click', () => { toggleSpin(); toolRot.blur(); });
toolFlip.addEventListener('click', () => { toggleFlip(); toolFlip.blur(); });

// ---------------------------------------------------------------------------
// HUD (only touches the DOM when something changed)
// ---------------------------------------------------------------------------
const cache = new Map();
function setText(id, s) { if (cache.get(id) !== s) { cache.set(id, s); $(id).textContent = s; } }
function setHTML(id, s) { if (cache.get(id) !== s) { cache.set(id, s); $(id).innerHTML = s; } }
function fmt(n) {
  n = Math.floor(n);
  if (n < 1000) return String(n);
  if (n < 1e6) return (n / 1e3).toFixed(n < 1e4 ? 2 : 1).replace(/\.?0+$/, '') + 'k';
  return (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
}

// upgrade buttons are built once
const upgList = $('upgList');
UPGRADES.forEach((k, i) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.innerHTML = `<span class="k">${i + 1}</span><span>${UPGRADE_NAMES[i]}</span><span class="pips">${'<i class="pip"></i>'.repeat(MAX_UPG)}</span>`;
  b.addEventListener('click', () => { if (phase === 'playing' && player.upgrade(k)) Snd.upgrade(); b.blur(); });
  upgList.appendChild(b);
});
const upgButtons = [...upgList.children];

function updateHUD() {
  const p = player;
  const maxed = p.level >= CFG.MAX_LEVEL;
  setText('levelText', `Level ${p.level}  –  ${CLASSES[p.cls].name}`);
  const frac = maxed ? 1 : Math.min(1, p.xp / p.need());
  const pct = (frac * 100).toFixed(1) + '%';
  if (cache.get('xpw') !== pct) { cache.set('xpw', pct); $('xpFill').style.width = pct; }
  setText('xpText', maxed ? 'MAX LEVEL' : `${fmt(p.xp)} / ${fmt(p.need())} XP`);
  setHTML('popups', L.G.popups.map((q) => `<div>${esc(q.msg)}</div>`).join(''));
  setHTML('stats', `Score <b>${fmt(p.totalXp)}</b> &nbsp; Kills <b>${p.kills}</b>${G.auto ? ' <span class="dim">· auto-fire</span>' : ''}`);
  const nl = p.nextEvolveLevel();
  setText('evoHint', !p.dead && nl !== null && !p.canEvolve() ? `Next evolution: level ${nl}` : '');

  const hpPct = Math.max(0, p.hp / p.maxHp);
  const hw = (hpPct * 100).toFixed(1) + '%';
  if (cache.get('hpw') !== hw) { cache.set('hpw', hw); $('hpFill').style.width = hw; $('hpFill').classList.toggle('low', hpPct < .3); }
  setText('hpText', `${Math.max(0, Math.ceil(p.hp))} / ${Math.ceil(p.maxHp)}`);

  // leaderboard shows levels (not XP) with a thin yellow progress bar under each
  const top = tanks.slice().sort((a, b) => b.totalXp - a.totalXp).slice(0, 6);
  setHTML('board', top.map((t) => {
    const f = t.level >= CFG.MAX_LEVEL ? 100 : Math.round((t.xp / t.need()) * 100);
    return `<div class="lb${t === p ? ' me' : ''}"><div class="lbrow"><span class="nm">${esc(t.label)}</span><span class="lv">Lv ${t.level}</span></div><div class="lbbar"><i style="width:${f}%"></i></div></div>`;
  }).join(''));

  const key = p.points + '|' + UPGRADES.map((k) => p.upg[k]).join(',');
  if (cache.get('upg') !== key) {
    cache.set('upg', key);
    setText('upgHead', `Upgrade points: ${p.points}`);
    $('upgBox').classList.toggle('idle', p.points === 0);
    UPGRADES.forEach((k, i) => {
      upgButtons[i].disabled = p.points === 0 || p.upg[k] >= MAX_UPG;
      [...upgButtons[i].querySelectorAll('.pip')].forEach((el, n) => el.classList.toggle('on', n < p.upg[k]));
    });
  }

  const opts = phase === 'playing' && !p.dead ? p.evolveOptions() : [];
  const evoKey = p.cls + ':' + opts.join(',');
  if (cache.get('evo') !== evoKey) {
    cache.set('evo', evoKey);
    $('evolve').classList.toggle('hidden', opts.length === 0);
    const box = $('evolveOpts');
    box.innerHTML = '';
    opts.forEach((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = `${esc(CLASSES[c].name)}<small>${esc(CLASSES[c].desc)}  ·  press ${7 + i}</small>`;
      b.addEventListener('click', () => { if (phase === 'playing' && p.evolveOptions().includes(c)) p.evolve(c); b.blur(); });
      box.appendChild(b);
    });
  }
}

function setOn(el, on) {
  const k = el.id + ':on';
  if (cache.get(k) !== on) { cache.set(k, on); el.classList.toggle('on', on); el.setAttribute('aria-pressed', String(on)); }
}
function updateTools() {
  setOn(toolLock, shiftLock);
  setOn(toolAuto, G.auto);
  setOn(toolRot, spin);
  setOn(toolFlip, flip);
}
const crosshair = $('crosshair'), crossV = new THREE.Vector3();
function placeCrosshair(fwd) {                  // drawn where the barrel points (22 units ahead, or behind when flipped)
  const on = shiftLock && phase === 'playing';
  if (cache.get('cross') !== on) { cache.set('cross', on); crosshair.classList.toggle('hidden', !on); }
  if (!on) return;
  const d = flip ? -22 : 22;
  crossV.set(player.px + fwd.x * d, 0, player.pz + fwd.z * d).project(camera);
  crosshair.style.left = ((crossV.x * .5 + .5) * window.innerWidth) + 'px';
  crosshair.style.top = ((-crossV.y * .5 + .5) * window.innerHeight) + 'px';
}

// minimap (north is up the screen when the camera yaw is 0)
const mapCtx = $('map').getContext('2d');
function drawMap() {
  if ($('mapWrap').classList.contains('hidden')) return;
  const S = 200, k = S / (ARENA * 2);
  mapCtx.fillStyle = '#10152b'; mapCtx.fillRect(0, 0, S, S);
  mapCtx.fillStyle = '#1b2247';                                   // shape-rich centre
  mapCtx.beginPath(); mapCtx.arc(S / 2, S / 2, ARENA * .3 * k, 0, Math.PI * 2); mapCtx.fill();
  const vr = G.render * 2 * k;                                    // your render distance
  mapCtx.fillStyle = 'rgba(143,216,255,.16)';
  mapCtx.fillRect((player.px + ARENA) * k - vr / 2, (player.pz + ARENA) * k - vr / 2, vr, vr);
  mapCtx.fillStyle = '#ff5a4f';
  for (const t of tanks) if (t !== player) { mapCtx.beginPath(); mapCtx.arc((t.px + ARENA) * k, (t.pz + ARENA) * k, 2.5, 0, 7); mapCtx.fill(); }
  if (!player.dead) {
    mapCtx.fillStyle = '#8fd8ff'; mapCtx.strokeStyle = '#fff'; mapCtx.lineWidth = 2;
    mapCtx.beginPath(); mapCtx.arc((player.px + ARENA) * k, (player.pz + ARENA) * k, 4, 0, 7); mapCtx.fill(); mapCtx.stroke();
  }
  setText('mapInfo', `${Math.round(player.px)}, ${Math.round(player.pz)}`);
}

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hit = new THREE.Vector3();
function aimAngle() {
  ndc.set((mouse.x / window.innerWidth) * 2 - 1, -(mouse.y / window.innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  return ray.ray.intersectPlane(groundPlane, hit) ? Math.atan2(hit.x - player.px, hit.z - player.pz) : null;
}

let last = performance.now(), frames = 0, fpsT = 0, mapT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(.05, (now - last) / 1000);
  last = now;

  const y = cam.yaw * Math.PI / 180;
  const fwd = { x: Math.sin(y), z: -Math.cos(y) }, right = { x: Math.cos(y), z: Math.sin(y) };
  let mx = 0, mz = 0;
  if (phase === 'playing' && !settingsOpen) {
    const f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), r = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
    mx = fwd.x * f + right.x * r; mz = fwd.z * f + right.z * r;
    const n = Math.hypot(mx, mz);
    if (n > 0) { mx /= n; mz /= n; }
  }
  // where the cursor (or shift-lock crosshair) points; "face backwards" turns the barrels the other way
  let base = null;
  if (phase === 'playing') base = shiftLock ? Math.atan2(fwd.x, fwd.z) : aimAngle();
  L.update(dt, {
    moveX: mx, moveZ: mz,
    aim: base === null ? null : base + (flip ? Math.PI : 0),
    spin: phase === 'playing' && !settingsOpen && spin,
    shooting: phase === 'playing' && !settingsOpen && (shooting || keys.Space),
  });
  handleEvents();

  if (phase === 'playing' && player.dead) {
    phase = 'dead';
    setShiftLock(false, true);
    Snd.death();
    $('deadText').textContent = `Killed by ${player.killedBy}  ·  Level ${player.level}  ·  Score ${fmt(player.totalXp)}`;
    $('dead').classList.remove('hidden');
  }
  if (phase === 'menu') cam.yaw += dt * 4;          // slow fly-around behind the title screen

  updateCamera();
  camera.updateMatrixWorld();
  placeCrosshair(fwd);
  syncShapes();
  syncBullets();
  syncTanks(dt);
  updateFx(dt);
  syncBars(fwd, right);
  syncTags();
  renderer.render(scene, camera);

  updateHUD();
  updateTools();
  mapT += dt;
  if (mapT > .15) { mapT = 0; drawMap(); }
  frames++; fpsT += dt;
  if (fpsT >= .5) { setText('fps', `${Math.round(frames / fpsT)} FPS`); frames = 0; fpsT = 0; }
}

L.initWorld();
L.G.slow = 99;
requestAnimationFrame(frame);
