import KEYS from '../storageKeys.json' with { type: 'json' };
import { firstHourRowsFor } from '../../data/firstHourProfileKeys.js';
import { wallNowIso } from '../../core/wallNow.js';
import { defaultSettings } from '../../core/defaultSettings.js';
import { profileSettingsSnapshot } from '../profileSettings.js';
import { applyRacingOp, isRacingStorageKey } from './racingStorage.js';
import { isDamagedSave } from './saveFileStore.js';

// Only these records cross the player port. There are no paths, campaign
// slots, arbitrary keys or synchronous browser storage in the simulation.
const fields = new Map([
  [KEYS.profileKey, 'settings'],
  [KEYS.achievementsKey, 'achievements'],
  [KEYS.crucibleMetaKey, 'crucible'],
  [KEYS.crucibleResumeKey, 'resume'],
]);
const fieldNames = new Set(fields.values());
const swarmFields = ['hangar', 'ladder', 'challenges', 'championsBroken',
  ...firstHourRowsFor('crucible_meta').map(row => row.key)];
const decoder = new TextDecoder('utf-8', { fatal: true });
const encoder = new TextEncoder();
export const MAX_ATTEMPT_EFFECTS = 32;
let active;
let titleSettings; // null after a failed title read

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

const EDITED = Symbol('edited');
const isBag = value => !!value && typeof value === 'object' && !Array.isArray(value);
// The worker's snapshot spells out an unset option as null.
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// A settings record is a full snapshot. When this session started without the
// stored one, most of that snapshot is values the player never chose. Keep the
// stored value wherever ours still matches one the session started from (`seen`),
// and remember what was edited so changing it back again also counts.
function keepUnseen(seen, ours, stored) {
  const out = { ...stored };
  for (const key of Object.keys(ours)) {
    // Stamps record the migrations a stored value has had, not a choice.
    if (/version$/i.test(key)) continue;
    const next = ours[key];
    if (isBag(next) && isBag(stored[key])) {
      out[key] = keepUnseen(seen.map(bag => isBag(bag[key]) ? bag[key] : (bag[key] = {})), next, stored[key]);
    } else if (!same(next, stored[key]) && !seen.some(bag => same(next, bag[key]))) {
      out[key] = next;
      for (const bag of seen) bag[key] = EDITED;
    }
  }
  for (const key of Object.keys(stored)) {
    if (!Object.hasOwn(ours, key) && seen.some(bag => bag[key] === EDITED)) delete out[key];
  }
  return out;
}

// These settings rows are earned, not chosen. Each keeps its better side whole.
function keepEarnedRows(merged, ours, stored) {
  const { bestSwarmBuild: mine, tellsAnswered: seen } = ours;
  const { bestSwarmBuild: best, tellsAnswered: before } = stored;
  if (mine && best) merged.bestSwarmBuild = (mine.score || 0) >= (best.score || 0) ? mine : best;
  if (seen && before) {
    merged.tellsAnswered = { ...before };
    for (const key of Object.keys(seen)) merged.tellsAnswered[key] = Math.max(seen[key] || 0, before[key] || 0);
  }
  if (stored.completedFirstHour === true) merged.completedFirstHour = true;
  return merged;
}

// What an unread session showed: the defaults, or the picture a first launch
// picks for the GPU without asking.
function startingSettings(raw) {
  const first = JSON.parse(raw).settings;
  return [profileSettingsSnapshot(defaultSettings()),
    first?.video?.firstRunPresetChosen === true ? { video: first.video } : {}];
}

function view(rows, publish, flush) {
  return {
    getItem: key => rows[fields.get(key)] ?? null,
    setItem(key, raw) {
      const field = fields.get(key);
      if (!field || typeof raw !== 'string') throw new Error('Invalid player record');
      if (field === 'resume' && JSON.parse(raw).data === null) raw = null;
      if ((rows[field] ?? null) === raw) return;
      // A rejected send must leave the old value visible so an identical
      // retry still publishes to the page that owns persistence.
      publish(field, raw);
      rows[field] = raw;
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
  active = view(rows, (field, raw) => {
    if (closed) throw new Error('profile_closed');
    port.postMessage({ type: 'record', field, raw });
  },
    () => new Promise(resolve => {
      if (closed) return resolve({ ok: false, reason: 'profile_closed' });
      const id = ++serial;
      drains.set(id, resolve);
      try { port.postMessage({ type: 'drain', id }); }
      catch (error) {
        drains.delete(id);
        resolve({ ok: false, reason: error?.message || 'profile_send_failed' });
      }
    }));
  active.publishRace = (key, value, base) => port.postMessage({ type: 'race', key, value, base });
  return active;
}

export function publishRace(key, value, base) { active?.publishRace?.(key, value, base); }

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
  const attempts = new Set();
  let peer, pending, conflict, revision = 0, loaded = false, nextAttemptId = 0, resumeRefused = false;
  const reported = new Set();
  const title = titleSettings;
  titleSettings = undefined;
  // The title may have started from defaults although the file reads well now.
  let settingsUnseen = title === null, firstSettings, settingsSeen;

  async function read(slot, opened) {
    let raw = null, generation = null;
    try {
      const entry = opened ? opened.entry : await slots[slot].read(slot);
      raw = opened ? opened.raw : decode(entry);
      if (slot === 'crucible' && raw && !isBag(JSON.parse(raw).data)) throw new Error('Invalid Crucible record');
      generation = entry?.header.generation ?? null;
    } catch (error) {
      // Settings are easy to choose again. With no generation expected, the
      // host keeps the damaged copies under another name and takes the new one.
      if (slot !== 'settings' || !isDamagedSave(error)) throw error;
      failures.set(slot, error);
    }
    stored[slot] = raw;
    generations[slot] = generation;
    if (slot === 'settings' && raw === null) settingsUnseen = false;
  }

  async function load(slot) {
    try { await read(slot, slot === 'settings' && title); }
    catch (error) {
      // An unreadable file is never a blank profile. Refuse writes to it until
      // a later read says what it holds.
      failures.set(slot, error);
      if (slot === 'settings') settingsUnseen = true;
    }
  }

  function settingsToStore(raw) {
    if (!settingsUnseen || !stored.settings) return raw;
    settingsSeen ??= startingSettings(firstSettings);
    const ours = JSON.parse(raw), theirs = JSON.parse(stored.settings);
    const mine = ours.settings ?? {}, kept = theirs.settings ?? {};
    return JSON.stringify({ ...theirs, ...ours,
      settings: keepEarnedRows(keepUnseen(settingsSeen, mine, kept), mine, kept) });
  }

  const ready = Promise.all(Object.keys(slots).map(load)).then(() => {
    // Writes queued while the reads were in flight already own their rows
    // (and stay dirty for commit); only untouched slots take stored bytes.
    for (const slot of Object.keys(stored)) if (!dirty.has(slot)) rows[slot] = stored[slot];
    delete rows.meta;
    if (!dirty.has('crucible')) rows.crucible = joinCrucible(stored.crucible, stored.meta);
    loaded = true;
    // Read a missed file again in the background, so the wallet and records
    // come back during play rather than at the next write.
    if (Object.keys(slots).some(slot => generations[slot] === undefined)) pending ??= commit();
  });

  function mergeRaw(field, incoming, latest) {
    if (typeof incoming !== 'string' || typeof latest !== 'string' || incoming === latest) return incoming;
    const fn = merge[field];
    if (typeof fn !== 'function') return incoming;
    try {
      const a = JSON.parse(incoming), b = JSON.parse(latest);
      if (!a || typeof a !== 'object' || !b || typeof b !== 'object') return incoming;
      if (a.data && b.data && typeof a.data === 'object' && typeof b.data === 'object') {
        return JSON.stringify({ ...a, data: fn(a.data, b.data) });
      }
      return JSON.stringify(fn(a, b));
    } catch {
      return incoming;
    }
  }

  function postTo(port, message) {
    try { port?.postMessage(message); } catch { /* a detached port owns nothing */ }
  }

  function broadcastRecord(field, raw, except = null) {
    if (peer && peer !== except) postTo(peer, { type: 'record', field, raw });
    for (const attempt of attempts) {
      if (attempt === except || attempt.port1 === except || attempt.state === 'cancelled') continue;
      postTo(attempt.port1, { type: 'record', field, raw });
    }
  }

  function applyLiveRecord(field, raw, fromPort = null) {
    const latest = rows[field] ?? null;
    if (field === 'resume' && raw === null) {
      if (latest === null) {
        if (fromPort && raw !== latest) postTo(fromPort, { type: 'record', field, raw: null });
        return;
      }
      rows[field] = null;
      revision++;
      queue(field, null);
      broadcastRecord(field, null, fromPort);
      return;
    }
    let next = raw;
    if ((field === 'achievements' || field === 'crucible') && typeof latest === 'string' && latest !== raw) {
      next = mergeRaw(field, raw, latest);
    }
    if (next === latest) {
      if (next !== raw) postTo(fromPort, { type: 'record', field, raw: next });
      return;
    }
    rows[field] = next;
    revision++;
    queue(field, next);
    if (next !== raw) postTo(fromPort, { type: 'record', field, raw: next });
    if (fromPort !== peer) postTo(peer, { type: 'record', field, raw: next });
    for (const attempt of attempts) {
      if (attempt.state === 'cancelled' || attempt.port1 === fromPort) continue;
      postTo(attempt.port1, { type: 'record', field, raw: next });
    }
  }

  function enqueueEffect(attempt, key, effect) {
    const effects = attempt.effects;
    if (effects.has(key)) effects.delete(key);
    effects.set(key, effect);
    while (effects.size > MAX_ATTEMPT_EFFECTS) {
      effects.delete(effects.keys().next().value);
      attempt.dropped++;
    }
  }

  function finishCommit(attempt) {
    const effects = [...attempt.effects.values()];
    attempt.effects.clear();
    for (const effect of effects) {
      if (effect.type === 'record') {
        const { field, raw } = effect;
        const latest = rows[field] ?? null;
        const base = attempt.snapshot[field] ?? null;
        let next = raw;
        if (field === 'settings') {
          // Settings changed on the page while the attempt prepared win over
          // stale worker state; only the latest page record is kept.
          next = latest !== base ? latest : raw;
        } else if (raw === base) {
          next = latest;
        } else if (latest !== base) {
          next = mergeRaw(field, raw, latest);
        }
        if (next !== latest) {
          rows[field] = next;
          revision++;
          queue(field, next);
          if (next !== raw) postTo(attempt.port1, { type: 'record', field, raw: next });
          if (attempt.port1 !== peer) postTo(peer, { type: 'record', field, raw: next });
          for (const other of attempts) {
            if (other === attempt || other.state === 'cancelled') continue;
            postTo(other.port1, { type: 'record', field, raw: next });
          }
        } else if (next !== raw) {
          postTo(attempt.port1, { type: 'record', field, raw: next });
        }
      } else if (effect.type === 'race') {
        // Racing and ghost records stay in the racing profile's own scope.
        applyRacingOp({ op: 'set', key: effect.key, value: effect.value, base: effect.base });
      }
    }
    attempt.state = 'committed';
    return true;
  }

  function commitAttempt(attempt) {
    if (attempt.state === 'committed') return true;
    if (attempt.state !== 'pending') return false;
    if (!loaded) {
      ready.then(() => { if (attempt.state === 'pending') commitAttempt(attempt); });
      return true;
    }
    attempt.state = 'committing';
    return finishCommit(attempt);
  }

  function cancelAttempt(attempt, reason = 'cancelled') {
    if (attempt.state === 'cancelled') return false;
    const wasCommitted = attempt.state === 'committed' || attempt.state === 'committing';
    attempt.state = 'cancelled';
    attempt.cancelReason = reason;
    attempt.effects.clear();
    attempts.delete(attempt);
    try { attempt.port1.close(); } catch { /* already closed */ }
    return !wasCommitted;
  }

  function connectAttempt() {
    const { port1, port2 } = new MessageChannel();
    const snapshot = { ...rows };
    const attempt = {
      id: ++nextAttemptId,
      port1,
      state: 'pending',
      snapshot,
      effects: new Map(),
      dropped: 0,
      cancelReason: null,
    };
    attempts.add(attempt);
    port1.addEventListener('close', () => {
      if (attempt.state === 'pending') cancelAttempt(attempt, 'port_closed');
    });
    port1.onmessage = ({ data }) => {
      if (!data || typeof data !== 'object' || attempt.state === 'cancelled') return;
      const { type } = data;
      if (type === 'drain') {
        Promise.resolve(flush()).then(result => {
          if (attempt.state === 'cancelled') return;
          postTo(port1, { type: 'drained', id: data.id, result });
        });
        return;
      }
      if (type === 'record') {
        const { field, raw } = data;
        if (!fieldNames.has(field)
            || !(typeof raw === 'string' || (field === 'resume' && raw === null))) return;
        if (attempt.state === 'pending') {
          // Legitimate startup awards wait in a bounded queue until commit.
          enqueueEffect(attempt, `field:${field}`, { type: 'record', field, raw });
          return;
        }
        applyLiveRecord(field, raw, port1);
        return;
      }
      if (type === 'race') {
        const { key, value } = data;
        if (!isRacingStorageKey(key) || typeof value !== 'string') return;
        const base = data.base === null || typeof data.base === 'string' ? data.base : undefined;
        if (attempt.state === 'pending') {
          enqueueEffect(attempt, `race:${key}`, { type: 'race', key, value, base });
          return;
        }
        applyRacingOp({ op: 'set', key, value, base });
      }
    };
    return {
      port: port2,
      rows: { ...snapshot },
      attemptId: attempt.id,
      snapshotRevision: revision,
      commit: () => commitAttempt(attempt),
      cancel: () => cancelAttempt(attempt),
      get committed() { return attempt.state === 'committed'; },
      get cancelled() { return attempt.state === 'cancelled'; },
      get pendingEffects() { return attempt.effects.size; },
      get droppedEffects() { return attempt.dropped; },
    };
  }

  // The winner's wallet and challenge claims stand; every other mark unions.
  function keepEarned(ours, theirs) {
    const winner = JSON.parse(theirs);
    const both = merge.crucible({ ...JSON.parse(ours), schemaVersion: 2 }, { ...winner, schemaVersion: 2 });
    for (const key of swarmFields) {
      if (key !== 'hangar' && key !== 'challenges') winner[key] = both[key];
    }
    return JSON.stringify(winner);
  }

  // Keep every ship, star and claim from both copies.
  function joinUnseen(ours, theirs) {
    const both = merge.crucible({ ...JSON.parse(ours), schemaVersion: 2 }, { ...JSON.parse(theirs), schemaVersion: 2 });
    return JSON.stringify(Object.fromEntries(swarmFields.map(key => [key, both[key]])));
  }

  // `unread` is a first good read after a failed one. The stored record and
  // this session's changes have never met, so neither may replace the other.
  async function reconcile(slot, error, unread = false) {
    await read(slot);
    const raw = stored[slot];
    const field = slot === 'meta' ? 'crucible' : slot;
    if (unread && (!dirty.has(slot) || !raw || slot === 'settings')) {
      // Nothing to combine here. commit() merges each settings write itself.
    } else if (unread && slot === 'meta' && merge.crucible) {
      dirty.set(slot, joinUnseen(dirty.get(slot), raw));
    } else if (merge[slot] && raw) {
      const bag = JSON.parse(dirty.get(slot)), kept = JSON.parse(raw).data;
      const ours = bag.data;
      bag.data = merge[slot](ours, kept);
      // This session began without the stored Scrap, so all it earned is new. Add it once.
      if (unread && slot === 'crucible' && bag.data.scrap) {
        bag.data.scrap.earned = (ours.scrap?.earned || 0) + (kept?.scrap?.earned || 0);
      }
      const combined = JSON.stringify(bag);
      dirty.delete(slot);
      dirty.set(slot, slot === 'crucible' ? splitCrucible(combined).crucible : combined);
    } else {
      // Settings, the wallet and a live run are not additive. Keep the
      // winning file and report the collision once to the quit owner.
      const ours = dirty.get(slot);
      dirty.delete(slot);
      // Stars, rooms and champions only grow but share the wallet's file,
      // so the winner also takes the ones this window earned.
      if (slot === 'meta' && raw && merge.crucible) dirty.set(slot, keepEarned(ours, raw));
      conflict = error;
      storage.onWriteError?.(error);
      if (slot === 'resume') {
        // A later quit from this same stale run must not overwrite the winner.
        delete generations.resume;
        failures.set(slot, error);
        resumeRefused = true;
      }
    }
    rows[field] = field === 'crucible'
      ? joinCrucible(dirty.get('crucible') ?? stored.crucible, dirty.get('meta') ?? stored.meta)
      : dirty.get(slot) ?? raw;
    revision++;
    const record = { type: 'record', field, raw: rows[field] };
    postTo(peer, record);
    for (const attempt of attempts) {
      if (attempt.state !== 'cancelled') postTo(attempt.port1, record);
    }
  }

  async function commit() {
    try {
      await ready;
      const retried = new Set();
      await Promise.all(Object.keys(slots).map(async slot => {
        if (generations[slot] !== undefined || (slot === 'resume' && resumeRefused)) return;
        const missed = failures.get(slot);
        try {
          await reconcile(slot, missed, true);
          if (generations[slot] !== undefined && failures.get(slot) === missed) failures.delete(slot);
        } catch (error) {
          // Still unread, so still closed to writes. The loop below reports it.
          delete generations[slot];
          failures.set(slot, error);
        }
      }));
      for (const [slot, raw] of dirty) {
        const handle = slots[slot];
        const previous = generations[slot];
        if (previous === undefined) {
          storage.onWriteError?.(failures.get(slot));
          continue;
        }
        const body = slot === 'settings' ? settingsToStore(raw) : raw;
        try {
          if (raw === null) {
            if (previous !== null) await handle.delete(slot, previous);
            generations[slot] = null;
          } else if (body !== stored[slot]) {
            const generation = slot === 'resume' && previous === null ? newResumeGeneration() : (previous ?? 0) + 1;
            await handle.write(slot, {
              kind: handle === swarm ? 'swarm' : 'profile', campaignId: null, schema: 1, gameVersion,
              savedAt: wallNowIso(), generation, playtime: 0, card: { name: slot },
            }, encoder.encode(body), previous);
            generations[slot] = generation;
          }
          stored[slot] = body;
          if (body !== raw && rows[slot] === raw) {
            rows[slot] = body;
            revision++;
            broadcastRecord(slot, body);
          }
          failures.delete(slot);
          reported.delete(slot);
          const next = dirty.get(slot);
          dirty.delete(slot);
          if (next !== raw) dirty.set(slot, next);
        } catch (error) {
          if (!retried.has(slot) && slot === 'settings' && isDamagedSave(error)) {
            // The file broke while the game was open. This session has it all.
            retried.add(slot);
            generations.settings = null;
            const latest = dirty.get(slot);
            dirty.delete(slot);
            dirty.set(slot, latest);
            continue;
          }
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
    } finally {
      // Close the slot before this promise settles. An edit queued from a
      // reaction to the last write must start its own commit instead of
      // trusting a loop that has already exited to pick it up.
      pending = null;
    }
  }

  function queue(field, raw) {
    if (field === 'crucible') {
      const split = splitCrucible(raw);
      dirty.set('meta', split.meta);
      raw = split.crucible;
    }
    if (field === 'settings') firstSettings ??= raw;
    dirty.set(field, raw);
    pending ??= commit();
  }

  async function flush() {
    await ready;
    if (pending) await pending;
    if (dirty.size) await (pending ??= commit());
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
        applyRacingOp({ op: 'set', key: data.key, value: data.value,
          base: data.base === null || typeof data.base === 'string' ? data.base : undefined });
      } else if (type === 'record' && fieldNames.has(field)
        && (typeof raw === 'string' || (field === 'resume' && raw === null))) {
        applyLiveRecord(field, raw, port1);
      }
    };
    return { port: port2, rows: { ...rows } };
  }

  const storage = view(rows, (field, raw) => {
    revision++;
    postTo(peer, { type: 'record', field, raw });
    for (const attempt of attempts) {
      if (attempt.state === 'cancelled') continue;
      postTo(attempt.port1, { type: 'record', field, raw });
    }
    queue(field, raw);
  }, flush);
  active = Object.assign(storage, { ready, connectPlayer, connectAttempt, failures });
  return active;
}
