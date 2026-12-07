// One kill beat per size class (rc.kill-beat): first visible feedback on the kill event's own
// frame, ONE explosion per kill at event time + a fixed per-class offset, never early under a burst.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { vfx, KILL_BEAT_RECIPES, killBeatRecipe } from '../src/render/vfx.js';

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
  const system = Object.create(vfx);
  system.init({ state, bus, helpers: { player: () => player } });
  const queued = [];
  const original = system._queueExplosion.bind(system);
  system._queueExplosion = (p, classId, radius, cause) => {
    queued.push({ p, classId, radius, cause, at: state.simTime });
    return original(p, classId, radius, cause);
  };
  return { system, state, bus, wreck, queued, scene };
}

const killAt = (id, x = 100) => Object.freeze({
  id, type: 'ship', alive: false, pos: { x, z: 40 }, vel: { x: 60, z: 0 }, rot: 0.4, radius: 12, mass: 16,
  presentation: Object.freeze({
    cause: 'gun', position: Object.freeze({ x, z: 40 }), direction: Object.freeze({ x: 1, z: 0 }),
    targetVelocity: Object.freeze({ x: 60, y: 0, z: 0 }),
  }),
});

function tick(system, state, t) { state.simTime = t; system.update(DT); }

test('recipe rows: small 0, medium 40 ms, large 80 ms, capital 120 ms; only capital is a hero beat', () => {
  assert.equal(KILL_BEAT_RECIPES.small.offsetS, 0);
  assert.equal(KILL_BEAT_RECIPES.ordinary.offsetS, 0.04);
  assert.equal(KILL_BEAT_RECIPES.heavy.offsetS, 0.08);
  assert.equal(KILL_BEAT_RECIPES.capital.offsetS, 0.12);
  assert.equal(KILL_BEAT_RECIPES.capital.hero, true);
  assert.equal(KILL_BEAT_RECIPES.small.hero || KILL_BEAT_RECIPES.ordinary.hero || KILL_BEAT_RECIPES.heavy.hero, false);
  assert.equal(killBeatRecipe('nonsense'), KILL_BEAT_RECIPES.ordinary);
});

test('first visible feedback is on the kill event frame, for every class', () => {
  for (const classId of Object.keys(KILL_BEAT_RECIPES)) {
    const { system, state } = makeHarness();
    let sprites = 0;
    const real = system._spawnSprite.bind(system);
    system._spawnSprite = (...a) => { sprites++; return real(...a); };
    state.simTime = 3;
    system._fireKillBeat(killAt(9), classId, 10, 'gun');
    assert.ok(sprites >= 2, classId + ': white-out and flash core spawn on the event frame (' + sprites + ')');
  }
});

test('one beat per kill, fired at event time + the class offset, never earlier', () => {
  for (const [classId, row] of Object.entries(KILL_BEAT_RECIPES)) {
    const { system, state, queued } = makeHarness();
    state.simTime = 3;
    system._fireKillBeat(killAt(9), classId, 10, 'gun');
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
  for (let i = 0; i < 20; i++) system._fireKillBeat(killAt(100 + i, 100 + i * 4), 'capital', 10, 'gun');
  assert.equal(queued.length, 0, 'nothing fires on the event frame for a 120 ms class');
  tick(system, state, 5.1);
  assert.equal(queued.length, 0, 'none early under the burst');
  tick(system, state, 5.12);
  assert.equal(queued.length, 20, 'all twenty, once each');
  tick(system, state, 8);
  assert.equal(queued.length, 20);
});

test('the entity:killed route runs one beat: small hull explodes on the event, no overload window', () => {
  const { system, state, bus, queued } = makeHarness();
  state.simTime = 2;
  bus.emit('entity:killed', killAt(9));
  bus.flush?.();
  assert.equal(queued.length, 1);
  tick(system, state, 2.45);
  tick(system, state, 6);
  assert.equal(queued.length, 1, 'no second beat at the old 0.4 s mark or later');
});

test('sound and picture share one offset per class: the kill voice starts at event time + the recipe offset', async () => {
  const { audio } = await import('../src/audio/audioSystem.js');
  const { resolveKillBeat } = await import('../src/data/killBeat.js');
  const cases = [[16, 'small'], [50, 'ordinary'], [120, 'heavy'], [300, 'capital']];
  for (const [mass, classId] of cases) {
    const played = [];
    const host = Object.create(audio);
    host.rt = { ctx: { currentTime: 10 } };
    host.state = { playerId: 'player', simTime: 1, tick: 60, entities: new Map() };
    host.play = (id, opts = {}) => { played.push({ id, ...opts }); return { id }; };
    host._applyPriorityCue = () => {};
    host._duckMusic = () => {};
    host._triggerHush = () => {};
    const payload = { id: 'k-' + classId, killerId: 'other', mass, type: 'ship', pos: { x: 0, z: 0 } };
    assert.equal(resolveKillBeat(payload, null).death.classId, classId);
    host._onKilled(payload);
    const offset = KILL_BEAT_RECIPES[classId].offsetS;
    const boom = played.find((q) => q.id !== 'sfx_reactor_overload' && Number.isFinite(q.startTime) && q.startTime >= 10 + offset - 1e-9);
    assert.ok(boom, classId + ': a kill voice is scheduled');
    const main = played.filter((q) => q.id === 'sfx.killCapital' || /^sfx\.?kill/i.test(q.id) || q.id.startsWith('sfx_kill'));
    assert.ok(main.length > 0, classId + ': kill voice present');
    for (const q of main) assert.ok(Math.abs(q.startTime - (10 + offset)) < 1e-9, classId + ': ' + q.id + ' at ' + q.startTime);
  }
});
