import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {decodeGlbBuffer} from '../src/render/renderPackageLoader.js';

// R043 census pin for src/render/characters/ruckusModel.js (derived by scan):
// async continuations are fetchRuckusGlb (await fetch / await arrayBuffer), the
// Promise.all decode fan-out in warmRuckusModel, the setTimeout(0) template slice
// yield, the warm memo settlement tap, and the cold-root authoredUpgradePromise
// then/catch in buildRuckusVisual. The owner holds no event-bus subscription, no
// addEventListener and no .on() handler: the sole timer is the one-shot yield.
test('R043 census pin: warm owner has no event subscriptions to stale-proof', async () => {
  const src = await readFile(new URL('../src/render/characters/ruckusModel.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /addEventListener|removeEventListener|subscribe\(/, 'no subscriptions exist in this owner');
  assert.equal((src.match(/setTimeout\(/g) || []).length, 1, 'the only timer is the one-shot cooperative yield');
});

// Exact release counts for a failed warm's successful siblings, measured through
// the same decode path production uses (decodeGlbBuffer), as unique geometries
// and materials across body0/body1/body2 (the core sibling is the failing one).
async function expectedSiblingReleases(files = ['ruckus-lod0.glb', 'ruckus-lod1.glb', 'ruckus-lod2.glb']) {
  const geometries = new Set(), materials = new Set();
  for (const file of files) {
    const bytes = await readFile(new URL('../assets/characters/ruckus/' + file, import.meta.url));
    const gltf = await decodeGlbBuffer(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    gltf.scene.traverse((o) => {
      if (o.geometry) geometries.add(o.geometry);
      if (o.material) for (const m of (Array.isArray(o.material) ? o.material : [o.material])) materials.add(m);
    });
  }
  return {geo: geometries.size, mat: materials.size};
}

test('R043 superseded warms settle once, release decodes, and never steal the successor', async () => {
  const expected = await expectedSiblingReleases();
  assert.ok(expected.geo > 0 && expected.mat > 0, 'sibling decodes carry releasable geometry/material');
  const expectedAll = await expectedSiblingReleases(['ruckus-lod0.glb', 'ruckus-lod1.glb', 'ruckus-lod2.glb', 'pressure-core.glb']);
  assert.ok(expectedAll.geo > expected.geo && expectedAll.mat > expected.mat, 'core decode adds releasable geometry/material to the four-file union');
  const code = `
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as THREE from 'three';
globalThis.window = {};
globalThis.document = {baseURI: 'http://127.0.0.1:8123/index.html'};
const nativeSetTimeout = globalThis.setTimeout.bind(globalThis);
const tick = () => new Promise((resolve) => nativeSetTimeout(resolve, 0));
const files = ['ruckus-lod0.glb', 'ruckus-lod1.glb', 'ruckus-lod2.glb', 'pressure-core.glb'];
const bytesByFile = {};
for (const f of files) bytesByFile[f] = await readFile(new URL('./assets/characters/ruckus/' + f, import.meta.url));
function okResponse(file) {
  const b = bytesByFile[file];
  return {ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)};
}
function fileOf(url) { return decodeURIComponent(new URL(url).pathname.split('/').at(-1)); }
let fetches = 0;
let handler = null;
globalThis.fetch = (url, opts) => { fetches += 1; return handler(url, opts); };
function deferring(list) {
  return (url, opts) => new Promise((resolve, reject) => { list.push({file: fileOf(url), resolve, reject, signal: opts && opts.signal}); });
}
function immediate(url) { return Promise.resolve(okResponse(fileOf(url))); }
const ruckusModule = await import('./src/systems/ruckus.js');
const ruckusEntitySpec = ruckusModule.ruckusEntitySpec;
let geoDisposed = 0;
let matDisposed = 0;
const origGeoDispose = THREE.BufferGeometry.prototype.dispose;
THREE.BufferGeometry.prototype.dispose = function () { geoDisposed += 1; return origGeoDispose.call(this); };
const origMatDispose = THREE.Material.prototype.dispose;
THREE.Material.prototype.dispose = function () { matDisposed += 1; return origMatDispose.call(this); };

// S1: A superseded by clear, B settles first, then A RESOLVES late.
const m1 = await import('./src/render/characters/ruckusModel.js?r043-s1');
const aCalls = [];
handler = deferring(aCalls);
fetches = 0;
const warmA = m1.warmRuckusModel();
assert.strictEqual(m1.warmRuckusModel(), warmA, 'one in-flight warm per equivalent request');
await tick();
assert.equal(aCalls.length, 4, 'A starts one fetch per GLB');
m1.clearRuckusModelCache();
assert.ok(aCalls.every((c) => c.signal && c.signal.aborted), 'clear aborts A at ownership transfer');
handler = immediate;
const warmB = m1.warmRuckusModel();
assert.notStrictEqual(warmB, warmA, 'successor is a new operation');
await warmB;
assert.equal(fetches, 8, 'B fetches its own four');
const rootAfterB = m1.buildRuckusVisual(ruckusEntitySpec());
assert.equal(rootAfterB.userData.authoredAssetState, 'authored');
m1.disposeRuckusVisual(rootAfterB);
for (const c of aCalls) c.resolve(okResponse(c.file));
await warmA;
assert.strictEqual(m1.warmRuckusModel(), warmB, 'late A success does not replace successor memo');
assert.equal(fetches, 8, 'late A settlement starts no new fetches');
const rootAgain = m1.buildRuckusVisual(ruckusEntitySpec());
assert.equal(rootAgain.userData.authoredAssetState, 'authored');
m1.disposeRuckusVisual(rootAgain);
m1.clearRuckusModelCache();

// S2: A superseded by clear, B settles first, then A REJECTS late; a cold root
// attached to A settles with successor B instead of the late failure.
const m2 = await import('./src/render/characters/ruckusModel.js?r043-s2');
const aCalls2 = [];
handler = deferring(aCalls2);
fetches = 0;
const warmA2 = m2.warmRuckusModel();
const coldRoot = m2.buildRuckusVisual(Object.assign(ruckusEntitySpec(), {occupantGeneration: 3}));
assert.equal(coldRoot.userData.authoredAssetState, 'loading');
const coldPromise = coldRoot.userData.authoredUpgradePromise;
await tick();
assert.equal(aCalls2.length, 4);
m2.clearRuckusModelCache();
handler = immediate;
const warmB2 = m2.warmRuckusModel();
await warmB2;
assert.equal(fetches, 8);
for (const c of aCalls2) c.reject(new Error('late A failure ' + c.file));
await warmA2;
assert.strictEqual(m2.warmRuckusModel(), warmB2, 'late A failure must not steal successor memo');
assert.equal(await coldPromise, true, 'cold root attached to A settles with successor B');
assert.equal(coldRoot.userData.authoredAssetState, 'authored');
assert.ok(coldRoot.children.length > 0);
assert.equal(coldRoot.userData.authoredUpgradePromise, undefined, 'settled root releases retained upgrade promise');
m2.disposeRuckusVisual(coldRoot);
m2.clearRuckusModelCache();
assert.equal(fetches, 8);

// S3: A superseded with NO successor, then A resolves late: visibly rejected,
// cleared cache stays cleared, and the next root warms exactly one fresh round.
const m3 = await import('./src/render/characters/ruckusModel.js?r043-s3');
const aCalls3 = [];
handler = deferring(aCalls3);
fetches = 0;
const warmA3 = m3.warmRuckusModel();
await tick();
assert.equal(aCalls3.length, 4);
m3.clearRuckusModelCache();
for (const c of aCalls3) c.resolve(okResponse(c.file));
await assert.rejects(warmA3, /superseded by cache clear/, 'superseded warm without successor rejects visibly');
assert.equal(fetches, 4, 'late A success starts no successor by itself');
handler = immediate;
const root3 = m3.buildRuckusVisual(ruckusEntitySpec());
assert.equal(root3.userData.authoredAssetState, 'loading', 'cleared cache is not resurrected by late A');
assert.equal(await root3.userData.authoredUpgradePromise, true);
assert.equal(root3.userData.authoredAssetState, 'authored');
assert.equal(root3.userData.authoredUpgradePromise, undefined, 'settled root releases retained upgrade promise');
assert.equal(fetches, 8, 'fresh warm fetches exactly four more');
m3.disposeRuckusVisual(root3);
m3.clearRuckusModelCache();

// S4: genuine fetch failure stays visible, successful siblings decoded after
// the failure are released exactly once, and retry refetches the full set.
const m4 = await import('./src/render/characters/ruckusModel.js?r043-s4');
handler = (url) => {
  const f = fileOf(url);
  if (f === 'pressure-core.glb') return Promise.resolve({ok: false, status: 503, arrayBuffer: async () => new ArrayBuffer(0)});
  return Promise.resolve(okResponse(f));
};
fetches = 0;
const geoBase = geoDisposed;
const matBase = matDisposed;
const failedWarm = m4.warmRuckusModel();
assert.strictEqual(m4.warmRuckusModel(), failedWarm);
await assert.rejects(failedWarm, /RU-7 asset fetch failed \\(503\\)/, 'original fetch error stays visible');
const expectedGeo = Number(process.env.R043_EXPECTED_GEO);
const expectedMat = Number(process.env.R043_EXPECTED_MAT);
for (let i = 0; i < 1000 && (geoDisposed - geoBase < expectedGeo || matDisposed - matBase < expectedMat); i += 1) await tick();
assert.equal(geoDisposed - geoBase, expectedGeo, 'sibling geometries released exactly once');
assert.equal(matDisposed - matBase, expectedMat, 'sibling materials released exactly once');
assert.equal(fetches, 4);
handler = immediate;
const retry = m4.warmRuckusModel();
assert.notStrictEqual(retry, failedWarm, 'failed warm identity-clears its memo');
assert.strictEqual(m4.warmRuckusModel(), retry);
await retry;
assert.equal(fetches, 8, 'retry refetches the complete four-asset set');
const root4 = m4.buildRuckusVisual(ruckusEntitySpec());
assert.equal(root4.userData.authoredAssetState, 'authored');
m4.disposeRuckusVisual(root4);
m4.clearRuckusModelCache();

// S5: three cold roots share one warm round; release/dispose (twice each)
// supersede their own roots only, and settlement releases retained promises.
const m5 = await import('./src/render/characters/ruckusModel.js?r043-s5');
const calls5 = [];
handler = deferring(calls5);
fetches = 0;
const liveRoot = m5.buildRuckusVisual(Object.assign(ruckusEntitySpec(), {occupantGeneration: 3}));
const retiredRoot = m5.buildRuckusVisual(Object.assign(ruckusEntitySpec('memorial'), {occupantGeneration: 4}));
const disposedRoot = m5.buildRuckusVisual(Object.assign(ruckusEntitySpec('memorial'), {occupantGeneration: 5}));
for (const r of [liveRoot, retiredRoot, disposedRoot]) assert.equal(r.userData.authoredAssetState, 'loading');
await tick();
assert.equal(calls5.length, 4, 'cold roots share one warm round');
assert.equal(fetches, 4);
const upgradeResults = [liveRoot, retiredRoot, disposedRoot].map((r) => r.userData.authoredUpgradePromise);
retiredRoot.userData.releaseAuthoredAssetResidency();
retiredRoot.userData.releaseAuthoredAssetResidency();
m5.disposeRuckusVisual(disposedRoot);
m5.disposeRuckusVisual(disposedRoot);
for (const c of calls5) c.resolve(okResponse(c.file));
assert.deepEqual(await Promise.all(upgradeResults), [true, false, false]);
assert.equal(liveRoot.userData.authoredAssetState, 'authored');
assert.equal(retiredRoot.userData.authoredAssetState, 'cancelled-before-load');
assert.equal(disposedRoot.userData.authoredAssetState, 'cancelled-before-load');
assert.ok(liveRoot.children.length > 0);
assert.equal(retiredRoot.children.length, 0, 'retired root receives no populate from the settled warm');
assert.equal(disposedRoot.children.length, 0, 'disposed root receives no populate from the settled warm');
for (const r of [liveRoot, retiredRoot, disposedRoot]) assert.equal(r.userData.authoredUpgradePromise, undefined, 'settled roots release retained upgrade promise');
assert.equal(fetches, 4);
m5.disposeRuckusVisual(liveRoot);
m5.clearRuckusModelCache();

// S6: supersede DURING the template-build phase (round-2 finding). A monotonic fake clock
// (+5ms per now() call, always crossing the 4ms slice bound) plus a held slice timer parks
// warm A after body0 is templated but before body1 stamps: templates={body0} and
// parsedDocs={body0,body1,body2,core}. clear() must release that deduped union exactly once
// (built body0 is in both maps under one scene object), A's settle must release nothing
// further, and successor B — parked at its own body1 slice with its body1 iterator pending
// when A settles — must survive untouched and complete.
const m6 = await import('./src/render/characters/ruckusModel.js?r043-s6');
handler = immediate;
const heldSlices = [];
const realPerformanceNow = globalThis.performance.now;
let fakeNow = 1000;
globalThis.performance.now = () => { fakeNow += 5; return fakeNow; };
globalThis.setTimeout = (cb, delay, ...args) => {
  // Hold only warmRuckusModel template-slice timers. Decode uses pacedSlice
  // armWake delay-0 timers whose stack also mentions ruckusModel.
  const stack = String(new Error().stack || '');
  if (delay === 0 && typeof cb === 'function' && stack.includes('ruckusModel.js') && !stack.includes('pacedSlice')) { heldSlices.push(cb); return heldSlices.length; }
  return nativeSetTimeout(cb, delay, ...args);
};
async function waitForSlices(count) {
  for (let i = 0; i < 1000 && heldSlices.length < count; i += 1) await tick();
  assert.equal(heldSlices.length, count, 'expected slice gate ' + count + ' held, got ' + heldSlices.length);
}
const expectedAllGeo = Number(process.env.R043_EXPECTED_ALL_GEO);
const expectedAllMat = Number(process.env.R043_EXPECTED_ALL_MAT);
assert.ok(expectedAllGeo > 0 && expectedAllMat > 0, 'four-file union counts supplied');
fetches = 0;
const geoBase6 = geoDisposed;
const matBase6 = matDisposed;
const warmA6 = m6.warmRuckusModel();
await waitForSlices(1);
heldSlices[0]();
await waitForSlices(2);
assert.strictEqual(m6.warmRuckusModel(), warmA6, 'A still in flight at its body1 template slice');
assert.equal(fetches, 4, 'A fetched its four before the template phase');
m6.clearRuckusModelCache();
assert.equal(geoDisposed - geoBase6, expectedAllGeo, 'template-phase clear releases built+unbuilt geometries exactly once');
assert.equal(matDisposed - matBase6, expectedAllMat, 'template-phase clear releases built+unbuilt materials exactly once');
fetches = 0;
const warmB6 = m6.warmRuckusModel();
assert.notStrictEqual(warmB6, warmA6, 'successor is a new operation');
await waitForSlices(3);
heldSlices[2]();
await waitForSlices(4);
heldSlices[1]();
await tick(); await tick(); await tick();
assert.equal(geoDisposed - geoBase6, expectedAllGeo, 'A settle releases nothing further: no double-release of built body0');
assert.equal(matDisposed - matBase6, expectedAllMat, 'A settle releases no further materials');
assert.strictEqual(m6.warmRuckusModel(), warmB6, 'A settle does not steal successor memo');
assert.equal(fetches, 4, 'B fetched its own four and A settle fetched nothing');
let bSettled6 = false;
warmB6.then(() => { bSettled6 = true; }, () => { bSettled6 = true; });
let gateCursor6 = 3;
for (let i = 0; i < 200 && !bSettled6; i += 1) {
  while (gateCursor6 < heldSlices.length) { const gate = heldSlices[gateCursor6]; gateCursor6 += 1; gate(); }
  await tick();
}
assert.ok(bSettled6, 'successor B completes after A settle: its pending body1 iterator survived');
await warmB6;
await warmA6;
assert.equal(heldSlices.length, 6, 'one held slice per key per warm: A body0/body1 plus B four keys');
assert.strictEqual(m6.warmRuckusModel(), warmB6, 'settled A does not replace successor memo');
const root6 = m6.buildRuckusVisual(ruckusEntitySpec());
assert.equal(root6.userData.authoredAssetState, 'authored', 'successor B templates intact after A settle');
m6.disposeRuckusVisual(root6);
assert.equal(fetches, 4, 'authored root starts no new fetches');
globalThis.performance.now = realPerformanceNow;
globalThis.setTimeout = nativeSetTimeout;
const geoBeforeFinalClear6 = geoDisposed;
const matBeforeFinalClear6 = matDisposed;
m6.clearRuckusModelCache();
assert.equal(geoDisposed - geoBeforeFinalClear6, expectedAllGeo, 'B built template geometries disposed exactly once by their own clear');
assert.equal(matDisposed - matBeforeFinalClear6, expectedAllMat, 'B template materials disposed exactly once by their own clear');
console.log('R043 child trials passed');
`;
  execFileSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    timeout: 30000,
    stdio: 'pipe',
    env: {...process.env, R043_EXPECTED_GEO: String(expected.geo), R043_EXPECTED_MAT: String(expected.mat), R043_EXPECTED_ALL_GEO: String(expectedAll.geo), R043_EXPECTED_ALL_MAT: String(expectedAll.mat)},
  });
});
