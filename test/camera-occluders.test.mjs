// Camera-sightline occluder duck (assessment §3 — near-camera bodies burying the player).
// The mechanism is a root position.y dip, which must reach every submission path: pooled
// asteroid instances recompose the owner root, authored pool proxies derive matrixWorld from
// the owner, and direct meshes follow the render traversal.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import * as THREE from 'three';
import { SECTORS } from '../src/data/sectors.js';
import { makeCatalogStationSpawnSpec } from '../src/systems/catalogStationSpawnSpec.js';
import { cameraRoofAt, CAMERA_CLEARANCE_MARGIN_WU } from '../src/render/cameraClearanceGuard.js';
import { beginRenderEntityFrame, classifyRenderEntity, createRenderEntityFrame } from '../src/render/renderEntityFrame.js';

import {
  cameraOccluderDiagnostics,
  createCameraOccluderState,
  OCCLUDER_MAX_RADIUS,
  OCCLUDER_MIN_RADIUS,
  occluderDuckCandidate,
  updateCameraOccluders,
} from '../src/render/cameraOccluders.js';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const RENDERER_SRC = readFileSync(join(ROOT, 'src/render/renderer.js'), 'utf8');
const PARTS_SRC = readFileSync(join(ROOT, 'src/render/partsLibrary.js'), 'utf8');
const POOL_SRC = readFileSync(join(ROOT, 'src/render/instanceLayer/instanceLayer.js'), 'utf8');

function makeRoot() {
  const root = new THREE.Group();
  root.add(new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4), new THREE.MeshBasicMaterial()));
  return root;
}

function record(id, type, radius, x, z) {
  const mesh = makeRoot();
  mesh.position.set(x, 0, z);
  const entity = { id, type, radius, pos: { x, y: 0, z } };
  return { entity, mesh, x, y: 0, z, visible: true, viewCulled: false };
}

// Chase camera: behind + above the player looking down at the plane.
const CAM = { x: 0, y: 110, z: 130 };
const FOCUS = { x: 0, y: 0, z: 0 };

test('Helios egress clears the local berth and sightline roofs, not an entire station footprint', () => {
  const sector = SECTORS.find(row => row.stations?.some(st => st.id === 'station_helios'));
  const helios = sector.stations.find(st => st.id === 'station_helios');
  const pos = { x: -65, y: 0, z: -10 };
  const station = makeCatalogStationSpawnSpec(helios, sector, pos, { x: 0, z: 0 });
  station.id = 41;
  assert.ok(Math.hypot(pos.x, pos.z) > station.radius && Math.hypot(pos.x, pos.z) < station.data.dockRadius);
  const mesh = new THREE.Group();
  mesh.userData.kind = station.type;
  mesh.userData.authoredAssetState = 'authored';
  // A wide station with a 32 WU berth roof, a separate foreground tower and
  // a distant taller tower. Leave a clear flight channel between the buildings.
  for (const [x, z, height] of [[0, 0, 32], [100, 75, 76], [-285, -10, 118]]) {
    const tower = new THREE.Mesh(new THREE.BoxGeometry(18, height, 18), new THREE.MeshStandardMaterial());
    tower.position.set(x - pos.x, height / 2, z - pos.z);
    mesh.add(tower);
  }
  const owner = { _meshes: new Map([[station.id, mesh]]), _meshesVersion: 1 };
  const state = createCameraOccluderState();
  const frame = createRenderEntityFrame();
  function present(x, dt) {
    mesh.position.copy(pos); // the pose pass restores undipped presentation each frame
    mesh.updateMatrixWorld(true);
    beginRenderEntityFrame(frame);
    classifyRenderEntity(frame, station, mesh);
    const camera = { ...CAM, x };
    cameraRoofAt(owner, camera.x, camera.z);
    updateCameraOccluders(state, frame.occluderCandidates, camera, { ...FOCUS, x }, dt, { playerId: 99 });
    return mesh.position.y;
  }

  assert.equal(present(-138, 1 / 60), 0, 'a gap inside the outer envelope remains clear');
  const y = present(0, 0);
  assert.equal(y, -40, 'the pilot endpoint clears the local roof immediately even while dock time is stopped');
  assert.equal(state.sinkByOwner.get(mesh), -y, 'authored instances receive the same correction');
  assert.equal(present(0, 1 / 60), y, 'the dip does not feed back into the next pose');
  assert.equal(cameraRoofAt(owner, 0, 0), 32 + y + CAMERA_CLEARANCE_MARGIN_WU, 'camera clearance sees the presented roof');
  assert.ok(present(-138, 1 / 60) > y && mesh.position.y < 0, 'recovery is eased');
  assert.equal(present(-138, 1), 0, 'the gap restores the station');
  assert.equal(state.sinkByOwner.size, 0);
  assert.ok(present(100, 1) < 0, 'a tower farther along the camera ray clears even when the pilot column is empty');
  assert.deepEqual(station.pos, { x: -65, y: 0, z: -10 });
});

test('a body straddling the camera→player ray ducks below the sightline', () => {
  const state = createCameraOccluderState();
  // Directly under the ray midpoint: ray height there is 55, rock top is 30 → modest duck.
  const rec = record(7, 'asteroid', 30, 0, 65);
  for (let i = 0; i < 240; i++) updateCameraOccluders(state, [rec], CAM, FOCUS, 1 / 60, { playerId: 99 });
  const diag = cameraOccluderDiagnostics(state);
  assert.equal(diag.active, 1, 'the blocking rock is ducked');
  const dip = diag.entries[0].dip;
  assert.ok(dip > 0 && dip <= 30 * 1.8 + 12, `dip ${dip} inside the cap`);
  // Clears the ray: rock top (30 - dip) sits CLEARANCE below the ray height at its z (55).
  assert.ok(30 - dip <= 55 - 8 + 1e-6, `dipped top ${30 - dip} clears the sightline`);
  assert.equal(rec.mesh.position.y, -dip, 'duck is written onto the root');
  assert.equal(rec.mesh.matrix.elements[13], -dip, 'local matrix recomposed for pool readers');
});

test('a hard bank across the Ceres field clears the rock crest on the first exposed frame', () => {
  const state = createCameraOccluderState();
  const rock = record(500, 'asteroid', 41, 1382, 802);
  rock.mesh.userData.asteroidBody = { scale: { x: 41 } };
  const focus = { x: 1333.28, y: 0, z: 842.57 };
  updateCameraOccluders(state, [rock], { x: 1313, y: 22, z: 769 }, focus, 1 / 60);
  assert.equal(rock.mesh.position.y, 0);
  const eye = { x: 1446, y: 47.52, z: 742.51 };
  updateCameraOccluders(state, [rock], eye, focus, 1 / 60);
  const segment = new THREE.Line3(new THREE.Vector3().copy(eye), new THREE.Vector3().copy(focus));
  const center = rock.mesh.position;
  assert.ok(segment.closestPointToPoint(center, true, new THREE.Vector3()).distanceTo(center) >= 51.25);
  assert.equal(rock.entity.pos.y, 0);
  assert.deepEqual(state.changedIds, [500]);
  const here = center.y;
  updateCameraOccluders(state, [rock], { x: 1313, y: 22, z: 769 }, focus, 1 / 60);
  assert.ok(center.y > here && center.y < 0, 'recovery is still eased');
});

test('bodies off the corridor or past the player never duck', () => {
  const state = createCameraOccluderState();
  const records = [
    record(1, 'asteroid', 30, 200, 65),   // far lateral
    record(2, 'asteroid', 30, 0, -40),    // beyond the player (t > 1)
    record(3, 'asteroid', 30, 0, 150),    // behind the camera (t < 0)
    record(4, 'asteroid', 30, 45, 64),    // lateral past the corridor edge (45 > radius 30)
    record(5, 'ship', 40, 120, 60),       // a ship off the corridor
  ];
  for (let i = 0; i < 240; i++) updateCameraOccluders(state, records, CAM, FOCUS, 1 / 60, { playerId: 99 });
  assert.equal(cameraOccluderDiagnostics(state).active, 0);
  for (const rec of records) assert.equal(rec.mesh.position.y, 0);
});

test('a body whose top already clears the ray does not duck', () => {
  const state = createCameraOccluderState();
  // Small rock near the camera where the ray is high: top 13 < ray height ~85 minus clearance.
  const rec = record(8, 'asteroid', 13, 0, 100);
  for (let i = 0; i < 240; i++) updateCameraOccluders(state, [rec], CAM, FOCUS, 1 / 60, { playerId: 99 });
  assert.equal(cameraOccluderDiagnostics(state).active, 0);
  assert.equal(rec.mesh.position.y, 0);
});

test('the duck eases out fast, rises back slow, and restores cleanly on exit', () => {
  const state = createCameraOccluderState();
  const rec = record(7, 'asteroid', 40, 0, 40); // deep block: ray height ~78 < top 40? no —
  // recheck: rayY at t for z=40 is 110*(130-40)/130 ≈ 76; top 40 < 76 → not blocking.
  // Move it closer to the player where the ray is low.
  rec.x = 0; rec.z = 15; rec.mesh.position.set(0, 0, 15);
  // frame 1: partial dip (rate-limited)
  updateCameraOccluders(state, [rec], CAM, FOCUS, 1 / 60, { playerId: 99 });
  const firstDip = rec.mesh.position.y;
  assert.ok(firstDip < 0, 'duck begins immediately');
  assert.ok(firstDip > -(220 / 60 + 0.01), 'first frame is rate-limited, not a teleport');
  // settle
  for (let i = 0; i < 240; i++) updateCameraOccluders(state, [rec], CAM, FOCUS, 1 / 60, { playerId: 99 });
  assert.ok(rec.mesh.position.y < firstDip, 'duck deepens');
  const settled = rec.mesh.position.y;
  // Move the rock out of the corridor — it must ease back up, then restore y = 0 exactly.
  rec.x = 300;
  rec.mesh.position.x = 300;
  for (let i = 0; i < 600 && rec.mesh.position.y !== 0; i++) {
    updateCameraOccluders(state, [rec], CAM, FOCUS, 1 / 60, { playerId: 99 });
  }
  assert.equal(rec.mesh.position.y, 0, 'released body returns to the plane');
  assert.equal(cameraOccluderDiagnostics(state).entries.length, 0, 'entry purged once flat');
});

test('candidate gate: the player, tiny bodies and landmark-scale bodies never duck', () => {
  assert.equal(occluderDuckCandidate({ id: 1, type: 'asteroid', radius: OCCLUDER_MIN_RADIUS }), true);
  assert.equal(occluderDuckCandidate({ id: 2, type: 'asteroid', radius: OCCLUDER_MIN_RADIUS - 1 }), false);
  assert.equal(occluderDuckCandidate({ id: 3, type: 'asteroid', radius: OCCLUDER_MAX_RADIUS + 1 }), false);
  assert.equal(occluderDuckCandidate({ id: 4, type: 'pickup', radius: 30 }), false);
  assert.equal(occluderDuckCandidate({ id: 5, type: 'payload', radius: 30 }), true);
  assert.equal(occluderDuckCandidate({ id: 6, type: 'wreck', radius: 60 }), true);
  assert.equal(occluderDuckCandidate({ id: 7, type: 'station', radius: 90 }), true);
  assert.equal(occluderDuckCandidate({ id: 8, type: 'asteroid', radius: 30, alive: false }), false);
});

test('the player entity itself is excluded by the caller id', () => {
  const state = createCameraOccluderState();
  const rec = record(99, 'ship', 20, 0, 60);
  for (let i = 0; i < 120; i++) updateCameraOccluders(state, [rec], CAM, FOCUS, 1 / 60, { playerId: 99 });
  assert.equal(rec.mesh.position.y, 0);
});

test('sinkByOwner maps owner roots to depths for the authored-instance path', () => {
  const state = createCameraOccluderState();
  const rec = record(7, 'asteroid', 30, 0, 30);
  for (let i = 0; i < 240; i++) updateCameraOccluders(state, [rec], CAM, FOCUS, 1 / 60, { playerId: 99 });
  const sink = state.sinkByOwner.get(rec.mesh);
  assert.equal(sink, cameraOccluderDiagnostics(state).entries[0].dip);
});

test('only moving and restored occluders invalidate their matching rock instances', () => {
  const state = createCameraOccluderState();
  const rocks = [record(1, 'asteroid', 30, 0, 30), record(2, 'asteroid', 30, 500, 30)];
  const update = list => updateCameraOccluders(state, list, CAM, FOCUS, 1, { playerId: 99 });
  assert.equal(update(rocks), true);
  assert.deepEqual(state.changedIds, [1]);
  assert.equal(update(rocks), false);
  assert.deepEqual(state.changedIds, []);
  assert.equal(update([]), true);
  assert.deepEqual(state.changedIds, [1]);
  assert.equal(rocks[0].mesh.position.y, 0);
});

test('renderer wiring: duck runs after cam.follow and reaches both instanced paths', () => {
  // The camera gate (R23) hands follow the world-frame dt and the presented player pose;
  // the occluder must still read the settled camera, so it runs directly after that call.
  const followIdx = RENDERER_SRC.indexOf('this.cam.follow(worldFrame, frameAlpha, presented');
  const occluderIdx = RENDERER_SRC.indexOf('this._updateCameraOccluders(worldDt)');
  const authoredIdx = RENDERER_SRC.indexOf('this._syncAuthoredInstanceSubmission(shadowRadius)');
  const asteroidIdx = RENDERER_SRC.lastIndexOf('this._syncAsteroidInstanceSubmission(shadowCamera)');
  assert.ok(followIdx > 0 && occluderIdx > followIdx, 'occluder update runs after the camera settles');
  assert.ok(authoredIdx > occluderIdx && asteroidIdx > occluderIdx,
    'both instanced submissions run after the duck writes root positions');
  assert.ok(RENDERER_SRC.includes('options.occluderSinks'),
    'authored pool receives the owner-sink map');
  assert.ok(RENDERER_SRC.includes('invalidateAsteroidInstancePool(this._asteroidInstancePool, id)'),
    'asteroid pool receives only changed owners');
  assert.ok(PARTS_SRC.includes('context.occluderSinks') && PARTS_SRC.includes('ownerState.occluderSink'),
    'partsLibrary consumes the sink map to break the clean-frame early-out');
  assert.ok(POOL_SRC.includes('updateWorldMatrix(true, true)'),
    'asteroid pool recomposes owner roots — the duck rides root.position');
});

test('nothing is drawn round a ducked solid: it sits right under the pilot and shows itself', () => {
  const parent = new THREE.Group();
  const state = createCameraOccluderState();
  const mesh = makeRoot();
  mesh.position.set(0, 0, 15);
  parent.add(mesh);
  const rec = { entity: { id: 7, type: 'asteroid', radius: 40, alive: true, pos: { x: 0, y: 0, z: 15 } }, mesh, x: 0, y: 0, z: 15, visible: true, viewCulled: false };
  for (let i = 0; i < 240; i++) updateCameraOccluders(state, [rec], CAM, FOCUS, 1 / 60, { playerId: 99 });
  assert.ok(mesh.position.y < 0, 'the rock slid under the ship');
  assert.deepEqual([mesh.position.x, mesh.position.z], [0, 15], 'straight down, where its solid is');
  assert.deepEqual(parent.children, [mesh], 'and nothing else joined the scene');
  updateCameraOccluders(state, [], CAM, FOCUS, 1 / 60, { playerId: 99 });
  assert.equal(mesh.position.y, 0);
});

test('no per-frame allocations: the corridor test and sink map reuse retained state', () => {
  const src = readFileSync(join(ROOT, 'src/render/cameraOccluders.js'), 'utf8');
  // The per-record loop must not build objects; entries/record hits are reused module scratch.
  const body = src.slice(src.indexOf('export function updateCameraOccluders'));
  assert.ok(!body.includes('new THREE'), 'no per-frame THREE construction in the update');
  assert.ok(!body.includes('=> new '), 'no per-record allocation in the update');
});
