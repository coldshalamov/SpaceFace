// fh2-mix-mono-threat-pitch: a rear locker drops in pitch alongside its existing
// muffling, so front vs rear stays distinct on one mono speaker while stereo
// pan, the voice cap, range silence and release-on-unlock are preserved.
// Exercises createThreatEar — the live voice audioSystem drives from its
// existing scheduler (audioSystem.js _recomputeMusic) onto the combat bus.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  THREAT_EAR_CAP,
  THREAT_EAR_RANGE_WU,
  THREAT_EAR_REAR_PITCH_RATE,
  createThreatEar,
  threatEarBearing,
} from '../src/audio/threatEar.js';

const param = () => ({ value: 0, setTargetAtTime(v) { this.value = v; } });
function fakeCtx() {
  const sources = [];
  const node = extra => ({ connect() {}, disconnect() { this.disconnected = true; }, ...extra });
  return {
    currentTime: 1, state: 'running', sources,
    createOscillator: () => { const o = node({ frequency: param(), start() {}, stop() { this.stopped = true; } }); sources.push(o); return o; },
    createGain: () => node({ gain: param() }),
    createBiquadFilter: () => node({ frequency: param() }),
    createPanner: () => node({ positionX: param(), positionY: param(), positionZ: param() }),
  };
}

// Player at rot 0: +x is ahead (forward), +z is right.
const player = () => ({ id: 7, team: 'player', alive: true, rot: 0, pos: { x: 0, z: 0 } });
const hunterAt = (x, z, id = 9) => ({
  id, team: 'enemy', alive: true, type: 'ship', pos: { x, z },
  data: { combat: { lockTarget: 7 } },
});
const BASE_FREQ_ID_9 = 96 + (9 % 7) * 13; // existing per-id hum formula, front = full pitch

test('bearing: rear locker is muffled AND pitched down; front keeps bright pitch', () => {
  const p = player();
  const front = threatEarBearing(p, hunterAt(500, -300));
  const rear = threatEarBearing(p, hunterAt(-500, -300));
  assert.equal(front.cutoff, 6000, 'front locker stays open (unchanged)');
  assert.equal(front.pitchRate, 1, 'front locker keeps full pitch');
  assert.equal(rear.cutoff, 1500, 'rear locker keeps its existing muffling');
  assert.equal(rear.pitchRate, THREAT_EAR_REAR_PITCH_RATE, 'rear locker drops pitch');
  assert.ok(rear.pitchRate < 0.9 && rear.pitchRate > 0.7, 'a slight, audible drop — not an octave trick');
});

test('live voices: same hunter sounds low from behind, bright from ahead (mono distinction)', () => {
  const ctx = fakeCtx();
  const ear = createThreatEar(ctx, { connect() {} });
  const p = player();
  const hunter = hunterAt(500, -300);

  ear.update({ entityList: [hunter] }, p);
  const voice = ear.voices.get(9);
  assert.ok(voice, 'frontal locker holds a hum voice');
  assert.equal(voice.osc.frequency.value, BASE_FREQ_ID_9, 'front: full hum pitch');
  assert.equal(voice.filter.frequency.value, 6000);
  assert.ok(voice.gain.gain.value > 0, 'front locker audible');
  const osc = voice.osc;

  // Same hunter, same side, now behind: pitch + muffle drop on the same voice.
  hunter.pos = { x: -500, z: -300 };
  ear.update({ entityList: [hunter] }, p);
  assert.equal(ear.voices.get(9).osc, osc, 'voice reused — no new voice for the crossing');
  assert.equal(ctx.sources.length, 1, 'no extra oscillator minted');
  assert.equal(voice.osc.frequency.value, BASE_FREQ_ID_9 * THREAT_EAR_REAR_PITCH_RATE, 'rear: pitched down');
  assert.equal(voice.filter.frequency.value, 1500, 'rear: muffled as before');
  assert.ok(voice.gain.gain.value > 0, 'rear locker still audible (not silenced)');

  // Crossing back restores bright pitch on the same voice.
  hunter.pos = { x: 500, z: -300 };
  ear.update({ entityList: [hunter] }, p);
  assert.equal(voice.osc.frequency.value, BASE_FREQ_ID_9, 'front again: pitch restored');
});

test('stereo direction survives: rear-left and rear-right pan opposite, both pitched down', () => {
  const ctx = fakeCtx();
  const ear = createThreatEar(ctx, { connect() {} });
  const p = player();
  const rearLeft = hunterAt(-500, -300, 21);
  const rearRight = hunterAt(-500, 300, 22);
  const frontRight = hunterAt(500, 300, 23);
  ear.update({ entityList: [rearLeft, rearRight, frontRight] }, p);

  const left = ear.voices.get(21), right = ear.voices.get(22), front = ear.voices.get(23);
  assert.ok(left.pan.positionX.value < 0, `rear-left stays left (got ${left.pan.positionX.value})`);
  assert.ok(right.pan.positionX.value > 0, `rear-right stays right (got ${right.pan.positionX.value})`);
  assert.ok(front.pan.positionX.value > 0, 'front-right stays right');
  assert.ok(left.osc.frequency.value < (96 + (21 % 7) * 13), 'rear-left pitched down');
  assert.ok(right.osc.frequency.value < (96 + (22 % 7) * 13), 'rear-right pitched down');
  assert.equal(front.osc.frequency.value, 96 + (23 % 7) * 13, 'front-right at full pitch');
});

test('distant lockers stay silent and unlock releases the voice; cap preserved', () => {
  const ctx = fakeCtx();
  const ear = createThreatEar(ctx, { connect() {} });
  const p = player();

  const far = hunterAt(-(THREAT_EAR_RANGE_WU + 400), 0, 31);
  ear.update({ entityList: [far] }, p);
  assert.equal(ear.voices.size, 0, 'beyond the hum envelope: no voice, silence preserved');

  const hunters = Array.from({ length: THREAT_EAR_CAP + 3 }, (_, i) => hunterAt(-500, -200 + i * 100, 40 + i));
  ear.update({ entityList: hunters }, p);
  assert.equal(ear.voices.size, THREAT_EAR_CAP, 'existing voice cap preserved');

  ear.update({ entityList: hunters }, p, false);
  assert.equal(ear.voices.size, 0, 'muted/disabled update releases every voice');
  assert.ok(ctx.sources.every(o => o.stopped), 'released oscillators stopped');
});
