// L01 (LOAD-21): program-table preparation joined across drives.
// Leg A locks the existing per-layout dedupe: two hulls sharing one geometry
// and material produce one underlying compile submission for that layout
// (flightBindings in programTable.js, reached through flightCook.submit ->
// prepareFlightPrograms), while each occupant still gets its exact-target
// touch. This leg already passes before the L01 edit.
// Leg B is the failing-before leg: a late shadow/post compile joining an
// in-flight finish() was silently dropped — the gate released (and ran its
// floor-mark warm) as soon as the first snapshot settled, even though the
// joining caller held the same receipt promise. After the edit the late
// entry appends to the one outstanding set and participates in that single
// release; the gate body still runs once.
import test from 'node:test';
import assert from 'node:assert/strict';
// Source identities include the expanded Three shader chunks. Use the
// player's build even when running this file directly with node --test.
import '../scripts/test-kit/register.mjs';
const THREE = await import('three');

const { createFlightCook } = await import('../src/render/flightCook.js');
const { flightBindings } = await import('../src/render/programTable.js');
const { getLoadSession } = await import('../src/core/loadSession.js');

// The loadFixture shape from flight-program-table.test.mjs: a compile that
// collects the draws it was issued over, with a ready shared program.
function loadFixture() {
  const bindings = [];
  const renderer = {
    domElement: new EventTarget(), info: { programs: [] },
    properties: new WeakMap(), extensions: { get: () => ({}) },
    getContext: () => gl, getRenderTarget: () => target, setRenderTarget: value => { target = value; },
    compileAsync() { throw new Error('expected the KHR route'); },
    compile(view, camera, lights, selected) {
      const materials = new Set();
      view.traverse(draw => {
        bindings.push(draw);
        materials.add(draw.material);
        selected.add(program);
      });
      renderer.info.programs.push(program);
      return materials;
    },
  };
  const gl = { isContextLost: () => false };
  let target = 'screen';
  const program = { program: {}, isReady: () => true, getUniforms() {} };
  renderer.compile.collectsPrograms = true;
  return { renderer, bindings, program };
}

test('two hulls on one geometry/material submit one program layout, touch both occupants', async () => {
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  const hullA = new THREE.Mesh(geometry, material);
  const hullB = new THREE.Mesh(geometry, material);

  // Direct table view: the shared layout is represented once.
  const view = flightBindings([hullA, hullB], true);
  assert.equal(view.draws.length, 1, 'flightBindings keeps one representative per material/layout');
  assert.ok(view.draws[0] === hullA || view.draws[0] === hullB);
  const other = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  assert.equal(flightBindings([hullA, hullB, other], true).draws.length, 2,
    'a genuinely new material layout still submits');

  // Live producer: flightCook.submit over the same two hulls.
  const fixture = loadFixture();
  const state = { mode: 'loading', run: { kind: 'adventure' }, render: {} };
  const scene = new THREE.Scene();
  scene.add(hullA, hullB);
  const owner = {
    _shadowDepthEnabled: () => false, _shadowDepthLight: () => null,
    _renderGraph: { sceneTarget: 'flight' },
  };
  const touched = [];
  const cook = createFlightCook(owner, {
    state, scene, cam: { obj: {} }, renderer: fixture.renderer,
    captureLiveSectorCookStale: () => () => false, rendererGenerationIsActive: () => true,
    mintTouchDrawableSession: () => ({}), warmOpeningShadowPipelines: () => ({}),
    touchExactTargetSubjects(group) {
      touched.push(...group);
      return { drawnLeafIds: group.map(mesh => mesh.id) };
    },
  });
  const receipt = await cook.submit({
    complete: true,
    firstPlayablePipelineSet: { complete: true, openingProgramKeys: [{ key: 'sf-l01-hull' }] },
    drawLeaves: [{ id: hullA.id }, { id: hullB.id }],
    compileSubjects: [hullA, hullB],
    programCompileSubjects: [
      { programKey: 'sf-l01-hull', leafId: hullA.id },
      { programKey: 'sf-l01-hull', leafId: hullB.id },
    ],
    pooledResourceSubjects: [],
  });
  const hullSubmissions = fixture.bindings.filter(mesh => mesh === hullA || mesh === hullB);
  assert.equal(hullSubmissions.length, 1,
    'one underlying submission for the shared hull layout across both occupants');
  assert.deepEqual(touched.map(mesh => mesh.id), [hullA.id, hullB.id],
    'each occupant still receives its required exact-target touch');
  assert.equal(receipt.result.touched, 2);
  geometry.dispose();
  material.dispose();
  other.material.dispose();
});

const flushTurns = async (turns = 4) => {
  for (let i = 0; i < turns; i++) await new Promise(resolve => setTimeout(resolve, 0));
};

test('late shadow/post compiles joining finish participate in the one gate release', async () => {
  const render = {};
  const state = { mode: 'loading', render, contextRestoreSeq: 0 };
  const events = [];
  let floorMarkWarms = 0;
  const owner = {
    _floorMarks: {
      warmFootprints: async () => { floorMarkWarms++; events.push('floorMarks'); },
    },
  };
  const cook = createFlightCook(owner, { state, captureLiveSectorCookStale: () => () => false });
  const load = getLoadSession(state);

  let resolveShadow;
  let resolvePost;
  const shadow = new Promise(resolve => { resolveShadow = resolve; })
    .then(() => events.push('shadow'));
  const done = cook.finish([shadow]);

  // The post variant joins mid-drive, after the first snapshot. Joining
  // again with the same entries must not duplicate them.
  const post = new Promise(resolve => { resolvePost = resolve; })
    .then(() => events.push('post'));
  const joined = cook.finish([post]);
  assert.equal(joined, done, 'late join returns the exact existing finish receipt');
  assert.equal(cook.finish([post, shadow]), done, 'duplicate joins return the same receipt');
  assert.equal(cook.finish(), done, 'a no-argument join returns the same receipt');

  let settled = false;
  done.then(() => { settled = true; });

  resolveShadow();
  await flushTurns();
  assert.equal(settled, false,
    'the gate must not release before the late post variant settles (dropped on before-code)');
  assert.equal(floorMarkWarms, 0, 'the gate body has not run yet');

  resolvePost();
  const receipt = await done;
  assert.deepEqual(events, ['shadow', 'post', 'floorMarks'],
    'late variant settles inside the gate, before its one release pass');
  assert.equal(floorMarkWarms, 1, 'no whole-pass repeat: floor-mark warm ran once');
  assert.equal(receipt.skipped, false);
  assert.equal(receipt.publishers, 2, 'publishers counts the unique outstanding set');
  assert.equal(load.promises.postOpeningPipelines, done);
});
