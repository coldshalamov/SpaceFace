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
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  FOUNDRY_GATEHOUSE, FOUNDRY_HALL_START, FOUNDRY_OBSTACLE_KINDS, planFoundryHall,
} from '../src/data/foundryHall.js';
import { FOUNDRY_LEVEL_PLAN, LEVEL_COLORS, buildFoundryLevelRows } from '../src/render/arenaSets/foundryLevelArchitecture.js';
import { FOUNDRY_BOSS_LANE_PLATE_CLEAR_WU, FOUNDRY_SPAWN_PLATE_CLEAR_WU, planFoundryFurniture } from '../src/data/foundryArenaPlan.js';
import { foundryPlateShape } from '../src/data/foundryPlate.js';
import { createFoundrySet, demoteStaticMaterialForIntegrated } from '../src/render/arenaSets/foundrySet.js';
import { SHIPS } from '../src/data/ships.js';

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

test('boss lane: the straight run from the gatehouse door to the arena centre clears the boss', () => {
  const hall = planFoundryHall({ at: { x: 0, z: 0 } });
  const door = hall.gateDoor;
  assert.ok(door, 'the level has its gatehouse door');
  // From the door plane outward (the bay behind it is a 144-WU tunnel the hull is lifted into),
  // to the hearth at the hall's centre.
  const from = { x: door.local.x + door.normal.x, z: door.local.z + door.normal.z };
  const to = { x: 0, z: 0 };
  const length = Math.hypot(to.x - from.x, to.z - from.z);
  let worst = null;
  for (let t = 0; t <= length; t += 4) {
    const x = from.x + (to.x - from.x) * (t / length);
    const z = from.z + (to.z - from.z) * (t / length);
    const near = nearestMachine(x, z);
    if (near && (!worst || near.distance < worst.distance)) worst = { ...near, at: t };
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
  for (const [x, y, z, w, , d] of rows.lamps) {
    const housing = housings.find((row) => row[0] === x && row[2] === z
      && Math.abs(row[3] - (w + 3.2)) < 1e-9 && Math.abs(row[5] - (d + 3.2)) < 1e-9);
    assert.ok(housing, `the lamp at ${x.toFixed(0)},${y.toFixed(0)},${z.toFixed(0)} has no housing`);
    assert.ok(housing[1] < y, 'the housing sits under its lens');
  }
});

test('the bay conveyors mount their authored cargo body, one instance per pod', async () => {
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
  const cargo = set.root.getObjectByName('Foundry bay cargo');
  assert.ok(cargo, 'the bay cargo mounted');
  assert.equal(cargo.isInstancedMesh, true, 'all pods on the floor are one draw');
  assert.equal(cargo.count, buildFoundryLevelRows().props.cargo.length);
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

test('the integrated tier set mounts its authored props on Lambert with the map, normal and AO', async () => {
  const texture = (name) => {
    const t = new THREE.Texture();
    t.name = name;
    return t;
  };
  const map = texture('base');
  const normalMap = texture('normal');
  const aoMap = texture('orm-ao');
  const record = {
    primitives: [{
      name: 'LOD0_Hull', tags: { lod: 'lod0' },
      geometry: new THREE.BoxGeometry(1, 0.6, 0.5),
      material: new THREE.MeshStandardMaterial({ map, normalMap, aoMap, roughness: 0.5, metalness: 0.4 }),
    }],
  };
  const scene = new THREE.Scene();
  const set = createFoundrySet(scene, {
    renderer: {}, loadPart: async () => record, requireAuthoredProps: true, gpu: { tier: 'integrated' },
  });
  await set.ready;
  const cargo = set.root.getObjectByName('Foundry bay cargo');
  assert.ok(cargo, 'the bay cargo mounted on the integrated tier');
  assert.equal(cargo.material.isMeshLambertMaterial, true, 'the cheaper tier still draws Lambert');
  assert.equal(cargo.material.map, map, 'the base texture survives the demotion');
  assert.equal(cargo.material.normalMap, normalMap, 'the authored normal detail survives the demotion');
  assert.equal(cargo.material.aoMap, aoMap, 'the authored ambient occlusion survives the demotion');
  set.dispose();
  assert.equal(scene.children.length, 0);
});

