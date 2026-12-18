import { installRacingProfile, racingSnapshot, RACING_RECORD_STORAGE_KEY, RACING_GHOST_STORAGE_KEY } from './racingStorage.js';
import { readRaceRecords, rememberRaceRecord } from '../../systems/racingSteer.js';
import { readRacingGhostTapes, rememberRacingGhost, clearRacingGhostByKey } from '../../systems/racingGhosts.js';

const SCHEMA = 1;
const IMPORTED = 'spaceface.racingImported.v1';
const view = rows => ({
  getItem: key => rows[key] ?? null,
  setItem: (key, value) => { rows[key] = value; },
});

function unpack(entry) {
  if (entry.header.schema !== SCHEMA) throw new Error('Unsupported racing profile');
  return racingSnapshot(view(JSON.parse(new TextDecoder().decode(entry.payload))));
}

function results(rows) {
  const source = view(rows);
  return { records: readRaceRecords(source), tapes: readRacingGhostTapes(source) };
}

// A replay baseline needs the times, never a second copy of the samples.
function summary({ records, tapes }) {
  return { records, ghosts: Object.fromEntries(tapes.map(t => [t.meta.key, t.duration])) };
}

function readMarker(raw) {
  // The original '1' flag cannot tell us which results Play has beaten since.
  try {
    const marker = JSON.parse(raw);
    if (marker?.records && marker?.ghosts) return marker;
  } catch { /* unreadable marker: merge once using the finish-line rules */ }
  return { records: {}, ghosts: {} };
}

// Replay only changed results, whether from another shell or the pinned Play
// build. Never replay an unchanged tape over a deletion in the shared file.
function mergeChanges(before, current, latest, { legacy = false } = {}) {
  const target = view(latest);
  for (const [key, elapsed] of Object.entries(current.records)) {
    if (before.records[key] !== elapsed) rememberRaceRecord(target, key, elapsed);
  }
  const after = new Map(current.tapes.map(t => [t.meta.key, t]));
  for (const { meta: { key }, duration } of readRacingGhostTapes(target)) {
    if (before.ghosts[key] === duration && !after.has(key)) {
      clearRacingGhostByKey(target, key);
    }
  }
  for (const [key, tape] of after) {
    if (legacy && tape.duration >= (before.cleared?.[key] ?? before.ghosts[key] ?? Infinity)) continue;
    if (before.ghosts[key] !== tape.duration) rememberRacingGhost(target, tape);
  }
  return latest;
}

// Coalesce both fields from one worker reply into a single generation. Readers
// see their latest finish immediately while its immutable snapshot is encoded.
export function openRacingProfile(profile, gameVersion, legacy) {
  let rows = {}, base = {}, generation = null, pending, failure;
  let opened = false, pendingMarker, dirty = false, reported = false;

  function markImported() {
    try { legacy.setItem(IMPORTED, pendingMarker); } catch { /* localStorage may be read-only */ }
    pendingMarker = null;
  }

  function importLegacy(merged) {
    // A test server on the player's usual port must not consume that origin's import.
    if (!legacy || profile.temporary) return;
    // A storage access error must not retire a collection we couldn't read.
    let raw, current;
    try {
      raw = legacy.getItem(IMPORTED);
      const ghosts = legacy.getItem(RACING_GHOST_STORAGE_KEY);
      current = results({
        [RACING_RECORD_STORAGE_KEY]: legacy.getItem(RACING_RECORD_STORAGE_KEY),
        [RACING_GHOST_STORAGE_KEY]: ghosts,
      });
      // The tape reader also returns [] for invalid data. Only an actual
      // empty collection can represent a clear of every imported tape.
      if (ghosts != null && !current.tapes.length) {
        const empty = JSON.parse(ghosts);
        if (empty?.version !== 1 || !Array.isArray(empty.tapes) || empty.tapes.length) return;
      }
    } catch { return; }
    const before = readMarker(raw);
    const next = summary(current);
    // A cleared tape must disappear from the active set for mergeChanges to
    // delete the matching file copy. Keep its time to reject slower returns.
    for (const [key, duration] of Object.entries({ ...before.ghosts, ...before.cleared })) {
      if (duration < (next.ghosts[key] ?? Infinity)) (next.cleared ??= {})[key] = duration;
    }
    const marker = JSON.stringify(next);
    if (marker === raw) return;
    pendingMarker = marker;
    if (!Object.keys(next.records).length && !Object.keys(next.ghosts).length && !next.cleared) {
      markImported();
      return;
    }
    mergeChanges(before, current, merged, { legacy: true });
    dirty = true;
    reported = false;
  }

  async function open() {
    const entry = await profile.read('racing');
    const saved = entry ? unpack(entry) : {};
    const hasLocalChanges = dirty;
    const merged = { ...saved };
    importLegacy(merged);
    // A finish may already be in memory if the startup read failed.
    rows = hasLocalChanges ? mergeChanges(summary(results(base)), results(rows), merged) : merged;
    base = saved;
    generation = entry?.header.generation ?? null;
    opened = true;
  }

  async function commit() {
    if (!opened) await open();
    let retried = false;
    while (dirty) {
      const snapshot = rows;
      const next = (generation ?? 0) + 1;
      try {
        await profile.write('racing', {
          kind: 'profile', campaignId: null, schema: SCHEMA, gameVersion,
          savedAt: new Date().toISOString(), generation: next, playtime: 0, card: { name: 'Circuits' },
        }, new TextEncoder().encode(JSON.stringify(snapshot)), generation);
        generation = next;
        base = snapshot;
        if (pendingMarker) markImported();
        if (rows === snapshot) dirty = false;
        failure = null;
        retried = false;
      } catch (error) {
        // Electron prefixes remote errors with the channel and error type.
        if (retried || !error.message.endsWith('Save generation changed')) throw error;
        const latest = await profile.read('racing');
        if (!latest) throw error;
        const saved = unpack(latest);
        rows = mergeChanges(summary(results(base)), results(rows), { ...saved });
        base = saved;
        generation = latest.header.generation;
        retried = true;
      }
    }
  }

  function queueWrite() {
    pending ??= opening.then(commit).catch(error => {
      failure = error;
      storage.onWriteError?.(error);
    }).finally(() => { pending = null; });
    return pending;
  }

  const storage = {
    getItem: key => rows[key] ?? null,
    setItem(key, value) {
      if (![RACING_RECORD_STORAGE_KEY, RACING_GHOST_STORAGE_KEY].includes(key) || typeof value !== 'string')
        throw new Error('Invalid racing field');
      if (rows[key] === value) return;
      rows = { ...rows, [key]: value };
      dirty = true;
      reported = false;
      queueWrite();
    },
    async flush() {
      await storage.ready;
      await pending;
      if (dirty) await queueWrite();
      // Let a second close proceed after warning about this exact unsaved state.
      // Keep the rows dirty so a later retry can still persist them.
      if (!dirty || reported) return { ok: true };
      reported = true;
      return { ok: false, reason: failure.message };
    },
    // Worker rows are staged from a snapshot. Apply only the records/tape changes from
    // that snapshot onto the page's latest rows so a ghost deleted since prewarm stays
    // deleted and a faster result from another shell is never replaced by a stale copy.
    applyRacingOp({ op, key, value, base } = {}) {
      if (op !== 'set' || typeof value !== 'string'
          || (key !== RACING_RECORD_STORAGE_KEY && key !== RACING_GHOST_STORAGE_KEY)) return false;
      if (base === undefined) {
        storage.setItem(key, value);
        return true;
      }
      // An absent base key is a real baseline (empty rows), never a full overwrite.
      const baseRaw = typeof base === 'string' ? base : null;
      const single = raw => ({ getItem: name => name === key ? raw : null });
      if (key === RACING_RECORD_STORAGE_KEY) {
        const before = readRaceRecords(single(baseRaw));
        const incoming = readRaceRecords(single(value));
        for (const [recordKey, elapsed] of Object.entries(incoming)) {
          if (before[recordKey] !== elapsed) rememberRaceRecord(storage, recordKey, elapsed);
        }
        return true;
      }
      const baseTapes = readRacingGhostTapes(single(baseRaw));
      const incomingTapes = readRacingGhostTapes(single(value));
      const baseDurations = new Map(baseTapes.map(tape => [tape.meta.key, tape.duration]));
      const incomingByKey = new Map(incomingTapes.map(tape => [tape.meta.key, tape]));
      for (const tape of readRacingGhostTapes(storage)) {
        if (baseDurations.get(tape.meta.key) === tape.duration && !incomingByKey.has(tape.meta.key)) {
          clearRacingGhostByKey(storage, tape.meta.key);
        }
      }
      for (const tape of incomingTapes) {
        if (baseDurations.get(tape.meta.key) !== tape.duration) rememberRacingGhost(storage, tape);
      }
      return true;
    },
  };
  installRacingProfile(storage);
  // A failed read is not an empty file. The next write must reopen first.
  const opening = open().catch(() => {});
  storage.ready = opening.then(async () => {
    if (opened && dirty) await queueWrite();
    return { ...rows };
  });
  return storage;
}
