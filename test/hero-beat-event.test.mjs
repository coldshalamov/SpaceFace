// feel-verbs hero-beat-world-stop: the sim names one hero beat (five causes, one 0.8 s gate on
// state.simTime) with a wall-free payload. The presentation stop is tested in time-beats.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { heroBeat, HERO_BEAT_REARM_S } from '../src/systems/heroBeat.js';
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

test('the five causes each fire one hero:beat with the full wall-free payload', () => {
  const state = world(1);
  const { bus, beats } = boot(state);
  bus.emit('tether:releaseRated', releaseAt(state, 1));
  state.simTime = 2;
  bus.emit('combat:ploughKill', { pos: { x: 50, z: 5 }, impactNormal: { x: 1, z: 0 }, mass: 120 });
  state.simTime = 3;
  bus.emit('combat:throwKillHeavy', { pos: { x: 70, z: 9 }, impactNormal: { x: 0, z: 1 }, mass: 200 });
  state.simTime = 4;
  bus.emit('swarm:bossDown', { name: 'THE ANVIL', wave: 5 });
  state.simTime = 5;
  bus.emit('combat:caromKill', { pos: { x: 30, z: 2 }, impactNormal: { x: 0, z: -1 }, mass: 20 });
  assert.deepEqual(beats.map((beat) => beat.cause),
    ['razorRelease', 'ploughKill', 'throwKillHeavy', 'bossBreak', 'caromKill']);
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

/** What src/systems/haul.js tells when a throw of `count` ships ends. */
const burst = (count, struck) => ({ count, struck, coreId: 9, x: 40, z: -12, radius: 30, speed: 180, word: '', onBoss: false, reason: 'wall' });
const aboard = count => ({ ships: Array.from({ length: count }, (_, i) => ({ id: 100 + i })) });

test('a haul of three or more that bursts and has hit something gets the beat, where it burst', () => {
  const state = world(1);
  const { bus, beats } = boot(state);
  for (const [count, struck, fires] of [[2, 1, false], [3, 0, false], [8, 0, false], [3, 1, true], [8, 4, true]]) {
    state.simTime += 1;
    beats.length = 0;
    bus.emit('haul:burst', burst(count, struck));
    assert.equal(beats.length, fires ? 1 : 0, `${count} aboard, ${struck} struck`);
    if (fires) assert.deepEqual(beats[0], { cause: 'haulBurst', pos: { x: 40, z: -12 }, impactNormal: { x: 0, z: 0 }, massClass: 'heavy' });
  }
  heroBeat.destroy();
});

test('while three are on the Rope or in the air nothing takes the beat their burst is due', () => {
  const state = world(1);
  const { bus, beats } = boot(state);
  const plough = () => bus.emit('combat:ploughKill', { pos: { x: 50, z: 5 }, impactNormal: { x: 1, z: 0 }, mass: 120 });

  state.haul = aboard(3);
  state.haulFlying = null;
  bus.emit('tether:releaseRated', releaseAt(state, 1));
  assert.equal(beats.length, 0, 'the release that throws them');

  state.haul = aboard(0);
  state.haulFlying = aboard(3);
  state.simTime = 1.2;
  plough();
  bus.emit('combat:throwKillHeavy', { pos: { x: 70, z: 9 }, impactNormal: { x: 0, z: 1 }, mass: 200 });
  bus.emit('swarm:bossDown', { name: 'THE ANVIL', wave: 5 });
  bus.emit('tether:releaseRated', releaseAt(state, 1.3));
  assert.equal(beats.length, 0, 'nor a kill on the way');

  state.haulFlying = null;
  bus.emit('haul:burst', burst(3, 1));
  assert.deepEqual(beats.map(beat => beat.cause), ['haulBurst']);

  // Two are no show: every other cause keeps its beat.
  state.haul = aboard(2);
  bus.emit('tether:releaseRated', releaseAt(state, 3));
  state.haulFlying = aboard(2);
  state.simTime = 4;
  plough();
  assert.deepEqual(beats.map(beat => beat.cause), ['haulBurst', 'razorRelease', 'ploughKill']);
  heroBeat.destroy();
});
