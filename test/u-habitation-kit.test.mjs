// fh2-u-habitation-kit — twelve procedural habitation/garrison parts load
// with collider ids, and the real sector load places authored clusters at
// the Tethys Switchyard crew shack, the Niner Bastion (Dione) and two
// inhabited wrecks (Charon hab-pod, Pallas den hulk) with no duplicates on
// leave-and-return.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Triangle, Vector3 } from 'three';

import { createSimulation } from '../src/core/sim.js';
import {
  EVERYDAY_SPACE_KIT_LEGAL_IDS,
  HABITATION_KIT_IDS,
  HABITATION_KIT_MODEL_BY_ID,
  HABITATION_KIT_MODELS,
  everydaySpaceKitDressingForSector,
  isEverydaySpaceKitPlaceId,
  isHabitationKitPlaceId,
} from '../src/data/everydaySpaceKitDressing.js';
import { NINER_BASTION } from '../src/data/sectorVisualProfiles.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { SECTOR_BY_ID } from '../src/data/sectors.js';
import {
  buildAuthoredPlaceProp,
  resolvePlaceFileForEntity,
} from '../src/render/partsLibrary.js';
import { world } from '../src/systems/world.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test('twelve procedural parts, each with a collider id and a collision radius', () => {
  assert.equal(HABITATION_KIT_MODELS.length, 12);
  assert.equal(new Set(HABITATION_KIT_IDS).size, 12);
  for (const model of HABITATION_KIT_MODELS) {
    assert.ok(model.id.startsWith('place_hab_'), model.id);
    assert.equal(model.colliderId, `habitation:${model.id.replace(/^place_hab_/, '')}`);
    // Fix round: radii 24-45 WU so the parts read at play zoom (was 6-14 WU specks).
    assert.ok(Number.isFinite(model.radius) && model.radius >= 24, `${model.id} radius`);
    assert.ok(['habitation', 'garrison', 'civic'].includes(model.family), `${model.id} family`);
    assert.ok(['station', 'wreck'].includes(model.anchor), `${model.id} anchor`);
    assert.equal(model.procedural, true);
    assert.equal(isHabitationKitPlaceId(model.id), true);
    // Procedural parts stay out of the GLB legal pool: no file is promised.
    assert.equal(isEverydaySpaceKitPlaceId(model.id), false, model.id);
    assert.ok(!EVERYDAY_SPACE_KIT_LEGAL_IDS.includes(model.id), model.id);
  }
});

// A mesh is a finish shared by many fittings. Check the signature pieces in
// each design so a generic lit panel can't pass for a working berth.
const features = {
  bunk_row: { slab: 6, mattress: 6, pillow: 6, window: 3 },
  window_strip: { window: 6, blind: 5, quarantine: 1 },
  gantry: { hoist: 1, cable: 1, hook: 1 },
  guard_post: { visor: 1, side_window: 2 },
  drying_line: { cloth: 4, peg: 4 },
  cargo_cage: { crate: 3, manifest: 3 },
  lamp_mast: { socket: 1, arm: 1, bulb: 1 },
  hatch_door: { wheel: 1, spoke: 3 },
  hammock_net: { net: 8, tie: 2 },
  stair_gantry: { step: 6, handrail: 1 },
  notice_board: { slip: 4, pin: 4 },
  heater_grille: { slit: 5, stack: 1 },
};

function inspectBody(root, model) {
  const names = [];
  const triangle = new Triangle();
  let lit = false;
  root.traverse(({ isMesh, geometry, material }) => {
    if (!isMesh) return;
    const { index, attributes: { position } } = geometry;
    assert.ok(position.count > 0, `${model.id} empty geometry`);
    let end = 0;
    for (const { name, start, count } of geometry.userData.parts) {
      assert.equal(start, end, name);
      assert.ok(count >= 3 && count % 3 === 0, name);
      end += count;
      for (let i = start; i < end; i += 3) {
        triangle.setFromAttributeAndIndices(position, index.getX(i), index.getX(i + 1), index.getX(i + 2));
        assert.ok(triangle.getArea() > 0, `${name} collapsed triangle at ${i}`);
      }
      names.push(name);
    }
    assert.equal(end, index.count, model.id);
    if (end && material.emissiveIntensity > 1 && material.emissive.getHex()) lit = true;
  });
  assert.ok(lit, `${model.id} missing lights`);
  const size = new Box3().setFromObject(root, true).getSize(new Vector3());
  assert.ok(size.x >= .65 * model.radius && size.x <= 2 * model.radius, `${model.id} width ${size.x}`);
  return names;
}

test('every part builds a lit procedural body through the real place path, with its collider id stamped', () => {
  for (const model of HABITATION_KIT_MODELS) {
    const entity = {
      type: 'fx', pos: { x: 0, z: 0 }, radius: model.radius,
      data: { placeId: model.id, everydaySpaceKit: true },
    };
    // No GLB resolves for a procedural part, with or without the kit flag.
    assert.equal(resolvePlaceFileForEntity(entity), null, model.id);
    assert.equal(resolvePlaceFileForEntity({ ...entity, data: { placeId: model.id } }), null, model.id);
    const root = buildAuthoredPlaceProp(entity);
    assert.ok(root, `${model.id} must build through buildAuthoredPlaceProp`);
    assert.equal(root.userData.habitationKit, model.id);
    assert.equal(root.userData.colliderId, model.colliderId);
    const names = inspectBody(root, model);
    const stem = model.id.slice('place_hab_'.length);
    for (const [feature, count] of Object.entries(features[stem])) {
      const prefix = `hab_${stem}_${feature}`;
      const matches = names.filter(name => name === prefix || name.startsWith(prefix + '_'));
      assert.equal(matches.length, count, prefix);
      assert.equal(new Set(matches).size, count, prefix);
    }
    const namesAgain = inspectBody(buildAuthoredPlaceProp(entity), model);
    assert.deepEqual(namesAgain, names, `${model.id} build is not deterministic`);
  }
});

test('authored clusters need their named anchor: missing or duplicate anchors invent nothing', () => {
  const rng = () => 0.5;
  assert.deepEqual(
    everydaySpaceKitDressingForSector('sector_tethys_junction', 'core', rng, {}),
    [],
  );
  const dup = everydaySpaceKitDressingForSector('sector_dione_lane', 'core', rng, {
    stations: [
      { stationId: 'station_dione_customs', pos: { x: 0, z: 0 } },
      { stationId: 'station_dione_customs', pos: { x: 9, z: 9 } },
    ],
    gates: [{ pos: { x: 100, z: 100 } }],
  });
  assert.ok(dup.every((row) => !isHabitationKitPlaceId(row.placeId)), 'duplicate bastion anchor placed habitation rows');
  const noPoi = everydaySpaceKitDressingForSector('sector_charon_expanse', 'belt', rng, {
    wrecks: [{ poiId: 'poi_other', pos: { x: 0, z: 0 } }],
  });
  assert.ok(noPoi.every((row) => !isHabitationKitPlaceId(row.placeId)), 'wrong wreck POI placed habitation rows');
});

test('the union of placed parts across all authored clusters is all twelve ids', () => {
  const rng = () => 0.5;
  const placed = new Set();
  const collect = (rows) => { for (const row of rows) if (isHabitationKitPlaceId(row.placeId)) placed.add(row.placeId); };
  collect(everydaySpaceKitDressingForSector('sector_tethys_junction', 'core', rng, {
    stations: [{ stationId: 'station_tethys', pos: { x: 1050, z: 380 } }],
  }));
  collect(everydaySpaceKitDressingForSector('sector_dione_lane', 'core', rng, {
    stations: [{ stationId: 'station_dione_customs', pos: { x: -580, z: -980 } }],
  }));
  collect(everydaySpaceKitDressingForSector('sector_charon_expanse', 'belt', rng, {
    wrecks: [{ poiId: 'poi_charon_tether_wreck', pos: { x: 0, z: 0 } }],
  }));
  collect(everydaySpaceKitDressingForSector('sector_pallas_drift', 'belt', rng, {
    wrecks: [{ poiId: 'poi_den_arch_a', pos: { x: 0, z: 0 } }],
  }));
  assert.deepEqual([...placed].sort(), [...HABITATION_KIT_IDS].sort());
});

function enterAndCollectHabitation(sim, sectorId) {
  sim.registry.get('world').enterSector(sectorId, { placePlayer: false });
  const active = sim.state.world.sectorContents[sectorId] || {};
  const residents = [
    ...(sim.state.entityList || []),
    ...((sim.state.world && sim.state.world.dressing && sim.state.world.dressing.rows) || []),
  ];
  const rows = residents
    .filter((ent) => ent && ent.data && ent.data.everydaySpaceKit === true && isHabitationKitPlaceId(ent.data.placeId))
    .map((ent) => ({
      placeId: String(ent.data.placeId), x: Number(ent.pos.x), z: Number(ent.pos.z), radius: ent.radius,
      collides: ent.collides === true,
      physicsBody: ent.physicsBody || null,
      collisionProxy: ent.data.collisionProxy || null,
    }));
  const poiPos = (poiId) => (active.pois || []).find((row) => (row.poiId || row.id) === poiId)?.pos;
  const gatePos = (active.gates || []).map((gate) => gate.pos).filter(Boolean);
  return { rows, poiPos, gatePos };
}

function keyOf(row) { return `${row.placeId}@${row.x},${row.z}`; }

test('the ordinary sector load places the kit at the switchyard, the bastion and two inhabited wrecks, once per visit', () => {
  // Ordinary-route reach: all four are normal adventure sectors in the table.
  for (const sectorId of ['sector_tethys_junction', 'sector_dione_lane', 'sector_charon_expanse', 'sector_pallas_drift']) {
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
    // Tethys Switchyard crew shack: between the two rail loops.
    const yardCentre = sectorLocalToGlobalForSector({ x: 620, z: 600 }, 'sector_tethys_junction');
    const tethys = enterAndCollectHabitation(sim, 'sector_tethys_junction');
    assert.ok(tethys.rows.length >= 6, `switchyard cluster missing (${tethys.rows.length})`);
    assert.ok(tethys.rows.some((row) => row.placeId === 'place_hab_bunk_row'), 'crew shack needs its bunk row');
    assert.ok(tethys.rows.some((row) => row.placeId === 'place_hab_lamp_mast'), 'crew shack needs its lamp mast');
    for (const row of tethys.rows) {
      assert.ok(dist(row, yardCentre) <= 450, `${row.placeId} is not at the switchyard (${dist(row, yardCentre)})`);
      assert.equal(row.radius, HABITATION_KIT_MODEL_BY_ID[row.placeId].radius);
      // Fix round: real census-backed solidity through the sector load, and no
      // part blocks a Switchyard gate lane (nearest gate well clear).
      assert.equal(row.collides, true, `${row.placeId} must collide`);
      assert.ok(row.physicsBody && row.physicsBody.dynamic === false, `${row.placeId} must carry a fixed physics body`);
      assert.equal(row.collisionProxy, `skin:${row.placeId}`, `${row.placeId} must ride its census skin`);
      for (const gate of tethys.gatePos) {
        assert.ok(dist(row, gate) > row.radius + 300, `${row.placeId} blocks a switchyard gate lane`);
      }
    }
    assert.ok(tethys.rows.some((row) => row.placeId === 'place_hab_stair_gantry'), 'switchyard needs its stair gantry');
    const tethysKeys = tethys.rows.map(keyOf);
    assert.equal(new Set(tethysKeys).size, tethysKeys.length, 'duplicate switchyard rows');

    // Niner Bastion on Dione: garrison ring beside the customs berth.
    const dione = enterAndCollectHabitation(sim, 'sector_dione_lane');
    assert.ok(dione.rows.length >= 5, `bastion cluster missing (${dione.rows.length})`);
    assert.ok(dione.rows.some((row) => row.placeId === 'place_hab_guard_post'), 'bastion needs its guard post');
    const berth = sectorLocalToGlobalForSector(NINER_BASTION.berthLocal, NINER_BASTION.sectorId);
    for (const row of dione.rows) {
      assert.ok(dist(row, berth) <= 500, `${row.placeId} is not at the bastion (${dist(row, berth)})`);
      assert.equal(row.collides, true, `${row.placeId} must collide`);
      assert.equal(row.collisionProxy, `skin:${row.placeId}`, `${row.placeId} must ride its census skin`);
      for (const gate of dione.gatePos) {
        assert.ok(dist(row, gate) > row.radius + 300, `${row.placeId} blocks a bastion gate lane`);
      }
    }
    assert.ok(dione.rows.some((row) => row.placeId === 'place_hab_stair_gantry'), 'bastion needs its stair gantry');

    // Charon inhabited wreck: the Snapped-Tether Hab-Pod.
    const charon = enterAndCollectHabitation(sim, 'sector_charon_expanse');
    const habPod = charon.poiPos('poi_charon_tether_wreck');
    assert.ok(habPod, 'Charon hab-pod POI must exist in the loaded sector');
    assert.ok(charon.rows.length >= 4, `hab-pod cluster missing (${charon.rows.length})`);
    assert.ok(charon.rows.some((row) => row.placeId === 'place_hab_drying_line'), 'hab-pod needs its drying line');
    for (const row of charon.rows) {
      assert.ok(dist(row, habPod) <= 300, `${row.placeId} drifted from the hab-pod`);
      assert.equal(row.collides, true, `${row.placeId} must collide`);
      assert.equal(row.collisionProxy, `skin:${row.placeId}`, `${row.placeId} must ride its census skin`);
    }

    // Pallas inhabited wreck: the Den archipelago hulk.
    const pallas = enterAndCollectHabitation(sim, 'sector_pallas_drift');
    const denHulk = pallas.poiPos('poi_den_arch_a');
    assert.ok(denHulk, 'Den archipelago hulk POI must exist in the loaded sector');
    assert.ok(pallas.rows.length >= 4, `den cluster missing (${pallas.rows.length})`);
    assert.ok(pallas.rows.some((row) => row.placeId === 'place_hab_hammock_net'), 'den needs its hammock net');
    for (const row of pallas.rows) {
      assert.ok(dist(row, denHulk) <= 300, `${row.placeId} drifted from the den hulk`);
      assert.equal(row.collides, true, `${row.placeId} must collide`);
      assert.equal(row.collisionProxy, `skin:${row.placeId}`, `${row.placeId} must ride its census skin`);
    }
    // Union across the four live clusters is the whole kit (no dead part).
    const union = new Set([...tethys.rows, ...dione.rows, ...charon.rows, ...pallas.rows].map((row) => row.placeId));
    assert.deepEqual([...union].sort(), [...HABITATION_KIT_IDS].sort());

    // Leave and return: the same authored rows, same places, no duplicates.
    enterAndCollectHabitation(sim, 'sector_ceres_belt');
    const back = enterAndCollectHabitation(sim, 'sector_tethys_junction');
    assert.deepEqual(back.rows.map(keyOf).sort(), [...tethysKeys].sort(), 'return visit changed the switchyard cluster');
  } finally {
    sim.dispose();
  }
});
