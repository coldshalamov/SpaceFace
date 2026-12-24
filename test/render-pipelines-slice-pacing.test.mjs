import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// The binding layouts read the expanded Three shader chunks. Use the player's build even when
// running this file directly with node --test.
import '../scripts/test-kit/register.mjs';
const THREE = await import('three');
const {
  createSlicedYield, OPENING_CENSUS_SLICE_MS, prepareFlightPrograms, prepareMobileOpeningFirstPicture,
} = await import('../src/render/pipelineReadiness.js');
const { flightBindings } = await import('../src/render/programTable.js');

// render-pipelines paid two pacers on one program-table issue. The device queue gives a turn
// eight units and every further turn waits for its own timer task. The cook's 6 ms slice clock
// then ran through that wait, billed the idle hop as issue work and bought a presented-frame
// yield on top of the turn. The slicer now restarts the caller's clock when the turn resumes.
// The first two tests drive the real prepareFlightPrograms, issue slicer, device queue (its own
// timers), sliced clock and exact-program watcher; only the renderer's GL surface is a stand-in.

const SLICE_MS = 6; // flightCook.js: the census pace of the cook and of the exact submission
const HOP_MS = 4; // a nested setTimeout never fires sooner
const ISSUES = [3, 3, 8, 8, 8, 8, 2].map(units => ['issue', units]);

// One material a mesh: flightBindings keeps one draw per material and layout.
function bindingScene(count) {
  const scene = new THREE.Scene();
  for (let i = 0; i < count; i++) scene.add(new THREE.Mesh());
  return scene;
}

// The renderer surface prepareFlightPrograms touches. `onIssue` runs inside one device turn.
function issueRenderer(order, onIssue) {
  const issued = [];
  let target = 'screen';
  const program = { program: {}, isReady: () => true, getUniforms() { order.push('reflect'); } };
  const gl = { isContextLost: () => false };
  const renderer = {
    domElement: new EventTarget(), info: { programs: [] }, properties: new WeakMap(),
    extensions: { get: () => ({}) },
    getContext: () => gl, getRenderTarget: () => target, setRenderTarget: value => { target = value; },
    compileAsync() { throw new Error('expected the sliced issue route'); },
    compile(view, camera, lights, selected) {
      assert.equal(target, 'flight', 'each slice borrows the real target');
      let units = 0;
      view.traverse(draw => { units += 1; issued.push(draw); });
      selected.add(program);
      if (!renderer.info.programs.includes(program)) renderer.info.programs.push(program);
      order.push(['issue', units]);
      onIssue();
      return new Set();
    },
  };
  renderer.compile.collectsPrograms = true;
  return { renderer, issued };
}

// The cook hands the slicer a sliced clock. `afterConsultation` models what happens between two
// turns: the slicer asks the clock, then the queue waits for its own timer task before resuming.
function slicedPace(clock, order, afterConsultation = () => {}) {
  const counts = { consultations: 0, restarts: 0 };
  const sliced = createSlicedYield(async () => { order.push(['frame']); }, { sliceMs: SLICE_MS, now: clock });
  const pace = async () => {
    counts.consultations += 1;
    const yielded = await sliced();
    afterConsultation(counts.consultations);
    return yielded;
  };
  pace.restart = () => { counts.restarts += 1; sliced.restart(); };
  return { pace, counts };
}

test('streamed compilation budgets distinct links after a long run of cached materials', async () => {
  const scene = bindingScene(80);
  const expected = flightBindings([scene]).draws;
  const { renderer, issued } = issueRenderer([], () => {});
  const shared = { program: {}, isReady: () => true, getUniforms() {} };
  const turns = [];
  let active = 0, max = 0;
  renderer.compile = (view, camera, lights, selected) => {
    const before = issued.length;
    view.traverse(draw => {
      issued.push(draw);
      if (issued.length <= 68) selected.add(shared);
      else {
        max = Math.max(max, ++active);
        let linked = false;
        selected.add({ program: {}, isReady() {
          if (!linked) { active--; linked = true; }
          return true;
        }, getUniforms() {} });
      }
    });
    turns.push(issued.length - before);
  };
  renderer.compile.collectsPrograms = renderer.compile.selectsDuringTraversal = true;
  const receipt = await prepareFlightPrograms(renderer, 'flight', {}, scene, [scene]);
  assert.equal(receipt.table, 13);
  assert.ok(issued.length === expected.length && issued.every((draw, i) => draw === expected[i]));
  assert.ok(Math.max(...turns) > 8, 'cached materials amortize device turns');
  assert.ok(max > 0 && max <= 3, 'a cache-hit streak cannot oversubscribe the compiler');
  assert.equal(renderer.getRenderTarget(), 'screen');
});

test('a material array is split before the driver reserves each single or double face', async () => {
  const scene = bindingScene(1);
  const mesh = scene.children[0];
  const materials = mesh.material = [true, false, true, true, false].map(double =>
    new THREE.MeshBasicMaterial(double ? { transparent: true, side: THREE.DoubleSide, forceSinglePass: false } : {}));
  const { renderer, issued } = issueRenderer([], () => {});
  let active = 0, peak = 0;
  renderer.compile = (view, camera, lights, selected) => view.traverse(draw => {
    assert.equal(draw.geometry === mesh.geometry, true);
    assert.equal(Array.isArray(draw.material), false);
    issued.push(draw.material);
    const faces = draw.material.side === THREE.DoubleSide ? 2 : 1;
    for (let i = 0; i < faces; ++i) {
      peak = Math.max(peak, ++active);
      let linked = false;
      selected.add({ program: {}, getUniforms() {}, isReady() {
        if (!linked) { active--; linked = true; }
        return true;
      } });
    }
  });
  renderer.compile.collectsPrograms = renderer.compile.selectsDuringTraversal = true;
  const receipt = await prepareFlightPrograms(renderer, 'flight', {}, scene, [scene]);
  assert.equal(receipt.table, 8);
  assert.equal(issued.length, materials.length);
  assert.ok(issued.every((material, i) => material === materials[i]));
  assert.ok(peak > 0 && peak <= 3);
  assert.equal(mesh.material === materials, true);
});

test('a program-table issue no longer buys a presented-frame yield for the device turn it already waited for', async () => {
  // Forty bindings: three a turn while a new program is linking, then eight: seven turns, six idle 4 ms hops
  // between them. A clock that ran through the hops read 4 ms by the second turn and 8 ms by the third.
  for (const workMs of [0, 3]) {
    const scene = bindingScene(40);
    const expected = flightBindings([scene]).draws;
    assert.equal(expected.length, 40, 'one binding a mesh');
    let clock = 0;
    const order = [];
    const { renderer, issued } = issueRenderer(order, () => { clock += workMs; });
    const { pace, counts } = slicedPace(() => clock, order, consultation => {
      if (consultation <= 6) clock += HOP_MS;
    });
    const receipt = await prepareFlightPrograms(renderer, 'flight', {}, scene, [scene], { yieldToMain: pace });

    assert.deepEqual(order, [...ISSUES, 'reflect'],
      `${workMs} ms of issue work a turn: the turns in order, the reflection last, `
      + 'and no frame wait on top of the hops the queue already paid');
    assert.ok(issued.length === expected.length && issued.every((draw, index) => draw === expected[index]),
      'every binding is issued exactly once, in table order');
    assert.deepEqual(counts, { consultations: 6, restarts: 6 },
      'the pacer is still asked once between every two turns and is told about each resume');
    assert.equal(receipt.skipped, false);
    assert.equal(receipt.bindings, 40);
    assert.equal(receipt.table, 1);
    assert.equal(receipt.issued, 1);
    assert.equal(renderer.getRenderTarget(), 'screen', 'the previous target is restored');
  }
});

test('a program-table issue still yields to the presented frame once its own work fills the slice', async () => {
  // Seven milliseconds of real issue work a turn fills the slice after every turn.
  const scene = bindingScene(40);
  let clock = 0;
  const order = [];
  const { renderer } = issueRenderer(order, () => { clock += 7; });
  const { pace } = slicedPace(() => clock, order);
  const receipt = await prepareFlightPrograms(renderer, 'flight', {}, scene, [scene], { yieldToMain: pace });
  assert.deepEqual(order, [...ISSUES.flatMap((issue, i) => (i ? [['frame'], issue] : [issue])), 'reflect'],
  'a full slice still yields before the next turn is queued');
  assert.equal(receipt.bindings, 40);
});

// The two capture drivers and the residency receipt used to pay one raw yield a census leg. The
// frame host starts four continuations a frame, so a quarter frame went to a fraction of a
// millisecond of reading. They now share a frame until OPENING_CENSUS_SLICE_MS of reading has run.

test('the opening plan capture shares one presented frame across cheap census legs', async t => {
  // 200 legs of 0.07 ms: 14 ms of reading, with a frame wait each time a census slice of it has run.
  const LEG_MS = 0.07;
  const legsPerSlice = Math.ceil(OPENING_CENSUS_SLICE_MS / LEG_MS);
  const plan = { complete: true, firstPlayablePipelineSet: { complete: true } };
  const order = [];
  const seen = { legs: 0, waitsAfter: [] };
  let clock = 0;
  t.mock.method(performance, 'now', () => clock);
  const render = {
    async prepareOpeningFirstPicture() { order.push('seal'); return true; },
    // Each leg spends its reading time before it yields.
    *captureOpeningSubmissionPlanSteps() {
      for (let leg = 1; leg <= 200; leg++) { clock += LEG_MS; seen.legs = leg; yield; }
      return plan;
    },
    async drainOpeningSubmissionPlan() { order.push('admit'); return { materials: 0 }; },
    async prepareOpeningGpuResources() { order.push('resources'); return { skipped: false, textures: 0 }; },
  };
  const admitted = await prepareMobileOpeningFirstPicture(render, {
    yieldToMain: async () => { seen.waitsAfter.push(seen.legs); },
  });

  assert.equal(seen.legs, 200, 'every census leg ran');
  assert.deepEqual(seen.waitsAfter, [legsPerSlice, legsPerSlice * 2],
    'a frame wait after 86 legs (6.02 ms of reading) and after 172, not after each of the 200 legs');
  assert.deepEqual(order, ['seal', 'admit', 'resources']);
  assert.equal(admitted.plan, plan);
});

test('the opening plan capture still checks its owner before every census leg', async () => {
  let active = true;
  let legs = 0;
  const render = {
    async prepareOpeningFirstPicture() { return true; },
    *captureOpeningSubmissionPlanSteps() {
      for (;;) { legs += 1; if (legs === 7) active = false; yield; }
    },
    async drainOpeningSubmissionPlan() { throw new Error('a retired owner must not reach admission'); },
    async prepareOpeningGpuResources() { throw new Error('a retired owner must not reach residency'); },
  };
  await assert.rejects(prepareMobileOpeningFirstPicture(render, {
    isActive: () => active, yieldToMain: async () => {},
  }), /superseded/);
  assert.equal(legs, 7,
    'the seventh leg retired the owner and no eighth leg ran, though the slice had spent far less than 6 ms');
});

test('the residency receipt shares a frame across its census legs instead of yielding per leg', () => {
  // The receipt walker is driven inside the renderer, so this reads its source the way
  // startup-geometry-residency.test.mjs reads the same admission.
  const source = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  const start = source.indexOf('state.render.prepareOpeningGpuResources = async');
  const end = source.indexOf('// Collision/socket/landing debug toggle', start);
  assert.ok(start >= 0 && end > start, 'the opening GPU resource boundary must remain present');
  const openingAdmission = source.slice(start, end);
  const receipt = openingAdmission.indexOf('const receiptIter = createOpeningSubmissionReceiptSteps(');
  assert.ok(receipt >= 0, 'the receipt walker must be driven from the opening admission');
  const loop = openingAdmission.slice(receipt, openingAdmission.indexOf("'opening.receipt'", receipt));
  assert.match(loop, /await receiptYield\(\);/, 'the receipt legs wait on the shared-frame slice clock');
  assert.doesNotMatch(loop, /await yieldToBrowser\(\)/, 'no leg pays a whole frame on its own');
  assert.match(openingAdmission.slice(receipt - 500, receipt),
    /const receiptYield = createSlicedYield\(yieldToBrowser, \{\s*sliceMs: OPENING_CENSUS_SLICE_MS,/,
    'the receipt rides the opening census slice');
});
