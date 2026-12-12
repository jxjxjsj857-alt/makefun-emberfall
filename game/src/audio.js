// Emberfall — synthesized WebAudio sound. No audio files, no network:
// every effect is an oscillator/noise envelope built on the fly.

let ctx = null;
let muted = false;

function ensure() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, dur, { type = 'sine', gain = 0.12, slide = 0, delay = 0 } = {}) {
  const ac = ensure();
  if (!ac || muted) return;
  const t0 = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noise(dur, { gain = 0.1, delay = 0, low = 800 } = {}) {
  const ac = ensure();
  if (!ac || muted) return;
  const t0 = ac.currentTime + delay;
  const len = Math.max(1, Math.floor(ac.sampleRate * dur));
  const buffer = ac.createBuffer(1, len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = low;
  const g = ac.createGain();
  g.gain.value = gain;
  src.connect(filter).connect(g).connect(ac.destination);
  src.start(t0);
}

export const sfx = {
  get muted() { return muted; },
  toggleMute() { muted = !muted; return muted; },
  unlock() { ensure(); },
  card() { noise(0.08, { gain: 0.05, low: 2400 }); },
  attack() { noise(0.14, { gain: 0.14, low: 900 }); tone(160, 0.12, { type: 'triangle', slide: -90, gain: 0.1 }); },
  heavy() { noise(0.25, { gain: 0.2, low: 500 }); tone(90, 0.3, { type: 'triangle', slide: -50, gain: 0.16 }); },
  block() { tone(420, 0.1, { type: 'square', gain: 0.05 }); tone(630, 0.12, { type: 'square', gain: 0.04, delay: 0.04 }); },
  hurt() { tone(220, 0.18, { type: 'sawtooth', slide: -120, gain: 0.09 }); },
  poison() { tone(520, 0.25, { type: 'sine', slide: -320, gain: 0.07 }); },
  buff() { tone(523, 0.12, { gain: 0.07 }); tone(784, 0.16, { gain: 0.07, delay: 0.08 }); },
  heal() { tone(659, 0.14, { gain: 0.06 }); tone(880, 0.2, { gain: 0.06, delay: 0.09 }); },
  gold() { tone(1320, 0.07, { type: 'square', gain: 0.04 }); tone(1760, 0.12, { type: 'square', gain: 0.04, delay: 0.06 }); },
  potion() { tone(392, 0.1, { slide: 200, gain: 0.07 }); tone(587, 0.14, { delay: 0.08, gain: 0.07 }); },
  death() { tone(330, 0.5, { type: 'triangle', slide: -240, gain: 0.12 }); noise(0.4, { gain: 0.08, low: 400 }); },
  victory() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.28, { gain: 0.09, delay: i * 0.13 })); },
  defeat() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.4, { type: 'triangle', gain: 0.1, delay: i * 0.2 })); },
  click() { tone(700, 0.05, { type: 'square', gain: 0.03 }); },
  turn() { tone(440, 0.09, { gain: 0.05 }); },
};
