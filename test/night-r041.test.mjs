// R041 — authoredMotion loadMotionBank async census trials (night 20261219T000100Z).
//
// Census (src/render/authoredMotion.js):
// - `await subtle.digest(...)` in sha256Hex: sole caller is loadMotionBankOperation below;
//   transient local digest, retained nowhere. Plain await (no signal).
// - `await fetcher(ref.uri, { cache: 'no-cache' })`: live caller is assetLoader.js
//   `loadMotionBank(motionRef, fetchAuthoredAsset)` inside prepareDecoded. Abort signals are
//   not threaded today (no live caller supplies one); dead abort plumbing was deleted in
//   round 2. Wiring signals later means forwarding `{ signal }` plus throwIfAborted at the
//   two named sites — renderPackageLoader's prepareDecoded call and assetLoader's
//   prepareDecoded signature — outside this packet's write set.
// - Retained state in loadMotionBank: none besides in-flight P1 map entries and verified
//   results in VERIFIED_MOTION_BANKS (WeakMap keyed by the returned object).
// - LANDED (P1): one in-flight operation per equivalent request (same fetcher function +
//   identical pin tuple: uri + bytes + sha256 + rigId), overlap-conditional (sequential
//   loads refetch). Creator and joiners share p; identity-guarded clear is attached via
//   p.then(clear, clear) at creation so it runs before any caller continuation. Unpinned
//   refs never share.
// - `await response.arrayBuffer()` / `await sha256Hex(bytes)`: plain awaits, transient
//   locals, no signal race.
// - attachAuthoredMotionDriverSteps generator yields: caller-driven sync suspension,
//   abandonment already funnels through finally/bankTransferred guard and detach.
//
// Trial shapes: equivalent A/B share one fetch; sequential refetch (anti-cache);
// retry-from-settled-continuation sees entry gone (creation-attached clear ordering);
// non-equivalent B settles first, then A resolves / A rejects (separate cases);
// shared failure rejects both joiners with the same error, retry succeeds;
// unpinned/different-fetcher boundaries; protocol/pin errors and default options shape.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

import { loadMotionBank } from '../src/render/authoredMotion.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const encode = (text) => new TextEncoder().encode(text);
const bufferOf = (bytes) => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
const shaOf = (bytes) => createHash('sha256').update(bytes).digest('hex');
const okResponse = (text) => ({ ok: true, arrayBuffer: async () => bufferOf(encode(text)) });

function bankText(marker = 'a') {
  return `${JSON.stringify({
    rigId: 'r041_rig',
    sourceAssetId: 'SF_R041_V1',
    sourceGlbSha256: '0'.repeat(64),
    fps: 60,
    marker,
    bindings: [],
    clips: [],
    events: {},
  })}\n`;
}
function pinnedRef(uri, text, overrides = {}) {
  const bytes = encode(text.replace(/\r\n/g, '\n'));
  return { uri, bytes: bytes.byteLength, sha256: shaOf(bytes), rigId: 'r041_rig', ...overrides };
}

test('R041: concurrent equivalent pinned loads share one in-flight fetch and one result', async () => {
  const text = bankText('shared');
  const ref = pinnedRef('assets/ships/motions/r041.motion.json', text);
  const gate = deferred();
  let fetchCalls = 0;
  let arrayBufferCalls = 0;
  const fetcher = () => {
    fetchCalls++;
    return gate.promise;
  };
  const first = loadMotionBank(ref, fetcher);
  const second = loadMotionBank({ ...ref }, fetcher);
  assert.equal(fetchCalls, 1, 'second equivalent caller joins the in-flight operation');

  gate.resolve({
    ok: true,
    arrayBuffer: async () => { arrayBufferCalls++; return bufferOf(encode(text)); },
  });
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a, b, 'joiners receive the one verified result object');
  assert.equal(a.bank.rigId, 'r041_rig');
  assert.equal(a.bank.marker, 'shared');
  assert.ok(Object.isFrozen(a) && Object.isFrozen(a.bank), 'shared result keeps the verified freeze');
  assert.equal(fetchCalls, 1);
  assert.equal(arrayBufferCalls, 1, 'the shared operation reads the body once');
});

test('R041: settlement releases the in-flight entry — a sequential identical load refetches', async () => {
  const text = bankText('seq');
  const ref = pinnedRef('assets/ships/motions/r041-seq.motion.json', text);
  let fetchCalls = 0;
  const fetcher = async () => { fetchCalls++; return okResponse(text); };
  const a = await loadMotionBank(ref, fetcher);
  const b = await loadMotionBank(ref, fetcher);
  assert.equal(fetchCalls, 2, 'sharing is in-flight only; no retained result cache');
  assert.notEqual(a, b);
  assert.deepEqual(a.bank, b.bank, 'identical input yields identical observable bank');
});

test('R041: B settles first, then A resolves — the late A does not disturb B (separate resolve case)', async () => {
  const textA = bankText('a');
  const textB = bankText('b');
  const refA = pinnedRef('assets/ships/motions/r041-a.motion.json', textA);
  const refB = pinnedRef('assets/ships/motions/r041-b.motion.json', textB);
  const gates = new Map();
  let fetchCalls = 0;
  const fetcher = (uri) => {
    fetchCalls++;
    const gate = deferred();
    gates.set(uri, gate);
    return gate.promise;
  };
  const a = loadMotionBank(refA, fetcher);
  const b = loadMotionBank(refB, fetcher);
  assert.equal(fetchCalls, 2, 'non-equivalent refs never share');

  gates.get(refB.uri).resolve(okResponse(textB));
  const bResult = await b;
  assert.equal(bResult.bank.marker, 'b');

  gates.get(refA.uri).resolve(okResponse(textA));
  const aResult = await a;
  assert.equal(aResult.bank.marker, 'a', 'late resolve lands on its own caller only');
  assert.equal(bResult.bank.marker, 'b', 'B result unchanged by the late A settlement');
});

test('R041: B settles first, then A rejects — error stays on A, retry succeeds (separate reject case)', async () => {
  const textA = bankText('a2');
  const textB = bankText('b2');
  const refA = pinnedRef('assets/ships/motions/r041-a2.motion.json', textA);
  const refB = pinnedRef('assets/ships/motions/r041-b2.motion.json', textB);
  const gates = new Map();
  let fetchCalls = 0;
  let failA = true;
  const fetcher = async (uri) => {
    fetchCalls++;
    if (uri === refA.uri && failA) throw new Error('r041 fetch exploded');
    const gate = deferred();
    gates.set(uri, gate);
    return gate.promise;
  };
  const a = loadMotionBank(refA, fetcher);
  const aFailure = assert.rejects(a, /r041 fetch exploded/, 'the old/late failure is visible on its own caller');
  const b = loadMotionBank(refB, fetcher);

  gates.get(refB.uri).resolve(okResponse(textB));
  const bResult = await b;
  assert.equal(bResult.bank.marker, 'b2');

  await aFailure;
  assert.equal(bResult.bank.marker, 'b2', 'A failure does not steal or mutate the settled B');

  failA = false;
  const retry = loadMotionBank(refA, fetcher);
  gates.get(refA.uri).resolve(okResponse(textA));
  const retryResult = await retry;
  assert.equal(retryResult.bank.marker, 'a2', 'retry after failure is not poisoned');
  assert.equal(fetchCalls, 3, 'A, B, retry — exactly the fetcher invocations made');
});

test('R041: a shared failure rejects both joiners once; the next call retries clean', async () => {
  const text = bankText('fail');
  const ref = pinnedRef('assets/ships/motions/r041-fail.motion.json', text);
  const gate = deferred();
  let fetchCalls = 0;
  let failing = true;
  const fetcher = () => {
    fetchCalls++;
    return failing ? gate.promise : Promise.resolve(okResponse(text));
  };
  const a = loadMotionBank(ref, fetcher);
  const b = loadMotionBank({ ...ref }, fetcher);
  assert.equal(fetchCalls, 1);

  const boom = new Error('r041 shared boom');
  gate.reject(boom);
  await assert.rejects(a, (error) => error === boom);
  await assert.rejects(b, (error) => error === boom, 'the joiner sees the one shared failure');

  failing = false;
  const retry = await loadMotionBank(ref, fetcher);
  assert.equal(retry.bank.marker, 'fail', 'retry succeeds; the dead entry was released at settlement');
  assert.equal(fetchCalls, 2);
});

test('R041: retry from settled continuation sees entry gone (creation-attached clear ordering)', async () => {
  const text = bankText('cont');
  const ref = pinnedRef('assets/ships/motions/r041-cont.motion.json', text);
  let fetchCalls = 0;
  const gate1 = deferred();
  const gate2 = deferred();
  const fetcher = () => {
    fetchCalls++;
    if (fetchCalls === 1) return gate1.promise;
    if (fetchCalls === 2) return gate2.promise;
    throw new Error(`unexpected fetch #${fetchCalls}`);
  };
  const first = loadMotionBank(ref, fetcher);
  const joiner = loadMotionBank({ ...ref }, fetcher);
  assert.equal(fetchCalls, 1);

  let second = null;
  let callsInsideContinuation = -1;
  const afterJoiner = joiner.then(() => {
    second = loadMotionBank(ref, fetcher);
    callsInsideContinuation = fetchCalls;
  });

  gate1.resolve(okResponse(text));
  await afterJoiner;
  assert.equal(callsInsideContinuation, 2, 'clear attached at creation precedes caller continuation');
  assert.ok(second, 'retry started synchronously inside the settled continuation');
  assert.notEqual(second, first, 'retry gets a fresh in-flight operation rather than the settled one');

  gate2.resolve(okResponse(text));
  const [r1, r2] = await Promise.all([first, second]);
  assert.notEqual(r1, r2, 'sequential retry returns a distinct verified wrapper');
  assert.equal(fetchCalls, 2);

  // Same guarantee on the rejection path: catch continuation sees entry gone and starts a fresh fetch.
  let failCalls = 0;
  const errGate = deferred();
  const recoverGate = deferred();
  const errFetcher = () => {
    failCalls++;
    return failCalls === 1 ? errGate.promise : recoverGate.promise;
  };
  const boom = new Error('r041 cont boom');
  const failCall = loadMotionBank(ref, errFetcher);
  let retryFromCatch = null;
  let callsInCatch = -1;
  const caught = failCall.then(
    () => assert.fail('expected rejection'),
    (error) => {
      assert.equal(error, boom);
      retryFromCatch = loadMotionBank(ref, errFetcher);
      callsInCatch = failCalls;
    },
  );
  errGate.reject(boom);
  await caught;
  assert.equal(callsInCatch, 2, 'clear precedes rejection continuation');
  recoverGate.resolve(okResponse(text));
  const recovered = await retryFromCatch;
  assert.equal(recovered.bank.marker, 'cont');
  assert.equal(failCalls, 2);
});

test('R041: unpinned and different-fetcher concurrent loads never share', async () => {
  // Unpinned ref: nothing proves two fetches return the same bytes — no sharing.
  const gates = [];
  let unpinnedCalls = 0;
  const unpinnedFetcher = () => {
    unpinnedCalls++;
    const gate = deferred();
    gates.push(gate);
    return gate.promise;
  };
  const loose = { uri: 'assets/ships/motions/r041-loose.motion.json' };
  const a = loadMotionBank(loose, unpinnedFetcher);
  const b = loadMotionBank(loose, unpinnedFetcher);
  assert.equal(unpinnedCalls, 2, 'unpinned concurrent loads each fetch');
  gates[0].resolve(okResponse(bankText('one')));
  gates[1].resolve(okResponse(bankText('two')));
  assert.equal((await a).bank.marker, 'one');
  assert.equal((await b).bank.marker, 'two', 'each unpinned caller gets its own fetch bytes');

  // Same pinned ref, different fetcher functions: identity is part of the key.
  const text = bankText('twofetch');
  const ref = pinnedRef('assets/ships/motions/r041-two.motion.json', text);
  const gate = deferred();
  let firstCalls = 0;
  let secondCalls = 0;
  const firstFetcher = () => { firstCalls++; return gate.promise; };
  const secondFetcher = async () => { secondCalls++; return okResponse(text); };
  const c = loadMotionBank(ref, firstFetcher);
  const d = loadMotionBank(ref, secondFetcher);
  const dResult = await d;
  assert.equal(dResult.bank.marker, 'twofetch');
  gate.resolve(okResponse(text));
  const cResult = await c;
  assert.equal(cResult.bank.marker, 'twofetch');
  assert.notEqual(cResult, dResult);
  assert.deepEqual(cResult.bank, dResult.bank);
  assert.equal(firstCalls, 1);
  assert.equal(secondCalls, 1);
});

test('R041: pin and protocol failures keep their exact errors and fetch counts', async () => {
  const text = bankText('pin');
  const bytes = encode(text);
  const cases = [
    {
      name: 'http',
      ref: pinnedRef('assets/ships/motions/r041-http.motion.json', text),
      fetcher: async () => ({ ok: false, status: 503 }),
      message: /motion bank fetch failed: HTTP 503/,
    },
    {
      name: 'bytes',
      ref: pinnedRef('assets/ships/motions/r041-bytes.motion.json', text, { bytes: bytes.byteLength + 1 }),
      fetcher: async () => okResponse(text),
      message: /byte length mismatch/,
    },
    {
      name: 'sha',
      ref: pinnedRef('assets/ships/motions/r041-sha.motion.json', text, { sha256: '0'.repeat(64) }),
      fetcher: async () => okResponse(text),
      message: /SHA-256 mismatch/,
    },
    {
      name: 'rig',
      ref: pinnedRef('assets/ships/motions/r041-rig.motion.json', text.replace('r041_rig', 'other_rig')),
      fetcher: async () => okResponse(text.replace('r041_rig', 'other_rig')),
      message: /rigId mismatch/,
    },
  ];
  for (const c of cases) {
    let calls = 0;
    const counting = (uri, options) => { calls++; return c.fetcher(uri, options); };
    await assert.rejects(loadMotionBank(c.ref, counting), c.message, c.name);
    assert.equal(calls, 1, `${c.name}: exactly one fetch`);
  }

  let optionsSeen = null;
  const okFetcher = async (uri, options) => { optionsSeen = options; return okResponse(text); };
  const loaded = await loadMotionBank(
    pinnedRef('assets/ships/motions/r041-ok.motion.json', text), okFetcher);
  assert.deepEqual(optionsSeen, { cache: 'no-cache' },
    'default fetcher options are unchanged (no signal key when none supplied)');
  assert.equal(loaded.bank.marker, 'pin');

  assert.equal(await loadMotionBank(null, okFetcher), null, 'null ref keeps the null result');
  await assert.rejects(loadMotionBank({}), /motion bank reference requires a uri/);
});
