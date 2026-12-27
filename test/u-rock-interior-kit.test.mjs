// fh2-u-rock-interior-kit — ten procedural rock-interior parts (cut bays,
// baffles, cut faces, rails, lamps, scaffold, crusher, shaft collar, conduit,
// shoring rib) load with collider ids, and the real sector load places them
// as manufactured terrain at the Ceres Abandoned Driller face and flanking
// the Charon Nest berth, with no duplicates on leave-and-return and no part
// inside the Nest visit's core clearance. Fix round: every placed part is a
// real census-backed solid body (collides + fixed physics body + skin proxy)
// through the sector load, and each site carries an authored static rock
// mass (the existing asteroid rock body) behind the kit, clear of the
// approach lane and the Nest berth core.
import assert from 'node:assert/strict';
import test from 'node:test';

import * as THREE from 'three';

import { createSimulation } from '../src/core/sim.js';
import {
  EVERYDAY_SPACE_KIT_LEGAL_IDS,
  ROCK_INTERIOR_KIT_IDS,
  ROCK_INTERIOR_KIT_MODEL_BY_ID,
  ROCK_INTERIOR_KIT_MODELS,
  ROCK_INTERIOR_ROCK_SPECS,
  everydaySpaceKitDressingForSector,
  isEverydaySpaceKitPlaceId,
  isRockInteriorKitPlaceId,
  isRockInteriorRockRow,
  rockInteriorKitRowsForSector,
} from '../src/data/everydaySpaceKitDressing.js';
import { modelTruthRow } from '../src/data/modelTruth.js';
import { NEST_VISIT, nestPosition } from '../src/data/nestVisit.js';
import { SECTOR_BY_ID } from '../src/data/sectors.js';
import {
  buildAuthoredPlaceProp,
  resolvePlaceFileForEntity,
} from '../src/render/partsLibrary.js';
import { world } from '../src/systems/world.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test('ten procedural parts, each with a collider id, a big collision radius and a glow edge', () => {
  assert.equal(ROCK_INTERIOR_KIT_MODELS.length, 10);
  assert.equal(new Set(ROCK_INTERIOR_KIT_IDS).size, 10);
  for (const model of ROCK_INTERIOR_KIT_MODELS) {
    assert.ok(model.id.startsWith('place_rockint_'), model.id);
    assert.equal(model.colliderId, `rockInterior:${model.id.replace(/^place_rockint_/, '')}`);
    // Sized to read at play zoom (the habitation lesson): radius 42-55 WU.
    assert.ok(Number.isFinite(model.radius) && model.radius >= 40, `${model.id} radius ${model.radius}`);
    assert.equal(model.family, 'rockInterior');
    assert.equal(model.anchor, 'work');
    assert.equal(model.procedural, true);
    assert.equal(isRockInteriorKitPlaceId(model.id), true);
    // Procedural parts stay out of the GLB legal pool: no file is promised.
    assert.equal(isEverydaySpaceKitPlaceId(model.id), false, model.id);
    assert.ok(!EVERYDAY_SPACE_KIT_LEGAL_IDS.includes(model.id), model.id);
  }
});

test('every part builds a lit procedural body through the real place path, with its collider id stamped', () => {
  for (const model of ROCK_INTERIOR_KIT_MODELS) {
    const entity = {
      type: 'fx', pos: { x: 0, z: 0 }, radius: model.radius,
      data: { placeId: model.id, everydaySpaceKit: true },
    };
    // No GLB resolves for a procedural part, with or without the kit flag.
    assert.equal(resolvePlaceFileForEntity(entity), null, model.id);
    assert.equal(resolvePlaceFileForEntity({ ...entity, data: { placeId: model.id } }), null, model.id);
    const root = buildAuthoredPlaceProp(entity);
    assert.ok(root, `${model.id} must build through buildAuthoredPlaceProp`);
    assert.equal(root.userData.rockInteriorKit, model.id);
    assert.equal(root.userData.colliderId, model.colliderId);
    // Named parts are indexed ranges inside a fixed material batch. Count
    // real triangles in the ranges, including each separate lit tick.
    const names = [], geometries = [];
    let glowParts = 0, triangles = 0;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
    root.traverse((obj) => {
      if (!obj.isMesh) return;
      const g = obj.geometry, { position, normal, color } = g.attributes;
      geometries.push(g);
      assert.ok(position.count && g.index.count, model.id);
      assert.equal(g.userData.spacefaceSharedAsset, true);
      assert.equal(g.groups.length, 0);
      assert.equal(obj.castShadow && obj.receiveShadow, true);
      const glow = obj.material.emissiveIntensity > 1;
      if (!glow) assert.ok(obj.material.vertexColors && color?.count === position.count);
      let end = 0;
      for (const part of g.userData.parts) {
        names.push(part.name);
        assert.equal(part.start, end, part.name);
        assert.ok(part.count >= 3 && part.count % 3 === 0, part.name);
        end += part.count;
        if (glow) glowParts++;
      }
      assert.equal(end, g.index.count);
      triangles += end / 3;
      for (let i = 0; i < end; i += 3) {
        a.fromBufferAttribute(position, g.index.getX(i));
        b.fromBufferAttribute(position, g.index.getX(i + 1));
        c.fromBufferAttribute(position, g.index.getX(i + 2));
        b.sub(a).cross(c.sub(a)).normalize();
        for (let j = i; j < i + 3; j++) {
          n.fromBufferAttribute(normal, g.index.getX(j));
          assert.ok(n.dot(b) > .8, `${model.id} degenerate or inverted face at ${i}`);
        }
      }
    });
    assert.ok(names.length >= 10 && new Set(names).size === names.length, model.id);
    assert.ok(glowParts >= 3, `${model.id} has no lit gear-tick edges (${glowParts})`);
    assert.ok(geometries.length <= 4 && triangles <= 1000, model.id);
    // The drawn span is big against its own radius, so the part reads at the
    // normal play camera instead of shrinking to a speck.
    root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(root);
    const size = bounds.getSize(new THREE.Vector3());
    const span = Math.max(size.x, size.z);
    assert.ok(span >= 1.6 * model.radius, `${model.id} span ${span.toFixed(1)} < 1.6x radius ${model.radius}`);
    assert.ok(size.y >= 0.25 * model.radius, `${model.id} too flat (height ${size.y.toFixed(1)})`);
    // Rebuild is deterministic: same part, same mesh names.
    const again = buildAuthoredPlaceProp(entity);
    let index = 0;
    again.traverse(obj => {
      if (obj.isMesh) assert.ok(obj.geometry === geometries[index++], `${model.id} stock was rebuilt`);
    });
    assert.equal(index, geometries.length);
  }
});

test('every one of the ten parts is placed by the two authored clusters', () => {
  const rng = () => 0.5;
  const ceres = everydaySpaceKitDressingForSector('sector_ceres_belt', 'belt', rng, {
    pois: [{ poiId: 'poi_driller', pos: { x: 1000, z: 2000 } }],
    wrecks: [{ poiId: 'poi_driller', pos: { x: 1000, z: 2000 } }],
  }).filter((row) => isRockInteriorKitPlaceId(row.placeId));
  const charon = rockInteriorKitRowsForSector('sector_charon_expanse', {})
    .filter((row) => isRockInteriorKitPlaceId(row.placeId));
  const placed = new Set([...ceres, ...charon].map((row) => row.placeId));
  assert.deepEqual([...placed].sort(), [...ROCK_INTERIOR_KIT_IDS].sort());
  assert.ok(ceres.some((row) => row.placeId === 'place_rockint_cut_face'), 'driller face needs its cut face');
  assert.ok(ceres.some((row) => row.placeId === 'place_rockint_bay_frame'), 'driller face needs its bay frame');
  assert.ok(charon.some((row) => row.placeId === 'place_rockint_baffle_wall'), 'Nest berth needs its baffle wall');
  assert.ok(charon.some((row) => row.placeId === 'place_rockint_support_rib'), 'Nest berth needs its shoring rib');
});

test('authored clusters need their named anchor: missing or wrong anchors invent nothing', () => {
  const rng = () => 0.5;
  assert.deepEqual(
    everydaySpaceKitDressingForSector('sector_ceres_belt', 'belt', rng, {})
      .filter((row) => isRockInteriorKitPlaceId(row.placeId)),
    [],
  );
  const wrongPoi = everydaySpaceKitDressingForSector('sector_ceres_belt', 'belt', rng, {
    pois: [{ poiId: 'poi_other', pos: { x: 0, z: 0 } }],
    wrecks: [{ poiId: 'poi_other', pos: { x: 0, z: 0 } }],
  });
  assert.ok(wrongPoi.every((row) => !isRockInteriorKitPlaceId(row.placeId)), 'wrong POI placed rock-interior rows');
  assert.deepEqual(rockInteriorKitRowsForSector('sector_helios_prime', {}), []);
});

test('no Nest-berth part sits inside the visit core clearance', () => {
  const anchor = nestPosition();
  const rows = rockInteriorKitRowsForSector('sector_charon_expanse', {});
  assert.ok(rows.length >= 5, 'Nest cluster missing');
  for (const row of rows) {
    // The clearance the real visit admission enforces (nestSiteClear):
    // core clearance + part radius + 12 WU margin.
    const clear = NEST_VISIT.coreClearance + row.radius + 12;
    assert.ok(dist(row.pos, anchor) > clear,
      `${row.placeId} at ${dist(row.pos, anchor).toFixed(0)} WU would block the Nest visit (needs > ${clear})`);
  }
});

function enterAndCollectRockInterior(sim, sectorId) {
  sim.registry.get('world').enterSector(sectorId, { placePlayer: false });
  const active = sim.state.world.sectorContents[sectorId] || {};
  const residents = [
    ...(sim.state.entityList || []),
    ...((sim.state.world && sim.state.world.dressing && sim.state.world.dressing.rows) || []),
  ];
  const shape = (ent) => ({
    placeId: String(ent.data.placeId), x: Number(ent.pos.x), z: Number(ent.pos.z), radius: ent.radius,
    collides: ent.collides === true,
    physicsBody: ent.physicsBody || null,
    collisionProxy: ent.data.collisionProxy || null,
  });
  const rows = residents
    .filter((ent) => ent && ent.data && ent.data.everydaySpaceKit === true && isRockInteriorKitPlaceId(ent.data.placeId))
    .map(shape);
  const rocks = residents
    .filter((ent) => ent && ent.data && isRockInteriorRockRow({
      placeId: ent.data.placeId, radius: ent.radius, everydaySpaceKit: ent.data.everydaySpaceKit,
    }))
    .map(shape);
  const poiPos = (poiId) => (active.pois || []).find((row) => (row.poiId || row.id) === poiId)?.pos;
  return { rows, rocks, poiPos };
}

/** Drawn silhouette (WU) of a place_asteroid_rock_a row at a live radius:
 *  census silhouette scaled by radius/entityRadius — the skin's true reach,
 *  which is what clearances must honour (the nominal radius is far bigger). */
function rockSilhouetteWu(radius) {
  const row = modelTruthRow('place_asteroid_rock_a');
  assert.ok(row, 'place_asteroid_rock_a must have a census row');
  return radius * (row.shell.silhouetteRadius / row.gameplay.entityRadius);
}

/** Fix-round solidity, copied from the habitation kit's asserts: a placed
 *  row is a real body only if it collides, carries a fixed physics body and
 *  rides its census skin through the real sector load. */
function assertSolidRow(row) {
  assert.equal(row.collides, true, `${row.placeId} must collide`);
  assert.ok(row.physicsBody && row.physicsBody.dynamic === false, `${row.placeId} must carry a fixed physics body`);
  assert.equal(row.collisionProxy, `skin:${row.placeId}`, `${row.placeId} must ride its census skin`);
}

function keyOf(row) { return `${row.placeId}@${row.x},${row.z}`; }

test('the ordinary sector load places the kit at the driller face and the Nest berth, once per visit', () => {
  // Ordinary-route reach: both are normal adventure sectors in the table.
  for (const sectorId of ['sector_ceres_belt', 'sector_charon_expanse']) {
    assert.ok(SECTOR_BY_ID.has(sectorId), `${sectorId} must be an ordinary sector`);
  }
  const sim = createSimulation({ seed: 47, systems: [world] });
  sim.state.mode = 'flight';
  const player = sim.spawn({
    type: 'ship', team: 0, alive: true, collides: false, radius: 8, mass: 1,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {},
  });
  sim.state.playerId = player.id;

  try {
    // Ceres mined face: the worked rock around the Abandoned Driller rig.
    const ceres = enterAndCollectRockInterior(sim, 'sector_ceres_belt');
    const driller = ceres.poiPos('poi_driller');
    assert.ok(driller, 'Abandoned Driller POI must exist in the loaded sector');
    assert.ok(ceres.rows.length >= 7, `driller-face cluster missing (${ceres.rows.length})`);
    assert.ok(ceres.rows.some((row) => row.placeId === 'place_rockint_cut_face'), 'driller face needs its cut face');
    assert.ok(ceres.rows.some((row) => row.placeId === 'place_rockint_rail_run'), 'driller face needs its ore rails');
    for (const row of ceres.rows) {
      assert.ok(dist(row, driller) <= 700, `${row.placeId} is not at the driller face (${dist(row, driller)})`);
      assert.equal(row.radius, ROCK_INTERIOR_KIT_MODEL_BY_ID[row.placeId].radius);
      // Fix round: real census-backed solidity through the sector load.
      assertSolidRow(row);
    }
    const ceresKeys = ceres.rows.map(keyOf);
    assert.equal(new Set(ceresKeys).size, ceresKeys.length, 'duplicate driller-face rows');

    // Charon Nest berth: manufactured terrain flanking the nursery ground,
    // outside the visit's core clearance around the anchor.
    const anchor = nestPosition();
    const charon = enterAndCollectRockInterior(sim, 'sector_charon_expanse');
    assert.ok(charon.rows.length >= 5, `Nest cluster missing (${charon.rows.length})`);
    assert.ok(charon.rows.some((row) => row.placeId === 'place_rockint_baffle_wall'), 'Nest berth needs its baffle wall');
    for (const row of charon.rows) {
      assert.ok(dist(row, anchor) > NEST_VISIT.coreClearance + row.radius + 12,
        `${row.placeId} blocks the Nest berth`);
      assert.ok(dist(row, anchor) <= 700, `${row.placeId} drifted from the Nest berth`);
      assert.equal(row.radius, ROCK_INTERIOR_KIT_MODEL_BY_ID[row.placeId].radius);
      assertSolidRow(row);
    }
    // Union across the two live clusters is the whole kit (no dead part).
    const union = new Set([...ceres.rows, ...charon.rows].map((row) => row.placeId));
    assert.deepEqual([...union].sort(), [...ROCK_INTERIOR_KIT_IDS].sort());

    // Fix round: the worked rock itself — an authored static rock mass at
    // each site, behind the kit parts, solid like everything else here.
    assert.ok(ceres.rocks.length >= 1, 'driller face has no rock mass');
    assert.ok(charon.rocks.length >= 2, `Nest berth flanks have no rock walls (${charon.rocks.length})`);
    for (const rock of [...ceres.rocks, ...charon.rocks]) {
      assertSolidRow(rock);
      const spec = [...ROCK_INTERIOR_ROCK_SPECS.sector_ceres_belt,
        ...ROCK_INTERIOR_ROCK_SPECS.sector_charon_expanse]
        .find((entry) => entry.radius === rock.radius);
      assert.ok(spec, `${rock.placeId} rock row at radius ${rock.radius} is not an authored rock-interior spec`);
    }
    const ceresRock = ceres.rocks[0];
    const bayFrame = ceres.rows.find((row) => row.placeId === 'place_rockint_bay_frame');
    assert.ok(bayFrame, 'driller face needs its bay frame');
    // Behind the bay (north-west of it in world space) and clear of the
    // approach lane from the driller rig into the bay mouth.
    assert.ok(ceresRock.z < bayFrame.z && ceresRock.x < bayFrame.x,
      'Ceres rock mass must shell the bay from behind');
    const toRig = { x: driller.x - bayFrame.x, z: driller.z - bayFrame.z };
    const toRigLen = Math.hypot(toRig.x, toRig.z);
    const bayFront = {
      x: bayFrame.x + (toRig.x / toRigLen) * 160,
      z: bayFrame.z + (toRig.z / toRigLen) * 160,
    };
    assert.ok(dist(bayFront, ceresRock) > rockSilhouetteWu(ceresRock.radius) + 40,
      'Ceres rock mass blocks the bay approach lane');
    assert.ok(dist(ceresRock, driller) > rockSilhouetteWu(ceresRock.radius) + 120,
      'Ceres rock mass swallows the Abandoned Driller rig');
    const baffle = charon.rows.find((row) => row.placeId === 'place_rockint_baffle_wall');
    const railRun = charon.rows.find((row) => row.placeId === 'place_rockint_rail_run');
    assert.ok(baffle && railRun, 'Nest berth needs its baffle wall and rail run');
    assert.ok(charon.rocks.some((rock) => rock.z < baffle.z),
      'a Nest rock wall must stand behind the baffle wall');
    assert.ok(charon.rocks.some((rock) => rock.z > railRun.z),
      'a Nest rock wall must stand behind the rail run');
    for (const rock of charon.rocks) {
      assert.ok(dist(rock, anchor) > NEST_VISIT.coreClearance + rockSilhouetteWu(rock.radius) + 12,
        'Nest rock wall intrudes on the visit core clearance');
    }
    const charonKeys = charon.rows.map(keyOf);
    assert.equal(new Set(charonKeys).size, charonKeys.length, 'duplicate Nest rows');

    // Leave and return: the same authored rows, same places, no duplicates.
    enterAndCollectRockInterior(sim, 'sector_helios_prime');
    const backCeres = enterAndCollectRockInterior(sim, 'sector_ceres_belt');
    assert.deepEqual(backCeres.rows.map(keyOf).sort(), [...ceresKeys].sort(), 'return visit changed the driller-face cluster');
    const backCharon = enterAndCollectRockInterior(sim, 'sector_charon_expanse');
    assert.deepEqual(backCharon.rows.map(keyOf).sort(), [...charonKeys].sort(), 'return visit changed the Nest cluster');
  } finally {
    sim.dispose();
  }
});
