import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  DEADLINE_CLASS,
  createFrameWallet,
} from '../src/render/residency/planTable.js';
import { shouldContinueAdmissionSlice } from '../src/render/admissionSliceBudget.js';
import { PACED_FRAME_BUDGET_MS, FORCED_FRAME_BUDGET_MS, notePacedFrameSpend } from '../src/core/pacedSlice.js';

function fakeLedger({ paced = 0, forced = 0 } = {}) {
  const ledger = { paced, forced, notedPaced: [], notedForced: [] };
  ledger.api = {
    paced: () => ledger.paced,
    forced: () => ledger.forced,
    notePaced: (ms) => { ledger.notedPaced.push(ms); ledger.paced += ms; },
    noteForced: (ms) => { ledger.notedForced.push(ms); ledger.forced += ms; },
  };
  return ledger;
}

test('one frame wallet: each deadline class gets its own share of the one ledger, floored at zero', () => {
  const ledger = fakeLedger({ paced: 3, forced: 5 });
  const wallet = createFrameWallet(ledger.api);
  assert.equal(wallet.allowanceMs(DEADLINE_CLASS.BLOCKING), Infinity, 'the veil is up: the leg is not metered per turn');
  assert.equal(wallet.allowanceMs(DEADLINE_CLASS.GLASS), FORCED_FRAME_BUDGET_MS - 5);
  assert.equal(wallet.allowanceMs(DEADLINE_CLASS.RUNWAY), PACED_FRAME_BUDGET_MS - 3);
  assert.equal(wallet.allowanceMs(DEADLINE_CLASS.BACKGROUND), PACED_FRAME_BUDGET_MS - 3);
  ledger.paced = 40;
  ledger.forced = 40;
  assert.equal(wallet.allowanceMs(DEADLINE_CLASS.RUNWAY), 0, 'a spent frame gives a runway leg nothing, never a negative');
  assert.equal(wallet.allowanceMs(DEADLINE_CLASS.GLASS), 0);
  assert.equal(wallet.allowanceMs(DEADLINE_CLASS.BLOCKING), Infinity);
});

test('spending debits the ledger the class reads, and a veiled leg still debits the paced ledger', () => {
  const ledger = fakeLedger();
  const wallet = createFrameWallet(ledger.api);
  wallet.spend(2, DEADLINE_CLASS.BLOCKING);
  wallet.spend(1, DEADLINE_CLASS.RUNWAY);
  wallet.spend(4, DEADLINE_CLASS.GLASS);
  assert.deepEqual(ledger.notedPaced, [2, 1], 'later non-veiled lanes see what a veiled leg spent');
  assert.deepEqual(ledger.notedForced, [4]);
});

test('the admission slice always reads the shared paced ledger (no per-caller opt-in), after its minimum item', () => {
  const base = { startedAtMs: 0, nowMs: 1, targetMs: 6 };
  assert.equal(shouldContinueAdmissionSlice({ ...base, itemsDone: 1 }), true, 'a fresh frame continues inside its own cap');
  notePacedFrameSpend(PACED_FRAME_BUDGET_MS + 1);
  assert.equal(shouldContinueAdmissionSlice({ ...base, itemsDone: 0 }), true, 'the minimum item is never refused');
  assert.equal(shouldContinueAdmissionSlice({ ...base, itemsDone: 1 }), false,
    'one wallet: a frame whose paced budget is spent stops every lane after its minimum item');
});

// ---------------------------------------------------------------------------------------------
// The table of resource states and Plans.
// ---------------------------------------------------------------------------------------------
import { RESOURCE_STATE, createResidencyPlanTable } from '../src/render/residency/planTable.js';
import { createSectorArchetypeBank } from '../src/render/sectorArchetypeBank.js';

const MB = 1024 * 1024;
const fakeRegistry = (bytesByKey = {}, owners = {}) => ({
  bytes: (key) => bytesByKey[key] || 0,
  ownerCount: (key) => owners[key] || 0,
  has: (key) => key in bytesByKey,
});

test('a key only moves forward through its states; eviction is the only way a row leaves', () => {
  const table = createResidencyPlanTable({ registry: fakeRegistry() });
  table.notePlanKey('A.glb', RESOURCE_STATE.REQUESTED);
  table.notePlanKey('a.glb', RESOURCE_STATE.DECODED);
  assert.equal(table.stateOf('a.glb'), RESOURCE_STATE.DECODED, 'the key is the lowercase file ref');
  table.notePlanKey('a.glb', RESOURCE_STATE.REQUESTED);
  assert.equal(table.stateOf('a.glb'), RESOURCE_STATE.DECODED, 'a late request never moves a decoded key backward');
  table.notePlanKey('a.glb', RESOURCE_STATE.FAILED);
  assert.equal(table.stateOf('a.glb'), RESOURCE_STATE.DECODED, 'a decoded key is not failed by a straggler');
  table.noteEvicted('A.glb');
  assert.equal(table.has('a.glb'), false);
  table.notePlanKey('b.glb', RESOURCE_STATE.FAILED);
  table.notePlanKey('b.glb', RESOURCE_STATE.REQUESTED);
  assert.equal(table.stateOf('b.glb'), RESOURCE_STATE.REQUESTED, 'a failed key may be retried');
});

test('a BLOCKING gate opens when every key is decoded or failed, and never blocks a runway plan', () => {
  const table = createResidencyPlanTable({ registry: fakeRegistry() });
  const blocking = table.createPlan({ id: 'load', keys: ['a', 'b', 'c'], deadlineClass: DEADLINE_CLASS.BLOCKING });
  const runway = table.createPlan({ id: 'prefetch', keys: ['a', 'b', 'c'], deadlineClass: DEADLINE_CLASS.RUNWAY });
  table.notePlanKey('a', RESOURCE_STATE.DECODED);
  table.notePlanKey('b', RESOURCE_STATE.REQUESTED);
  assert.deepEqual(table.gate(blocking), { open: false, complete: false, settled: false, pending: 2, failed: 0 });
  assert.equal(table.gate(runway).open, true, 'a gate only ever blocks a BLOCKING plan');
  assert.equal(table.gate(runway).complete, false, 'but the runway plan still knows it is unfinished');
  table.notePlanKey('b', RESOURCE_STATE.DECODED);
  table.notePlanKey('c', RESOURCE_STATE.FAILED);
  assert.equal(table.gate(blocking).open, true, 'a file that cannot load keeps the procedural body and never holds the veil');
  assert.equal(table.gate(blocking).settled, true, 'the failed key is terminal: nothing is still in flight');
  assert.equal(table.gate(blocking).failed, 1);
  assert.equal(table.gate(blocking).complete, false, 'a required failure is settled but not successful completion');
});

test('the default sector gate asks only for decoded content', () => {
  const table = createResidencyPlanTable({ registry: fakeRegistry() });
  const plan = table.createPlan({ id: 'load', keys: ['a'], deadlineClass: DEADLINE_CLASS.BLOCKING });
  table.notePlanKey('a', RESOURCE_STATE.DECODED);
  assert.equal(table.gate(plan).open, true, 'device work never holds the file gate');
});

test('a plan class only rises while live; the loader steps it back explicitly', () => {
  const table = createResidencyPlanTable();
  const plan = table.createPlan({ id: 'p', keys: ['a'], deadlineClass: DEADLINE_CLASS.RUNWAY });
  assert.equal(table.promotePlan(plan, DEADLINE_CLASS.BLOCKING), DEADLINE_CLASS.BLOCKING);
  assert.equal(table.promotePlan(plan, DEADLINE_CLASS.BACKGROUND), DEADLINE_CLASS.BLOCKING, 'promote never lowers');
  assert.equal(table.demotePlan(plan, DEADLINE_CLASS.RUNWAY), DEADLINE_CLASS.RUNWAY);
});

test('progress is finished cost over planned cost, weighted by bytes, and never goes backward as keys land', () => {
  const table = createResidencyPlanTable({ fileBytesEstimate: (key) => ({ big: 40 * MB, lamp: 0.1 * MB })[key] || MB });
  const plan = table.createPlan({ id: 'p', keys: ['big', 'lamp', 'other'], deadlineClass: DEADLINE_CLASS.BLOCKING });
  const readings = [table.progress(plan)];
  table.notePlanKey('lamp', RESOURCE_STATE.DECODED);
  readings.push(table.progress(plan));
  table.notePlanKey('big', RESOURCE_STATE.DECODED);
  readings.push(table.progress(plan));
  table.notePlanKey('other', RESOURCE_STATE.FAILED);
  readings.push(table.progress(plan));
  assert.deepEqual([...readings].sort((a, b) => a - b), readings, 'monotonic');
  assert.equal(readings[0], 0);
  assert.ok(readings[1] < 0.01, 'a lamp barely moves the number');
  assert.ok(readings[2] > 0.9, 'a 40 MB hull moves it a lot');
  assert.equal(readings[3], 1);
});

test('a failed key settles optional progress but only a clean retry reports required success', () => {
  const table = createResidencyPlanTable({ fileBytesEstimate: MB });
  const optional = table.createPlan({ id: 'optional', keys: ['a', 'b'], deadlineClass: DEADLINE_CLASS.RUNWAY });
  const required = table.createPlan({ id: 'required', keys: ['a', 'b'], deadlineClass: DEADLINE_CLASS.BLOCKING });
  table.notePlanKey('a', RESOURCE_STATE.DECODED);
  table.notePlanKey('b', RESOURCE_STATE.FAILED);
  assert.equal(table.progress(optional), 1, 'terminal failed keys still complete the optional progress');
  assert.deepEqual(table.gate(optional), { open: true, complete: false, settled: true, pending: 0, failed: 1 });
  assert.deepEqual(table.gate(required), { open: true, complete: false, settled: true, pending: 0, failed: 1 },
    'required failure settles and lifts the veil but never reports successful completion');
  table.notePlanKey('b', RESOURCE_STATE.REQUESTED);
  assert.deepEqual(table.gate(required), { open: false, complete: false, settled: false, pending: 1, failed: 0 },
    'a retry closes the gate again until the key lands');
  table.notePlanKey('b', RESOURCE_STATE.DECODED);
  assert.deepEqual(table.gate(required), { open: true, complete: true, settled: true, pending: 0, failed: 0 });
});

test('a cancelled plan drops its claims and removes no key another plan shares', () => {
  const table = createResidencyPlanTable({ registry: fakeRegistry({ shared: 2 * MB }, { shared: 3 }) });
  const a = table.createPlan({ id: 'a', keys: ['shared', 'only-a'], deadlineClass: DEADLINE_CLASS.RUNWAY });
  const b = table.createPlan({ id: 'b', keys: ['shared'], deadlineClass: DEADLINE_CLASS.BLOCKING });
  table.notePlanKey('shared', RESOURCE_STATE.DECODED);
  table.notePlanKey('only-a', RESOURCE_STATE.REQUESTED);
  table.cancelPlan(a);
  assert.equal(table.stateOf('shared'), RESOURCE_STATE.DECODED, 'finished keys stay cached');
  assert.equal(table.stateOf('only-a'), RESOURCE_STATE.REQUESTED, 'a cancelled run leaves its keys requested, never open');
  assert.equal(table.gate(a).settled, false);
  assert.equal(table.gate(a).complete, false);
  assert.equal(table.gate(a).open, false, 'a cancelled plan is never open');
  assert.equal(table.gate(b).open, true);
  assert.equal(table.ownerCount('shared'), 3, 'dropping one plan preserves the shared owner in the registry');
  assert.equal(table.snapshot().plans.length, 1);
});

test('rows hold a lifecycle state and nothing else: owners and bytes come from the registry', () => {
  const table = createResidencyPlanTable({ registry: fakeRegistry({ k: 5 * MB }, { k: 3 }) });
  table.notePlanKey('k', RESOURCE_STATE.DECODED);
  assert.equal(table.ownerCount('k'), 3, 'one refcount: read through the registry port');
  const snap = JSON.stringify(table.snapshot());
  assert.equal(/"owners"|"bytes"/.test(snap), false, 'the table never copies owners or bytes (ledger drift)');
});

// ---------------------------------------------------------------------------------------------
// The sector loader is one Plan over the manifest rows.
// ---------------------------------------------------------------------------------------------
import * as THREE from 'three';
import { bindResidencyDevice } from '../src/render/contextResourceLifecycle.js';
import { captureGpuResidencyPass, createExactSubjectSubmitter, prepareStartupGpuResidency } from '../src/render/residencyManager.js';
import { prepareFlightPrograms } from '../src/render/pipelineReadiness.js';
import { authoredInstancePoolProbeSeam, rebindAuthoredDraws } from '../src/render/partsLibrary.js';

function gpuFixture() {
  const table = createResidencyPlanTable();
  const state = { render: { admissionRunGeneration: 1 }, settings: { video: { qualityPreset: 'medium' } } };
  const scene = new THREE.Scene();
  const draw = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  draw.geometry.userData.spacefaceCpuDetach = { contentHash: 'hull-v1' };
  scene.add(draw);
  const target = new THREE.WebGLRenderTarget(2, 2);
  let selected = null;
  const gl = { isContextLost: () => false };
  const program = { program: {}, isReady: () => true, getUniforms() {} };
  const binds = [], uploads = [];
  const renderer = {
    domElement: new EventTarget(), info: { programs: [program] }, properties: new WeakMap(),
    extensions: { get: () => ({}) }, getContext: () => gl,
    getRenderTarget: () => selected, setRenderTarget(value) { selected = value; },
    initTexture() {}, render() {},
    initGeometryBuffers(geometries) { uploads.push(...geometries); },
    compile(view, camera, lights, programs) {
      assert.equal(selected, target);
      view.traverse(leaf => binds.push(leaf));
      programs.add(program);
    },
  };
  renderer.compile.collectsPrograms = true;
  const bind = rendererGeneration => bindResidencyDevice(renderer, table, {
    state, rendererGeneration, getTarget: () => target,
  });
  bind(12);
  const pass = name => captureGpuResidencyPass(renderer, target, name);
  const link = gpuPass => prepareFlightPrograms(renderer, target, {}, scene, [scene], { gpuPass });
  const upload = gpuPass => prepareStartupGpuResidency(renderer, scene, {
    gpuPass, includeEmpty: true, yieldToMain: async () => {},
  });
  return { table, state, draw, scene, binds, uploads, pass, link, upload, bind, renderer, target };
}

for (const first of ['upload', 'link']) {
  test(`flight GPU plan accepts ${first} first but needs both producers and a separate draw`, async () => {
    const fixture = gpuFixture();
    const { table, pass, draw, binds, uploads } = fixture;
    const color = pass();
    table.notePlanKey('hull.glb', RESOURCE_STATE.DECODED);
    assert.equal(color.ready(draw), false);
    await fixture[first](color);
    assert.equal(color.ready(draw), false);
    await fixture[first === 'link' ? 'upload' : 'link'](color);
    assert.equal(color.ready(draw), true);
    assert.equal(color.attached(draw), false);
    assert.equal(table.stateOf('hull.glb'), RESOURCE_STATE.DECODED);
    await fixture.link(pass());
    assert.deepEqual(binds, [draw], 'a warm layout never goes back into renderer.compile');
    assert.deepEqual(uploads, [draw.geometry]);
  });
}

test('fitted admission can reprepare a changed layout but never a stale or incomplete draw', async () => {
  const { state, scene, draw, link, upload, pass, binds } = gpuFixture();
  const color = pass();
  const life = color.life(scene);
  await link(color);
  await upload(color);
  const touch = { drawnLeafIds: [draw.uuid] };
  const missing = [];
  draw.material = new THREE.MeshStandardMaterial({ vertexColors: true });
  assert.equal(color.attachSubject(scene, life, touch, missing), false);
  assert.deepEqual(missing, [draw]);
  assert.equal(color.attachSubject(scene, life, { ...touch, incomplete: true }, missing), false);
  assert.deepEqual(missing, []);
  assert.equal(color.attachSubject(scene, life, { drawnLeafIds: [draw.uuid, 'removed'] }, missing), false);
  assert.deepEqual(missing, []);
  await link(color);
  assert.equal(color.attachSubject(scene, life, touch, missing), false, 'new link alone cannot cover the upload');
  assert.deepEqual(missing, [draw]);
  await upload(color);
  assert.equal(color.attached(draw), false, 'the preparation does not manufacture a fitted draw');
  assert.equal(color.attachSubject(scene, life, { drawnLeafIds: [draw.uuid] }, missing), true);
  assert.deepEqual(missing, []);
  assert.deepEqual(binds, [draw, draw]);
  state.render.admissionRunGeneration++;
  draw.material = new THREE.MeshBasicMaterial();
  assert.equal(color.attachSubject(scene, life, touch, missing), false);
  assert.deepEqual(missing, []);
});

test('a pooled Wasp part can move during rebind, but an omitted direct draw still fails', async () => {
  const { scene, draw, pass, link, upload, renderer, target } = gpuFixture();
  const root = new THREE.Group();
  const hook = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  root.add(draw, hook);
  scene.add(root);
  const color = pass(), life = color.life(root);
  await link(color);
  await upload(color);
  hook.material = new THREE.MeshStandardMaterial();
  const missing = [];
  assert.equal(color.attachSubject(root, life, { drawnLeafIds: [draw.uuid, hook.uuid] }, missing), false);
  assert.deepEqual(missing, [hook]);

  // Between selection and Three's material traversal, the second hull
  // transfers the first hull's part onto the shared chunk.
  let handle, refusal;
  renderer.compile = (view, camera, lights, programs) => {
    handle = authoredInstancePoolProbeSeam.allocateInstance(
      scene, root, hook, hook.geometry, hook.material, 'nav', {
        activateProxy() {
          hook.isMesh = false;
          hook.userData.spacefaceRenderPackagePooled = hook.userData.spacefaceInstanceProxy = true;
        },
      });
    view.traverse(leaf => { if (leaf.isMesh) programs.add(renderer.info.programs[0]); });
  };
  renderer.compile.collectsPrograms = true;
  const prepare = leaves => prepareFlightPrograms(renderer, target, {}, scene, leaves, {
    gpuPass: color, leavesOnly: true,
  }).catch(error => { refusal = error.message; throw error; });
  const redraw = async () => ({ drawnLeafIds: [draw.uuid] });
  const result = await rebindAuthoredDraws(scene, life, missing, prepare, redraw);
  assert.equal(refusal, 'No flight program selected');
  assert.equal(result.omitted, undefined);
  assert.equal(color.attachSubject(root, life, result.fresh), true, 'the direct hull still earns its own receipt');
  const unrelated = new Error('driver failed');
  await assert.rejects(rebindAuthoredDraws(scene, life, [draw], async () => { throw unrelated; }, redraw), unrelated);
  assert.equal((await rebindAuthoredDraws(scene, life, [draw], async () => {}, async () => ({}))).omitted, draw);
  await handle.release();
  assert.equal((await rebindAuthoredDraws(scene, life, missing, async () => {}, redraw)).omitted, hook,
    'a retired slot no longer covers the same node');
});

function poolWaspLamp(scene, owner, object) {
  const candidate = { owner, object, geometry: object.geometry, material: object.material, label: 'nav' };
  const handle = authoredInstancePoolProbeSeam.allocateInstance(
    scene, owner, object, object.geometry, object.material, candidate.label, {
      packageCandidate: candidate,
      activateProxy() {
        object.isMesh = false;
        object.userData.spacefaceRenderPackagePooled = object.userData.spacefaceInstanceProxy = true;
      },
    });
  candidate.key = handle.slot.chunk.pool.key;
  return handle;
}

test('a Wasp that pools a shared shader representative still prepares its direct sibling', async () => {
  const { scene, draw, pass, link, upload, renderer, target } = gpuFixture();
  const root = new THREE.Group();
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(), draw.material);
  root.add(draw, lamp);
  scene.add(root);
  const color = pass(), life = color.life(root);
  await link(color);
  await upload(color);
  draw.material = lamp.material = new THREE.MeshStandardMaterial({ vertexColors: true });
  const missing = [];
  assert.equal(color.attachSubject(root, life, { drawnLeafIds: [draw.uuid, lamp.uuid] }, missing), false);
  assert.equal(missing.length, 2);
  let handle, pooled, direct;
  const visits = [];
  renderer.compile = (view, camera, lights, programs) => {
    const leaves = [];
    view.traverse(leaf => leaves.push(leaf));
    visits.push(leaves);
    if (!handle) {
      // flightBindings keeps just one object for this exact material/layout.
      pooled = leaves[0];
      direct = pooled === draw ? lamp : draw;
      handle = poolWaspLamp(scene, root, pooled);
    }
    view.traverse(leaf => { if (leaf.isMesh) programs.add(renderer.info.programs[0]); });
  };
  renderer.compile.collectsPrograms = true;
  const prepare = async leaves => {
    await prepareFlightPrograms(renderer, target, {}, scene, leaves, { gpuPass: color, leavesOnly: true });
    await upload(color);
  };
  try {
    const { fresh, omitted } = await rebindAuthoredDraws(scene, life, missing, prepare,
      async () => ({ drawnLeafIds: [direct.uuid] }), { subject: root, gpuPass: color });
    assert.deepEqual(visits, [[pooled], [direct]]);
    assert.equal(omitted, undefined);
    assert.equal(color.attachSubject(root, life, fresh), true);
    const err = new Error('No flight program selected');
    let calls = 0;
    await assert.rejects(rebindAuthoredDraws(scene, life, [direct], async () => {
      calls++;
      throw err;
    }, async () => assert.fail('unbound direct draw')), err);
    assert.equal(calls, 1, 'a failed direct selection without a transfer is terminal');
  } finally { await handle?.release(); }
});

test('a pooled Wasp lamp returned to its hull during a queued redraw needs its own new draw', async () => {
  const { scene, draw, pass, link, upload, renderer } = gpuFixture();
  const root = new THREE.Group(), peer = new THREE.Group();
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  lamp.name = 'LOD0_MOTION_HULL_CORE_HOOK_NAV_PORT_1';
  root.add(draw, lamp);
  scene.add(root, peer);
  const color = pass(), life = color.life(root);
  await link(color);
  await upload(color);
  lamp.material = new THREE.MeshStandardMaterial();
  const missing = [];
  assert.equal(color.attachSubject(root, life, { drawnLeafIds: [draw.uuid, lamp.uuid] }, missing), false);
  assert.deepEqual(missing, [lamp]);

  const other = lamp.clone();
  peer.add(other);
  const here = poolWaspLamp(scene, root, lamp), there = poolWaspLamp(scene, peer, other);
  const touches = [], prepared = [];
  const submit = createExactSubjectSubmitter(renderer, {
    revealSubjectWithAncestors: () => () => {},
    touchExactTargetSubject(subject) {
      const drawnLeafIds = [];
      subject.traverse(node => { if (node.isMesh) drawnLeafIds.push(node.uuid); });
      touches.push(drawnLeafIds);
      if (!lamp.isMesh) {
        // The last peer goes away after submission but before the queued
        // result reaches admission. The original slot no longer exists.
        there.release();
        peer.removeFromParent();
        assert.equal(here.slot.released, true);
        assert.equal(lamp.isMesh, true);
      }
      return { drawnLeafIds };
    },
  });
  const result = await rebindAuthoredDraws(scene, life, missing, async leaves => {
    prepared.push(leaves.map(node => node.uuid));
    await link(color);
    await upload(color);
  }, beforeExactDraw => submit(root, null, true, false, { beforeExactDraw }));
  assert.deepEqual(touches, [[draw.uuid], [draw.uuid, lamp.uuid]]);
  assert.deepEqual(prepared, [[lamp.uuid]]);
  assert.equal(result.omitted, undefined);
  assert.equal(color.attachSubject(root, life, result.fresh), true);
  assert.equal(color.attached(lamp), true);
});

test('a directly drawn sibling changing material during a paced rebind needs its own upload and fresh draw', async () => {
  const { scene, draw, pass, link, upload } = gpuFixture();
  const root = new THREE.Group();
  const sibling = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  root.add(draw, sibling);
  scene.add(root);
  const color = pass(), life = color.life(root);
  await link(color);
  await upload(color);
  const receipt = { drawnLeafIds: [draw.uuid, sibling.uuid] };
  draw.material = new THREE.MeshStandardMaterial();
  const missing = [], prepared = [];
  assert.equal(color.attachSubject(root, life, receipt, missing), false);
  assert.deepEqual(missing, [draw]);
  let submissions = 0;
  const result = await rebindAuthoredDraws(scene, life, missing, async leaves => {
    prepared.push(leaves.map(node => node.uuid));
    await link(color);
    await upload(color);
  }, async beforeExactDraw => {
    if (++submissions === 1) sibling.material = new THREE.MeshStandardMaterial();
    beforeExactDraw?.();
    return receipt;
  }, { subject: root, gpuPass: color });
  assert.deepEqual(prepared, [[draw.uuid], [sibling.uuid]]);
  assert.equal(submissions, 2);
  assert.equal(result.omitted, undefined);
  assert.equal(color.attachSubject(root, life, result.fresh), true);
  assert.equal(color.attached(sibling), true);
});

for (const omitReturn of [false, true]) {
  test(`a second Wasp lamp returning before queued submission ${omitReturn ? 'still owes its own draw' : 'gets its direct upload'}`, async () => {
    const { scene, draw, pass, link, upload } = gpuFixture();
    const root = new THREE.Group(), peer = new THREE.Group();
    root.add(draw);
    scene.add(root, peer);
    const color = pass(), life = color.life(root);
    await link(color);
    await upload(color);
    const lamp = side => {
      const object = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
      object.name = 'LOD0_MOTION_HULL_CORE_HOOK_NAV_' + side + '_1';
      root.add(object);
      return object;
    };
    const pair = object => {
      const other = object.clone();
      peer.add(other);
      poolWaspLamp(scene, root, object);
      const remote = poolWaspLamp(scene, peer, other);
      return () => { remote.release(); other.removeFromParent(); };
    };
    const port = lamp('PORT'), starboard = lamp('STARBOARD');
    const retirePeer = pair(starboard);
    const opening = [draw, port], missing = [];
    assert.equal(color.attachSubject(root, life, { drawnLeafIds: opening.map(d => d.uuid) }, missing, opening), false);
    assert.deepEqual(missing, [port], 'the shared starboard lamp was never in the opening selection');
    pair(port); // The original failed leaf has since transferred to a published slot.
    const prepared = [];
    let submissions = 0;
    const result = await rebindAuthoredDraws(scene, life, missing, async leaves => {
      prepared.push(leaves.map(node => node.uuid));
      await link(color);
      await upload(color);
    }, async beforeExactDraw => {
      if (++submissions === 1) {
        retirePeer(); // While queued, before the submitter observes its live owners.
        assert.equal(starboard.isMesh, true);
        assert.equal(color.ready(starboard), false);
      }
      beforeExactDraw?.();
      return { drawnLeafIds: omitReturn && submissions === 2 ? [draw.uuid] : [draw.uuid, starboard.uuid] };
    }, { subject: root, gpuPass: color });
    assert.deepEqual(prepared, [[starboard.uuid]]);
    assert.equal(submissions, 2);
    assert.equal(result.omitted, omitReturn ? starboard : undefined);
    if (!omitReturn) {
      assert.equal(color.attachSubject(root, life, result.fresh, null, opening), true);
      assert.equal(color.attached(starboard), true);
    }
  });
}

test('opening selection can age out when an instance returns to direct drawing', async () => {
  const { scene, draw, pass, link, upload } = gpuFixture();
  const color = pass(), life = color.life(scene);
  const selected = [draw];
  await link(color);
  await upload(color);
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  scene.add(lamp);
  const touch = { drawnLeafIds: [draw.uuid, lamp.uuid] };
  const missing = [];
  assert.equal(color.attachSubject(scene, life, touch, missing, selected), false);
  assert.deepEqual(missing.map(node => node.uuid), [lamp.uuid]);
  await link(color);
  await upload(color);
  assert.equal(color.attachSubject(scene, life, touch, null, selected), true);
  lamp.removeFromParent();
  assert.equal(color.attachSubject(scene, life, touch, missing, selected), false);
  assert.deepEqual(missing, [], 'a removed draw cannot be recovered from the stale census');
});

test('a replacement renderer generation must upload even with a surviving geometry stamp', async () => {
  const { bind, draw, link, upload, pass, uploads } = gpuFixture();
  const old = pass();
  await link(old);
  await upload(old);
  bind(13);
  const replacement = pass();
  await link(replacement);
  assert.equal(old.ready(draw), false);
  assert.equal(replacement.ready(draw), false);
  await upload(replacement);
  assert.equal(uploads.length, 2);
  assert.equal(replacement.ready(draw), true);
});

test('a warm draw cannot cover another pass, preset, content revision, geometry or material layout', async () => {
  const { state, draw, scene, pass, link, upload, binds } = gpuFixture();
  const color = pass();
  await link(color);
  await upload(color);
  const depth = pass('shadow-depth');
  assert.equal(depth.ready(draw), false);
  await link(depth);
  assert.equal(depth.ready(draw), false);
  await upload(depth);
  assert.equal(depth.ready(draw), true);
  state.settings.video.qualityPreset = 'high';
  assert.equal(color.ready(draw), false);
  assert.equal(pass().ready(draw), false);
  state.settings.video.qualityPreset = 'medium';
  assert.equal(pass().ready(draw), true);
  const clone = draw.clone();
  clone.geometry = new THREE.BoxGeometry();
  scene.add(clone);
  await link(pass());
  assert.equal(pass().ready(clone), false);
  assert.equal(binds.at(-1), clone);
  await upload(pass());
  assert.equal(pass().ready(clone), true);
  draw.geometry.userData.spacefaceCpuDetach.contentHash = 'hull-v2';
  assert.equal(pass().ready(draw), false);
  draw.material.vertexColors = true;
  assert.equal(pass().ready(clone), false);
});

function loaderSetup() {
  const files = ['wholeships/a.glb', 'wholeships/b.glb', 'wholeships/c.glb'];
  const stackFor = ({ sectorId, mode }) => (mode === 'adventure' && sectorId
    ? [
      { tier: 'mode', manifestId: 'mode:adventure', files: [], rows: [] },
      { tier: 'sector', manifestId: `manifest:${sectorId}`, files, rows: [{ family: 'enemy-hull', id: sectorId, files }] },
    ]
    : [{ tier: 'mode', manifestId: 'mode:adventure', files: [], rows: [] }]);
  const planTable = createResidencyPlanTable({ fileBytesEstimate: MB });
  const bank = createSectorArchetypeBank({ planTable, stackFor, getPresetId: () => 'medium', warn: () => {} });
  return { bank, planTable, files };
}

test('isSectorLoaded is the Plan finishing, and the arrival joins a charge prefetch instead of restarting it', async () => {
  const { bank, planTable } = loaderSetup();
  const loaded = [];
  const releases = [];
  const loadItem = (item) => new Promise((resolve) => { loaded.push(item.key); releases.push(() => resolve({})); });
  const charge = bank.prefetchSector('sector_ceres_belt', { owner: 'charge', loadItem, concurrency: 1 });
  const plan = bank.planOf('sector_ceres_belt');
  assert.equal(plan.deadlineClass, DEADLINE_CLASS.RUNWAY, 'a charge prefetch is a runway load');
  assert.equal(bank.isSectorLoaded('sector_ceres_belt'), false);
  await new Promise((resolve) => setTimeout(resolve, 5));
  bank.beginArrival('sector_ceres_belt', 1);
  assert.equal(bank.planOf('sector_ceres_belt'), plan, 'the same Plan: the run is not restarted');
  assert.equal(plan.deadlineClass, DEADLINE_CLASS.BLOCKING, 'the arrival makes it BLOCKING: the veil waits on it');
  assert.equal(planTable.gate(plan).open, false);
  for (let i = 0; i < 20 && !bank.isSectorLoaded('sector_ceres_belt'); i += 1) {
    while (releases.length) releases.shift()();
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  await charge.ready;
  assert.equal(bank.isSectorLoaded('sector_ceres_belt'), true);
  assert.equal(planTable.gate(plan).open, true);
  assert.equal(bank.loadProgress('sector_ceres_belt'), 1);
  assert.equal(loaded.length, 3, 'each file decoded once');
});

test('a file that fails to load is counted once and the plan still opens', async () => {
  const { bank, planTable } = loaderSetup();
  const loadItem = async (item) => { if (item.key.endsWith('b.glb')) throw new Error('boom'); return {}; };
  const handle = bank.loadSector('sector_ceres_belt', { owner: 'arrival', loadItem });
  await handle.ready;
  const gate = planTable.gate(bank.planOf('sector_ceres_belt'));
  assert.equal(gate.open, true);
  assert.equal(gate.settled, true);
  assert.equal(gate.complete, false, 'a failed required key never reports successful completion');
  assert.equal(gate.failed, 1);
  assert.equal(bank.loadFailure('sector_ceres_belt').failedKeys.length, 1);
});

test('a lease that goes before the run finishes cancels nothing finished and leaves the keys requested', async () => {
  const { bank, planTable } = loaderSetup();
  let release = null;
  const loadItem = () => new Promise((resolve) => { release = () => resolve({}); });
  bank.prefetchSector('sector_ceres_belt', { owner: 'charge', loadItem, concurrency: 1 });
  await new Promise((resolve) => setTimeout(resolve, 5));
  bank.releaseSector(null, { owner: 'charge' });
  bank.releaseAll();
  release();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(bank.isSectorLoaded('sector_ceres_belt'), false, 'an aborted run is never reported loaded');
  assert.equal(planTable.gate(bank.planOf('sector_ceres_belt')).complete, false);
  assert.equal(planTable.gate(bank.planOf('sector_ceres_belt')).settled, false);
});

test('prepareSectorCast marks keys DECODED in the same table the loader reads', async () => {
  const { bank, planTable } = loaderSetup();
  const state = { world: { currentSectorId: 'sector_ceres_belt' }, entities: new Map() };
  await bank.prepareSectorCast({ sectorId: 'sector_ceres_belt', state, loadItem: async () => ({}), concurrency: 2, pinActive: false });
  assert.ok(planTable.residentCount() > 0, 'the closed-cast top-up writes the one table');
  assert.equal(bank.isSectorCastResident('sector_ceres_belt'), true);
  assert.equal(bank.stats().residentArchetypes, planTable.residentCount());
});

// ---------------------------------------------------------------------------------------------
// The heist payload bodies are rows of the Tethys sector, and the loader resolves them to exactly the
// file and slot the draw path picks.
// ---------------------------------------------------------------------------------------------
import { levelStackFor } from '../src/render/contentManifest.js';
import { resolveSectorCastItemLoadSpec, stackCastItems } from '../src/render/sectorArchetypeBank.js';
import { authoredPayloadFileForEntity, authoredPayloadSlotForEntity } from '../src/render/partsLibrary.js';
import { HEIST_LAUNCH_VARIANTS, PQ019_HEIST_SECTOR_ID } from '../src/data/heistFacilities.js';

test('every heist launch variant payload is a Tethys manifest row that loads to the draw path file and slot', () => {
  const items = stackCastItems(levelStackFor({ mode: 'adventure', sectorId: PQ019_HEIST_SECTOR_ID }));
  for (const variant of Object.values(HEIST_LAUNCH_VARIANTS)) {
    const assetId = variant.payload.authoredPayloadAssetId;
    const entity = { type: 'payload', data: { authoredPayloadAssetId: assetId } };
    const file = authoredPayloadFileForEntity(entity);
    const item = items.find((entry) => entry.key === file.toLowerCase());
    assert.ok(item, `${assetId}: the Tethys stack names ${file}`);
    const spec = resolveSectorCastItemLoadSpec(item);
    assert.equal(spec.url, `assets/ships/release/parts/${file}`);
    assert.equal(spec.slot, authoredPayloadSlotForEntity(entity), `${assetId}: the slot the draw path loads it in`);
  }
});
