// A frozen hull shattered by telekinesis shows the ice burst only: the warm ship-death
// fireball (and its kill voice) must not stack over the cryo shards. Driven by the real
// producer — a Strong Mind 3 throw cryo-locks the victim (the live TK path), the real
// collisionConsequences contact resolves the shatter, and the exact entity:killed +
// combat:shattered payloads that producer emits are replayed into the real vfx owner.
// The ordinary (unfrozen) kill from the same producer keeps its explosion and voice.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { SpatialHash } from '../src/core/spatialHash.js';
import { packCombatTable } from '../src/core/combatTable.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import { SWARM_RANK_MIND_ID } from '../src/data/swarmRanks.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { createCombatKernel } from '../src/combat/kernel.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { makeEntity } from '../src/core/entity.js';
import { resetPendingSlams } from '../src/systems/hullFracture.js';
import { COMBAT_FLAGS } from '../src/data/featureFlags.js';
import { vfx } from '../src/render/vfx.js';
import { QuarksVfxSystem } from '../src/render/vfx/quarksSystem.js';

const DT = 1 / 60;
COMBAT_FLAGS.weaponImpulseConsequences = true;
process.on('exit', () => { COMBAT_FLAGS.weaponImpulseConsequences = false; });

function ship(id, x, z, mass = 16, radius = 12) {
  return { id, occupantGeneration: id, type: 'ship', alive: true, collides: true, pos: { x, z }, vel: { x: 0, z: 0 },
    rot: 0, angVel: 0, radius, mass, hull: 100, hullMax: 100, shield: 0, team: id === 1 ? 0 : 1, data: {},
    physicsBody: { schemaVersion: 1, dynamic: true, mass, radius, inertiaY: 40, shape: 'ball', useMeasuredSkin: false, material: 'ship', ccd: true } };
}

const R = (pressed, x, z) => ({ kind: 'right', pressed, x, z });
const L = (pressed, x, z) => ({ kind: 'left', pressed, x, z });
const repeat = (id, n) => Array.from({ length: n }, () => id);

// The real producer, trimmed from test/tk-shatter.test.mjs: real TK casts freeze the victim,
// the real contact path resolves the death. Returns the exact payloads the producer emitted.
function produceKill(nodes) {
  resetPendingSlams();
  const state = createGameState(17);
  const player = ship(1, 0, 0, 100, 10);
  const victim = ship(2, 100, 100);
  const all = [player, victim];
  state.playerId = 1; state.mode = 'flight'; state.tick = 1; state.simTime = 1;
  state.world.currentSectorId = 'sector-test';
  state.run = { ruleset: SWARM_RULESET, pilot: { nodes, points: {}, level: 5 } };
  state.entities = new Map(all.map((e) => [e.id, e]));
  state.entityList = all;
  state.nextEntityId = 1000;
  state.entityIndex = { shipLike: all, ships: all, projectiles: [], wrecks: [] };
  state.spatialHash = new SpatialHash(32); state.spatialHash.rebuild(all); packCombatTable(state);
  state.input = { telekinesisEdges: [] };
  const bus = createBus();
  const helpers = {
    spawnEntity(spec) {
      const entity = makeEntity(spec);
      entity.id = state.nextEntityId++;
      entity.alive = true;
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const kernel = createCombatKernel({ state, bus, helpers });
  const tk = Object.create(telekinesis);
  tk.init({ state, bus, helpers, registry: null, timeEffects: createTimeEffects(state) });
  tk.registry = { get: (id) => (id === 'combat' ? { kernel } : null) };
  const consequences = Object.create(collisionConsequences);
  consequences.init({ state, bus, helpers, registry: { get: (id) => (id === 'combat' ? { kernel } : null) } });

  const killed = [];
  const shattered = [];
  bus.on('entity:killed', (p) => killed.push(p));
  bus.on('combat:shattered', (p) => shattered.push(p));
  const step = (...edges) => {
    state.input.telekinesisEdges = edges; state.tick++; state.simTime += DT;
    tk.update(DT, state); kernel.prePhysics(DT);
  };
  try {
    step(R(true, 0, 0));
    step(R(true, 80, 80)); step(R(false, 150, 150)); // box catches the victim
    step(); step();
    step(L(true, 0, 0)); step(L(false, 100, 0)); // throw
    step(); step();
    const asteroid = helpers.spawnEntity({
      type: 'asteroid', pos: { x: 500, z: 500 }, vel: { x: 0, z: 0 }, angVel: 0,
      radius: 24, mass: 500, hull: 99999, hullMax: 99999, collides: true, data: {},
      physicsBody: { schemaVersion: 1, dynamic: false, mass: 500, radius: 24, shape: 'ball', material: 'rock' },
    });
    const tick = state.tick;
    consequences._resolveContact(victim, asteroid, {
      pos: { x: victim.pos.x + 5, z: victim.pos.z }, normal: { x: 1, z: 0 },
      preSolveClosingSpeed: 50, tick, kind: 'contact', aId: victim.id, bId: asteroid.id,
    }, 4000, tick, { actorId: state.playerId, weaponId: null, tag: 'telekinesis', appliedTick: tick }, false);
    assert.equal(victim.alive, false, 'the slam kills the victim');
    return { killed: killed.filter((p) => p.id === victim.id), shattered };
  } finally {
    try { consequences.destroy(); } catch (_) {}
    tk.destroy?.();
    bus.clear();
    resetPendingSlams();
  }
}

// The real renderer owner (kill-beat harness shape), watching the generic explosion queue
// and the warm kill voice, with the crystal fragment family on the shatter handler.
function renderer(t) {
  const scene = new THREE.Scene();
  const player = {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 6, mass: 10,
  };
  const entities = new Map([[1, player]]);
  const state = {
    playerId: 1,
    mode: 'flight',
    entities,
    entityList: [player],
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, version: 1, projectiles: [], ships: [player] },
    simTime: 2,
    tick: 120,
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
  const fragments = new QuarksVfxSystem({ scene });
  // Watch the crystal family on an owned instance; the presenter's frame methods stay real.
  if (system._weaponPresenter) system._weaponPresenter.quarks = fragments;
  const explosions = [];
  const original = system._queueExplosion.bind(system);
  system._queueExplosion = (...args) => { explosions.push(args); return original(...args); };
  let killVoices = 0;
  bus.on('audio:cue', (cue) => { if (cue.id === 'combat.damage.kill') killVoices++; });
  t.after(() => { system.destroy(); fragments.dispose(); bus.clear(); });
  const tickTo = (now) => { state.simTime = now; system.update(DT); };
  return { bus, state, system, fragments, explosions, killVoices: () => killVoices, tickTo };
}

test('a frozen shatter kill receipt + its shatter event: ice burst only, no warm explosion or voice', (t) => {
  const { killed, shattered } = produceKill(repeat(SWARM_RANK_MIND_ID, 3));
  assert.equal(killed.length, 1, 'the producer emitted one kill receipt');
  assert.equal(killed[0].shattered, true, 'the kill receipt names the shatter');
  assert.equal(shattered.length, 1, 'the producer emitted its shatter event');
  assert.equal(shattered[0].count, 6);

  const r = renderer(t);
  r.bus.emit('entity:killed', killed[0]);
  r.bus.flush?.();
  r.bus.emit('combat:shattered', shattered[0]);
  r.tickTo(3);
  assert.equal(r.fragments.crystalShards.particleNum, 6, 'the shatter family spawned');
  assert.equal(r.explosions.length, 0, 'no generic ship-death explosion over the ice burst');
  assert.equal(r.killVoices(), 0, 'the warm kill voice did not play for the shattered hull');
});

test('an ordinary unfrozen kill from the same throw keeps its explosion and voice', (t) => {
  const { killed, shattered } = produceKill(repeat(SWARM_RANK_MIND_ID, 2));
  assert.equal(killed.length, 1, 'the producer emitted one kill receipt');
  assert.equal(killed[0].shattered, undefined, 'no shatter marker without the freeze');
  assert.equal(shattered.length, 0);

  const r = renderer(t);
  r.bus.emit('entity:killed', killed[0]);
  r.bus.flush?.();
  r.tickTo(2.2); // past every class offset: any queued fireball has fired by now
  assert.equal(r.explosions.length, 1, 'the ordinary kill still gets its explosion');
  assert.equal(r.killVoices(), 1, 'the ordinary kill still gets its voice');
});
