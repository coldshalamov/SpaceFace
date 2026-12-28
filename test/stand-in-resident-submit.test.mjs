import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { rootDrawsResidentStandIn } from '../src/render/renderer.js';
import {
  buildContactPaint, lodStandInFor, rememberContactPaint, setStandInUploadRenderer,
} from '../src/render/visualOverrides.js';
import { clearCanonicalProgramSpecimens, noteCanonicalProgramsLinked } from '../src/render/programCanon.js';
import { shouldSubmitEntityMesh } from '../src/render/entityMeshVisibility.js';

function residentGeometry() {
  const g = new THREE.BoxGeometry(1, 1, 1);
  g.userData.spacefaceGpuResident = true;
  return g;
}

test('an approaching solid borrows the exact warm surfaces whose maps and programs are still available', t => {
  t.after(() => {
    setStandInUploadRenderer(null);
    clearCanonicalProgramSpecimens();
  });
  const albedo = new THREE.DataTexture(new Uint8Array([81, 99, 116, 255]), 1, 1);
  const relief = new THREE.Texture({ width: 256, height: 256, complete: true });
  const second = new THREE.Texture({ width: 256, height: 256, complete: true });
  second.needsUpdate = true;
  albedo.needsUpdate = relief.needsUpdate = true;
  const frames = [0, 1].map(x => ({
    name: 'Plating', geometry: residentGeometry(), tags: {},
    matrix: new THREE.Matrix4().makeTranslation(x, 0, 0),
    material: new THREE.MeshStandardMaterial({ map: albedo, normalMap: x ? second : relief, roughness: 0.31 }),
  }));
  const record = { bounds: { size: [2, 1, 1] }, primitives: frames };
  const part = { type: 'fx', id: 54, radius: 1, fixedBody: true, dressingResident: true,
    data: { placeId: 'place_aftermath_wreck_corvette_engine', worldOneOff: true } };
  let missing;
  const renderer = { properties: { get(map) {
    return map === missing ? {} : { __webglTexture: {}, __version: map.version };
  } } };
  setStandInUploadRenderer(renderer);
  const warm = new THREE.Group();
  assert.equal(buildContactPaint(warm, part, record), true);
  const read = (e = part, r = record) => lodStandInFor(e, r);
  const flat = root => root.children.every(child => !child.material.normalMap);
  assert.ok(flat(read()), 'a decoded record alone has no GPU proof');
  noteCanonicalProgramsLinked(warm);
  rememberContactPaint(record, warm);
  const ready = read();
  assert.equal(ready.children.length, frames.length);
  assert.equal(ready.children[1].position.x, 1);
  for (const [index, child] of ready.children.entries()) {
    assert.equal(child.material, warm.children[index].material);
    assert.equal(child.geometry, frames[index].geometry);
    assert.equal(child.material.normalMap, frames[index].material.normalMap);
  }
  assert.ok(flat(read({ ...part, fixedBody: false })), 'decorative effects stay on their own path');
  assert.ok(flat(read(part, { ...record, primitives: frames.map(p => ({ ...p })) })), 'no transfer by name');
  missing = relief;
  const partial = read();
  assert.ok(!partial.children[0].material.normalMap, 'a missing upload stays on the safe program');
  assert.equal(partial.children[1].material, warm.children[1].material, 'unrelated paint is retained');
  missing = undefined;
  clearCanonicalProgramSpecimens();
  assert.ok(flat(read()), 'a new graphics context cannot spend the prior device receipt');
});

function pendingRoot({ markerResident = true, markerVisible = true, hullResident = false } = {}) {
  const root = new THREE.Group();
  const hull = new THREE.Mesh(hullResident ? residentGeometry() : new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  hull.visible = false;
  const marker = new THREE.Mesh(markerResident ? residentGeometry() : new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  marker.visible = markerVisible;
  root.add(hull, marker);
  root.userData.resolvingMarker = marker;
  root.userData.authoredAssetState = 'awaiting-authored-admission';
  return { root, hull, marker };
}

test('a visible resident marker keeps a latched pending root on the glass', () => {
  const { root } = pendingRoot();
  assert.equal(rootDrawsResidentStandIn(root), true);
  // 2fa8ae5736 ("Keep shown bodies visible through render admission") removed the
  // pipelines/geometry pending gates from shouldSubmitEntityMesh: only concealment
  // or the camera's glass verdict removes a submitted body now.
  const base = { pipelinesPending: true, geometryPending: true, onLiveGlass: true };
  assert.equal(shouldSubmitEntityMesh(base), true, 'pending latches no longer blank submission');
  assert.equal(shouldSubmitEntityMesh({ ...base, standInResident: true }), true);
  assert.equal(shouldSubmitEntityMesh({ ...base, standInResident: true, onLiveGlass: false }), false,
    'glass verdict still applies');
});

test('no stand-in claim when the proxy itself would upload or is not drawn', () => {
  assert.equal(rootDrawsResidentStandIn(pendingRoot({ markerResident: false }).root), false);
  assert.equal(rootDrawsResidentStandIn(pendingRoot({ markerVisible: false }).root), false);
  const visibleHull = pendingRoot();
  visibleHull.hull.visible = true;
  assert.equal(rootDrawsResidentStandIn(visibleHull.root), false, 'a visible unresident authored body is not a stand-in');
  const settled = pendingRoot();
  settled.root.userData.authoredAssetState = 'ready';
  assert.equal(rootDrawsResidentStandIn(settled.root), false);
  assert.equal(rootDrawsResidentStandIn(null), false);
});
