import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';

import { auditSpaceLevel } from '../src/contracts/spaceLevelAudit.js';
import { mulberry32 } from '../src/core/rng.js';
import {
  CRYO_CHANNELS, CRYO_FLOOR_PLAN, CRYO_ISLANDS, CRYO_PLUME,
  CRYO_PROP_DOCKS, CRYO_SPACE_LEVEL, CRYO_START,
} from '../src/data/cryoLevel.js';
import { SWARM_ARCADE_SEEDS } from '../src/data/swarmLadder.js';
import { SURVIVAL_ARENA_PHASES } from '../src/data/survivalWaves.js';
import { planSpaceDebris, spaceFieldPullAt, spaceLevelFor } from '../src/data/swarmSpaceLevels.js';
import { CRYO_LOCK_STATUS_ID } from '../src/combat/cryoLock.js';
import { THERMAL_SHOCK_IMPULSE } from '../src/combat/thermalShock.js';
import {
  applyCryoDrift, cryoZoneAt, planCryoInstall, planCryoSpaceInstall,
} from '../src/systems/cryoDriftArena.js';
import { ICE_CEILING_Y } from '../src/render/arenaSets/cryoIce.js';
import { createCryoSet, stageGeometryKinds } from '../src/render/arenaSets/cryoSet.js';
import { createSpaceArenaPrecompileGroup } from '../src/render/arenaSets/spaceArenaKit.js';

const ARENA = 'cryo_drift';
const ANCHORS = [{ x: 0, z: 0 }, { x: 1600, z: -900 }, { x: 820, z: -520 }];
const worldPoint = (point, at) => ({ x: point.x + at.x, z: point.z + at.z });

function hullDistance(point, solid) {
  const dx = point.x - solid.pos.x;
  const dz = point.z - solid.pos.z;
  if (solid.kind === 'setpiece') return Math.hypot(dx, dz) - solid.radius;
  return Math.hypot(Math.max(0, Math.abs(dx) - solid.levelBox.hx),
    Math.max(0, Math.abs(dz) - solid.levelBox.hz));
}

test('Cryo Graveyard passes the space audit at the origin and translated run anchors', () => {
  for (const at of ANCHORS) {
    const level = spaceLevelFor(ARENA, at);
    const report = auditSpaceLevel({
      levelPlan: level, planInstall: planCryoSpaceInstall, floorPlan: CRYO_FLOOR_PLAN,
      createStage: () => ({ geometryKinds: stageGeometryKinds() }),
    });
    assert.equal(report.ok, true, report.issues.join('\n'));
    assert.deepEqual(report.metrics, {
      solids: 42, gates: 4, debrisPockets: 3, looseDebris: 14, shops: 8,
      lanes: 2, routedLanes: 0, fieldSlots: 2, toys: 2, lights: 4,
    });
    assert.equal(level.floorGravity, false);
    assert.equal(level.omitDeck, true);
    assert.equal(level.halfX, 2100);
    assert.equal(level.halfZ, 1600);
    assert.equal('planInstall' in level, false, 'the level owns geometry; the system owns the law');
    for (const solid of level.solids) {
      assert.ok(hullDistance(level.start, solid) >= 140, `${solid.id}: full collider clears the warm start`);
      for (const pad of [...CRYO_FLOOR_PLAN.wallGuns, ...CRYO_FLOOR_PLAN.taps,
        CRYO_FLOOR_PLAN.forge, ...CRYO_FLOOR_PLAN.crateSpots]) {
        assert.ok(hullDistance({ x: at.x + pad.dx, z: at.z + pad.dz }, solid) >= 64,
          `${pad.id || 'crate'} clears the full ${solid.id} collider by 64 WU`);
      }
    }
  }
  const local = CRYO_SPACE_LEVEL({ at: ANCHORS[1] });
  assert.deepEqual(local.start, CRYO_START, 'authored coordinates remain local before spaceLevelFor translates');
  // The corridor's behaviour-bearing shape is its a/b segment + halfWidth (the renderer
  // and spaceLevelFor translator read those); a dead `box` mirror was dropped from the
  // authored level, so pin the segment the consumers actually use.
  assert.deepEqual(local.corridors[0], {
    id: 'cathedral-corridor', a: { x: -300, z: -940 }, b: { x: 300, z: -940 }, halfWidth: 110,
  });
});

test('the warm launch lip has full helm, and all three 650 WU channels preserve cold coast velocity', () => {
  assert.deepEqual(CRYO_START, { x: -820, z: 520 });
  assert.deepEqual(CRYO_ISLANDS.liner, { x: -1120, z: 760, warmRadius: 420 });
  for (const at of ANCHORS) {
    const level = spaceLevelFor(ARENA, at);
    const room = planCryoInstall({ arenaPhase: 'idle', at });
    assert.equal(level.zoneAt(level.start.x, level.start.z), 'insulated');
    assert.equal(cryoZoneAt(room, level.start), 'insulated');
    const warm = applyCryoDrift({ pos: level.start, vx: 37.125, vz: -23.5, statuses: [] }, room);
    assert.equal(warm.controlScale, 1, 'a fresh launch starts with 100% thruster grip');
    assert.deepEqual(warm.statuses, []);
    for (const channel of CRYO_CHANNELS) {
      assert.equal(channel.halfX * 2, 650);
      assert.equal(channel.halfZ * 2, 1800);
      const pos = worldPoint(channel, at);
      const cold = applyCryoDrift({ pos, vx: 37.125, vz: -23.5, statuses: [] }, room);
      assert.equal(cold.zone, 'cold');
      assert.equal(cold.vx, 37.125, 'cold copies horizontal momentum exactly');
      assert.equal(cold.vz, -23.5, 'cold copies longitudinal momentum exactly');
      assert.equal(cold.controlScale, 0.35);
    }
    assert.equal(cryoZoneAt(room, worldPoint({ x: 1900, z: 1200 }, at)), 'cold',
      'the room extends beyond the retired 420 WU circular field');
    assert.equal(cryoZoneAt(room, worldPoint({ x: 2101, z: 0 }, at)), 'outside');
  }
});

test('the detached liner sections leave a flyable breach within the warm pocket', () => {
  for (const at of ANCHORS) {
    const level = spaceLevelFor(ARENA, at);
    const bow = level.solids.find(solid => solid.spaceStructure === 'liner-bow');
    const stern = level.solids.find(solid => solid.spaceStructure === 'liner-hulk');
    assert.ok(hullDistance(bow.pos, stern) - bow.radius >= 60);
    const gap = { x: (bow.pos.x + stern.pos.x) / 2, z: (bow.pos.z + stern.pos.z) / 2 };
    assert.equal(level.zoneAt(gap.x, gap.z), 'insulated');
  }
});

test('three calm pockets reserve launch mass and keep zero ambient pull', () => {
  const level = spaceLevelFor(ARENA);
  assert.equal(level.maxDebris, 14);
  assert.deepEqual(level.debrisPockets.map(({ x, z, radius, count, pull, material }) => (
    { x, z, radius, count, pull, material }
  )), [
    { x: -640, z: 360, radius: 130, count: 7, pull: 0, material: 'cryo' },
    { x: 680, z: 420, radius: 150, count: 4, pull: 0, material: 'cryo' },
    { x: 0, z: -600, radius: 150, count: 4, pull: 0, material: 'cryo' },
  ]);
  for (const phase of SURVIVAL_ARENA_PHASES) {
    const { fields } = planCryoSpaceInstall({ arenaPhase: phase });
    for (const pocket of level.debrisPockets) {
      for (const [dx, dz] of [[0, 0], [-150, 0], [150, 0], [0, -150], [0, 150]]) {
        assert.equal(spaceFieldPullAt(fields, { x: pocket.x + dx, z: pocket.z + dz }).magnitude, 0);
      }
    }
  }
  const makePlan = () => planSpaceDebris(level, {
    want: level.maxDebris, rng: mulberry32(SWARM_ARCADE_SEEDS[ARENA]),
  });
  const rocks = makePlan();
  assert.deepEqual(rocks, makePlan(), 'the authored arcade seed produces a repeatable pocket layout');
  assert.equal(rocks.length, 14);
  for (const pocket of level.debrisPockets) {
    assert.equal(rocks.filter((rock) => rock.pocketId === pocket.id).length, pocket.id === 'cryo-pocket-start' ? 7 : (pocket.id === 'cryo-lip-se' ? 4 : 3));
  }
  for (const rock of rocks) {
    assert.ok(rock.material === 'cryo' || rock.material === 'debris');
    assert.equal(level.fieldSpot(rock.x, rock.z, rock.radius), true);
    for (const solid of level.solids) assert.ok(hullDistance(rock, solid) >= rock.radius + 24);
  }
  assert.equal(level.fieldSpot(0, 0, 20), false, 'loose matter belongs in the calm pockets');
});

test('the cathedral and both measured long-plate walls leave exactly 220 WU open around the Forge', () => {
  const level = spaceLevelFor(ARENA);
  const cathedral = level.setpieces.find((piece) => piece.id === 'place_landmark_wreck_cathedral');
  const plates = level.setpieces.filter((piece) => piece.id === 'place_ceres_second_measure_long_plate');
  assert.equal(cathedral.toys.length, 2);
  assert.equal(plates.length, 2);
  const walls = [...cathedral.toys, ...plates.flatMap((piece) => piece.toys)];
  assert.equal(new Set(walls.map((wall) => wall.id)).size, 4, 'repeated wall assets have distinct collider ids');
  for (const wall of walls) {
    assert.equal(wall.solid, true);
    assert.ok(level.solids.includes(wall) || level.solids.some((solid) => solid.id === wall.id));
    const innerFace = wall.pos.z - Math.sign(wall.pos.z + 940) * wall.levelBox.hz;
    assert.ok(Math.abs(Math.abs(innerFace + 940) - 110) < 1e-9);
  }
  for (let x = -260; x <= 260; x += 20) {
    for (const solid of level.solids) {
      assert.ok(hullDistance({ x, z: -940 }, solid) >= 110 - 1e-9,
        `${solid.id} leaves the full corridor centreline clear`);
    }
  }
  assert.deepEqual(CRYO_FLOOR_PLAN.forge, { id: 'cryo-forge', dx: 0, dz: -940 });
});

test('the authored plume contains its midpoint, excludes the origin, and spends a pure frozen entry once', () => {
  for (const at of ANCHORS) {
    const level = spaceLevelFor(ARENA, at);
    const room = planCryoInstall({ arenaPhase: 'idle', at });
    const pos = worldPoint({ x: 690, z: 380 }, at);
    assert.equal(level.zoneAt(pos.x, pos.z), 'hot');
    assert.equal(cryoZoneAt(room, pos), 'hot');
    assert.equal(level.zoneAt(at.x, at.z), 'cold');
    assert.equal(CRYO_PLUME.width, 150);
    const body = { id: 'frozen-hull', pos, vx: -45, vz: 12, statuses: [CRYO_LOCK_STATUS_ID] };
    const shocked = applyCryoDrift(body, room);
    assert.equal(shocked.shock?.ok, true);
    assert.ok(Math.abs(Math.hypot(shocked.vx - body.vx, shocked.vz - body.vz)
      - THERMAL_SHOCK_IMPULSE) < 1e-9, 'the canonical shock adds bounded delta-v without erasing coast');
    const held = applyCryoDrift({ ...body, ...shocked }, room);
    assert.equal(held.shock, null, 'the consumed freeze cannot react again without another cold exposure');
    assert.deepEqual(body.statuses, [CRYO_LOCK_STATUS_ID], 'the pure resolver leaves its input unchanged');
  }
});

test('every authored phase installs the same map, two zero-strength markers and two clear towable docks', () => {
  for (const at of ANCHORS) {
    const level = spaceLevelFor(ARENA, at);
    const heat = CRYO_PROP_DOCKS.heat;
    assert.ok(Math.hypot(heat.x - CRYO_START.x, heat.z - CRYO_START.z) < 150);
    assert.ok(Math.hypot(heat.x - CRYO_ISLANDS.liner.x, heat.z - CRYO_ISLANDS.liner.z) < CRYO_ISLANDS.liner.warmRadius);
    for (const arenaPhase of SURVIVAL_ARENA_PHASES) {
      const args = { arenaPhase, at, lane: { x: 0, z: -1 }, across: { x: 1, z: 0 }, spin: 2.3 };
      const room = planCryoSpaceInstall(args);
      assert.deepEqual(planCryoInstall(args), room, 'the runtime and audit install one authored law');
      assert.equal(room.fields.length, 2);
      assert.ok(room.fields.every((field) => field.strength === 0));
      assert.equal(room.toys.length, 2);
      assert.equal(room.channels.length, 3);
      for (const [index, role] of ['coolant', 'heat'].entries()) {
        const dock = worldPoint(CRYO_PROP_DOCKS[role], at);
        assert.deepEqual(room.propDocks[role], dock);
        assert.deepEqual(room.fields[index].center, dock);
        assert.deepEqual(room.toys[index].pos, dock);
        assert.equal(room.toys[index].mass, role === 'heat' ? 70 : 140);
        assert.equal(room.toys[index].dynamic, true);
        for (const solid of level.solids) assert.ok(hullDistance(dock, solid) > room.toys[index].radius);
      }
    }
  }
});

test('all four perimeter gates have inward 300 WU runways with an entirely clear 260 by 120 WU rectangle', () => {
  const level = spaceLevelFor(ARENA);
  assert.deepEqual(level.gates.map(({ pos, dir }) => ({ pos, dir })), [
    { pos: { x: 0, z: -1540 }, dir: { x: 0, z: 1 } },
    { pos: { x: 0, z: 1540 }, dir: { x: 0, z: -1 } },
    { pos: { x: -2040, z: 0 }, dir: { x: 1, z: 0 } },
    { pos: { x: 2040, z: 0 }, dir: { x: -1, z: 0 } },
  ]);
  for (const gate of level.gates) {
    assert.equal(gate.runwayWu, 300);
    const box = { x: gate.pos.x + gate.dir.x * 130, z: gate.pos.z + gate.dir.z * 130,
      hx: gate.dir.x ? 130 : 60, hz: gate.dir.z ? 130 : 60 };
    assert.ok(Math.abs(box.x) + box.hx <= level.halfX);
    assert.ok(Math.abs(box.z) + box.hz <= level.halfZ);
    for (const solid of level.solids) {
      const dx = Math.abs(solid.pos.x - box.x);
      const dz = Math.abs(solid.pos.z - box.z);
      const clear = solid.kind === 'setpiece'
        ? Math.hypot(Math.max(0, dx - box.hx), Math.max(0, dz - box.hz)) >= solid.radius
        : dx >= box.hx + solid.levelBox.hx || dz >= box.hz + solid.levelBox.hz;
      assert.ok(clear, `${gate.id} runway clears ${solid.id} over the whole rectangle`);
    }
  }
});

test('Cryo keeps the convoy and hard ice below flight, with only transparent rim mist above, and reuses its fading map', t => {
  const stage = createCryoSet(new THREE.Scene());
  t.after(() => stage.dispose());
  Object.assign(stage.center, ANCHORS[1]);
  const meshes = stage.root.children.filter(node => node.name.startsWith('cryo-'));
  assert.equal(meshes.length, 2);
  assert.ok(ICE_CEILING_Y <= -70);
  for (const mesh of meshes) {
    assert.ok(mesh.isMesh && !Array.isArray(mesh.material));
    if (mesh.name !== 'cryo-ice') {
      assert.ok(new THREE.Box3().setFromObject(mesh).max.y <= ICE_CEILING_Y + 1e-6);
      continue;
    }
    assert.equal(mesh.material.transparent, true);
    assert.equal(mesh.material.depthWrite, false);
    const { position, uv } = mesh.geometry.attributes;
    let deck = 0;
    for (let i = 0; i < position.count; i++) {
      if (uv.getX(i) > 0.5) {
        assert.ok(Math.hypot(position.getX(i), position.getZ(i)) > 1000, 'mist stays out at the rim');
      } else {
        assert.ok(position.getY(i) + mesh.position.y <= ICE_CEILING_Y + 1e-6);
        deck++;
      }
    }
    assert.equal(deck, 4);
  }
  const frost = stage.root.getObjectByName('cryo-ice').material.uniforms.uFrost;
  const { data, width, height } = frost.value.image;
  const at = (x, z) => data[Math.floor(width / 2 + x / 4) + width * Math.floor(height / 2 + z / 4)];
  const body = { id: 12, type: 'asteroid', pos: worldPoint({ x: -90, z: 2 }, stage.center) };
  stage.ice.release(body);
  body.pos.x += 180;
  stage.frame(0.1, { entities: [body] });
  assert.ok(at(2, 2) > 200, 'no gap between samples of a fast load');
  assert.equal(at(90, 10), 0);
  stage.ice.shatter({ pos: body.pos, count: 3 });
  assert.ok(at(90, 10) > 0, 'the break spreads off the track at the world hit');
  for (let i = 0; i < 180; i++) stage.frame(0.1);
  assert.ok(frost.value.image.data === data && !data.some(Boolean));
});

test('the live stage graph mounts the ice planet, amber plume and cathedral guides in its four-light stage', async () => {
  const lights = [];
  const scene = new THREE.Scene();
  const stage = createCryoSet(scene, {
    nocturne: {
      createLight(id, kind, opts) {
        const light = { id, kind, opts, position: new THREE.Vector3(), disposed: false,
          dispose() { this.disposed = true; } };
        lights.push(light);
        return light;
      },
    },
  });
  try {
    await stage.ready;
    assert.deepEqual(stage.diagnostics(), {
      arenaId: ARENA, omitDeck: true, planet: true, vortex: false, plume: true,
      gates: 4, buoys: 20, setpieces: 41, lights: 4,
    });
    const planet = stage.root.getObjectByName('space-arena-planet-body');
    assert.equal(planet.scale.x, 1150);
    assert.equal(planet.position.y + planet.scale.y, -450, 'the western limb stays below the frozen convoy');
    const plume = stage.root.getObjectByName('space-arena-thermal-plume');
    assert.equal(plume.children.length, 1, 'the thermal envelope and streak share one mesh');
    const exhaust = plume.children[0];
    const width = CRYO_PLUME.width;
    const radius = width / 2;
    const length = Math.hypot(CRYO_PLUME.to.x - CRYO_PLUME.from.x, CRYO_PLUME.to.z - CRYO_PLUME.from.z);
    exhaust.geometry.computeBoundingBox();
    const bounds = exhaust.geometry.boundingBox;
    assert.equal(bounds.max.x - bounds.min.x, width);
    assert.ok(Math.abs(bounds.max.z - bounds.min.z - (length + width)) < 1e-4,
      'rounded ends extend one hot-zone radius beyond each thermal endpoint');
    assert.equal(exhaust.material.side, THREE.FrontSide);
    assert.ok(exhaust.geometry.index.count / 3 < 288, 'the thermal body costs fewer triangles than the three double-sided tubes');
    const warmPlume = createSpaceArenaPrecompileGroup().getObjectByName('SF_Precompile_SpaceArenaPlume');
    assert.equal(warmPlume.material.vertexShader, exhaust.material.vertexShader);
    assert.equal(warmPlume.material.fragmentShader, exhaust.material.fragmentShader);
    assert.deepEqual(lights.map((light) => light.opts.color), [0xff9e42, 0xff9e42, 0xff6a24, 0x7ae2ff]);
    assert.ok(lights.every((light) => light.opts.stationary));
    stage.center.x = 1200;
    stage.center.z = -800;
    stage.frame(1 / 60, { motionReduce: true, flashReduce: true });
    assert.deepEqual(stage.root.position.toArray(), [1200, 0, -800]);
    assert.deepEqual(lights[1].position.toArray(), [80, 80, -40]);
    assert.equal(exhaust.material.uniforms.uFlicker.value, 0);
    assert.equal(exhaust.material.uniforms.uClock.value, 0.3 / 60);
    const room = planCryoSpaceInstall({ arenaPhase: 'idle', at: stage.center });
    for (const [x, z] of [[radius - 1, 0], [0, length / 2 + radius - 1]]) {
      const inside = exhaust.localToWorld(new THREE.Vector3(x, 0, z));
      const outside = exhaust.localToWorld(new THREE.Vector3(x ? x + 2 : 0, 0, z ? z + 2 : 0));
      assert.equal(cryoZoneAt(room, inside), 'hot');
      assert.equal(cryoZoneAt(room, outside), 'cold');
    }
    const pips = stage.root.getObjectByName('space-arena-gate-pips');
    assert.equal(pips.isInstancedMesh, true);
    assert.equal(pips.count, 8, 'the four corridor guides share the four gate lights’ instance batch');
    const matrix = new THREE.Matrix4();
    const guides = [4, 5, 6, 7].map(i => {
      pips.getMatrixAt(i, matrix);
      return pips.localToWorld(new THREE.Vector3().setFromMatrixPosition(matrix)).toArray();
    });
    assert.deepEqual(guides, [[900, 34, -1822.5], [900, 34, -1657.5],
      [1500, 34, -1822.5], [1500, 34, -1657.5]], 'both pairs flank the translated east–west opening');
    const buoys = stage.root.getObjectByName('space-arena-buoy-pips');
    const anchoredLevel = spaceLevelFor(ARENA, stage.center);
    const shelterNames = ['liner', 'cathedral', 'reactor'];
    const perimeter = stage.diagnostics().buoys;
    const firstLamp = perimeter + 4 * shelterNames.length;
    const firstExit = firstLamp + 9 * 2;
    assert.equal(perimeter, 20);
    assert.equal(buoys.count, firstExit + 8, 'shelters, rescue route and both exits share the perimeter draw');
    for (let i = 0; i < shelterNames.length; i++) {
      const island = worldPoint(CRYO_ISLANDS[shelterNames[i]], stage.center);
      for (let side = 0; side < 2; side++) {
        const arm = perimeter + i * 4 + side * 2;
        buoys.getMatrixAt(arm, matrix);
        const tip = buoys.localToWorld(new THREE.Vector3(0.5, 0, 0).applyMatrix4(matrix));
        const tail = buoys.localToWorld(new THREE.Vector3(-0.5, 0, 0).applyMatrix4(matrix));
        assert.equal(anchoredLevel.zoneAt(tip.x, tip.z), 'insulated');
        assert.ok(Math.hypot(tip.x - island.x, tip.z - island.z) < Math.hypot(tail.x - island.x, tail.z - island.z),
          'the lights point out of cold space and into full steering');
        assert.ok(anchoredLevel.solids.every(solid => hullDistance(tip, solid) > 24),
          'the lights lead through a free approach');
      }
    }
    function marker(i) {
      buoys.getMatrixAt(i, matrix);
      const tip = buoys.localToWorld(new THREE.Vector3(0.5, 0, 0).applyMatrix4(matrix));
      const along = new THREE.Vector3(1, 0, 0).transformDirection(matrix);
      buoys.getMatrixAt(i + 1, matrix);
      const other = buoys.localToWorld(new THREE.Vector3(0.5, 0, 0).applyMatrix4(matrix));
      assert.ok(tip.distanceTo(other) < 0.001 && tip.y < 0, 'both arms meet below the Rope');
      return { tip, along: along.add(new THREE.Vector3(1, 0, 0).transformDirection(matrix)).normalize() };
    }
    function straight(a, b) {
      for (let step = 0; step <= 24; step++) {
        const p = a.clone().lerp(b, step / 24);
        assert.notEqual(anchoredLevel.zoneAt(p.x, p.z), 'hot', 'the rescue lights avoid the exhaust');
        assert.ok(anchoredLevel.solids.every(s => hullDistance(p, s) > 40), 'a pilot fits between the wrecks');
      }
    }
    const route = Array.from({ length: 9 }, (_, i) => marker(firstLamp + 2 * i));
    const start = worldPoint(CRYO_START, stage.center);
    assert.ok(Math.hypot(start.x - route[0].tip.x, start.z - route[0].tip.z) < 90);
    for (const [i, { tip, along }] of route.entries()) {
      const next = route[i + 1]?.tip || marker(firstExit).tip.lerp(marker(firstExit + 4).tip, 0.5);
      assert.ok(along.dot(next.clone().sub(tip).normalize()) > 0.999);
      straight(tip, next);
    }
    const reactor = perimeter + 4 * shelterNames.indexOf('reactor');
    const lip = marker(reactor).tip.lerp(marker(reactor + 2).tip, 0.5);
    for (const i of [firstExit, firstExit + 2]) {
      const a = marker(i), b = marker(i + 4);
      assert.ok(a.along.dot(b.along) > 0.999 && a.tip.distanceTo(b.tip) > 90);
      const exit = a.tip.lerp(b.tip, 0.5);
      assert.equal(anchoredLevel.zoneAt(exit.x, exit.z), 'insulated', 'the turn comes at full grip');
      straight(lip, exit);
      straight(exit, exit.clone().addScaledVector(a.along, 240));
    }
    stage.root.traverse((node) => {
      if (node.geometry) {
        assert.ok(!['RingGeometry', 'TorusGeometry'].includes(node.geometry.type));
        assert.ok(stageGeometryKinds().includes(node.geometry.type), node.name + ' ' + node.geometry.type);
      }
    });
  } finally {
    stage.dispose();
  }
  assert.equal(scene.children.length, 0);
  assert.ok(lights.every((light) => light.disposed));
});
