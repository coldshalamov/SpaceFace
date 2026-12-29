// Original eight-bar companion to the mechanical band. Rendered one part at a time
// on the PCM worker. All envelopes and delay taps wrap through the downbeat.
import { MODES } from './scoreDirector.js';
import { ORBIT_RATE, ORBIT_BARS, scoreSheetFor } from './scoreStems.js';

// Scale degrees. The roots follow the house band. The moving inner voice is played
// in contrary motion to the bass where the harmony allows it.
const books = {
  sector_helios_prime: { roots: [0,0,3,3,6,6,4,4], reply: [9,8,7,11,10,8,6,7], stride: 3, glass: 0.56 },
  sector_ceres_belt: { roots: [0,5,2,6,0,5,2,6], reply: [4,5,9,8,7,5,4,3], stride: 5, glass: 0.22 },
  sector_tethys_junction: { roots: [0,0,3,3,4,4,6,0], reply: [7,9,10,12,11,8,6,4], stride: 3, glass: 0.7 },
  helios_core: { roots: [0,0,1,0,5,6,1,0], reply: [7,8,5,4,7,6,5,4], stride: 3, glass: 0.32 },
  lagrange_crucible: { roots: [0,6,3,0,0,6,3,0], reply: [9,8,7,4,7,6,10,9], stride: 2, glass: 0.6 },
  cryo_drift: { roots: [0,0,-1,-1,-2,-2,1,3], reply: [11,10,8,6,7,9,10,12], stride: 3, glass: 0.86 },
};

const size = 16384;
const wave = Float32Array.from({ length: size }, (_, i) => Math.sin(i * 2 * Math.PI / size));
const sine = cycles => wave[Math.floor(cycles * size) & (size - 1)];
const smooth = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);

export function renderOrbitPart(id, role) {
  const sheet = scoreSheetFor(id);
  const book = books[sheet.pattern];
  const scale = MODES[sheet.mode];
  const beat = 60 / sheet.bpm;
  const bar = sheet.beatsPerBar * beat;
  const n = Math.round(ORBIT_BARS * bar * ORBIT_RATE);
  const left = new Float32Array(n), right = new Float32Array(n);
  const pitch = degree => 110 * 2 ** ((sheet.key + scale[(degree % 7 + 7) % 7] + 12 * Math.floor(degree / 7)) / 12);

  function voice(start, duration, hz, gain, pan, kind, colour) {
    const frames = Math.round(duration * ORBIT_RATE);
    const index = Math.round(start * ORBIT_RATE) + n;
    const l = gain * Math.sqrt(1 - pan), r = gain * Math.sqrt(1 + pan);
    const attack = kind === 'bow' ? 0.27 : kind === 'wash' ? 0.66 : 0.006;
    const tail = kind === 'bow' || kind === 'wash' ? duration * 0.34 : 0.05;
    const decay = Math.exp(-1 / (ORBIT_RATE * (kind === 'pulse' ? 0.095 : 0.14 + colour * 0.15)));
    let env = 1;
    for (let i = 0; i < frames; i++) {
      const t = i / ORBIT_RATE, p = hz * t;
      const edge = smooth(t / attack) * smooth((duration - t) / tail);
      let v;
      if (kind === 'wash' || kind === 'bow') {
        const bow = kind === 'bow';
        const flutter = 0.035 * sine(t * 0.41 + colour) + (bow ? 0.023 * sine(t * 5.3) * smooth(t * 2) : 0);
        const phase = p + flutter;
        const open = 0.5 + 0.45 * sine(t / duration - 0.2 + pan * 0.1);
        const strings = sine(phase) + 0.48 * sine(phase * 1.003 + colour)
          + 0.27 * sine(phase * 0.994 - colour) + 0.12 * sine(phase * 4.01)
          + open * (0.42 * sine(phase * 2.001) + 0.3 * sine(phase * 2.996 + pan)
            + (bow ? 0.22 * sine(phase * 4.999) + 0.13 * sine(phase * 7.01) : 0));
        const sweep = sine(t / duration * 0.65 + colour * 0.5);
        const grain = sine(phase * 2 + 0.11 * sweep * sine(phase * 5.002));
        v = (strings + (bow ? 0.4 : 0.22) * grain) * (0.6 + 0.36 * open);
      } else if (kind === 'kick') {
        v = sine(p + 3.2 * (1 - env * env * env)) * env;
        env *= decay;
      } else if (kind === 'pulse') {
        // Rounded offbeat attack through a resonant octave.
        v = env * (sine(p + 0.32 * (1 - env)) + 0.42 * env * sine(2 * p) + 0.23 * sine(3 * p));
        env *= decay;
      } else {
        const bend = colour * env * env * 0.45 * sine(p * 2.001);
        v = env * (0.72 * sine(p + bend) + 0.38 * env * sine(p * 3.004)
          + 0.48 * sine(p * 0.5) + 0.33 * sine(p * 0.503 + colour * 0.24));
        env *= decay;
      }
      const j = (index + i) % n;
      left[j] += l * v * edge;
      right[j] += r * v * edge;
    }
  }

  for (let b = 0; b < ORBIT_BARS; b++) {
    const root = book.roots[b], start = b * bar;
    const low = root >= 4 ? root - 7 : root;
    const open = 0.55 + 0.4 * sine(b / 8 - 0.2);
    if (role === 'bed') {
      const chord = [low, root + 4, root + (b % 4 === 1 ? 8 : 2)];
      chord.forEach((d, k) => voice(start - 0.34, bar + 0.86, pitch(d), [0.19,0.11,0.09][k],
        [0,-0.58,0.63][k], 'wash', book.glass + k / 3));
    } else if (role === 'motion') {
      // A rotating figure against the straight bar. The last pass leaves room for the pickup.
      const pattern = [0,4,8,2,7,4,9,2];
      for (let s = 0; s < sheet.stepsPerBar; s++) {
        const step = b * sheet.stepsPerBar + s;
        if (step % book.stride !== 1 && !(b % 4 === 2 && s % 4 === 2)) continue;
        if (b === 7 && s > sheet.stepsPerBar - 4) continue;
        const d = pattern[Math.floor(step / book.stride) % pattern.length];
        const swing = s % 2 ? 2 * sheet.swing - 1 : 0;
        voice(start + bar * (s + swing) / sheet.stepsPerBar, 1.12, pitch(low + 7 + d),
          0.18 + 0.06 * open, 0.65 * sine(step / 13), 'pluck', book.glass * open);
      }
    } else if (role === 'danger') {
      for (let k = 0; k < sheet.beatsPerBar; k++) {
        const t = start + beat * k;
        voice(t, beat * 0.8, pitch(0) / 2, 0.34, 0, 'kick', 0);
        voice(t + beat * sheet.swing, beat * 0.49, pitch(low - 7), 0.38, 0, 'pulse', 0);
        if ((k + b) % 3 === 0) voice(t + beat * 0.75, beat * 0.24, pitch(low), 0.17, -0.15, 'pulse', 0);
      }
    } else if (role === 'lift') {
      const answer = book.reply[b];
      voice(start - 0.1, bar + 0.48, pitch(answer), 0.18, -0.32, 'bow', 0.8);
      voice(start + 0.08, bar * 0.94, pitch(answer) * 0.997, 0.12, 0.52, 'bow', 0.38);
      if (b % 2) voice(start + bar * 0.47, bar * 0.7, pitch(low + 4), 0.13, 0.12, 'bow', 0.2);
    } else throw Error('Unknown orbit part');
  }
  // Dotted eighth ping-pong. Read the dry take so echoes wrap exactly once.
  if (role !== 'danger') {
    const delay = Math.round(0.75 * beat * ORBIT_RATE);
    const a = left.slice(), c = right.slice();
    const send = role === 'motion' ? 0.41 : 0.19;
    for (let i = 0; i < n; i++) {
      const j = (i + n - delay) % n, k = (j + n - delay) % n;
      left[i] += send * (c[j] + 0.54 * a[k]);
      right[i] += send * (a[j] + 0.54 * c[k]);
    }
  }
  // Let the pad breathe in time, even with the percussion out. Keep the centre
  // stable and send the upper partials through a slow, asymmetric chorus.
  if (role === 'bed' || role === 'lift') {
    const a = left.slice(), c = right.slice();
    for (let i = 0; i < n; i++) {
      const cycle = i / n;
      const phase = (cycle * sheet.beatsPerBar * ORBIT_BARS + 0.06) % 1;
      const swell = 1 - (role === 'bed' ? 0.37 : 0.17) * smooth(phase / 0.06) * (1 - smooth((phase - 0.06) / 0.52));
      const dl = Math.round(395 + 68 * sine(cycle * 5));
      const dr = Math.round(480 + 54 * sine(cycle * 7 + 0.25));
      left[i] = swell * (0.84 * a[i] + 0.34 * c[(i + n - dl) % n]);
      right[i] = swell * (0.84 * c[i] + 0.34 * a[(i + n - dr) % n]);
    }
  }
  return [left, right];
}
