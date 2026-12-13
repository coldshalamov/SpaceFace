import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { save } from '../src/save/saveSystem.js';
import { runSession } from '../src/systems/runSession.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { createStatusService } from '../src/combat/statuses.js';
import { readAssistChain, stampAssistChain } from '../src/combat/impulseKernel.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { rateRelease, tetherGameplay } from '../src/systems/tetherGameplay.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { SpatialHash } from '../src/core/spatialHash.js';
import { COMBAT_FLAGS } from '../src/data/featureFlags.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';

function body(id, x, type = 'ship') {
  return { id, occupantGeneration: id, type, alive: true, collides: true, team: id === 1 ? 0 : 1,
    pos: { x, z: 0 }, vel: { x: 100, z: 0 }, radius: 10, mass: 20, hull: 1000, hullMax: 1000, data: {},
    physicsBody: { schemaVersion: 1, dynamic: true, mass: 20, radius: 10, inertiaY: 40, shape: 'ball', material: 'ship', ccd: true } };
}
function fixture() {
  COMBAT_FLAGS.weaponImpulseConsequences = true;
  const state = createGameState(17), bus = createBus();
  const bodies = [body(1, -200), body(2, 0, 'asteroid'), body(3, 20), body(4, 60)];
  state.playerId = 1; state.mode = 'flight'; state.tick = 10; state.simTime = 10 / 60;
  state.run = { ruleset: 'swarm', pilot: { nodes: ['gunner_flame', 'gunner_flame', 'bruiser_knockback'] } };
  state.entities = new Map(bodies.map(e => [e.id, e])); state.entityList = bodies;
  state.spatialHash = new SpatialHash(32); state.spatialHash.rebuild(bodies); primeCoreRows(state);
  ensureCombatState(state);
  const catalog = createCombatCatalog(), statuses = createStatusService({ state, catalog, bus });
  const kernel = { catalog, statuses, routeDamage: () => ({ ok: true }) };
  const registry = { get: n => n === 'combat' ? { kernel } : null };
  const line = Object.create(tetherGameplay); line.init({ state, bus, registry, helpers: {} });
  const collision = Object.create(collisionConsequences); collision.init({ state, bus, registry, helpers: {} });
  return { state, bus, bodies, line, collision, statuses, registry };
}
function release(h) { h.bus.emit('tether:releaseRated', { targetId: 2, deliberate: true }); }
test('a snag, a ripped line and a recycled target cannot steal the previous throw', () => {
  const { bodies, state, bus } = fixture();
  const rock = bodies[1];
  rock.data.lastThrowerId = 99;
  const rated = opts => bus.emit('tether:releaseRated', rateRelease(state, rock.id, opts));
  bus.emit('tether:latched', { targetId: rock.id });
  rated({ breakReason: 'strain', deliberate: false });
  rated({ targetGeneration: 9999, deliberate: true });
  assert.equal(rock.data.lastThrowerId, 99);
  assert.equal(rock.carry, undefined);
  rated({ deliberate: true });
  const previous = rock.carry;
  assert.equal(rock.data.lastThrowerId, state.playerId);
  assert.equal(previous.flame, 2);
  rated({ deliberate: true });
  assert.notEqual(rock.carry, previous);
});

function advance(h, tick) {
  h.state.tick = tick; h.state.simTime = tick / 60;
  h.collision.update(1 / 60, h.state);
  for (const e of h.bodies) {
    const rt = h.state.combat.entities[e.id];
    if (rt) h.statuses.advance(e, rt, () => ({ ok: true }));
  }
}

test('rope release snapshots ranks; impact lights a wasp and the fire spreads to its neighbour', () => {
  const h = fixture(); release(h);
  assert.deepEqual(h.bodies[1].carry, { flame: 2, knock: 1, pierce: 0, bounce: 0, expiresTick: 250 });
  const impulses = []; h.bus.on('combat:hitstunImpulse', p => impulses.push(p));
  h.bus.emit('physics:impact', { aId: 2, bId: 3, tick: 10, impulse: 2000, dp: 2000,
    pos: { x: 10, z: 0 }, normal: { x: 1, z: 0 }, preSolveClosingSpeed: 100, causalActorId: 1, consequenceKernelVersion: 1 });
  h.bus.flush();
  const hit = impulses.find(p => p.victimId === 3 && p.attackerId === 2);
  assert.ok(hit && hit.deltaV > 0, 'the contact publishes knockback');
  assert.ok(consumePhysicsCommand(h.bodies[2])?.impulses?.length, 'extra knock queues a physical shove');
  for (let tick = 11; tick <= 24; tick++) advance(h, tick);
  assert.ok(h.state.combat.entities[3]?.statuses?.status_burning, 'first wasp burns');
  assert.ok(h.state.combat.entities[4]?.statuses?.status_burning, 'contact spreads the burn');
});

test('carry expires at four seconds or when a thrown body slows', () => {
  const h = fixture(); release(h);
  advance(h, 249); assert.ok(h.bodies[1].carry);
  advance(h, 250); assert.equal(h.bodies[1].carry, undefined);
  release(h); h.bodies[1].vel.x = 0; advance(h, 251);
  assert.equal(h.bodies[1].carry, undefined);
});

function cast(h) {
  h.state.input = { telekinesisEdges: [] };
  const tk = Object.create(telekinesis);
  tk.init({ state: h.state, bus: h.bus, registry: h.registry, helpers: {}, timeEffects: createTimeEffects(h.state) });
  const step = (...edges) => { h.state.tick++; h.state.simTime = h.state.tick / 60; h.state.input.telekinesisEdges = edges; tk.update(1 / 60, h.state); };
  step({ kind: 'right', pressed: true, x: -30, z: -30 });
  step({ kind: 'right', pressed: false, x: 30, z: 30 });
  step({ kind: 'left', pressed: true, x: 0, z: 0 });
  step({ kind: 'left', pressed: false, x: 100, z: 0 });
}

test('telekinesis cast stamps caught bodies at release', () => {
  const h = fixture();
  cast(h);
  assert.equal(h.bodies[1].carry?.flame, 2);
  assert.equal(h.bodies[1].carry?.expiresTick, h.state.tick + 240);
});

function adventure() {
  const h = fixture();
  const old = readFileSync(new URL('./fixtures/saves/adventure-rig-v29.json', import.meta.url), 'utf8');
  const prepared = save._prepareEnvelopeString(old);
  assert.ok(prepared.ok, prepared.reason);
  h.state.run = null;
  h.state.player = prepared.data.player;
  h.bodies[0].data.fittings = h.state.player.ownedShips[0].fittings;
  const session = Object.create(runSession);
  session.init({ state: h.state, bus: h.bus });
  h.bus.emit('pilot:xpEarned', { xp: 1000 });
  assert.equal(session.takeAdventureNode('conjurer_telekinesis'), true);
  session.destroy();
  return h;
}

test('Adventure rigs and migrated pilot skills travel with both kinds of throw and stay out of a fresh draft', () => {
  for (const launch of [release, cast]) {
    const h = adventure();
    launch(h);
    assert.deepEqual(h.bodies[1].carry, { flame: 1, knock: 1, pierce: 1, bounce: 2, expiresTick: h.state.tick + 240 });
    h.bodies[0].data.fittings = [];
    assert.equal(h.bodies[1].carry.flame, 1, 'the launched body keeps its flame');
    release(h);
    assert.deepEqual(h.bodies[1].carry, { flame: 0, knock: 1, pierce: 0, bounce: 1, expiresTick: h.state.tick + 240 });
    h.state.run = { kind: 'survival', phase: 'active', pilot: { nodes: [] } };
    release(h);
    assert.deepEqual(h.bodies[1].carry, { flame: 0, knock: 0, pierce: 0, bounce: 0, expiresTick: h.state.tick + 240 });
  }
});

test('an Adventure rock released from an incendiary rig ignites the ship it hits', () => {
  const h = adventure();
  release(h);
  h.bus.emit('physics:impact', { aId: 2, bId: 3, tick: 10, impulse: 2000, dp: 2000,
    pos: { x: 10, z: 0 }, normal: { x: 1, z: 0 }, preSolveClosingSpeed: 100, causalActorId: 1, consequenceKernelVersion: 1 });
  h.bus.flush();
  for (let tick = 11; tick <= 24; tick++) advance(h, tick);
  assert.ok(h.state.combat.entities[3]?.statuses?.status_burning);
});

test('a launched burning hull relays the same deadline without relighting stationary contacts', () => {
  const h = fixture(), { state, bodies, bus } = h;
  state.run.pilot.nodes = ['gunner_flame']; // rank one has no passive spread
  const [, rock, hull, last] = bodies;
  release(h);
  stampAssistChain(rock, { rootActorId: state.playerId, rootVerb: 'tether_throw', startedTick: state.tick, hops: 0 });
  const hit = (a, b, closing) => {
    bus.emit('physics:impact', { aId: a.id, bId: b.id, tick: state.tick,
      impulse: 2000, dp: 2000, pos: { x: b.pos.x - 10, z: 0 }, normal: { x: 1, z: 0 },
      preSolveClosingSpeed: closing, causalActorId: a.id, consequenceKernelVersion: 1 });
    bus.flush();
  };
  hit(rock, hull, 100);
  advance(h, 11);
  assert.equal(readAssistChain(hull, state)?.hops, 1);
  const burn = state.combat.entities[hull.id].statuses.status_burning;
  assert.ok(burn);
  advance(h, 20);
  hit(hull, last, 100);
  advance(h, 21);
  const next = state.combat.entities[last.id]?.statuses.status_burning;
  assert.equal(next?.expiresTick, burn.expiresTick);
  assert.equal(next.attackerId, state.playerId);
  const expiry = next.expiresTick;
  advance(h, 31);
  hit(hull, last, 0);
  advance(h, 32);
  assert.equal(next.expiresTick, expiry);
  assert.equal(next.stacks, 1);
});
