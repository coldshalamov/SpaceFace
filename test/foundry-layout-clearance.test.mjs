// FOUNDRY-PROPS-1 — the Foundry's machines stay where a ship can see and fly, and the show
// laptop draws them with their authored surface detail.
//
// The invariants a player feels immediately:
//   1. the round-one spawn is open floor: no machine footprint within the pilot hull's radius
//      plus 40 WU, whatever hull the pilot brings, and no bank plate inside that pocket;
//   2. the capital boss's lane from the gatehouse door to the arena centre is clear by the boss's
//      own radius, machines and plates alike;
//   3. the bays' cargo is the authored pod, every work lamp sits in a housing, and the integrated
//      tier's cheaper material keeps the authored normal and AO maps.
//
// Pure layout data (src/data/foundryHall.js + src/render/arenaSets/foundryLevelArchitecture.js):
// no GPU, no runtime, no browser — the same plan the sim builds its solids from.
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  FOUNDRY_GATEHOUSE, FOUNDRY_HALL_START, FOUNDRY_OBSTACLE_KINDS, FOUNDRY_START_PRESS_ID,
  foundryGatehouseBay, foundryHallDefinition, foundryHallFieldSpot, planFoundryHall,
} from '../src/data/foundryHall.js';
import { asteroidColliderRadius } from '../src/data/asteroidColliders.js';
import { FOUNDRY_LEVEL_PLAN, LEVEL_COLORS, buildFoundryLevelRows } from '../src/render/arenaSets/foundryLevelArchitecture.js';
import { FOUNDRY_BOSS_LANE_PLATE_CLEAR_WU, FOUNDRY_SPAWN_PLATE_CLEAR_WU, planFoundryFurniture } from '../src/data/foundryArenaPlan.js';
import { foundryPlateShape } from '../src/data/foundryPlate.js';
import { createFoundrySet, demoteStaticMaterialForIntegrated, FOUNDRY_STRUCTURE_FILL } from '../src/render/arenaSets/foundrySet.js';
import { fitFoundryRack, STEEL, steelSheetUv } from '../src/render/arenaSets/foundrySteelSheet.js';
import { FOUNDRY_LIGHT_BAKE_MANIFEST_URL, FOUNDRY_LIGHT_BAKE_URL } from '../src/render/arenaSets/foundryLightBakeClient.js';
import { SHIPS } from '../src/data/ships.js';
import { FOUNDRY_ARENA_ID, roomSolidId } from '../src/data/swarmArenaLayout.js';
import { swarmCourseFor } from '../src/data/swarmCourse.js';
import { prepareFoundryOpening } from '../src/render/flightCook.js';
import { createSimulation } from '../src/core/sim.js';
import { queryRoomSolid } from '../src/core/entityQuery.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { combat } from '../src/systems/combat.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { swarmArenaDebrisLayout, swarmArenaTierForRun } from '../src/data/swarmArenaLadder.js';
import { planSwarmOpeningTerrain, swarmOpeningTerrainStage } from '../src/data/swarmOpeningTerrain.js';
import { activeFoundryHall, ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { SWARM_OPTIC_TAG, swarmArena } from '../src/systems/swarmArena.js';
import { swarmPlacementIsClear } from '../src/systems/swarmSafety.js';
import { isThrowableRock } from '../src/systems/masslineThrow.js';

/** The widest hull a Swarm pilot can bring — the clearance has to hold for that one too. */
const PILOT_RADIUS = Math.max(...SHIPS.map((ship) => Number(ship.collisionRadius) || 0));
/** The capital the gatehouse bay is authored for (src/data/foundryHall.js, the bay's own note). */
const BOSS_RADIUS = 60;
/** A pilot may drift this far past its own hull before the circles touch. */
const SPAWN_MARGIN_WU = 40;

/** Distance from a point to a machine footprint (an axis-aligned box of half extents). */
function footprintDistance(piece, x, z) {
  const dx = Math.max(Math.abs(x - piece.local.x) - piece.halfX, 0);
  const dz = Math.max(Math.abs(z - piece.local.z) - piece.halfZ, 0);
  return Math.hypot(dx, dz);
}

function nearestMachine(x, z) {
  let best = null;
  for (const piece of FOUNDRY_LEVEL_PLAN.solids) {
    if (piece.hallPiece !== 'obstacle') continue;
    const distance = footprintDistance(piece, x, z);
    if (!best || distance < best.distance) best = { piece, distance };
  }
  return best;
}

test('the opening cook seats the live banks and gate pack, and a retry restores breached steel', () => {
  const seed = 73311;
  const course = swarmCourseFor(1, FOUNDRY_ARENA_ID);
  const definition = foundryHallDefinition();
  const patchId = 'foundry_start_ingots_5';
  let firstHall;
  for (const pos of [{ x: 720, z: -980 }, { x: 0, z: 260 }]) {
    const sim = createSimulation({ seed, systems: [
      runSession, spawnBudget, combat, survivalWave, survivalArena, swarmArena, survivalRun,
    ] });
    const { state, bus } = sim;
    const set = createFoundrySet(new THREE.Scene());
    try {
      const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, radius: 14, hull: 300, hullMax: 300,
        pos: { ...pos }, vel: { x: 0, z: 0 } });
      state.playerId = pilot.id;
      state.mode = 'loading';
      let install;
      bus.on('survivalArena:installed', payload => { install = payload; });
      bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed, arenaId: FOUNDRY_ARENA_ID });
      bus.emit('run:loadoutReady', {});
      bus.emit('run:openingPrepareRequested', {});
      const hall = activeFoundryHall(state);
      assert.equal(install.waveId, course.waveId);
      assert.equal(install.arenaId, definition.arenaId);
      assert.deepEqual(hall.start, pos);
      assert.deepEqual(install.roomSpec.at, hall.at);
      const opening = state.entityList.filter(e => e.alive && e.data?.runCohort === 'survival' && e.type === 'ship');
      assert.equal(opening.length, 3);
      for (const ship of opening) assert.ok(foundryGatehouseBay(hall, ship.pos.x, ship.pos.z, ship.radius));

      for (const piece of FOUNDRY_LEVEL_PLAN.solids) {
        const body = queryRoomSolid(state, roomSolidId(0, piece.id));
        assert.ok(body?.alive && body.collides, piece.id);
        assert.equal(body.pos.x, hall.at.x + piece.local.x);
        assert.equal(body.pos.z, hall.at.z + piece.local.z);
        assert.deepEqual(body.data.foundryHallBox, { hx: piece.halfX, hz: piece.halfZ });
        assert.deepEqual(body.physicsBody.collisionProxyManifest, piece.collisionProxyManifest);
        if (piece.kind === 'plate') {
          assert.equal(body.data.surfaceMaterial, 'plate');
          assert.ok(Math.abs(body.rot - piece.rot) < 1e-6, piece.id);
        }
      }
      const banks = install.toySpecs.filter(toy => toy.kind === 'plate')
        .map(toy => queryRoomSolid(state, roomSolidId(1, toy.id)));
      assert.equal(banks.length, 3);
      assert.equal(prepareFoundryOpening({ run: state.run, entityList: banks.slice(1) }, set), false);
      assert.equal(prepareFoundryOpening(state, set), true);
      const walls = set.root.getObjectByName('Foundry bank foundations');
      const matrix = new THREE.Matrix4();
      for (const [i, bank] of banks.entries()) {
        walls.getMatrixAt(i * 9, matrix);
        assert.ok(Math.abs(matrix.elements[12] + hall.at.x - bank.pos.x) < 1e-4);
        assert.ok(Math.abs(matrix.elements[14] + hall.at.z - bank.pos.z) < 1e-4);
      }
      const panel = queryRoomSolid(state, roomSolidId(0, patchId));
      assert.ok(panel.alive && panel.data.foundryBreach);
      if (!firstHall) {
        firstHall = hall;
        assert.equal(sim.registry.get('survivalArena').breakCover(panel, pilot.id, { pos: pilot.pos }), true);
        assert.ok(!hall.solids.some(piece => piece.id === patchId));
        assert.ok(definition.solids.some(piece => piece.id === patchId));
      } else {
        assert.notEqual(hall.solids, firstHall.solids);
        assert.ok(hall.solids.some(piece => piece.id === patchId));
      }
    } finally {
      set.dispose();
      sim.dispose();
    }
  }
});

test('round-one spawn: no machine footprint within the pilot hull plus 40 WU', () => {
  const start = FOUNDRY_HALL_START;
  const nearest = nearestMachine(start.x, start.z);
  assert.ok(nearest, 'the hall has machinery to clear');
  assert.ok(nearest.distance >= PILOT_RADIUS + SPAWN_MARGIN_WU,
    `spawn ${start.x},${start.z} is ${nearest.distance.toFixed(1)} WU from the nearest ${nearest.piece.obstacle} `
    + `(needs ${PILOT_RADIUS + SPAWN_MARGIN_WU}); move the spawn or that machine`);
  // The gatehouse is a building, not a machine, but it must not swallow the spawn either.
  const g = FOUNDRY_GATEHOUSE;
  const bay = Math.hypot(
    Math.max(Math.abs(start.x - g.x) - g.hx, 0),
    Math.max(Math.abs(start.z - g.z) - g.hz, 0),
  );
  assert.ok(bay >= PILOT_RADIUS + SPAWN_MARGIN_WU, `spawn is ${bay.toFixed(1)} WU from the gatehouse`);
});

test('the first screen puts loose ammunition beside five pallets around the gate and press', () => {
  const hall = planFoundryHall({ at: { x: 720, z: -980 } });
  const pallets = hall.solids.filter(piece => piece.bay === 'start' && piece.obstacle === 'ingots');
  assert.deepEqual(pallets.map(piece => piece.local), [
    { x: 250, z: 200 }, { x: 300, z: 290 }, { x: 290, z: 450 }, { x: 240, z: 360 }, { x: -110, z: 150 },
  ]);
  // R13-2: round one's six rocks stand between the pilot and the gatehouse door (five west of the
  // start, flanking the door lane) with one left on the far side among the pallets.
  assert.equal(hall.openingRocks.length, 6, 'round one lays six rocks, not the old four');
  assert.equal(hall.openingRocks.filter(spot => spot.x < hall.start.x).length, 5, 'five rocks sit toward the door');
  for (const spot of hall.openingRocks) {
    const radius = asteroidColliderRadius('ast_common_rock', spot.radiusWu);
    assert.ok(Math.hypot(spot.x - hall.start.x, spot.z - hall.start.z) <= 360, 'every rock is on the first screen');
    // The far-side rock sits in quick rope reach of the spawn (the stockpiles moved to reachable
    // piles; it no longer has to stand among the pallets).
    if (spot.x > hall.start.x) {
      assert.ok(Math.hypot(spot.x - hall.start.x, spot.z - hall.start.z) <= 160,
        'the far-side rock is in quick rope reach of the spawn');
    }
    assert.ok(foundryHallFieldSpot(hall, spot.x, spot.z, radius));
    assert.ok(hall.solids.every(solid => Math.hypot(solid.pos.x - spot.x, solid.pos.z - spot.z)
      >= solid.radius + radius + 8), 'the physical rock and clearance fit beside the machinery');
  }
});

test('each press draws two 16 by 76 WU solids around a 92 WU unobstructed throat', () => {
  const hall = FOUNDRY_LEVEL_PLAN;
  const { blocks, paint, grates } = buildFoundryLevelRows(hall);
  const startPress = hall.presses.find(press => press.id === FOUNDRY_START_PRESS_ID);
  assert.deepEqual(startPress.local, { x: 0, z: 430 });
  assert.equal(startPress.yaw, 0);
  assert.ok(hall.presses.some(press => press.yaw % 2), 'quarter-turn presses exercise both axes');

  for (const press of hall.presses) {
    const columns = hall.solids.filter(piece => piece.pressId === press.id);
    assert.equal(columns.length, 2);
    for (const column of columns) {
      const { x, z } = column.local;
      const { halfX: hx, halfZ: hz, radius } = column;
      assert.equal(Math.min(hx, hz) * 2, 16);
      assert.equal(Math.max(hx, hz) * 2, 76);
      assert.equal(footprintDistance(column, press.local.x, press.local.z), 46);
      const [obb] = column.collisionProxyManifest.primitives;
      assert.ok(Math.abs(obb.hx * radius - hx) < 1e-9 && Math.abs(obb.hz * radius - hz) < 1e-9);
      assert.ok(blocks.some(row => row[0] === x && row[2] === z && row[3] === hx * 2
        && row[5] === hz * 2 && row[6] === LEVEL_COLORS.pressBase));
    }
    // The die bed is a slat grate across the whole throat (real slats, open gaps), not a solid row.
    const beds = grates.filter(grate => grate.kind === 'press' && grate.id === press.id);
    assert.equal(beds.length, 1, `${press.id} has one slatted die bed`);
    const [bed] = beds;
    assert.equal(bed.x, press.local.x);
    assert.equal(bed.z, press.local.z);
    assert.equal(bed.alongX ? bed.length : bed.depth, press.halfX * 2, `${press.id} die bed spans the throat in x`);
    assert.equal(bed.alongX ? bed.depth : bed.length, press.halfZ * 2, `${press.id} die bed spans the throat in z`);
    assert.equal(bed.length, 92, `${press.id} slats repeat between the columns`);
    const isBed = row => row[0] === press.local.x && row[2] === press.local.z
      && row[3] === press.halfX * 2 && row[5] === press.halfZ * 2 && row[6] === LEVEL_COLORS.grate;
    assert.equal([...blocks, ...paint].some(isBed), false, `${press.id} has no solid die bed over its slats`);
  }
});

test('the live admission paths can seat the Foundry fuse, banks and opening rocks around the press shot', () => {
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
  const cells = state.entityList.filter(entity => entity.data?.[SWARM_OPTIC_TAG]);
  assert.equal(cells.length, 12);
  assert.ok(cells.every(cell => cell.pos.x + cell.radius < -12), 'the thrown body has a straight lane past the fuse');

  const stage = swarmOpeningTerrainStage({ arenaId: run.arenaId, wave: 1, lineTier: 0 });
  const layout = swarmArenaDebrisLayout(swarmArenaTierForRun({ wave: 1, ratingT: 0 }));
  const banks = planSwarmOpeningTerrain({ stage, anchor: hall.start, layout, want: stage.count });
  assert.equal(banks.length, 8);
  for (const bank of banks) {
    const bankRadius = asteroidColliderRadius('ast_metallic', bank.radius);
    assert.ok(swarmPlacementIsClear(state, bank, bankRadius, { clearance: 24, skipHallPieces: true }),
      `the cross and fuse leave bank seat ${bank.openingTerrainSlot} open`);
    helpers.spawnEntity({ type: 'asteroid', pos: { x: bank.x, z: bank.z }, radius: bankRadius });
  }

  debris._installOpeningPocket(run);
  const rocks = state.entityList.filter(entity => entity.data?.openingPocket);
  assert.equal(rocks.length, 6, 'all six round-one rocks (R13-2) are admitted');
  // Throwability is mass, not a content flag (masslineThrow.isThrowableRock).
  assert.ok(rocks.every(rock => isThrowableRock(rock) && rock.data.terrainAnchor),
    'every round-one rock is light enough to throw and marked as terrain');
  assert.deepEqual(rocks.map(rock => rock.pos), hall.openingRocks.map(({ x, z }) => ({ x, z })));
});

test('boss lane: the route from the gate through the start pocket clears the boss', () => {
  const hall = planFoundryHall({ at: { x: 0, z: 0 } });
  const door = hall.gateDoor;
  assert.ok(door, 'the level has its gatehouse door');
  // From the door plane outward (the bay behind it is a 144-WU tunnel the hull is lifted into),
  // to the hearth at the hall's centre.
  const from = { x: door.local.x + door.normal.x, z: door.local.z + door.normal.z };
  let worst = null;
  for (const [start, end] of [[from, FOUNDRY_HALL_START], [FOUNDRY_HALL_START, { x: 0, z: 0 }]]) {
    const length = Math.hypot(end.x - start.x, end.z - start.z);
    for (let t = 0; t <= length; t += 4) {
      const x = start.x + (end.x - start.x) * (t / length);
      const z = start.z + (end.z - start.z) * (t / length);
      const near = nearestMachine(x, z);
      if (near && (!worst || near.distance < worst.distance)) worst = { ...near, at: t };
    }
  }
  assert.ok(worst, 'the lane has machinery beside it');
  assert.ok(worst.distance >= BOSS_RADIUS,
    `the boss lane passes ${worst.distance.toFixed(1)} WU from a ${worst.piece.obstacle} at ${worst.at.toFixed(0)} WU `
    + `out (needs ${BOSS_RADIUS}); move that machine out of the lane`);
});

test('round-one spawn: no bank plate stands in the start pocket', () => {
  // The plates are seeded before the pilot is lifted into the start pocket, so the runtime
  // clearOfPilot push never sees them: the layout itself has to keep the pocket open. The
  // evidence frame (SWARM-15-LOOK-1, `015-seq-doors-open-2.png`) shows the hull under a plate.
  const start = FOUNDRY_HALL_START;
  const plateRadius = foundryPlateShape({ halfWidth: 48, referenceRadius: 26 }).radius;
  assert.ok(FOUNDRY_SPAWN_PLATE_CLEAR_WU >= plateRadius + PILOT_RADIUS + SPAWN_MARGIN_WU,
    'the plate ring rule still covers the widest hull a pilot can bring');
  const phases = ['idle', 'furnace_active', 'boss', 'shutter_slow', 'shutter_alternating'];
  let checked = 0;
  for (let seed = 1; seed <= 64; seed++) {
    for (let wave = 1; wave <= 6; wave++) {
      for (const phase of phases) {
        const toys = planFoundryFurniture({
          arenaPhase: phase, at: { x: 0, z: 0 }, wave, seed, laneGate: 'front', hall: { at: { x: 0, z: 0 } },
        });
        for (const toy of toys) {
          if (toy.kind !== 'plate') continue;
          checked++;
          const distance = Math.hypot(toy.pos.x - start.x, toy.pos.z - start.z);
          assert.ok(distance >= FOUNDRY_SPAWN_PLATE_CLEAR_WU,
            `seed ${seed} wave ${wave} ${phase}: a bank plate at ${toy.pos.x.toFixed(0)},${toy.pos.z.toFixed(0)} is `
            + `${distance.toFixed(1)} WU from the spawn (needs ${FOUNDRY_SPAWN_PLATE_CLEAR_WU.toFixed(1)}); `
            + 'swing it round the ring');
        }
      }
    }
  }
  assert.ok(checked > 500, 'the sweep covered every authored phase');
});

test('boss lane: no bank plate stands in the capital\'s run in from the gate', () => {
  // The boss's straight run in from the gatehouse crosses the plate ring; a slab parked on it is
  // a wall the capital's own leg does not know about. The plates keep the boss's hull clear of
  // that line, exactly as they keep the start pocket open.
  const hall = planFoundryHall({ at: { x: 0, z: 0 } });
  const door = hall.gateDoor;
  const length = Math.hypot(door.local.x, door.local.z);
  const phases = ['idle', 'furnace_active', 'boss', 'shutter_slow', 'shutter_alternating'];
  let checked = 0;
  for (let seed = 1; seed <= 64; seed++) {
    for (let wave = 1; wave <= 6; wave++) {
      for (const phase of phases) {
        const toys = planFoundryFurniture({
          arenaPhase: phase, at: { x: 0, z: 0 }, wave, seed, laneGate: 'front', hall,
        });
        for (const toy of toys) {
          if (toy.kind !== 'plate') continue;
          checked++;
          let nearest = Infinity;
          for (let t = 0; t <= length; t += 4) {
            const x = door.local.x * (1 - t / length);
            const z = door.local.z * (1 - t / length);
            nearest = Math.min(nearest, Math.hypot(toy.pos.x - x, toy.pos.z - z));
          }
          assert.ok(nearest >= FOUNDRY_BOSS_LANE_PLATE_CLEAR_WU,
            `seed ${seed} wave ${wave} ${phase}: a bank plate at ${toy.pos.x.toFixed(0)},${toy.pos.z.toFixed(0)} is `
            + `${nearest.toFixed(1)} WU off the boss lane (needs ${FOUNDRY_BOSS_LANE_PLATE_CLEAR_WU.toFixed(1)})`);
        }
      }
    }
  }
  assert.ok(checked > 500, 'the sweep covered every authored phase');
});

test('every bay conveyor carries its cargo inside its own footprint', () => {
  const rows = buildFoundryLevelRows();
  assert.ok(rows.props.cargo.length > 0, 'the conveyors carry cargo pods');
  const conveyors = FOUNDRY_LEVEL_PLAN.solids.filter((piece) => piece.obstacle === 'conveyor');
  for (const pod of rows.props.cargo) {
    const owner = conveyors.find((piece) => footprintDistance(piece, pod.x, pod.z) === 0);
    assert.ok(owner, `a cargo pod at ${pod.x.toFixed(0)},${pod.z.toFixed(0)} is on no conveyor`);
    // Seats stay inside the belt's own footprint, never hanging over its edge.
    assert.ok(Math.abs(pod.x - owner.local.x) <= owner.halfX - 6
      && Math.abs(pod.z - owner.local.z) <= owner.halfZ - 6, 'the pod sits on the belt, not off its end');
    assert.ok(Number.isFinite(pod.fit) && pod.fit >= 12, 'the pod is placed at a readable size');
  }
  // The machines the cargo rides are the authored truss kit, still standing.
  for (const piece of conveyors) {
    assert.ok(FOUNDRY_OBSTACLE_KINDS[piece.obstacle], `${piece.id} is a known machine`);
    assert.ok(rows.props.trusses.some((truss) => footprintDistance(piece, truss.x, truss.z) === 0),
      `${piece.id} has authored trusses under its cargo`);
  }
});

test('every work lamp is a lens in a dark housing, never a bare emissive card', () => {
  const rows = buildFoundryLevelRows();
  assert.ok(rows.lamps.length > 0, 'the level is lit by its own practicals');
  const housings = rows.blocks.filter((row) => row[6] === LEVEL_COLORS.wallDark);
  const partitions = FOUNDRY_LEVEL_PLAN.solids.filter(({ side }) => side === 'partition_w' || side === 'partition_e');
  let seated = 0;
  for (const [x, y, z, w, h, d] of rows.lamps) {
    // Plain, 1.6 wider than the lens all round. A lamp on a partition's cap has a bolted pan, and two bars over it.
    const pan = partitions.some(({ side, local, halfWidth }) => local.x === x && Math.abs(z - local.z) + d / 2 <= halfWidth);
    const [wide, long] = pan ? [7, 8] : [3.2, 3.2];
    const housing = housings.find((row) => row[0] === x && row[2] === z
      && Math.abs(row[3] - (w + wide)) < 1e-9 && Math.abs(row[5] - (d + long)) < 1e-9);
    assert.ok(housing, `the lamp at ${x.toFixed(0)},${y.toFixed(0)},${z.toFixed(0)} has no housing`);
    assert.ok(housing[1] < y, 'the housing sits under its lens');
    if (!pan) continue;
    seated++;
    const bars = rows.blocks.filter((row) => row[0] === x && row[4] === 0.7 && Math.abs(row[2] - z) < d / 2);
    assert.equal(bars.length, 2, 'two bars cross a partition lamp');
    for (const bar of bars) assert.ok(bar[1] - 0.35 < y + h / 2 && bar[1] + 0.35 > y + h / 2 && bar[3] > w, 'they lie over the lens and rest on its pan');
  }
  assert.ok(seated > 20, `the partition lamps are seated, got ${seated}`);
});

// Node has no document origin. Exercise the production decoder and hall hash
// against the shipped pair, including when either scene test is run alone.
function serveHallLight(t) {
  t.mock.method(globalThis, 'fetch', async url => {
    if (url !== FOUNDRY_LIGHT_BAKE_MANIFEST_URL && url !== FOUNDRY_LIGHT_BAKE_URL) {
      return new Response(null, { status: 404 });
    }
    return new Response(await readFile(new URL(`..${url}`, import.meta.url)));
  });
}

test('the rack cook keeps a full patch of worn metal on vertical posts and container doors', () => {
  for (const post of [true, false]) {
    const source = new THREE.PlaneGeometry(post ? 2.4 : 22, post ? 45 : 12);
    // The exported corners point mostly up, even on the vertical walls.
    for (let i = 0; i < 4; i++) source.attributes.normal.setXYZ(i, 0.44, 0.78, 0.44);
    const paint = new THREE.MeshStandardMaterial({ color: post ? 0xb88a21 : 0x16314c });
    paint.name = post ? 'Material_Warning' : 'Material_Hull_blue';
    const mesh = new THREE.Mesh(source, paint);
    fitFoundryRack({ children: [mesh] });
    assert.equal(mesh.geometry.index, source.index);
    assert.equal(mesh.geometry.attributes.position, source.attributes.position);
    assert.equal(source.attributes.color, undefined);
    assert.ok(source.attributes.normal.getY(0) > 0.75);
    const { color, normal } = mesh.geometry.attributes;
    const island = post ? STEEL.flange : STEEL.shutter;
    const [left, top] = steelSheetUv(island, 0, 0);
    const [right, bottom] = steelSheetUv(island, 1, 1);
    const points = new Set();
    for (let i = 0; i < 4; i++) {
      assert.equal(normal.getZ(i), 1);
      const r = color.getX(i), g = color.getY(i);
      const u = (Math.floor(r) - 2) / 4096, v = (Math.floor(g) - 2) / 4096;
      assert.ok(u >= left && u <= right && v >= bottom && v <= top);
      assert.ok(Math.abs((r % 1) - paint.color.r) < 0.00025 && Math.abs((g % 1) - paint.color.g) < 0.00025);
      points.add([u, v].join('/'));
    }
    assert.equal(points.size, 4, 'a side wall must not collapse to a scanline');
  }
});

test('the cooked static geometry contains one cargo body at each authored conveyor seat', async t => {
  serveHallLight(t);
  const record = {
    primitives: [{
      name: 'LOD0_Hull', tags: { lod: 'lod0' },
      geometry: new THREE.BoxGeometry(1, 0.6, 0.5), material: new THREE.MeshStandardMaterial(),
    }],
  };
  const scene = new THREE.Scene();
  const set = createFoundrySet(scene, {
    renderer: {}, loadPart: async () => record, requireAuthoredProps: true,
  });
  await set.ready;
  const batches = set.root.children.filter(mesh => mesh.name === 'Foundry static props');
  assert.equal(batches.length, 1, 'the bays share one cooked draw');
  const vertices = batches[0].geometry.attributes.position;
  const stride = record.primitives[0].geometry.attributes.position.count;
  const centers = [];
  for (let i = 0; i < vertices.count; i += stride) {
    const box = new THREE.Box3();
    for (let j = i; j < i + stride; j++) box.expandByPoint(new THREE.Vector3().fromBufferAttribute(vertices, j));
    centers.push(box.getCenter(new THREE.Vector3()));
  }
  for (const pod of buildFoundryLevelRows().props.cargo) {
    assert.equal(centers.filter(p => Math.hypot(p.x - pod.x, p.z - pod.z) < 0.001).length, 1);
  }
  set.dispose();
  assert.equal(scene.children.length, 0);
});

test('the integrated tier keeps the authored normal and AO maps on its cheaper material', () => {
  const texture = (name) => {
    const t = new THREE.Texture();
    t.name = name;
    return t;
  };
  const map = texture('base');
  const normalMap = texture('normal');
  const aoMap = texture('orm-ao');
  const emissiveMap = texture('emissive');
  const standard = new THREE.MeshStandardMaterial({
    color: 0x8a8177, map, normalMap, aoMap, aoMapIntensity: 0.8, emissiveMap,
    emissive: 0x221100, emissiveIntensity: 2, roughness: 0.34, metalness: 0.72,
  });
  standard.normalScale.set(0.5, 0.5);
  const owned = [];
  const lambert = demoteStaticMaterialForIntegrated(standard, (item) => { owned.push(item); return item; });
  assert.ok(lambert.isMeshLambertMaterial, 'the cheaper tier still draws Lambert');
  assert.equal(lambert.map, map, 'the base texture survives');
  assert.equal(lambert.normalMap, normalMap, 'the authored normal detail survives');
  assert.equal(lambert.aoMap, aoMap, 'the authored ambient occlusion survives');
  assert.equal(lambert.aoMapIntensity, 0.8);
  assert.deepEqual([lambert.normalScale.x, lambert.normalScale.y], [0.5, 0.5], 'normal strength is copied');
  assert.equal(lambert.emissiveMap, emissiveMap);
  assert.equal(lambert.emissive.getHex(), 0x221100);
  assert.equal(lambert.emissiveIntensity, 2);
  assert.equal(lambert.roughness, undefined, 'roughness/metalness are the only data the cheaper tier drops');
  assert.deepEqual(owned, [lambert], 'the demoted material belongs to the set and is disposed with it');
  // A lamp-bus material owns its own glow and is never demoted.
  const lamp = new THREE.MeshStandardMaterial({ userData: { spacefaceLampBusChannel: 'warm' } });
  assert.equal(demoteStaticMaterialForIntegrated(lamp, (item) => item), lamp);
});

test('the integrated tier lights the cooked steel and the independently moving cargo on Lambert', async t => {
  serveHallLight(t);
  const texture = (name) => {
    const t = new THREE.Texture();
    t.name = name;
    return t;
  };
  const map = texture('base');
  const normalMap = texture('normal');
  const aoMap = texture('orm-ao');
  const beacon = new THREE.MeshStandardMaterial({ emissive: 0xffa930, emissiveIntensity: 2 });
  const record = {
    primitives: [{
      name: 'LOD0_Hull', tags: { lod: 'lod0' },
      geometry: new THREE.BoxGeometry(1, 0.6, 0.5),
      material: new THREE.MeshStandardMaterial({ map, normalMap, aoMap, roughness: 0.5, metalness: 0.4 }),
    }, {
      name: 'LOD0_Beacon_Amber', tags: { lod: 'lod0' },
      geometry: new THREE.BoxGeometry(0.1, 0.1, 0.1).translate(0, 0.35, 0),
      material: beacon,
    }],
  };
  const scene = new THREE.Scene();
  const set = createFoundrySet(scene, {
    renderer: {}, loadPart: async () => record, requireAuthoredProps: true, gpu: { tier: 'integrated' },
    loadDeckTexture: async path => texture(path),
  });
  await set.ready;
  const steel = set.root.getObjectByName('Foundry static props');
  assert.equal(steel.material.isMeshLambertMaterial, true);
  assert.ok(steel.geometry.attributes.normal && steel.geometry.attributes.color);
  assert.equal(set.lightBakeStats.source, 'shipped');
  const line = set.root.children.filter(mesh => mesh.name === 'Foundry cargo');
  const cargo = line.find(mesh => mesh.material.map === map);
  assert.ok(cargo?.isInstancedMesh && cargo.geometry.attributes.uv);
  assert.equal(cargo.material.isMeshLambertMaterial, true, 'the cheaper tier still draws Lambert');
  assert.equal(cargo.material.map, map, 'the base texture survives the demotion');
  const lamp = line.find(mesh => mesh.material.emissive.r > 0)?.material;
  assert.ok(lamp && lamp.emissive.equals(beacon.emissive), 'the moving pod keeps its amber lens');
  assert.ok(lamp.emissiveIntensity > 0 && lamp.emissiveIntensity < 1);
  assert.equal(beacon.emissiveIntensity, 2, 'the room leaves the shared source alone');
  const colors = steel.geometry.attributes.color;
  const lens = colors.array.findIndex(value => value < 0) / 3;
  assert.ok(lens >= 0 && Number.isInteger(lens));
  const radiance = new THREE.Color().fromBufferAttribute(colors, lens).multiplyScalar(-1);
  const moving = lamp.emissive.clone().multiplyScalar(lamp.emissiveIntensity);
  assert.ok(['r', 'g', 'b'].every(k => Math.abs(radiance[k] - moving[k]) < 1e-6),
    'the packed lens and its moving counterpart carry the same light');
  assert.ok(colors.array.includes(1), 'the hull remains ordinary paint');
  for (const mesh of [steel, cargo]) {
    const shader = { ...THREE.ShaderLib.lambert, uniforms: {} };
    mesh.material.onBeforeCompile(shader);
    const fill = shader.uniforms.foundryStructureFill.value;
    assert.ok(fill > 0 && fill < FOUNDRY_STRUCTURE_FILL, 'the aisles sit below the machinery');
    assert.equal(!!shader.uniforms.foundrySteel.value, mesh === steel, 'the projected trim stays off the moving belt');
    assert.equal(shader.fragmentShader.match(/textureGrad\(foundrySteel,/g)?.length ?? 0, mesh === steel ? 1 : 0);
  }
  set.dispose();
  assert.equal(scene.children.length, 0);
});

