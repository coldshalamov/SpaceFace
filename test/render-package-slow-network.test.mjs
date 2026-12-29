import test, { after } from 'node:test';
import assert from 'node:assert/strict';

import { createAsyncAdmission } from '../src/render/asyncAdmission.js';
import {
  createVerifiedRenderResourceCache,
  fetchVerifiedRenderBytes,
  fetchVerifiedRenderResources,
} from '../src/render/renderPackageLoader.js';

// D188: fixed-time walls (per-fetch AbortSignal.timeout and the admission deadline) aborted
// flowing multi-megabyte render.glb downloads on handset-class networks and failed the boot
// closed. These tests pin the liveness contract: bytes on the wire re-arm every bound, silence
// still aborts. First-party bytes verify at build time, so the runtime check is the declared
// byte length; the liveness walls are unchanged.

function streamingBody(chunks, { gapMs = 0, stallAfterChunks = Infinity } = {}, signal = null) {
  let index = 0;
  let source = null;
  const stream = new ReadableStream({
    start(controller) { source = controller; },
    async pull(controller) {
      if (index >= chunks.length) { controller.close(); return; }
      const chunk = chunks[index++];
      await delay(gapMs);
      if (index > stallAfterChunks) {
        // Simulate a wedged pipe: this pull never resolves. The abort signal below is what
        // unblocks it, exactly like a browser erroring the body stream on fetch abort.
        return new Promise(() => {});
      }
      controller.enqueue(new Uint8Array(chunk));
    },
  });
  // Real fetch implementations error the body stream when the request aborts; honor that.
  if (signal) {
    signal.addEventListener('abort', () => {
      try { source.error(signal.reason); } catch { /* already closed */ }
    });
  }
  return stream;
}

const delay = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// The stall watchdog's timer is unref'd on purpose, so a fake fetch that never settles leaves nothing
// holding the process: Node 22 ends the run before the bound fires. Hold it open while tests run.
// Bounded, so a watchdog that never fires still fails the run instead of hanging it.
const keepAlive = setTimeout(() => {}, 30_000);
after(() => clearTimeout(keepAlive));

function metadataFor(bytes) {
  return { assetId: 'fixture.ship', render: { uri: 'render.glb', bytes: bytes.byteLength } };
}

// ST03 fixtures: header stubs in the Headers.get shape, a scratch-reusing producer, and
// nonzero-offset chunk views. The scratch producer hands out ONE view at a nonzero
// byteOffset and overwrites it on every read, so only a consumer that copies each chunk
// with set() as it arrives (the confirmed-size path) can survive it; a consumer that
// retains the views sees every chunk become the last one.
function headersFor(entries = {}) {
  const values = new Map();
  for (const [name, value] of Object.entries(entries)) {
    if (value != null) values.set(name.toLowerCase(), String(value));
  }
  return {
    get(name) {
      const key = String(name).toLowerCase();
      return values.has(key) ? values.get(key) : null;
    },
  };
}

function confirmedHeaders(byteLength, encoding = 'identity') {
  return headersFor({ 'content-length': byteLength, 'content-encoding': encoding });
}

function scratchStream(parts, headers) {
  const chunkLength = parts.length ? parts[0].byteLength : 0;
  const scratch = new Uint8Array(new ArrayBuffer(24), 5, chunkLength);
  let index = 0;
  let cancelCalls = 0;
  const reader = {
    async read() {
      if (index >= parts.length) return { done: true, value: undefined };
      scratch.set(parts[index++]);
      return { done: false, value: scratch };
    },
    cancel() { cancelCalls++; return Promise.resolve(); },
    releaseLock() {},
  };
  Object.defineProperty(reader, 'cancelCalls', { get: () => cancelCalls });
  return { response: { ok: true, headers, body: { getReader: () => reader } }, reader, scratch };
}

function offsetView(bytes) {
  const padded = new Uint8Array(bytes.byteLength + 5);
  padded.fill(0xee);
  padded.set(bytes, 3);
  return padded.subarray(3, 3 + bytes.byteLength);
}

function chunkedStream(chunks, headers) {
  let index = 0;
  let cancelCalls = 0;
  const reader = {
    async read() {
      if (index >= chunks.length) return { done: true, value: undefined };
      return { done: false, value: chunks[index++] };
    },
    cancel() { cancelCalls++; return Promise.resolve(); },
    releaseLock() {},
  };
  Object.defineProperty(reader, 'cancelCalls', { get: () => cancelCalls });
  return { response: { ok: true, headers, body: { getReader: () => reader } }, reader };
}

function sequencedFetch(attempts) {
  const state = { calls: 0, modes: [], streams: [] };
  const fetchImpl = async (url, init = {}) => {
    state.calls++;
    state.modes.push(init.cache);
    const attempt = attempts[Math.min(state.calls - 1, attempts.length - 1)];
    const made = attempt();
    state.streams.push(made);
    return made.response;
  };
  return { fetchImpl, state };
}

const ST03_WHOLE = Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12);
const ST03_PARTS = [ST03_WHOLE.slice(0, 4), ST03_WHOLE.slice(4, 8), ST03_WHOLE.slice(8, 12)];
const ST03_SHORT_PARTS = ST03_PARTS.slice(0, 2);
const ST03_LONG_PARTS = [...ST03_PARTS, Uint8Array.of(13, 14, 15, 16)];

test('admission touch() re-arms the deadline while progress continues, silence still aborts', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const admission = createAsyncAdmission({ label: 'test', timeoutMs: 60 });
  // Cross each previous deadline, touching just before the current one.
  for (let beat = 0; beat < 5; beat++) {
    t.mock.timers.tick(59);
    assert.equal(admission.signal.aborted, false, `admission must survive progress at beat ${beat}`);
    admission.touch();
  }
  const stalled = assert.rejects(admission.wait(new Promise(() => {})), {
    name: 'TimeoutError', code: 'AUTHORED_ADMISSION_TIMEOUT',
  });
  t.mock.timers.tick(59);
  assert.equal(admission.signal.aborted, false, 'the last touch buys a full new deadline');
  t.mock.timers.tick(1);
  assert.equal(admission.signal.aborted, true, 'a transfer that stops progressing still times out');
  await stalled;

  const finished = createAsyncAdmission({ label: 'finished', timeoutMs: 60 });
  finished.touch();
  finished.finish();
  finished.touch();
  t.mock.timers.tick(120);
  assert.equal(finished.signal.aborted, false, 'finished admission stays inert under touch');

  const silent = createAsyncAdmission({ label: 'silent', timeoutMs: 50 });
  t.mock.timers.tick(49);
  assert.equal(silent.signal.aborted, false);
  t.mock.timers.tick(1);
  assert.equal(silent.signal.reason?.name, 'TimeoutError', 'an untouched admission still hits its wall');
});

test('a flowing slow render.glb download completes although it outlives one stall bound', async () => {
  const chunkA = new Uint8Array(64).fill(1);
  const chunkB = new Uint8Array(64).fill(2);
  const chunkC = new Uint8Array(64).fill(3);
  const whole = new Uint8Array([...chunkA, ...chunkB, ...chunkC]);
  const progressCalls = [];
  const fetchImpl = async (url, init = {}) => ({
    ok: true,
    body: streamingBody([chunkA, chunkB, chunkC], { gapMs: 45 }, init.signal),
  });
  const bytes = await fetchVerifiedRenderBytes(
    fetchImpl, 'https://assets.example/pkg/render.glb', metadataFor(whole),
    (byteLength) => progressCalls.push(byteLength),
    { stallMs: 100 },
  );
  // Three 45 ms gaps: the 135 ms total transfer outlives the 100 ms bound; the flow finishes.
  assert.deepEqual([...bytes], [...whole]);
  assert.deepEqual(progressCalls, [64, 64, 64]);
});

test('a render.glb fetch that stops moving bytes aborts on the stall bound', async () => {
  const chunkA = new Uint8Array(32).fill(7);
  const whole = new Uint8Array(96).fill(7); // deliberately longer than what will arrive
  const fetchImpl = async (url, init = {}) => ({
    ok: true,
    body: streamingBody([chunkA, new Uint8Array(32).fill(8), new Uint8Array(32).fill(9)], {
      gapMs: 5,
      stallAfterChunks: 1,
    }, init.signal),
  });
  await assert.rejects(
    fetchVerifiedRenderBytes(fetchImpl, 'https://assets.example/pkg/render.glb', metadataFor(whole), null, { stallMs: 120 }),
    (error) => {
      assert.match(String(error && error.message), /stalled|abort/i);
      return true;
    },
  );
});

test('fetches without a streaming body keep the whole-read path and verify normally', async () => {
  const whole = new Uint8Array(128).fill(4);
  const fetchImpl = async (url) => ({ ok: true, body: null, arrayBuffer: async () => whole.buffer.slice(0) });
  const bytes = await fetchVerifiedRenderBytes(
    fetchImpl, 'https://assets.example/pkg/render.glb', metadataFor(whole), null, { stallMs: 200 },
  );
  assert.equal(bytes.byteLength, 128);
  assert.deepEqual([...bytes], [...whole]);
});

// ST02: cancellation follows the transfer's actual owner. The stall controller forwards
// the external signal and one race around the whole transfer rejects on it even when the
// injected fetch never settles and ignores the signal it was handed.

test('an external owner abort rejects a fetch that ignores its signal, preserving the reason', async () => {
  const owner = new AbortController();
  const reason = new Error('owner-left');
  let capturedSignal = null;
  let calls = 0;
  const fetchImpl = (url, init = {}) => {
    calls++;
    capturedSignal = init.signal;
    return new Promise(() => {});
  };
  const pending = fetchVerifiedRenderBytes(
    fetchImpl, 'https://assets.example/pkg/render.glb', metadataFor(new Uint8Array(8)), null,
    { stallMs: 60000, signal: owner.signal },
  );
  await delay(10);
  owner.abort(reason);
  await assert.rejects(pending, (error) => {
    assert.strictEqual(error, reason, 'the original external reason reaches the caller unwrapped');
    return true;
  });
  assert.equal(calls, 1);
  assert.equal(capturedSignal.aborted, true, 'cancellation is forwarded to the fetch signal');
  assert.strictEqual(capturedSignal.reason, reason);
});

test('a cancelled transfer does not start reading late headers or allocate a body', async () => {
  const owner = new AbortController();
  let answer;
  const fetchImpl = () => new Promise(resolve => { answer = resolve; });
  const pending = fetchVerifiedRenderBytes(fetchImpl, 'render.glb',
    metadataFor(new Uint8Array(8)), null, { signal: owner.signal });
  owner.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  let readers = 0;
  answer({ ok: true, body: { getReader() { readers++; return chunkedStream([]).reader; } } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(readers, 0);
});

test('a pre-aborted owner signal starts no fetch at all', async () => {
  const owner = new AbortController();
  const reason = new Error('already-gone');
  owner.abort(reason);
  let calls = 0;
  await assert.rejects(
    fetchVerifiedRenderBytes(
      async () => { calls++; }, 'https://assets.example/pkg/render.glb',
      metadataFor(new Uint8Array(4)), null, { signal: owner.signal },
    ),
    (error) => {
      assert.strictEqual(error, reason);
      return true;
    },
  );
  assert.equal(calls, 0);
});

test('the stall bound rejects a fetch that ignores its signal, as a TimeoutError', async () => {
  let capturedSignal = null;
  const fetchImpl = (url, init = {}) => {
    capturedSignal = init.signal;
    return new Promise(() => {});
  };
  await assert.rejects(
    fetchVerifiedRenderBytes(
      fetchImpl, 'https://assets.example/pkg/render.glb', metadataFor(new Uint8Array(8)), null,
      { stallMs: 60 },
    ),
    (error) => {
      assert.equal(error.name, 'TimeoutError');
      assert.match(error.message, /stalled/);
      return true;
    },
  );
  assert.equal(capturedSignal.aborted, true);
  assert.equal(capturedSignal.reason.name, 'TimeoutError', 'fetch signal carries the stall reason');
});

test('a stuck non-cooperative reader is cancelled best-effort and late chunks are ignored', async () => {
  const owner = new AbortController();
  let resolveRead = null;
  let cancelCalls = 0;
  let releaseCalls = 0;
  const reader = {
    read: () => new Promise((resolve) => { resolveRead = resolve; }),
    // A wedged cancel that never settles: the caller must not wait on it.
    cancel: () => { cancelCalls++; return new Promise(() => {}); },
    releaseLock: () => { releaseCalls++; },
  };
  const fetchImpl = async () => ({ ok: true, body: { getReader: () => reader } });
  const progress = [];
  const pending = fetchVerifiedRenderBytes(
    fetchImpl, 'https://assets.example/pkg/render.glb', metadataFor(new Uint8Array(16)),
    (byteLength) => progress.push(byteLength), { stallMs: 60000, signal: owner.signal },
  );
  await delay(10);
  owner.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.ok(cancelCalls >= 1, 'abandoned reader gets a best-effort cancel');
  assert.ok(releaseCalls >= 1, 'abandoned reader gets a best-effort releaseLock');
  resolveRead({ done: false, value: new Uint8Array(16) });
  await delay(20);
  assert.deepEqual(progress, [], 'a late chunk after abandonment never notifies progress');
});

test('aborting between the force-cache read and its reload starts no second request', async () => {
  const owner = new AbortController();
  const reason = new Error('owner-left');
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return { ok: true, body: streamingBody([new Uint8Array(4)], {}, null) };
  };
  await assert.rejects(
    fetchVerifiedRenderBytes(
      fetchImpl, 'https://assets.example/pkg/render.glb', metadataFor(new Uint8Array(8)),
      () => owner.abort(reason), { stallMs: 60000, signal: owner.signal },
    ),
    (error) => {
      assert.strictEqual(error, reason);
      return true;
    },
  );
  await delay(20);
  assert.equal(calls, 1, 'no reload leg starts after terminal cancellation');
});

test('empty chunks neither notify progress nor re-arm the stall bound', async () => {
  const whole = new Uint8Array(8).fill(3);
  const progress = [];
  const fetchImpl = async () => ({
    ok: true,
    body: streamingBody([new Uint8Array(0), new Uint8Array(0), whole], { gapMs: 50 }, null),
  });
  await assert.rejects(
    fetchVerifiedRenderBytes(
      fetchImpl, 'https://assets.example/pkg/render.glb', metadataFor(whole),
      (byteLength) => progress.push(byteLength), { stallMs: 80 },
    ),
    (error) => {
      assert.equal(error.name, 'TimeoutError');
      return true;
    },
  );
  assert.deepEqual(progress, [], 'empty chunks are not progress');
});

test('a timed-out key can be requested again cleanly', async () => {
  const whole = new Uint8Array(8).fill(5);
  let calls = 0;
  const fetchImpl = async (url, init = {}) => {
    calls++;
    if (calls === 1) return new Promise(() => {});
    return { ok: true, body: streamingBody([whole], {}, init.signal) };
  };
  await assert.rejects(
    fetchVerifiedRenderBytes(
      fetchImpl, 'https://assets.example/pkg/render.glb', metadataFor(whole), null, { stallMs: 60 },
    ),
    { name: 'TimeoutError' },
  );
  const bytes = await fetchVerifiedRenderBytes(
    fetchImpl, 'https://assets.example/pkg/render.glb', metadataFor(whole), null, { stallMs: 1000 },
  );
  assert.deepEqual([...bytes], [...whole]);
  assert.equal(calls, 2, 'the retry issues exactly one fresh fetch');
});

// ST03: confirmed-size streams (metadata length corroborated by Content-Length, identity
// encoding) assemble into one exact buffer, copying each chunk as it arrives. Short reads
// report their actual length and take the same one-reload path as overflow reads, which
// are detected before any set into the exact buffer and cancel the body.

test('ST03: a confirmed-size GLB stream copies reused scratch chunks into one exact buffer', async () => {
  const { fetchImpl, state } = sequencedFetch([
    () => scratchStream(ST03_PARTS, confirmedHeaders(ST03_WHOLE.byteLength)),
  ]);
  const progress = [];
  const bytes = await fetchVerifiedRenderBytes(
    fetchImpl, 'https://assets.example/pkg/render.glb', metadataFor(ST03_WHOLE),
    (byteLength) => progress.push(byteLength), { stallMs: 1000 },
  );
  assert.deepEqual([...bytes], [...ST03_WHOLE], 'the reused scratch view cannot corrupt copied chunks');
  assert.equal(bytes.byteOffset, 0);
  assert.equal(bytes.buffer.byteLength, ST03_WHOLE.byteLength);
  assert.notEqual(bytes.buffer, state.streams[0].scratch.buffer);
  assert.equal(state.streams[0].scratch.byteOffset, 5, 'fixture scratch view sits at a nonzero offset');
  assert.deepEqual([...state.streams[0].scratch], [...ST03_PARTS[2]], 'producer really overwrote the one scratch view');
  assert.deepEqual(progress, [4, 4, 4]);
  assert.equal(state.calls, 1);
  assert.deepEqual(state.modes, ['force-cache']);
});

test('ST03: a short confirmed-size first GLB read reports its actual length and reloads once', async () => {
  const { fetchImpl, state } = sequencedFetch([
    () => scratchStream(ST03_SHORT_PARTS, confirmedHeaders(ST03_WHOLE.byteLength)),
    () => scratchStream(ST03_PARTS, confirmedHeaders(ST03_WHOLE.byteLength)),
  ]);
  const progress = [];
  const bytes = await fetchVerifiedRenderBytes(
    fetchImpl, 'https://assets.example/pkg/render.glb', metadataFor(ST03_WHOLE),
    (byteLength) => progress.push(byteLength), { stallMs: 1000 },
  );
  assert.deepEqual([...bytes], [...ST03_WHOLE]);
  assert.equal(bytes.byteOffset, 0);
  assert.equal(bytes.buffer.byteLength, ST03_WHOLE.byteLength);
  assert.equal(state.calls, 2, 'the short first read is never padded into a success');
  assert.deepEqual(state.modes, ['force-cache', 'reload']);
  assert.deepEqual(progress, [4, 4, 4, 4, 4]);
});

test('ST03: an over-long confirmed-size first GLB read is detected before set, cancels, and reloads', async () => {
  const { fetchImpl, state } = sequencedFetch([
    () => scratchStream(ST03_LONG_PARTS, confirmedHeaders(ST03_WHOLE.byteLength)),
    () => scratchStream(ST03_PARTS, confirmedHeaders(ST03_WHOLE.byteLength)),
  ]);
  const progress = [];
  const bytes = await fetchVerifiedRenderBytes(
    fetchImpl, 'https://assets.example/pkg/render.glb', metadataFor(ST03_WHOLE),
    (byteLength) => progress.push(byteLength), { stallMs: 1000 },
  );
  assert.deepEqual([...bytes], [...ST03_WHOLE]);
  assert.equal(bytes.buffer.byteLength, ST03_WHOLE.byteLength);
  assert.equal(state.calls, 2);
  assert.deepEqual(state.modes, ['force-cache', 'reload']);
  assert.ok(state.streams[0].reader.cancelCalls >= 1, 'overflow cancels the body');
  assert.deepEqual(progress, [4, 4, 4, 4, 4, 4, 4]);
});

test('ST03: repeated short GLB reads reject with the actual received length, never padded', async () => {
  const short = () => scratchStream(ST03_SHORT_PARTS, confirmedHeaders(ST03_WHOLE.byteLength));
  const { fetchImpl, state } = sequencedFetch([short, short]);
  await assert.rejects(
    fetchVerifiedRenderBytes(
      fetchImpl, 'https://assets.example/pkg/render.glb', metadataFor(ST03_WHOLE), null, { stallMs: 1000 },
    ),
    /Render package byte length mismatch for fixture\.ship: 8 != 12\./,
  );
  assert.equal(state.calls, 2, 'exactly one reload attempt');
  assert.deepEqual(state.modes, ['force-cache', 'reload']);
});

test('ST03: repeated over-long GLB reads reject with the actual overflow length', async () => {
  const long = () => scratchStream(ST03_LONG_PARTS, confirmedHeaders(ST03_WHOLE.byteLength));
  const { fetchImpl, state } = sequencedFetch([long, long]);
  await assert.rejects(
    fetchVerifiedRenderBytes(
      fetchImpl, 'https://assets.example/pkg/render.glb', metadataFor(ST03_WHOLE), null, { stallMs: 1000 },
    ),
    /Render package byte length mismatch for fixture\.ship: 16 != 12\./,
  );
  assert.equal(state.calls, 2, 'exactly one reload attempt');
  assert.deepEqual(state.modes, ['force-cache', 'reload']);
  assert.ok(state.streams[0].reader.cancelCalls >= 1);
  assert.ok(state.streams[1].reader.cancelCalls >= 1);
});

test('an oversized decoded stream cancels at the first excess chunk even without a usable wire length', async () => {
  for (const headers of [headersFor(), confirmedHeaders(8, 'gzip')]) {
    const { fetchImpl, state } = sequencedFetch([
      () => chunkedStream([...ST03_LONG_PARTS, Uint8Array.of(17)], headers),
      () => chunkedStream(ST03_PARTS, headers),
    ]);
    const progress = [];
    const bytes = await fetchVerifiedRenderBytes(fetchImpl, 'render.glb', metadataFor(ST03_WHOLE),
      n => progress.push(n), { stallMs: 1000 });
    assert.deepEqual(bytes, ST03_WHOLE);
    assert.deepEqual(state.modes, ['force-cache', 'reload']);
    assert.equal(state.streams[0].reader.cancelCalls, 1);
    assert.deepEqual(progress, [4, 4, 4, 4, 4, 4, 4]);
  }
});

test('ST03: unconfirmed GLB lengths keep the chunk-collection fallback', async () => {
  const cases = [
    ['missing Content-Length', headersFor({})],
    ['Content-Length that does not corroborate the declared length', headersFor({ 'content-length': 999 })],
    ['compressed Content-Encoding with a foreign Content-Length', headersFor({ 'content-length': 999, 'content-encoding': 'gzip' })],
    ['compressed Content-Encoding', headersFor({ 'content-length': ST03_WHOLE.byteLength, 'content-encoding': 'br' })],
  ];
  for (const [label, headers] of cases) {
    const { fetchImpl, state } = sequencedFetch([
      () => chunkedStream(ST03_PARTS.map(offsetView), headers),
    ]);
    const progress = [];
    const bytes = await fetchVerifiedRenderBytes(
      fetchImpl, 'https://assets.example/pkg/render.glb', metadataFor(ST03_WHOLE),
      (byteLength) => progress.push(byteLength), { stallMs: 1000 },
    );
    assert.deepEqual([...bytes], [...ST03_WHOLE], label);
    assert.equal(bytes.byteOffset, 0, label);
    assert.equal(bytes.buffer.byteLength, ST03_WHOLE.byteLength, `${label}: never allocated from a header alone`);
    assert.deepEqual(progress, [4, 4, 4], label);
    assert.equal(state.calls, 1, label);
  }
});

function resourceMetadataFor(sha256, bytes) {
  const resource = { uri: 'tex.ktx2', mimeType: 'image/ktx2', sha256, bytes: bytes.byteLength };
  return {
    resource,
    metadata: { assetId: 'fixture.ship', render: { uri: 'render.glb', bytes: ST03_WHOLE.byteLength, resources: [resource] } },
  };
}

test('ST03: repeated short external resource reads reject and never reach the cache or source key', async () => {
  const { resource, metadata } = resourceMetadataFor('ab'.repeat(32), ST03_WHOLE);
  const short = () => scratchStream(ST03_SHORT_PARTS, confirmedHeaders(ST03_WHOLE.byteLength));
  const { fetchImpl, state } = sequencedFetch([
    short,
    short,
    () => scratchStream(ST03_PARTS, confirmedHeaders(ST03_WHOLE.byteLength)),
  ]);
  const cache = createVerifiedRenderResourceCache();
  await assert.rejects(
    fetchVerifiedRenderResources(fetchImpl, 'https://assets.example/pkg/render.glb', metadata, null, cache),
    /Render package resource byte length mismatch for fixture\.ship tex\.ktx2: 8 != 12\./,
  );
  assert.equal(state.calls, 2, 'exactly one reload attempt');
  assert.deepEqual(state.modes, ['force-cache', 'reload']);
  const good = await fetchVerifiedRenderResources(
    fetchImpl, 'https://assets.example/pkg/render.glb', metadata, null, cache,
  );
  const goodBytes = good.get(resource.uri);
  assert.deepEqual([...goodBytes], [...ST03_WHOLE], 'the failed reads did not poison the cache');
  assert.equal(goodBytes.byteOffset, 0);
  assert.equal(goodBytes.buffer.byteLength, ST03_WHOLE.byteLength);
  assert.ok(good.sourceKeys.get(resource.uri), 'source key registers only on the exact read');
  assert.equal(state.calls, 3);
  const again = await fetchVerifiedRenderResources(
    fetchImpl, 'https://assets.example/pkg/render.glb', metadata, null, cache,
  );
  assert.equal(again.get(resource.uri), goodBytes, 'the successful exact read is the cached entry');
  assert.equal(state.calls, 3, 'a cache hit starts no new fetch');
  cache.dispose();
});

test('ST03: a short then correct external resource read succeeds through the one reload', async () => {
  const { resource, metadata } = resourceMetadataFor('cd'.repeat(32), ST03_WHOLE);
  const { fetchImpl, state } = sequencedFetch([
    () => scratchStream(ST03_SHORT_PARTS, confirmedHeaders(ST03_WHOLE.byteLength)),
    () => scratchStream(ST03_PARTS, confirmedHeaders(ST03_WHOLE.byteLength)),
  ]);
  const verified = await fetchVerifiedRenderResources(
    fetchImpl, 'https://assets.example/pkg/render.glb', metadata,
  );
  assert.deepEqual([...verified.get(resource.uri)], [...ST03_WHOLE]);
  assert.equal(verified.get(resource.uri).buffer.byteLength, ST03_WHOLE.byteLength);
  assert.equal(state.calls, 2);
  assert.deepEqual(state.modes, ['force-cache', 'reload']);
});

test('ST03: repeated over-long external resource reads reject with the actual overflow length', async () => {
  const { metadata } = resourceMetadataFor('ef'.repeat(32), ST03_WHOLE);
  const long = () => scratchStream(ST03_LONG_PARTS, confirmedHeaders(ST03_WHOLE.byteLength));
  const { fetchImpl, state } = sequencedFetch([long, long]);
  await assert.rejects(
    fetchVerifiedRenderResources(fetchImpl, 'https://assets.example/pkg/render.glb', metadata),
    /Render package resource byte length mismatch for fixture\.ship tex\.ktx2: 16 != 12\./,
  );
  assert.equal(state.calls, 2, 'exactly one reload attempt');
  assert.deepEqual(state.modes, ['force-cache', 'reload']);
  assert.ok(state.streams[0].reader.cancelCalls >= 1, 'overflow cancels the body');
  assert.ok(state.streams[1].reader.cancelCalls >= 1, 'overflow cancels the reload body too');
});

test('ST03: external resource fallback covers missing Content-Length and compressed responses', async () => {
  const cases = [
    ['missing Content-Length', '11'.repeat(32), headersFor({})],
    ['compressed Content-Encoding', '22'.repeat(32), headersFor({ 'content-length': 999, 'content-encoding': 'gzip' })],
  ];
  for (const [label, sha256, headers] of cases) {
    const { resource, metadata } = resourceMetadataFor(sha256, ST03_WHOLE);
    const { fetchImpl, state } = sequencedFetch([
      () => chunkedStream(ST03_PARTS.map(offsetView), headers),
    ]);
    const verified = await fetchVerifiedRenderResources(
      fetchImpl, 'https://assets.example/pkg/render.glb', metadata,
    );
    assert.deepEqual([...verified.get(resource.uri)], [...ST03_WHOLE], label);
    assert.equal(verified.get(resource.uri).byteOffset, 0, label);
    assert.equal(verified.get(resource.uri).buffer.byteLength, ST03_WHOLE.byteLength, label);
    assert.equal(state.calls, 1, label);
  }
});
