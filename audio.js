// audio.js - every sound effect and the background music are synthesized with the Web Audio API.
// No audio files are needed. Browsers only allow sound after a click/keypress, so call unlock() from one.

let ctx = null, master = null, sfxBus = null, musicBus = null, reverbIn = null, noiseBuf = null;
let sfxVol = .7, musicVol = .3, muted = false;
let voices = 0, musicTimer = null;
let chordIdx = 0, nextChordT = 0, nextBellT = 0;
const lastPlayed = {};

const rnd = (a, b) => a + Math.random() * (b - a);
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);
const gate = (key, gapMs) => {           // rate-limit a sound so mass events don't turn into noise
  const t = performance.now();
  if (t - (lastPlayed[key] || 0) < gapMs) return false;
  lastPlayed[key] = t;
  return true;
};

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { ctx = new AC(); } catch (e) { ctx = null; return; }
    build();
  }
  if (ctx.state === 'suspended') ctx.resume();
  startMusic();
}

function build() {
  const comp = ctx.createDynamicsCompressor();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 1;
  master.connect(comp);
  comp.connect(ctx.destination);
  sfxBus = ctx.createGain(); sfxBus.gain.value = sfxVol; sfxBus.connect(master);
  musicBus = ctx.createGain(); musicBus.gain.value = musicVol; musicBus.connect(master);

  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

  // a soft synthetic reverb for the music
  const conv = ctx.createConvolver();
  const len = Math.floor(ctx.sampleRate * 3);
  const imp = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const ch = imp.getChannelData(c);
    for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.5);
  }
  conv.buffer = imp;
  reverbIn = ctx.createGain(); reverbIn.gain.value = .6;
  reverbIn.connect(conv); conv.connect(musicBus);
}

export function setVolumes(sfx, music) {
  sfxVol = sfx; musicVol = music;
  if (ctx) {
    sfxBus.gain.setTargetAtTime(sfx, ctx.currentTime, .03);
    musicBus.gain.setTargetAtTime(music, ctx.currentTime, .03);
  }
}
export function toggleMute() {
  muted = !muted;
  if (ctx) master.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, .03);
  return muted;
}
export const isMuted = () => muted;

// ---------------------------------------------------------------------------
// building blocks
// ---------------------------------------------------------------------------
function tone(type, f0, f1, dur, peak, delay = 0) {
  if (!ctx || voices > 48 || peak <= 0.001) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + .006);
  g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  o.connect(g); g.connect(sfxBus);
  voices++;
  o.onended = () => { voices--; };
  o.start(t); o.stop(t + dur + .03);
}
function noise(dur, peak, freq, q, ftype, delay = 0) {
  if (!ctx || voices > 48 || peak <= 0.001) return;
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = ftype; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + .004);
  g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(sfxBus);
  voices++;
  s.onended = () => { voices--; };
  s.start(t, Math.random() * .5); s.stop(t + dur + .03);
}

// ---------------------------------------------------------------------------
// interface sounds
// ---------------------------------------------------------------------------
export function click() { if (!ctx) return; tone('square', 900, 700, .04, .06); tone('sine', 1400, 1000, .05, .05); }
export function hover() { if (!ctx || !gate('hover', 40)) return; tone('sine', 1250, 1250, .025, .025); }
export function toggle(on) {
  if (!ctx) return;
  if (on) { tone('triangle', 520, 800, .09, .12); tone('sine', 1040, 1300, .07, .05, .05); }
  else tone('triangle', 640, 380, .1, .1);
}
export function open() { if (!ctx) return; tone('sine', 500, 780, .12, .1); }
export function close() { if (!ctx) return; tone('sine', 780, 480, .12, .1); }
export function upgrade() { if (!ctx) return; tone('triangle', 660, 990, .08, .13); tone('triangle', 990, 1320, .12, .11, .06); }
export function levelUp() {
  if (!ctx) return;
  [523, 659, 784, 1047].forEach((f, i) => tone('sine', f, f, .22, .13, i * .07));
}
export function evolve() {
  if (!ctx) return;
  noise(.5, .1, 1800, .6, 'bandpass');
  [392, 494, 587, 784].forEach((f, i) => { tone('triangle', f * .8, f * 1.25, .55, .1, i * .05); });
  tone('sine', 1568, 1568, .6, .06, .25);
}
export function spawn() { if (!ctx) return; tone('sine', 300, 900, .25, .14); tone('triangle', 450, 1350, .25, .07); }
export function death() {
  if (!ctx) return;
  [440, 330, 247, 185].forEach((f, i) => tone('triangle', f, f * .9, .24, .14, i * .1));
}

// ---------------------------------------------------------------------------
// game sounds (vol is 0..1 and already accounts for distance)
// ---------------------------------------------------------------------------
export function shot(heavy, rapid, vol) {
  if (!ctx || vol <= .02) return;
  if (heavy) {                                   // shotgun-style boom
    if (!gate('shotH', 60)) return;
    noise(.18, .26 * vol, 700, .7, 'lowpass');
    tone('sine', 150, 55, .2, .26 * vol);
  } else if (rapid) {                            // very fast guns: quiet and short
    if (!gate('shotR' + (vol > .9 ? 'm' : 'o'), 45)) return;
    tone('square', 720, 520, .035, .035 * vol);
  } else {
    if (!gate('shot' + (vol > .9 ? 'm' : 'o'), 55)) return;
    tone('triangle', rnd(480, 560), 190, .09, .11 * vol);
  }
}
export function shapePop(k, vol) {
  if (!ctx || vol <= .02 || !gate('shapePop', 30)) return;
  const base = [640, 520, 380, 270, 190][k] || 400;
  const f = base * rnd(.92, 1.08);
  tone('sine', f * 1.6, f * .55, .13, .24 * vol);
  noise(.06, .12 * vol, 2600, 1, 'highpass');
  if (k >= 3) tone('sine', f * .5, f * .25, .3, .2 * vol);       // big shapes get a deeper thump
}
export function bulletPop(vol) {
  if (!ctx || vol <= .02 || !gate('bulletPop', 28)) return;
  tone('sine', rnd(950, 1250), 560, .05, .07 * vol);
}
export function clash(vol) {
  if (!ctx || vol <= .02 || !gate('clash', 40)) return;
  tone('square', rnd(1500, 2000), 900, .035, .045 * vol);
  noise(.03, .05 * vol, 3500, 1, 'highpass');
}
export function hit(vol) {
  if (!ctx || vol <= .02 || !gate('hit', 60)) return;
  noise(.07, .12 * vol, 700, 1, 'lowpass');
  tone('sine', 200, 110, .07, .1 * vol);
}
export function tankPop(vol) {
  if (!ctx || vol <= .02) return;
  noise(.38, .3 * vol, 450, .8, 'lowpass');
  tone('sawtooth', 300, 60, .4, .14 * vol);
  tone('sine', 520, 120, .3, .2 * vol);
}

// ---------------------------------------------------------------------------
// background music: slow pads + sparse bell notes in C major pentatonic, with reverb
// ---------------------------------------------------------------------------
const CHORDS = [[48, 52, 55, 59, 62], [45, 48, 52, 55, 59], [41, 45, 48, 52, 57], [43, 47, 50, 52, 55]];  // Cmaj9 Am9 Fmaj9 G6
const SCALE = [72, 74, 76, 79, 81, 84];

function playChord(notes, t, dur) {
  const filt = ctx.createBiquadFilter();
  filt.type = 'lowpass'; filt.frequency.value = 900; filt.Q.value = .4;
  const g = ctx.createGain();
  g.gain.setValueAtTime(.0001, t);
  g.gain.linearRampToValueAtTime(.9, t + 2.2);
  g.gain.setValueAtTime(.9, t + dur - .5);
  g.gain.linearRampToValueAtTime(.0001, t + dur + 2.5);
  filt.connect(g); g.connect(musicBus); g.connect(reverbIn);
  for (const n of notes) for (const det of [-7, 7]) {
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.type = 'triangle'; o.frequency.value = midi(n); o.detune.value = det;
    og.gain.value = .04;
    o.connect(og); og.connect(filt);
    o.start(t); o.stop(t + dur + 2.6);
  }
}
function playBell(n, t) {
  const f = midi(n);
  for (const [m, p] of [[1, .07], [2, .025], [3.01, .012]]) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = f * m;
    g.gain.setValueAtTime(.0001, t);
    g.gain.linearRampToValueAtTime(p, t + .015);
    g.gain.exponentialRampToValueAtTime(.0001, t + 3.2);
    o.connect(g); g.connect(musicBus); g.connect(reverbIn);
    o.start(t); o.stop(t + 3.3);
  }
}
function musicTick() {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime;
  if (nextChordT < t) nextChordT = t + .1;                    // catch up after the tab was in the background
  while (nextChordT < t + 3) { playChord(CHORDS[chordIdx % CHORDS.length], nextChordT, 8); chordIdx++; nextChordT += 8; }
  if (nextBellT < t) nextBellT = t + .3;
  while (nextBellT < t + 3) {
    playBell(SCALE[Math.floor(Math.random() * SCALE.length)], nextBellT);
    nextBellT += rnd(1.4, 3.6);
  }
}
function startMusic() {
  if (musicTimer || !ctx) return;
  nextChordT = ctx.currentTime + .2;
  nextBellT = ctx.currentTime + 2;
  musicTick();
  musicTimer = setInterval(musicTick, 800);
}
