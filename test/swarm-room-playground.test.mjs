import assert from 'node:assert/strict';
import test from 'node:test';
import { planFoundryFurniture, planFoundryRockStockpiles } from '../src/data/foundryArenaPlan.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { foundryPlateShape } from '../src/data/foundryPlate.js';
import { LAUNCH_TOTEM, LAUNCH_TOTEM_ROOMS } from '../src/data/launchTotems.js';
import { swarmCourseFor } from '../src/data/swarmCourse.js';
import { swarmFloorKeepClear } from '../src/data/swarmFloor.js';
import { SWARM_ARCADE_SEEDS } from '../src/data/swarmLadder.js';
import { spaceLevelFor, spaceLevelRoute } from '../src/data/swarmSpaceLevels.js';
import { applyCryoDrift, planCryoSpaceInstall } from '../src/systems/cryoDriftArena.js';
import { PL93_TUNING } from '../src/systems/plants/pl93KilnSeven.js';
import {
  LAGRANGE_SLINGSHOT_MULTIPLIER, LAGRANGE_STAR, startLagrangeRide, stepLagrangeRide,
} from '../src/systems/lagrangeCrucible.js';

const at = { x: 1730, z: -850 };
const world = (x, z) => ({ x: x + at.x, z: z + at.z });
const distance = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);

// Minimum clearance along an entire axis-aligned sweep, including both end caps.
function sweepClearance(s, a, b) {
  const dx = Math.max(0, Math.min(a.x, b.x) - s.pos.x, s.pos.x - Math.max(a.x, b.x));
  const dz = Math.max(0, Math.min(a.z, b.z) - s.pos.z, s.pos.z - Math.max(a.z, b.z));
  if (s.kind === 'setpiece') return Math.hypot(dx, dz) - s.radius;
  return Math.hypot(Math.max(0, dx - (s.levelBox?.hx ?? s.halfX)),
    Math.max(0, dz - (s.levelBox?.hz ?? s.halfZ)));
}

function assertLane(level, a, b, radius) {
  assert.ok(a.x === b.x || a.z === b.z);
  for (const s of level.solids) {
    assert.ok(sweepClearance(s, a, b) >= radius, `${s.id} closes the ${radius} WU line`);
  }
  assert.equal(spaceLevelRoute(level, a.x, a.z, b.x, b.z, {}), false, 'pursuers see the same opening');
}

test('Foundry leaves three separate bank faces and two ways past the swing post each round', () => {
  const hall = planFoundryHall({ at });
  const pads = swarmFloorKeepClear('helios_core');
  const rocks = planFoundryRockStockpiles(hall).flatMap(pile => pile.spots);
  const kiln = world(PL93_TUNING.wreckOffset.x, PL93_TUNING.wreckOffset.z);
  const { posts: [post], totems } = LAUNCH_TOTEM_ROOMS.helios_core;
  for (const seed of [SWARM_ARCADE_SEEDS.helios_core, 4242, 1, 13304]) {
    for (let wave = 1; wave <= 30; wave++) {
      const { phase, machines } = swarmCourseFor(wave, 'helios_core').room;
      const toys = planFoundryFurniture({ hall, seed, wave, arenaPhase: phase, machines });
      const plates = toys.filter(t => t.kind === 'plate');
      assert.equal(plates.length, 3);
      for (const plate of plates) {
        const { pos, radius, normal } = plate;
        // The painted wreck sits beside a slanted plate. Check the physical
        // slab to leave Kiln 7 free to move towards the hearth on a first pull.
        const depth = (kiln.x - pos.x) * normal.x + (kiln.z - pos.z) * normal.z;
        assert.ok(depth > foundryPlateShape(plate).halfDepth + 16, 'Kiln 7 starts clear of every bank face');
        for (const other of plates) if (other.pos !== pos) {
          assert.ok(distance(pos, other.pos) >= radius + other.radius + 90, 'a wide hull fits between the banks');
        }
        for (const s of hall.solids) assert.ok(sweepClearance(s, pos, pos) > radius, s.id);
        for (const pad of pads) assert.ok(distance(pos, world(pad.x, pad.z)) > radius + pad.radius);
        for (const rock of rocks) assert.ok(distance(pos, rock) > radius + rock.radius);
        for (const t of totems) {
          assert.ok(distance(pos, world(t.x, t.z)) > radius + LAUNCH_TOTEM.sweep + 45, t.id);
          const f = Math.max(0, Math.min(1, ((pos.x - at.x) * t.x + (pos.z - at.z) * t.z)
            / (t.x ** 2 + t.z ** 2)));
          assert.ok(distance(pos, world(t.x * f, t.z * f)) > radius + LAUNCH_TOTEM.lane,
            'the direct shot back to the hearth clears the banks');
        }
      }
      // A small hull can cut north on either shoulder of the post without needing to break cover.
      for (const side of [-1, 1]) {
        const x = at.x + post.x + side * 45;
        for (const p of plates) assert.ok(Math.abs(p.pos.x - x) > p.radius + 25);
      }
    }
  }
});

test('Lagrange has a complete loaded orbit, a west exit and both sling directions past the lit posts', () => {
  const level = spaceLevelFor('lagrange_crucible', at);
  const core = level.vortex;
  const { totems } = LAUNCH_TOTEM_ROOMS.lagrange_crucible;
  const poles = totems.map(p => world(p.x, p.z));
  for (const s of level.solids) {
    assert.ok(sweepClearance(s, core, core) >= 500 + 60, `${s.id} encroaches on the outer orbit`);
  }
  for (const pole of poles) {
    assert.ok(distance(pole, core) - LAUNCH_TOTEM.sweep > LAGRANGE_STAR.throat);
    assert.ok(distance(pole, core) + LAUNCH_TOTEM.radius + 60 < 350);
  }
  assertLane(level, world(-1550, 0), world(-1720, 0), 90);
  // Walk the actual ride controller through the space used by a thrown load.
  for (const sign of [-1, 1]) for (const side of [-1, 1]) for (const speed of [130, 450, 700]) {
    let x = 0, z = side * 500, vx = speed * sign, vz = 0;
    const ride = startLagrangeRide(x, z, vx, vz), out = {};
    let phase;
    for (let i = 0; i < 540; i++) {
      const pos = { x: core.x + x, z: core.z + z };
      for (const pole of poles) assert.ok(distance(pos, pole) >= LAUNCH_TOTEM.radius + 40);
      for (const s of level.solids) assert.ok(sweepClearance(s, pos, pos) > 40, s.id);
      phase = stepLagrangeRide(ride, x, z, vx, vz, 1 / 60, out);
      if (phase !== 'round') break;
      vx = out.x; vz = out.z;
      x += vx / 60; z += vz / 60;
    }
    assert.equal(phase, 'slung');
    assert.equal(out.x, sign * speed * LAGRANGE_SLINGSHOT_MULTIPLIER);
  }
});

test('Cryo lets a pursuing ship slide through the warm reactor and peel out to the launch posts or plume', () => {
  const level = spaceLevelFor('cryo_drift', at);
  const room = planCryoSpaceInstall({ arenaPhase: 'idle', at });
  const turn = world(830, 640);
  assertLane(level, world(120, 640), world(1530, 640), 90);
  assertLane(level, turn, world(830, 1100), 90);
  assertLane(level, world(830, 1100), world(370, 1100), 90);
  assertLane(level, turn, world(830, 0), 65);
  const coast = { pos: world(500, 640), vx: 280, vz: 0, statuses: [] };
  const cold = applyCryoDrift(coast, room);
  assert.equal(cold.controlScale, 0.35);
  const inside = applyCryoDrift({ ...coast, ...cold, pos: turn }, room);
  assert.equal(inside.controlScale, 1);
  assert.equal(inside.vx, coast.vx);
  assert.equal(inside.shock, null);
  const plume = applyCryoDrift({ ...coast, ...cold, pos: world(690, 380) }, room);
  assert.ok(plume.shock?.ok, 'sending the frozen load through the plume still triggers thermal shock');
});
