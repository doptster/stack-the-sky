// Tiny procedural sound effects — no audio files to load.
let ac = null;
let muted = localStorage.getItem('sts:muted') === '1';

export const isMuted = () => muted;
export function setMuted(m) { muted = m; localStorage.setItem('sts:muted', m ? '1' : '0'); }

export function unlock() {
  if (!ac) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) ac = new AC();
  }
  ac?.resume?.();
}

function tone({ f = 440, f2 = f, d = 0.15, type = 'sine', v = 0.2, delay = 0 }) {
  if (!ac || muted) return;
  const t0 = ac.currentTime + delay;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t0);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t0 + d);
  g.gain.setValueAtTime(v, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + d);
  o.connect(g).connect(ac.destination);
  o.start(t0); o.stop(t0 + d + 0.02);
}

function noise({ d = 0.3, v = 0.2, f = 800, q = 1, delay = 0, sweep }) {
  if (!ac || muted) return;
  const t0 = ac.currentTime + delay;
  const len = Math.ceil(ac.sampleRate * d);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ac.createBufferSource(); src.buffer = buf;
  const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = q;
  bp.frequency.setValueAtTime(f, t0);
  if (sweep) bp.frequency.exponentialRampToValueAtTime(sweep, t0 + d);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.001, t0);
  g.gain.linearRampToValueAtTime(v, t0 + d * 0.3);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + d);
  src.connect(bp).connect(g).connect(ac.destination);
  src.start(t0);
}

let lastHit = 0;
export function sfx(name, opts = {}) {
  if (!ac || muted) return;
  const now = ac.currentTime;
  if (['thud', 'boing', 'splat', 'clank'].includes(name)) {
    if (now - lastHit < 0.05) return;
    lastHit = now;
  }
  const v = Math.min(1, (opts.v || 4) / 8);
  switch (name) {
    case 'drop': tone({ f: 520, f2: 300, d: 0.12, type: 'triangle', v: 0.12 }); break;
    case 'thud': tone({ f: 140, f2: 60, d: 0.14, type: 'sine', v: 0.35 * v }); noise({ d: 0.08, v: 0.12 * v, f: 400 }); break;
    case 'clank': tone({ f: 900, f2: 700, d: 0.25, type: 'square', v: 0.08 * v }); tone({ f: 120, f2: 50, d: 0.2, v: 0.4 * v }); break;
    case 'boing': tone({ f: 180, f2: 620, d: 0.3, type: 'sine', v: 0.25 }); break;
    case 'splat': noise({ d: 0.18, v: 0.25 * v, f: 500, q: 0.7, sweep: 150 }); break;
    case 'rip': noise({ d: 0.25, v: 0.2, f: 2000, q: 2, sweep: 400 }); break;
    case 'fall': tone({ f: 900, f2: 120, d: 1.1, type: 'triangle', v: 0.12 }); break;
    case 'wind': noise({ d: 1.8, v: 0.18, f: 300, q: 0.6, sweep: 900 }); break;
    case 'zone': [523, 659, 784, 1046].forEach((f, i) => tone({ f, d: 0.18, type: 'triangle', v: 0.12, delay: i * 0.08 })); break;
    case 'ding': tone({ f: 1318, d: 0.3, type: 'sine', v: 0.1 }); break;
    case 'over': [392, 330, 262, 196].forEach((f, i) => tone({ f, f2: f * 0.97, d: 0.3, type: 'sawtooth', v: 0.06, delay: i * 0.18 })); break;
    case 'warn': tone({ f: 660, d: 0.08, type: 'square', v: 0.05 }); tone({ f: 660, d: 0.08, type: 'square', v: 0.05, delay: 0.14 }); break;
    case 'click': tone({ f: 800, f2: 600, d: 0.05, type: 'triangle', v: 0.08 }); break;
  }
}
