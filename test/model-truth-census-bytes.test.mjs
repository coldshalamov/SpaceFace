import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isMainThread } from 'node:worker_threads';
import { createHash } from 'node:crypto';
// simWorkerChannel is imported dynamically below, after browserReader: its
// static graph reaches modelTruth (via simReadModel/physicsAuthority), and
// loading it first would cache modelTruth in Node mode, defeating the
// browser-fetch simulation this file exists to prove.

// Browsers reject shared memory in TextDecoder.decode; Node accepts it. Hold the page and every
// worker this file starts to the browser rule, so a shared-buffer decode fails here, not only in Chromium.
const NodeTextDecoder = globalThis.TextDecoder;
globalThis.TextDecoder = class BrowserTextDecoder extends NodeTextDecoder {
  decode(input, options) {
    const buffer = ArrayBuffer.isView(input) ? input.buffer : input;
    if (buffer instanceof SharedArrayBuffer) throw new TypeError('The provided ArrayBufferView value must not be shared.');
    return super.decode(input, options);
  }
};

// Import the real reader without Node's eager filesystem install. In a worker this must
// happen before the simulation graph loads, or its queries could pass on a local copy.
async function browserReader() {
  const node = globalThis.process;
  try {
    globalThis.process = undefined;
    return await import('../src/data/modelTruth.js');
  } finally {
    globalThis.process = node;
  }
}

function measurements(model) {
  const row = model.modelTruthRow('ship_hornet');
  const ship = { type: 'ship', data: { defId: row.id }, radius: row.gameplay.entityRadius,
    pos: { x: 12, z: -6 }, rot: 0.35 };
  return {
    rows: model.modelTruthRows().length,
    proxy: model.modelTruthProxyManifest({ type: 'station', data: { placeId: 'place_station_trade_hub' } }),
    rope: model.modelTruthRopeEnd(ship),
    mounts: model.modelTruthMountFractions(row.id, 'SOCKET_Weapon_'),
    shot: model.modelTruthShotOrigin(ship, { slotIndex: 0 }),
    volume: model.modelTruthHitVolume(ship, 'subsystem_weapon'),
  };
}

if (!isMainThread) {
  const model = await browserReader();
  const { serveSimTestWorker } = await import('../src/testing/simTestHost.js');
  assert.equal(model.isModelTruthCensusLoaded(), false);
  globalThis.fetch = () => { throw new Error('worker attempted a network fetch'); };
  await serveSimTestWorker(() => ({ measurements: measurements(model) }));
} else {
  const page = await browserReader();
  const { buildSimInitPayload, SimWorkerHost } = await import('../src/runtime/simWorkerChannel.js');
  const { createSimTestChannel } = await import('../src/testing/simTestHost.js');
  const url = 'https://game.example/src/data/modelTruthCensus.json';
  const source = await readFile(new URL('../src/data/modelTruthCensus.json', import.meta.url));

  test('a valid JSON response from a different release fails before the title posts init', async t => {
    t.mock.method(globalThis, 'fetch', async () => new Response('{"rows":[]}'));
    // The page gate: main awaits loadPageCensus() before any lane is adopted,
    // so a different release rejects here and no census is ever installed.
    await assert.rejects(page.loadModelTruthCensusRelease(url), /census digest/);
    assert.equal(page.isModelTruthCensusLoaded(), false);
    // Staging a candidate worker only prepares it; init (which would carry
    // census bytes) is posted at adoption, never from a failed release.
    const host = new SimWorkerHost();
    t.after(() => host.dispose());
    const sent = [];
    const channel = host.start({
      WorkerImpl: class {
        postMessage(msg) { sent.push(msg.kind); }
        terminate() {}
      },
    });
    channel.raw.onmessage({ data: { kind: 'boot' } });
    assert.deepEqual(sent, ['prepare']);
  });

  test('one response serves the page and successive real workers with private model rows', async t => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(source));
    const [title, boot] = await Promise.all([
      page.loadModelTruthCensusRelease(url), page.loadModelTruthCensusRelease(url),
    ]);
    assert.equal(title, boot);
    assert.ok(title.bytes instanceof SharedArrayBuffer);
    assert.equal(title.digest, createHash('sha256').update(source).digest('hex'));
    assert.deepEqual(new Uint8Array(title.bytes), new Uint8Array(source));
    const expected = measurements(page);
    assert.ok(expected.proxy.primitives.length && expected.rope && expected.mounts.length && expected.shot);
    assert.equal(expected.volume.measured, true);
    assert.equal(expected.rows, JSON.parse(source).rows.length);

    async function run(census) {
      const worker = createSimTestChannel(new URL(import.meta.url));
      try {
        const ready = await worker.request(buildSimInitPayload({ census, clockMode: 'explicit' }), 'ready');
        assert.equal(ready.modelTruthCensusDigest, title.digest);
        return (await worker.request({ kind: 'fixtureDigest' }, 'digest')).value;
      } finally {
        await worker.dispose();
      }
    }

    const first = await run(title);
    assert.deepEqual(first.measurements, expected);
    const retry = await page.loadModelTruthCensusRelease(url);
    assert.equal(retry.bytes, title.bytes);
    const second = await run(retry);
    assert.notEqual(first.threadId, second.threadId);
    assert.deepEqual(second.measurements, first.measurements);
    assert.equal(fetch.mock.callCount(), 1);
  });
}
