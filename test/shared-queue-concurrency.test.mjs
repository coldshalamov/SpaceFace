import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { preparePipelineSubjectResidency } from '../src/render/renderer.js';
import { beginScenePipelineReadinessBatch, scenePipelineReadinessBatchOpen, createGpuResidencyAdmissionTracker } from '../src/render/pipelineReadiness.js';
import { makeGpuQueueSubmitter, scheduleDeviceCheck, submitFlightUpload } from '../src/render/gpuQueuePace.js';
import { prepareStartupGpuResidency, prepareStartupGeometryResidency } from '../src/render/residencyManager.js';

function fixture({ parallel = false, rejectIndex = -1 } = {}) {
  let queued = 0, peak = 0, target = null;
  const submissions = [], uploads = [], geometrySubmissions = [], geometryCompiles = [], drains = [], events = [];
  const gl = { getExtension: () => parallel ? {} : null, isContextLost: () => false,
    finish() { assert.fail('serial submission must not block on the driver'); },
    flush() { events.push('drain'); drains.push(queued); queued = 0; } };
  const renderer = { getContext: () => gl, extensions: { get: () => parallel ? {} : null },
    getRenderTarget: () => target, setRenderTarget: (next) => { target = next; } };
  renderer.initTexture = (texture) => { uploads.push(texture.name); queued++; peak = Math.max(peak, queued); };
  const viewport = new THREE.Vector4(1, 2, 3, 4);
  const scissor = new THREE.Vector4(5, 6, 7, 8);
  Object.assign(renderer, {
    autoClear: true, xr: { enabled: true }, shadowMap: { autoUpdate: true, needsUpdate: true },
    getViewport: out => out.copy(viewport), setViewport: (x, y, z, w) => x && x.isVector4 ? viewport.copy(x) : viewport.set(x, y, z, w),
    getScissor: out => out.copy(scissor), setScissor: (x, y, z, w) => x && x.isVector4 ? scissor.copy(x) : scissor.set(x, y, z, w),
    getScissorTest: () => false, setScissorTest() {},
    render(scene) { events.push('geometry:draw'); geometrySubmissions.push(scene.name); queued++; peak = Math.max(peak, queued); },
  });
  const fault = new Error('compile failed');
  renderer.domElement = { addEventListener() {}, removeEventListener() {} };
  renderer.properties = { get: () => ({ currentProgram: { program: {}, isReady: () => true } }) };
  renderer.compileAsync = () => { throw new Error('owned readiness must handle compilation'); };
  renderer.compile = (subject) => {
    if (subject.name.startsWith('SF_StartupGeometryResidencyBatch:')) {
      events.push('geometry:compile'); geometryCompiles.push(subject.name);
    }
    const materials = new Set();
    subject.traverse((node) => {
      if (!node.isMesh) return;
      if (submissions.length === rejectIndex) throw fault;
      submissions.push(node.name); queued++; peak = Math.max(peak, queued);
      materials.add(node.material);
    });
    return materials;
  };
  return { renderer, submissions, uploads, geometrySubmissions, geometryCompiles, events, drains, fault, peak: () => peak };
}


function residencyFixture(h) {
  return createGpuResidencyAdmissionTracker((subject) => prepareStartupGpuResidency(h.renderer, subject, {
    yieldToMain: async () => {}, includeGeometry: false,
  }));
}
function textureRoot(index) {
  const texture = new THREE.Texture();
  texture.name = `upload-${index}`;
  return new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: texture }));
}

test('flight uploads on a parallel-link device share one turn budget with program checks', async () => {
  const { renderer, uploads } = fixture({ parallel: true });
  renderer.userData = { spacefaceHiddenLinkWindow: () => false };
  const init = renderer.initTexture;
  let current = 0, peak = 0;
  const issued = () => {
    if (current === 0) queueMicrotask(() => { current = 0; });
    peak = Math.max(peak, ++current);
  };
  renderer.initTexture = texture => { issued(); init(texture); };
  renderer.initGeometryBuffers = () => { issued(); };
  const options = { yieldToMain: async () => {}, includeGeometry: false };
  const tasks = Array.from({ length: 18 }, (_, i) =>
    prepareStartupGpuResidency(renderer, textureRoot(i), options));
  let links = 0;
  for (let i = 0; i < 9; i++) tasks.push(new Promise(resolve =>
    scheduleDeviceCheck(renderer.getContext(), turn => {
      turn.queries++;
      links++;
      issued();
      resolve();
    }, 0)));
  tasks.push(prepareStartupGeometryResidency(renderer, textureRoot(90), { yieldToMain: options.yieldToMain }));
  await Promise.all(tasks);
  assert.equal(uploads.length, 18);
  assert.equal(links, 9);
  assert.ok(peak <= 8, 'no sibling producer may open a second budget in this turn');
});

test('a failed upload and a replaced context do not poison the device queue', async () => {
  const { renderer, fault } = fixture({ parallel: true });
  const retired = submitFlightUpload(renderer, () => assert.fail('retired upload ran'));
  renderer.properties = {};
  const failure = submitFlightUpload(renderer, () => { throw fault; });
  const next = submitFlightUpload(renderer, () => 'present');
  await Promise.all([
    assert.rejects(retired, { name: 'AbortError' }),
    assert.rejects(failure, error => error === fault),
    next.then(value => assert.equal(value, 'present')),
  ]);
});

for (const count of [1, 8, 32]) {
  test(`${count} actual residency producers share a bounded submission queue`, async () => {
    const h = fixture();
    const tracker = residencyFixture(h);
    const operations = Array.from({ length: count }, (_, index) => tracker.prepare(textureRoot(index)));
    const results = await Promise.all(operations);
    assert.equal(results.every(result => result.textures === 1), true);
    assert.equal(h.uploads.length, count);
    assert.deepEqual(h.drains, Array(count).fill(1), 'each real upload owns submission through drain');
    assert.equal(h.peak(), 1);
    assert.equal(tracker.pendingCount, 0);
    console.log(JSON.stringify({ owner: 'residency', producers: count, peak: h.peak(), drains: h.drains }));
  });
}

test('geometry residency shares the same submit/drain reservation and restores state', async () => {
  const h = fixture();
  const entryTarget = { name: 'entry-target' };
  h.renderer.setRenderTarget(entryTarget);
  const tracker = residencyFixture(h);
  const uploads = Array.from({ length: 8 }, (_, index) => tracker.prepare(textureRoot(index)));
  const geometryRoot = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const geometry = prepareStartupGeometryResidency(h.renderer, geometryRoot, { yieldToMain: async () => {} });
  const [result] = await Promise.all([geometry, ...uploads]);
  assert.equal(result.skipped, false);
  assert.equal(h.geometrySubmissions.length, 1);
  assert.equal(h.peak(), 1);
  assert.deepEqual(h.drains, Array(10).fill(1), 'only texture, private geometry program and proxy uploads drain');
  assert.equal(h.geometryCompiles.length, 1);
  const compileAt = h.events.indexOf('geometry:compile'), drawAt = h.events.indexOf('geometry:draw');
  assert.ok(drawAt > compileAt);
  assert.ok(h.events.slice(compileAt + 1, drawAt).includes('drain'), 'private program drains before its draw');
  assert.equal(h.renderer.getRenderTarget(), entryTarget);
  assert.equal(h.renderer.xr.enabled, true);
  assert.equal(h.renderer.shadowMap.autoUpdate, true);
  assert.equal(geometryRoot.geometry.userData.spacefaceGpuResident, true);
});

test('KHR texture residency producers remain overlapping and never force finish', async () => {
  const h = fixture({ parallel: true });
  const tracker = residencyFixture(h);
  await Promise.all(Array.from({ length: 8 }, (_, index) => tracker.prepare(textureRoot(index))));
  assert.equal(h.uploads.length, 8);
  assert.equal(h.peak(), 8);
  assert.deepEqual(h.drains, []);
});

test('residency owner retired while queued cannot upload after its earlier yield check', async () => {
  const h = fixture(); let release, active = true;
  const gate = new Promise(resolve => { release = resolve; });
  const submit = makeGpuQueueSubmitter(h.renderer, { paceQueue: async () => {} });
  const held = submit(() => gate);
  const error = new Error('retired residency owner');
  const residency = prepareStartupGpuResidency(h.renderer, textureRoot(0), {
    yieldToMain: async () => {}, includeGeometry: false,
    beforeSubmit: () => { if (!active) throw error; },
  });
  const rejected = assert.rejects(residency, value => value === error);
  await Promise.resolve(); active = false; release();
  await Promise.all([held, rejected]);
  assert.deepEqual(h.uploads, []);
  await prepareStartupGpuResidency(h.renderer, textureRoot(1), { yieldToMain: async () => {}, includeGeometry: false });
  assert.deepEqual(h.uploads, ['upload-1']);
});

test('a replacement residency owner does not inherit a queued same-subject promise', async () => {
  let releaseOld, oldActive = true, calls = 0;
  const oldWork = new Promise((resolve, reject) => { releaseOld = { resolve, reject }; });
  const oldOwner = () => oldActive;
  const newOwner = () => true;
  const tracker = createGpuResidencyAdmissionTracker((_subject, options) => {
    calls++;
    return options.ownerKey === oldOwner ? oldWork : Promise.resolve({ resident: true });
  });
  const subject = { name: 'shared instance-pool chunk' };

  const oldAdmission = preparePipelineSubjectResidency(tracker, subject, { isActive: oldOwner });
  await Promise.resolve();
  const replacementAdmission = preparePipelineSubjectResidency(tracker, subject, { isActive: newOwner });
  oldActive = false;
  releaseOld.reject(Object.assign(new Error('retired pool owner'), {
    name: 'AbortError', code: 'GPU_RESIDENCY_OWNER_INACTIVE',
  }));

  await assert.rejects(oldAdmission, (error) => error.code === 'GPU_RESIDENCY_OWNER_INACTIVE');
  assert.deepEqual(await replacementAdmission, { resident: true });
  assert.equal(calls, 2, 'the replacement owner submits its own residency pass');
});

test('a texture deadline that expires in the queue still prevents submission', async () => {
  const h = fixture(); let release, now = 0;
  const gate = new Promise(resolve => { release = resolve; });
  const held = makeGpuQueueSubmitter(h.renderer, { paceQueue: async () => {} })(() => gate);
  const residency = prepareStartupGpuResidency(h.renderer, textureRoot(0), {
    yieldToMain: async () => {}, includeGeometry: false, now: () => now, deadlineMs: 10,
  });
  await Promise.resolve(); now = 10; release(); await held;
  const result = await residency;
  assert.equal(result.partial, true);
  assert.equal(result.textures, 0);
  assert.deepEqual(h.uploads, []);
});

test('failed native texture upload preserves error and allows the next real residency producer', async () => {
  const h = fixture(), error = new Error('texture driver failure');
  const initTexture = h.renderer.initTexture;
  h.renderer.initTexture = () => { throw error; };
  await assert.rejects(prepareStartupGpuResidency(h.renderer, textureRoot(0), {
    yieldToMain: async () => {}, includeGeometry: false,
  }), value => value === error);
  h.renderer.initTexture = initTexture;
  await prepareStartupGpuResidency(h.renderer, textureRoot(1), { yieldToMain: async () => {}, includeGeometry: false });
  assert.deepEqual(h.uploads, ['upload-1']);
});


test('failed geometry prefix restores target and releases the next real upload', async () => {
  const h = fixture(), error = new Error('geometry driver failure');
  const entryTarget = { name: 'entry-target' };
  h.renderer.setRenderTarget(entryTarget);
  const render = h.renderer.render;
  h.renderer.render = (scene, camera) => { render(scene, camera); throw error; };
  const root = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  await assert.rejects(prepareStartupGeometryResidency(h.renderer, root, { yieldToMain: async () => {} }), value => value === error);
  assert.equal(h.renderer.getRenderTarget(), entryTarget);
  assert.equal(h.renderer.xr.enabled, true);
  assert.notEqual(root.geometry.userData.spacefaceGpuResident, true);
  h.renderer.render = render;
  await prepareStartupGpuResidency(h.renderer, textureRoot(1), { yieldToMain: async () => {}, includeGeometry: false });
  assert.deepEqual(h.drains, [1, 1, 1], 'program, failed draw prefix, then next texture each drain');
  assert.deepEqual(h.uploads, ['upload-1']);
});

test('a lost context stops texture and geometry residency without stamping uploads', async () => {
  const h = fixture();
  h.renderer.getContext().isContextLost = () => true;
  const options = { yieldToMain: async () => {} };
  // Since 0b94e1f38cb1 a texture pass refuses a lost context outright instead of reporting it.
  await assert.rejects(prepareStartupGpuResidency(h.renderer, textureRoot(1), { ...options, includeGeometry: false }),
    /superseded/);
  const root = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const geometry = await prepareStartupGeometryResidency(h.renderer, root, options);
  assert.equal(geometry.contextLost, true);
  assert.deepEqual(h.uploads, []);
  assert.deepEqual(h.geometrySubmissions, []);
  assert.notEqual(root.geometry.userData.spacefaceGpuResident, true);
  h.renderer.getContext().isContextLost = () => false;
  await prepareStartupGpuResidency(h.renderer, textureRoot(2), { ...options, includeGeometry: false });
  assert.deepEqual(h.uploads, ['upload-2']);
});


test('geometry private-program failure drains its prefix and releases the next texture producer', async () => {
  const h = fixture(), error = new Error('private program driver failure');
  const target = { name: 'presented' }; h.renderer.setRenderTarget(target);
  const compile = h.renderer.compile;
  h.renderer.compile = (scene) => { compile(scene); throw error; };
  const root = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  await assert.rejects(prepareStartupGeometryResidency(h.renderer, root, { yieldToMain: async () => {} }), value => value === error);
  assert.deepEqual(h.geometrySubmissions, []);
  assert.equal(h.renderer.getRenderTarget(), target);
  assert.equal(h.renderer.xr.enabled, true);
  assert.notEqual(root.geometry.userData.spacefaceGpuResident, true);
  await prepareStartupGpuResidency(h.renderer, textureRoot(1), { yieldToMain: async () => {}, includeGeometry: false });
  assert.deepEqual(h.drains, [1, 1]);
});

test('geometry retirement during the private-program drain refuses its later draw', async () => {
  const h = fixture(); let active = true, release, entered;
  const gate = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { entered = resolve; });
  const root = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const run = prepareStartupGeometryResidency(h.renderer, root, {
    yieldToMain: async () => {}, isActive: () => active,
    paceQueue: async () => { h.renderer.getContext().flush(); entered(); await gate; },
  });
  const rejected = assert.rejects(run, /Residency program was not ready/);
  await started;
  const next = prepareStartupGpuResidency(h.renderer, textureRoot(1), { yieldToMain: async () => {}, includeGeometry: false });
  active = false; release(); await Promise.all([rejected, next]);
  assert.deepEqual(h.geometrySubmissions, []);
  assert.notEqual(root.geometry.userData.spacefaceGpuResident, true);
  assert.deepEqual(h.drains, [1, 1]);
  assert.deepEqual(h.uploads, ['upload-1']);
});

test('geometry private warm-up never joins an enclosing batch when KHR appears inside compile', async () => {
  const h = fixture(), batch = beginScenePipelineReadinessBatch(h.renderer);
  batch.join = () => { throw new Error('private geometry program joined its enclosing batch'); };
  const compile = h.renderer.compile;
  h.renderer.compile = (scene) => {
    const materials = compile(scene);
    h.renderer.extensions.get = () => ({});
    h.renderer.getContext().getExtension = () => ({});
    return materials;
  };
  const root = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  try {
    const result = await prepareStartupGeometryResidency(h.renderer, root, { yieldToMain: async () => {} });
    assert.equal(result.skipped, false);
    assert.equal(h.geometryCompiles.length, 1);
    assert.equal(h.geometrySubmissions.length, 1);
    assert.deepEqual(h.drains, [1, 1]);
    assert.equal(h.peak(), 1);
  } finally { batch.close(); }
  assert.equal(scenePipelineReadinessBatchOpen(), false);
});

test('concurrent residency producers recheck a shared texture stamp after waiting', async () => {
  const h = fixture(), root = textureRoot(1);
  const results = await Promise.all(Array.from({ length: 8 }, () => prepareStartupGpuResidency(h.renderer, root, {
    yieldToMain: async () => {}, includeGeometry: false,
  })));
  assert.deepEqual(h.uploads, ['upload-1']);
  assert.equal(results.reduce((sum, result) => sum + result.residentTextures, 0), 7);
  assert.equal(h.drains.reduce((sum, queued) => sum + queued, 0), 1);
  assert.equal(h.peak(), 1);
});

test('sibling flight uploads reserve their bytes against the turn already spent', async (t) => {
  let turn = 0;
  const turns = [[]];
  const timeout = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', (fn, ...args) => timeout((...params) => {
    turns[++turn] = [];
    fn(...params);
  }, ...args));
  const { renderer } = fixture({ parallel: true });
  const MiB = 1024 * 1024;
  const plan = [
    ['first-1.5', 1.5 * MiB],
    ['second-1.5', 1.5 * MiB],
    ['half-a', MiB],
    ['half-b', MiB],
    ['oversized', 3 * MiB],
    ['zero-cost', 0],
  ];
  const issues = [], counts = new Map();
  const pending = plan.map(([name, bytes]) => submitFlightUpload(renderer, () => {
    issues.push(name);
    counts.set(name, (counts.get(name) ?? 0) + 1);
    turns[turn].push(name);
    return name;
  }, bytes));
  assert.deepEqual(await Promise.all(pending), plan.map(([name]) => name));
  assert.deepEqual(issues, plan.map(([name]) => name),
    'uploads issue in FIFO order, never rotated behind newer siblings');
  assert.deepEqual(plan.map(([name]) => counts.get(name) ?? 0), plan.map(() => 1),
    'exactly one issue per upload');
  const groups = turns.filter(group => group.length);
  assert.deepEqual(groups, [
    ['first-1.5'],
    ['second-1.5'],
    ['half-a', 'half-b'],
    ['oversized'],
    ['zero-cost'],
  ], 'no turn combines a map that would overrun the bytes already spent, and the oversized map is not starved');
  const bytesByName = new Map(plan);
  for (const group of groups) {
    const total = group.reduce((sum, name) => sum + bytesByName.get(name), 0);
    assert.ok(total <= 2 * MiB || group.length === 1,
      `turn ${group.join(',')} issued ${total} bytes in one turn`);
  }
});

test('a properties change while an upload waits for byte budget aborts it and later uploads still work', async () => {
  const { renderer } = fixture({ parallel: true });
  const MiB = 1024 * 1024;
  let firstIssues = 0, deferredIssues = 0;
  const first = submitFlightUpload(renderer, () => { firstIssues++; return 'first'; }, 1.5 * MiB);
  const deferred = submitFlightUpload(renderer, () => { deferredIssues++; return 'deferred'; }, 1.5 * MiB);
  assert.equal(await first, 'first');
  // Awaiting the first upload resumes in a microtask, before the pending
  // armDeviceQueue timer fires the next turn: the second upload is still
  // deferred at the head of the queue with its issue not yet run.
  renderer.properties = {};
  await assert.rejects(deferred, { name: 'AbortError' });
  assert.equal(firstIssues, 1);
  assert.equal(deferredIssues, 0, 'retired deferred upload must not issue');
  let laterIssues = 0;
  assert.equal(await submitFlightUpload(renderer, () => { laterIssues++; return 'later'; }, 1024), 'later');
  assert.equal(laterIssues, 1, 'a later upload on the new properties still works');
});
