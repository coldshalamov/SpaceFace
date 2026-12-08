// fh2-feel-verbs-hero-beat-world-stop: a hero beat stops the whole world for 3 ticks (50 ms at
// 60 Hz), counted in sim ticks, wired where the game builds its stepper. heroBeat names the beat
// once (its one 0.8 s sim-time gate); the stepper's subscription owes the stop and holds the
// world while it lasts; longest request wins and requests never add. Nothing reads wall time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { HIT_STOP_MAX_TICKS, requestHitStop } from '../src/core/timeEffects.js';
import { heroBeat } from '../src/systems/heroBeat.js';

function world() {
  const sim = createSimulation({ seed: 5150, systems: [heroBeat] });
  const { state } = sim;
  state.mode = 'flight';
  state.ui.screenStack = [];
  const player = sim.spawn({ type: 'ship', alive: true, pos: { x: 0, z: 0 }, hull: 100, hullMax: 100, radius: 12, team: 0 });
  state.playerId = player.id;
  const steps = (n) => Array.from({ length: n }, () => sim.stepWithResult(SIM_DT));
  return { sim, state, steps };
}

// A heavy kill by a thrown body, as combat emits it for heroBeat (mass 200 is a heavy hull).
const HEAVY_KILL = () => ({ pos: { x: 40, z: 5 }, impactNormal: { x: 1, z: 0 }, mass: 200 });

test('the hero stop is three ticks, never longer', () => {
  assert.equal(HIT_STOP_MAX_TICKS, 3);
});

test('a thrown heavy kill holds the world for exactly 3 ticks; a second beat 0.3 s later does not stop it again; no wall time is read', (t) => {
  const h = world();
  t.after(() => h.sim.dispose());
  const realNow = globalThis.performance.now;
  const realDateNow = Date.now;
  t.after(() => { globalThis.performance.now = realNow; Date.now = realDateNow; });
  globalThis.performance.now = () => { throw new Error('the stepped sim read performance.now'); };
  Date.now = () => { throw new Error('the stepped sim read Date.now'); };

  const beats = [];
  h.sim.bus.on('hero:beat', (beat) => beats.push(beat.cause));
  assert.deepEqual(h.steps(2), ['gameplay', 'gameplay']);
  const before = h.state.simTime;

  h.sim.bus.emit('combat:throwKillHeavy', HEAVY_KILL());
  assert.deepEqual(beats, ['throwKillHeavy']);

  assert.deepEqual(h.steps(3), ['keepalive', 'keepalive', 'keepalive'], 'three held ticks');
  assert.equal(h.state.simTime, before, 'the world did not advance while held');
  assert.deepEqual(h.steps(1), ['gameplay'], 'the next tick runs the world again');
  assert.ok(h.state.simTime > before);

  // 0.3 s of sim time later a second heavy kill: heroBeat's one 0.8 s gate names no second beat.
  h.steps(17);
  h.sim.bus.emit('combat:throwKillHeavy', HEAVY_KILL());
  assert.deepEqual(beats, ['throwKillHeavy'], 'no second beat inside 0.8 s of sim time');
  assert.deepEqual(h.steps(3), ['gameplay', 'gameplay', 'gameplay'], 'so the world keeps running');
});

test('requests never add: the longest wins and the stop is capped at three ticks', (t) => {
  const h = world();
  t.after(() => h.sim.dispose());
  assert.equal(requestHitStop(h.state, 2), true);
  assert.equal(requestHitStop(h.state, 99), true, 'a longer request lengthens it, to the cap');
  assert.equal(requestHitStop(h.state, 3), false, 'an equal request adds nothing');
  assert.equal(requestHitStop(h.state, 0), false, 'bad input is ignored');
  assert.deepEqual(h.steps(4), ['keepalive', 'keepalive', 'keepalive', 'gameplay']);
});

test('a menu freeze does not spend the stop', (t) => {
  const h = world();
  t.after(() => h.sim.dispose());
  requestHitStop(h.state, 3);
  h.state.ui.docked = true;
  assert.deepEqual(h.steps(2), ['keepalive', 'keepalive']);
  h.state.ui.docked = false;
  assert.deepEqual(h.steps(4), ['keepalive', 'keepalive', 'keepalive', 'gameplay'],
    'all three held ticks are still owed after the menu closes');
});
