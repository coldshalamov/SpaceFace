// Collision tear-off (physical plating on hard sub-lethal hits): the rung below the lethal
// fracture. Drives the real _resolveContact -> receipt -> damage gate -> spawnCollisionTearOff
// chain with a stub combat kernel; asserts admission rules (severity, non-lethal, cooldown,
// cap) and the shard body contract (momentum inheritance, bounded mass, sector ownership).
// Deterministic: seeded state.rng only, no wall clock.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { core } from '../src/core/coreSystem.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { spawnCollisionTearOff } from '../src/systems/hullFracture.js';

function bootHarness(seed = 9017) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.tick = 500;
  state.world.currentSectorId = 'sector-test';
  const bus = createBus();
  const helpers = {};
  Object.create(core).init({ state, bus, helpers });
  return { state, bus, helpers };
}

function bootSystem(h, { hullBefore = 80 } = {}) {
  const applied = [];
  const consequences = Object.create(collisionConsequences);
  consequences.init({
    state: h.state,
    bus: h.bus,
    helpers: h.helpers,
    registry: {
      get: (id) => (id === 'combat' ? {
        kernel: {
          routeDamage(packet) {
            applied.push(packet);
            return { ok: true };
          },
        },
      } : null),
    },
  });
  return { consequences, applied };
}

function makeShip(h, { x = 0, z = 0, vx = 0, vz = 0, mass = 40, radius = 12 } = {}) {
  return h.helpers.spawnEntity({
    type: 'ship', team: 1,
    pos: { x, z }, vel: { x: vx, z: vz }, angVel: 0.1,
    radius, mass, hull: 80, hullMax: 100,
    data: { defId: 'ship_test' },
  });
}

// A hard contact: huge exchanged momentum and closing speed so the kernel authors debrisCount
// above the tear-off rung (18 at the top of the ladder).
const HARD_CONTACT = {
  pos: { x: 5, z: 0 }, normal: { x: 1, z: 0 },
  preSolveClosingSpeed: 60, tick: 500, kind: 'contact',
};

// R11 / 03 §5: a contact with no cause on either body is a bump and sheds nothing, so the hard hit
// here carries a cause (a gun kick that sent the rammer in), as every slam in play does.
const CAUSE = Object.freeze({ actorId: 'gunner', weaponId: 'wpn_concussion_cannon_m', tag: 'weapon_hit', appliedTick: 500 });
function hardHit(consequences, victim, rammer, { momentum = 40000, tick = 500 } = {}) {
  return consequences._resolveContact(victim, rammer, HARD_CONTACT, momentum, tick, { ...CAUSE, appliedTick: tick }, false);
}

function tearOffs(state) {
  return state.entityList.filter((e) => e && e.type === 'wreck' && e.data && e.data.collisionTearOff);
}

describe('collision tear-off', { concurrency: false }, () => {

  it('a hard damaging hit sheds a physical plating shard with inherited momentum', () => {
    const h = bootHarness();
    const { consequences, applied } = bootSystem(h);
    const victim = makeShip(h, { vx: 30, vz: -8 });
    const rammer = makeShip(h, { x: 100, mass: 60 });
    const before = h.state.entityList.length;
    try {
      hardHit(consequences, victim, rammer);
      // _resolveContact resolves both hulls: the rammer also takes damage and sheds its own
      // plating — filter to the victim's shards for the one-sided assertions.
      const shards = tearOffs(h.state).filter((s) => s.data.collisionTearOffOf === victim.id);
      assert.ok(applied.length > 0, 'the hit actually dealt damage');
      assert.equal(shards.length, 2, 'a max-severity slam sheds both authored shards');
      const shard = shards[0];
      // Momentum inheritance: shard velocity carries the victim's frame velocity plus a fling.
      assert.ok(Math.abs(shard.vel.x - 30) + Math.abs(shard.vel.z - -8) > 0.1,
        'shard velocity differs from the victim by the separation fling');
      assert.ok(shard.vel.x < 30 || Math.abs(shard.vel.z) < Math.abs(-8) + 45,
        'fling stays inside the bounded envelope');
      assert.ok(shard.collides === true && shard.physicsBody, 'shard is a real physics body');
      assert.equal(shard.data.collisionTearOffOf, victim.id);
      assert.equal(shard.data.homeSectorId, 'sector-test');
      assert.equal(shard.data.persistenceOwner, 'collisionConsequences');
      assert.ok(shard.mass > 0.3 && shard.mass < 40 * 0.05, 'shard mass is a bounded hull fraction');
      assert.equal(h.state.entityList.length, before + 4, 'both hulls shed two shards');
    } finally {
      consequences.destroy();
      h.bus.clear();
    }
  });

  it('a slammed work-site section keeps its weight, where any other wreck pays for its chip', () => {
    // The Ceres crew ties up only the plate of the written weight, and the save knows it by that too.
    for (const section of [true, false]) {
      const h = bootHarness();
      h.helpers.deferEntitySpawnJob = null; // the chip is minted now, not on a later tick
      const aftermath = Object.assign(Object.create(aftermathWrecks), h);
      const plate = h.helpers.spawnEntity({ type: 'wreck', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 64,
        mass: 1800, hull: 1000, hullMax: 1000, collides: true,
        physicsBody: { schemaVersion: 1, shape: 'ball', radius: 64, mass: 1800, inertiaY: 1800 * 2048, dynamic: true, ccd: false },
        data: section ? { worldSiteStructural: true } : {} });
      try {
        aftermath._shedImpactChips({ aId: plate.id, bId: null, dp: 1800 * 20, normal: { x: 1, z: 0 } });
        if (section) {
          assert.equal(tearOffs(h.state).length, 0, 'the section sheds nothing');
          assert.equal(plate.mass, 1800);
          assert.equal(plate.physicsBody.mass, 1800);
        } else {
          assert.equal(tearOffs(h.state).length, 1, 'the same slam takes one chip off any other wreck');
          assert.ok(plate.mass < 1800, 'and out of its weight');
        }
      } finally {
        h.bus.clear();
      }
    }
  });

  it('soft contacts and lethal hits shed nothing', () => {
    const h = bootHarness();
    const { consequences } = bootSystem(h);
    const victim = makeShip(h);
    const rammer = makeShip(h, { x: 100 });
    try {
      // Soft: momentum too low to cross the authored debris rung.
      hardHit(consequences, victim, rammer, { momentum: 20 });
      assert.equal(tearOffs(h.state).length, 0, 'a graze sheds no plating');
      // Lethal: damage kills the hull — the lethal fracture path owns the breakup.
      const dying = makeShip(h, { x: 50 });
      dying.alive = false;
      consequences._maybeTearOffPlating(dying, {
        debrisCount: 18, pos: { x: 0, z: 0 }, normal: { x: 1, z: 0 },
        exchangedMomentum: 40000, feelDeltaV: 60, deltaV: 40,
      }, { ok: true }, 500);
      assert.equal(tearOffs(h.state).length, 0, 'a kill sheds no tear-off (fracture owns it)');
      // No damage applied: a contact the kernel scored hard but the damage route rejected.
      const untouched = makeShip(h, { x: 60 });
      consequences._maybeTearOffPlating(untouched, {
        debrisCount: 18, pos: { x: 0, z: 0 }, normal: { x: 1, z: 0 },
        exchangedMomentum: 40000, feelDeltaV: 60, deltaV: 40,
      }, null, 500);
      assert.equal(tearOffs(h.state).length, 0, 'no applied damage, no plating');
    } finally {
      consequences.destroy();
      h.bus.clear();
    }
  });

  it('one lifetime breakup and the live cap bound shard growth', () => {
    const h = bootHarness();
    const { consequences } = bootSystem(h);
    const victim = makeShip(h);
    const rammer = makeShip(h, { x: 100 });
    const victimShards = () => tearOffs(h.state)
      .filter((s) => s.data.collisionTearOffOf === victim.id);
    try {
      hardHit(consequences, victim, rammer, { tick: 500 });
      assert.equal(victimShards().length, 2);
      hardHit(consequences, victim, rammer, { tick: 501 });
      assert.equal(victimShards().length, 2, 'cooldown suppresses the immediate repeat');
      hardHit(consequences, victim, rammer, { tick: 500 + 121 });
      assert.equal(victimShards().length, 2, 'a later slam cannot break the same hull again');
      // Fill the ship plating allowance through real impacts across native windows.
      for (let i = 0; i < 9; i++) {
        h.state.tick++;
        hardHit(consequences, makeShip(h, { x: 200 + i }), rammer, { tick: h.state.tick });
      }
      assert.equal(tearOffs(h.state).length, 20);
      const fresh = makeShip(h, { x: 400 });
      hardHit(consequences, fresh, rammer, { tick: 500 + 121 });
      assert.equal(
        tearOffs(h.state).filter((s) => s.data.collisionTearOffOf === fresh.id).length, 0,
        'live cap refuses new shards',
      );
      for (const shard of tearOffs(h.state)) h.helpers.removeEntity(shard.id, { immediate: true });
      h.bus.flush();
      h.state.tick = 800;
      hardHit(consequences, fresh, rammer, { tick: 800 });
      assert.equal(
        tearOffs(h.state).filter((s) => s.data.collisionTearOffOf === fresh.id).length, 2,
        'reaping reopens admission',
      );
    } finally {
      consequences.destroy();
      h.bus.clear();
    }
  });

  it('shard direction is deterministic for a seeded run', () => {
    const run = (seed) => {
      const h = bootHarness(seed);
      const spawned = spawnCollisionTearOff(
        { state: h.state, helpers: h.helpers, bus: h.bus },
        {
          victimId: 1, tick: 9, pos: { x: 3, z: -2 }, normal: { x: 0, z: 1 },
          vel: { x: 10, z: 4 }, angVel: 0.2, mass: 50, radius: 10,
          momentum: 30000, closingSpeed: 50, count: 2,
        },
      );
      return spawned.map((s) => [
        Number(s.vel.x.toFixed(6)), Number(s.vel.z.toFixed(6)),
        Number(s.mass.toFixed(6)), Number(s.radius.toFixed(6)),
      ]);
    };
    const a = run(4242);
    const b = run(4242);
    const c = run(4243);
    assert.deepEqual(a, b, 'same seed, same shards');
    assert.notDeepEqual(a, c, 'a different seed picks different seams');
    assert.equal(a.length, 2, 'count 2 authors two shards');
  });
});
