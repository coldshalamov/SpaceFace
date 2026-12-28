import assert from 'node:assert/strict';
import test from 'node:test';
import { createInfrastructureMotionTracker } from '../src/render/infrastructureMotion.js';
import { stubCanvas } from './helpers/canvasStub.mjs';

function createMockGateMesh() {
  const innerRing = { rotation: { z: 0 } };
  const portal = {
    rotation: { z: 0 },
    scale: { setScalar(s) { this.val = s; }, val: 1 },
  };
  const hubGlow = {
    scale: { setScalar(s) { this.val = s; }, val: 1 },
  };
  return {
    userData: { innerRing, portal, hubGlow },
    children: [innerRing, portal, hubGlow],
  };
}

function createMockStationMesh() {
  const ring1 = { rotation: { z: 0 } };
  const ring2 = { name: 'station_ring2', rotation: { z: 0 } };
  return {
    userData: { ring1 },
    children: [ring1, ring2],
  };
}

function createMockWreckMesh() {
  const body = {
    rotation: { x: 0, y: 0, z: 0 },
  };
  return {
    children: [body],
  };
}

test('infrastructure motion: jump gate counter-rotation and portal swirl', () => {
  const tracker = createInfrastructureMotionTracker();
  const mesh = createMockGateMesh();
  const gate = { id: 'gate_sol', pos: { x: 500, z: 500 } };

  tracker.updateGateMotion(gate, mesh, 1.0, 0.016, null);
  const r1 = mesh.userData.innerRing.rotation.z;
  const p1 = mesh.userData.portal.rotation.z;

  tracker.updateGateMotion(gate, mesh, 1.05, 0.05, null);
  const r2 = mesh.userData.innerRing.rotation.z;
  const p2 = mesh.userData.portal.rotation.z;

  assert.notEqual(r1, r2, 'inner ring rotated');
  assert.notEqual(p1, p2, 'portal swirled');
  assert.ok((r2 - r1) * (p2 - p1) < 0, 'inner ring and portal counter-rotate opposite directions');
});

test('frozen gate parts publish motion and restore their own mount on same-id rebuild or release', async t => {
  const previous = globalThis.document;
  t.after(() => { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; });
  const { createVisualFactory } = await import('../src/render/visualFactory.js');
  globalThis.document = { createElement: stubCanvas };
  const factory = createVisualFactory(), tracker = createInfrastructureMotionTracker();
  const gate = { id: 10, type: 'station', radius: 50, data: { isGate: true }, pos: { x: 10, z: 50 } };
  const first = factory.build(gate);
  first.updateMatrixWorld(true);
  const parts = ['portal', 'innerRing', 'hubGlow', 'lensMesh'].map(key => first.userData[key]);
  const base = parts.map(node => node.matrixWorld.clone());
  tracker.updateGateMotion(gate, first, .7, .05);
  first.updateMatrixWorld(true);
  parts.forEach((node, i) => assert.ok(!base[i].equals(node.matrixWorld)));
  const gain = first.userData.portal.scale.x / 50;
  gate.radius = 90;
  const next = factory.build(gate);
  const { portal, hubGlow } = next.userData;
  assert.equal(portal.scale.x, 90);
  portal.scale.set(-90, 80, 70);
  portal.rotation.z = .4;
  tracker.updateGateMotion(gate, next, .7, 0);
  first.updateMatrixWorld(true);
  parts.forEach((node, i) => assert.ok(base[i].equals(node.matrixWorld)));
  tracker.updateGateMotion(gate, next, .7, 0);
  assert.ok(Math.abs(portal.scale.x + 90 * gain) < 1e-9);
  assert.ok(Math.abs(portal.scale.y - 80 * gain) < 1e-9);
  assert.ok(Math.abs(portal.scale.z - 70 * gain) < 1e-9);
  assert.ok(hubGlow.scale.x > 80);
  tracker.releaseMesh(next);
  assert.deepEqual(portal.scale.toArray(), [-90, 80, 70]);
  assert.equal(portal.rotation.z, .4);
  assert.equal(hubGlow.scale.x, 90);
});

test('infrastructure motion: player ship approach surges jump gate vortex', () => {
  const tracker = createInfrastructureMotionTracker();
  const meshFar = createMockGateMesh();
  const meshNear = createMockGateMesh();
  const gate = { id: 'gate_centauri', pos: { x: 0, z: 0 } };

  const playerFar = { pos: { x: 900, z: 900 } };
  const playerNear = { pos: { x: 30, z: 30 } }; // close to gate

  tracker.updateGateMotion(gate, meshFar, 1.0, 0.05, playerFar);
  tracker.updateGateMotion(gate, meshNear, 1.0, 0.05, playerNear);

  assert.ok(
    Math.abs(meshNear.userData.portal.rotation.z) > Math.abs(meshFar.userData.portal.rotation.z),
    'approach accelerates portal swirl speed',
  );
});

test('infrastructure motion: space station habitation centrifuges rotate continuously', () => {
  const tracker = createInfrastructureMotionTracker();
  const mesh = createMockStationMesh();
  const station = { id: 'station_ceres', pos: { x: 0, z: 0 } };

  tracker.updateStationMotion(station, mesh, 1.0, 0.016);
  const r1 = mesh.userData.ring1.rotation.z;
  const r2 = mesh.children[1].rotation.z;

  tracker.updateStationMotion(station, mesh, 1.1, 0.1);
  const r1After = mesh.userData.ring1.rotation.z;
  const r2After = mesh.children[1].rotation.z;

  assert.notEqual(r1, r1After, 'habitation ring 1 rotated');
  assert.notEqual(r2, r2After, 'secondary ring 2 counter-rotated');
});

test('Frontier homestead centrifuges stay mounted through batching and turn against a fixed deck', async t => {
  const previous = globalThis.document;
  t.after(() => { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; });
  const { createVisualFactory } = await import('../src/render/visualFactory.js');
  const { installVisualOverrides } = await import('../src/render/visualOverrides.js');
  const { FRONTIER_FRAME } = await import('../src/data/factions/free.js');
  globalThis.document = { createElement: stubCanvas };
  const factory = installVisualOverrides(createVisualFactory(), { directAuthoredMount: true });
  const station = { id: 71, type: 'station', factionId: 'faction_free', radius: FRONTIER_FRAME.radius,
    pos: { x: 0, z: 0 }, data: { homesteadFrame: true, typeId: FRONTIER_FRAME.typeId } };
  const root = factory.build(station), tracker = createInfrastructureMotionTracker();
  const { ring1, ring2 } = root.userData;
  const deck = root.getObjectByName('Station_ContactDeck');
  const core = root.getObjectByName('Rim drive and bearing house');
  assert.equal(core.material, ring1.material, 'the spindle and shields share a single stock texture');
  assert.equal(core.material, ring2.material);
  assert.equal(core.material.map.image.width, 256);
  assert.equal(core.material.transparent, false);
  const peer = factory.build({ ...station, id: 72, team: 0 });
  assert.equal(core.geometry, peer.getObjectByName(core.name).geometry);
  assert.equal(ring1.geometry, peer.userData.ring1.geometry, 'a friendly rebuild keeps its yard paint');
  assert.equal(ring2.geometry, peer.userData.ring2.geometry);
  let calls = 0, triangles = 0;
  root.traverseVisible(node => {
    if (!node.isMesh) return;
    calls++;
    triangles += (node.geometry.index?.count ?? node.geometry.attributes.position.count) / 3;
  });
  assert.ok(calls <= 12 && triangles <= 2900, JSON.stringify({ calls, triangles }));
  const { radius } = station;
  const top = deck.position.y + .02 * radius;
  assert.ok(top < -.41 * radius && top > -.43 * radius, 'room below the inclined ring');
  for (const node of [ring1, ring2, deck]) assert.equal(node.parent?.id, root.id);
  assert.equal(deck.matrixAutoUpdate, false);
  root.updateMatrixWorld(true);
  const base = [ring1, ring2, deck].map(node => node.matrixWorld.clone());
  tracker.updateStationMotion(station, root, 1, .1);
  root.updateMatrixWorld();
  assert(!base[0].equals(ring1.matrixWorld) && !base[1].equals(ring2.matrixWorld));
  assert(ring1.matrixWorld.elements[6] > 0 && ring2.matrixWorld.elements[6] > 0);
  assert(ring1.matrixWorld.elements[4] < 0 && ring2.matrixWorld.elements[4] > 0);
  const turned = [ring1, ring2].map(node => node.matrixWorld.clone());
  tracker.updateStationMotion(station, root, 1.1, .1, { reducedMotion: true });
  root.updateMatrixWorld();
  assert(turned[0].equals(ring1.matrixWorld) && turned[1].equals(ring2.matrixWorld));
  assert(base[2].equals(deck.matrixWorld));
});

test('bare station props skip spin work but still pick up a newly attached ring', () => {
  const tracker = createInfrastructureMotionTracker();
  const mesh = { userData: {}, children: [] };
  let sizeReads = 0;
  const station = { id: 'bare_prop', get radius() { sizeReads++; return 60; } };
  tracker.updateStationMotion(station, mesh, 1, 0.1);
  assert.equal(sizeReads, 0);

  const ring = { name: 'kit_ring2', rotation: { z: 0 }, userData: {} };
  mesh.children.push(ring);
  tracker.updateStationMotion(station, mesh, 2, 0.1);
  const angle = ring.rotation.z;
  assert.ok(angle < 0);

  ring.userData.gapLocked = true;
  sizeReads = 0;
  tracker.updateStationMotion(station, mesh, 3, 0.1);
  assert.equal(ring.rotation.z, angle);
  assert.equal(sizeReads, 0);
});

test('infrastructure motion: derelict wrecks drift with zero-G angular momentum', () => {
  const tracker = createInfrastructureMotionTracker();
  const mesh = createMockWreckMesh();
  const wreck = { id: 'wreck_hulk_44', pos: { x: 200, z: 200 } };

  tracker.updateWreckMotion(wreck, mesh, 2.0, 0.016);
  const rx1 = mesh.children[0].rotation.x;
  const ry1 = mesh.children[0].rotation.y;

  tracker.updateWreckMotion(wreck, mesh, 2.5, 0.5);
  const rx2 = mesh.children[0].rotation.x;
  const ry2 = mesh.children[0].rotation.y;

  assert.notEqual(rx1, rx2, 'wreck drifts around X');
  assert.notEqual(ry1, ry2, 'wreck drifts around Y');
});

test('renderer reduced-motion option reaches gates, stations and wrecks', () => {
  const tracker = createInfrastructureMotionTracker();
  const gate = { id: 'gate_reduce', pos: { x: 500, z: 500 } }, gateMesh = createMockGateMesh();
  tracker.updateGateMotion(gate, gateMesh, 1, 0.05, null, { reducedMotion: false });
  const g0 = gateMesh.userData.innerRing.rotation.z;
  tracker.updateGateMotion(gate, gateMesh, 1.05, 0.05, null, { reducedMotion: true, motionReduce: false });
  const g1 = gateMesh.userData.innerRing.rotation.z;
  tracker.updateGateMotion(gate, gateMesh, 1.1, 0.05, null, { reducedMotion: false, motionReduce: true });
  const g2 = gateMesh.userData.innerRing.rotation.z;
  assert.ok(Math.abs((g1 - g0) / (g2 - g1) - 0.3) < 1e-9, 'gate slows and resumes');

  const station = { id: 'station_reduce', pos: { x: 0, z: 0 } }, stationMesh = createMockStationMesh();
  tracker.updateStationMotion(station, stationMesh, 1, 0.05, { reducedMotion: false });
  const ring = stationMesh.userData.ring1.rotation.z;
  tracker.updateStationMotion(station, stationMesh, 1.05, 0.05, { reducedMotion: true, motionReduce: false });
  assert.equal(stationMesh.userData.ring1.rotation.z, ring);
  tracker.updateStationMotion(station, stationMesh, 1.1, 0.05, { reducedMotion: false, motionReduce: true });
  assert.notEqual(stationMesh.userData.ring1.rotation.z, ring);

  const wreck = { id: 'wreck_reduce', pos: { x: 0, z: 0 } }, wreckMesh = createMockWreckMesh();
  tracker.updateWreckMotion(wreck, wreckMesh, 1, 0.05, { reducedMotion: false });
  const x = wreckMesh.children[0].rotation.x;
  tracker.updateWreckMotion(wreck, wreckMesh, 1.05, 0.05, { reducedMotion: true, motionReduce: false });
  assert.equal(wreckMesh.children[0].rotation.x, x);
  tracker.updateWreckMotion(wreck, wreckMesh, 1.1, 0.05, { reducedMotion: false, motionReduce: true });
  assert.notEqual(wreckMesh.children[0].rotation.x, x);
});

test('a late bridge takes its own list and roll without moving the shell, hidden marker or solver', () => {
  const tracker = createInfrastructureMotionTracker();
  const mesh = createMockWreckMesh();
  const old = mesh.children[0];
  let matrices = 0;
  const hull = { rotation: { x: 0, y: 0, z: 0 }, matrixAutoUpdate: false, updateMatrix() { matrices++; } };
  mesh.userData = { hull };
  mesh.children.push(hull);
  const wreck = { id: 534, type: 'wreck', pos: { x: 10, z: 20 }, rot: .64, data: { rescueRole: 'derelict' } };
  tracker.updateWreckMotion(wreck, mesh, 1, .016);
  const open = { ...hull.rotation };
  tracker.updateWreckMotion(wreck, mesh, 4, .016);
  assert.notEqual(hull.rotation.z, open.z);
  assert.ok(hull.rotation.z < -.3);
  assert.equal(matrices, 2);
  assert.equal(old.rotation.z, 0);
  tracker.updateWreckMotion(wreck, mesh, 7, .016, { reducedMotion: true });
  const still = { ...hull.rotation };
  tracker.updateWreckMotion(wreck, mesh, 12, .016, { reducedMotion: true });
  assert.deepEqual(hull.rotation, still);
  assert.equal(wreck.rot, .64);
  assert.deepEqual(wreck.pos, { x: 10, z: 20 });
});

test('a floor-bound wreck keeps the solver attitude: neither drift nor the arc jolt writes its rotation', () => {
  const tracker = createInfrastructureMotionTracker();
  const mesh = createMockWreckMesh();
  mesh.userData = { freeAttitude: true };
  const wreck = { id: 'wreck_free_attitude', pos: { x: 0, z: 0 } };
  for (let i = 0; i < 900; i++) tracker.updateWreckMotion(wreck, mesh, 1 + i * 0.016, 0.016);
  const r = mesh.children[0].rotation;
  assert.deepEqual([r.x, r.y, r.z], [0, 0, 0], 'many arc discharges leave the child rotation untouched');
});
