// Adventure operations execute on the page's one writer. A single request may
// inspect several headers, but only a campaign handle ever touches a body.
import { CREDITS } from '../../data/credits.js';
import { CURRENT_VERSION } from '../../data/saveVersion.js';
import { AUTO_SLOTS, listCampaignSlots, notifyCampaignChange, slotAddress } from '../saveSlots.js';
import { adventureSaveIssue, compareOccupiedSlotNewestFirst } from '../saveSlotIdentity.js';
import { stampSlotCard } from '../slotCardFields.js';
import { cardDataFromEnvelope, encodePreparedSavePayload, prepareSaveData, preparedEnvelopeParts,
  preflightSaveImport, readSaveVersion, restorePrepareSaveJson, SAVE_WRITE_MAX_BYTES } from '../saveWorker.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

async function writeSnapshot(handle, campaignId, { descriptor, data, card, options }) {
  const issue = adventureSaveIssue({ ...descriptor, data });
  if (issue) return { ok: false, reason: issue };
  const bound = preflightSaveImport({ ...descriptor, data });
  if (!bound.ok) return bound;
  // Per-request only, computed on first use: one serialization of this snapshot serves
  // every same-savedAt retry comparison below and the final write, so a damaged or
  // newer-version refusal before the final encode still costs no serialization.
  let prepared;
  const preparedData = () => (prepared ??= prepareSaveData(data));
  // One UTF-8 encode of the dataJson serves every candidate comparison and
  // the final assembly. The envelope is prefix + dataJson + suffix by
  // construction (preparedEnvelopeParts), so equality against a stored
  // payload is three segment compares — no per-candidate decode of the prior
  // payload and no re-joined envelope string. The final payload assembles
  // from the same segments, byte-identical to encoding the joined string:
  // the boundaries sit on ASCII, so UTF-8 segment concatenation holds.
  let dataBytes;
  const dataJsonBytes = () => (dataBytes ??= encoder.encode(preparedData().dataJson));
  function envelopeBytes(envelope) {
    if (typeof preparedData().dataJson !== 'string')
      return encoder.encode(encodePreparedSavePayload(envelope, preparedData()).json);
    const { prefix, suffix } = preparedEnvelopeParts(envelope, preparedData());
    const prefixBytes = encoder.encode(prefix);
    const suffixBytes = encoder.encode(suffix);
    const body = dataJsonBytes();
    const bytes = new Uint8Array(prefixBytes.length + body.length + suffixBytes.length);
    bytes.set(prefixBytes, 0);
    bytes.set(body, prefixBytes.length);
    bytes.set(suffixBytes, prefixBytes.length + body.length);
    return bytes;
  }
  function matchesStored(stored, envelope) {
    if (typeof preparedData().dataJson !== 'string')
      return decoder.decode(stored) === encodePreparedSavePayload(envelope, preparedData()).json;
    const { prefix, suffix } = preparedEnvelopeParts(envelope, preparedData());
    const prefixBytes = encoder.encode(prefix);
    const suffixBytes = encoder.encode(suffix);
    const body = dataJsonBytes();
    if (stored.byteLength !== prefixBytes.length + body.length + suffixBytes.length) return false;
    let offset = 0;
    for (const segment of [prefixBytes, body, suffixBytes]) {
      for (let i = 0; i < segment.length; i++) {
        if (stored[offset + i] !== segment[i]) return false;
      }
      offset += segment.length;
    }
    return true;
  }
  const rows = await handle.list();
  let slot = descriptor.slot;
  if (slot === 'auto') {
    const autos = rows.filter(row => AUTO_SLOTS.includes(row.slot));
    // The previous worker may have died after the disk commit but before
    // its receipt. Only identical bytes can satisfy a retry without rotating.
    for (const row of autos) {
      if (row.damaged || row.recovery || row.header.savedAt !== descriptor.savedAt) continue;
      const prior = await handle.read(row.slot);
      const envelope = stampSlotCard({ ...descriptor, slot: row.slot }, options, row.header.card);
      if (prior && !prior.recovery && matchesStored(prior.payload, envelope))
        return { ok: true, slot: row.slot, bytes: prior.payload.byteLength };
    }
    const available = AUTO_SLOTS.find(name => !autos.some(row => row.slot === name));
    // Keep damaged files for export and never displace a newer build's save.
    const writable = autos.filter(row => !row.damaged && row.header.schema <= CURRENT_VERSION)
      .map(({ slot, header }) => ({ slot, savedAt: header.savedAt, playtimeS: header.playtime, timer: header.card.timer }))
      .sort(compareOccupiedSlotNewestFirst);
    slot = available || ((options?.timer && writable.findLast(row => row.timer)) || writable.at(-1))?.slot;
    if (!slot) return { ok: false, reason: autos.some(row => row.damaged) ? 'damaged' : 'newer_version' };
  } else if (AUTO_SLOTS.includes(slot)) throw new Error('Reserved autosave slot');
  const previous = rows.find(row => row.slot === slot);
  const prior = previous?.header;
  if (previous?.damaged) return { ok: false, reason: 'damaged' };
  if (prior?.schema > CURRENT_VERSION) return { ok: false, reason: 'newer_version', hadPrevious: true };
  const envelope = stampSlotCard({ ...descriptor, slot }, options, prior?.card);
  const payload = envelopeBytes(envelope);
  if (payload.length > SAVE_WRITE_MAX_BYTES) return { ok: false, reason: 'save_size_limit' };
  const header = {
    kind: 'campaign', campaignId, schema: descriptor.version, gameVersion: CREDITS.version,
    savedAt: descriptor.savedAt, playtime: descriptor.playtimeS, generation: (prior?.generation ?? 0) + 1,
    card: { ...card, slot, label: envelope.label, thumbnail: envelope.thumbnail,
      ...(options?.timer ? { timer: true } : {}) },
  };
  try {
    await handle.write(slot, header, payload, prior?.generation ?? null);
  } catch (error) {
    // The file host checks the staged bytes before replacing the incumbent.
    // Only that refusal proves an earlier generation was left in place.
    if (/(?:Invalid SFS (?:size|prefix)|SFS checksum mismatch|Truncated SFS payload)$/.test(error.message)) {
      return { ok: false, reason: 'write_verify_failed', hadPrevious: !!prior };
    }
    throw error;
  }
  return { ok: true, slot, bytes: payload.length, backupSavedAt: prior?.savedAt };
}

export async function campaignIo(store, request) {
  const { op, campaignId, slot } = request;
  if (op === 'list') return listCampaignSlots(store, campaignId);
  // Mutations in this realm fire the existing campaign-change invalidation
  // on every attempt, not only on success: a failed promotion, a rejected
  // write after its commit landed, or an erase that dies halfway can all
  // leave new bytes behind, and the page receipt that bumps the page
  // realm's generation never reaches this realm's in-flight list pass.
  if (op === 'erase') {
    try {
      for (const id of await store.campaignIds()) {
        const handle = store.campaign(id);
        for (const row of await handle.list()) await handle.delete(row.slot);
      }
      return true;
    } finally { notifyCampaignChange(); }
  }
  const handle = store.campaign(campaignId);
  if (op === 'write') {
    if (slotAddress(slot, campaignId).campaignId !== campaignId || slot !== request.descriptor.slot)
      throw new Error('Invalid campaign slot');
    try { return await writeSnapshot(handle, campaignId, request); }
    finally { notifyCampaignChange(); }
  }
  if (op === 'delete') {
    try { await handle.delete(slot); return true; }
    finally { notifyCampaignChange(); }
  }
  if (op === 'raw') return handle.raw(slot);
  if (!['read', 'export', 'preview'].includes(op)) throw new Error('Invalid campaign operation');
  const entry = await (request.backup ? handle.readBackup(slot) : handle.read(slot));
  if (!entry) return { ok: false, reason: request.backup ? 'no_backup' : 'no_save' };
  const versionRead = readSaveVersion(entry.header.schema, CURRENT_VERSION);
  if (!versionRead.ok) return { ok: false, reason: versionRead.reason };
  if (request.savedAt && request.savedAt !== entry.header.savedAt) return { ok: false, reason: 'save_changed' };
  const text = decoder.decode(entry.payload);
  const verdict = restorePrepareSaveJson(text, CURRENT_VERSION);
  if (!verdict.ok) return verdict;
  if (op === 'preview') return { ok: true, data: cardDataFromEnvelope(verdict.env) };
  if (op === 'export') return { ok: true, text };
  return { ...verdict, recovery: entry.recovery };
}

// Preserve acceptance order even when compression of the first snapshot is slow.
export function createCampaignQueue() {
  let tail = Promise.resolve();
  return (store, request) => {
    const work = tail.then(() => campaignIo(store, request));
    tail = work.catch(() => {});
    return work;
  };
}
