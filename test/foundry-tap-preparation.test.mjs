import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Texture } from 'three';
import {
  clearFoundryTapPreparation, hasFoundryTapPreparation, proveFoundryTapReuse, rememberFoundryTapPreparation,
} from '../src/render/foundryTapPreparation.js';
import { stampGeometryGpuResident } from '../src/render/residencyManager.js';
import {
  createPackageDetachManifest, detachPackageGeometry, detachedGeometryUploadPending,
  dropGeometryGpuResidencyLedger, dropPackageDetachManifest, retainPackageGeometryCpu,
} from '../src/render/packageCpuDetach.js';

function fixture(t) {
  const geometry = new BoxGeometry();
  const texture = new Texture({ width: 1, height: 1 });
  texture.needsUpdate = true;
  const material = new MeshStandardMaterial({ map: texture });
  const build = () => new Group().add(new Mesh(geometry, material), new Mesh(geometry, material));
  const old = build(), next = build();
  const receipt = root => ({ nativeDrawObserved: true, drawnLeafIds: root.children.map(mesh => mesh.uuid) });
  const context = { isContextLost: () => false };
  const program = { program: {}, isReady: () => true };
  const props = new Map([[material, { __version: material.version, currentProgram: program }],
    [texture, { __webglTexture: {}, __version: texture.version }]]);
  const renderer = { getContext: () => context, info: { programs: [program] }, properties: props };
  const state = { render: { openingResourceContext: () => 'env:shadow:bloom', admissionRunGeneration: 1 } };
  const stale = new Set();
  const record = { primitives: [{ geometry, material }], renderPackage: {
    onStale(fn) { stale.add(fn); return () => stale.delete(fn); },
  } };
  const owner = { renderer, state, record, scene: new Group() };
  stampGeometryGpuResident(geometry);
  t.after(() => { clearFoundryTapPreparation(renderer); geometry.dispose(); material.dispose(); texture.dispose(); });
  return { geometry, material, texture, old, next, receipt, renderer, state, record, owner, stale, props, program };
}

test('native proof is reusable across run generations only for the same shared Tap resources and target', (t) => {
  const f = fixture(t);
  assert.equal(hasFoundryTapPreparation(f.next, f.owner), false);
  assert.equal(rememberFoundryTapPreparation(f.old, f.owner, { nativeDrawObserved: true, drawnLeafIds: [] }), false);
  assert.equal(rememberFoundryTapPreparation(f.old, f.owner, f.receipt(f.old)), true);
  f.state.render.admissionRunGeneration++;
  assert.equal(hasFoundryTapPreparation(f.next, f.owner), true);
  assert.equal(hasFoundryTapPreparation(f.next, { ...f.owner, renderer: { ...f.renderer } }), false);
  assert.equal(hasFoundryTapPreparation(f.next, { ...f.owner, record: { ...f.record } }), false);
  assert.equal(hasFoundryTapPreparation(f.next, { ...f.owner, scene: new Group() }), false);
  f.state.render.openingResourceContext = () => 'env:shadow:graph';
  assert.equal(hasFoundryTapPreparation(f.next, f.owner), false);
  f.state.render.openingResourceContext = () => 'restored:env:shadow:bloom';
  assert.equal(hasFoundryTapPreparation(f.next, f.owner), false);
});

test('resident draw proof refuses changed inputs, a retired package and disrupted GL objects', (t) => {
  const f = fixture(t);
  assert.equal(rememberFoundryTapPreparation(f.old, f.owner, f.receipt(f.old)), true);
  const nativeContext = f.renderer.getContext;
  f.renderer.getContext = () => ({ isContextLost: () => true });
  assert.equal(hasFoundryTapPreparation(f.next, f.owner), false);
  f.renderer.getContext = nativeContext;
  f.renderer.info.programs.length = 0;
  assert.equal(hasFoundryTapPreparation(f.next, f.owner), false);
  f.renderer.info.programs.push(f.program);
  f.geometry.attributes.position.needsUpdate = true;
  assert.equal(hasFoundryTapPreparation(f.next, f.owner), false);

  assert.equal(rememberFoundryTapPreparation(f.old, f.owner, f.receipt(f.old)), true);
  f.texture.needsUpdate = true;
  assert.equal(hasFoundryTapPreparation(f.next, f.owner), false);
  f.props.get(f.texture).__version = f.texture.version;
  assert.equal(rememberFoundryTapPreparation(f.old, f.owner, f.receipt(f.old)), true);
  f.geometry.dispose();
  assert.equal(hasFoundryTapPreparation(f.next, f.owner), false);
  assert.equal(f.stale.size, 0, 'geometry disposal also releases the package listener');

  assert.equal(rememberFoundryTapPreparation(f.old, f.owner, f.receipt(f.old)), true);
  f.record.renderPackage.released = true;
  for (const release of f.stale) release();
  assert.equal(hasFoundryTapPreparation(f.next, f.owner), false);
  assert.equal(f.stale.size, 0);
});

function registerTapCpuMirror(t, geometry) {
  const contentHash = 'f'.repeat(64);
  const manifest = createPackageDetachManifest({ contentHash, resources: [geometry] }, {
    redecode: () => assert.fail('an intact native proof does not need to re-decode the package'),
    collectResources: () => [geometry],
  });
  t.after(() => dropPackageDetachManifest(contentHash, manifest));
}

test('a proven Tap snapshots stable upload inputs before the next resident mirror sweep', (t) => {
  const f = fixture(t);
  registerTapCpuMirror(t, f.geometry);
  const normal = f.geometry.attributes.normal;
  const normalVersion = normal.version;
  assert.ok(normal.array.byteLength > 0);
  assert.equal(rememberFoundryTapPreparation(f.old, f.owner, f.receipt(f.old)), true);
  // This is a native-resident package sweep. It can retire CPU arrays without mutating the
  // resident mesh, material, program, attribute object or upload version.
  detachPackageGeometry(f.geometry, f.renderer);
  assert.equal(normal.array.byteLength, 0);
  assert.equal(normal.version, normalVersion);
  assert.equal(detachedGeometryUploadPending(f.geometry, f.renderer), false);
  assert.equal(hasFoundryTapPreparation(f.next, f.owner), true);

  const position = f.geometry.attributes.position;
  const originalArray = position.array;
  position.array = originalArray.slice();
  assert.equal(hasFoundryTapPreparation(f.next, f.owner), false, 'replaced live vertex bytes invalidate the proof');
  position.array = originalArray;
  assert.equal(hasFoundryTapPreparation(f.next, f.owner), true);
  dropGeometryGpuResidencyLedger(f.renderer);
  assert.equal(hasFoundryTapPreparation(f.next, f.owner), false, 'a dead VBO receipt cannot be reused');
});

test('remembering a Tap proof respects a live package CPU reader', (t) => {
  const f = fixture(t);
  registerTapCpuMirror(t, f.geometry);
  const release = retainPackageGeometryCpu([f.geometry]);
  t.after(release);
  assert.equal(rememberFoundryTapPreparation(f.old, f.owner, f.receipt(f.old)), true);
  assert.ok(f.geometry.attributes.normal.array.byteLength > 0, 'the reader still owns the CPU mirror');
  release();
  assert.equal(detachPackageGeometry(f.geometry, f.renderer), true);
  assert.equal(hasFoundryTapPreparation(f.next, f.owner), false, 'a deferred mirror release remains fail-closed');
});

test('each fresh Tap must submit its own complete attached draw, with one normal recovery', async (t) => {
  const f = fixture(t);
  const calls = [];
  let active = true;
  const options = { isActive: () => active, prepare: async () => { calls.push('prepare'); },
    observe() {}, touch: async () => { calls.push('draw'); return f.receipt(f.next); } };
  assert.equal(await proveFoundryTapReuse(f.next, options), true);
  assert.deepEqual(calls, ['draw']);

  calls.length = 0;
  const cropped = { nativeDrawObserved: true, drawnLeafIds: [f.next.children[0].uuid] };
  options.touch = async () => { calls.push('draw'); return calls.length === 1 ? cropped : f.receipt(f.next); };
  assert.equal(await proveFoundryTapReuse(f.next, options), true);
  assert.deepEqual(calls, ['draw', 'prepare', 'draw']);

  calls.length = 0;
  options.touch = async () => { calls.push('draw'); return cropped; };
  assert.equal(await proveFoundryTapReuse(f.next, options), false);
  assert.deepEqual(calls, ['draw', 'prepare', 'draw']);

  calls.length = 0;
  options.touch = async () => { calls.push('draw'); active = false; return f.receipt(f.next); };
  assert.equal(await proveFoundryTapReuse(f.next, options), false);
  assert.deepEqual(calls, ['draw']);
});
