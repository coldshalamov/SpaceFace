// TEXTURE-LATE-1: the map uploads start when the asset is decoded, not when its body is drawn.
//
// The owner saw a body drawn as raw metal before its maps landed ("reflective gold, then the
// textures blip in"). The draw-ready guard stops that draw, but a guard that also owns the
// upload stalls admission: an authored body held back at admission is never drawn, so the
// refused draw can never start its own upload. These fixtures pin the order of work that
// removes the stall — decode queues the maps, the lane drips a few per tick, a refusal only
// accelerates an exact texture that is already queued or still cold.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createResidencyManager } from '../src/render/residencyManager.js';
import {
  collectSourceTextures,
  collectTexturesAwaitingUpload,
  preuploadAuthoredTextures,
} from '../src/render/textureUploadLane.js';

function texture(name, props = {}) {
  return {
    isTexture: true,
    name,
    version: props.version ?? 1,
    image: props.image === undefined ? { width: 4, height: 4, complete: true } : props.image,
    mipmaps: props.mipmaps ?? [],
    isCompressedTexture: props.isCompressedTexture === true,
    isDataTexture: props.isDataTexture === true,
    ...props,
  };
}

function rendererWith(records = new Map()) {
  return {
    properties: {
      get(value) {
        if (!records.has(value)) records.set(value, {});
        return records.get(value);
      },
    },
    records,
  };
}

function uploaded(renderer, value) {
  const record = renderer.properties.get(value);
  record.__webglTexture = { id: 'gl' };
  record.__version = value.version;
  return value;
}

function blueprint(materials) {
  return { primitives: materials.map((material) => ({ material })) };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('a decoded blueprint names every map, once, across its primitives', () => {
  const shared = texture('shared');
  const normal = texture('normal');
  const other = texture('other');
  const source = blueprint([
    { isMaterial: true, map: shared, normalMap: normal },
    { isMaterial: true, roughnessMap: shared, emissiveMap: other },
  ]);
  assert.deepEqual(collectSourceTextures(source), [shared, normal, other]);
});

test('only maps whose pixels exist and whose GPU copy is missing are queued', () => {
  const renderer = rendererWith();
  const ready = uploaded(renderer, texture('ready'));
  const cold = texture('cold');
  const noImage = texture('no-image', { image: null });
  const decoding = texture('decoding', { image: { width: 4, height: 4, complete: false } });
  const dynamic = texture('dynamic', { isDataTexture: true, image: { data: new Uint8Array(4), width: 1, height: 1 } });
  // A canonical bank handle whose CPU mipmaps were released after another context uploaded it:
  // this renderer must refill it from the manifest, so it IS pre-warm work.
  const banked = texture('banked', { isCompressedTexture: true, mipmaps: [] });
  const pending = collectTexturesAwaitingUpload(renderer, blueprint([
    { isMaterial: true, map: ready, normalMap: cold, roughnessMap: noImage, aoMap: decoding, emissiveMap: dynamic, metalnessMap: banked },
  ]));
  assert.deepEqual(pending, [cold, banked], 'a decoded or refillable map is the pre-warm work');
});

test('pre-upload hands the pending maps to the residency lane', () => {
  const renderer = rendererWith();
  const cold = texture('cold');
  const queued = [];
  renderer.__sfResidencyManager = { preuploadTextures: (textures) => { queued.push(...textures); return textures.length; } };
  const added = preuploadAuthoredTextures(renderer, blueprint([{ isMaterial: true, map: cold }]));
  assert.equal(added, 1);
  assert.deepEqual(queued, [cold]);
  // A renderer without the lane is a no-op, never an error: the draw guard still owns it.
  assert.equal(preuploadAuthoredTextures({}, blueprint([{ isMaterial: true, map: cold }])), 0);
  // The probe's before capture runs the pre-fix path: no pre-warm at all.
  renderer.__sfTextureAdmission = 'report';
  assert.equal(preuploadAuthoredTextures(renderer, blueprint([{ isMaterial: true, map: texture('other') }])), 0);
});

test('the proactive lane drips a bounded batch per tick and never repeats a proven version', async () => {
  const calls = [];
  const manager = createResidencyManager({
    requestTextures: (textures, options) => { calls.push({ textures: [...textures], options }); return Promise.resolve(); },
  });
  const maps = [texture('a'), texture('b'), texture('c'), texture('d')];
  assert.equal(manager.preuploadTextures(maps), 4);
  assert.equal(manager.preuploadTextures(maps), 0, 'the same version is not queued twice');
  assert.equal(manager.drainTexturePreuploads(2), true);
  assert.deepEqual(calls[0].textures.map((m) => m.name), ['a', 'b']);
  assert.equal(calls[0].options.urgent, false, 'the drip never preempts geometry');
  assert.equal(manager.drainTexturePreuploads(2), false, 'one pass is in flight');
  await flush();
  assert.equal(manager.drainTexturePreuploads(2), true);
  assert.deepEqual(calls[1].textures.map((m) => m.name), ['c', 'd']);
  await flush();
  assert.equal(manager.drainTexturePreuploads(2), false, 'the queue is empty');
  const snapshot = manager.snapshot();
  assert.equal(snapshot.textureUploads, 4);
  assert.equal(snapshot.texturePreuploads, 4);
  assert.equal(snapshot.texturePreuploadPending, 0);
});

test('a refused draw accelerates its exact map on the urgent lane', async () => {
  const calls = [];
  const manager = createResidencyManager({
    requestTextures: (textures, options) => { calls.push({ textures: [...textures], options }); return Promise.resolve(); },
  });
  const map = texture('hull-base');
  manager.noteTextureFault({ name: 'Hull' }, { name: 'Material_Hull' }, { slot: 'map', texture: map, reason: 'not-uploaded' },
    { drawn: false, request: true });
  await flush();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].textures, [map]);
  assert.equal(calls[0].options.urgent, true, 'a draw is waiting on this map');
  const snapshot = manager.snapshot();
  assert.equal(snapshot.textureRefusedDraws, 1);
  assert.equal(snapshot.textureFaults[0].slot, 'map');
});

test('a map whose pixels never arrived is retried later, not deduped forever', async () => {
  const calls = [];
  const manager = createResidencyManager({
    requestTextures: (textures, options) => { calls.push({ textures: [...textures], options }); return Promise.resolve(); },
  });
  const stuck = texture('stuck', { image: null });
  manager.preuploadTextures([stuck]);
  assert.equal(manager.drainTexturePreuploads(1), true);
  await flush();
  assert.equal(manager.preuploadTextures([stuck]), 0, 'the backoff still holds the immediate retry');
  // A bumped version is new work at once (a replacement map, or a context restore).
  stuck.version += 1;
  assert.equal(manager.preuploadTextures([stuck]), 1);
});

test('a detached bank map is proven by the renderer stamp, not by its released mipmaps', async () => {
  const calls = [];
  const versions = new WeakMap();
  const manager = createResidencyManager({
    isTextureResident: (value) => versions.get(value) === value.version,
    requestTextures: (textures) => {
      calls.push([...textures]);
      for (const value of textures) versions.set(value, value.version);
      return Promise.resolve();
    },
  });
  // A canonical compressed texture with its CPU mipmaps released: no pixels in hand, but the
  // upload proves the GPU copy, and the lane must not keep re-queueing it every backoff.
  const banked = texture('banked', { isCompressedTexture: true, mipmaps: [] });
  manager.preuploadTextures([banked]);
  assert.equal(manager.drainTexturePreuploads(1), true);
  await flush();
  assert.equal(calls.length, 1);
  assert.equal(manager.preuploadTextures([banked]), 0, 'a resident copy of the current version is no work');
  banked.version += 1;
  versions.delete(banked);
  assert.equal(manager.preuploadTextures([banked]), 1, 'a re-versioned map is new work');
});

test('a map edited while queued uses one slot and only its latest version reaches the device', async () => {
  const calls = [];
  const manager = createResidencyManager({
    requestTextures: (maps, { urgent }) => { calls.push([urgent, ...maps.map(m => [m.name, m.version])]); },
  });
  const warm = texture('warm'), visible = texture('visible');
  const refuse = () => manager.noteTextureFault({}, {}, { texture: visible, reason: 'not-uploaded' });
  manager.preuploadTextures([warm, visible]);
  warm.version++;
  visible.version++;
  manager.preuploadTextures([warm, visible]);
  refuse();
  visible.version++;
  refuse();
  await flush();
  assert.equal(manager.drainTexturePreuploads(4), true);
  await flush();
  assert.deepEqual(calls, [[true, ['visible', 3]], [false, ['warm', 2]]]);
  assert.equal(manager.snapshot().textureUploads, 2);
});

test('an old pass can neither certify a replacement map nor back off its pending upload', async () => {
  for (const fail of [false, true]) {
    const map = texture('moved');
    const first = Promise.withResolvers();
    const versions = [];
    const manager = createResidencyManager({
      requestTextures: ([m]) => { versions.push(m.version); if (versions.length === 1) return first.promise; },
    });
    manager.preuploadTextures([map]);
    manager.drainTexturePreuploads();
    map.version++;
    if (fail) manager.preuploadTextures([map]);
    if (fail) first.reject(new Error('old image failed')); else first.resolve();
    await flush();
    if (!fail) assert.equal(manager.preuploadTextures([map]), 1, 'the replacement has no proof yet');
    assert.equal(manager.drainTexturePreuploads(), true, 'a stale error cannot lose the replacement');
    await flush();
    assert.deepEqual(versions, [1, 2]);
  }
});

test('a retired device drops the urgent microtask, warm backlog and late completion', async () => {
  const first = Promise.withResolvers();
  let uploads = 0, wakes = 0;
  const manager = createResidencyManager({
    requestTextures: () => { uploads++; return first.promise; },
    onTextureRequest: () => { wakes++; },
  });
  manager.preuploadTextures([texture('started'), texture('queued')]);
  manager.drainTexturePreuploads(1);
  manager.noteTextureFault({}, {}, { texture: texture('urgent'), reason: 'not-uploaded' });
  manager.dispose();
  const wakesAtLoss = wakes;
  first.resolve();
  await flush();
  assert.equal(uploads, 1, 'only the submission that began before disposal may run');
  assert.equal(wakes, wakesAtLoss);
  assert.equal(manager.snapshot().textureUploads, 0);
  assert.equal(manager.snapshot().texturePreuploadPending, 0);
  assert.equal(manager.hasTexturePreuploads(), false);
});

test('another uploader can satisfy a queued map and eviction makes the same version eligible again', async () => {
  const map = texture('shared');
  let resident = false, uploads = 0;
  const manager = createResidencyManager({
    isTextureResident: () => resident,
    requestTextures: () => { resident = true; uploads++; },
  });
  manager.preuploadTextures([map]);
  resident = true;
  assert.equal(manager.drainTexturePreuploads(), false, 'no device work remains after a shared warm');
  for (let i = 0; i < 2; i++) {
    resident = false;
    assert.equal(manager.preuploadTextures([map]), 1);
    assert.equal(manager.drainTexturePreuploads(), true);
    await flush();
    assert.equal(manager.preuploadTextures([map]), 0);
  }
  assert.equal(uploads, 2, 'one upload per eviction');
});

test('a synchronous upload error releases the lane and retries after the ordinary backoff', async () => {
  const map = texture('retry');
  let now = 0, attempts = 0;
  const manager = createResidencyManager({
    now: () => now,
    requestTextures: () => { if (++attempts === 1) throw new Error('renderer unavailable'); },
  });
  manager.preuploadTextures([map]);
  manager.drainTexturePreuploads();
  await flush();
  assert.equal(manager.preuploadTextures([map]), 0);
  now += 401;
  assert.equal(manager.preuploadTextures([map]), 1);
  assert.equal(manager.drainTexturePreuploads(), true);
  await flush();
  assert.equal(attempts, 2);
});
