// FB-130 — a slot label and a bounded still live beside the envelope data.
// The checksum is the data's. Seed 4242 is the fixture's seed, not a score.
// W2-CANVAS-ENCODE — the Save click's still is one small capture: the live canvas draws once
// into a 160×90 2D canvas and encodes one small JPEG there. The old full-canvas PNG encode
// (capturePhotoPngAsync's toBlob on the live canvas) is gone from the Save path.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { fnv1a } from '../src/save/checksum.js';
import { slotCardFromEnvelopeData } from '../src/save/saveSystem.js';
import { SLOT_THUMB_MAX_BYTES, boundSlotThumbnail, captureSlotStill, stampSlotCard } from '../src/save/slotStill.js';

const SEED = 4242;

function envelope() {
  return {
    fmt: 'spaceface-save',
    version: 1,
    savedAt: '2026-10-08T12:00:00.000Z',
    playtimeS: 90,
    slot: '2',
    checksum: 'data-only',
    data: {
      player: { credits: SEED, ownedShips: [{ defId: 'ship_kestrel' }], activeShipIndex: 0 },
      world: { currentSectorId: 'sector_helios_prime' },
      meta: {},
    },
  };
}

test('FB-130 label and still sit outside the checksum, and an old envelope still loads', () => {
  const env = envelope();
  const checksum = env.checksum;
  const dataJson = JSON.stringify(env.data);
  const small = 'data:image/png;base64,' + 'aa'.repeat(40);
  stampSlotCard(env, { label: '  Helios night  ', thumbnail: small }, {});
  assert.equal(env.label, 'Helios night');
  assert.equal(env.thumbnail, small);
  assert.equal(env.checksum, checksum);
  assert.equal(JSON.stringify(env.data), dataJson);
  assert.equal(fnv1a(dataJson), fnv1a(JSON.stringify(env.data)));

  const card = slotCardFromEnvelopeData('2', env);
  assert.equal(card.label, 'Helios night');
  assert.equal(card.thumbnail, small);
  assert.equal(card.credits, SEED);

  const bare = slotCardFromEnvelopeData('2', envelope());
  assert.equal(bare.label, undefined);
  assert.equal(bare.thumbnail, undefined);
  assert.equal(bare.slot, '2');

  const next = envelope();
  stampSlotCard(next, {}, { label: 'Helios night', thumbnail: small });
  assert.equal(next.label, 'Helios night', 'an autosave with no new label keeps the name');
  stampSlotCard(next, { label: '' }, { label: 'Helios night' });
  assert.equal(next.label, undefined);

  const huge = 'data:image/png;base64,' + 'aa'.repeat(40000);
  assert.equal(boundSlotThumbnail(huge), undefined);
  const dropped = envelope();
  stampSlotCard(dropped, { thumbnail: huge }, { thumbnail: small });
  assert.equal(dropped.thumbnail, undefined, 'a new still that does not fit is omitted');
});

test('the Save click makes one small-canvas encode: 160×90, one JPEG, and no toBlob on the live canvas', () => {
  const smallJpeg = 'data:image/jpeg;base64,' + 'aa'.repeat(400); // ~300 bytes, well inside 24 KB
  const draws = [];
  let thumbToDataUrls = 0;
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement() {
        const state = { width: 0, height: 0 };
        return {
          set width(v) { state.width = v; }, get width() { return state.width; },
          set height(v) { state.height = v; }, get height() { return state.height; },
          getContext() {
            return { drawImage: (...args) => draws.push(args) };
          },
          toDataURL(type, quality) {
            thumbToDataUrls += 1;
            assert.equal(state.width, 160, 'the small canvas is 160 wide');
            assert.equal(state.height, 90, 'the small canvas is 90 tall');
            assert.equal(type, 'image/jpeg');
            assert.equal(quality, 0.7);
            return smallJpeg;
          },
        };
      },
    },
  });
  try {
    // The live canvas: a WebGL canvas with a toBlob the old Save path used. Nothing may call it.
    let liveToBlobs = 0;
    const liveCanvas = {
      width: 1832,
      height: 973,
      toBlob(done) { liveToBlobs += 1; done(new Blob([new Uint8Array(40_000)])); },
    };

    const shot = captureSlotStill(liveCanvas);
    assert.equal(shot, smallJpeg, 'the still is the small JPEG the thumb canvas encoded');
    assert.ok(shot.length <= SLOT_THUMB_MAX_BYTES, 'the still fits the slot budget');
    assert.deepEqual(draws, [[liveCanvas, 0, 0, 160, 90]], 'the live canvas drew exactly once, into the small canvas');
    assert.equal(thumbToDataUrls, 1, 'one encode');
    assert.equal(liveToBlobs, 0, 'no toBlob on the live canvas');

    // An encode over the budget means omit, and a host without a document omits too.
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { createElement() { return { width: 0, height: 0, getContext: () => ({ drawImage() {} }), toDataURL: () => 'data:image/jpeg;base64,' + 'aa'.repeat(40000) }; } },
    });
    assert.equal(captureSlotStill(liveCanvas), undefined, 'an oversized still is omitted, not stored');

    const noDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
    if (noDoc) delete globalThis.document;
    assert.equal(captureSlotStill(liveCanvas), undefined, 'no document means no still');
    assert.equal(captureSlotStill(null), undefined, 'no canvas means no still');
  } finally {
    if (saved) Object.defineProperty(globalThis, 'document', saved);
    else delete globalThis.document;
  }
});

test('the Save screen calls the small capture and no longer imports the full-canvas PNG path', () => {
  const saveLoad = readFileSync(fileURLToPath(new URL('../src/ui/screens/saveLoad.js', import.meta.url)), 'utf8');
  assert.match(saveLoad, /captureSlotStill\(canvas\)/, 'the Save click captures through captureSlotStill');
  assert.doesNotMatch(saveLoad, /capturePhotoPngAsync/, 'the full-canvas PNG capture left the Save screen');
  const pause = readFileSync(fileURLToPath(new URL('../src/ui/screens/pause.js', import.meta.url)), 'utf8');
  assert.match(pause, /capturePhotoPngAsync/, 'Photo Mode keeps its capture (pause.js)');
});
