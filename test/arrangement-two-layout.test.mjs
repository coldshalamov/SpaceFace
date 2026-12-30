// Arrangement 2: a belt's rocks clear the places in it, its big rocks are its own, and working one
// belt leaves the others alone. Saves made under arrangement 1 keep the layout they were made with.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { asteroidColliderRadius } from '../src/data/asteroidColliders.js';
import { ROCK_LADDER_MIN_PER_TIER, rockTierForRadius } from '../src/data/rockSubstances.js';
import { ARRANGEMENT_VERSION, readArrangementVersion } from '../src/data/sectorCompositions.js';
import { SECTORS } from '../src/data/sectors.js';
import { fieldDepletion } from '../src/systems/fieldDepletion.js';
import { mining } from '../src/systems/mining.js';
import { world } from '../src/systems/world.js';
import { captureResourceBodyRecord, ensureResourceBodies, upsertResourceBody } from '../src/world/resourceBodyRecords.js';

const CERES = 'sector_ceres_belt';
const home = (e) => e.homeSectorId || e.data?.homeSectorId;
const slotOf = (rock) => `${rock.data.fieldId}|${rock.data.asteroidSlotId}`;

/** Fly a fresh pilot into a sector and read back what stands there. */
function visit(sectorId, { seed = 4242, version, worked = null, prepare } = {}) {
  const sim = createSimulation({ seed, systems: [mining, fieldDepletion, world] });
  const { state } = sim;
  state.mode = 'flight';
  if (version != null) state.world.arrangementVersion = version;
  state.playerId = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, hull: 140, hullMax: 140, radius: 6 }).id;
  const system = sim.registry.get('world');
  if (worked) {
    sim.registry.get('fieldDepletion').deserialize({ fields: Object.fromEntries(
      Object.entries(worked).map(([id, depletion]) => [id, { sectorId, depletion }])) });
  }
  prepare?.(state);
  system.enterSector(sectorId);
  const here = (rows) => (rows || []).filter((e) => e.alive !== false && home(e) === sectorId);
  const rocks = [...here(state.world.asteroidField?.rocks), ...here(state.entityList).filter((e) => e.type === 'asteroid')]
    .filter((r) => r.data.asteroidSlotId != null);
  const places = [...here(state.entityList), ...here(state.world.dressing?.rows)]
    .filter((e) => e.type === 'station' || (e.collides && String(e.data?.placeId).startsWith('place_landmark_')));
  sim.dispose();
  return { state, rocks, places };
}

const seats = (rocks, keep = () => true) => Object.fromEntries(rocks.filter(keep)
  .map((r) => [slotOf(r), [r.pos.x, r.pos.z, r.radius, r.data.yieldU]]).sort());

test('no belt rock stands inside a station, gate, landmark or another belt rock', () => {
  for (const seed of [4242, 7, 991]) {
    for (const sector of SECTORS) {
      const { rocks, places } = visit(sector.id, { seed });
      const bodies = rocks.map((r) => ({ name: slotOf(r), pos: r.pos, radius: asteroidColliderRadius(r.data.typeId, r.radius) }));
      const solids = places.map((p) => ({ name: p.data.stationId || p.data.placeId || p.data.name, pos: p.pos, radius: p.radius }));
      if ((sector.stations || []).length) assert.ok(solids.length, sector.id);
      bodies.forEach((rock, i) => {
        for (const other of [...solids, ...bodies.slice(i + 1)]) {
          const depth = rock.radius + other.radius - Math.hypot(rock.pos.x - other.pos.x, rock.pos.z - other.pos.z);
          assert.ok(depth <= 1, `${seed} ${sector.id}: ${rock.name} is ${depth.toFixed(1)} WU into ${other.name}`);
        }
      });
    }
  }
});

test('every belt has rocks of every size, with the biggest in places of its own', () => {
  const layouts = new Map();
  let belts = 0;
  for (const seed of [4242, 7]) {
    for (const sector of SECTORS) {
      const { state, rocks } = visit(sector.id, { seed });
      for (const field of sector.fields || []) {
        if (field.count === 0 || sector.interiorHost) continue;
        const mine = rocks.filter((r) => r.data.fieldId === field.id);
        const big = mine.filter((r) => rockTierForRadius(r.radius) === 4);
        assert.ok(big.length >= ROCK_LADDER_MIN_PER_TIER, field.id);
        for (const tier of [0, 2, 3]) {
          assert.ok(mine.filter((r) => rockTierForRadius(r.radius) === tier).length > 0, `${field.id} step ${tier}`);
        }
        const { center } = state.world.activeSector.fields.find((f) => f.id === field.id);
        const bearings = big.map((r) => Math.round(Math.atan2(r.pos.z - center.z, r.pos.x - center.x) * 180 / Math.PI));
        const key = bearings.join(',');
        assert.ok(!layouts.has(key), `${seed} ${field.id} repeats ${layouts.get(key)}: ${key}`);
        layouts.set(key, `${seed} ${field.id}`);
        belts++;
      }
    }
  }
  assert.ok(belts > 80);
});

test('a worked belt loses exactly the rocks that were mined, and nothing else goes or moves', () => {
  for (const [sectorId, fieldId] of [[CERES, 'f_ceres_1'], ['sector_orcus_shadow', 'f_orcus_1'], ['sector_helios_prime', 'f_helios_starter']]) {
    const fresh = visit(sectorId);
    const mined = fresh.rocks.filter((r) => r.data.fieldId === fieldId && /^[1-9]$/.test(r.data.asteroidSlotId)).slice(0, 4);
    assert.equal(mined.length, 4, sectorId);
    const gone = new Set(mined.map(slotOf));
    const worked = visit(sectorId, { worked: { [fieldId]: 0.6 }, prepare: (state) => {
      const bag = ensureResourceBodies(state.world);
      for (const rock of mined) {
        upsertResourceBody(bag, captureResourceBodyRecord({ ...rock, alive: false,
          data: { ...rock.data, oreHP: 0, respawnAt: 1, depletedAtT: 0, lastMinedT: 0 } }, { simTime: 0, seed: state.meta.seed }));
      }
    } });
    assert.deepEqual(new Set(worked.rocks.filter((r) => r.data.spentCore).map(slotOf)), gone, 'only the mined rocks are spent cores');
    const rest = (r) => !gone.has(slotOf(r));
    assert.deepEqual(seats(worked.rocks, rest), seats(fresh.rocks, rest), sectorId);
  }
});

test('a rock hauled into another belt stays there and moves none of its rocks', () => {
  const fresh = visit(CERES);
  const hauled = fresh.rocks.find((r) => r.data.fieldId === 'f_ceres_1' && r.data.asteroidSlotId === '20');
  const beside = fresh.rocks.find((r) => r.data.fieldId === 'f_ceres_2' && r.data.asteroidSlotId === '10');
  const back = visit(CERES, { prepare: (state) => {
    const parked = { ...hauled, pos: { x: beside.pos.x + beside.radius + hauled.radius + 4, z: beside.pos.z },
      data: { ...hauled.data, displaced: true, playerModified: true } };
    const rec = captureResourceBodyRecord(parked, { simTime: 0, seed: state.meta.seed });
    upsertResourceBody(ensureResourceBodies(state.world), rec);
  } });
  const rock = back.rocks.find((r) => slotOf(r) === slotOf(hauled));
  assert.ok(Math.hypot(rock.pos.x - beside.pos.x, rock.pos.z - beside.pos.z) < 60, 'it is where the pilot left it');
  const rest = (r) => slotOf(r) !== slotOf(hauled);
  assert.deepEqual(seats(back.rocks, rest), seats(fresh.rocks, rest));
});

test('a save from before keeps its own layout, worked belts included', () => {
  const at = (visited, slot) => { const r = visited.rocks.find((row) => slotOf(row) === slot); return [r.pos.x, r.pos.z].map((n) => +n.toFixed(3)); };
  const old = visit(CERES, { version: 1 });
  assert.deepEqual(at(old, 'f_ceres_1|boulder:ladder_f_ceres_1_4_2'), [-12219.042, 7223.95]);
  assert.deepEqual(at(old, 'f_ceres_2|7'), [-12766.115, 8170.716]);
  assert.deepEqual(at(old, 'f_ceres_3|12'), [-11314.783, 9271.993]);
  const oldWorked = visit(CERES, { version: 1, worked: { f_ceres_1: 0.3 } });
  assert.deepEqual(at(oldWorked, 'f_ceres_1|boulder:ladder_f_ceres_1_4_2'), [-12167.46, 7260.399]);
  assert.deepEqual(at(oldWorked, 'f_ceres_2|7'), [-12698.86, 8283.4]);
  assert.deepEqual(at(oldWorked, 'f_ceres_3|12'), [-11262.085, 9318.449]);
});

test('the layout version survives a save, and an unknown one is refused', () => {
  const sim = createSimulation({ seed: 4242, systems: [mining, world] });
  const system = sim.registry.get('world');
  assert.equal(sim.state.world.arrangementVersion, ARRANGEMENT_VERSION);
  for (const version of [0, 1, 2]) {
    system.deserialize({ ...system.serialize(), arrangementVersion: version });
    assert.equal(system.serialize().arrangementVersion, version);
  }
  const { arrangementVersion, ...older } = system.serialize();
  system.deserialize(older);
  assert.equal(sim.state.world.arrangementVersion, 0, 'a save with no version is the raw scatter');
  for (const bad of [3, -1, 1.5, '1']) assert.throws(() => readArrangementVersion(bad), RangeError);
  sim.dispose();
});
