// Lagrange Rift's room geometry, fixed field law and shared stage graph, without a browser.
import { WRECK_CEILING_Y } from '../src/render/arenaSets/lagrangeWell.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color, Group, Matrix4, Vector3 } from 'three';

import { auditSpaceLevel } from '../src/contracts/spaceLevelAudit.js';
import { fieldRawAcceleration, normalizeField } from '../src/core/fields/fieldKernel.js';
import { mulberry32 } from '../src/core/rng.js';
import {
  LAGRANGE_CORE,
  LAGRANGE_FLOOR_PLAN,
  LAGRANGE_SPACE_LEVEL,
  LAGRANGE_START,
} from '../src/data/lagrangeLevel.js';
import { renderedSizeFor } from '../src/data/spaceSetpieceCatalog.js';
import { SURVIVAL_ARENA_PHASES } from '../src/data/survivalWaves.js';
import {
  planSpaceDebris,
  spaceFieldPullAt,
  spaceLevelFor,
  spaceLevelRoute,
} from '../src/data/swarmSpaceLevels.js';
import {
  createLagrangeSet,
  stageGeometryKinds,
} from '../src/render/arenaSets/lagrangeSet.js';
import {
  lagrangeInnerThroat,
  lagrangeInnerThroatRead,
  lagrangeRidePath,
  lagrangeSlingshotRead,
  planLagrangeSpaceInstall,
  startLagrangeRide,
} from '../src/systems/lagrangeCrucible.js';

const ARENA = 'lagrange_crucible';
const KEEL = 'place_ceres_second_measure_keel';

function near(actual, expected, message, tolerance = 0.01) {
  assert.ok(Math.abs(actual - expected) < tolerance, `${message}: ${actual} vs ${expected}`);
}

function audit(level) {
  return auditSpaceLevel({
    levelPlan: level,
    planInstall: planLagrangeSpaceInstall,
    floorPlan: LAGRANGE_FLOOR_PLAN,
    createStage: () => ({ geometryKinds: stageGeometryKinds() }),
  });
}

test('Lagrange Rift passes the open-space audit at local and translated room anchors', () => {
  for (const at of [{ x: 0, z: 0 }, { x: 3160, z: -2070 }]) {
    const level = spaceLevelFor(ARENA, at);
    const report = audit(level);
    assert.equal(report.ok, true, report.issues.join('\n'));
    assert.equal(level.halfX * 2, 4400);
    assert.equal(level.halfZ * 2, 3200);
    assert.equal(level.floorGravity, false);
    assert.equal(level.omitDeck, true);
    assert.equal(level.stage.omitDeck, true);
    assert.equal(report.metrics.fieldSlots, 2);
    assert.equal(report.metrics.gates, 4);
    assert.equal(report.metrics.shops, 8);
    assert.equal(report.metrics.lights, 4);
    assert.equal(report.metrics.looseDebris, 14);
    assert.equal(level.planInstall, undefined, 'geometry owns no competing arena-law planner');
  }
});

test('the launch stock and both ore coves place their debris outside the installed wells', () => {
  for (const at of [{ x: 0, z: 0 }, { x: -710, z: 920 }]) {
    const level = spaceLevelFor(ARENA, at);
    const install = planLagrangeSpaceInstall({ arenaPhase: 'idle', at });
    const [north, south, launch] = level.debrisPockets;
    assert.deepEqual([north, south].map(pocket => [pocket.x - at.x, pocket.z - at.z, pocket.radius]),
      [[140, -760, 160], [140, 760, 160]]);
    assert.equal(launch.id, 'crucible-cove-start');
    assert.equal(launch.radius, 140);
    assert.equal(level.maxDebris, 14);
    for (const pocket of level.debrisPockets) {
      assert.equal(pocket.count, 6);
      assert.equal(spaceFieldPullAt(install.fields, pocket).magnitude, 0, `${pocket.id} rests`);
    }
    const existing = level.solids.map((solid) => ({ ...solid.pos, radius: solid.radius }));
    const spots = planSpaceDebris(level, { existing, want: level.maxDebris, rng: mulberry32(4242) });
    assert.deepEqual(level.debrisPockets.map(pocket => spots.filter(spot => spot.pocketId === pocket.id).length),
      [4, 4, 6], 'the launch stock has first call on the loose-body cap');
    const launchSpots = spots.filter(spot => spot.pocketId === launch.id);
    assert.equal(launchSpots.filter(spot => spot.material === 'debris').length, 2);
    assert.ok(launchSpots.every(spot => Math.hypot(spot.x - level.start.x, spot.z - level.start.z) <= 350));
    const fields = install.fields.map(normalizeField);
    for (const spot of spots) {
      const pocket = level.debrisPockets.find((candidate) => candidate.id === spot.pocketId);
      assert.ok(Math.hypot(spot.x - pocket.x, spot.z - pocket.z) + spot.radius <= pocket.radius);
      assert.equal(level.fieldSpot(spot.x, spot.z, spot.radius), true);
      for (const field of fields) {
        const { ax, az } = fieldRawAcceleration(field, spot.x, spot.z, { ax: 0, az: 0 });
        assert.ok(Math.hypot(ax, az) < 1, `${spot.pocketId} starts outside both installed fields`);
      }
    }
    assert.deepEqual(spots, planSpaceDebris(level, { existing, want: level.maxDebris, rng: mulberry32(4242) }),
      'the room consumes only the supplied random stream');
  }
});

test('the three fitted keels leave at least 480 WU between their actual drawn footprints', () => {
  const level = spaceLevelFor(ARENA);
  const keels = level.setpieces.filter((piece) => piece.id === KEEL)
    .sort((a, b) => a.prop.z - b.prop.z);
  assert.equal(keels.length, 3);
  assert.deepEqual(keels.map((piece) => [piece.prop.x, piece.prop.z]),
    [[-320, -840], [-320, 0], [-320, 840]]);
  for (const keel of keels) {
    assert.equal(keel.prop.fit, 420);
    assert.equal(keel.prop.yaw, Math.PI / 2);
    assert.equal(keel.prop.maxHeight, 60,
      'the authored height ceiling scales the drawn hull and collider together to preserve the gaps');
  }
  for (let i = 1; i < keels.length; i++) {
    const north = keels[i - 1].toys[0];
    const south = keels[i].toys[0];
    const gap = south.pos.z - south.levelBox.hz - (north.pos.z + north.levelBox.hz);
    assert.ok(gap >= 480, `the new split-spine law requires a 480 WU gap; got ${gap}`);
  }
});

test('every static setpiece collider matches renderedSizeFor to 0.01 WU with unique instance ids', () => {
  const level = spaceLevelFor(ARENA);
  const ids = new Set();
  for (const piece of level.setpieces) {
    const size = renderedSizeFor(piece.id, piece.prop);
    assert.ok(size, `${piece.id} has a measured authored asset`);
    near(piece.footprint.hx * 2, size.width, `${piece.id} drawn width`);
    near(piece.footprint.hz * 2, size.depth, `${piece.id} drawn depth`);
    near(piece.size.height, size.height, `${piece.id} drawn height`);
    const cos = Math.abs(Math.cos(piece.prop.yaw));
    const sin = Math.abs(Math.sin(piece.prop.yaw));
    for (const toy of piece.toys) {
      assert.equal(ids.has(toy.id), false, `${toy.id} is a unique authored instance`);
      ids.add(toy.id);
      if (toy.kind === 'plate') {
        near(toy.halfWidth * 2, size.width, `${toy.id} collision width`);
        near(toy.halfDepth * 2, size.depth, `${toy.id} collision depth`);
      }
      near(toy.levelBox.hx * 2, size.width * cos + size.depth * sin, `${toy.id} yawed X footprint`);
      near(toy.levelBox.hz * 2, size.width * sin + size.depth * cos, `${toy.id} yawed Z footprint`);
      assert.ok(level.solids.some((solid) => solid.id === toy.id), `${toy.id} reaches the simulation`);
    }
  }
  assert.equal(ids.size, level.solids.length, 'drawn hulls and installed static hulls are one set');
  const rim = level.setpieces.filter(piece => piece.toys[0].spaceStructure === 'rim');
  assert.equal(rim.length, 18, 'four runways interrupt the 22-slot rim');
  for (const piece of rim) {
    const { x, z, yaw, fit } = piece.prop;
    assert.equal(piece.id, 'place_sedna_ringworld_arc');
    assert.equal(fit, 540);
    near(Math.hypot(x / 2150, z / 1580), 1, 'rim piece sits on the authored ellipse');
    near((Math.sin(yaw) * x) / 2150 ** 2 + (Math.cos(yaw) * z) / 1580 ** 2, 0,
      'long edge runs tangent to the rim', 1e-6);
    assert.ok(level.gates.every(gate => Math.hypot(gate.pos.x - x, gate.pos.z - z) >= 270));
  }
  assert.equal(level.setpieces.filter((piece) => piece.id === 'place_ceres_second_measure_long_plate').length, 2);
  for (const id of ['place_ceres_second_measure_crossbeam', 'place_sensor_mast', 'place_radiator_bank']) {
    assert.ok(level.setpieces.some((piece) => piece.id === id), `${id} completes the industrial spine`);
  }
});

test('inside the rim, both spine crossings have 420 WU of open lane and blocked approaches get a waypoint', () => {
  const level = spaceLevelFor(ARENA);
  const out = { x: NaN, z: NaN };
  for (const z of [-420, 420]) {
    const pair = level.lanePairs.find((candidate) => candidate.a.z === z && candidate.b.z === z);
    assert.ok(pair, `the ${z < 0 ? 'north' : 'south'} open lane is authored`);
    assert.equal(pair.clearanceWu * 2, 420);
    assert.equal(spaceLevelRoute(level, pair.a.x, z, pair.b.x, z, out), false);
    for (const solid of level.solids) {
      const dx = Math.max(0, solid.pos.x - solid.levelBox.hx - pair.b.x,
        pair.a.x - solid.pos.x - solid.levelBox.hx);
      const dz = Math.max(0, Math.abs(z - solid.pos.z) - solid.levelBox.hz);
      assert.ok(Math.hypot(dx, dz) >= pair.clearanceWu, `${solid.id} leaves the 420 WU lane open`);
    }
  }
  assert.equal(spaceLevelRoute(level, -800, 0, 120, 0, out), true,
    'a route across the solid center keel must aim through an authored gap');
  assert.ok(Number.isFinite(out.x) && Number.isFinite(out.z));
  for (const solid of level.solids) {
    assert.ok(Math.abs(out.x - solid.pos.x) > solid.levelBox.hx
      || Math.abs(out.z - solid.pos.z) > solid.levelBox.hz,
    `the spine waypoint is outside ${solid.id}`);
  }
});

// Separating-axis test for the entire runway rectangle, rather than only points along its center.
function runwayOverlapsSolid(gate, solid, halfLength = 130, halfWidth = 60, clearance = 0) {
  const length = Math.hypot(gate.dir.x, gate.dir.z);
  const u = { x: gate.dir.x / length, z: gate.dir.z / length };
  const v = { x: -u.z, z: u.x };
  const dx = gate.pos.x + u.x * halfLength - solid.pos.x;
  const dz = gate.pos.z + u.z * halfLength - solid.pos.z;
  for (const axis of [{ x: 1, z: 0 }, { x: 0, z: 1 }, u, v]) {
    const runwayExtent = halfLength * Math.abs(u.x * axis.x + u.z * axis.z)
      + halfWidth * Math.abs(v.x * axis.x + v.z * axis.z);
    const hullExtent = (solid.levelBox.hx + clearance) * Math.abs(axis.x)
      + (solid.levelBox.hz + clearance) * Math.abs(axis.z);
    if (Math.abs(dx * axis.x + dz * axis.z) > runwayExtent + hullExtent) return false;
  }
  return true;
}

test('four inward Jump-Ring gates retain clear 260 by 120 WU runways inside the room', () => {
  const at = { x: 970, z: -360 };
  const level = spaceLevelFor(ARENA, at);
  assert.deepEqual(level.gates.map((gate) => [gate.pos.x - at.x, gate.pos.z - at.z, gate.dir.x, gate.dir.z]), [
    [0, -1540, 0, 1], [900, -1540, -0.15, 0.99], [0, 1540, 0, -1], [-2140, 0, 1, 0],
  ]);
  for (const gate of level.gates) {
    assert.equal(gate.runwayWu, 300);
    const length = Math.hypot(gate.dir.x, gate.dir.z);
    const ux = gate.dir.x / length;
    const uz = gate.dir.z / length;
    for (const distance of [0, 260]) {
      for (const side of [-60, 60]) {
        const x = gate.pos.x + ux * distance - uz * side;
        const z = gate.pos.z + uz * distance + ux * side;
        assert.ok(Math.abs(x - at.x) <= level.halfX && Math.abs(z - at.z) <= level.halfZ,
          `${gate.id} keeps every runway corner inside the room`);
      }
    }
    for (const solid of level.solids) {
      assert.equal(runwayOverlapsSolid(gate, solid), false, `${gate.id} runway clears ${solid.id}`);
    }
  }
});

test('every phase keeps the core and annular shelf fixed in two slots, with a calm launch saddle', () => {
  const at = { x: 1300, z: -840 };
  const level = spaceLevelFor(ARENA, at);
  for (const arenaPhase of SURVIVAL_ARENA_PHASES) {
    const install = planLagrangeSpaceInstall({ arenaPhase, at, lane: { x: 0, z: -1 }, spin: 2 });
    assert.equal(install.fields.length, 2, `${arenaPhase}: the room has one core and one shelf, never moving pylons`);
    const [core, shelf] = install.fields;
    assert.deepEqual(core.center, { x: at.x - 1050, z: at.z });
    assert.equal(core.kind, 'well');
    assert.equal(core.radius, 1050);
    assert.equal(core.strength, arenaPhase === 'shutter_slow' ? 65 : 185);
    assert.equal(core.falloff, 1.15);
    assert.deepEqual(shelf.center, { x: at.x + 2150, z: at.z + 180 });
    assert.equal(shelf.kind, 'well');
    assert.equal(shelf.radius, 1950);
    assert.equal(shelf.strength, 135);
    assert.equal(shelf.falloff, 1.2);
    assert.equal(shelf.innerRadius, 960);
    assert.equal(shelf.innerSoft, 220);
    assert.ok(spaceFieldPullAt(install.fields, level.start).magnitude < 1e-6,
      `${arenaPhase}: the launch saddle is calm`);
    assert.deepEqual(install.fields, planLagrangeSpaceInstall({
      arenaPhase, at, lane: { x: -1, z: 0 }, across: { x: 0, z: -1 }, spin: 5,
    }).fields, 'arrival bearings never move the room law');
  }
});

test('authored coordinates stay local and materialize once at the fixed room anchor', () => {
  const at = { x: 760, z: -530 };
  const local = LAGRANGE_SPACE_LEVEL({ at });
  const world = spaceLevelFor(ARENA, at);
  assert.deepEqual(local.start, LAGRANGE_START);
  assert.deepEqual(world.start, { x: LAGRANGE_START.x + at.x, z: LAGRANGE_START.z + at.z });
  for (let i = 0; i < local.setpieces.length; i++) {
    assert.equal(world.setpieces[i].prop.x, local.setpieces[i].prop.x + at.x);
    assert.equal(world.setpieces[i].prop.z, local.setpieces[i].prop.z + at.z);
  }
  for (let i = 0; i < local.solids.length; i++) {
    assert.equal(world.solids[i].pos.x, local.solids[i].pos.x + at.x);
    assert.equal(world.solids[i].pos.z, local.solids[i].pos.z + at.z);
  }
  assert.equal(world.fieldSpot(at.x - 1050, at.z, 0), false, 'the core is never a debris seat');
  assert.equal(world.fieldSpot(at.x + 2150, at.z + 180, 0), false, 'the planet body is never a debris seat');
  assert.equal(world.fieldSpot(at.x + 240, at.z + 180, 20), false, 'the annular pull is not a calm debris seat');
  assert.equal(world.fieldSpot(at.x + LAGRANGE_START.x, at.z + LAGRANGE_START.z, 0), true);
});

test('the shelf uses the existing annular kernel: a calm interior, softened limb and bounded pull', () => {
  const field = normalizeField(planLagrangeSpaceInstall({ arenaPhase: 'idle' }).fields[1]);
  const accelerationAt = (distance) => fieldRawAcceleration(field,
    field.center.x - distance, field.center.z, { ax: 0, az: 0 });
  for (const distance of [0, 959, 960, 1950, 2000]) {
    const acceleration = accelerationAt(distance);
    assert.equal(Math.hypot(acceleration.ax, acceleration.az), 0,
      `distance ${distance} is outside the active annulus`);
  }
  const justInside = accelerationAt(961);
  const lip = accelerationAt(1070);
  assert.ok(justInside.ax > 0 && justInside.ax < lip.ax,
    'the 220 WU inner softness raises the pull gradually toward the hot limb');
  assert.equal(Math.abs(lip.az), 0);
  assert.ok(accelerationAt(1600).ax > 0, 'the shelf pulls inward across its outer annulus');
});

test('the inner throat is a 60 WU crusher at the room core, with strength 780', () => {
  const at = { x: 600, z: -420 };
  const throat = lagrangeInnerThroat(at);
  assert.equal(throat.kind, 'crusher');
  assert.deepEqual(throat.pos, { x: at.x + LAGRANGE_CORE.x, z: at.z + LAGRANGE_CORE.z });
  assert.equal(throat.radius, 60);
  assert.equal(throat.strength, 780);
  const install = planLagrangeSpaceInstall({ arenaPhase: 'idle', at });
  assert.deepEqual(install.innerThroat, throat,
    'the throat descriptor is kept separate until the shared crusher owner supports a radial throat');
  for (const distance of [0, 59.999, 60]) {
    const reading = lagrangeInnerThroatRead({ x: throat.pos.x + distance, z: throat.pos.z }, at);
    assert.equal(reading.inside, true, `distance ${distance} is inside the throat`);
    assert.equal(reading.strength, 780);
  }
  const outside = lagrangeInnerThroatRead({ x: throat.pos.x + 60.001, z: throat.pos.z }, at);
  assert.equal(outside.inside, false);
  assert.equal(outside.strength, 0);
  assert.equal(lagrangeInnerThroatRead(null, at).inside, false);
  assert.ok(install.toys.some((toy) => toy.kind === 'furnace'), 'the shelf has its reentry-burn hazard');
});

test('the 1.6x slingshot reading requires tangential motion in the inclusive 350..750 WU band', () => {
  const at = { x: -270, z: 390 };
  const readAt = (distance, vel) => lagrangeSlingshotRead({
    at, pos: { x: at.x + LAGRANGE_CORE.x + distance, z: at.z + LAGRANGE_CORE.z }, vel,
  });
  for (const distance of [350, 500, 750]) {
    const reading = readAt(distance, { x: 0, z: 100 });
    assert.equal(reading.inBand, true);
    assert.equal(reading.multiplier, 1.6);
    near(reading.tangentSpeed, 100, 'tangent speed');
    near(reading.radialSpeed, 0, 'radial speed');
    assert.equal(readAt(distance, { x: 0, z: -100 }).multiplier, 1.6, 'either orbit direction counts');
    assert.equal(readAt(distance, { x: 100, z: 0 }).multiplier, 1, 'radial motion is not a slingshot');
    assert.equal(readAt(distance, { x: 0, z: 0 }).multiplier, 1, 'rest is not a slingshot');
  }
  for (const distance of [0, 349.999, 750.001, 1050]) {
    assert.equal(readAt(distance, { x: 0, z: 100 }).multiplier, 1, `distance ${distance} lies outside the band`);
  }
});

function readApproachChevron(batch, index, arm, length) {
  batch.getMatrixAt(index, arm);
  near(Math.hypot(arm.elements[0], arm.elements[1], arm.elements[2]), length, 'first chevron arm length');
  const tip = new Vector3(0.5, 0, 0).applyMatrix4(arm);
  const heading = new Vector3(1, 0, 0).transformDirection(arm);
  batch.getMatrixAt(index + 1, arm);
  near(Math.hypot(arm.elements[0], arm.elements[1], arm.elements[2]), length, 'second chevron arm length');
  assert.ok(tip.distanceTo(new Vector3(0.5, 0, 0).applyMatrix4(arm)) < 1e-4);
  heading.add(new Vector3(1, 0, 0).transformDirection(arm)).normalize();
  return { tip, heading };
}

function assertApproachChevrons(stage) {
  const batch = stage.root.getObjectByName('space-arena-buoy-pips');
  const first = stage.diagnostics().buoys;
  const runwayArms = 4;
  const branchArms = 6;
  const westArms = runwayArms + 2 * branchArms;
  const coveArms = 8;
  const returnArms = 16;
  assert.equal(batch.count - first, westArms + coveArms + returnArms, 'all three routes share the perimeter draw');
  const level = spaceLevelFor(ARENA);
  const gate = level.gates.find(value => value.id === 'crucible-gate-west');
  const arm = new Matrix4();
  let runwayTip = gate.pos;
  for (let i = 0; i < runwayArms; i += 2) {
    const { tip, heading } = readApproachChevron(batch, first + i, arm, 24);
    near(tip.z, gate.pos.z, 'the shared west trail follows the gate runway');
    near(heading.x, 1, 'the shared marker points into the room');
    assert.ok(tip.x > runwayTip.x);
    for (const hull of level.solids) {
      assert.equal(runwayOverlapsSolid({ pos: runwayTip, dir: gate.dir }, hull, (tip.x - runwayTip.x) / 2, 0, 60),
        false, `the shared runway stays at least 60 WU clear of ${hull.id}`);
    }
    runwayTip = tip;
  }
  for (const side of [-1, 1]) {
    const tips = [];
    const headings = [];
    for (let i = 0; i < branchArms; i += 2) {
      const index = first + runwayArms + (side < 0 ? 0 : branchArms) + i;
      const { tip, heading } = readApproachChevron(batch, index, arm, 24);
      assert.ok(tip.z * side > 0, 'each chevron stays on its gate flank');
      tips.push(tip);
      headings.push(heading);
    }
    let from = runwayTip;
    for (let i = 0; i < tips.length; i++) {
      const tip = tips[i];
      const dir = { x: tip.x - from.x, z: tip.z - from.z };
      const halfLength = Math.hypot(dir.x, dir.z) / 2;
      assert.ok(dir.x > 0, 'the trail leads inward from the west gate');
      for (const hull of level.solids) {
        assert.equal(runwayOverlapsSolid({ pos: from, dir }, hull, halfLength, 0, 60), false,
          `the centerline stays at least 60 WU clear of ${hull.id}`);
      }
      const nextHeading = i + 1 < tips.length
        ? tips[i + 1].clone().sub(tip).normalize()
        : new Vector3(dir.x, 0, dir.z).normalize();
      assert.ok(headings[i].dot(nextHeading) > 0.999, 'the marker points along the next leg');
      from = tip;
    }
    const skim = lagrangeSlingshotRead({ pos: from, vel: headings.at(-1) });
    assert.ok(skim.inBand);
    near(skim.radialSpeed, 0, 'the final marker points along the tangent to the core');
  }

  const cove = level.debrisPockets.find(pocket => pocket.id === 'crucible-cove-south');
  const coveApproach = [];
  for (let offset = 0; offset < coveArms; offset += 2) {
    coveApproach.push(readApproachChevron(batch, first + westArms + offset, arm, 9));
  }
  const firstTip = coveApproach[0].tip;
  assert.ok(Math.hypot(firstTip.x - level.start.x, firstTip.z - level.start.z) < 90,
    'the first chevron is near the opening ship');
  assert.ok(firstTip.x - level.start.x > 35 && firstTip.z - level.start.z > 35,
    'the first chevron sits off the centre sightlines');
  let from = level.start;
  for (const [index, { tip, heading }] of coveApproach.entries()) {
    const remaining = Math.hypot(tip.x - cove.x, tip.z - cove.z);
    assert.ok(remaining < Math.hypot(from.x - cove.x, from.z - cove.z));
    assert.ok(remaining > cove.radius + 30, 'the trail stops clear of the boulder seats');
    const next = coveApproach[index + 1]?.tip || cove;
    const nextHeading = new Vector3(next.x - tip.x, 0, next.z - tip.z).normalize();
    assert.ok(heading.dot(nextHeading) > 0.999, 'the marker points toward the next leg or the cove');
    const dir = { x: tip.x - from.x, z: tip.z - from.z };
    const halfLength = Math.hypot(dir.x, dir.z) / 2;
    for (const hull of level.solids) {
      assert.equal(runwayOverlapsSolid({ pos: from, dir }, hull, halfLength, 0, 60), false,
        `the ore approach stays at least 60 WU clear of ${hull.id}`);
    }
    from = tip;
  }

  // Read the drawn route, including the corner off the supply trail and
  // the whole keel crossing. The bigger double arrow must offer a real sling.
  const back = [];
  for (let i = 0; i < returnArms; i += 2) {
    const marker = readApproachChevron(batch, first + westArms + coveArms + i, arm, i < returnArms - 4 ? 10 : 15);
    const { tip, heading } = marker;
    const dir = { x: tip.x - from.x, z: tip.z - from.z };
    assert.ok(dir.x < 0 && heading.x < 0 && tip.y < 0, 'the low return points west under the tow');
    if (back.length) assert.ok(back.at(-1).heading.dot(new Vector3(dir.x, 0, dir.z).normalize()) > 0.999);
    const halfLength = Math.hypot(dir.x, dir.z) / 2;
    for (const hull of level.solids) {
      assert.equal(runwayOverlapsSolid({ pos: from, dir }, hull, halfLength, 0, 60), false,
        `the return leaves clearance for a loaded swing past ${hull.id}`);
    }
    back.push(marker);
    from = tip;
  }
  assert.ok(back.at(-1).tip.distanceTo(back.at(-2).tip) < 30);
  for (const { tip, heading } of back.slice(-2)) {
    // A long tow can trail the ship. Allow a late cut too, 0.3 s at 600 WU/s.
    for (const trail of [-180, 0, 60, 120]) {
      const pos = tip.clone().addScaledVector(heading, -trail);
      assert.equal(lagrangeSlingshotRead({ pos, vel: heading }).multiplier, 1.6);
      assert.ok(startLagrangeRide(pos.x - LAGRANGE_CORE.x, pos.z - LAGRANGE_CORE.z,
        heading.x * 600, heading.z * 600), 'the physical release owner admits the ride');
    }
  }
}

test('Lagrange launch-to-cove chevrons share the west trail batch and clear the authored hulls', () => {
  const stage = createLagrangeSet(new Group());
  try {
    assertApproachChevrons(stage);
  } finally {
    stage.dispose();
  }
});

test('the shared stage mounts the shelf, vortex, rim, gate approaches and the core’s own lights', async () => {
  const scene = new Group();
  const loaded = [];
  const lights = [];
  let releaseLoads;
  const loading = new Promise((resolve) => { releaseLoads = resolve; });
  const stage = createLagrangeSet(scene, {
    renderer: {},
    loadPart: async (file) => { loaded.push(file); await loading; return null; },
    nocturne: {
      createLight(id, kind, options) {
        const light = { id, kind, options, position: new Vector3(), color: new Color(), disposed: 0,
          dispose() { this.disposed++; } };
        lights.push(light);
        return light;
      },
    },
  });
  try {
    assert.equal(stage.root.parent, scene);
    const body = stage.root.getObjectByName('space-arena-planet-body');
    assert.ok(body);
    assert.deepEqual([body.position.x, body.position.z], [2150, 180]);
    assert.deepEqual(body.scale.toArray(), [980, 980, 980]);
    assert.equal(body.position.y + body.scale.y, -60, 'the scorched shelf stays below flight across the east lane');
    assert.deepEqual(body.parent.children, [body], 'the planet shades its rim in its single opaque mesh');
    assert.equal(body.material.transparent, false);
    assert.equal(body.frustumCulled, true);
    const core = stage.root.getObjectByName('space-arena-singularity');
    assert.deepEqual(core.position.toArray(), [-1050, 0, 0]);
    const well = core.getObjectByName('space-arena-well');
    const wrecks = core.getObjectByName('space-arena-wrecks');
    assert.equal(core.children.length, 3, 'the well, the wrecks and whatever is falling in');
    assert.equal(wrecks.material.transparent, false);
    const heights = wrecks.geometry.getAttribute('position');
    const { index, attributes } = wrecks.geometry;
    assert.ok(index.array instanceof Uint16Array);
    assert.deepEqual([...index.array.subarray(0, 6)], [0, 2, 1, 2, 3, 1], 'keep the two ordered triangles of a box face');
    const bytes = Object.values(attributes).reduce((n, attr) => n + attr.array.byteLength, index.array.byteLength);
    assert.ok(bytes < index.count * 44 * 0.8, 'save at least a fifth of the expanded position, normal, paint and motion stream');
    const { normal, color, uv } = attributes;
    assert.equal(index.count % 3, 0);
    for (let i = 0; i < index.count; i += 3) {
      const a = index.array[i];
      for (let j = i + 1; j < i + 3; j++) {
        const b = index.array[j];
        if (a >= heights.count || b >= heights.count || a === b
          || normal.getX(a) !== normal.getX(b) || normal.getY(a) !== normal.getY(b) || normal.getZ(a) !== normal.getZ(b)
          || color.getX(a) !== color.getX(b) || color.getY(a) !== color.getY(b) || color.getZ(a) !== color.getZ(b)
          || uv.getX(a) !== uv.getX(b) || uv.getY(a) !== uv.getY(b)) {
          assert.fail('wreck face crosses a flat normal, paint or orbit seam at corner ' + i);
        }
      }
    }
    let highest = -Infinity;
    for (let i = 0; i < heights.count; i++) highest = Math.max(highest, heights.getY(i));
    assert.ok(highest <= WRECK_CEILING_Y, 'nothing solid-looking comes up to flight height: ' + highest);
    const versions = [well, wrecks].map(mesh => mesh.geometry.getAttribute('position').version);
    const geometryKinds = new Set();
    stage.root.traverse((node) => { if (node.geometry) geometryKinds.add(node.geometry.type); });
    for (const kind of geometryKinds) {
      assert.ok(stageGeometryKinds().includes(kind), `${kind} is covered by the pure geometry audit`);
      assert.doesNotMatch(kind, /RingGeometry|TorusGeometry/);
    }
    assert.equal(stage.root.getObjectByName('space-arena-thermal-plume'), undefined);
    assert.equal(stage.diagnostics().gates, 4);
    assert.equal(stage.diagnostics().setpieces, 29, 'the stage queues all eighteen rim placements with the room set');
    assert.ok(loaded.some((file) => file.endsWith('place_gate_jump_ring.glb')));
    assert.ok(loaded.some((file) => file.endsWith('place_interdiction_buoy.glb')));
    assert.deepEqual(lights.map((light) => light.options.color), [0xcfe4ff, 0x9bc8ff]);
    const falling = core.getObjectByName('space-arena-swallowed');
    assert.equal(falling.count, 0);
    falling.computeBoundingSphere(); // A warm draw may have measured the empty pool.
    assert.equal(stage.swallow({ x: -1250, z: 40, scale: 40 }), true, 'a swallowed hull plays its ghost');
    for (const light of lights) assert.equal(light.options.stationary, true);
    let ready = false;
    void stage.ready.then(() => { ready = true; });
    await Promise.resolve();
    assert.equal(ready, false, 'the loading veil waits for authored assets');
    releaseLoads();
    await stage.ready;
    stage.center.x = 90;
    stage.center.z = -140;
    stage.frame(1 / 60, { motionReduce: true, flashReduce: true });
    assert.equal(falling.count, 1);
    assert.equal(falling.instanceMatrix.updateRanges[0].count, 16);
    assert.ok(falling.boundingSphere.containsPoint(new Vector3().setFromMatrixPosition(
      new Matrix4().fromArray(falling.instanceMatrix.array))));
    assert.deepEqual(stage.root.position.toArray(), [90, 0, -140]);
    near(wrecks.material.uniforms.uClock.value, 1 / 240, 'reduced motion still turns the well, slower', 1e-7);
    assert.deepEqual([well, wrecks].map(mesh => mesh.geometry.getAttribute('position').version), versions,
      'the orbits need no upload');
    const quiet = { throat: well.material.uniforms.uThroat.value, light: lights[0].intensity };
    for (let i = 0; i < 120; i++) stage.frame(1 / 60, { starFill: 1 });
    assert.equal(falling.visible, false);
    assert.equal(falling.count, 0);
    const quietVersion = falling.instanceMatrix.version;
    stage.frame(0, { starFill: 1 });
    assert.equal(falling.instanceMatrix.version, quietVersion);
    stage.swallow({ x: -920, z: -140, scale: 20 });
    stage.frame(0, { starFill: 1 });
    assert.equal(falling.count, 1);
    near(falling.instanceMatrix.array[12], 40, 'a new drop in the second pool slot draws in the first row');
    assert.ok(falling.boundingSphere.containsPoint(new Vector3(40, 0, 0)));
    assert.ok(well.material.uniforms.uThroat.value > quiet.throat * 2.4, 'the mouth you see is the mouth that swallows');
    assert.ok(lights[0].intensity > quiet.light * 2 && lights[0].color.r > lights[0].color.b, 'and the room goes warm');
    // A load on its way round, let go 500 from the core: its wake comes up behind it and goes when it is lost.
    const load = { alive: true, pos: { x: 90 - 1050 + 500, z: -140 } };
    stage.ride(load, { from: 500, way: 1 });
    for (let i = 1; i <= 60; i++) {
      const lap = i / 60, r = lagrangeRidePath(500, lap);
      load.pos.x = 90 - 1050 + Math.cos(lap) * r; load.pos.z = -140 + Math.sin(lap) * r;
      stage.frame(1 / 60, {});
    }
    const wake = well.material.uniforms.uRide.value;
    near(wake.x, 1, 'the wake starts at the load', 1e-6);
    near(wake.y, 1, 'and reaches back to where it was let go', 1e-6);
    near(well.material.uniforms.uPath.value.y, 0, 'on the path it is riding', 1e-6);
    assert.ok(wake.w > 0.9);
    load.alive = false;
    for (let i = 0; i < 120; i++) stage.frame(1 / 60, {});
    assert.equal(wake.w, 0);
    assert.equal(lights[0].position.x, -960, 'light and visible core follow the same room root');
    assert.equal(lights[0].position.z, -140);
  } finally {
    releaseLoads();
    await stage.ready;
    stage.dispose();
    stage.dispose();
  }
  assert.equal(scene.children.length, 0);
  for (const light of lights) assert.equal(light.disposed, 1, 'stage teardown releases each light once');
});
