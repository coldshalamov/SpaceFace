// R13-2 — round one's ammo stands between the pilot and the gatehouse door.
//
// Round one says "Rope it and throw it", but the four court pebbles used to be 8-9 WU dots on the
// far side of the start from the Wasps. Now six pebbles (12-13 WU) are laid out: five flank the
// start-to-door lane without sitting in it, one stays on the far side. Pure layout data plus the
// live admission path; no game boot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isThrowableRock } from '../src/systems/masslineThrow.js';
import { modelTruthRow } from '../src/data/modelTruth.js';
import { placeDrawScaleFromRow } from '../src/data/modelTruthMounts.js';
import { declaredPlaceTargetRadius } from '../src/render/authoredAdmissionPolicy.js';
import { resolvePlaceDrawScale } from '../src/render/partsLibrary.js';
import {
  FOUNDRY_GATEHOUSE, FOUNDRY_GATE_FACE_X, FOUNDRY_HALL_START, foundryHallFieldSpot, planFoundryHall,
} from '../src/data/foundryHall.js';
import { asteroidColliderRadius } from '../src/data/asteroidColliders.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { SHIPS } from '../src/data/ships.js';
import { swarmArenaDebrisLayout, swarmArenaTierForRun } from '../src/data/swarmArenaLadder.js';
import { swarmFloorKeepClear } from '../src/data/swarmFloor.js';
import { planFoundryRockStockpiles } from '../src/data/foundryArenaPlan.js';
import { planSwarmOpeningTerrain, swarmOpeningTerrainStage } from '../src/data/swarmOpeningTerrain.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { rockSizeClassForRadius, swarmArena, swarmDebrisLiveMassT } from '../src/systems/swarmArena.js';

const AT = { x: 720, z: -980 };

const local = (hall, spot) => ({ x: spot.x - hall.at.x, z: spot.z - hall.at.z, r: spot.radiusWu });

/** Edge-to-edge gap between a disc and an axis-aligned box (hall-local). */
function boxGap(spot, box) {
  const dx = Math.max(Math.abs(spot.x - box.x) - box.hx, 0);
  const dz = Math.max(Math.abs(spot.z - box.z) - box.hz, 0);
  return Math.hypot(dx, dz) - spot.r;
}

test('round one: six pebbles (not the old four 8-9 WU dots) flank the start-to-door lane, clear of the start solids', () => {
  const hall = planFoundryHall({ at: AT });
  const spots = hall.openingRocks.map(spot => local(hall, spot));
  assert.deepEqual(spots.map(({ x, z, r }) => [x, z, r]), [
    [-30, 175, 13], [-215, 165, 12], [-60, 345, 12], [-110, 365, 13], [-200, 360, 12], [90, 175, 12],
  ]);
  const g = FOUNDRY_GATEHOUSE;
  // The lane the gatehouse pack pours down: from the door face to the start, door-wide.
  const lane = { x0: FOUNDRY_GATE_FACE_X, x1: FOUNDRY_HALL_START.x, z0: g.z - g.doorHalfWidth, z1: g.z + g.doorHalfWidth };
  const named = [
    { id: 'foundry_start_ingots_5', x: -110, z: 150, hx: 30, hz: 24 },
    { id: 'foundry_start_press', x: 0, z: 430, hx: 62, hz: 38 },
    { id: 'gatehouse', x: g.x, z: g.z, hx: g.hx, hz: g.hz },
  ];
  for (const spot of spots) {
    assert.equal(rockSizeClassForRadius(spot.r), 'pebble', `${spot.x},${spot.z} keeps the pebble mass band`);
    const inLane = spot.x + spot.r > lane.x0 && spot.x - spot.r < lane.x1
      && spot.z + spot.r > lane.z0 && spot.z - spot.r < lane.z1;
    assert.equal(inLane, false, `${spot.x},${spot.z} sits in the door lane, where the pack would plough it`);
    for (const box of named) {
      const gap = boxGap(spot, box);
      assert.ok(gap >= 25, `${spot.x},${spot.z} is ${gap.toFixed(1)} WU from ${box.id} (needs 25)`);
    }
  }
  // Five of the six are round the lane (west of the start), one on the far side.
  assert.equal(spots.filter(spot => spot.x < FOUNDRY_HALL_START.x).length, 5);
  for (const spot of hall.openingRocks) {
    const radius = asteroidColliderRadius('ast_common_rock', spot.radiusWu);
    assert.ok(foundryHallFieldSpot(hall, spot.x, spot.z, radius), `${spot.x},${spot.z} is open field`);
    for (const solid of hall.solids) {
      assert.ok(Math.hypot(solid.pos.x - spot.x, solid.pos.z - spot.z) >= solid.radius + radius + 8,
        `${spot.x},${spot.z} overlaps ${solid.id} as the live admission sees it`);
    }
  }
});

test('round one: the live admission path seats all six beside the fuse and banks', () => {
  const run = { kind: 'survival', phase: 'active', ruleset: 'swarm', arenaId: FOUNDRY_ARENA_ID, seed: 4242 };
  const hornet = SHIPS.find(ship => ship.id === 'ship_hornet');
  const pilot = { id: 1, type: 'ship', pos: { ...FOUNDRY_HALL_START }, radius: hornet.collisionRadius };
  const state = { run, playerId: pilot.id, entities: new Map([[pilot.id, pilot]]), entityList: [pilot] };
  const helpers = {
    spawnEntity(spec) {
      const entity = { ...spec, id: state.entities.size + 1 };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const hall = ensureFoundryHall(state);
  Object.assign(Object.create(survivalArena), { state, ctx: { helpers } })._materializeHall(hall);
  const debris = Object.assign(Object.create(swarmArena), { state, helpers, _ids: [] });
  debris._syncOpticLattice(run);
  const stage = swarmOpeningTerrainStage({ arenaId: run.arenaId, wave: 1, lineTier: 0 });
  const layout = swarmArenaDebrisLayout(swarmArenaTierForRun({ wave: 1, ratingT: 0 }));
  for (const bank of planSwarmOpeningTerrain({ stage, anchor: hall.start, layout, want: stage.count })) {
    helpers.spawnEntity({ type: 'asteroid', pos: { x: bank.x, z: bank.z }, radius: asteroidColliderRadius('ast_metallic', bank.radius) });
  }
  debris._installOpeningPocket(run);
  const rocks = state.entityList.filter(entity => entity.data?.openingPocket);
  assert.equal(rocks.length, 6, 'every round-one rock is admitted; none is silently dropped');
  assert.ok(rocks.every(rock => isThrowableRock(rock)));
  for (const rock of rocks) {
    const row = modelTruthRow(rock.data.placeId);
    const authoredEnvelope = Math.max(...row.bounds.size);
    const scale = resolvePlaceDrawScale(rock.data, {
      entity: rock, targetRadius: declaredPlaceTargetRadius(rock),
      authoredEnvelope, censusScale: placeDrawScaleFromRow(row, rock),
    });
    assert.ok(Math.abs(scale * authoredEnvelope - 2 * rock.radius) < 1e-5,
      `${rock.data.placeId} fills the throwable's diameter`);
  }
  assert.deepEqual(rocks.map(rock => rock.pos), hall.openingRocks.map(({ x, z }) => ({ x, z })));
});

test('gate court stockpile sits within 200 WU of start with throwable rocks for rounds 1, 4 and 5', () => {
  const hall = planFoundryHall({ at: AT });
  const gate = planFoundryRockStockpiles(hall).find((pile) => pile.id === 'gate_court');
  assert.ok(gate, 'the gate court stockpile is authored');
  const gateDistance = Math.hypot(gate.x - hall.start.x, gate.z - hall.start.z);
  assert.ok(gateDistance <= 200, `gate court centre is ${gateDistance.toFixed(1)} WU from start`);
  const near = gate.spots.filter((rock) => Math.hypot(rock.x - hall.start.x, rock.z - hall.start.z) <= 200);
  assert.ok(near.length >= 3, `only ${near.length} gate-court rocks are within 200 WU of start`);
  for (const rock of near) {
    const mass = swarmDebrisLiveMassT(rock.radius, 1);
    assert.ok(isThrowableRock({ type: 'asteroid', mass }),
      `rock at ${rock.x},${rock.z} (mass ${mass}) is not throwable`);
  }
});

test('hall stockpiles never land on shop pads, even when hall and pilot anchors differ', () => {
  const hall = planFoundryHall({ at: { x: 720, z: -980 } });
  const pads = swarmFloorKeepClear(FOUNDRY_ARENA_ID).map(pad => ({ x: hall.at.x + pad.x, z: hall.at.z + pad.z, radius: pad.radius }));
  assert.ok(pads.length > 0, 'the hall has shop keep-clear zones');
  for (const pile of planFoundryRockStockpiles(hall)) {
    for (const rock of pile.spots) {
      for (const pad of pads) {
        assert.ok(Math.hypot(rock.x - pad.x, rock.z - pad.z) > rock.radius + pad.radius,
          `${pile.id} rock at ${rock.x},${rock.z} lands on a shop pad`);
      }
    }
  }
});

test('hall stockpiles: four authored piles, restocked only when drained and the pilot is clear', () => {
  const run = { kind: 'survival', phase: 'active', ruleset: 'swarm', arenaId: FOUNDRY_ARENA_ID, seed: 4242, wave: 1 };
  const hornet = SHIPS.find(ship => ship.id === 'ship_hornet');
  const pilot = { id: 1, type: 'ship', pos: { ...FOUNDRY_HALL_START }, vel: { x: 0, z: 0 }, radius: hornet.collisionRadius };
  const state = { run, playerId: pilot.id, entities: new Map([[pilot.id, pilot]]), entityList: [pilot], simTime: 0, tick: 0 };
  const helpers = {
    spawnEntity(spec) {
      const entity = { ...spec, id: state.entities.size + 1 };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const hall = ensureFoundryHall(state);
  Object.assign(Object.create(survivalArena), { state, ctx: { helpers } })._materializeHall(hall);
  const debris = Object.assign(Object.create(swarmArena), { state, helpers, _ids: [] });
  debris._syncOpticLattice(run);
  debris._installOpeningPocket(run);
  debris._topUpHallStockpiles(run, 1, hall);
  const counts = () => {
    const out = new Map();
    for (const rock of state.entityList.filter(entity => entity.alive !== false && entity.data?.stockpileId)) {
      out.set(rock.data.stockpileId, (out.get(rock.data.stockpileId) || 0) + 1);
    }
    return out;
  };
  assert.deepEqual([...counts()].sort(), [
    ['east_aisle', 4], ['gate_court', 6], ['north_aisle', 4], ['west_aisle', 4],
  ]);
  assert.equal(state.entityList.filter(entity => entity.alive !== false && entity.data?.stockpileId).length, 18,
    'the loose cap has room for the authored stock and nothing else');
  for (const rock of state.entityList.filter(entity => entity.data?.stockpileId === 'west_aisle')) rock.alive = false;
  pilot.pos.x = -500;
  pilot.pos.z = 0;
  debris._topUpHallStockpiles(run, 1, hall);
  assert.equal(counts().get('west_aisle') || 0, 0, 'a drained pile does not restock beside the pilot');
  pilot.pos.x = 0;
  pilot.pos.z = -700;
  debris._topUpHallStockpiles(run, 1, hall);
  assert.equal(counts().get('west_aisle'), 4, 'a drained pile restocks once the pilot is more than 600 WU away');
});
