// SF-266 / FND-SIM-13b — seam markers read the page's retained asteroid index (no second grid on
// the page): the candidate list is the index bucket itself, and _updateSeamMarkers filters it to
// the live table disc and to rocks the page still holds, so a retired rock's markers vanish at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { seamWorldPoint } from '../src/data/mining.js';
import { vfx } from '../src/render/vfx.js';
import { createSeamMarkerPipelineMesh } from '../src/render/vfx/salvoSections.js';

const DRAW_WU = 300;
const player = { id: 1, type: 'ship', alive: true, collides: true, pos: { x: 0, z: 0 }, radius: 6 };

function rock(id, x, z, seams = 2) {
  return {
    id, type: 'asteroid', alive: true, collides: true,
    pos: { x, z }, radius: 10, rot: 0, vel: { x: 0, z: 0 },
    data: seams ? { seams: Array.from({ length: seams }, (_, i) => ({ localOffset: { x: i + 1, z: 0 } })) } : {},
  };
}

function host(entities) {
  const h = Object.create(vfx);
  const { mesh, capacity } = createSeamMarkerPipelineMesh();
  h.state = {
    simTime: 4,
    playerId: 1,
    entityList: entities,
    entities: new Map(entities.map((e) => [e.id, e])),
    entityIndex: {
      __spacefaceEntityIndexV1: true, ready: true,
      asteroids: entities.filter((e) => e.type === 'asteroid'),
    },
    camera: { zoom: 144, fov: 50, aspect: 16 / 9, tilt: 60 },
    world: { frameOrigin: { x: 0, z: 0 } },
  };
  h._ent = (id) => h.state.entities.get(id) || null;
  h._seamMarkers = { mesh, CAP: capacity, dynamicBufferOwner: null };
  h._seamMat4 = new THREE.Matrix4();
  h._seamDim = new THREE.Color('#ffb35c');
  h._seamHot = new THREE.Color('#d7e6ff');
  h._seamLock = new THREE.Color('#39d0ff');
  h._ctmp = new THREE.Color();
  h._t = 1;
  h._tableVfxDrawWu = DRAW_WU;
  h._spawnLocalXZ = { x: 0, z: 0 };
  h._toLocalXZ = (x, z, out) => { out.x = x; out.z = z; return out; };
  h._miningSeamPulseId = null;
  h._miningSeamPulseUntil = 0;
  return h;
}

test('a scanned cut stays on the drill ray in both cameras and follows its displayed owner', () => {
  const e = rock(9, 12, 35);
  e.data.materialFragment = true;
  e.data.scanHighlightUntil = 10;
  e.rot = 1.31;
  e.data.seams = [{ localOffset: { x: 14, z: 3 } }, { angle: -0.4, offset: 4 }];
  const h = host([player, e]);
  const model = new THREE.Group();
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 1000);
  h.state.render = { camera, meshes: new Map([[e.id, model]]) };
  const mat = new THREE.Matrix4();
  for (const pos of [[12, 140, 36], [-16, 45, 170]]) {
    camera.position.fromArray(pos);
    camera.lookAt(e.pos.x, 0, e.pos.z);
    camera.updateMatrixWorld();
    h._updateSeamMarkers(1 / 60);
    assert.equal(h._seamMarkers.mesh.count, 2);
    for (const [i, seam] of e.data.seams.entries()) {
      const target = seamWorldPoint(e, seam);
      const dist = Math.hypot(target.x - e.pos.x, target.z - e.pos.z);
      assert.ok(Math.abs(dist - (i ? 4 : 6.5)) < 1e-6);
      h._seamMarkers.mesh.getMatrixAt(i, mat);
      const mark = new THREE.Vector3().setFromMatrixPosition(mat);
      assert.ok(mark.y > 0);
      const drill = new THREE.Vector3(target.x, 0, target.z).project(camera);
      const drawn = mark.project(camera);
      assert.ok(Math.hypot(drawn.x - drill.x, drawn.y - drill.y) < 1e-6);
    }
  }
  model.position.y = -15;
  h._updateSeamMarkers(1 / 60);
  assert.equal(h._seamMarkers.mesh.count, 0, 'a dipped occluder leaves no floating marks');
  h.state.render.meshes.clear();
  h._updateSeamMarkers(1 / 60);
  assert.equal(h._seamMarkers.mesh.count, 0, 'no picture before the host is admitted');
});

test('candidates are the retained asteroid index; only live in-disc seams draw', () => {
  const nearA = rock(10, 40, 0);
  const nearB = rock(11, -120, 60);
  const farC = rock(12, 3000, 0);          // far beyond the draw disc
  const deadSeam = rock(13, 20, 20);
  deadSeam.alive = false;
  const nonSeam = rock(14, 30, 0, 0);      // no seams — skipped by the row filter
  const ship = { id: 15, type: 'ship', alive: true, collides: true, pos: { x: 50, z: 0 }, radius: 6, data: {} };
  const h = host([player, nearA, ship, nearB, deadSeam, nonSeam, farC]);

  assert.equal(h._seamMarkerCandidates(h.state), h.state.entityIndex.asteroids,
    'the candidate list is the page index bucket itself');
  h._updateSeamMarkers(1 / 20);
  assert.equal(h._seamMarkers.mesh.count, 4, 'two seam-bearing in-disc rocks x two seams');
  h._seamMarkers.mesh.dispose();
});

test('a retired rock still sitting in a stale bucket loses its markers immediately', () => {
  const near = rock(10, 30, 0);
  const retired = rock(11, -30, 0);
  const h = host([player, near, retired]);
  h._updateSeamMarkers(1 / 20);
  assert.equal(h._seamMarkers.mesh.count, 4);
  h.state.entities.delete(retired.id);      // retired this tick; the index bucket refreshes later
  h._updateSeamMarkers(1 / 20);
  assert.equal(h._seamMarkers.mesh.count, 2, 'only the live rock keeps its seam markers');
  h._seamMarkers.mesh.dispose();
});

test('a parked pilot sees the same marks as a fresh solve, through moves, scans, spins and losses', () => {
  const field = () => Array.from({ length: 6 }, (_, i) => rock(20 + i, 30 * i - 80, 25 * (i % 3) - 30));
  const eye = { x: 12, y: 300, z: 40 };
  const rocks = field(), big = rock(40, 10, 10, 6), kept = host([player, ...rocks, big]);
  big.alive = false;
  // One big rock takes the small ones' places for a frame, then gives them back.
  const swap = (on) => { big.alive = on; for (const r of rocks.slice(1)) r.alive = !on; };
  const steps = [
    () => {}, () => {}, () => { rocks[2].pos.x += 3; }, () => {}, () => { rocks[3].rot = 0.7; },
    () => { rocks[1].data.scanHighlightUntil = 99; }, () => {}, () => { eye.x += 5; }, () => {},
    () => { rocks[0].alive = false; }, () => { rocks[4].data.seams = rocks[4].data.seams.slice(1); }, () => {},
    () => swap(true), () => swap(false), () => {},
  ];
  const aim = (h, i) => {
    h._t = i / 9;
    h.state.render = { ...h.state.render, camera: { position: { ...eye } } };
    h._updateSeamMarkers(1 / 60);
    return h._seamMarkers.mesh;
  };
  steps.forEach((step, i) => {
    step();
    const fresh = host([player, ...rocks, big]);
    const a = aim(kept, i), b = aim(fresh, i);
    assert.equal(a.count, b.count, `step ${i}`);
    for (const [key, size] of [['instanceMatrix', 16], ['instanceColor', 3]]) {
      for (let k = 0; k < a.count * size; k++) {
        assert.ok(Math.abs(a[key].array[k] - b[key].array[k]) < 1e-5, `step ${i} ${key} ${k}`);
      }
    }
    b.dispose();
  });
  kept._seamMarkers.mesh.dispose();
});
