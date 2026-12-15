import KEYS from '../storageKeys.json' with { type: 'json' };
import { firstHourRowsFor } from '../../data/firstHourProfileKeys.js';
import { wallNowIso } from '../../core/wallNow.js';
import { applyRacingOp } from './racingStorage.js';

// Only these records cross the player port. There are no paths, campaign
// slots, arbitrary keys or synchronous browser storage in the simulation.
const fields = new Map([
  [KEYS.profileKey, 'settings'],
  [KEYS.achievementsKey, 'achievements'],
  [KEYS.crucibleMetaKey, 'crucible'],
  [KEYS.crucibleResumeKey, 'resume'],
]);
const swarmFields = ['hangar', 'ladder', 'challenges', 'championsBroken',
  ...firstHourRowsFor('crucible_meta').map(row => row.key)];
const decoder = new TextDecoder('utf-8', { fatal: true });
const encoder = new TextEncoder();
let active;
let titleSettings;

export function playerProfile() { return active; }

function decode(entry) {
  if (!entry) return null;
  if (entry.header.schema !== 1) throw new Error('Unsupported player record');
  const raw = decoder.decode(entry.payload);
  const value = JSON.parse(raw);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid player record');
  return raw;
}

// Title needs just the settings, before the game graph or save worker starts.
// Hand the same generation to the writer so an intervening edit cannot be lost.
export async function readTitleSettings(handle) {
  try {
    const entry = await handle.read('settings');
    const raw = decode(entry);
    titleSettings = { entry, raw };
    return { getItem: key => key === KEYS.profileKey ? raw : null };
  } catch {
    titleSettings = null;
    return null;
  }
}

function view(rows, publish, flush) {
  return {
    getItem: key => rows[fields.get(key)] ?? null,
    setItem(key, raw) {
      const field = fields.get(key);
      if (!field || typeof raw !== 'string') throw new Error('Invalid player record');
      if (field === 'resume' && JSON.parse(raw).data === null) raw = null;
      if ((rows[field] ?? null) === raw) return;
      rows[field] = raw;
      publish(field, raw);
    },
    flush,
  };
}

// The simulation has a synchronous view for gameplay reads. Quit fences
// writes on the same FIFO as the checkpoint, independent of tick publication.
export function installPlayerProfile({ port, rows }) {
  const drains = new Map();
  let serial = 0, closed = false;
  port.onmessage = ({ data }) => {
    if (data.type === 'drained') {
      drains.get(data.id)?.(data.result);
      drains.delete(data.id);
    } else if (data.type === 'record') rows[data.field] = data.raw;
  };
  port.addEventListener('close', () => {
    closed = true;
    for (const resolve of drains.values()) resolve({ ok: false, reason: 'profile_closed' });
    drains.clear();
  });
  active = view(rows, (field, raw) => port.postMessage({ type: 'record', field, raw }),
    () => new Promise(resolve => {
      if (closed) return resolve({ ok: false, reason: 'profile_closed' });
      drains.set(++serial, resolve);
      port.postMessage({ type: 'drain', id: serial });
    }));
  active.publishRace = (key, value) => port.postMessage({ type: 'race', key, value });
  return active;
}

export function publishRace(key, value) { active?.publishRace?.(key, value); }

export function splitCrucible(raw) {
  // One atomic wallet and purchase ledger. Imports and gameplay see a single bag.
  const bag = JSON.parse(raw);
  const meta = {};
  for (const key of swarmFields) {
    meta[key] = bag.data[key];
    delete bag.data[key];
  }
  return { meta: JSON.stringify(meta), crucible: JSON.stringify(bag) };
}

function joinCrucible(crucible, meta) {
  if (!meta) return crucible;
  const bag = crucible ? JSON.parse(crucible) : {
    fmt: 'spaceface-crucible-meta', schemaVersion: 2, data: { schemaVersion: 2 },
  };
  const progress = JSON.parse(meta);
  for (const key of swarmFields) if (Object.hasOwn(progress, key)) bag.data[key] = progress[key];
  return JSON.stringify(bag);
}

// A cleared run leaves no tombstone. Its successor needs a fresh identity
// so a delayed delete from the previous run cannot match it.
function newResumeGeneration() {
  const [high, low] = crypto.getRandomValues(new Uint32Array(2));
  return (high & 0xfffff) * 2 ** 32 + low + 1;
}

export function openPlayerProfile(host, gameVersion, merge = {}) {
  const profile = host.profile(), swarm = host.swarm();
  const slots = { settings: profile, achievements: profile, crucible: profile, meta: swarm, resume: swarm };
  const rows = {}, stored = {}, generations = {};
  const dirty = new Map();
  const failures = new Map();
  let peer, pending, conflict;
  const reported = new Set();
  const title = titleSettings;
  titleSettings = null;

  async function load(slot) {
    try {
      const entry = slot === 'settings' && title ? title.entry : await slots[slot].read(slot);
      stored[slot] = slot === 'settings' && title ? title.raw : decode(entry);
      const data = slot === 'crucible' && entry ? JSON.parse(stored[slot]).data : null;
      if (slot === 'crucible' && entry && (!data || typeof data !== 'object' || Array.isArray(data))) {
        delete stored[slot];
        throw new Error('Invalid Crucible record');
      }
      generations[slot] = entry?.header.generation ?? null;
    } catch (error) {
      // An unreadable file is never a blank profile. Refuse writes to it.
      failures.set(slot, error);
    }
  }

  const ready = Promise.all(Object.keys(slots).map(load)).then(() => {
    Object.assign(rows, stored);
    delete rows.meta;
    rows.crucible = joinCrucible(stored.crucible, stored.meta);
  });

  async function reconcile(slot, error) {
    const latest = await slots[slot].read(slot);
    const raw = decode(latest);
    stored[slot] = raw;
    generations[slot] = latest?.header.generation ?? null;
    const field = slot === 'meta' ? 'crucible' : slot;
    if (merge[slot] && raw) {
      const bag = JSON.parse(dirty.get(slot));
      bag.data = merge[slot](bag.data, JSON.parse(raw).data);
      const combined = JSON.stringify(bag);
      dirty.delete(slot);
      dirty.set(slot, slot === 'crucible' ? splitCrucible(combined).crucible : combined);
    } else {
      // Settings, the wallet and a live run are not additive. Keep the
      // winning file and report the collision once to the quit owner.
      dirty.delete(slot);
      conflict = error;
      storage.onWriteError?.(error);
      if (slot === 'resume') {
        // A later quit from this same stale run must not overwrite the winner.
        delete generations.resume;
        failures.set(slot, error);
      }
    }
    rows[field] = field === 'crucible'
      ? joinCrucible(dirty.get('crucible') ?? stored.crucible, dirty.get('meta') ?? stored.meta)
      : dirty.get(slot) ?? raw;
    peer?.postMessage({ type: 'record', field, raw: rows[field] });
  }

  async function commit() {
    await ready;
    const retried = new Set();
    for (const [slot, raw] of dirty) {
      const handle = slots[slot];
      const previous = generations[slot];
      if (previous === undefined || (slot === 'crucible' && generations.meta === undefined)
        || (slot === 'meta' && generations.crucible === undefined)) {
        storage.onWriteError?.(failures.get(slot) ?? failures.values().next().value);
        continue;
      }
      try {
        if (raw === null) {
          if (previous !== null) await handle.delete(slot, previous);
          generations[slot] = null;
        } else if (raw !== stored[slot]) {
          const generation = slot === 'resume' && previous === null ? newResumeGeneration() : (previous ?? 0) + 1;
          await handle.write(slot, {
            kind: handle === swarm ? 'swarm' : 'profile', campaignId: null, schema: 1, gameVersion,
            savedAt: wallNowIso(), generation, playtime: 0, card: { name: slot },
          }, encoder.encode(raw), previous);
          generations[slot] = generation;
        }
        stored[slot] = raw;
        failures.delete(slot);
        reported.delete(slot);
        const next = dirty.get(slot);
        dirty.delete(slot);
        if (next !== raw) dirty.set(slot, next);
      } catch (error) {
        if (!retried.has(slot) && error.message.endsWith('Save generation changed')) {
          retried.add(slot);
          try {
            await reconcile(slot, error);
            continue;
          } catch (readError) { error = readError; }
        }
        failures.set(slot, error);
        storage.onWriteError?.(error);
      }
    }
  }

  function queue(field, raw) {
    if (field === 'crucible') {
      const split = splitCrucible(raw);
      dirty.set('meta', split.meta);
      raw = split.crucible;
    }
    dirty.set(field, raw);
    pending ??= commit().finally(() => { pending = null; });
  }

  async function flush() {
    await ready;
    if (pending) await pending;
    if (dirty.size) await (pending ??= commit().finally(() => { pending = null; }));
    // Keep retryable writes queued, but allow a second close after warning
    // the player. A quit checkpoint gets a fresh timestamp on each attempt.
    let failure = conflict;
    conflict = null;
    for (const slot of dirty.keys()) {
      if (!reported.has(slot)) failure ??= failures.get(slot) ?? failures.values().next().value;
      reported.add(slot);
    }
    return failure ? { ok: false, reason: failure.message } : { ok: true };
  }

  function connectPlayer() {
    peer?.close();
    const { port1, port2 } = new MessageChannel();
    peer = port1;
    port1.addEventListener('close', () => { if (peer === port1) peer = null; });
    port1.onmessage = async ({ data }) => {
      if (peer !== port1) return;
      const { type, field, raw } = data;
      if (type === 'drain') {
        port1.postMessage({ type: 'drained', id: data.id, result: await flush() });
      } else if (type === 'race') {
        applyRacingOp({ op: 'set', key: data.key, value: data.value });
      } else if (type === 'record' && ['settings', 'achievements', 'crucible', 'resume'].includes(field)
        && (typeof raw === 'string' || (field === 'resume' && raw === null))) {
        rows[field] = raw;
        queue(field, raw);
      }
    };
    return { port: port2, rows: { ...rows } };
  }

  const storage = view(rows, (field, raw) => {
    peer?.postMessage({ type: 'record', field, raw });
    queue(field, raw);
  }, flush);
  active = Object.assign(storage, { ready, connectPlayer, failures });
  return active;
}
