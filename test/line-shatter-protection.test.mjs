// A frozen hull held on the player's Line shatters only when it truly dies. Line protection
// caps the contact damage the held body takes (collisionConsequences HELD_BODY law), so the
// shatter admission must read that protected damage: a survivable held hit leaves the hull
// alive with no shard ring and no breakup announced. The same frozen slam with no Line on the
// hull still shatters and dies. Driven through the real telekinesis freeze (the live TK
// producer, as test/tk-shatter.test.mjs) and the real collisionConsequences contact path;
// the Line mirror is set the way test/throw-01-held-body-is-the-hammer.test.mjs sets it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { SpatialHash } from '../src/core/spatialHash.js';
import { packCombatTable } from '../src/core/combatTable.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import { SWARM_RANK_MIND_ID } from '../src/data/swarmRanks.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { CRYO_LOCK_STATUS_ID } from '../src/combat/cryoLock.js';
import { createCombatKernel } from '../src/combat/kernel.js';
import { collisionConsequences, isHeldOnPlayerLine } from '../src/systems/collisionConsequences.js';
import { makeEntity } from '../src/core/entity.js';
import { resetPendingSlams } from '../src/systems/hullFracture.js';
import { COMBAT_FLAGS, MASSLINE2_FLAGS } from '../src/data/featureFlags.js';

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

function boot({ heldOnLine }) {
  resetPendingSlams();
  const savedFlags = { enabled: MASSLINE2_FLAGS.enabled, throw: MASSLINE2_FLAGS.throw };
  MASSLINE2_FLAGS.enabled = true;
  MASSLINE2_FLAGS.throw = true;
  const state = createGameState(17);
  const player = ship(1, 0, 0, 100, 10);
  const victim = ship(2, 100, 100);
  const all = [player, victim];
  state.playerId = 1; state.mode = 'flight'; state.tick = 1; state.simTime = 1;
  state.world.currentSectorId = 'sector-test';
  state.run = { ruleset: SWARM_RULESET, pilot: { nodes: repeat(SWARM_RANK_MIND_ID, 3), points: {}, level: 5 } };
  state.entities = new Map(all.map((e) => [e.id, e])); state.entityList = all;
  state.nextEntityId = 1000;
  state.entityIndex = { shipLike: all, ships: all, projectiles: [], wrecks: [] };
  state.spatialHash = new SpatialHash(32); state.spatialHash.rebuild(all); packCombatTable(state);
  state.input = { telekinesisEdges: [] };
  state.player.tether = { active: heldOnLine, targetId: heldOnLine ? victim.id : null };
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
  const shattered = [];
  bus.on('combat:shattered', (p) => shattered.push(p));
  const step = (...edges) => {
    state.input.telekinesisEdges = edges; state.tick++; state.simTime += DT;
    tk.update(DT, state); kernel.prePhysics(DT);
  };
  const cleanup = () => {
    try { consequences.destroy(); } catch (_) {}
    tk.destroy?.();
    bus.clear();
    resetPendingSlams();
    MASSLINE2_FLAGS.enabled = savedFlags.enabled;
    MASSLINE2_FLAGS.throw = savedFlags.throw;
  };
  return { state, bus, helpers, consequences, victim, player, step, shattered, cleanup };
}

function boxAndThrow(h) {
  h.step(R(true, 0, 0));
  h.step(R(true, 80, 80)); h.step(R(false, 150, 150)); // box catches the victim at (100,100)
  h.step(); h.step();
  h.step(L(true, 0, 0)); h.step(L(false, 100, 0)); // throw
  h.step(); h.step();
}

function slamIntoAsteroid(h, closingSpeed) {
  const asteroid = h.helpers.spawnEntity({
    type: 'asteroid', pos: { x: 500, z: 500 }, vel: { x: 0, z: 0 }, angVel: 0,
    radius: 24, mass: 500, hull: 99999, hullMax: 99999, collides: true, data: {},
    physicsBody: { schemaVersion: 1, dynamic: false, mass: 500, radius: 24, shape: 'ball', material: 'rock' },
  });
  const tick = h.state.tick;
  const payload = {
    pos: { x: h.victim.pos.x + 5, z: h.victim.pos.z }, normal: { x: 1, z: 0 },
    preSolveClosingSpeed: closingSpeed, tick, kind: 'contact',
    aId: h.victim.id, bId: asteroid.id,
  };
  const cause = { actorId: h.state.playerId, weaponId: null, tag: 'telekinesis', appliedTick: tick };
  h.consequences._resolveContact(h.victim, asteroid, payload, 4000, tick, cause, false);
}

test('a frozen hull held on the Line survives the shatter-class hit whole: no shard ring', () => {
  const h = boot({ heldOnLine: true });
  try {
    boxAndThrow(h);
    const frozen = h.state.combat?.entities?.[String(2)]?.statuses?.[CRYO_LOCK_STATUS_ID];
    assert.ok(frozen, 'the TK throw left the victim frozen (live producer)');
    assert.equal(isHeldOnPlayerLine(h.state, h.victim), true, 'the victim is the body on the Line');
    // Raw terrain crumple at this closing speed is ~230 against hull 100: past hull-20 raw,
    // but the Line cap (15 percent, at most 20 percent of what is left) holds it survivable.
    slamIntoAsteroid(h, 50);
    assert.equal(h.victim.alive, true, 'Line protection keeps the held hull alive');
    assert.ok(h.victim.hull > 0, `held hull keeps hull (${h.victim.hull})`);
    const shards = h.state.entityList.filter(
      (e) => e && e.type === 'wreck' && e.data && e.data.fracturePiece === 'shatter' && e.data.shatterOf === 2,
    );
    assert.equal(shards.length, 0, 'no damaging shard ring around a hull that survived');
    assert.equal(h.shattered.length, 0, 'no complete breakup announced for a survivor');
  } finally { h.cleanup(); }
});

test('the same frozen slam off the Line still shatters and dies', () => {
  const h = boot({ heldOnLine: false });
  try {
    boxAndThrow(h);
    const frozen = h.state.combat?.entities?.[String(2)]?.statuses?.[CRYO_LOCK_STATUS_ID];
    assert.ok(frozen, 'the TK throw left the victim frozen (live producer)');
    assert.equal(isHeldOnPlayerLine(h.state, h.victim), false, 'no Line on the victim');
    slamIntoAsteroid(h, 50);
    assert.equal(h.victim.alive, false, 'off the Line the frozen hull dies by the shatter');
    const shards = h.state.entityList.filter(
      (e) => e && e.type === 'wreck' && e.data && e.data.fracturePiece === 'shatter' && e.data.shatterOf === 2,
    );
    assert.equal(shards.length, 6, 'the lethal hit still emits the six-shard ring');
    assert.equal(h.shattered.length, 1, 'the confirmed lethal shatter is announced once');
  } finally { h.cleanup(); }
});
