// SIM-SHATTER-LEAVES-A-HULL — in the ice room a frozen ship broken by the pilot's
// haul leaves its ordinary wreck (which sticks to the haul) instead of bursting
// into a shard ring. The ice still bursts: combat:shattered count 0, and the kill
// receipt still reads shattered so no warm explosion stacks over it. The same
// frozen ship broken by a thrown rock still shatters into shards (the contrast
// case is test/line-shatter-protection.test.mjs). Driven through the real TK
// freeze and the real collisionConsequences contact path.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import { SWARM_RANK_MIND_ID } from '../src/data/swarmRanks.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { CRYO_LOCK_STATUS_ID } from '../src/combat/cryoLock.js';
import { createCombatKernel } from '../src/combat/kernel.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { breakupConsumed } from '../src/systems/hullFracture.js';
import { core } from '../src/core/coreSystem.js';
import { readHaul } from '../src/combat/haulState.js';

const DT = 1 / 60;

function ship(id, x, z, mass = 16, radius = 12) {
  return { id, occupantGeneration: id, type: 'ship', alive: true, collides: true, pos: { x, z }, vel: { x: 0, z: 0 },
    rot: 0, angVel: 0, radius, mass, hull: 100, hullMax: 100, shield: 0, team: id === 1 ? 0 : 1, data: {},
    physicsBody: { schemaVersion: 1, dynamic: true, mass, radius, inertiaY: 40, shape: 'ball', useMeasuredSkin: false, material: 'ship', ccd: true } };
}

const R = (pressed, x, z) => ({ kind: 'right', pressed, x, z });
const L = (pressed, x, z) => ({ kind: 'left', pressed, x, z });
const repeat = (id, n) => Array.from({ length: n }, () => id);

function boot() {
  const state = createGameState(17);
  const player = ship(1, 0, 0, 100, 10);
  const victim = ship(2, 100, 100);
  // What a real round stamps on every body it sends in: it hunts the pilot.
  victim.data.ai = { spawnContext: 'encounter', forcePlayerTarget: true, huntPlayer: true };
  const all = [player, victim];
  state.playerId = 1; state.mode = 'flight'; state.tick = 1; state.simTime = 1;
  state.world.currentSectorId = 'sector-test';
  state.run = { kind: 'survival', ruleset: SWARM_RULESET, pilot: { nodes: repeat(SWARM_RANK_MIND_ID, 3), points: {}, level: 5 } };
  state.entities = new Map(all.map((e) => [e.id, e])); state.entityList = all;
  state.nextEntityId = 1000;
  state.entityIndex = { shipLike: all, ships: all, projectiles: [], wrecks: [] };
  primeCoreRows(state);
  state.input = { telekinesisEdges: [] };
  const bus = createBus();
  const helpers = {};
  Object.create(core).init({ state, bus, helpers });
  const kernel = createCombatKernel({ state, bus, helpers });
  const tk = Object.create(telekinesis);
  tk.init({ state, bus, helpers, registry: null, timeEffects: createTimeEffects(state) });
  tk.registry = { get: (id) => (id === 'combat' ? { kernel } : null) };
  const consequences = Object.create(collisionConsequences);
  consequences.init({ state, bus, helpers, registry: { get: (id) => (id === 'combat' ? { kernel } : null) } });
  const shattered = [];
  const killed = [];
  bus.on('combat:shattered', (p) => shattered.push(p));
  bus.on('entity:killed', (p) => killed.push(p));
  const step = (...edges) => {
    state.input.telekinesisEdges = edges; state.tick++; state.simTime += DT;
    primeCoreRows(state);
    tk.update(DT, state); kernel.prePhysics(DT);
  };
  const cleanup = () => {
    try { consequences.destroy(); } catch (_) {}
    tk.destroy?.();
    bus.clear();
  };
  return { state, bus, helpers, consequences, victim, player, step, shattered, killed, cleanup };
}

function freezeVictim(h) {
  h.step(R(true, 0, 0));
  h.step(R(true, 80, 80)); h.step(R(false, 150, 150)); // box catches the victim
  h.step(); h.step();
  h.step(L(true, 0, 0)); h.step(L(false, 100, 0)); // throw: cryo-locks the victim
  h.step(); h.step();
  const frozen = h.state.combat?.entities?.[String(2)]?.statuses?.[CRYO_LOCK_STATUS_ID];
  assert.ok(frozen, 'the TK throw left the victim frozen (live producer)');
}

test('a frozen ship broken by the swung haul leaves no shards, announces a count-0 shatter, and dies shattered', () => {
  const h = boot();
  try {
    freezeVictim(h);
    // A heavy crate on the Rope, swung fast into the frozen victim.
    const crate = h.helpers.spawnEntity({
      type: 'payload', pos: { x: h.victim.pos.x - 30, z: h.victim.pos.z }, vel: { x: 60, z: 0 },
      radius: 10, mass: 40, hull: 200, hullMax: 200, collides: true, data: { payloadType: 'freight' },
      physicsBody: { schemaVersion: 1, dynamic: true, mass: 40, radius: 10, shape: 'ball', useMeasuredSkin: false, material: 'payload', ccd: true },
    });
    h.state.player.tether = { active: true, targetId: crate.id };
    assert.ok(readHaul(h.state, crate), 'the crate reads as the held haul before the contact');
    const tick = h.state.tick;
    h.consequences._resolveContact(h.victim, crate, {
      pos: { x: h.victim.pos.x + 5, z: h.victim.pos.z }, normal: { x: 1, z: 0 },
      preSolveClosingSpeed: 60, tick, kind: 'contact',
      aId: h.victim.id, bId: crate.id,
    }, 4000, tick, { actorId: h.state.playerId, weaponId: null, tag: 'rope', appliedTick: tick }, false);

    assert.equal(h.victim.alive, false, 'the haul breaks the frozen victim');
    const kill = h.killed.find((p) => p.id === h.victim.id);
    assert.ok(kill, 'the haul kill receipt was emitted');
    assert.equal(kill.shattered, true, 'the kill reads shattered: ice only, no warm explosion');
    const shards = h.state.entityList.filter(
      (e) => e && e.type === 'wreck' && e.data && e.data.fracturePiece === 'shatter' && e.data.shatterOf === 2,
    );
    assert.equal(shards.length, 0, 'no shard ring: the ordinary wreck is left for the haul');
    assert.equal(breakupConsumed(h.victim), false, 'no breakup was consumed by a shard ring');
    assert.equal(h.shattered.length, 1, 'the ice burst is announced once');
    assert.equal(h.shattered[0].count, 0, 'count 0: burst without shard bodies');
    assert.deepEqual(h.shattered[0].pos, { x: h.victim.pos.x, z: h.victim.pos.z });
  } finally { h.cleanup(); }
});
