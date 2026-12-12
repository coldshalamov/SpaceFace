import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';

test('scheduled pipeline cancellations remain consumer rejections without global page-error events', () => {
  // An isolated process observes Node's actual unhandled-rejection turn without the test runner
  // intercepting it first. These are real queued admissions, not a helper-only rejection fixture.
  const source = `
    import assert from 'node:assert/strict';
    import { createPipelineAdmissionTracker } from ${JSON.stringify(new URL('../src/render/pipelineReadiness.js', import.meta.url).href)};
    import { POST_PROCESS_ROUTE, render as renderSystem } from ${JSON.stringify(new URL('../src/render/renderer.js', import.meta.url).href)};
    const unhandled = [];
    process.on('unhandledRejection', (error) => unhandled.push(error));
    const diagnostics = [];
    console.warn = (_message, error) => diagnostics.push(error);
    const turns = async () => {
      for (let i = 0; i < 3; i++) await new Promise((resolve) => setImmediate(resolve));
    };
    const rejected = (promise) => promise.then(() => null, (error) => error);
    function resumedTracker(compileBatch) {
      const scheduled = [];
      let held = true;
      const tracker = createPipelineAdmissionTracker(compileBatch, {
        deferAutoFlush: () => held,
        scheduleResume: (callback) => scheduled.push(callback),
        resumeBatchSize: 2,
      });
      return {
        tracker,
        release() {
          tracker.resumeAutoFlush();
          held = false;
          assert.equal(scheduled.length, 1);
          scheduled.shift()();
        },
        liftHold() { held = false; },
        releaseImmediately() {
          held = false;
          return tracker.resumeAutoFlush();
        },
      };
    }

    // A queued owner departs before the scheduled batch; a healthy neighbor still compiles.
    const compiled = [];
    const queued = resumedTracker((subjects) => {
      compiled.push(...subjects);
      return 'compiled';
    });
    let active = true;
    const departed = queued.tracker.compile('departed', { isActive: () => active });
    const visible = queued.tracker.compile('visible');
    active = false;
    queued.release();
    assert.equal(await visible, 'compiled');
    await turns();
    const queuedError = await rejected(departed);
    assert.equal(queuedError.name, 'AbortError');
    assert.deepEqual(compiled, ['visible']);
    assert.equal(queued.tracker.pendingCount, 0);

    // Graph post-route compilation finishes after its renderer generation retires.
    let resolveCompile;
    let started;
    const compileStarted = new Promise((resolve) => { started = resolve; });
    const renderer = {
      getRenderTarget: () => null,
      setRenderTarget() {},
      compileAsync() {
        started();
        return new Promise((resolve) => { resolveCompile = resolve; });
      },
      info: { programs: [] },
    };
    const owner = Object.assign(Object.create(renderSystem), {
      state: { render: { admissionRunGeneration: 3 } }, renderer, _renderGraph: { sceneTarget: {} },
    });
    const native = resumedTracker(([subject]) => owner._compilePostRoute(
      POST_PROCESS_ROUTE.GRAPH, subject, {}, {},
    ));
    const staleNative = native.tracker.compile({ name: 'native-subject' });
    native.release();
    await compileStarted;
    owner.state.render.admissionRunGeneration += 1;
    resolveCompile('late-native');
    await turns();
    const nativeError = await rejected(staleNative);
    assert.equal(nativeError.name, 'AbortError');
    assert.match(nativeError.message, /post-route compile owner became inactive/);
    assert.equal(native.tracker.pendingCount, 0);
    assert.deepEqual(unhandled.map((error) => error.message), [],
      'queued cancellation and retired native compilation must have no unhandled-rejection turn');

    // Real compile failures still reject with the original error and produce a diagnostic.
    const compileError = new Error('driver compile failed');
    const broken = resumedTracker(() => { throw compileError; });
    const failed = broken.tracker.compile('broken');
    const resumed = broken.releaseImmediately();
    await turns();
    assert.strictEqual(await rejected(failed), compileError);
    assert.strictEqual(await rejected(resumed), compileError,
      'resumeAutoFlush preserves its original rejecting result');
    assert.equal(broken.tracker.pendingCount, 0);

    const afterPresentError = new Error('after-present compile failed');
    const afterPresent = resumedTracker(() => { throw afterPresentError; });
    const afterPresentConsumer = afterPresent.tracker.compile('after-present');
    afterPresent.liftHold();
    const flushed = afterPresent.tracker.flushOneAfterPresent();
    await turns();
    assert.strictEqual(await rejected(afterPresentConsumer), afterPresentError);
    assert.strictEqual(await rejected(flushed), afterPresentError,
      'flushOneAfterPresent preserves its original rejecting result');
    assert.deepEqual(diagnostics, [compileError, afterPresentError],
      'each real batch failure is reported once and cancellation is silent');
    assert.deepEqual(unhandled.map((error) => error.message), [],
      'no scheduled completion leaks an unhandled rejection before its owner observes it');
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', source], {
    encoding: 'utf8', timeout: 45000,
  });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});

test('live mesh post-present bridge observes its adopted promise while preserving owner rejection', () => {
  const source = `
    import assert from 'node:assert/strict';
    import os from 'node:os';
    import * as THREE from 'three';
    import { stageLoadSession } from ${JSON.stringify(new URL('../src/core/loadSession.js', import.meta.url).href)};
    import { createPipelineAdmissionTracker } from ${JSON.stringify(new URL('../src/render/pipelineReadiness.js', import.meta.url).href)};
    import { compilePipelineSubject, render } from ${JSON.stringify(new URL('../src/render/renderer.js', import.meta.url).href)};
    os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
    const unhandled = [];
    process.on('unhandledRejection', (error) => unhandled.push(error));
    const frames = [];
    globalThis.requestAnimationFrame = (callback) => { frames.push(callback); return frames.length; };
    globalThis.scheduler = { postTask: (callback) => Promise.resolve().then(callback) };
    const turns = async () => {
      for (let i = 0; i < 3; i++) await new Promise((resolve) => setImmediate(resolve));
    };
    const rejected = (promise) => promise.then(() => null, (error) => error);

    async function buildQueuedOwner(id, compileBatch) {
      let held = true;
      const diagnostics = [];
      const tracker = createPipelineAdmissionTracker(compileBatch, {
        deferAutoFlush: () => held,
        onRejected: (error) => diagnostics.push(error),
      });
      const calls = [];
      const entity = { id, type: 'wreck', alive: true, pos: { x: 5000, z: 5000 }, rot: 0,
        radius: 20, data: {}, activity: { presentationTier: 'R1_RUNWAY' } };
      const state = {
        mode: 'flight', simTime: 10, entities: new Map([[id, entity]]), entityList: [entity],
        render: stageLoadSession({
          'paint.firstPlayableFrameAt': 1, lastPresentDtMs: 0,
          compileObjectPipelines(subject, options) {
            const promise = compilePipelineSubject(tracker, subject, options, false);
            calls.push({ subject, options, promise });
            return promise;
          },
        }),
      };
      const owner = {
        state, scene: new THREE.Scene(), _initialMeshReconcileComplete: true, _bodyFamilyEpoch: render._bodyFamilyEpoch,
        _meshBuildLateSkips: 0, _meshBuildQueue: [id], _meshBuildQueueHead: 0,
        _meshBuildQueuedIds: new Set([id]), _meshes: new Map(), _meshesVersion: 0,
        vf: { build: () => new THREE.Group() }, _bindPresentationMesh() {},
        _frameMembrane: { toLocal: (pos, out) => Object.assign(out, pos) },
      };
      assert.equal(render._drainMeshBuildQueue.call(owner, 1), 1);
      assert.equal(calls.length, 0, 'admission still waits until after present');
      frames.shift()(0);
      await turns();
      assert.equal(calls.length, 1);
      assert.equal(calls[0].options.urgent, false, 'off-glass work retains ambient priority');
      assert.equal(tracker.queuedCount, 1);
      return { entity, tracker, call: calls[0], diagnostics, release() {
        held = false;
        return tracker.resumeAutoFlush();
      } };
    }

    // Both native failure origins reject the same real drain bridge: a resumed lane and an
    // explicit deadline compile can each retire a queued off-glass owner before compilation.
    for (const path of ['resumed', 'explicit']) {
      const compiled = [];
      const fixture = await buildQueuedOwner(path, (subjects) => {
        compiled.push(...subjects);
        return 'compiled';
      });
      fixture.entity.alive = false;
      const neighbor = new THREE.Group();
      const ready = path === 'resumed'
        ? fixture.tracker.compile(neighbor)
        : fixture.tracker.compileExplicit(neighbor);
      if (path === 'resumed') fixture.release();
      assert.equal(await ready, 'compiled');
      await turns();
      const cancellation = await rejected(fixture.call.promise);
      assert.equal(cancellation.name, 'AbortError');
      assert.match(cancellation.stack, path === 'resumed' ? /flushQueuedThrough/ : /compileExplicit/);
      assert.deepEqual(compiled, [neighbor], 'retired owner is skipped and healthy work completes');
      assert.equal(fixture.tracker.pendingCount, 0);
      assert.deepEqual(fixture.diagnostics, []);
    }

    // Observing the ignored bridge must not convert a real driver failure to success or hide its
    // diagnostic. The original compile consumer receives the exact error even when read later.
    const compileError = new Error('real mesh compile failure');
    const broken = await buildQueuedOwner('broken', () => { throw compileError; });
    broken.release();
    await turns();
    assert.strictEqual(await rejected(broken.call.promise), compileError);
    assert.deepEqual(broken.diagnostics, [compileError]);
    assert.equal(broken.tracker.pendingCount, 0);
    assert.deepEqual(unhandled.map((error) => error.message), [],
      'the post-present child must not leak handled compile rejections as page errors');
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', source], {
    encoding: 'utf8', timeout: 45000,
  });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});

test('a live urgent compile does not join a retired flushed admission', async () => {
  const { createPipelineAdmissionTracker } = await import('../src/render/pipelineReadiness.js');
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const calls = [];
  const tracker = createPipelineAdmissionTracker((subjects) => {
    calls.push(subjects.map((subject) => subject.name));
    return gate.then(() => 'compiled-ok');
  }, { deferAutoFlush: () => false });
  const subject = { name: 'reappearing-model' };
  let oldActive = true;
  const ambient = tracker.compile(subject, { isActive: () => oldActive });
  tracker.flushOneAfterPresent();
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.equal(tracker.pendingCount, 1, 'ambient admission is in flight');
  oldActive = false;
  const urgent = tracker.compile(subject, { urgent: true });
  assert.notEqual(urgent, ambient, 'the deadline caller must not inherit the retired settlement');
  const ambientRejected = assert.rejects(ambient, (error) => error.name === 'AbortError');
  release('go');
  await ambientRejected;
  assert.equal(await urgent, 'compiled-ok', 'the live reappearing subject compiles on its own link');
  assert.deepEqual(calls, [['reappearing-model'], ['reappearing-model']], 'coalescing still runs one live link per owner epoch');
  assert.equal(tracker.pendingCount, 0);
});

test('a live urgent compile still joins a live flushed admission', async () => {
  const { createPipelineAdmissionTracker } = await import('../src/render/pipelineReadiness.js');
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const calls = [];
  const tracker = createPipelineAdmissionTracker((subjects) => {
    calls.push(subjects.map((subject) => subject.name));
    return gate.then(() => 'compiled-ok');
  }, { deferAutoFlush: () => false });
  const subject = { name: 'live-model' };
  const ambient = tracker.compile(subject, { isActive: () => true });
  tracker.flushOneAfterPresent();
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  const urgent = tracker.compile(subject, { urgent: true });
  assert.equal(urgent, ambient, 'a live in-flight admission is coalesced, not duplicated');
  release('go');
  assert.deepEqual(await Promise.all([ambient, urgent]), ['compiled-ok', 'compiled-ok']);
  assert.deepEqual(calls, [['live-model']]);
  assert.equal(tracker.pendingCount, 0);
});

test('a retired urgent compile cannot take a new owner or clear its replacement', async () => {
  const { createPipelineAdmissionTracker } = await import('../src/render/pipelineReadiness.js');
  const oldGate = Promise.withResolvers();
  const liveGate = Promise.withResolvers();
  const calls = [];
  const subject = { name: 'retained-model' };
  const tracker = createPipelineAdmissionTracker(async ([root], { isActive }) => {
    assert.equal(root, subject);
    const gate = calls.length === 0 ? oldGate : liveGate;
    calls.push(root);
    await gate.promise;
    return isActive(root) ? 'compiled-ok' : { skipped: true, reason: 'owner-inactive' };
  }, { deferAutoFlush: () => true });

  let oldGeneration = 1;
  const ambient = tracker.compile(subject, { isActive: () => true });
  const retired = tracker.compile(subject, { urgent: true, isActive: () => oldGeneration === 1 });
  await Promise.resolve();
  assert.deepEqual(calls, [subject]);
  oldGeneration = 2;
  const liveOptions = { urgent: true, isActive: () => oldGeneration === 2 };
  const live = tracker.compile(subject, liveOptions);
  oldGate.resolve();
  assert.deepEqual(await retired, { skipped: true, reason: 'owner-inactive' });
  assert.notEqual(live, retired);
  assert.notEqual(live, ambient, 'the folded ambient caller still belongs to the retired run');
  assert.equal(tracker.compile(subject, liveOptions), live, 'settling the retired run preserves its live replacement');
  assert.equal(tracker.isDedicatedUrgentRun(subject, live), true);
  liveGate.resolve();
  assert.equal(await live, 'compiled-ok');
  assert.deepEqual(calls, [subject, subject]);
  assert.equal(tracker.pendingCount, 0);
});

test('the first picture drains prior links and decode children in bounded turns, then restores the flight hold', async () => {
  const { createPipelineAdmissionTracker } = await import('../src/render/pipelineReadiness.js');
  const turns = [], batches = [];
  const tracker = createPipelineAdmissionTracker(roots => batches.push(roots), {
    deferAutoFlush: () => true, scheduleResume: fn => turns.push(fn),
  });
  const nextTurn = async () => {
    assert.equal(turns.length, 1);
    turns.shift()();
    await new Promise(resolve => setImmediate(resolve));
  };
  const work = [1, 2, 3, 4].map(id => tracker.compile(id));
  const child = work[0].then(() => tracker.compile('decoded'));
  assert.equal(turns.length, 0);
  const end = tracker.beginOpeningDrain(() => true);
  await nextTurn();
  assert.deepEqual(batches, [[1, 2, 3]]);
  await nextTurn();
  await Promise.all([...work, child]);
  assert.deepEqual(batches[1], [4, 'decoded']);
  assert.equal(turns.length, 0, 'idle means no polling');
  const late = tracker.compile('next');
  end();
  await nextTurn();
  assert.equal(tracker.queuedCount, 1, 'a retired loading callback cannot issue work in flight');
  const stale = tracker.beginOpeningDrain(() => true);
  const current = tracker.beginOpeningDrain(() => true);
  stale();
  await nextTurn();
  await late;
  current();
  assert.deepEqual(batches[2], ['next']);
});
