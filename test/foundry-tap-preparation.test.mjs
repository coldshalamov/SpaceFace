import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, PerspectiveCamera, PointLight, Texture } from 'three';
import {
  clearFoundryTapPreparation, foundryTapPreparationFor, proveFoundryTapReuse, rememberFoundryTapPreparation,
} from '../src/render/foundryTapPreparation.js';
import { touchSubjectOnExactTarget } from '../src/render/residencyManager.js';
import { openingPreparedLeafKey } from '../src/render/runtime/openingAdmissionPlanning.js';
import { createUnreadyDrawableGuard } from '../src/render/pipelineReadiness.js';
import { installShaderLinkReporter, programLinkFailed } from '../src/render/shaderLinkReporter.js';
import { stampGeometryGpuResident } from '../src/render/residencyManager.js';
import {
  createPackageDetachManifest, detachPackageGeometry, detachedGeometryUploadPending,
  dropGeometryGpuResidencyLedger, dropPackageDetachManifest, retainPackageGeometryCpu,
} from '../src/render/packageCpuDetach.js';

const hasFoundryTapPreparation = (root, owner) => foundryTapPreparationFor(root, owner) !== null;

function fixture(t) {
  const geometry = new BoxGeometry();
  const texture = new Texture({ width: 1, height: 1 });
  texture.needsUpdate = true;
  const material = new MeshStandardMaterial({ map: texture });
  const build = () => new Group().add(new Mesh(geometry, material), new Mesh(geometry, material));
  const old = build(), next = build();
  const context = { isContextLost: () => false };
  const program = { cacheKey: 'foundry-color', program: {}, isReady: () => true };
  const programBindings = new Map([[program.cacheKey, program]]);
  const props = new Map([[material, { __version: material.version, currentProgram: program, programs: programBindings }],
    [texture, { __webglTexture: {}, __version: texture.version }]]);
  const renderer = { getContext: () => context, info: { programs: [program] }, properties: props };
  const state = { render: { openingResourceContext: () => 'env:shadow:bloom', admissionRunGeneration: 1 } };
  const stale = new Set();
  const record = { primitives: [{ geometry, material }], renderPackage: {
    onStale(fn) { stale.add(fn); return () => stale.delete(fn); },
  } };
  const owner = { renderer, state, record, scene: new Group() };
  const receipt = root => ({ nativeDrawObserved: true, drawnLeafIds: root.children.map(mesh => mesh.uuid),
    exactPrograms: { target: null, scene: owner.scene, leaves: new Map(root.children.map(mesh => [mesh.uuid,
      new Map([[null, { geometry, material, program, handle: program.program, input: openingPreparedLeafKey(mesh) }]])])) } });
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

test('the attached pass reuses the exact cached program despite an unrelated last bind', async (t) => {
  const f = fixture(t);
  const { scene } = f.owner;
  const camera = new PerspectiveCamera();
  const target = { name: 'world color' };
  const otherProgram = { cacheKey: 'other-pass', program: {}, isReady: () => true };
  const properties = f.props.get(f.material);
  properties.programs.set(otherProgram.cacheKey, otherProgram);
  f.renderer.info.programs.push(otherProgram);
  f.renderer.info.render = { calls: 0 };
  let renderTarget = null, freshLinks = 0;
  f.renderer.getRenderTarget = () => renderTarget;
  f.renderer.setRenderTarget = (next) => { renderTarget = next; };
  f.renderer.render = (drawScene, drawCamera) => {
    drawScene.traverseVisible(leaf => {
      if (leaf.isMesh) f.renderer.renderBufferDirect(drawCamera, drawScene, leaf.geometry, leaf.material, leaf, null);
    });
  };
  f.renderer.renderBufferDirect = (_camera, drawScene, _geometry, _material, leaf, _group, admit) => {
    const key = drawScene.children.some(child => child.isLight) ? 'foundry-more-lights' : f.program.cacheKey;
    let selected = properties.programs.get(key);
    if (admit && !admit(selected, properties)) return false;
    if (!selected) {
      selected = { cacheKey: key, program: {}, isReady: () => true };
      properties.programs.set(key, selected);
      f.renderer.info.programs.push(selected);
      freshLinks++;
    }
    properties.currentProgram = selected;
    if (!admit && f.renderer.__sfDeferSelectedProgram?.(selected, leaf)) return false;
    f.renderer.info.render.calls++;
  };
  f.renderer.renderBufferDirect.spacefaceSelectsPresentedProgram = true;
  createUnreadyDrawableGuard(f.renderer);
  const touch = (root, requiredExactPrograms) => touchSubjectOnExactTarget(f.renderer, target, root, camera, scene,
    { captureExactPrograms: true, requiredExactPrograms });

  scene.add(f.old);
  const oldDraw = touch(f.old);
  properties.currentProgram = otherProgram;
  assert.equal(rememberFoundryTapPreparation(f.old, f.owner, oldDraw), true);
  f.old.removeFromParent();
  scene.add(f.next);
  const requiredPrograms = foundryTapPreparationFor(f.next, f.owner);
  assert.ok(requiredPrograms, 'the previous color binding remains on the same material');
  assert.equal(requiredPrograms.leaves.get(f.next.children[0].uuid).get(null).program, f.program);
  const provedReuseCalls = [];
  assert.equal(await proveFoundryTapReuse(f.next, {
    requiredPrograms, isActive: () => true, touch: required => touch(f.next, required),
    observe: draw => { provedReuseCalls.push(`draw:${draw.reusedExactPrograms}`); },
    prepare: async () => { assert.fail('a warm-only exact draw needs no detached preparation'); },
    onReused: () => { provedReuseCalls.push('reuse'); },
  }), true);
  assert.deepEqual(provedReuseCalls, ['draw:true', 'reuse']);
  assert.equal(freshLinks, 0);

  const textureRecord = f.props.get(f.texture);
  f.props.delete(f.texture);
  assert.equal(touch(f.next, requiredPrograms).reason, 'exact-program-mismatch', 'a GPU upload lost after preflight must fall back');
  f.props.set(f.texture, textureRecord);

  const originalHandle = f.program.program;
  f.program.program = {};
  assert.equal(foundryTapPreparationFor(f.next, f.owner), null, 'a replacement native handle invalidates proof');
  f.program.program = originalHandle;
  properties.programs.delete(f.program.cacheKey);
  assert.equal(foundryTapPreparationFor(f.next, f.owner), null, 'an evicted material binding cannot reuse');
  properties.programs.set(f.program.cacheKey, f.program);

  scene.add(new PointLight());
  assert.equal(touch(f.next, requiredPrograms).reason, 'exact-program-mismatch');
  assert.equal(freshLinks, 0, 'a changed lighting variant is refused before acquiring a program');
  let preparations = 0;
  let reused = 0;
  assert.equal(await proveFoundryTapReuse(f.next, {
    requiredPrograms, isActive: () => true, touch: required => touch(f.next, required),
    observe() {}, prepare: async () => { preparations++; }, onReused: () => { reused++; },
  }), true);
  assert.equal(preparations, 1);
  assert.equal(freshLinks, 1, 'ordinary recovery links the new variant and draws');
  assert.equal(reused, 0, 'the recovered draw is not reported as reused');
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

test('an upload-only compressed texture generation does not invalidate a Tap proof', (t) => {
  const f = fixture(t);
  f.texture.isCompressedTexture = true;
  assert.equal(rememberFoundryTapPreparation(f.old, f.owner, f.receipt(f.old)), true);
  f.texture.needsUpdate = true;
  f.props.get(f.texture).__version = f.texture.version;
  assert.equal(hasFoundryTapPreparation(f.next, f.owner), true,
    'the same immutable compressed texels can be rehydrated without rebuilding the Tap');
  f.material.needsUpdate = true;
  assert.equal(hasFoundryTapPreparation(f.next, f.owner), false, 'material program inputs remain strict');
});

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

test('reuse decline diagnostics name the first exact gate', (t) => {
  const f = fixture(t);
  const missing = {};
  assert.equal(foundryTapPreparationFor(f.next, f.owner, missing), null);
  assert.equal(missing.reason, 'no-remembered-proof');

  assert.equal(rememberFoundryTapPreparation(f.old, f.owner, f.receipt(f.old)), true);
  f.state.render.openingResourceContext = () => 'env:shadow:graph';
  const scope = {};
  assert.equal(foundryTapPreparationFor(f.next, f.owner, scope), null);
  assert.equal(scope.reason, 'scope-mismatch');
  assert.equal(scope.targetSame, false);
  assert.equal(scope.recordSame, true);
});


test('Tap replacement retires its submitted binding only after the new proof succeeds', t => {
  const f = fixture(t);
  const { renderer, owner, old, next } = f;
  const mesh = old.children[0];
  renderer.renderBufferDirect = () => 'drawn';
  createUnreadyDrawableGuard(renderer);
  renderer.__sfPresentedPass = true;
  const draw = () => renderer.renderBufferDirect(null, owner.scene, mesh.geometry, mesh.material, mesh, null);
  assert.equal(rememberFoundryTapPreparation(old, owner, f.receipt(old)), true);
  assert.equal(draw(), 'drawn');
  assert.equal(draw(), 'drawn');
  assert.equal(renderer.__sfBindingScans, 1);
  assert.equal(rememberFoundryTapPreparation(next, owner, { nativeDrawObserved: false }), false);
  assert.equal(draw(), 'drawn');
  assert.equal(renderer.__sfBindingScans, 1);
  assert.equal(rememberFoundryTapPreparation(next, owner, f.receipt(next)), true);
  assert.equal(mesh.__sfPresentedMaterial, f.material);
  assert.equal(draw(), 'drawn');
  assert.equal(renderer.__sfBindingScans, 2);
});

test('a natively admitted binding reuses the Tap proof without re-polling its link', (t) => {
  const f = fixture(t);
  assert.equal(rememberFoundryTapPreparation(f.old, f.owner, f.receipt(f.old)), true);
  let polls = 0;
  f.program.isReady = () => { polls++; return false; };
  assert.equal(foundryTapPreparationFor(f.next, f.owner), null, 'an unadmitted pending program cannot reuse');
  assert.ok(polls > 0, 'the pending program was actually polled');
  const pendingPolls = polls;
  f.props.get(f.material).__sfAdmittedProgram = f.program;
  assert.notEqual(foundryTapPreparationFor(f.next, f.owner), null, 'the committed native verdict reuses the proof');
  assert.equal(polls, pendingPolls, 'no link re-poll once the native owner admitted the binding');
});

test('a stamped program whose link failed cannot reuse the Tap proof', (t) => {
  const f = fixture(t);
  const gl = { isContextLost: () => false, LINK_STATUS: 0x8b82,
    getProgramParameter: (_handle, pname) => pname === 0x8b82 ? false : null,
    getProgramInfoLog: () => 'link failed', getShaderInfoLog: () => 'log' };
  f.renderer.getContext = () => gl;
  f.renderer.debug = { checkShaderErrors: true };
  f.renderer.domElement = new EventTarget();
  Object.assign(f.program, { name: 'TapMaterial', type: 'ShaderMaterial',
    vertexShader: 'vertex', fragmentShader: 'fragment',
    getUniforms: () => ({}), getAttributes: () => ({}) });
  const originalError = console.error;
  console.error = () => {};
  try {
    assert.equal(installShaderLinkReporter(f.renderer), true);
    assert.equal(rememberFoundryTapPreparation(f.old, f.owner, f.receipt(f.old)), true);
    f.props.get(f.material).__sfAdmittedProgram = f.program;
    assert.notEqual(foundryTapPreparationFor(f.next, f.owner), null, 'stamped and linked: the proof reuses');
    f.program.getAttributes();
    f.program.getUniforms();
    assert.equal(programLinkFailed(f.program), true);
    assert.equal(foundryTapPreparationFor(f.next, f.owner), null,
      'a link failure discovered after stamping revokes reuse');
    delete f.props.get(f.material).__sfAdmittedProgram;
    assert.equal(foundryTapPreparationFor(f.next, f.owner), null,
      'an unstamped completed-but-failed program is refused too');
  } finally {
    console.error = originalError;
  }
});
