// Light cookoff: a packed death hops a neighbor, stays visible, and keeps the
// player's swarm-chain credit when the player authored the first kill.
import assert from 'node:assert/strict';
import test from 'node:test';

import { DART_DEF } from './helpers/detonatorPilot.mjs';
import { readPlayerAssistChain, recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { LIGHT_COOKOFF } from '../src/combat/lightCookoff.js';
import { THROW_CLASS_MAX_MASS } from '../src/data/survivalWaves.js';
import { impulseCharges } from '../src/systems/impulseCharges.js';

function hull(id, x, z, extras = {}) {
  return {
    id,
    type: 'ship',
    alive: true,
    mass: 16,
    pos: { x, z },
    vel: { x: 0, z: 0 },
    radius: 10,
    hull: 40,
    hullMax: 40,
    data: { runCohort: 'survival', shipClass: 'fighter', derived: { propulsion: { combatSpeed: 210 } } },
    ...extras,
  };
}

function harness({ killerId = 1, neighbor = true, gap = 18, primed = false, expired = false, dart = false,
  beforeKill = null } = {}) {
  const player = hull(1, 400, 0, { mass: 40, data: {} });
  const origin = hull(2, 0, 0);
  if (dart) origin.data.detonator = { ...DART_DEF.detonator };
  const pack = hull(3, gap, 0);
  const entityList = neighbor ? [player, origin, pack] : [player, origin];
  const events = [];
  const handlers = new Map();
  const bus = {
    emit(name, payload) {
      events.push({ name, payload });
      for (const fn of handlers.get(name) || []) fn(payload);
    },
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(fn);
      return () => {};
    },
  };
  const state = {
    mode: 'flight',
    tick: 0,
    simTime: 0,
    playerId: 1,
    run: { kind: 'survival', phase: 'combat' },
    entityList,
    entities: new Map(entityList.map((e) => [e.id, e])),
    input: { actions: {} },
    player: { cargo: { items: {}, capVolume: 0, usedVolume: 0, usedMass: 0 } },
  };
  const impulses = [];
  const damage = [];
  const system = Object.create(impulseCharges);
  system.init({
    state,
    bus,
    helpers: {
      combatPhysics: {
        applyImpulse(req) { impulses.push(req); return true; },
      },
      routeCombatDamage(req) { damage.push(req); return { ok: true }; },
    },
    registry: { get() { return null; } },
  });
  if (primed) assert.ok(system._prime(origin, state, { byId: killerId }));
  if (expired) { state.simTime = 1; state.tick = 60; }
  const kill = body => {
    body.alive = false;
    bus.emit('entity:killed', { id: body.id, killerId, pos: { ...body.pos } });
  };
  const step = () => {
    state.tick++;
    state.simTime = state.tick / 60;
    system.update(1 / 60, state);
  };
  beforeKill?.(origin, state);
  kill(origin);
  step();
  const blasts = () => events.filter(e => e.name === 'charge:detonated').map(e => e.payload);
  return { events, impulses, damage, origin, pack, kill, step, blasts, state, system, bus };
}

test('throw-class lights cook; capitals stay out of the hop', () => {
  assert.ok(LIGHT_COOKOFF.massAtMost >= Math.max(36, THROW_CLASS_MAX_MASS), 'a Corsair blows up');
  assert.ok(LIGHT_COOKOFF.massAtMost < 60, 'a Reaver does not');
});

test('a player kill hop credits the player and publishes a visible blast', () => {
  const h = harness({ killerId: 1 });
  assert.equal(h.damage.length, 1);
  assert.equal(h.damage[0].attackerId, 1);
  assert.equal(h.damage[0].targetId, 3);
  const carried = readPlayerAssistChain(h.pack, h.state);
  assert.equal(carried.hops, 1, 'the neighbour inherits a hop, not a fresh direct kill');
  assert.equal(carried.rootVerb, 'weapon_hit');
  assert.ok(h.impulses.length >= 1, 'the neighbor physically hops');
  assert.equal(h.impulses[0].entityId, 3);
  const blast = h.events.find((e) => e.name === 'charge:detonated');
  assert.ok(blast, 'cookoff is not an invisible event');
  assert.equal(blast.payload.trigger, 'light_cookoff');
  assert.equal(blast.payload.hostId, 2);
  assert.ok(blast.payload.hits.includes(3));
  assert.ok(h.events.some((e) => e.name === 'audio:cue' && e.payload.id === 'sfx_explosion_small'));
});

test('an unrooted NPC kill does not trigger a light cook-off (SWARM-TRUTH-1)', () => {
  const h = harness({ killerId: 99 });
  assert.equal(h.damage.length, 0, 'SWARM-TRUTH-1: light_cookoff only propagates from a player-rooted chain');
  assert.equal(h.events.filter((e) => e.name === 'charge:detonated').length, 0);
});

test('an isolated death does not fake a blast', () => {
  const h = harness({ killerId: 1, neighbor: false });
  assert.equal(h.damage.length, 0);
  assert.equal(h.events.filter((e) => e.name === 'charge:detonated').length, 0);
});


test('one primed drive shoves harder and passes on a diminishing link instead of stacking two blasts', () => {
  const plain = harness({ gap: 22 });
  const primed = harness({ gap: 22, primed: true });
  const close = (value, expected) => assert.ok(Math.abs(value - expected) < 0.001, `${value} vs ${expected}`);
  for (const [h, trigger, damage, impulse, radius] of [
    [plain, 'light_cookoff', 14, 950, 80],
    [primed, 'sympathetic', 8.4, 1120, 71.4],
  ]) {
    assert.deepEqual(h.blasts().map(b => b.trigger), [trigger]);
    close(h.blasts()[0].radius, radius);
    assert.equal(h.impulses.length, 1);
    assert.equal(h.damage.length, 1);
    assert.equal(h.damage[0].attackerId, h.state.playerId);
    const hits = Object.values(h.damage[0].packet.channels).reduce((sum, n) => sum + n, 0);
    close(hits, damage * (1 - 22 / radius));
    close(h.impulses[0].impulse.x, impulse * (1 - 22 / radius));
    assert.equal(h.system.isPrimed(h.pack, h.state), h === primed);
  }
  assert.ok(primed.impulses[0].impulse.x > plain.impulses[0].impulse.x);
  primed.kill(primed.pack);
  primed.step();
  assert.deepEqual(primed.events.filter(e => e.name === 'chain:detonated').map(e => e.payload.link), [1, 2]);
  assert.equal(harness({ gap: 76, primed: true }).damage.length, 0);
  assert.equal(harness({ gap: 76 }).damage.length, 1);
  assert.deepEqual(harness({ primed: true, expired: true }).blasts().map(p => p.trigger), ['light_cookoff']);
});

test('a primed Dart fires its own fuse once, and a recycled id never inherits the old death', () => {
  const dart = harness({ dart: true, primed: true });
  assert.deepEqual(dart.blasts().map(b => b.trigger), ['detonator_dart']);
  const h = harness({ primed: true });
  h.kill(h.origin);
  h.step();
  assert.equal(h.blasts().length, 1, 'a repeated kill cannot fire the now-unprimed drive');
  const next = hull(h.origin.id, -4, 2);
  h.state.entities.set(next.id, next);
  h.state.entityList[1] = next;
  h.bus.emit('entity:killed', { id: next.id, killerId: 1 });
  h.step();
  assert.equal(h.blasts().length, 1, 'a stale death cannot spend the live occupant');
  h.kill(next);
  h.step();
  assert.deepEqual(h.blasts().map(b => b.trigger), ['sympathetic', 'light_cookoff']);
});

test('a later deliberate weapon impact takes ownership from an earlier Shove', () => {
  const h = harness({ dart: true, beforeKill(dart, state) {
    recordImpulseProvenance(dart, { actorId: 1, tag: 'field_repulsor', appliedTick: 0, magnitude: 820 });
    assert.equal(readPlayerAssistChain(dart, state).rootVerb, 'power_field');
    state.tick = 12;
    state.simTime = 0.2;
    recordImpulseProvenance(dart, { actorId: 1, tag: 'weapon_hit', weaponId: 'wpn_pulse_laser_s',
      appliedTick: state.tick, magnitude: 20 });
  } });
  const blast = h.damage.find(p => p.origin.chargeId === 'detonator_dart' && p.targetId === h.pack.id);
  assert.equal(blast.origin.rootVerb, 'weapon_hit');
});
