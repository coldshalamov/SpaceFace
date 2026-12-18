import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { fnv1a } from '../src/save/checksum.js';
import { decodeSaveEnvelopeText, encodeSavePayload, encodeSavePayloadFinal,
  stringifySaveEnvelope } from '../src/save/saveWorker.js';
import { campaignIo } from '../src/save/store/saveIoWorker.js';
import { stampSlotCard } from '../src/save/slotCardFields.js';
import { slotCardFromEnvelopeData } from '../src/save/slotCard.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { campaignFlight, campaignStore } from './helpers/campaignStore.mjs';

test('old Adventure bytes survive the single-pass encoder and late slot labels', () => {
  const root = new URL('./fixtures/saves/', import.meta.url);
  const files = readdirSync(root).filter(name => /^(frozen-|ladder-|adventure-rig-|continue-.*-free).*\.json$/.test(name));
  for (const name of [...files, 'machine/v11-primary.json', 'machine/v14-primary.json']) {
    const { data, checksum: unused, ...descriptor } = JSON.parse(readFileSync(new URL(name, root), 'utf8'));
    const raw = JSON.stringify(data);
    const checksum = fnv1a(raw);
    const env = { ...descriptor, checksum, data };
    assert.deepEqual(encodeSavePayload({ descriptor, data }), { json: JSON.stringify(env), checksum }, name);
    env.label = 'Fée / 🚀 "quoted"';
    assert.equal(stringifySaveEnvelope(env, raw), JSON.stringify(env), name);
  }
});

test('both the worker and the manual writer serialize the payload once', async t => {
  const { save } = await campaignFlight(t);
  const { data, checksum, ...descriptor } = save.serialize('quick');
  const original = JSON.stringify({ ...descriptor, checksum, data });
  const stringify = JSON.stringify;
  const parse = JSON.parse;
  let visits = 0;
  let reparses = 0;
  let encoded;
  try {
    JSON.stringify = (value, ...args) => {
      if (value === data || value?.data === data) visits++;
      return stringify(value, ...args);
    };
    JSON.parse = (text, ...args) => {
      if (text === original) reparses++;
      return parse(text, ...args);
    };
    encoded = await encodeSavePayloadFinal({ descriptor, data });
    assert.equal(encoded.ok, true, encoded.reason);
    assert.equal(visits, 1);
    assert.equal(reparses, 0);
    const write = save._writeSnapshot.bind(save);
    let captured;
    save._writeSnapshot = (header, snapshot, options) => {
      captured = snapshot;
      return write(header, snapshot, options);
    };
    JSON.stringify = (value, ...args) => {
      if (captured && (value === captured || value?.data === captured)) visits++;
      return stringify(value, ...args);
    };
    assert.equal(await save.saveAsync('quick', { label: 'Outbound' }), true);
    assert.equal(visits, 2);
  } finally {
    JSON.stringify = stringify;
    JSON.parse = parse;
  }
  assert.equal((await decodeSaveEnvelopeText(encoded.json)).text, original);
});

// The campaignIo write lane (saveIoWorker.writeSnapshot) behind an isolated store: an
// autosave retry re-encodes this snapshot once per same-savedAt candidate plus once for
// the final write unless the prepared dataJson/checksum pair is shared per request.
const CAMPAIGN = 'sv01';
const SAVED_AT = '2026-12-18T00:00:00.000Z';
const LABEL = 'Fée / 🚀 "quoted"';
const THUMBNAIL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
const CARD_OPTIONS = { label: LABEL, thumbnail: THUMBNAIL };

function flightData(credits, note) {
  return {
    meta: { seed: 4242, playtimeS: 42, note },
    player: { credits, activeShipIndex: 0, ownedShips: [{ defId: 'ship_kestrel', fittings: [] }] },
    entities: { player: { type: 'ship', data: { defId: 'ship_kestrel' } } },
    world: { currentSectorId: 'sector_ceres_belt' },
  };
}

function descriptorFor(slot, savedAt = SAVED_AT) {
  return { fmt: 'spaceface-save', version: CURRENT_VERSION, savedAt, playtimeS: 42, slot,
    summary: { round: 1, build: 'ship_kestrel', credits: 1000, minutes: 0 } };
}

// Mirrors saveSystem._writeSnapshot: card projected from the envelope, label/thumbnail
// carried beside it as options for the worker to stamp.
function writeRequest(slot, data, { savedAt = SAVED_AT, options = CARD_OPTIONS } = {}) {
  const descriptor = descriptorFor(slot, savedAt);
  return { op: 'write', campaignId: CAMPAIGN, slot, descriptor, data,
    card: slotCardFromEnvelopeData(slot, { ...descriptor, data }), options };
}

// The previous encoder spelled out: stamp the descriptor, then whole-envelope
// JSON.stringify with checksum = fnv1a(JSON.stringify(data)) in property order.
function canonicalJson(slot, data, options, priorCard, savedAt = SAVED_AT) {
  const stamped = stampSlotCard(descriptorFor(slot, savedAt), options, priorCard);
  return JSON.stringify({ ...stamped, checksum: fnv1a(JSON.stringify(data)), data });
}

// Counts only serializations of the targeted data object (directly or as envelope.data);
// the spy is always restored, even when the write throws.
async function countedWrite(store, target, request) {
  const stringify = JSON.stringify;
  let visits = 0;
  try {
    JSON.stringify = (value, ...args) => {
      if (value === target || value?.data === target) visits++;
      return stringify(value, ...args);
    };
    return { result: await campaignIo(store, request), visits };
  } finally {
    JSON.stringify = stringify;
  }
}

async function storedPayload(handle, slot) {
  const entry = await handle.read(slot);
  assert.ok(entry, slot);
  return { header: entry.header, payload: entry.payload, text: new TextDecoder().decode(entry.payload) };
}

test('an identical autosave retry serializes once, inherits the card stamp and leaves the generation alone', async t => {
  const { store } = await campaignStore(t);
  const handle = store.campaign(CAMPAIGN);
  const data = flightData(1000, 'Café 🚀 — first flight');
  const seeded = await campaignIo(store, writeRequest('auto', data));
  assert.deepEqual({ ok: seeded.ok, slot: seeded.slot }, { ok: true, slot: 'auto' });
  const before = await storedPayload(handle, 'auto');
  assert.equal(before.header.generation, 1);
  assert.equal(before.text, canonicalJson('auto', data, CARD_OPTIONS, {}));

  // No label/thumbnail options: the retry envelope must inherit both from the prior
  // card to reproduce the stored bytes exactly.
  const { result, visits } = await countedWrite(store, data, writeRequest('auto', data, { options: {} }));
  assert.equal(result.ok, true, result.reason);
  assert.equal(result.slot, 'auto');
  assert.equal(result.bytes, before.payload.byteLength);
  assert.equal(visits, 1);
  const after = await storedPayload(handle, 'auto');
  assert.equal(after.header.generation, 1);
  assert.equal(after.text, before.text);
  assert.equal(await handle.readBackup('auto'), null);
  assert.deepEqual((await handle.list()).map(row => row.slot), ['auto']);
});

test('changed bytes at the same autosave stamp serialize once and rotate to the next auto slot', async t => {
  const { store } = await campaignStore(t);
  const handle = store.campaign(CAMPAIGN);
  const first = flightData(1000, 'Café 🚀 — first flight');
  const second = flightData(2500, 'Café 🚀 — second flight, ünïcodé');
  assert.equal((await campaignIo(store, writeRequest('auto', first))).slot, 'auto');

  const { result, visits } = await countedWrite(store, second, writeRequest('auto', second));
  assert.equal(result.ok, true, result.reason);
  assert.equal(result.slot, 'auto-2');
  assert.equal(visits, 1);
  const rotated = await storedPayload(handle, 'auto-2');
  assert.equal(rotated.header.generation, 1);
  assert.equal(rotated.text, canonicalJson('auto-2', second, CARD_OPTIONS, {}));
  const kept = await storedPayload(handle, 'auto');
  assert.equal(kept.header.generation, 1);
  assert.equal(kept.text, canonicalJson('auto', first, CARD_OPTIONS, {}));
});

test('every equal-stamp candidate and the final write share one serialization', async t => {
  const { store } = await campaignStore(t);
  const handle = store.campaign(CAMPAIGN);
  const first = flightData(1000, 'first flight');
  const second = flightData(2000, 'second 🚀 flight');
  const third = flightData(3000, 'third flight');
  assert.equal((await campaignIo(store, writeRequest('auto', first))).slot, 'auto');
  assert.equal((await campaignIo(store, writeRequest('auto', second))).slot, 'auto-2');

  // Matches the second candidate only: both comparisons render from one serialization
  // and neither slot rotates.
  const matched = await countedWrite(store, second, writeRequest('auto', second));
  assert.equal(matched.result.ok, true, matched.result.reason);
  assert.equal(matched.result.slot, 'auto-2');
  assert.equal(matched.visits, 1);
  const matchedStored = await storedPayload(handle, 'auto-2');
  assert.equal(matchedStored.header.generation, 1);
  assert.equal(matchedStored.text, canonicalJson('auto-2', second, CARD_OPTIONS, {}));
  assert.equal(await handle.readBackup('auto-2'), null);

  // Matches neither candidate: two comparisons plus the final write still serialize once.
  const rotated = await countedWrite(store, third, writeRequest('auto', third));
  assert.equal(rotated.result.ok, true, rotated.result.reason);
  assert.equal(rotated.result.slot, 'auto-3');
  assert.equal(rotated.visits, 1);
  const stored = await storedPayload(handle, 'auto-3');
  assert.equal(stored.header.generation, 1);
  assert.equal(stored.text, canonicalJson('auto-3', third, CARD_OPTIONS, {}));
  assert.equal((await storedPayload(handle, 'auto')).header.generation, 1);
  assert.equal((await storedPayload(handle, 'auto-2')).header.generation, 1);
});

test('an ordinary manual save serializes its data tree exactly once, including an inherited-stamp overwrite', async t => {
  const { store } = await campaignStore(t);
  const handle = store.campaign(CAMPAIGN);
  const first = flightData(1000, 'manual 🚀 flight');
  const created = await countedWrite(store, first, writeRequest('quick', first));
  assert.equal(created.result.ok, true, created.result.reason);
  assert.equal(created.result.slot, 'quick');
  assert.equal(created.visits, 1);
  const stored = await storedPayload(handle, 'quick');
  assert.equal(stored.header.generation, 1);
  assert.equal(stored.text, canonicalJson('quick', first, CARD_OPTIONS, {}));

  const second = flightData(4000, 'manual overwrite — ünïcodé');
  const overwritten = await countedWrite(store, second,
    writeRequest('quick', second, { savedAt: '2026-12-18T00:05:00.000Z', options: {} }));
  assert.equal(overwritten.result.ok, true, overwritten.result.reason);
  assert.equal(overwritten.visits, 1);
  const after = await storedPayload(handle, 'quick');
  assert.equal(after.header.generation, 2);
  assert.equal(after.text, canonicalJson('quick', second, {}, stored.header.card, '2026-12-18T00:05:00.000Z'));
  const backup = await handle.readBackup('quick');
  assert.equal(new TextDecoder().decode(backup.payload), stored.text);
});
