import KEYS from '../storageKeys.json' with { type: 'json' };
import { AUTO_SLOTS } from '../saveSlots.js';
import { compareOccupiedSlotNewestFirst, isSaveSlotId } from '../saveSlotIdentity.js';
import { splitCrucible } from './playerProfile.js';
import { validSaveName } from './sfsCodec.js';

const MARKER = 'legacy-import-v1';
const POINTER = 'sf.savepointer.v1.';
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const bags = new Map([
  [KEYS.profileKey, 'settings'], [KEYS.achievementsKey, 'achievements'],
  [KEYS.crucibleMetaKey, 'crucible'], [KEYS.crucibleResumeKey, 'resume'],
]);

function parse(raw) {
  try { return JSON.parse(raw); } catch { return null; }
}

async function digest(bytes) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, n => n.toString(16).padStart(2, '0')).join('');
}

// Only published receipts count. The physical primary may belong to a rotation
// that crashed before publication. Never enumerate orphaned generations.
async function pointerRows(indexedDB, slot, raw) {
  const pointer = parse(raw);
  if (!pointer || !isSaveSlotId(slot)) return [];
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open('spaceface-save-blobs');
    open.onupgradeneeded = () => { open.transaction.abort(); resolve(null); };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => resolve(open.result);
  });
  if (!db) return [];
  try {
    const blobs = db.transaction('blobs', 'readonly').objectStore('blobs');
    const copies = await Promise.all(['primary', 'recovery', 'older'].map(name =>
      new Promise((resolve, reject) => {
        const read = blobs.get('sf.generation.v1.' + slot + '.' + name);
        read.onsuccess = () => resolve(read.result);
        read.onerror = () => reject(read.error);
      })));
    const rows = [];
    let previous = Infinity;
    for (const receipt of [pointer, pointer.recovery, pointer.older]) {
      if (receipt?.slot !== slot || !Number.isSafeInteger(receipt.generation)
        || receipt.generation < 1 || receipt.generation >= previous) continue;
      previous = receipt.generation;
      const bytes = copies.find(row => row?.generation === previous)?.buffer;
      if (!bytes || bytes.byteLength !== receipt.bytes || await digest(bytes) !== receipt.sha256) continue;
      rows.push([KEYS.savePrefix + slot, decoder.decode(bytes)]);
    }
    return rows;
  } finally { db.close(); }
}

async function browserRows(rows, storage, indexedDB) {
  let failure;
  for (let i = 0; i < storage?.length; ++i) {
    const key = storage.key(i);
    if (!key || key === KEYS.indexKey) continue;
    if (key.startsWith(POINTER)) {
      try { rows.push(...await pointerRows(indexedDB, key.slice(POINTER.length), storage.getItem(key))); }
      catch (error) { failure = error; }
    } else if (bags.has(key) || key.startsWith(KEYS.savePrefix) || key.startsWith(KEYS.recoveryPrefix)) {
      rows.push([key, storage.getItem(key)]);
    }
  }
  if (failure) throw failure;
}

// Never overwrite a live save. Deterministic names and create-only writes make
// both a restart partway through and two simultaneous first launches safe.
async function insert(handle, slot, kind, raw, savedAt, card = { name: slot }, campaignId = null) {
  const existing = await handle.read(slot);
  if (existing) return !campaignId || decoder.decode(existing.payload) === raw;
  try {
    await handle.write(slot, {
      kind, campaignId, schema: campaignId ? card.version : 1, gameVersion: 'legacy',
      savedAt, generation: 1, playtime: card.playtimeS ?? 0, card,
    }, encoder.encode(raw), null);
  } catch (error) {
    if (!error.message.endsWith('Save generation changed')) throw error;
    const winner = await handle.read(slot);
    if (!winner) throw error;
    return !campaignId || decoder.decode(winner.payload) === raw;
  }
  return true;
}

async function importBags(store, records) {
  const meta = records.get('crucible');
  if (meta) {
    // A newer explicit clear also retires a resume embedded in an older bag.
    const resume = meta.value.data.resume;
    if (resume && !records.has('resume')) records.set('resume', {
      value: { ...meta.value, data: resume }, savedAt: meta.savedAt,
    });
    delete meta.value.data.resume;
    const split = splitCrucible(JSON.stringify(meta.value));
    records.set('meta', { raw: split.meta, savedAt: meta.savedAt });
    meta.raw = split.crucible;
  }
  for (const [slot, { raw, value, savedAt }] of records) {
    if (slot === 'resume' && value.data == null) continue;
    const kind = slot === 'resume' || slot === 'meta' ? 'swarm' : 'profile';
    await insert(store[kind](), slot, kind, raw ?? JSON.stringify(value), savedAt);
  }
}

async function prepare(raw) {
  // The title's ordinary boot never imports the save system or content tables.
  const { decodeSaveEnvelopeText, restorePrepareSaveJson, SAVE_IMPORT_MAX_BYTES, saveImportByteLength }
    = await import('../saveWorker.js');
  if (saveImportByteLength(raw) > SAVE_IMPORT_MAX_BYTES) return { reason: 'import_too_large' };
  const decoded = await decodeSaveEnvelopeText(raw);
  if (!decoded.ok) return decoded;
  const prepared = restorePrepareSaveJson(decoded.text);
  if (!prepared.ok) return prepared;
  const { env } = prepared;
  const { slotCardFromEnvelopeData, runMigrations } = await import('../saveSystem.js');
  const { savedContentIssue } = await import('../saveContentCheck.js');
  const card = slotCardFromEnvelopeData(env.slot, env);
  if (!Number.isFinite(Date.parse(card.savedAt)) || card.playtimeS < 0) return { reason: 'bad_format' };
  // Migrate the parsed candidate for validation only. Keep the exact original
  // envelope and checksum for the ordinary restore path and player exports.
  if (!runMigrations(env.data, env.version)) return { reason: 'migration_failed' };
  const reason = savedContentIssue(env.data);
  if (reason) return { reason };
  const meta = env.data.meta;
  const identity = meta?.campaignId || env.campaignId || (Number.isSafeInteger(meta?.seed)
    ? [meta.seed, meta.createdAt || ''] : [env.savedAt, env.checksum]);
  const campaignId = 'legacy-' + (await digest(encoder.encode(JSON.stringify(identity)))).slice(0, 32);
  return { campaignId, card, text: decoded.text };
}

async function importFlights(store, rows, deleted, seen) {
  const flights = [];
  for (const [key, raw] of rows) {
    let prepared;
    try { prepared = await prepare(raw); }
    catch (error) {
      if (!(error instanceof RangeError)) throw error;
      prepared = { reason: 'bad_format' };
    }
    if (prepared.reason) {
      const id = await digest(encoder.encode(raw));
      await insert(store.quarantine(), id, 'quarantine', raw, 0, { key, reason: prepared.reason });
      continue;
    }
    const { campaignId, card, text } = prepared;
    const name = key === 'recovered' ? card.slot : key === KEYS.olderAutosaveKey ? 'auto'
      : key.slice(key.startsWith(KEYS.savePrefix) ? KEYS.savePrefix.length : KEYS.recoveryPrefix.length);
    if (key !== 'recovered' && Math.max(deleted.get(key) || 0, deleted.get(KEYS.savePrefix + name) || 0)
      >= Date.parse(card.savedAt)) continue;
    const hash = await digest(encoder.encode(text));
    const slot = validSaveName(name) && isSaveSlotId(name) ? name : 'slot-' + hash.slice(0, 16);
    const fingerprint = slot + ':' + hash;
    if (seen.has(fingerprint)) continue;
    seen.add(fingerprint);
    flights.push({ campaignId, slot, card, text, hash });
  }
  flights.sort((a, b) => compareOccupiedSlotNewestFirst(a.card, b.card));
  for (const { campaignId, slot, card, text, hash } of flights) {
    const candidates = slot === 'auto' ? AUTO_SLOTS : [slot];
    for (const target of [...candidates, 'earlier-' + hash.slice(0, 16)]) {
      if (await insert(store.campaign(campaignId), target, 'campaign', text,
        card.savedAt, { ...card, slot: target }, campaignId)) break;
    }
  }
}

export async function importOnce(store, browser = globalThis) {
  const profile = store.profile();
  const prior = await profile.read(MARKER);
  const marker = prior ? JSON.parse(decoder.decode(prior.payload)) : { sources: [], seen: [], deleted: [] };
  // Electron and loopback Chrome share the destination, but not browser storage.
  // A second origin can contribute a new flight, never a deleted mirror.
  const origin = browser.spacefaceShell ? 'electron' : browser.location?.origin || 'browser';
  const done = new Set(marker.sources);
  if (done.has('disk') && done.has(origin)) return;
  const rows = [];
  let failure;
  if (!done.has('disk')) {
    try { rows.push(...await store.legacy()); done.add('disk'); }
    catch (error) { failure = error; }
  }
  if (!done.has(origin)) {
    try {
      await browserRows(rows, browser.localStorage, browser.indexedDB);
      done.add(origin);
    } catch (error) { failure = error; }
  }
  const records = new Map(), deleted = new Map(marker.deleted), flights = [];
  const seen = new Set(marker.seen);
  for (const [key, raw] of rows) {
    if (!raw || key === KEYS.indexKey) continue;
    const field = bags.get(key);
    if (field) {
      const value = parse(raw);
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
      if (field === 'crucible' && (!value.data || typeof value.data !== 'object' || Array.isArray(value.data))) continue;
      const savedAt = Date.parse(value.updatedAt || value.savedAt) || 0;
      if (!records.has(field) || records.get(field).savedAt < savedAt) records.set(field, { value, savedAt });
    } else if (key.startsWith(KEYS.savePrefix + KEYS.tombstoneInfix)
        || key.startsWith(KEYS.recoveryPrefix + KEYS.tombstoneInfix)) {
      const target = key.replace(KEYS.tombstoneInfix, '');
      deleted.set(target, Math.max(deleted.get(target) || 0, Date.parse(parse(raw)?.deletedAt) || 0));
    } else flights.push([key, raw]);
  }
  await importFlights(store, flights, deleted, seen);
  if (seen.has('resume')) {
    records.delete('resume');
    const meta = records.get('crucible');
    if (meta) delete meta.value.data.resume;
  } else if (records.has('resume') || records.get('crucible')?.value.data.resume) seen.add('resume');
  await importBags(store, records);
  const receipt = JSON.stringify({ sources: [...done], seen: [...seen], deleted: [...deleted] });
  if (!prior || receipt !== decoder.decode(prior.payload)) {
    const generation = prior?.header.generation ?? null;
    await profile.write(MARKER, { kind: 'profile', campaignId: null, schema: 1, gameVersion: 'legacy',
      generation: (generation ?? 0) + 1, savedAt: 0, playtime: 0, card: { name: MARKER } },
    encoder.encode(receipt), generation);
  }
  if (failure) throw failure;
}
