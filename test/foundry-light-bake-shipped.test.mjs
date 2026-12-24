import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  bakeFoundryLight, buildFoundryLightBakeSpec, hashFoundryLightBakeSpec,
} from '../src/render/arenaSets/foundryLightBake.js';
import {
  FOUNDRY_LIGHT_BAKE_MANIFEST_URL, FOUNDRY_LIGHT_BAKE_URL,
  decodeShippedFoundryLightBake, isBakeResult, loadFoundryLightBake,
} from '../src/render/arenaSets/foundryLightBakeClient.js';

const MANIFEST_FILE = new URL('../assets/background/foundry-light-bake.json', import.meta.url);
const BIN_FILE = new URL('../assets/background/foundry-light-bake.bin', import.meta.url);
const manifest = JSON.parse(readFileSync(MANIFEST_FILE, 'utf8'));
const packed = new Uint8Array(readFileSync(BIN_FILE));
const spec = buildFoundryLightBakeSpec();
const key = hashFoundryLightBakeSpec(spec);

function swapGlobal(t, name, value) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, name);
  const original = globalThis[name];
  if (value === undefined) delete globalThis[name];
  else globalThis[name] = value;
  t.after(() => {
    if (had) globalThis[name] = original;
    else delete globalThis[name];
  });
}

function stubFetch(t, manifestBody, log = []) {
  swapGlobal(t, 'fetch', async url => {
    log.push(url);
    if (url === FOUNDRY_LIGHT_BAKE_MANIFEST_URL) return new Response(JSON.stringify(manifestBody));
    if (url === FOUNDRY_LIGHT_BAKE_URL) return new Response(packed);
    return new Response('', { status: 404 });
  });
  return log;
}

test('the shipped bake was made from the current hall', () => {
  assert.equal(manifest.key, key,
    'the Foundry hall changed but its shipped light bake did not; run npm run bake:foundry-light and commit '
    + 'assets/background/foundry-light-bake.bin and .json');
});

test('the shipped bytes decode to a valid bake of the current hall', async () => {
  const bake = await decodeShippedFoundryLightBake(manifest, packed, key, spec);
  assert.ok(bake, 'shipped bake did not decode');
  assert.ok(isBakeResult(bake, key, spec));
  assert.equal(bake.layers.byteLength, bake.width * bake.height * 4);
  assert.equal(bake.direction.byteLength, bake.directionWidth * bake.directionHeight * 4);
  assert.ok(bake.layers.some(value => value > 0), 'the hall bake carries no light');
  // Within one step per byte, so a rounding edge on another machine is not a failure; a changed
  // baker without a version bump is.
  const fresh = bakeFoundryLight(spec);
  const worst = (a, b) => a.reduce((most, value, index) => Math.max(most, Math.abs(value - b[index])), 0);
  assert.ok(worst(bake.layers, fresh.layers) <= 1 && worst(bake.direction, fresh.direction) <= 1,
    'the shipped bake no longer matches what the baker produces; run npm run bake:foundry-light');
});

test('a bake from a slightly different hall still lights this one and says so; it never leaves the hall unlit', async t => {
  const { loadFoundryLightBake: loadOnce } = await import('../src/render/arenaSets/foundryLightBakeClient.js?stale');
  const staleKey = 'foundry-light-v3:0000000000000000';
  const said = [];
  swapGlobal(t, 'Worker', undefined);
  t.mock.method(console, 'error', line => said.push(line));
  stubFetch(t, { ...manifest, key: staleKey });
  const bake = await loadOnce();
  assert.ok(isBakeResult(bake, staleKey, spec));
  assert.match(said.join(), /stale/);
});

test('a tampered or missing shipped bake is a visible load error, never a runtime bake', async t => {
  assert.equal(await decodeShippedFoundryLightBake({ ...manifest, key: `${key}x` }, packed, key, spec), null);
  stubFetch(t, { ...manifest, layersBytes: 4 });
  const workers = [];
  swapGlobal(t, 'Worker', class {
    constructor() { workers.push(this); }
  });
  await assert.rejects(loadFoundryLightBake(), /does not match its manifest/);
  assert.equal(workers.length, 0, 'no worker may bake in place of the shipped file');
  swapGlobal(t, 'fetch', async () => new Response('', { status: 404 }));
  await assert.rejects(loadFoundryLightBake(), /manifest failed/);
});

test('the default hall gets its light from the shipped file alone', async t => {
  swapGlobal(t, 'Worker', undefined);
  const log = stubFetch(t, manifest);
  const bake = await loadFoundryLightBake();
  assert.ok(bake, 'the shipped bake should load without a worker');
  assert.equal(bake.key, key);
  assert.ok(isBakeResult(bake, key, spec));
  assert.deepEqual(log, [FOUNDRY_LIGHT_BAKE_MANIFEST_URL, FOUNDRY_LIGHT_BAKE_URL]);
  assert.equal(await loadFoundryLightBake(), bake, 'a loaded bake is retained');
});
