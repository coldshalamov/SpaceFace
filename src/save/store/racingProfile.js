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

// Another shell committed first. Replay only local changes through the same
// best-time and tape limits used at the finish line. Unchanged old tapes must
// never resurrect a deletion or replace a faster time from the other shell.
function mergeChanges(base, rows, latest) {
  const target = view(latest);
  const previous = readRaceRecords(view(base));
  for (const [key, elapsed] of Object.entries(readRaceRecords(view(rows)))) {
    if (previous[key] !== elapsed) rememberRaceRecord(target, key, elapsed);
  }
  const tapes = source => new Map(readRacingGhostTapes(view(source)).map(t => [t.meta.key, t]));
  const before = tapes(base), after = tapes(rows), remote = tapes(latest);
  for (const [key, tape] of before) {
    if (!after.has(key) && remote.get(key)?.duration === tape.duration) clearRacingGhostByKey(target, key);
  }
  for (const [key, tape] of after) {
    if (before.get(key)?.duration !== tape.duration) rememberRacingGhost(target, tape);
  }
  return latest;
}

// Coalesce both fields from one worker reply into a single generation. Readers
// see their latest finish immediately while its immutable snapshot is encoded.
export function openRacingProfile(profile, gameVersion, legacy) {
  let rows = {}, base = {}, generation = null, pending, failure;
  let opened = false, importing = false, dirty = false, reported = false;

  function markImported() {
    try { legacy.setItem(IMPORTED, '1'); } catch { /* localStorage may be read-only */ }
    importing = false;
  }

  function importLegacy(target) {
    // A test server on the player's usual port must not consume that origin's import.
    if (!legacy || profile.temporary) return;
    // A storage access error must not retire a collection we couldn't read.
    let source;
    try {
      if (legacy.getItem(IMPORTED) != null) return;
      source = view({
        [RACING_RECORD_STORAGE_KEY]: legacy.getItem(RACING_RECORD_STORAGE_KEY),
        [RACING_GHOST_STORAGE_KEY]: legacy.getItem(RACING_GHOST_STORAGE_KEY),
      });
    } catch { return; }
    const records = Object.entries(readRaceRecords(source));
    const tapes = readRacingGhostTapes(source);
    if (!records.length && !tapes.length) {
      markImported();
      return;
    }
    for (const [key, elapsed] of records) rememberRaceRecord(target, key, elapsed);
    for (const tape of tapes) rememberRacingGhost(target, tape);
    importing = true;
    dirty = true;
    reported = false;
  }

  async function open() {
    const entry = await profile.read('racing');
    const saved = entry ? unpack(entry) : {};
    const hasLocalChanges = dirty;
    const merged = { ...saved };
    importLegacy(view(merged));
    // A finish may already be in memory if the startup read failed.
    rows = hasLocalChanges ? mergeChanges(base, rows, merged) : merged;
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
        if (importing) markImported();
        if (rows === snapshot) dirty = false;
        failure = null;
        retried = false;
      } catch (error) {
        // Electron prefixes remote errors with the channel and error type.
        if (retried || !error.message.endsWith('Save generation changed')) throw error;
        const latest = await profile.read('racing');
        if (!latest) throw error;
        const saved = unpack(latest);
        rows = mergeChanges(base, rows, { ...saved });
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
