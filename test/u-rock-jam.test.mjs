// fh2-u-rock-jam — THE ROCK JAM. An early Belt job: a four-ship Reach picket sits behind a jam
// of twenty-two loose rocks. The jam is ammunition — plough it through them, throw it, or shoot
// the picket down; no power (and specifically not the Plow) is required to finish it. Bodies move
// only through the real physics authority (bootRealPath), driven here by contact kicks exactly as
// the wedge situation test drives its ore pods.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bootRealPath } from '../scripts/lib/bench/realPath.mjs';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { encounterDirector } from '../src/systems/encounterDirector.js';
import { lootShards } from '../src/systems/lootShards.js';
import { combat } from '../src/systems/combat.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { ENCOUNTERS } from '../src/data/encounters.js';
import { isAttachable } from '../src/systems/tetherGameplay.js';
import { ROCK_JAM } from '../src/data/encounters/8300-the-rock-jam.js';

const SEED = 4242;
const SECTOR = 'sector_ceres_belt';
const ANCHOR = Object.freeze({ x: 7000, z: -6000 });
const SHAPE = 'the_rock_jam';

async function boot() {
  const host = await bootRealPath({
    seed: SEED,
    systems: [spawnBudget, encounterDirector, lootShards, 'collisionConsequences', 'physics', combat],
    hulls: [{ hullId: 'ship_kestrel', pos: { x: ANCHOR.x + 150, z: ANCHOR.z + 150 }, isPlayer: true, factionId: 'faction_free' }],
  });
  const { state, bus } = host;
  state.world.currentSectorId = SECTOR;
  const events = [];
  for (const name of ['encounter:resolved', 'economy:grantCredits']) {
    bus.on(name, (p) => events.push({ name, p: { ...p } }));
  }
  const director = host.runtime.getSystem('encounterDirector');
  const res = director.requestAuthoredEncounter({
    shapeId: SHAPE, encounterId: 'test_rock_jam', sectorId: SECTOR, anchor: { ...ANCHOR },
    zoneType: 'mining_belt', zoneRadius: 600, force: true,
  });
  assert.equal(res.ok, true, JSON.stringify(res));
  const live = Object.values(state.encounterDirector.live).find((l) => l.shapeId === SHAPE);
  assert.ok(live, 'live encounter record exists');
  const jam = live.data.rockJam;
  host.step(4);
  const ent = (id) => state.entities.get(id);
  host.assertBodies([...jam.rockIds, ...jam.picketIds].map(ent), 'rock jam bodies');
  return { host, state, director, live, jam, events, ent };
}

const outcomes = (h) => h.events.filter((e) => e.name === 'encounter:resolved').map((e) => e.p.outcome);
const grants = (h) => h.events.filter((e) => e.name === 'economy:grantCredits').map((e) => e.p);
// A launch exactly as the Plow stamps it (src/systems/plow.js launchPlow): the physics impulse
// plus the player's kick provenance and energised window, which is what makes the collision lethal.
function launch(h, e, dir, speed) {
  const player = h.ent(h.state.playerId);
  const impulse = { x: dir.x * e.mass * speed, y: 0, z: dir.z * e.mass * speed };
  queuePhysicsImpulse(e, impulse, { provenance: 'plow_launch', tick: h.state.tick });
  recordImpulseProvenance(e, {
    tag: 'plow_launch', actorId: player.id, appliedTick: h.state.tick | 0,
    magnitude: Math.hypot(impulse.x, impulse.z), by: player.id, at: h.state.simTime, impulse, kickHops: 0,
  });
  e.data = e.data || {};
  e.data.energisedUntil = h.state.simTime + 3;
  e.data.energisedBy = player.id;
}

test('the rock jam is registered for the ordinary Belt route', () => {
  const enc = ENCOUNTERS[SHAPE];
  assert.ok(enc, 'registered through the generated index');
  assert.deepEqual([...enc.zoneTypes], ['mining_belt']);
  assert.deepEqual([...enc.gates.sectorIds], ['sector_ceres_belt']);
  assert.equal(enc.script, 'selfRegistered');
});

test('ordinary director roll: the planner books it at the Belt on mining_belt zones', async () => {
  const { planEncounters } = await import('../src/systems/encounterDirector.js');
  const { zonesForSector } = await import('../src/data/sectorZones.js');
  const enc = ENCOUNTERS[SHAPE];
  const zones = zonesForSector(SECTOR);
  const byId = new Map(zones.map((z) => [z.id, z]));
  let booked = null;
  for (let day = 0; day < 365 && !booked; day++) {
    booked = planEncounters(4242, SECTOR, day, zones).find((item) => item.shapeId === SHAPE) || null;
  }
  assert.ok(booked, 'planner never books the rock jam at the Belt in 365 days');
  const zone = byId.get(booked.zoneId);
  assert.ok(zone && enc.zoneTypes.includes(zone.type), `booked on ${booked.zoneId}, a ${zone && zone.type} zone`);
});

test('one look: a jam of twenty-two loose rocks with the picket behind it', async () => {
  const h = await boot();
  try {
    assert.equal(h.jam.rockIds.length, ROCK_JAM.rocks);
    assert.equal(h.jam.picketIds.length, ROCK_JAM.picketShips);
    const along = (e) => (e.pos.x - h.jam.center.x) * h.jam.u.x + (e.pos.z - h.jam.center.z) * h.jam.u.z;
    for (const id of h.jam.rockIds) {
      const rock = h.ent(id);
      assert.equal(rock.type, 'asteroid');
      assert.ok(Math.abs(along(rock)) < 60, 'every rock starts in the jam');
      assert.ok(isAttachable(rock, h.state.playerId, h.state), 'the Massline can take each rock');
      assert.ok(rock.mass <= 2500, 'every rock is inside the Plow mass budget');
    }
    for (const id of h.jam.picketIds) {
      const ship = h.ent(id);
      assert.ok(ship && ship.alive !== false, 'picket hull alive');
      assert.ok(along(ship) > ROCK_JAM.picketBehindWu - 80, 'the picket sits behind the jam');
      assert.equal(ship.data.ai.encounterRole, 'picket');
    }
    h.host.step(120);
    assert.deepEqual(outcomes(h), [], 'nothing resolves on its own');
  } finally { h.host.dispose(); }
});

test('ploughing the jam through the picket clears it — no Plow power needed', async () => {
  const h = await boot();
  try {
    // Send the loose rocks into the picket hulls through the ordinary physics authority.
    // No fields/plow system is booted: the encounter finishes on mass and guns alike.
    // Track the hull objects themselves: dead ids recycle into loot, so an id lookup after
    // the kill can name a crate wearing a dead picket's number.
    const picketRefs = h.jam.picketIds.map(h.ent);
    h.host.step(90); // let the jam settle before the first throw
    for (let round = 0; round < 10 && outcomes(h).length === 0; round++) {
      const picket = picketRefs.filter((e) => e && e.alive !== false);
      if (!picket.length) break;
      for (const id of h.jam.rockIds) {
        const rock = h.ent(id);
        if (!rock || rock.alive === false) continue;
        const target = picket.reduce((best, s) => {
          const d = Math.hypot(s.pos.x - rock.pos.x, s.pos.z - rock.pos.z);
          return !best || d < best.d ? { s, d } : best;
        }, null).s;
        const dx = target.pos.x - rock.pos.x, dz = target.pos.z - rock.pos.z;
        const len = Math.hypot(dx, dz) || 1;
        launch(h, rock, { x: dx / len, z: dz / len }, 260);
      }
      h.host.step(10 * 60, { after: () => outcomes(h).length === 0 });
    }
    assert.deepEqual(outcomes(h), ['cleared']);
    // Recovery pays per hull, independently of the once-only encounter reward.
    const payouts = grants(h);
    assert.deepEqual(payouts.filter(p => p.reason !== 'kill:recovery'),
      [{ amount: ROCK_JAM.pay, reason: 'the_rock_jam:cleared' }]);
    const recoveries = payouts.filter(p => p.reason === 'kill:recovery');
    assert.ok(recoveries.length > 0 && recoveries.every(p => p.amount > 0 && h.jam.picketIds.includes(p.killReward.victimId)));
    assert.equal(new Set(recoveries.map(p => p.killReward.victimId)).size, recoveries.length);
    for (const ship of picketRefs) {
      assert.equal(ship.alive, false, 'every picket hull is down');
    }
  } finally { h.host.dispose(); }
});
