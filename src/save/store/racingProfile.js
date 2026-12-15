import { installRacingProfile, racingSnapshot, RACING_RECORD_STORAGE_KEY, RACING_GHOST_STORAGE_KEY } from './racingStorage.js';
import { readRaceRecords, rememberRaceRecord } from '../../systems/racingSteer.js';
import { readRacingGhostTapes, rememberRacingGhost, clearRacingGhostByKey } from '../../systems/racingGhosts.js';

const SCHEMA = 1;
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

  async function commit() {
    let retried = false;
    while (rows !== base) {
      const snapshot = rows;
      const next = (generation ?? 0) + 1;
      try {
        await profile.write('racing', {
          kind: 'profile', campaignId: null, schema: SCHEMA, gameVersion,
          savedAt: new Date().toISOString(), generation: next, playtime: 0, card: { name: 'Circuits' },
        }, new TextEncoder().encode(JSON.stringify(snapshot)), generation);
        generation = next;
        base = snapshot;
        failure = null;
        retried = false;
      } catch (error) {
        // Electron prefixes remote errors with the channel and error type.
        if (retried || !error.message.endsWith('Save generation changed')) throw error;
        const latest = await profile.read('racing');
        if (!latest) throw error;
        rows = mergeChanges(base, rows, unpack(latest));
        generation = latest.header.generation;
        retried = true;
      }
    }
  }

  function queueWrite() {
    pending ??= Promise.resolve().then(commit).catch(error => {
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
      queueWrite();
    },
    async flush() {
      await pending;
      return failure ? { ok: false, reason: failure.message } : { ok: true };
    },
  };
  installRacingProfile(storage);
  storage.ready = (async () => {
    const entry = await profile.read('racing');
    if (entry) {
      rows = base = unpack(entry);
      generation = entry.header.generation;
    } else {
      // Import only into an absent slot. Even deleting the last ghost leaves
      // an empty tape collection, so the old browser data stays retired.
      rows = racingSnapshot(legacy);
      if (Object.keys(rows).length) await queueWrite();
    }
    return { ...rows };
  })().catch(error => {
    failure = error;
    return {};
  });
  return storage;
}
