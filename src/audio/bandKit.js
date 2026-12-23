// THE BAND'S INSTRUMENTS. Every voice is drawn once, by arithmetic, into a short sample: struck
// metal is a handful of ringing modes, a string is a plucked delay line, and the guitar and the
// bass go through a driven tube before the speaker. Playing a note is then one buffer source and
// one gain, so a full band costs a dozen voices. Pure: no AudioContext, no clock, no Math.random.

export const BAND_RATE = 32000;
const TAU = Math.PI * 2;

// A drawn sine: the long held voices ask for a million of them.
const SINE = Float32Array.from({ length: 4097 }, (_, i) => Math.sin(TAU * i / 4096));
const sine = (phase) => {
  const at = (phase - Math.floor(phase)) * 4096;
  const i = at | 0;
  return SINE[i] + (SINE[i + 1] - SINE[i]) * (at - i);
};

export const semisHz = (semis, octave = 4) => 440 * 2 ** (semis / 12 + octave - 4);

function noiseSource(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2147483648 - 1;
  };
}

const blank = (seconds) => new Float32Array(Math.ceil(seconds * BAND_RATE));

/** One ringing mode: a decaying sine added by recursion. `decayS` is the time to fall 60 dB. */
function mode(out, hz, amp, decayS, atS = 0) {
  if (!(hz < BAND_RATE * 0.46)) return;
  const from = Math.floor(atS * BAND_RATE);
  const w = TAU * hz / BAND_RATE;
  const r = Math.exp(-6.91 / (decayS * BAND_RATE));
  const k = 2 * r * Math.cos(w);
  let a = 0;
  let b = -amp * Math.sin(w) / r;
  const end = Math.min(out.length, from + Math.ceil(decayS * 1.3 * BAND_RATE));
  for (let i = from; i < end; i += 1) {
    out[i] += a;
    const next = k * a - r * r * b;
    b = a;
    a = next;
  }
}

/** RBJ biquad run in place. */
function biquad(buf, type, hz, q = 0.707, from = 0) {
  const w = TAU * Math.min(hz, BAND_RATE * 0.48) / BAND_RATE;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  let b0; let b1; let b2;
  if (type === 'lowpass') { b1 = 1 - cos; b0 = b1 / 2; b2 = b0; }
  else if (type === 'highpass') { b1 = -(1 + cos); b0 = -b1 / 2; b2 = b0; }
  else { b0 = alpha; b1 = 0; b2 = -alpha; }
  const a1 = -2 * cos;
  const a2 = 1 - alpha;
  let z1 = 0; let z2 = 0;
  for (let i = from; i < buf.length; i += 1) {
    const x = buf[i];
    const y = (b0 * x) / a0 + z1;
    z1 = (b1 * x - a1 * y) / a0 + z2;
    z2 = (b2 * x - a2 * y) / a0;
    buf[i] = y;
  }
  return buf;
}

function noiseBurst(out, { seed, amp, decayS, atS = 0, attackS = 0.0005, type = 'bandpass', hz = 2000, q = 0.7 }) {
  const next = noiseSource(seed);
  const burst = blank(Math.min(out.length / BAND_RATE - atS, decayS * 1.4 + attackS));
  for (let i = 0; i < burst.length; i += 1) {
    const t = i / BAND_RATE;
    burst[i] = next() * amp * Math.min(1, t / attackS) * Math.exp(-6.91 * t / decayS);
  }
  biquad(burst, type, hz, q);
  const from = Math.floor(atS * BAND_RATE);
  for (let i = 0; i < burst.length && from + i < out.length; i += 1) out[from + i] += burst[i];
}

/** A body falling from one pitch to another: the drum under the metal. */
function thud(out, fromHz, toHz, bendS, amp, decayS) {
  let phase = 0;
  for (let i = 0; i < out.length; i += 1) {
    const t = i / BAND_RATE;
    const hz = toHz + (fromHz - toHz) * Math.exp(-t / bendS);
    phase += TAU * hz / BAND_RATE;
    out[i] += Math.sin(phase) * amp * Math.min(1, t / 0.0015) * Math.exp(-6.91 * t / decayS);
  }
}

function drive(buf, amount) {
  for (let i = 0; i < buf.length; i += 1) buf[i] = Math.tanh(buf[i] * amount);
  return buf;
}

/**
 * A plucked string: noise in a delay line that loses its brightness as it goes round.
 * `damp` 0..1 is how fast the top dies, `ringS` how long the note lasts.
 */
function string(hz, seconds, { seed, damp = 0.4, ringS = 2, pick = 0.18, cents = 0, bright = 5000 } = {}) {
  const out = blank(seconds);
  const f = hz * 2 ** (cents / 1200);
  const next = noiseSource(seed);
  const period = BAND_RATE / f;
  // One-pole loop filter y = (1-d)x + d*y1 delays by d/(1-d) samples at low frequency.
  const d = damp * 0.62;
  const length = period - d / (1 - d);
  const whole = Math.floor(length);
  const frac = length - whole;
  const pluck = blank(period / BAND_RATE);
  for (let i = 0; i < pluck.length; i += 1) pluck[i] = next();
  biquad(pluck, 'lowpass', bright);
  const comb = Math.max(1, Math.round(period * pick));
  const line = new Float32Array(whole + 2);
  const loss = 10 ** (-3 / (ringS * f));
  let y1 = 0;
  let at = 0;
  const size = line.length;
  for (let i = 0; i < out.length; i += 1) {
    const a = at + 1 < size ? at + 1 : 0;
    const older = line[a];
    const old = line[a + 1 < size ? a + 1 : 0];
    const read = old * (1 - frac) + older * frac;
    y1 = read * (1 - d) + y1 * d;
    const x = i < pluck.length ? pluck[i] - (i >= comb ? pluck[i - comb] : 0) * 0.9 : 0;
    const y = x + y1 * loss;
    line[at] = y;
    at = a;
    out[i] = y;
  }
  return out;
}

/** The far end of every sample goes to zero, so stopping one can never click. */
function finish(buf, peak = 0.9, tailS = 0.02) {
  let top = 0;
  for (let i = 0; i < buf.length; i += 1) top = Math.max(top, Math.abs(buf[i]));
  const gain = top > 0 ? peak / top : 0;
  const tail = Math.floor(tailS * BAND_RATE);
  for (let i = 0; i < buf.length; i += 1) buf[i] *= gain * Math.min(1, (buf.length - 1 - i) / tail);
  return buf;
}

// ---- the clockwork: struck metal and escapement --------------------------------------------

function anvil() {
  const out = blank(0.5);
  thud(out, 210, 49, 0.022, 1.0, 0.42);
  drive(out, 1.7);
  noiseBurst(out, { seed: 11, amp: 0.5, decayS: 0.012, type: 'highpass', hz: 1800 });
  for (const [hz, amp, ring] of [[587, 0.12, 0.16], [1187, 0.13, 0.13], [2380, 0.12, 0.11], [3170, 0.09, 0.09], [4710, 0.05, 0.06]]) mode(out, hz, amp, ring);
  return [finish(out)];
}

function brake() {
  const out = blank(0.42);
  thud(out, 330, 185, 0.012, 0.55, 0.12);
  for (const [hz, amp, ring] of [[331, 0.26, 0.3], [497, 0.2, 0.34], [742, 0.2, 0.3], [1263, 0.16, 0.24], [1907, 0.13, 0.18], [2711, 0.1, 0.13], [4330, 0.07, 0.09]]) mode(out, hz, amp, ring);
  noiseBurst(out, { seed: 23, amp: 1.1, decayS: 0.16, hz: 2600, q: 0.5 });
  noiseBurst(out, { seed: 24, amp: 0.5, decayS: 0.02, type: 'highpass', hz: 3000 });
  drive(out, 1.5);
  return [finish(out)];
}

function chain(open) {
  const out = blank(open ? 0.34 : 0.09);
  const links = open ? [0, 0.009, 0.021, 0.034] : [0, 0.009, 0.02];
  links.forEach((at, i) => {
    const last = open && i === links.length - 1;
    noiseBurst(out, { seed: 31 + i, amp: 0.8 * 0.72 ** i, decayS: last ? 0.28 : 0.022, atS: at, type: 'highpass', hz: 6800 });
    mode(out, 5200 + i * 910, 0.09 * 0.8 ** i, last ? 0.2 : 0.03, at);
    mode(out, 8300 + i * 640, 0.06 * 0.8 ** i, last ? 0.24 : 0.03, at);
  });
  return [finish(out)];
}

/** The escapement: a tooth dropping on the pallet. Tick is the entry stone, tock the exit. */
function tick(tock) {
  const out = blank(0.08);
  const k = tock ? 0.82 : 1;
  noiseBurst(out, { seed: tock ? 42 : 41, amp: 0.5, decayS: 0.003, type: 'highpass', hz: 2500 });
  for (const [hz, amp, ring] of [[1240, 0.22, 0.03], [2210, 0.24, 0.026], [3900, 0.4, 0.022], [6100, 0.16, 0.014]]) mode(out, hz * k, amp, ring);
  return [finish(out)];
}

/** Winding up: the pawl climbs one tooth and drops. */
function ratchet() {
  const out = blank(0.12);
  for (const [at, amp] of [[0, 0.5], [0.014, 1]]) {
    noiseBurst(out, { seed: 51, amp: 0.4 * amp, decayS: 0.006, atS: at, hz: 3200, q: 0.8 });
    for (const [hz, a, ring] of [[880, 0.3, 0.06], [1318.5, 0.26, 0.05], [2637, 0.22, 0.04], [4400, 0.1, 0.025]]) mode(out, hz, a * amp, ring, at);
  }
  return [finish(out)];
}

function brush() {
  const out = blank(0.24);
  noiseBurst(out, { seed: 61, amp: 0.6, decayS: 0.2, attackS: 0.012, hz: 4200, q: 0.5 });
  noiseBurst(out, { seed: 62, amp: 0.3, decayS: 0.03, hz: 1700, q: 1.2 });
  return [finish(out)];
}

function railClack() {
  const out = blank(0.26);
  for (const [at, amp] of [[0, 1], [0.047, 0.72]]) {
    noiseBurst(out, { seed: 71, amp: 0.7 * amp, decayS: 0.03, atS: at, hz: 1500, q: 0.8 });
    for (const [hz, a, ring] of [[392, 0.3, 0.1], [1250, 0.3, 0.09], [1410, 0.2, 0.08], [2960, 0.12, 0.05]]) mode(out, hz, a * amp, ring, at);
  }
  return [finish(out)];
}

// ---- the three rooms -----------------------------------------------------------------------

/** The Foundry: a press closing two bays away, its frame ringing on A and E. */
function hammer() {
  const out = blank(2.2);
  thud(out, 120, 41, 0.05, 1, 0.8);
  noiseBurst(out, { seed: 81, amp: 0.5, decayS: 0.09, type: 'lowpass', hz: 700 });
  for (const [hz, amp, ring] of [[110, 0.2, 2.2], [164.8, 0.13, 1.9], [277, 0.08, 1.2], [440, 0.07, 1.4], [659.3, 0.05, 1.1], [1174, 0.03, 0.6]]) mode(out, hz, amp, ring, 0.004);
  noiseBurst(out, { seed: 82, amp: 0.1, decayS: 0.9, atS: 0.16, attackS: 0.12, hz: 3400, q: 0.6 });
  return [finish(out)];
}

/** Lagrange: something enormous passing underneath. Two takes, so it turns between the ears. */
function orbit() {
  const seconds = 5;
  return [0, 1].map((side) => {
    const out = blank(seconds);
    const beat = side ? 0.31 : -0.31;
    let p1 = 0; let p2 = 0.16; let p3 = side * 0.32;
    for (let i = 0; i < out.length; i += 1) {
      const u = i / out.length;
      const swell = sine(u / 2) ** 2;
      const turn = 0.5 + 0.5 * sine(u - side * 0.5 + 0.25);
      p1 += (55 + beat) / BAND_RATE;
      p2 += (82.41 - beat) / BAND_RATE;
      p3 += (110 + beat * 2.4) / BAND_RATE;
      out[i] = swell * (sine(p1) + 0.45 * sine(p2 + 0.16 * sine(p1)) + (0.2 + 0.4 * turn) * sine(p3 + 0.22 * turn * sine(p2)));
    }
    return finish(out, 0.85, 0.2);
  });
}

/** Cryo: breath fogging a window, with the rim of a glass somewhere inside it. */
function breath() {
  const seconds = 2.1;
  return [91, 92].map((seed) => {
    const out = blank(seconds);
    const next = noiseSource(seed);
    for (let i = 0; i < out.length; i += 1) {
      const u = i / out.length;
      const inOut = u < 0.42 ? Math.sin(Math.PI * u / 0.42) ** 1.6 : 0.62 * Math.sin(Math.PI * (u - 0.42) / 0.58) ** 1.3;
      out[i] = next() * inOut;
    }
    const low = biquad(Float32Array.from(out), 'bandpass', 1150, 1.6);
    const high = biquad(out, 'bandpass', 3100, 2.2);
    for (let i = 0; i < out.length; i += 1) {
      const u = i / out.length;
      out[i] = low[i] * 0.9 + high[i] * 0.55 + 0.012 * Math.sin(TAU * (1760 + (seed - 91.5) * 2) * i / BAND_RATE) * Math.sin(Math.PI * u) ** 2;
    }
    return finish(out, 0.8, 0.15);
  });
}

// ---- strings, plate and reed ---------------------------------------------------------------

/** A tuned offcut of steel, struck. */
function plate(hz) {
  const out = blank(1.7);
  for (const [ratio, amp, ring] of [[1, 0.42, 1.6], [2.005, 0.1, 1.0], [2.756, 0.2, 0.7], [5.404, 0.12, 0.34], [8.933, 0.06, 0.16]]) mode(out, hz * ratio, amp, ring);
  noiseBurst(out, { seed: 101, amp: 0.5, decayS: 0.006, type: 'highpass', hz: 2200 });
  return [finish(drive(out, 1.4))];
}

/** Root, fifth and octave through one overdriven tube, played twice, once for each ear. */
function guitar(hz, { muted = false, gain = 9, seconds = 2.2 } = {}) {
  return [0, 1].map((take) => {
    const length = muted ? 0.4 : seconds;
    const mix = blank(length);
    [[1, 1], [1.4983, 0.85], [2, 0.7]].forEach(([ratio, amp], i) => {
      const s = string(hz * ratio, length, {
        seed: 200 + take * 17 + i * 5, damp: muted ? 0.75 : 0.3, ringS: muted ? 0.3 : 3.4,
        pick: 0.13 + take * 0.05, cents: (take ? 5 : -5) + i * 1.5, bright: muted ? 2600 : 5200,
      });
      const late = Math.floor(i * (0.0015 + take * 0.0012) * BAND_RATE);
      for (let n = late; n < mix.length; n += 1) mix[n] += s[n - late] * amp;
    });
    biquad(mix, 'highpass', 130);
    drive(mix, gain);
    biquad(mix, 'highpass', 170);
    const mid = biquad(Float32Array.from(mix), 'bandpass', 1500, 0.6);
    biquad(mix, 'lowpass', 3600, 0.8);
    for (let n = 0; n < mix.length; n += 1) mix[n] = mix[n] * 0.6 + mid[n] * 0.8;
    biquad(mix, 'lowpass', 5200);
    return finish(mix, 0.85, muted ? 0.05 : 0.2);
  });
}

/** The same guitar with the gain down: a dock radio's clean strum. */
const cleanGuitar = (hz) => guitar(hz, { gain: 1.3, seconds: 2.4 });

function cleanString(hz) {
  const out = string(hz, 2.4, { seed: 301, damp: 0.34, ringS: 2.6, pick: 0.22, bright: 4200 });
  drive(out, 1.2);
  biquad(out, 'highpass', 240);
  biquad(out, 'lowpass', 3800);
  for (let i = 0; i < out.length; i += 1) out[i] *= 1 - 0.28 * (0.5 - 0.5 * Math.cos(TAU * 5.2 * i / BAND_RATE));
  return [finish(out, 0.85, 0.2)];
}

/** A steel bass string driven hard, over a plain sub so it stays under the metal. */
function fuzzBass(hz) {
  const out = string(hz, 2.6, { seed: 401, damp: 0.5, ringS: 2.6, pick: 0.11, bright: 2600 });
  drive(out, 4.2);
  biquad(out, 'lowpass', 2400, 0.8);
  for (let i = 0; i < out.length; i += 1) {
    const t = i / BAND_RATE;
    out[i] = out[i] * 0.55 + 0.62 * sine(hz * t) * Math.min(1, t / 0.004) * Math.exp(-t * 0.8);
  }
  return [finish(out, 0.9, 0.2)];
}

/** Cable strung across a gap and plucked. */
function cableBass(hz) {
  const out = string(hz, 2.4, { seed: 411, damp: 0.62, ringS: 3, pick: 0.3, bright: 1500 });
  for (let i = 0; i < out.length; i += 1) {
    const t = i / BAND_RATE;
    out[i] = Math.tanh(out[i] * 1.3) * 0.6 + 0.6 * sine(hz * t) * Math.min(1, t / 0.003) * Math.exp(-t * 1.4);
  }
  mode(out, hz * 5.93, 0.06, 0.5);
  return [finish(out, 0.9, 0.2)];
}

/** Sustained tone from a list of partials, with vibrato that arrives after the note does. */
function sustained(hz, seconds, partials, { attack, vibHz, vibCents, vibFrom, seed, hair = 0, hairHz = 3, tremHz = 0, trem = 0 }) {
  const out = blank(seconds);
  const next = noiseSource(seed);
  const air = blank(seconds);
  let phase = 0;
  for (let i = 0; i < out.length; i += 1) {
    const t = i / BAND_RATE;
    const depth = Math.max(0, Math.min(1, (t - vibFrom) / 0.5)) * vibCents;
    phase += hz * (1 + depth * sine(vibHz * t) * 5.776e-4) / BAND_RATE;
    let y = 0;
    for (let p = 0; p < partials.length; p += 1) y += partials[p] * sine(phase * (p + 1));
    const env = Math.min(1, t / attack) ** 1.3 * (1 - trem * (0.5 + 0.5 * sine(tremHz * t)));
    out[i] = y * env;
    air[i] = next() * env;
  }
  if (hair) {
    biquad(air, 'bandpass', hz * hairHz, 3);
    for (let i = 0; i < out.length; i += 1) out[i] += air[i] * hair;
  }
  return out;
}

/** A bowed handsaw: nearly a sine, singing, with rosin on it. */
function sawBow(hz) {
  const out = sustained(hz, 3.6, [1, 0.16, 0.07, 0.02], { attack: 0.14, vibHz: 5.1, vibCents: 15, vibFrom: 0.2, seed: 501, hair: 0.34 });
  return [finish(out, 0.8, 0.3)];
}

/** Wet fingers on the rim of a glass. */
function glass(hz) {
  const out = sustained(hz, 2.6, [1, 0.2, 0.07, 0.04], { attack: 0.07, vibHz: 4, vibCents: 3, vibFrom: 0.2, seed: 511, hair: 0.12, hairHz: 2, tremHz: 4.2, trem: 0.14 });
  mode(out, hz * 2.71, 0.1, 0.3);
  return [finish(out, 0.8, 0.3)];
}

function musicBox(hz) {
  const out = blank(1.3);
  mode(out, hz, 0.5, 1.2);
  mode(out, hz * 2.003, 0.08, 0.6);
  mode(out, hz * 5.42, 0.12, 0.24);
  noiseBurst(out, { seed: 521, amp: 0.2, decayS: 0.003, type: 'highpass', hz: 4000 });
  return [finish(out)];
}

/** A harmonica into a bullhorn. */
function harmonicaHorn(hz) {
  const out = sustained(hz, 3.4, [1, 0.7, 0.62, 0.4, 0.36, 0.22, 0.18, 0.1], { attack: 0.05, vibHz: 5.6, vibCents: 11, vibFrom: 0.3, seed: 531, hair: 0.2, tremHz: 5.6, trem: 0.2 });
  drive(out, 1.1);
  biquad(out, 'highpass', 420);
  biquad(out, 'lowpass', 3000);
  return [finish(out, 0.8, 0.3)];
}

/** A slide guitar on a table, through the tin radio. */
function lapSteel(hz) {
  const out = string(hz, 3, { seed: 541, damp: 0.22, ringS: 3.6, pick: 0.27, bright: 3600 });
  drive(out, 1.8);
  biquad(out, 'highpass', 260);
  biquad(out, 'lowpass', 3200);
  for (let i = 0; i < out.length; i += 1) {
    const t = i / BAND_RATE;
    out[i] *= 1 - 0.2 * Math.min(1, t / 0.6) * (0.5 + 0.5 * Math.sin(TAU * 5.4 * t));
  }
  return [finish(out, 0.85, 0.3)];
}

/**
 * The voices the player can ask for. `level` seats each in the mix, `every` is how many semitones
 * apart its samples are drawn (a note between two is the nearest one played a little faster or
 * slower), `release` lets a held note go, `room` sends some of it into the hall and `pan` seats it.
 */
export const BAND_VOICES = Object.freeze({
  anvil: { draw: anvil, level: 0.6, room: 0.1 },
  brake: { draw: brake, level: 0.42, room: 0.24 },
  chain: { draw: () => chain(false), level: 0.12, pan: 0.3 },
  chain_open: { draw: () => chain(true), level: 0.13, pan: 0.3, room: 0.1 },
  tick: { draw: () => tick(false), level: 0.5, pan: -0.22, room: 0.16 },
  tock: { draw: () => tick(true), level: 0.5, pan: 0.12, room: 0.16 },
  ratchet: { draw: ratchet, level: 0.42, pan: -0.1, room: 0.2 },
  brush: { draw: brush, level: 0.2, pan: 0.18, room: 0.2 },
  rail_clack: { draw: railClack, level: 0.36, pan: -0.12, room: 0.2 },
  hammer: { draw: hammer, level: 0.34, room: 0.5 },
  orbit: { draw: orbit, level: 0.085, room: 0.3 },
  breath: { draw: breath, level: 0.12, room: 0.5 },
  plate: { draw: plate, level: 0.24, every: 4, release: 0.25, room: 0.34, pan: 0.1 },
  radio_guitar: { draw: guitar, level: 0.36, every: 3, release: 0.05, room: 0.12 },
  radio_guitar_mute: { draw: (hz) => guitar(hz, { muted: true }), level: 0.3, every: 3, release: 0.03, room: 0.06 },
  radio_clean: { draw: cleanGuitar, level: 0.5, every: 3, release: 0.1, room: 0.26 },
  clean_string: { draw: cleanString, level: 0.66, every: 4, release: 0.2, room: 0.34 },
  fuzz_bass: { draw: fuzzBass, level: 0.38, every: 4, release: 0.05 },
  cable_bass: { draw: cableBass, level: 0.4, every: 4, release: 0.12, room: 0.08 },
  saw_bow: { draw: sawBow, level: 0.105, every: 4, release: 0.2, room: 0.5, glide: 0.16, pan: -0.12 },
  glass: { draw: glass, level: 0.135, every: 4, release: 0.4, room: 0.5, pan: 0.12 },
  music_box: { draw: musicBox, level: 0.22, every: 5, release: 0.3, room: 0.4, pan: -0.28 },
  harmonica_horn: { draw: harmonicaHorn, level: 0.17, every: 4, release: 0.1, room: 0.4, glide: 0.06 },
  lap_steel: { draw: lapSteel, level: 0.48, every: 4, release: 0.15, room: 0.36, glide: 0.1 },
});

/** Which drawn sample answers for a note, and how fast to play it. Written into `out`. */
export function bandNote(out, voice, semis, octave) {
  const every = BAND_VOICES[voice].every || 0;
  const from = semis + (octave - 4) * 12;
  const drawn = every ? Math.round(from / every) * every : 0;
  out.drawn = drawn;
  out.rate = every ? 2 ** ((from - drawn) / 12) : 1;
  return out;
}

/** One sample, as one Float32Array per ear. */
export function drawBandSample(voice, drawn = 0) {
  return BAND_VOICES[voice].draw(semisHz(drawn));
}

/** The hall the band stands in: early slap off the walls, then a tail with the room's own colour. */
export const BAND_HALLS = Object.freeze({
  foundry: { seconds: 1.1, slaps: [0.011, 0.019, 0.031, 0.043], lowpass: 3800, ring: [[220, 0.5], [329.6, 0.4], [466, 0.25]] },
  lagrange: { seconds: 3.0, slaps: [0.06, 0.11], lowpass: 1900, ring: [[110, 0.7], [164.8, 0.5]] },
  cryo: { seconds: 2.3, slaps: [0.023, 0.052, 0.09], lowpass: 7000, ring: [[1318.5, 0.18], [1760, 0.12], [2489, 0.08]] },
  road: { seconds: 1.3, slaps: [0.017, 0.037], lowpass: 3000, ring: [] },
});

export function drawBandHall(id) {
  const hall = BAND_HALLS[id] || BAND_HALLS.road;
  return [0, 1].map((side) => {
    const out = blank(hall.seconds);
    const next = noiseSource(700 + side * 13);
    for (let i = 0; i < out.length; i += 1) out[i] = next() * Math.exp(-6.91 * i / out.length) * Math.min(1, i / (0.02 * BAND_RATE));
    biquad(out, 'lowpass', hall.lowpass);
    biquad(out, 'highpass', 180);
    let energy = 0;
    for (let i = 0; i < out.length; i += 1) energy += out[i] * out[i];
    const scale = 0.9 / Math.sqrt(energy || 1);
    for (let i = 0; i < out.length; i += 1) out[i] *= scale;
    for (const [hz, amp] of hall.ring) mode(out, hz * (side ? 1.003 : 0.997), amp * 0.012, hall.seconds);
    hall.slaps.forEach((at, i) => { out[Math.floor((at + side * 0.0031) * BAND_RATE)] += 0.34 * 0.7 ** i * (i % 2 ? -1 : 1); });
    return out;
  });
}
