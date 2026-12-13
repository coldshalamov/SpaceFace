import assert from 'node:assert/strict';
import test from 'node:test';

import {
  beginScenePipelineReadinessBatch,
  compilePipelinesContextSafe,
  compileScenePipelinesForRenderTarget,
  programWrapperDead,
  retireScenePipelineReadinessPrograms,
} from '../src/render/pipelineReadiness.js';
import { createPipelineAdmissionTracker } from '../src/render/pipelineReadiness.js';

test('separate admission issues restore target before overlapping their own shared-material variants', async () => {
  const material = { isMaterial: true }, props = {}, canvas = fakeCanvas();
  let readyA = false, readyB = false, target = 'home';
  const a = { program: {}, isReady: () => readyA }, b = { program: {}, isReady: () => readyB };
  const store = { get: () => props };
  const seen = [];
  const renderer = { domElement: canvas, properties: store, getContext: () => liveGl,
    extensions: { get: () => ({}) }, info: { programs: [] },
    getRenderTarget: () => target, setRenderTarget: value => { target = value; },
    compile(subject) { seen.push([subject, target]); store.get(material).currentProgram = subject; return new Set([material]); },
    compileAsync() { throw new Error('unexpected fallback'); } };
  const tracker = createPipelineAdmissionTracker((subjects, options) =>
    compileScenePipelinesForRenderTarget(renderer, 'target', subjects[0], {}, {}, options), { maxSettlingLinks: 2 });
  const first = tracker.compileExplicit(a);
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(target, 'home');
  const second = tracker.compileExplicit(b);
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(seen.length, 2, 'second issue is not blocked by the first pending link');
  assert.equal(target, 'home');
  readyB = true;
  await second;
  let settledA = false; first.then(() => { settledA = true; });
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.equal(settledA, false, 'the second material variant cannot settle the first');
  readyA = true;
  await first;
  assert.equal(target, 'home');
});

test('issue split caps unsettled owners and preserves rejection after issue', async () => {
  const gates = new Map(), issued = [];
  const tracker = createPipelineAdmissionTracker((subjects, options) => {
    const id = subjects[0];
    issued.push(id);
    options.onIssueComplete();
    return new Promise((resolve, reject) => gates.set(id, { resolve, reject }));
  }, { maxSettlingLinks: 2, onRejected() {} });
  const first = tracker.compileExplicit('first');
  const second = tracker.compileExplicit('second');
  const third = tracker.compileExplicit('third');
  const failure = new Error('owner retired');
  const observedFirst = assert.rejects(first, error => error === failure);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(issued, ['first', 'second']);
  gates.get('first').reject(failure);
  await observedFirst;
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(issued, ['first', 'second', 'third']);
  gates.get('second').resolve({ ready: true }); gates.get('third').resolve({ ready: true });
  await Promise.all([second, third]);
});

test('overlapping link owners observe context loss without publishing readiness', async () => {
  const material = { isMaterial: true }, props = {}, canvas = fakeCanvas();
  const renderer = { domElement: canvas, properties: { get: () => props }, getContext: () => liveGl,
    extensions: { get: () => ({}) }, info: { programs: [] }, getRenderTarget: () => null,
    setRenderTarget() {}, compileAsync() { throw new Error('unexpected fallback'); },
    compile(program) { props.currentProgram = program; return new Set([material]); } };
  const tracker = createPipelineAdmissionTracker((subjects, options) =>
    compileScenePipelinesForRenderTarget(renderer, null, subjects[0], {}, {}, options), { maxSettlingLinks: 2 });
  const first = tracker.compileExplicit(fakeProgram('lost-a', 1e9));
  const second = tracker.compileExplicit(fakeProgram('lost-b', 1e9));
  await new Promise(resolve => setTimeout(resolve, 5));
  canvas.fire('webglcontextlost');
  assert.equal((await first).contextLost, true);
  assert.equal((await second).contextLost, true);
});

test('failed issue restores the target before a successor runs', async () => {
  const expected = new Error('issue failed'), canvas = fakeCanvas();
  let target = 'home', nextTarget = null;
  const renderer = { domElement: canvas, properties: { get: () => ({}) }, getContext: () => liveGl,
    extensions: { get: () => ({}) }, info: { programs: [] }, getRenderTarget: () => target,
    setRenderTarget: value => { target = value; }, compileAsync() { throw new Error('unexpected fallback'); },
    compile(subject) { if (subject === 'bad') throw expected; nextTarget = target; return new Set(); } };
  const tracker = createPipelineAdmissionTracker((subjects, options) =>
    compileScenePipelinesForRenderTarget(renderer, 'target', subjects[0], {}, {}, options),
  { maxSettlingLinks: 2, onRejected() {} });
  const failed = tracker.compileExplicit('bad');
  const next = tracker.compileExplicit('good');
  await assert.rejects(failed, error => error === expected);
  await next;
  assert.equal(nextTarget, 'target'); assert.equal(target, 'home');
});

// A stand-in for three's WebGLProgram readiness handle. `isReady()` reports the driver's
// COMPLETION_STATUS_KHR; it becomes true after `ticks` polls.
function fakeProgram(name, ticks) {
  let polled = 0;
  return {
    name,
    program: { name },
    polls: () => polled,
    isReady() { polled += 1; return polled > ticks; },
  };
}

const liveGl = { isContextLost: () => false, isProgram: () => true };

test('a second admission reuses the completed link but never a replaced handle', async () => {
  const first = fakeProgram('first', 1);
  const second = fakeProgram('new variant', 1);
  const material = { isMaterial: true };
  const props = { currentProgram: first };
  const renderer = {
    domElement: fakeCanvas(), properties: { get: () => props },
    getContext: () => liveGl, extensions: { get: () => ({}) },
    compile: () => new Set([material]),
  };
  const compile = () => compilePipelinesContextSafe(renderer, {}, {}, {});
  assert.equal((await compile()).contextLost, false);
  assert.equal(first.polls(), 2);
  assert.equal((await compile()).contextLost, false);
  assert.equal(first.polls(), 2, 'already linked material costs no new poll');
  props.currentProgram = second;
  assert.equal((await compile()).contextLost, false);
  assert.equal(second.polls(), 2);
  second.program = { name: 'wrong handle' };
  assert.equal((await compile()).contextLost, true, 'changed handles still reach the invalidation path');
  assert.equal(second.polls(), 2);
});

test('compile waits for each used material variant without polling unrelated cached variants', async () => {
  const material = { isMaterial: true };
  const back = fakeProgram('back', 2);
  const front = fakeProgram('front', 0);
  const unrelated = fakeProgram('unrelated', 1e9);
  const properties = { programs: new Map([['back', back], ['unrelated', unrelated]]) };
  const store = { get: () => properties };
  const originalGet = store.get;
  const renderer = {
    domElement: fakeCanvas(), properties: store,
    getContext: () => liveGl, extensions: { get: () => ({}) },
    compile() {
      const props = store.get(material);
      // Three's cached-program early out reads the cache and need not assign currentProgram.
      assert.equal(props.programs.get('back'), back);
      props.programs.set('front', front);
      props.currentProgram = front;
      return new Set([material]);
    },
  };
  const result = await compilePipelinesContextSafe(renderer, {}, {}, {});
  assert.equal(result.contextLost, false);
  assert.ok(back.polls() > 2);
  assert.ok(front.polls() > 0);
  assert.equal(unrelated.polls(), 0);
  assert.equal(store.get, originalGet);
});

test('compile capture restores the properties getter when compilation throws', async () => {
  const expected = new Error('compile failed');
  const store = { get: () => ({}) };
  const originalGet = store.get;
  const renderer = {
    domElement: fakeCanvas(), properties: store, getContext: () => liveGl,
    extensions: { get: () => ({}) }, compile() { throw expected; },
  };
  await assert.rejects(compilePipelinesContextSafe(renderer, {}, {}, {}), (error) => error === expected);
  assert.equal(store.get, originalGet);
});

test('reentrant compiles collect only their own variants and restore the getter', async () => {
  const outerMaterial = { isMaterial: true }, innerMaterial = { isMaterial: true };
  const outerProgram = fakeProgram('outer', 0), innerProgram = fakeProgram('inner', 1);
  const entries = new Map([[outerMaterial, {}], [innerMaterial, {}]]);
  const store = { get: (material) => entries.get(material) };
  const originalGet = store.get;
  let nested;
  const renderer = {
    domElement: fakeCanvas(), properties: store, getContext: () => liveGl,
    extensions: { get: () => ({}) },
    compile(subject) {
      if (subject === outerMaterial) {
        nested = compilePipelinesContextSafe(renderer, innerMaterial, {}, {});
        store.get(outerMaterial).currentProgram = outerProgram;
      } else store.get(innerMaterial).currentProgram = innerProgram;
      return new Set([subject]);
    },
  };
  await compilePipelinesContextSafe(renderer, outerMaterial, {}, {});
  assert.equal(innerProgram.polls(), 1, 'outer completion did not poll the inner program');
  await nested;
  assert.ok(innerProgram.polls() > 1);
  assert.equal(store.get, originalGet);
});

test('context loss during synchronous compile restores the getter without polling', async () => {
  const canvas = fakeCanvas();
  const material = { isMaterial: true }, program = fakeProgram('lost', 0);
  const store = { get: () => ({ currentProgram: program }) };
  const originalGet = store.get;
  const renderer = {
    domElement: canvas, properties: store, getContext: () => liveGl,
    extensions: { get: () => ({}) },
    compile() { canvas.fire('webglcontextlost'); return new Set([material]); },
  };
  const result = await compilePipelinesContextSafe(renderer, {}, {}, {});
  assert.equal(result.contextLost, true);
  assert.equal(program.polls(), 0);
  assert.equal(store.get, originalGet);
});

test('a batch settles every waiter only after the whole cohort has linked', async () => {
  const slow = fakeProgram('slow', 3);
  const quick = fakeProgram('quick', 0);
  const settled = [];
  const batch = beginScenePipelineReadinessBatch(null);
  try {
    assert.equal(batch.join(liveGl, [quick], (r) => settled.push(['quick', r])), true);
    assert.equal(batch.join(liveGl, [slow], (r) => settled.push(['slow', r])), true);
    assert.deepEqual(settled, [], 'nobody settles while the cohort is still linking');
    const result = await batch.drain();
    assert.equal(result.contextLost, false);
    assert.equal(result.programs, 0, 'the cohort drained rather than timing out');
  } finally {
    batch.close();
  }
  // The quick program is NOT released early: waiting for the cohort is what makes joining safe.
  assert.deepEqual(settled.map(([who]) => who), ['quick', 'slow']);
  assert.deepEqual(settled.map(([, r]) => r.contextLost), [false, false]);
  assert.equal(slow.polls() > 1, true, 'the slow program was actually polled to completion');
});

test('a compile arriving after the drain begins runs its own wait instead of joining', async () => {
  const batch = beginScenePipelineReadinessBatch(null);
  try {
    await batch.drain();
    assert.equal(
      batch.join(liveGl, [fakeProgram('late', 0)], () => {}),
      false,
      'a closed batch must refuse late joiners so they cannot be settled without linking',
    );
  } finally {
    batch.close();
  }
});

test('close settles anyone still suspended so a throw cannot strand the startup gate', async () => {
  const settled = [];
  const batch = beginScenePipelineReadinessBatch(null);
  batch.join(liveGl, [fakeProgram('never', 1e9)], (r) => settled.push(r));
  assert.deepEqual(settled, []);
  batch.close();
  assert.equal(settled.length, 1, 'close must settle suspended compiles rather than hang them');
});

test('the entry render target survives the waiters unwinding a microtask later', async () => {
  // The real waiter is `finish`, which only RESOLVES the suspended compile. The continuation that
  // restores that call's captured target runs in a later microtask, and each call captured what the
  // one before it had set — so a restore performed inside settleAll would be ordered first and lose.
  const entry = { name: 'entry-target' };
  const compileTarget = { name: 'compile-target' };
  let current = entry;
  const renderer = {
    getRenderTarget: () => current,
    setRenderTarget: (t) => { current = t; },
  };
  const batch = beginScenePipelineReadinessBatch(renderer);
  const issued = [];
  try {
    for (let i = 0; i < 3; i++) {
      // Mirror compileScenePipelinesForRenderTarget: capture, set the compile target, then restore
      // in a finally that runs only once the batch settles this call.
      const captured = renderer.getRenderTarget();
      renderer.setRenderTarget(compileTarget);
      issued.push(new Promise((resolve) => {
        batch.join(liveGl, [fakeProgram(`p${i}`, 0)], resolve);
      }).finally(() => { renderer.setRenderTarget(captured); }));
    }
    await batch.drain();
    await Promise.all(issued);
  } finally {
    batch.close();
    await Promise.allSettled(issued);
    batch.restoreEntryTarget();
  }
  assert.equal(current, entry, 'the renderer must be left exactly where the batch found it');
});

test('nested opens share one cohort and only the outermost close retires it', async () => {
  const outer = beginScenePipelineReadinessBatch(null);
  const inner = beginScenePipelineReadinessBatch(null);
  assert.equal(inner, outer, 'a nested open joins the live batch rather than starting a rival one');
  const settled = [];
  outer.join(liveGl, [fakeProgram('x', 0)], (r) => settled.push(r));
  inner.close();
  assert.deepEqual(settled, [], 'the inner close must not settle the outer cohort');
  await outer.drain();
  outer.close();
  assert.equal(settled.length, 1);
});

function fakeCanvas() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    fire(type) { for (const fn of listeners.get(type) || []) fn(); },
  };
}

test('the readiness poll never makes a synchronous isProgram round trip on every beat', async () => {
  // 2026-09-13 launch profile: gl.isProgram() per pending program per poll was ~9 s of main thread
  // while New Game loaded. Readiness is still polled every beat; handle validity is not.
  let isProgramCalls = 0;
  const gl = { isContextLost: () => false, isProgram: () => { isProgramCalls += 1; return true; } };
  const linking = fakeProgram('linking', 5);
  const batch = beginScenePipelineReadinessBatch(null);
  try {
    batch.join(gl, [linking], () => {});
    const result = await batch.drain();
    assert.equal(result.programs, 0, 'the cohort drained rather than timing out');
  } finally {
    batch.close();
  }
  assert.equal(linking.polls() > 5, true, 'COMPLETION_STATUS readiness is still polled to completion');
  assert.equal(isProgramCalls, 0, 'a sub-second link must not issue any synchronous isProgram call');
});

test('long links never issue a synchronous isProgram round trip (#169)', async () => {
  // Each isProgram() waits for the GPU process to drain every queued link: on the quiet VM a single
  // in-flight recheck blocked 0.1-3.4 s behind streamed admission. COMPLETION_STATUS is the only poll.
  let isProgramCalls = 0;
  const gl = { isContextLost: () => false, isProgram: () => { isProgramCalls += 1; return true; } };
  const readyAt = Date.now() + 1400;
  const programs = Array.from({ length: 100 }, (_, i) => ({
    program: { name: `p${i}` },
    isReady: () => Date.now() >= readyAt,
  }));
  const batch = beginScenePipelineReadinessBatch(null);
  try {
    batch.join(gl, programs, () => {});
    const result = await batch.drain();
    assert.equal(result.contextLost, false);
    assert.equal(result.programs, 0, 'the cohort drained rather than timing out');
  } finally {
    batch.close();
  }
  assert.equal(isProgramCalls, 0, `isProgram calls: ${isProgramCalls}`);
});

test('a handle WebGL rejects (COMPLETION_STATUS answers null) settles the cohort as invalidated at once', async () => {
  let isProgramCalls = 0;
  const gl = { isContextLost: () => false, isProgram: () => { isProgramCalls += 1; return false; } };
  const alive = fakeProgram('alive', 1e9);
  // three's WebGLProgram.isReady() caches getProgramParameter's null for a handle the context does not own.
  const orphaned = { name: 'orphaned', program: { name: 'orphaned' }, isReady: () => null };
  const settled = [];
  const batch = beginScenePipelineReadinessBatch(null);
  const started = Date.now();
  let result;
  try {
    batch.join(gl, [alive], (r) => settled.push(r));
    batch.join(gl, [orphaned], (r) => settled.push(r));
    result = await batch.drain();
  } finally {
    batch.close();
  }
  // The drain reports a program released on a live context as settled-for-retry; each unit still hears
  // its own invalidation and retries its compile.
  assert.equal(result.contextLost, false);
  assert.equal(result.released, true);
  assert.deepEqual(settled.map((r) => r.contextLost), [true, true]);
  assert.match(settled[0].reason, /invalidated/);
  assert.equal(Date.now() - started < 500, true, 'seen on the first poll, not after a native recheck delay');
  assert.equal(isProgramCalls, 0);
});

test('a context lost and restored between two polls still settles the cohort as lost', async () => {
  const canvas = fakeCanvas();
  const gl = { canvas, isContextLost: () => false, isProgram: () => true };
  const settled = [];
  const batch = beginScenePipelineReadinessBatch(null);
  let result;
  try {
    batch.join(gl, [fakeProgram('stale-after-restore', 1e9)], (r) => settled.push(r));
    // Lost, and already restored by the next poll: isContextLost() alone would miss it.
    canvas.fire('webglcontextlost');
    result = await batch.drain();
  } finally {
    batch.close();
  }
  assert.equal(result.contextLost, true);
  assert.equal(settled.length, 1);
  assert.equal(settled[0].contextLost, true);
});

test('a program released while it links settles the cohort instead of polling a dead handle', async () => {
  const released = fakeProgram('released', 1e9);
  const settled = [];
  const batch = beginScenePipelineReadinessBatch(null);
  let result;
  try {
    batch.join(liveGl, [released], (r) => settled.push(r));
    released.program = undefined; // what three's WebGLProgram.destroy() does to the handle
    result = await batch.drain();
  } finally {
    batch.close();
  }
  assert.equal(result.contextLost, false);
  assert.equal(result.released, true);
  assert.equal(settled[0].reason, 'WebGL program invalidated during shader compilation');
  assert.equal(released.polls(), 0, 'a cleared native handle is never queried for readiness');
});

test('loss-time retirement rejects a never-polled cache wrapper on post-restore reenrollment', async () => {
  const canvas = fakeCanvas();
  let nativeValidityQueries = 0;
  const gl = { canvas, isContextLost: () => false,
    isProgram() { nativeValidityQueries += 1; throw new Error('no synchronous validity query'); } };
  let staleQueries = 0;
  const stale = { program: { name: 'pre-loss-native-handle' },
    isReady() { staleQueries += 1; return null; } };
  const renderer = { info: { programs: [stale] } };
  // No readiness helper has seen this GL or wrapper yet. Three still owns the old
  // cache during loss, then replaces that cache before a late admission resumes.
  retireScenePipelineReadinessPrograms(renderer);
  canvas.fire('webglcontextlost');
  const settled = [];
  const oldBatch = beginScenePipelineReadinessBatch(null);
  let oldResult;
  try {
    oldBatch.join(gl, [stale], result => settled.push(result));
    oldResult = await oldBatch.drain();
  } finally { oldBatch.close(); }

  const fresh = fakeProgram('post-restore-native-handle', 0);
  renderer.info.programs = [fresh];
  const freshBatch = beginScenePipelineReadinessBatch(null);
  let freshResult;
  try {
    freshBatch.join(gl, renderer.info.programs, () => {});
    freshResult = await freshBatch.drain();
  } finally { freshBatch.close(); }

  assert.equal(oldResult.contextLost, true);
  assert.deepEqual(settled.map(result => result.contextLost), [true]);
  assert.equal(staleQueries, 0, 'retired native handles must be rejected before isReady can warn');
  assert.equal(programWrapperDead(gl, stale), true, 'the draw guard also rejects the intact retired wrapper');
  assert.equal(freshResult.contextLost, false);
  assert.equal(fresh.polls(), 1, 'new cache wrappers keep the normal readiness contract');
  assert.equal(nativeValidityQueries, 0, 'retirement never polls native isProgram');
});

test('a batch refuses a foreign GL and its standalone fallback cancels the wrong-context wrapper', async () => {
  const glA = { isContextLost: () => false };
  let glBProgramQueries = 0;
  const glB = {
    isContextLost: () => false,
    isProgram: () => { glBProgramQueries += 1; return false; },
  };
  let foreignReadinessQueries = 0;
  const foreign = {
    program: { name: 'owned-by-gl-a' },
    isReady() { foreignReadinessQueries += 1; return false; },
  };
  assert.equal(programWrapperDead(glA, foreign), false, 'remember the wrapper owner without a GL query');

  const batch = beginScenePipelineReadinessBatch(null);
  const batchSettled = [];
  try {
    assert.equal(batch.join(glA, [fakeProgram('gl-a-program', 0)], (r) => batchSettled.push(r)), true);
    assert.equal(batch.join(glB, [foreign], () => {}), false, 'a cohort cannot mix WebGL contexts');

    const renderer = {
      domElement: fakeCanvas(),
      compile: () => new Set([{}]),
      extensions: { get: () => ({}) },
      getContext: () => glB,
      properties: { get: () => ({ currentProgram: foreign }) },
    };
    const fallback = await compilePipelinesContextSafe(renderer, {}, {}, {}, { readinessTimeoutMs: 50 });
    assert.equal(fallback.contextLost, true);
    assert.equal(fallback.reason, 'WebGL program invalidated during shader compilation');
    assert.equal(foreignReadinessQueries, 0, 'a mismatched wrapper is cancelled before isReady()');
    assert.equal(glBProgramQueries, 0, 'context ownership is decided from provenance, without isProgram()');

    const drained = await batch.drain();
    assert.equal(drained.contextLost, false, 'the rejected foreign join does not poison the original cohort');
    assert.deepEqual(batchSettled.map((r) => r.contextLost), [false]);
  } finally {
    batch.close();
  }
});

// A sibling material's dispose() destroys a pending wrapper (three clears `.program`) while the GL
// context stays live. That is a release, not a loss: the exported compile retries up to 3 attempts.
function releasedRenderer({ gl = liveGl, canvas = fakeCanvas(), makePrograms }) {
  const calls = { compile: 0 };
  const props = {};
  const renderer = {
    domElement: canvas, properties: { get: () => props }, getContext: () => gl,
    extensions: { get: () => ({}) }, info: { programs: [] },
    compileAsync() { throw new Error('unexpected fallback'); },
    compile() {
      props.currentProgram = makePrograms(calls.compile++);
      return new Set([{ isMaterial: true }]);
    },
  };
  return { renderer, calls, canvas };
}

test('retry rule: a wrapper released mid-poll on a live context is recompiled, not reported as context loss', async () => {
  const { renderer, calls } = releasedRenderer({
    makePrograms(attempt) {
      const p = fakeProgram('kestrel', attempt === 0 ? 1e9 : 0);
      if (attempt === 0) p.program = undefined;
      return p;
    },
  });
  const result = await compilePipelinesContextSafe(renderer, {}, {}, {});
  assert.equal(result.contextLost, false, 'a released-only wrapper retries instead of settling contextLost');
  assert.equal(calls.compile, 2);
});

test('retry rule: a retry links under the output target the caller compiled for, then hands the frame its own target back', async () => {
  const seen = [];
  const { renderer, calls } = releasedRenderer({
    makePrograms(attempt) {
      seen.push(renderer.getRenderTarget());
      const p = fakeProgram('kestrel', attempt === 0 ? 1e9 : 0);
      if (attempt === 0) p.program = undefined;
      return p;
    },
  });
  let target = null;
  renderer.getRenderTarget = () => target;
  renderer.setRenderTarget = (t) => { target = t; };
  const warm = { name: 'warm-target' }, frame = { name: 'frame-target' };
  target = warm;
  const pending = compilePipelinesContextSafe(renderer, {}, {}, {});
  target = frame; // the caller restores its own target as soon as the synchronous issue returns
  const result = await pending;
  assert.equal(result.contextLost, false);
  assert.equal(calls.compile, 2);
  assert.deepEqual(seen, [warm, warm], 'the retry re-issues under the target the warm compiled for, not the frame target');
  assert.equal(target, frame, 'the frame gets its own target back after the retry issue');
});

test('retry rule: a pooled cohort with one released wrapper settles both units clean after the retry', async () => {
  const a = releasedRenderer({
    makePrograms(attempt) {
      const p = fakeProgram('a', attempt === 0 ? 1e9 : 0);
      if (attempt === 0) p.program = undefined;
      return p;
    },
  });
  const b = releasedRenderer({ makePrograms: (attempt) => fakeProgram('b', attempt === 0 ? 1 : 0) });
  const batch = beginScenePipelineReadinessBatch(null);
  let results;
  try {
    const pending = [
      compilePipelinesContextSafe(a.renderer, {}, {}, {}),
      compilePipelinesContextSafe(b.renderer, {}, {}, {}),
    ];
    await batch.drain();
    batch.close();
    results = await Promise.all(pending);
  } finally {
    batch.close();
  }
  assert.deepEqual(results.map((r) => r.contextLost), [false, false],
    'both pooled units retry after a released wrapper settles the cohort');
  assert.equal(a.calls.compile, 2);
  assert.equal(b.calls.compile, 2);
});

test('retry rule: real context loss is never retried and carries no released flag', async () => {
  const lostGl = { isContextLost: () => true, isProgram: () => true };
  const lost = releasedRenderer({
    gl: lostGl,
    makePrograms() { const p = fakeProgram('x', 1e9); p.program = undefined; return p; },
  });
  const r1 = await compilePipelinesContextSafe(lost.renderer, {}, {}, {});
  assert.equal(r1.contextLost, true);
  assert.notEqual(r1.released, true);
  assert.equal(lost.calls.compile, 1);

  const bumped = releasedRenderer({
    makePrograms(attempt) { const p = fakeProgram('y', 1e9); p.program = undefined; return p; },
  });
  const origCompile = bumped.renderer.compile;
  bumped.renderer.compile = function compile() {
    const out = origCompile.call(this);
    bumped.canvas.fire('webglcontextlost'); // generation bump
    return out;
  };
  const r2 = await compilePipelinesContextSafe(bumped.renderer, {}, {}, {});
  assert.equal(r2.contextLost, true);
  assert.notEqual(r2.released, true);
  assert.equal(bumped.calls.compile, 1);
});

test('retry rule: a wrapper destroyed on every attempt fails loudly after exactly 3 compiles', async () => {
  const { renderer, calls } = releasedRenderer({
    makePrograms() { const p = fakeProgram('doomed', 1e9); p.program = undefined; return p; },
  });
  const result = await compilePipelinesContextSafe(renderer, {}, {}, {});
  assert.equal(calls.compile, 3);
  assert.equal(result.contextLost, true, 'persistent destruction still fails loudly');
  assert.equal(result.released, true);
});

test('retry rule: a program WebGL answers null for on a live context (deleted under the poll) is recompiled too', async () => {
  // The cold-start veil failure seen on the T4 VM names the same reason for both failure sites; a
  // deleted program on a live context is as recoverable as a released wrapper.
  const { renderer, calls } = releasedRenderer({
    makePrograms(attempt) {
      const p = fakeProgram('kestrel', 0);
      if (attempt === 0) p.isReady = () => null;
      return p;
    },
  });
  const result = await compilePipelinesContextSafe(renderer, {}, {}, {});
  assert.equal(result.contextLost, false, 'a deleted program on a live context retries instead of failing the start');
  assert.equal(calls.compile, 2);
});

test('a drain that finds a program released on a live context is settled for retry; only a real loss reports contextLost', async () => {
  // Live, same-generation context: the program reads 'invalid' (WebGL answers null) or its handle was cleared.
  for (const make of [
    () => ({ name: 'deleted', program: { name: 'deleted' }, isReady: () => null }),
    () => { const p = fakeProgram('cleared', 1e9); p.program = undefined; return p; },
  ]) {
    const settled = [];
    const batch = beginScenePipelineReadinessBatch(null);
    let result;
    try {
      batch.join(liveGl, [make()], (r) => settled.push(r));
      result = await batch.drain();
    } finally { batch.close(); }
    assert.equal(result.contextLost, false);
    assert.equal(result.released, true);
    assert.equal(settled[0].contextLost, true, 'the unit itself is told, so its compile can retry');
  }
  // A real loss (the context reports lost) still stops the drain as lost.
  const lostGl = { isContextLost: () => true, isProgram: () => true };
  const batch = beginScenePipelineReadinessBatch(null);
  let lost;
  try {
    batch.join(lostGl, [{ name: 'x', program: { name: 'x' }, isReady: () => null }], () => {});
    lost = await batch.drain();
  } finally { batch.close(); }
  assert.equal(lost.contextLost, true);
});

test('a strict opening drain does not call a release a loss, and the compile judges its own retry', async () => {
  const a = releasedRenderer({
    makePrograms(attempt) { const p = fakeProgram('a', attempt === 0 ? 1e9 : 0); if (attempt === 0) p.program = undefined; return p; },
  });
  const batch = beginScenePipelineReadinessBatch(null);
  let drained, result;
  try {
    const pending = compilePipelinesContextSafe(a.renderer, {}, {}, {});
    drained = await batch.drain();
    batch.close();
    result = await pending;
  } finally { batch.close(); }
  assert.equal(drained.contextLost, false);
  assert.equal(result.contextLost, false);
  assert.equal(a.calls.compile, 2);
});

test('a loading batch shares shader queries with live compiles and yields during a long roster', async () => {
  const gl = { isContextLost: () => false };
  const first = fakeProgram('same material', 0);
  const material = { isMaterial: true };
  const renderer = {
    domElement: fakeCanvas(), properties: { get: () => ({ currentProgram: first }) },
    getContext: () => gl, extensions: { get: () => ({}) },
    compile: () => new Set([material]),
  };
  const batch = beginScenePipelineReadinessBatch(renderer);
  let count = 0, peak = 0;
  const links = Array.from({ length: 33 }, () => ({
    program: {},
    isReady() {
      if (!count) queueMicrotask(() => { count = 0; });
      peak = Math.max(peak, ++count);
      return true;
    },
  }));
  try {
    const done = [];
    batch.join(gl, [first, ...links], result => done.push(result));
    const individual = compilePipelinesContextSafe(renderer, {}, {}, {}, { skipSharedBatch: true });
    const [a, b] = await Promise.all([individual, batch.drain()]);
    assert.equal(a.contextLost, false);
    assert.equal(b.programs, 0);
    assert.equal(done.length, 1);
    assert.equal(first.polls(), 1, 'one native query for both owners');
    assert.ok(peak > 0 && peak <= 8, 'a cold roster yields before querying every link');
  } finally { batch.close(); }
});
