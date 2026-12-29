import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { SCENES } from '../scripts/lib/soundBenchScenes.js';
import { conductBand } from '../src/audio/bandScore.js';
import { createSpinPhaser, spinPitch } from '../src/audio/spinPhaser.js';
import { createScoreLayerPlayer } from '../src/audio/scoreLayerPlayer.js';
import { scoreSheetFor } from '../src/audio/scoreStems.js';
import { placeTiming } from '../src/data/scoreSheet.js';

const id = 'sector_helios_prime';

test('actual tether telemetry drives the score on either orbit, never on straight tows or stale latches', () => {
  const state = createGameState(47);
  const env = { state, data: {}, bus: createBus(), rt: { _themeSectorId: id } };
  const scene = SCENES.bed_spin();
  const band = { setPlace() {}, target: { bass: 0, harmony: 0, drums: 0, lead: 0, clock: 0 } };
  const facts = {};
  const read = () => { conductBand(env, band, facts); return facts.spin; };
  scene.prepare(env);
  function at(t) {
    state.simTime = t;
    state.tick = Math.round(60 * t);
    scene.step(env, t);
    return read();
  }
  assert.equal(at(2), 0);
  assert.equal(facts.mode, 'work');
  const slow = at(5), fast = at(10);
  assert.ok(fast > slow && slow > 0);
  assert.equal(at(13), 0);
  assert.ok(Math.abs(at(16) - fast) < 1e-6);
  assert.ok(at(16.99) > 0.99);
  state.player.masslineTelemetry.angularSpeed = 12;
  assert.equal(read(), 1);
  const line = state.player.tether;
  line.targetId++;
  assert.equal(read(), 0);
  line.targetId--;
  line.active = false;
  assert.equal(read(), 0);
  line.active = true;
  state.player.masslineTelemetry.angularSpeed = NaN;
  assert.equal(read(), 0);
  assert.equal(facts.sweep, 0);
});

test('pitch ascends the place scale, caps at two octaves and holds through threshold chatter', () => {
  for (const place of [id, 'sector_ceres_belt', 'cryo_drift', 'sector_io_reach']) {
    const pitches = Array.from({ length: 9 }, (_, i) => spinPitch(place, i / 8).hz);
    assert.ok(pitches.every((hz, i) => i === 0 || hz > pitches[i - 1]));
    assert.ok(Math.abs(pitches[8] / pitches[0] - 4) < 0.0001);
  }
  assert.equal(spinPitch(id, 0.57, 4).step, 4);
  assert.equal(spinPitch(id, 0.59, 4).step, 5);
  assert.equal(spinPitch(id, 0.56, 5).step, 5);
});

function rig() {
  const tones = [], filters = [], loops = [];
  const param = () => ({ value: 0, setTargetAtTime(v) { this.value = v; }, cancelScheduledValues() {} });
  const node = () => ({ connect() {}, disconnect() { this.disconnected = true; },
    start() { this.starts = (this.starts || 0) + 1; }, stop(at) { this.end = at; } });
  const ctx = {
    currentTime: 0, sampleRate: 48000,
    createGain: () => ({ ...node(), gain: param() }),
    createPeriodicWave() { return {}; },
    createOscillator() {
      tones.push({ ...node(), setPeriodicWave() {}, frequency: param(), detune: param() });
      return tones.at(-1);
    },
    createBiquadFilter() {
      filters.push({ ...node(), frequency: param(), Q: param() });
      return filters.at(-1);
    },
    createBufferSource() {
      loops.push({ ...node(), playbackRate: param() });
      return loops.at(-1);
    },
  };
  return { ctx, node, tones, filters, loops };
}

test('a turn sweeps four all-pass stages at constant pitch, a pause preempts a future stop', () => {
  const { ctx, node, tones, filters } = rig();
  const phaser = createSpinPhaser(ctx, node(), node(), id);
  phaser.follow(0, 0);
  assert.equal(tones.length, 0);
  phaser.follow(0.7, -1);
  assert.equal(filters.length, 4);
  assert.ok(filters.every(f => f.type === 'allpass'));
  const low = filters[0].frequency.value, pitch = phaser.hz;
  phaser.follow(0.7, 1);
  assert.ok(filters[0].frequency.value > low * 5);
  assert.equal(phaser.hz, pitch);
  assert.equal(tones.length, 2);
  phaser.release(2, 0.005);
  phaser.release(0.1, 0.005);
  assert.ok(tones.every(t => t.end < 0.15));
  tones[0].onended();
  assert.ok(filters.every(f => f.disconnected));
});

test('spin leaves the loop clock untouched, honours Swarm rests and clears on cut and place change', async () => {
  const { ctx, tones, loops } = rig();
  const timing = placeTiming(id);
  const pack = { ...scoreSheetFor(id), bars: 8, layers: {
    bed: { file: 'assets/audio/music/bed.wav', gain: 0.3 },
    motion: { file: 'assets/audio/music/motion.wav', gain: 0.3 },
  } };
  const player = createScoreLayerPlayer(ctx, {}, { [id]: pack },
    async () => ({ duration: timing.barS * 8, numberOfChannels: 2 }));
  player.select(id, 0, timing);
  await player.ready;
  const follow = (mode, spin, parts = {}) => player.follow({ mode, spin, sweep: 0.5 }, parts, 1, 1);
  follow('work', 0.6);
  assert.equal(tones.length, 0);
  ctx.currentTime = 1;
  follow('work', 0.6);
  const pitch = player.inspect().spinHz;
  assert.ok(pitch > 0);
  follow('work', 1);
  assert.ok(player.inspect().spinHz > pitch);
  assert.ok(loops.every(src => src.playbackRate.value === 1 && src.starts === 1));
  follow('round', 1);
  assert.equal(player.inspect().spinHz, 0);
  follow('round', 1, { room: 1 });
  player.cut();
  assert.equal(player.inspect().spinHz, 0);
  follow('dock', 1);
  assert.equal(player.inspect().spinHz, 0);
  follow('work', 1);
  player.select(null, 1, timing);
  assert.ok(tones.every(t => Number.isFinite(t.end)));
});
