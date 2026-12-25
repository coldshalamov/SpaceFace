// One kill beat per kill (rc.kill-beat): a ship, drone or freighter holds its drawn hull for
// KILL_HOLD_S from the frame that shows the kill, anything else waits its class offset from contact.
// Then ONE explosion and one voice, never early under a burst. vanquish-1 checks the held picture.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { audio, resolveKillMassVoice } from '../src/audio/audioSystem.js';
import { core } from '../src/core/coreSystem.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { combat } from '../src/systems/combat.js';
import { swarmChain } from '../src/systems/swarmChain.js';
import { KILL_HOLD_S } from '../src/render/feel.js';
import { vfx, KILL_BEAT_RECIPES, killBeatRecipe } from '../src/render/vfx.js';
import { beginWorldFrame, resetWorldFrame } from '../src/render/worldFrame.js';

const DT = 1 / 60;

function makeHarness() {
  const scene = new THREE.Scene();
  const player = {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 6, mass: 10,
  };
  const wreck = {
    id: 50, type: 'wreck', alive: true, pos: { x: 100, z: 40 }, vel: { x: 60, z: 0 }, rot: 0.4, radius: 12, mass: 16,
    data: { killedAt: 1 },
  };
  const entities = new Map([[1, player], [50, wreck]]);
  const state = {
    playerId: 1,
    mode: 'flight',
    entities,
    entityList: [player, wreck],
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, version: 1, projectiles: [], ships: [player] },
    simTime: 1,
    tick: 60,
    camera: { focus: { x: 0, z: 0 } },
    world: { frameOrigin: { x: 0, z: 0 } },
    settings: {
      video: { particleQuality: 'low', motionReduce: false, engineTrails: false },
      accessibility: { flashReduce: false },
    },
    render: { scene, camera: new THREE.PerspectiveCamera(), viewport: { height: 720 }, interpolationAlpha: 1 },
    player: {
      heatZone: { active: false, center: { x: 0, z: 0 }, radius: 0, level: 0, untilS: 0, clearAfterS: 0 },
      nav: { autopilot: { active: false, target: null }, waypoint: null },
      tether: { phase: 'idle', targetId: null, active: false },
      masslineTelemetry: { payloadReleaseGhost: null },
    },
    lawSecurity: { customsWeir: null },
    fields: { active: [] },
    combat: { entities: {}, statusNextPendingSeq: 0 },
  };
  const bus = createBus();
  return { ...watchFireballs({ state, bus, helpers: { player: () => player } }), wreck, scene };
}

function watchFireballs(ctx) {
  const { state, bus } = ctx;
  const system = Object.create(vfx);
  system.init(ctx);
  const queued = [];
  const original = system._queueExplosion.bind(system);
  system._queueExplosion = (p, classId, radius, cause) => {
    queued.push({ p, classId, radius, cause, at: state.simTime });
    return original(p, classId, radius, cause);
  };
  return { system, state, bus, queued };
}

function liveFlight(t, kind) {
  const state = createGameState(4);
  state.mode = 'flight';
  state.run = kind === 'survival'
    ? { ...createRunState({ kind, ruleset: 'swarm' }), phase: 'active', arenaId: 'helios_core', wave: 1 }
    : createRunState({ kind });
  state.settings.video.particleQuality = 'low';
  state.render = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), interpolationAlpha: 1 };
  const ctx = { state, bus: createBus(), helpers: {} };
  const lifetime = Object.create(core);
  const combatSystem = Object.create(combat);
  const chain = Object.create(swarmChain);
  lifetime.init(ctx);
  combatSystem.init(ctx);
  chain.init(ctx);
  state.playerId = ctx.helpers.spawnEntity({ type: 'ship', team: 0, pos: { x: 0, z: 0 } }).id;
  const render = watchFireballs(ctx);
  const host = Object.create(audio);
  host.init(ctx);
  const played = [];
  host.play = (id, opts) => played.push({ id, ...opts });
  t.after(() => {
    host.destroy();
    render.system.destroy();
    chain.destroy();
    lifetime.destroy();
    resetWorldFrame();
  });
  const spawn = (type, mass, x) => ctx.helpers.spawnEntity({
    type, mass, team: 1, radius: 12, pos: { x, z: 40 },
    data: { runCohort: kind === 'survival' ? 'survival' : null },
  });
  const kill = (body) => combatSystem.kill(body, state.playerId, { origin: { kind: 'weapon' } });
  return { ...render, ctx, lifetime, played, spawn, kill };
}

const killAt = (id, x = 100, type = 'ship') => Object.freeze({
  id, type, alive: false, pos: { x, z: 40 }, vel: { x: 60, z: 0 }, rot: 0.4, radius: 12, mass: 16,
  presentation: Object.freeze({
    cause: 'gun', position: Object.freeze({ x, z: 40 }), direction: Object.freeze({ x: 1, z: 0 }),
    targetVelocity: Object.freeze({ x: 60, y: 0, z: 0 }),
  }),
});

function tick(system, state, t) { state.simTime = t; system.update(DT); }

test('recipe rows: small 0, medium 40 ms, large 80 ms, capital 120 ms', () => {
  assert.equal(KILL_BEAT_RECIPES.small.offsetS, 0);
  assert.equal(KILL_BEAT_RECIPES.ordinary.offsetS, 0.04);
  assert.equal(KILL_BEAT_RECIPES.heavy.offsetS, 0.08);
  assert.equal(KILL_BEAT_RECIPES.capital.offsetS, 0.12);
  assert.equal(killBeatRecipe('nonsense'), KILL_BEAT_RECIPES.ordinary);
});

test('a craft kill of every class holds, then flashes and explodes once', () => {
  for (const classId of Object.keys(KILL_BEAT_RECIPES)) {
    const { system, state, queued } = makeHarness();
    let sprites = 0;
    const real = system._spawnSprite.bind(system);
    system._spawnSprite = (...a) => { sprites++; return real(...a); };
    state.simTime = 3;
    system._fireKillBeat(killAt(9), classId, 10, 'gun');
    assert.equal(sprites + queued.length, 0, classId + ': the hull is still holding on the event frame');
    tick(system, state, 3 + KILL_HOLD_S - 0.005);
    assert.equal(queued.length, 0, classId + ': not before the hold ends');
    tick(system, state, 3 + KILL_HOLD_S);
    assert.equal(queued.length, 1, classId + ': when the hold ends');
    assert.ok(sprites >= 1, classId + ': the flash spawns with the explosion (' + sprites + ')');
    tick(system, state, 9);
    assert.equal(queued.length, 1, classId + ': exactly one beat');
  }
});

test('a station or wreck fires at contact + the class offset, never earlier', () => {
  for (const [classId, row] of Object.entries(KILL_BEAT_RECIPES)) {
    const { system, state, queued } = makeHarness();
    state.simTime = 3;
    system._fireKillBeat(killAt(9, 100, 'station'), classId, 10, 'gun');
    if (row.offsetS === 0) assert.equal(queued.length, 1, classId + ': explosion on the event frame');
    else {
      assert.equal(queued.length, 0, classId + ': not on the event frame');
      tick(system, state, 3 + row.offsetS - 0.005);
      assert.equal(queued.length, 0, classId + ': not before the offset');
      tick(system, state, 3 + row.offsetS);
      assert.equal(queued.length, 1, classId + ': at the offset');
    }
    tick(system, state, 9);
    assert.equal(queued.length, 1, classId + ': exactly one beat');
  }
});

test('a burst of 20 kills in one tick: none fire early, all fire once at their offset', () => {
  const { system, state, queued } = makeHarness();
  state.simTime = 5;
  for (let i = 0; i < 20; i++) system._fireKillBeat(killAt(100 + i, 100 + i * 4, 'station'), 'capital', 10, 'gun');
  assert.equal(queued.length, 0, 'nothing fires on the event frame for a 120 ms class');
  tick(system, state, 5.1);
  assert.equal(queued.length, 0, 'none early under the burst');
  tick(system, state, 5.12);
  assert.equal(queued.length, 20, 'all twenty, once each');
  tick(system, state, 8);
  assert.equal(queued.length, 20);
});

test('the entity:killed route runs one beat: a small hull explodes after the hold, no overload window', () => {
  const { system, state, bus, queued } = makeHarness();
  state.simTime = 2;
  bus.emit('entity:killed', killAt(9));
  bus.flush?.();
  assert.equal(queued.length, 0);
  tick(system, state, 2 + KILL_HOLD_S);
  assert.equal(queued.length, 1);
  tick(system, state, 2.45);
  tick(system, state, 6);
  assert.equal(queued.length, 1, 'no second beat at the old 0.4 s mark or later');
});

test('the kill voice waits for the presenting fireball even while the audio clock advances', (t) => {
  t.after(resetWorldFrame);
  for (const [mass, classId] of [[16, 'small'], [50, 'ordinary'], [120, 'heavy'], [300, 'capital']]) {
    resetWorldFrame();
    const { system, state, bus, queued } = makeHarness();
    const played = [];
    const host = Object.create(audio);
    host.rt = { ctx: { currentTime: 10 } };
    host.state = state;
    host.play = (id, opts) => played.push({ id, at: host.rt.ctx.currentTime, ...opts });
    host._applyPriorityCue = () => {};
    host._duckMusic = () => {};
    host._triggerHush = () => {};
    bus.on('audio:cue', (cue) => {
      if (cue.id === 'combat.damage.kill') host._onCue(cue);
    });
    beginWorldFrame({ presentedS: 1 });
    const payload = { ...killAt(9), killerId: state.playerId, mass };
    bus.emit('entity:killed', payload);
    host.rt.ctx.currentTime += 0.5;
    beginWorldFrame({ presentedS: 1 });
    tick(system, state, 2);
    assert.equal(queued.length, 0, classId + ': the world is still held');
    assert.equal(played.length, 0, classId + ': the advanced audio clock cannot fire early');
    beginWorldFrame({ presentedS: 1 + KILL_HOLD_S });
    tick(system, state, 2);
    assert.deepEqual(queued.map((beat) => beat.classId), [classId]);
    assert.equal(played.length, 1, classId + ': one voice covers the kill');
    assert.equal(played[0].at, host.rt.ctx.currentTime);
    assert.deepEqual(played[0].position, payload.pos);
  }
});

test('the corpse sweep leaves combat-killed stations, drones and wrecks to the kill voice', (t) => {
  const { system, state, bus, ctx, lifetime, played, spawn, kill } = liveFlight(t, 'adventure');
  state.simTime = 1;
  const due = [];
  bus.installCommittedPresentationCapture((event, receipt) => {
    if (event !== 'entity:killed') return false;
    due.push(receipt);
    return true;
  });
  const station = spawn('station', 300, 100);
  const drone = spawn('drone', 16, 200);
  const wreck = spawn('wreck', 16, 300);
  const removed = spawn('wreck', 16, 400);
  kill(station);
  kill(drone);
  kill(wreck);
  ctx.helpers.removeEntity(removed.id, { reason: 'salvage' });
  lifetime.lifetimeSweep(DT, state);
  bus.flush();
  assert.deepEqual(played.map(({ id, position }) => [id, position.x]), [['sfx_explosion_small', 400]]);

  beginWorldFrame({ presentedS: 1.13 });
  for (const receipt of due) bus.emitCommittedPresentation('entity:killed', receipt);
  tick(system, state, 1.13);
  assert.deepEqual(played.slice(1).map(({ id, position }) => [id, position.x]), [
    ['sfx.killCapital', 100], ['sfx.killLightConfirmed', 300],
  ], 'the station and wreck are past their offsets');
  beginWorldFrame({ presentedS: 1.13 + KILL_HOLD_S });
  tick(system, state, 1.13 + KILL_HOLD_S);
  assert.deepEqual(played.slice(3).map(({ id, position }) => [id, position.x]), [['sfx.killLightConfirmed', 200]],
    'the drone speaks after its hold');
});

test('a late craft receipt still holds from the frame that shows it, and Swarm confirmations climb', (t) => {
  const { system, state, bus, queued, played, spawn, kill } = liveFlight(t, 'survival');
  const due = [];
  bus.installCommittedPresentationCapture((event, receipt) => {
    if (event !== 'entity:killed') return false;
    due.push(receipt);
    return true;
  });
  const playKill = (mass, at, deliveredAt) => {
    state.simTime = at;
    state.tick = Math.round(at * 60);
    const body = spawn('ship', mass, 100 + state.tick);
    kill(body);
    beginWorldFrame({ presentedS: deliveredAt });
    const before = played.length;
    bus.emitCommittedPresentation('entity:killed', due.shift());
    beginWorldFrame({ presentedS: deliveredAt + KILL_HOLD_S - 0.005 });
    tick(system, state, deliveredAt);
    assert.equal(played.length, before, 'the hull is still holding, however late the receipt');
    beginWorldFrame({ presentedS: deliveredAt + KILL_HOLD_S });
    tick(system, state, deliveredAt);
    assert.equal(played.length, before + 1, 'one voice when the hold ends');
  };

  playKill(170, 1, 1.065);
  playKill(16, 1.2, 1.27);
  playKill(16, 1.4, 1.47);
  playKill(170, 1.6, 1.7);
  assert.deepEqual(queued.map(({ classId }) => classId), ['heavy', 'small', 'small', 'heavy']);
  assert.deepEqual(played.map(({ id }) => id), [
    'sfx.killHeavyConfirmed', 'sfx.killLightConfirmed', 'sfx.killLightConfirmed', 'sfx.killHeavyConfirmed',
  ]);
  const lightRate = resolveKillMassVoice({ mass: 16 }).rate;
  const heavyRate = resolveKillMassVoice({ mass: 170 }).rate;
  assert.deepEqual(played.map(({ rate }, index) => rate / (index === 1 || index === 2 ? lightRate : heavyRate)),
    [1.012, 1.024, 1.036, 1.048]);
});

test('a rack of eight pays eight kills, breaks them together and leaves no fireball across sectors', (t) => {
  const { system, state, bus, queued, spawn, kill } = liveFlight(t, 'survival');
  const due = [], credited = [], chains = [];
  bus.on('entity:killed', (p) => { if (p.killerId === state.playerId) credited.push(p); });
  bus.on('swarm:chain', (p) => chains.push(p));
  bus.installCommittedPresentationCapture((event, receipt) => {
    if (event !== 'entity:killed') return false;
    due.push(receipt);
    return true;
  });
  state.simTime = 2;
  state.tick = 120;
  const xs = [100, 200, 300, 400, 500, 600, 700, 5000];
  const bodies = xs.map((x) => spawn('ship', 90, x));
  for (const body of bodies) kill(body);
  assert.deepEqual(credited.map((p) => p.id), bodies.map((b) => b.id), 'one attributable gameplay kill per hull');
  assert.equal(chains.length, 8, 'the real Swarm chain listener stepped once per hull');
  assert.deepEqual(due.map((p) => [p.id, p.pos.x, p.provenance?.kind]), bodies.map((b) => [b.id, b.pos.x, 'weapon']));
  const deliver = (receipt) => bus.emitCommittedPresentation('entity:killed', { ...receipt, presentationCommitted: true });
  beginWorldFrame({ presentedS: 2 });
  for (const receipt of due.splice(0)) deliver(receipt);
  assert.equal(queued.length, 0, 'every hull holds first');
  beginWorldFrame({ presentedS: 2 + KILL_HOLD_S });
  tick(system, state, 2 + KILL_HOLD_S);
  assert.deepEqual(queued.map((q) => [q.p.id, q.p.pos.x]), bodies.map((b) => [b.id, b.pos.x]), 'all eight, distant included, once each');
  assert.equal(new Set(queued.map((q) => q.p.pos.x)).size, 8, 'no duplicate positions');
  state.simTime = 2.2;
  state.tick = 132;
  const ghost = spawn('ship', 90, 900);
  kill(ghost);
  beginWorldFrame({ presentedS: 2.2 });
  deliver(due.shift());
  assert.equal(queued.length, 8, 'the ninth beat is still pending');
  bus.emit('sector:enter', { sectorId: 'helios_core' });
  beginWorldFrame({ presentedS: 2.2 + KILL_HOLD_S + 0.01 });
  tick(system, state, 2.3);
  assert.equal(queued.length, 8, 'sector reset leaves no ghost fireball');
  assert.ok(!queued.some((q) => q.p.id === ghost.id));
});
