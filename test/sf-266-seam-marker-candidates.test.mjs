// SF-266 / FND-SIM-13b — seam markers read the page's retained asteroid index (no second grid on
// the page): the candidate list is the index bucket itself, and _updateSeamMarkers filters it to
// the live table disc and to rocks the page still holds, so a retired rock's markers vanish at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { vfx, createSeamMarkerPipelineMesh } from '../src/render/vfx.js';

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
    // A page-side hash must never be read: querying it throws.
    spatialHash: { queryRadius() { throw new Error('seam markers must not query a page hash'); } },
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
