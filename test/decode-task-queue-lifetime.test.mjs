import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createDecodeTaskBudget } from '../src/render/decodeTasks.js';
import { createResourceGovernor } from '../src/render/resourceGovernor.js';
import { createGlbPrepasser } from '../src/render/glbPrepass.js';
import { replyToGlbPrepass } from '../src/render/glbPrepassWorker.js';

test('a queued package promotion takes the next byte grant without blocking texture seats', async t => {
  const governor = createResourceGovernor({ maxDecodeBytes: 8 });
  const budget = createDecodeTaskBudget(2, governor);
  const sent = [];
  class Worker {
    handlers = {};
    addEventListener(type, fn) { this.handlers[type] = fn; }
    postMessage(message, transfer) {
      const data = structuredClone(message, { transfer });
      sent.push({ label: new Uint8Array(data.glb)[0],
        fail: () => this.handlers.message({ data: { ...data, ok: false } }) });
    }
    terminate() {}
  }
  const pool = createGlbPrepasser({ WorkerImpl: Worker, workerUrl: 'fixture', budget });
  t.after(() => pool.dispose());
  const post = (label, options, size = 6) => pool.prepass(new Uint8Array(size).fill(label).buffer, options);
  const token = {}, abort = new AbortController();
  const active = post(1);
  const warm = post(2);
  const joined = post(3, { token });
  const gone = post(4, { signal: abort.signal });
  abort.abort();
  await assert.rejects(gone, { name: 'AbortError' });
  assert.equal(budget.queued, 2);
  assert.equal(pool.promote(token, 'visible'), true);
  const small = post(5, {}, 2); // fits now but must not jump the visible waiter
  assert.equal(governor.reservedDecodeBytes, 6);
  const texture = await budget.acquire('ambient');
  assert.deepEqual(sent.map(x => x.label), [1]);
  sent[0].fail();
  assert.equal((await active).glb.byteLength, 6, 'a failed worker returned the original bytes');
  assert.deepEqual(sent.map(x => x.label), [1, 3]);
  sent[1].fail();
  await joined;
  assert.deepEqual(sent.map(x => x.label), [1, 3, 2]);
  sent[2].fail();
  await warm;
  assert.deepEqual(sent.map(x => x.label), [1, 3, 2, 5]);
  sent[3].fail();
  await small;
  texture();
  assert.equal(budget.queued, 0);
  assert.equal(budget.inFlight, 0);
  assert.equal(governor.reservedDecodeBytes, 0);
});

test('a shipped meshopt package transfers aliased index ranges and padded quantized attributes once', async () => {
  const file = readFileSync(new URL('../assets/ships/release/render-packages/aftermath-aft-armor-slab/render.glb', import.meta.url));
  const glb = file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
  const json = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)));
  const [first, second] = json.meshes[0].primitives;
  assert.ok(second && json.accessors[second.indices].byteOffset > 0, 'fixture must provide two distinct draw ranges');
  let result, detached;
  await replyToGlbPrepass({ id: 1, glb, keepPositions: true }, (message, transfer) => {
    result = structuredClone(message, { transfer });
    detached = transfer.every(buffer => buffer.byteLength === 0);
  });
  assert.equal(result.ok, true, result.error);
  assert.equal(detached, true);
  const byIndex = new Map(result.attributes.map(a => [a.index, a]));
  const views = new Map(result.decoded);
  const indices = byIndex.get(first.indices).array;
  assert.ok(indices instanceof Uint16Array);
  assert.strictEqual(indices.buffer, byIndex.get(second.indices).array.buffer);
  assert.equal(byIndex.get(second.indices).array.byteOffset, json.accessors[second.indices].byteOffset);
  const normal = byIndex.get(first.attributes.NORMAL);
  assert.ok(normal.array instanceof Int8Array);
  assert.equal(normal.normalized, true);
  assert.equal(normal.itemSize, 3);
  assert.equal(normal.stride, 4);
  assert.strictEqual(normal.array.buffer, views.get(json.accessors[normal.index].bufferView));
  const position = byIndex.get(first.attributes.POSITION);
  assert.ok(position.keptPosition instanceof Int16Array);
  assert.equal(position.normalized, true);
  assert.equal(position.keptPosition.length, json.accessors[position.index].count * 3);
  for (let i = 0; i < position.keptPosition.length; i++) {
    assert.equal(position.keptPosition[i], position.array[Math.floor(i / 3) * position.stride + position.offset + i % 3]);
  }
});

// Isolate browser scheduling and ask Node to fail on orphaned rejection branches.
// The owner handles its rejection; accounting must not create a second one.
function runQueueCase(body) {
  const moduleUrl = new URL('../src/render/decodeTasks.js', import.meta.url).href;
  const result = spawnSync(process.execPath, ['--unhandled-rejections=strict', '--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    globalThis.requestAnimationFrame = (fn) => queueMicrotask(() => fn(performance.now()));
    const { scheduleGltfCompile, scheduleGltfParse, regradeGltfCompile, regradeGltfParse,
      withVisibleDecodeClass } = await import(${JSON.stringify(moduleUrl)});
    ${body}
    await new Promise((resolve) => setTimeout(resolve, 0));
  `], { encoding: 'utf8', timeout: 5000 });
  assert.equal(result.status, 0, result.stderr || result.error?.message || result.stdout);
}

test('rejected asynchronous compile reaches its owner without orphaning accounting or later work', () => {
  runQueueCase(`
    const failure = new Error('compile cancelled');
    const failed = scheduleGltfCompile(() => Promise.reject(failure));
    const next = scheduleGltfCompile(() => 'next compile');
    await assert.rejects(failed, (error) => error === failure);
    assert.equal(await next, 'next compile');
  `);
});

test('a throwing parse lifetime predicate rejects that task and lets the queue drain', () => {
  runQueueCase(`
    const failure = new Error('owner detached');
    let parsed = false;
    const failed = scheduleGltfParse(() => { parsed = true; }, {}, () => { throw failure; });
    const next = scheduleGltfParse(() => 'next parse');
    await assert.rejects(failed, (error) => error === failure);
    assert.equal(await next, 'next parse');
    assert.equal(parsed, false);
  `);
});

test('departed parse owners skip construction and preserve following live work', () => {
  runQueueCase(`
    let parsed = false;
    const departed = scheduleGltfParse(() => { parsed = true; }, {}, () => false);
    const next = scheduleGltfParse(() => 'live parse');
    assert.equal(await departed, null);
    assert.equal(await next, 'live parse');
    assert.equal(parsed, false);
  `);
});

test('a deadline join cannot demote a creator already queued as visible', () => {
  runQueueCase(`
    const parseOrder = [];
    const parseToken = {};
    const firstParse = withVisibleDecodeClass(() => scheduleGltfParse(() => parseOrder.push('first'), parseToken));
    const secondParse = withVisibleDecodeClass(() => scheduleGltfParse(() => parseOrder.push('second'), {}));
    assert.equal(regradeGltfParse(parseToken, 'deadline'), true);
    await Promise.all([firstParse, secondParse]);
    assert.deepEqual(parseOrder, ['first', 'second'], 'the visible creator keeps its parse priority');

    const compileOrder = [];
    const compileToken = {};
    const firstCompile = scheduleGltfCompile(() => compileOrder.push('first'), 'visible', compileToken);
    const secondCompile = scheduleGltfCompile(() => compileOrder.push('second'), 'visible', {});
    assert.equal(regradeGltfCompile(compileToken, 'deadline'), true);
    await Promise.all([firstCompile, secondCompile]);
    assert.deepEqual(compileOrder, ['first', 'second'], 'the visible creator keeps its compile priority');
  `);
});

test('a visible join promotes an ambient parse and compile ahead of queued peers', () => {
  runQueueCase(`
    const parseOrder = [];
    const ordinaryParse = scheduleGltfParse(() => parseOrder.push('ordinary'), {});
    const parseToken = {};
    const urgentParse = scheduleGltfParse(() => parseOrder.push('urgent'), parseToken);
    assert.equal(regradeGltfParse(parseToken, 'visible'), true);
    await Promise.all([ordinaryParse, urgentParse]);
    assert.deepEqual(parseOrder, ['urgent', 'ordinary']);

    const compileOrder = [];
    const ordinaryCompile = scheduleGltfCompile(() => compileOrder.push('ordinary'), 'ambient', {});
    const compileToken = {};
    const urgentCompile = scheduleGltfCompile(() => compileOrder.push('urgent'), 'ambient', compileToken);
    assert.equal(regradeGltfCompile(compileToken, 'visible'), true);
    await Promise.all([ordinaryCompile, urgentCompile]);
    assert.deepEqual(compileOrder, ['urgent', 'ordinary']);
  `);
});
