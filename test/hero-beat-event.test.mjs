// feel-verbs hero-beat-world-stop: the sim names one hero beat (four causes, one 0.8 s gate on
// state.simTime) with a wall-free payload; the presentation hold lives in timeEffects.holdFor and
// expires on the pacing readers' wall clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { heroBeat, HERO_BEAT_REARM_S } from '../src/systems/heroBeat.js';
import {
  easedPacingScale,
  holdFor,
  pacingScaleForFrame,
  readTimeEffectsRequests,
} from '../src/core/timeEffects.js';
import { ploughKill } from '../src/combat/ploughFlight.js';

function world(simTime = 1) {
  const player = {
    id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 }, mass: 24, data: {},
  };
  const target = {
    id: 2, type: 'ship', team: 1, alive: true, pos: { x: 100, z: 0 },
    vel: { x: 0, z: 0 }, mass: 500, data: {},
  };
  return { simTime, playerId: 1, entities: new Map([[1, player], [2, target]]) };
}

function boot(state) {
  const bus = new EventEmitter();
  const beats = [];
  bus.on('hero:beat', (payload) => beats.push(payload));
  heroBeat.init({ state, bus });
  return { bus, beats };
}

function releaseAt(state, t, { classification = 'razor', targetId = 2 } = {}) {
  state.simTime = t;
  return { classification, targetId, sourceId: 1 };
}

test('the four causes each fire one hero:beat with the full wall-free payload', () => {
  const state = world(1);
  const { bus, beats } = boot(state);
  bus.emit('tether:releaseRated', releaseAt(state, 1));
  state.simTime = 2;
  bus.emit('combat:ploughKill', { pos: { x: 50, z: 5 }, impactNormal: { x: 1, z: 0 }, mass: 120 });
  state.simTime = 3;
  bus.emit('combat:throwKillHeavy', { pos: { x: 70, z: 9 }, impactNormal: { x: 0, z: 1 }, mass: 200 });
  state.simTime = 4;
  bus.emit('swarm:bossDown', { name: 'THE ANVIL', wave: 5 });
  assert.deepEqual(beats.map((beat) => beat.cause),
    ['razorRelease', 'ploughKill', 'throwKillHeavy', 'bossBreak']);
  for (const beat of beats) {
    assert.deepEqual(Object.keys(beat).sort(), ['cause', 'impactNormal', 'massClass', 'pos']);
    assert.ok(Number.isFinite(beat.pos.x) && Number.isFinite(beat.pos.z));
    assert.ok(Number.isFinite(beat.impactNormal.x) && Number.isFinite(beat.impactNormal.z));
    assert.ok(['light', 'medium', 'heavy'].includes(beat.massClass));
  }
  assert.equal(beats[0].massClass, 'heavy', 'razor release of a 500-mass body');
  assert.equal(beats[1].massClass, 'heavy');
  assert.equal(beats[2].massClass, 'heavy');
  assert.equal(beats[3].massClass, 'heavy');
  assert.equal(bus.listenerCount('hero:beat'), 1);
  heroBeat.destroy();
});

test('a second beat inside 0.8 s of sim time emits nothing', () => {
  const state = world(10);
  const { bus, beats } = boot(state);
  bus.emit('tether:releaseRated', releaseAt(state, 10));
  bus.emit('tether:releaseRated', releaseAt(state, 10 + HERO_BEAT_REARM_S * 0.5));
  assert.equal(beats.length, 1);
  bus.emit('tether:releaseRated', releaseAt(state, 10 + HERO_BEAT_REARM_S + 0.001));
  assert.equal(beats.length, 2, 'the gate reopens after the window');
  heroBeat.destroy();
});

test('non-razor releases and non-heavy throw kills never fire the beat', () => {
  const state = world(20);
  const { bus, beats } = boot(state);
  bus.emit('tether:releaseRated', releaseAt(state, 20, { classification: 'clean' }));
  bus.emit('combat:throwKillHeavy', { pos: { x: 1, z: 1 }, impactNormal: { x: 0, z: 0 }, mass: 12 });
  assert.equal(beats.length, 0);
  heroBeat.destroy();
});

test('ploughKill publishes the internal source with the contact facts', () => {
  const bus = new EventEmitter();
  const seen = [];
  bus.on('combat:ploughKill', (payload) => seen.push(payload));
  const state = {
    tick: 20,
    massline2: { plough: { released: { 7: 10 }, speed: { 7: 100 }, spent: {}, killedAt: {} } },
  };
  const body = { id: 7, pos: { x: 1, z: 2 } };
  ploughKill(state, body, {
    bus,
    pos: { x: 9, z: -4 },
    normal: { x: 0, z: 1 },
    mass: 120,
  });
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0], {
    pos: { x: 9, z: -4 },
    impactNormal: { x: 0, z: 1 },
    mass: 120,
  });
  assert.ok(Math.abs(state.massline2.plough.speed[7] - 70) < 1e-9, 'the carry still pays the kill');
});

test('holdFor stops the pacing reader for holdMs and eases out over easeOutMs (fake clock)', () => {
  const state = { timeScale: 1 };
  const t0 = 10_000_000;
  assert.equal(holdFor(state, 'test:hero-beat', {
    scale: 0.001, holdMs: 45, easeOutMs: 15,
  }, t0), true);
  assert.equal(state.timeScale, 0.001, 'the stop lands immediately');
  assert.equal(pacingScaleForFrame(state, t0 + 1), 0.001, 'held on the first frame');
  assert.equal(easedPacingScale(state, t0 + 44), 0.001, 'still held at 44 ms');
  assert.equal(pacingScaleForFrame(state, t0 + 45), 0.001, 'the deadline releases the hold');
  assert.equal(readTimeEffectsRequests(state)['test:hero-beat'], undefined);
  const mid = easedPacingScale(state, t0 + 52.5);
  assert.ok(mid > 0.2 && mid < 0.8, `mid ease-out is partial (${mid})`);
  assert.equal(easedPacingScale(state, t0 + 60), 1, 'released at hold + ease-out');
});

test('holdFor composes by the minimum rule against a slower request', () => {
  const state = { timeScale: 1 };
  const t0 = 20_000_000;
  holdFor(state, 'telekinesis', { scale: 0.35, holdMs: 200, easeOutMs: 120 }, t0);
  holdFor(state, 'hero', { scale: 0.001, holdMs: 45, easeOutMs: 15 }, t0 + 10);
  assert.equal(state.timeScale, 0.001, 'the lower request wins');
  assert.equal(easedPacingScale(state, t0 + 20), 0.001);
  easedPacingScale(state, t0 + 55);
  assert.equal(readTimeEffectsRequests(state).hero, undefined, 'the hero hold expires');
  assert.equal(state.timeScale, 0.35, 'telekinesis still holds its own slower scale');
});
