// logic.js - the whole game simulation. No rendering in here, so it can be tested without a browser.
// Coordinates: x/z is the ground plane, y is up. A tank "aim" angle `a` points along (sin a, cos a).

export const CFG = {
  ARENA: 500,          // half-size of the square map (map is 1000 x 1000)
  CELL: 30,            // chunk-grid cell size
  NUM_SHAPES: 2600,
  NUM_BOTS: 12,
  MAX_BULLETS: 420,
  MAX_LEVEL: 200,
  POINT_LEVELS: 65,    // you earn an upgrade point on every level up to this level
  SPIN_SPEED: 4.2,     // radians per second when the Rotate button is on (clockwise)
  RENDER_DEFAULT: 120,
  RENDER_MIN: 40,
  RENDER_MAX: 400,
};
const { ARENA, CELL } = CFG;
const MAX_SHAPE_R = 4.3;   // radius of the biggest shape (used for grid look-ups)

export const UPGRADES = ['health', 'damage', 'bspeed', 'reload', 'move', 'bhealth'];
export const UPGRADE_NAMES = ['Health', 'Damage', 'Bullet Speed', 'Reload', 'Move Speed', 'Bullet Health'];
export const MAX_UPG = 12;

// XP needed to go from level L to L+1. The sum for levels 1..199 is about 3.5 million.
export const xpNeed = (L) => Math.round(30 + 1.3125 * L * L);

// ---------------------------------------------------------------------------
// Tank classes. `lvl` = the level you need to become this class.
// barrels: [sideways offset, angle in degrees]. Multipliers apply on top of upgrades.
// recoil is a push (units/second) per volley: tiny for most, huge for shotguns.
// pen = bullet health multiplier (who wins when bullets clash). Shotguns have the highest.
// spread = random wobble for single-bullet guns; for pellet guns it is the half-angle of an even fan.
// ---------------------------------------------------------------------------
function mk(name, barrels, lvl, nxt, desc, o = {}) {
  return Object.assign({
    name, barrels, lvl, nxt, desc,
    bw: .68, bl: 1.75, alt: false, spread: 0, pellets: 1, reload: 1, dmg: 1, bspeed: 1,
    bsize: 1, pen: 1, hp: 1, speed: 1, body: 1, recoil: .35, spikes: 0, size: 1, life: 2.2,
  }, o);
}
const fan = (n, total) => Array.from({ length: n }, (_, i) => [0, -total / 2 + i * total / (n - 1)]);
const ring = (n) => Array.from({ length: n }, (_, i) => [0, i * 360 / n]);
const row = (n, gap) => Array.from({ length: n }, (_, i) => [(i - (n - 1) / 2) * gap, 0]);

export const CLASSES = {
  basic: mk('Tank', [[0, 0]], 1, ['double', 'spammer', 'rammer'], '', { recoil: .5 }),
  // ----- level 15
  double: mk('Double', [[-.5, 0], [.5, 0]], 15, ['triple', 'flank'], 'twin barrels',
    { bw: .5, bl: 1.7, alt: true, spread: .02, reload: .62, dmg: .8, bsize: .9, pen: .8, recoil: .3 }),
  spammer: mk('Spammer', [[0, 0]], 15, ['streamer', 'shotgun'], 'rapid spray',
    { bw: .95, bl: 1.3, spread: .07, reload: .3, dmg: .42, bspeed: 1.05, bsize: .7, pen: .5, recoil: .2 }),
  storm: mk('Storm', [[0, 0]], 15, ['streamer', 'shotgun'], 'ADMIN',
    { bw: 1.5, bl: 1.35, pellets: 15, spread: .01, reload: 9.0, dmg: 1.5, bspeed: .9, bsize: 3.2, pen: 2.5, recoil: 5, life: 1.2, size: 1.2, hp: 1 }),
  rammer: mk('Rammer', [], 15, ['juggernaut', 'berserker'], 'spikes, no gun',
    { hp: 1.4, speed: 1.2, body: 4.5, spikes: 8, recoil: 0 }),
  // ----- level 30
  triple: mk('Triple', fan(3, 44), 30, ['penta'], 'three-way shot',
    { bw: .5, bl: 1.6, spread: .03, reload: .85, dmg: .65, bsize: .85, pen: .7, recoil: .4, life: 2.0 }),
  flank: mk('Flank', [[0, 0], [0, 180]], 30, ['quad'], 'front + rear guns',
    { bw: .6, bl: 1.6, reload: .8, dmg: .8, bsize: .9, pen: .9, recoil: .1 }),
  streamer: mk('Streamer', [[0, 0]], 30, ['minigun'], 'very fast fire',
    { bw: .8, bl: 1.7, spread: .06, reload: .18, dmg: .45, bspeed: 1.1, bsize: .7, pen: .5, recoil: .12, life: 1.8 }),
  shotgun: mk('Shotgun', [[0, 0]], 30, ['blaster'], 'pellets + huge knockback',
    { bw: 1.0, bl: 1.2, pellets: 3, spread: .07, reload: 5.5, dmg: 1, bspeed: .9, bsize: 2.0, pen: 2.0, recoil: 30, life: 1.0 }),
  juggernaut: mk('Juggernaut', [], 30, ['titan'], 'huge and tough',
    { hp: 2.2, speed: .9, body: 6, spikes: 10, size: 1.25, recoil: 0 }),
  berserker: mk('Berserker', [], 30, ['reaper'], 'fast and deadly',
    { hp: 1.5, speed: 1.7, body: 6, spikes: 8, recoil: 0 }),
  // ----- level 45
  penta: mk('Penta', fan(5, 100), 45, ['hexa'], 'five-way shot',
    { bw: .45, bl: 1.5, spread: .03, reload: .9, dmg: .5, bsize: .8, pen: .6, recoil: .4, life: 1.8 }),
  quad: mk('Quad', ring(4), 45, ['octo'], 'four directions',
    { bw: .55, bl: 1.5, reload: .85, dmg: .7, bsize: .9, pen: .8, recoil: 0, life: 1.8 }),
  minigun: mk('Minigun', row(3, .6), 45, ['gatling'], 'bullet hose',
    { bw: .45, bl: 1.8, alt: true, spread: .06, reload: .16, dmg: .42, bspeed: 1.1, bsize: .65, pen: .45, recoil: .1, life: 1.8 }),
  // ----- level 60
  hexa: mk('Hexa', ring(6), 60, ['octo'], 'six directions',
    { bw: .45, bl: 1.5, reload: .9, dmg: .5, bsize: .8, pen: .7, hp: 1.1, size: 1.05, recoil: 0, life: 1.8 }),
  blaster: mk('Blaster', [[0, 0]], 60, ['devastator'], 'massive shotgun',
    { bw: 1.2, bl: 1.3, pellets: 9, spread: .38, reload: 2.6, dmg: .5, bspeed: 1.15, bsize: .85, pen: 2.2, recoil: 48, life: 1.1, size: 1.1 }),
  titan: mk('Titan', [], 60, ['doom'], 'unstoppable',
    { hp: 3.2, speed: .95, body: 9, spikes: 12, size: 1.45, recoil: 0 }),
  reaper: mk('Reaper', [], 60, ['doom'], 'blindingly fast',
    { hp: 2.4, speed: 2.0, body: 9, spikes: 10, size: 1.15, recoil: 0 }),
  // ----- level 75
  octo: mk('Octo', ring(8), 75, ['deca'], 'eight directions',
    { bw: .45, bl: 1.45, reload: .85, dmg: .5, bsize: .8, pen: .7, hp: 1.15, size: 1.08, recoil: 0, life: 1.7 }),
  gatling: mk('Gatling', row(5, .4), 75, ['tempest'], 'relentless fire',
    { bw: .36, bl: 1.85, alt: true, spread: .06, reload: .11, dmg: .42, bspeed: 1.15, bsize: .6, pen: .4, recoil: .1, life: 1.8 }),
  // ----- level 90
  deca: mk('Deca', ring(10), 90, ['ultra'], 'ten directions',
    { bw: .42, bl: 1.4, reload: .85, dmg: .5, bsize: .78, pen: .7, hp: 1.25, size: 1.12, recoil: 0, life: 1.6 }),
  devastator: mk('Devastator', [[0, 0]], 90, [], 'the ultimate shotgun',
    { bw: 1.5, bl: 1.35, pellets: 5, spread: .01, reload: 9.0, dmg: 1.2, bspeed: .7, bsize: 3.0, pen: 2.4, recoil: 62, life: 0.9, size: 1.2, hp: .65 }),
  // ----- level 100
  tempest: mk('Tempest', row(7, .4), 100, [], 'a storm of bullets',
    { bw: .32, bl: 2.0, alt: true, spread: .07, reload: .07, dmg: .4, bspeed: 1.2, bsize: .6, pen: .4, recoil: .1, life: 1.8, hp: 1.2, size: 1.1 }),
  // ----- level 110
  doom: mk('DOOM', [], 110, [], 'the end of everything',
    { hp: 4.5, speed: 1.5, body: 14, spikes: 14, size: 1.7, recoil: 0 }),
  // ----- level 130
  ultra: mk('ULTRA', ring(16), 130, [], 'fires everywhere',
    { bw: .4, bl: 1.3, spread: .02, reload: .9, dmg: .5, bsize: .72, pen: .75, hp: .8, size: 1.2, recoil: 0, life: 1.5 }),
};

export function hsv(h, s, v) {
  h = ((h % 360) + 360) % 360;
  const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; } else if (h < 180) { g = c; b = x; }
  else if (h < 240) { g = x; b = c; } else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
  return (Math.round((r + m) * 255) << 16) | (Math.round((g + m) * 255) << 8) | Math.round((b + m) * 255);
}

// The bigger shapes are rare and sit nearer the middle of the map; they pay out far more XP.
export const SHAPE_SPECS = [
  { kind: 'square',   sides: 4, hp: 22,   xp: 10000,   hsv: [48, .75, .95],  r: 1.0,  touch: 4 },
  { kind: 'triangle', sides: 3, hp: 48,   xp: 25,   hsv: [355, .65, .95], r: 1.15, touch: 10 },
  { kind: 'pentagon', sides: 5, hp: 170,  xp: 130,  hsv: [225, .60, .95], r: 1.9,  touch: 18 },
  { kind: 'hexagon',  sides: 6, hp: 800,  xp: 1100, hsv: [150, .55, .90], r: 2.7,  touch: 30 },
  { kind: 'alpha',    sides: 7, hp: 4000, xp: 9000, hsv: [275, .50, .95], r: 4.2,  touch: 60 },
];
export const BOT_NAMES = ['Axiom', 'Blitz', 'Cobalt', 'Dune', 'Echo', 'Flux', 'Gizmo', 'Havoc',
  'Ion', 'Jinx', 'Kilo', 'Lumen', 'Moxie', 'Nova', 'Orbit', 'Pixel'];
// { body, cap } - coloured body with a contrasting centre cap, like Roblox Tank Game
export const PLAYER_STYLE = { body: [200, .50, .95], cap: [0, .80, .90] };
export const BOT_STYLES = [
  { body: [20, .55, .95], cap: [210, .80, .85] }, { body: [120, .50, .85], cap: [300, .60, .80] },
  { body: [280, .45, .95], cap: [50, .85, .95] }, { body: [350, .50, .95], cap: [180, .70, .80] },
  { body: [50, .60, .95], cap: [250, .70, .80] }, { body: [170, .50, .90], cap: [10, .80, .90] },
];

// ---------------------------------------------------------------------------
// Global state
// ---------------------------------------------------------------------------
export const G = {
  t: 0, auto: false, render: CFG.RENDER_DEFAULT,
  popups: [],            // { msg, expires }
  respawns: [],          // { when, kind: 'bot' | 'shape' }
  slow: 99,
};
export const tanks = [];
export const bullets = [];
export const loaded = new Set();   // shapes close enough to the player to be drawn
export const events = [];          // things that happened this frame (pops, shots, hits...). The renderer drains it.
const grid = new Map();            // cell key -> ShapeData[]
const deadShapes = [];
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function emit(e) { if (events.length < 400) events.push(e); }
function nearPlayer(x, z, extra = 4) {
  const dx = x - player.px, dz = z - player.pz, r = G.render + extra;
  return dx * dx + dz * dz < r * r;
}

export function addPopup(msg) {
  G.popups.unshift({ msg, expires: G.t + 3 });
  G.popups.length = Math.min(G.popups.length, 3);
}

// ---------------------------------------------------------------------------
// Shapes: plain data in a chunk grid. The renderer only draws the `loaded` ones.
// ---------------------------------------------------------------------------
const cellKey = (i, j) => i * 1024 + j;

function gridAdd(s) {
  s.ci = Math.floor((s.x + ARENA) / CELL);
  s.cj = Math.floor((s.z + ARENA) / CELL);
  const k = cellKey(s.ci, s.cj);
  let l = grid.get(k);
  if (!l) { l = []; grid.set(k, l); }
  l.push(s);
}
function gridRemove(s) {
  const l = grid.get(cellKey(s.ci, s.cj));
  if (l) { const i = l.indexOf(s); if (i >= 0) l.splice(i, 1); }
}
function gridMoveIfNeeded(s) {
  const ci = Math.floor((s.x + ARENA) / CELL), cj = Math.floor((s.z + ARENA) / CELL);
  if (ci !== s.ci || cj !== s.cj) { gridRemove(s); gridAdd(s); }
}
// All shapes whose cell touches the square of half-size m around (x, z). Fills and returns `out`.
function shapesNear(x, z, m, out) {
  out.length = 0;
  const i0 = Math.floor((x - m + ARENA) / CELL), i1 = Math.floor((x + m + ARENA) / CELL);
  const j0 = Math.floor((z - m + ARENA) / CELL), j1 = Math.floor((z + m + ARENA) / CELL);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const l = grid.get(cellKey(i, j));
    if (l) for (let n = 0; n < l.length; n++) out.push(l[n]);
  }
  return out;
}
const nearBot = [], nearTank = [], nearBullet = [];

function chooseSpec(x, z) {
  const d = Math.hypot(x, z);
  // weights: square, triangle, pentagon, hexagon, alpha
  const w = d < ARENA * .15 ? [28, 26, 28, 14, 4]
    : d < ARENA * .3 ? [42, 28, 20, 9, 1]
    : d < ARENA * .6 ? [60, 28, 9, 3, 0]
    : [68, 26, 6, 0, 0];
  let r = Math.random() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < w.length; i++) { if ((r -= w[i]) <= 0) return i; }
  return 0;
}

function newShape() {
  const m = 6;
  const x = rand(-ARENA + m, ARENA - m), z = rand(-ARENA + m, ARENA - m);
  const k = chooseSpec(x, z), sp = SHAPE_SPECS[k];
  const a = rand(0, Math.PI * 2), v = rand(.3, 1.2);
  const s = {
    k, kind: sp.kind, hp: sp.hp, maxHp: sp.hp, xpVal: sp.xp, touch: sp.touch, radius: sp.r * .95,
    x, z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, spin: rand(-.7, .7), rot: rand(0, 6.28),
    dead: false, loaded: false, ci: 0, cj: 0,
  };
  gridAdd(s);
  return s;
}

function hurtShape(s, amt, attacker) {
  if (s.dead) return;
  s.hp -= amt;
  if (s.hp <= 0) {
    s.dead = true;
    deadShapes.push(s);
    if (nearPlayer(s.x, s.z)) emit({ t: 'shapePop', k: s.k, x: s.x, z: s.z, rot: s.rot });
    if (attacker && !attacker.dead) attacker.gainXp(s.xpVal, s.kind[0].toUpperCase() + s.kind.slice(1));
  }
}

// ---------------------------------------------------------------------------
// Tanks
// ---------------------------------------------------------------------------
export class Tank {
  constructor(x, z, style, label, isPlayer = false) {
    this.px = x; this.pz = z;
    this.style = style; this.label = label; this.isPlayer = isPlayer;
    this.shown = true;
    this.bulletHex = hsv(style.body[0], Math.min(1, style.body[1] + .25), style.body[2] * .95);
    this.bodyHex = hsv(style.body[0], style.body[1], style.body[2]);
    this.target = null; this.wander = null; this.think = 0;
    this.strafe = Math.random() < .5 ? -1 : 1;
    this.initStats();
  }
  initStats() {
    this.cls = 'basic'; this.clsVer = 0; this.bi = 0;
    this.level = 1; this.xp = 0; this.totalXp = 0; this.points = 0; this.kills = 0;
    this.upg = { health: 0, damage: 0, bspeed: 0, reload: 0, move: 0, bhealth: 0 };
    this.vx = 0; this.vz = 0; this.aim = 0; this.cool = 0; this.lastHit = -99;
    this.dead = false; this.killedBy = '';
    this.recalc();
    this.hp = this.maxHp;
  }
  recalc() {
    const u = this.upg, c = CLASSES[this.cls], lv = this.level;
    this.sizeF = (1 + 1.2 * (1 - Math.exp(-(lv - 1) / 70))) * c.size;      // grows, then levels off
    this.radius = 1.15 * this.sizeF;
    this.maxHp = (60 + 18 * u.health + 6 * (lv - 1)) * c.hp;
    this.dmg = (7 + 2.5 * u.damage) * (1 + .01 * (lv - 1)) * c.dmg;
    this.bspeed = (24 + 3 * u.bspeed) * c.bspeed;
    this.reload = Math.max(.045, .55 * Math.pow(.88, u.reload) * c.reload);
    this.speed = Math.max(7, 12 + .8 * u.move - .03 * lv) * c.speed;
    this.bodyDmg = 10 * c.body;
    this.bh = (6 + 3 * u.bhealth + .08 * (lv - 1)) * c.pen;       // bullet health: who wins a bullet clash
    this.barrels = c.barrels;
    this.muzzleLen = .35 + c.bl;
  }
  need() { return xpNeed(this.level); }
  evolveOptions() { return CLASSES[this.cls].nxt.filter((n) => CLASSES[n].lvl <= this.level); }
  canEvolve() { return this.evolveOptions().length > 0; }
  nextEvolveLevel() {
    const l = CLASSES[this.cls].nxt.map((n) => CLASSES[n].lvl);
    return l.length ? Math.min(...l) : null;
  }
  evolve(cls) {
    const ratio = this.hp / this.maxHp;
    this.cls = cls; this.clsVer++;
    this.recalc();
    this.hp = Math.max(this.hp, this.maxHp * Math.max(ratio, .6));
    if (this.isPlayer) { addPopup(`EVOLVED INTO ${CLASSES[cls].name.toUpperCase()}!`); emit({ t: 'evolve' }); }
  }
  gainXp(amt, reason = '') {
    if (this.isPlayer && amt >= 1) addPopup(`+${Math.floor(amt).toLocaleString('en-US')} XP   ${reason}`);
    this.xp += amt; this.totalXp += amt;
    while (this.level < CFG.MAX_LEVEL && this.xp >= this.need()) {
      this.xp -= this.need(); this.level++;
      if (this.level <= CFG.POINT_LEVELS) this.points++;
      this.recalc();
      this.hp = Math.min(this.maxHp, this.hp + this.maxHp * .25);
      if (this.isPlayer) { addPopup(`LEVEL UP!  Level ${this.level}`); emit({ t: 'levelUp' }); }
      else {
        while (this.points > 0) {
          const open = UPGRADES.filter((k) => this.upg[k] < MAX_UPG);
          if (!open.length) { this.points = 0; break; }
          this.upgrade(pick(open));
        }
      }
    }
    if (!this.isPlayer) while (this.canEvolve()) this.evolve(pick(this.evolveOptions()));
  }
  upgrade(key) {
    if (this.points > 0 && this.upg[key] < MAX_UPG) {
      this.upg[key]++; this.points--;
      this.recalc();
      if (key === 'health') this.hp += 18;
      return true;
    }
    return false;
  }
  shoot() {
    if (this.cool > 0 || this.dead || !this.barrels.length) return;
    const c = CLASSES[this.cls];
    this.cool = this.reload;
    let fired = this.barrels;
    if (c.alt) { fired = [this.barrels[this.bi % this.barrels.length]]; this.bi++; }
    const sf = this.sizeF, size = (.55 * sf + .25) * c.bsize, len = this.muzzleLen * sf;
    const recoil = c.recoil * (this.isPlayer ? 1 : .35);
    for (const [off, ang] of fired) {
      const base = this.aim + ang * Math.PI / 180;
      const sb = Math.sin(base), cb = Math.cos(base);
      const mx = this.px + sb * len + cb * off * sf, mz = this.pz + cb * len - sb * off * sf;
      for (let n = 0; n < c.pellets; n++) {
        if (bullets.length >= CFG.MAX_BULLETS) break;
        let a, sp = this.bspeed;
        if (c.pellets > 1) {                       // shotgun: an even fan centred on the barrel, only a hair of jitter
          a = base + (n / (c.pellets - 1) * 2 - 1) * c.spread + rand(-.015, .015);
          sp *= rand(.95, 1.05);
        } else a = base + rand(-c.spread, c.spread);
        bullets.push({
          owner: this, x: mx, y: .6 * sf, z: mz, vx: Math.sin(a) * sp, vz: Math.cos(a) * sp,
          dmg: this.dmg, bh: this.bh, size, r: size / 2, life: c.life, dead: false, hex: this.bulletHex, i: 0,
        });
      }
      this.vx -= sb * recoil; this.vz -= cb * recoil;
    }
    if (this.isPlayer || nearPlayer(this.px, this.pz)) {
      emit({ t: 'shot', x: this.px, z: this.pz, mine: this.isPlayer, heavy: c.pellets > 1, rapid: this.reload < .14 });
    }
  }
}

function hurtTank(t, amt, attacker) {
  if (t.dead) return;
  t.hp -= amt; t.lastHit = G.t;
  if (t.hp <= 0) killTank(t, attacker);
}

export function killTank(t, killer) {
  if (t.dead) return;
  t.dead = true;
  t.killedBy = killer ? killer.label : 'a shape';
  if (t.isPlayer || nearPlayer(t.px, t.pz)) emit({ t: 'tankPop', x: t.px, z: t.pz, r: t.radius, hex: t.bodyHex, mine: t.isPlayer });
  if (killer && !killer.dead) { killer.gainXp(25 + t.totalXp * .5, `Killed ${t.label}`); killer.kills++; }
  const i = tanks.indexOf(t);
  if (i >= 0) tanks.splice(i, 1);
  if (!t.isPlayer) G.respawns.push({ when: G.t + 5, kind: 'bot' });
}

function spawnBot(x, z) {
  if (x === undefined) { x = rand(-ARENA + 6, ARENA - 6); z = rand(-ARENA + 6, ARENA - 6); }
  const b = new Tank(x, z, pick(BOT_STYLES), pick(BOT_NAMES));
  const r = Math.random();                                  // most bots are low level, a few are veterans
  b.gainXp(r < .6 ? rand(0, 1500) : r < .9 ? rand(1500, 20000) : rand(20000, 150000));
  tanks.push(b);
  return b;
}

export const player = new Tank(0, 0, PLAYER_STYLE, 'You', true);
player.dead = true;               // alive only after the player presses Play

export function spawnPlayer(name) {
  player.initStats();
  if (name) player.label = name;
  player.px = rand(-150, 150); player.pz = rand(-150, 150);
  player.shown = true;
  if (!tanks.includes(player)) tanks.push(player);
  G.slow = 99;
}

export function initWorld() {
  for (let i = 0; i < CFG.NUM_BOTS; i++) {
    if (i < 3) { const a = rand(0, 6.28), d = rand(50, 90); spawnBot(Math.cos(a) * d, Math.sin(a) * d); }
    else spawnBot();
  }
  for (let i = 0; i < CFG.NUM_SHAPES; i++) newShape();
}

export function setRender(n) {
  G.render = clamp(Math.round(n) || CFG.RENDER_DEFAULT, CFG.RENDER_MIN, CFG.RENDER_MAX);
  G.slow = 99;
}

// ---------------------------------------------------------------------------
// Bot AI
// ---------------------------------------------------------------------------
function botThink(b, dt, out) {
  b.think -= dt;
  if (b.think <= 0) {
    b.think = rand(.4, 1.0);
    let best = null, bd = 1e9;
    for (const o of tanks) {
      if (o === b) continue;
      const d = Math.hypot(o.px - b.px, o.pz - b.pz) * .75;       // slightly prefer fights
      if (d < bd) { best = o; bd = d; }
    }
    for (const s of shapesNear(b.px, b.pz, 40, nearBot)) {
      if (s.dead) continue;
      const d = Math.hypot(s.x - b.px, s.z - b.pz) - s.radius * .5;
      if (d < bd) { best = s; bd = d; }
    }
    b.target = bd < 40 ? best : null;
    if (Math.random() < .3) b.strafe *= -1;
    if (!b.target && (Math.random() < .5 || !b.wander)) {
      const lim = ARENA - 10;
      b.wander = { x: clamp(b.px + rand(-150, 150), -lim, lim), z: clamp(b.pz + rand(-150, 150), -lim, lim) };
    }
  }
  out.x = 0; out.z = 0;
  const tg = b.target;
  if (tg && !tg.dead) {
    const tx = tg instanceof Tank ? tg.px : tg.x, tz = tg instanceof Tank ? tg.pz : tg.z;
    const dx = tx - b.px, dz = tz - b.pz, d = Math.hypot(dx, dz) || .001;
    b.aim = Math.atan2(dx, dz) + Math.sin(G.t * 3 + b.level) * .05;
    if (!b.barrels.length) { out.x = dx / d; out.z = dz / d; }      // rammers just charge
    else {
      if (d > 14) { out.x = dx / d; out.z = dz / d; }
      else if (d < 7) { out.x = -dx / d; out.z = -dz / d; }
      else { out.x = (dz / d) * b.strafe; out.z = (-dx / d) * b.strafe; }
      if (d < 30) b.shoot();
    }
  } else if (b.wander) {
    const dx = b.wander.x - b.px, dz = b.wander.z - b.pz, d = Math.hypot(dx, dz);
    if (d > 2) { out.x = dx / d; out.z = dz / d; }
  }
}

// ---------------------------------------------------------------------------
// Chunk loading: decide which shapes / tanks are close enough to be drawn
// ---------------------------------------------------------------------------
function refreshLoaded() {
  const px = player.px, pz = player.pz, R = G.render, r2 = R * R, u2 = (R + 12) * (R + 12);
  for (const s of loaded) {
    const dx = s.x - px, dz = s.z - pz;
    if (dx * dx + dz * dz > u2) { loaded.delete(s); s.loaded = false; }
  }
  const i0 = Math.floor((px - R + ARENA) / CELL), i1 = Math.floor((px + R + ARENA) / CELL);
  const j0 = Math.floor((pz - R + ARENA) / CELL), j1 = Math.floor((pz + R + ARENA) / CELL);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const l = grid.get(cellKey(i, j));
    if (!l) continue;
    for (const s of l) {
      if (s.loaded || s.dead) continue;
      const dx = s.x - px, dz = s.z - pz;
      if (dx * dx + dz * dz < r2) { loaded.add(s); s.loaded = true; }
    }
  }
  for (const t of tanks) {
    if (t === player) continue;
    const dx = t.px - px, dz = t.pz - pz;
    t.shown = dx * dx + dz * dz < u2;
  }
}

// ---------------------------------------------------------------------------
// Bullet clashes: bullets from different tanks collide instead of passing through each other.
// Each bullet loses health equal to the other bullet's health, so the one with more bullet health
// survives (with what is left) and the other pops. Equal health = both pop.
// ---------------------------------------------------------------------------
const BCELL = 8;
function clashBullets(dt) {
  if (bullets.length < 2) return;
  const cells = new Map();
  for (let n = 0; n < bullets.length; n++) {
    const b = bullets[n];
    b.i = n;
    if (b.dead) continue;
    const k = Math.floor(b.x / BCELL) * 8192 + Math.floor(b.z / BCELL);
    const l = cells.get(k);
    if (l) l.push(b); else cells.set(k, [b]);
  }
  for (const b of bullets) {
    if (b.dead) continue;
    const ci = Math.floor(b.x / BCELL), cj = Math.floor(b.z / BCELL);
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
      const l = cells.get(i * 8192 + j);
      if (!l) continue;
      for (const o of l) {
        if (o.i <= b.i || o.owner === b.owner || o.dead || b.dead) continue;
        // closest approach during this frame (bullets are fast, so test the path, not just the end point)
        const vx = b.vx - o.vx, vz = b.vz - o.vz;
        const p0x = b.x - o.x - vx * dt, p0z = b.z - o.z - vz * dt;
        const vv = vx * vx + vz * vz;
        const t = vv > 1e-6 ? clamp(-(p0x * vx + p0z * vz) / vv, 0, dt) : 0;
        const cx = p0x + vx * t, cz = p0z + vz * t, m = b.r + o.r + .15;
        if (cx * cx + cz * cz < m * m) {
          const hb = b.bh, ho = o.bh;
          b.bh -= ho; o.bh -= hb;
          if (b.bh <= 0) b.dead = true;
          if (o.bh <= 0) o.dead = true;
          if (nearPlayer(b.x, b.z)) emit({ t: 'clash', x: b.x, z: b.z });
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Main update. inp = { moveX, moveZ, aim (radians | null), spin (bool), shooting (bool) }
// ---------------------------------------------------------------------------
const botMove = { x: 0, z: 0 };

export function update(dt, inp) {
  G.t += dt;

  if (G.respawns.length) {
    const keep = [];
    for (const r of G.respawns) {
      if (r.when <= G.t) { if (r.kind === 'bot') spawnBot(); else newShape(); } else keep.push(r);
    }
    G.respawns = keep;
  }

  // tank control + physics
  for (const t of tanks.slice()) {
    if (t.dead) continue;
    t.cool -= dt;
    let mx, mz;
    if (t.isPlayer) {
      mx = inp.moveX; mz = inp.moveZ;
      if (inp.spin) t.aim -= CFG.SPIN_SPEED * dt;                     // clockwise as seen from above
      else if (inp.aim !== null && inp.aim !== undefined) t.aim = inp.aim;
      if (inp.shooting || G.auto) t.shoot();
    } else { botThink(t, dt, botMove); mx = botMove.x; mz = botMove.z; }
    const f = Math.min(1, 5 * dt);
    t.vx += (mx * t.speed - t.vx) * f;
    t.vz += (mz * t.speed - t.vz) * f;
    const lim = ARENA - t.radius;
    t.px = clamp(t.px + t.vx * dt, -lim, lim);
    t.pz = clamp(t.pz + t.vz * dt, -lim, lim);
    if (G.t - t.lastHit > 5 && t.hp < t.maxHp) t.hp = Math.min(t.maxHp, t.hp + t.maxHp * .03 * dt);   // slow regen
  }

  // loaded shapes drift and spin (unloaded shapes stay frozen)
  for (const s of loaded) {
    s.x += s.vx * dt; s.z += s.vz * dt;
    const lim = ARENA - s.radius;
    if (Math.abs(s.x) > lim) { s.vx *= -1; s.x = clamp(s.x, -lim, lim); }
    if (Math.abs(s.z) > lim) { s.vz *= -1; s.z = clamp(s.z, -lim, lim); }
    const f = 1 - .15 * dt;
    s.vx *= f; s.vz *= f;
    s.rot += s.spin * dt;
    gridMoveIfNeeded(s);
  }

  // tank / shape collisions
  for (const t of tanks.slice()) {
    if (t.dead) continue;
    for (const s of shapesNear(t.px, t.pz, t.radius + MAX_SHAPE_R, nearTank)) {
      if (s.dead) continue;
      const dx = t.px - s.x, dz = t.pz - s.z, m = t.radius + s.radius;
      if (Math.abs(dx) > m || Math.abs(dz) > m) continue;
      const d = Math.hypot(dx, dz) || .001;
      if (d < m) {
        const nx = dx / d, nz = dz / d, push = m - d;
        t.px += nx * push * .7; t.pz += nz * push * .7;
        s.x -= nx * push * .3; s.z -= nz * push * .3; gridMoveIfNeeded(s);
        s.vx -= nx * 15 * dt; s.vz -= nz * 15 * dt;
        hurtShape(s, t.bodyDmg * dt, t);
        hurtTank(t, s.touch * dt, null);
        if (t.dead) break;
      }
    }
  }
  // tank / tank collisions
  const ts = tanks.slice();
  for (let i = 0; i < ts.length; i++) for (let j = i + 1; j < ts.length; j++) {
    const a = ts[i], b = ts[j];
    if (a.dead || b.dead) continue;
    const dx = a.px - b.px, dz = a.pz - b.pz, m = a.radius + b.radius;
    if (Math.abs(dx) > m || Math.abs(dz) > m) continue;
    const d = Math.hypot(dx, dz) || .001;
    if (d < m) {
      const nx = dx / d, nz = dz / d, push = (m - d) * .5;
      a.px += nx * push; a.pz += nz * push; b.px -= nx * push; b.pz -= nz * push;
      hurtTank(a, b.bodyDmg * dt * .6, b);
      hurtTank(b, a.bodyDmg * dt * .6, a);
    }
  }

  // bullets
  const liveTanks = tanks.filter((t) => !t.dead);
  for (const b of bullets) {
    b.x += b.vx * dt; b.z += b.vz * dt; b.life -= dt;
    if (b.life <= 0 || Math.abs(b.x) > ARENA || Math.abs(b.z) > ARENA) { b.dead = true; continue; }
    const r = b.r;
    let hit = false;
    for (const s of shapesNear(b.x, b.z, r + MAX_SHAPE_R, nearBullet)) {
      if (s.dead) continue;
      const m = s.radius + r, dx = s.x - b.x, dz = s.z - b.z;
      if (dx * dx + dz * dz < m * m) { hurtShape(s, b.dmg, b.owner); hit = true; break; }
    }
    if (!hit) {
      for (const t of liveTanks) {
        if (t === b.owner || t.dead) continue;
        const m = t.radius + r, dx = t.px - b.x, dz = t.pz - b.z;
        if (Math.abs(dx) < m && Math.abs(dz) < m && dx * dx + dz * dz < m * m) {
          hurtTank(t, b.dmg, b.owner);
          const n = Math.hypot(b.vx, b.vz) || 1;
          t.vx += (b.vx / n) * .5; t.vz += (b.vz / n) * .5;           // small nudge only
          if (nearPlayer(t.px, t.pz)) emit({ t: 'hit', x: t.px, z: t.pz, mine: t === player });
          hit = true; break;
        }
      }
    }
    if (hit) b.dead = true;
  }
  clashBullets(dt);
  let w = 0;
  for (let i = 0; i < bullets.length; i++) {
    const b = bullets[i];
    if (!b.dead) bullets[w++] = b;
    else if (nearPlayer(b.x, b.z)) emit({ t: 'bulletPop', x: b.x, y: b.y, z: b.z, size: b.size, hex: b.hex });
  }
  bullets.length = w;

  // remove destroyed shapes, queue respawns
  if (deadShapes.length) {
    for (const s of deadShapes) {
      gridRemove(s); loaded.delete(s); s.loaded = false;
      G.respawns.push({ when: G.t + rand(4, 9), kind: 'shape' });
    }
    deadShapes.length = 0;
  }

  // slow tasks
  G.slow += dt;
  if (G.slow >= .15) { G.slow = 0; refreshLoaded(); }
  G.popups = G.popups.filter((p) => p.expires > G.t);
}
