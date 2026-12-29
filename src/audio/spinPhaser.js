import { MODES } from './scoreDirector.js';
import { scoreSheetFor } from './scoreStems.js';

// Read the settled bearing rate of this latch. Throttle, radial reeling and hull
// rotation alone must never play a rising note. The pilot can spin either way.
export function readSpin(state, facts) {
  facts.spin = facts.sweep = 0;
  const line = state?.player?.tether;
  const orbit = state?.player?.masslineTelemetry;
  if (!line?.active || line.targetId == null || !orbit?.active || orbit.targetId !== line.targetId
      || !Number.isFinite(orbit.angularSpeed) || !Number.isFinite(orbit.distance) || orbit.distance <= 1) return;
  const speed = Math.abs(orbit.angularSpeed);
  if (speed <= 0.16) return;
  // More resolution on long lines. Cap the high end on very short captures.
  facts.spin = Math.min(1, 2 * (speed - 0.16) / (speed + 3.68));
  const pilot = state.entities?.get(state.playerId)?.pos;
  const rock = state.entities?.get(line.targetId)?.pos;
  const bearing = (rock?.x - pilot?.x) / orbit.distance;
  if (Number.isFinite(bearing)) facts.sweep = Math.max(-1, Math.min(1, bearing));
}

// Climb two octaves of the local scale. Hysteresis keeps a steady orbit from
// trilling between two notes. The oscillator glides, the loop clock never moves.
const degrees = [0, 2, 4, 6, 7, 9, 11, 13, 14];
export function spinPitch(id, speed, previous = -1) {
  const position = speed * (degrees.length - 1);
  const step = previous >= 0 && Math.abs(position - previous) < 0.62 ? previous : Math.round(position);
  const degree = degrees[step];
  const sheet = scoreSheetFor(id);
  const semis = sheet.key + MODES[sheet.mode][degree % 7] + 12 * Math.floor(degree / 7);
  return { step, hz: 110 * 2 ** (semis / 12) };
}

// Only the sequencer and its high, singing double go through the notches.
// Blend the dry signal with four all-pass stages. Their frequencies follow
// the actual bearing of the rock, so one turn makes one complete sweep.
const poles = [0.54, 0.89, 1.36, 1.95];
export function createSpinPhaser(ctx, sequencer, out, id) {
  const input = ctx.createGain();
  sequencer.connect(input);
  const dry = ctx.createGain();
  input.connect(dry);
  dry.connect(out);
  let voice = null;
  let wave;
  const tails = new Set();

  function begin(hz) {
    const tone = ctx.createOscillator(), double = ctx.createOscillator();
    const level = ctx.createGain(), wet = ctx.createGain();
    wet.gain.value = level.gain.value = 0;
    wave ||= ctx.createPeriodicWave(new Float32Array(9),
      Float32Array.of(0, 1, 0.53, 0.29, 0.19, 0.14, 0.07, 0.05, 0.03));
    tone.setPeriodicWave(wave);
    double.setPeriodicWave(wave);
    double.detune.value = 7;
    const veil = ctx.createGain();
    veil.gain.value = 0.42;
    tone.frequency.value = double.frequency.value = hz;
    tone.connect(level);
    double.connect(veil);
    veil.connect(level);
    level.connect(input);
    const filters = poles.map(() => {
      const filter = ctx.createBiquadFilter();
      filter.type = 'allpass';
      filter.Q.value = 0.68;
      return filter;
    });
    let last = input;
    for (const filter of filters) { last.connect(filter); last = filter; }
    last.connect(wet);
    wet.connect(out);
    const v = { tone, double, level, wet, filters, step: -1, hz };
    tone.onended = () => {
      tails.delete(v);
      input.disconnect(filters[0]);
      for (const node of [tone, double, veil, level, ...filters, wet]) node.disconnect();
    };
    tone.start();
    double.start();
    return v;
  }

  function release(at = ctx.currentTime, tau = 0.045) {
    if (voice) tails.add(voice);
    if (!tails.size) return;
    // A pause can precede an already scheduled end-of-bar stop.
    dry.gain.cancelScheduledValues(at);
    dry.gain.setTargetAtTime(1, at, tau);
    for (const v of tails) {
      if (v.end <= at + 7 * tau) continue;
      v.end = at + 7 * tau;
      for (const node of [v.level, v.wet]) {
        node.gain.cancelScheduledValues(at);
        node.gain.setTargetAtTime(0, at, tau);
      }
      v.tone.stop(v.end);
      v.double.stop(v.end);
    }
    voice = null;
  }

  return {
    follow(spin, sweep = 0) {
      if (!(spin > (voice ? 0.015 : 0.045))) { if (voice) release(); return; }
      const now = ctx.currentTime;
      const { step, hz } = spinPitch(id, spin, voice?.step);
      voice ||= begin(hz);
      if (voice.step !== step) {
        voice.tone.frequency.setTargetAtTime(hz, now, 0.036);
        voice.double.frequency.setTargetAtTime(hz, now, 0.047);
        voice.hz = hz;
        voice.step = step;
      }
      const depth = 0.49 * Math.min(1, spin * 2.2);
      dry.gain.setTargetAtTime(1 - depth, now, 0.075);
      voice.wet.gain.setTargetAtTime(depth, now, 0.075);
      voice.level.gain.setTargetAtTime(0.125 * Math.sqrt(spin), now, 0.105);
      const centre = 530 * 2 ** (0.85 * spin + 1.35 * sweep);
      voice.filters.forEach((filter, i) => filter.frequency.setTargetAtTime(centre * poles[i], now, 0.06));
    },
    release,
    destroy() { release(ctx.currentTime, 0.005); sequencer.disconnect(); dry.disconnect(); },
    get hz() { return voice?.hz || 0; },
  };
}
