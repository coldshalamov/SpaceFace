import { wallNowIso } from '../../core/wallNow.js';
import { decodeSfs, encodeSfs, readSfsHeader, saveFolder, validSaveName } from './sfsCodec.js';
import STORAGE_KEYS from '../storageKeys.json' with { type: 'json' };

export const SAVE_ROUTE = '/__spaceface_saves';
export const PAGE_PROFILE_SLOT = STORAGE_KEYS.pagePrefsSlot;
export const PAGE_PROFILE_KEYS = Object.freeze(Object.values(STORAGE_KEYS.pageKeys));
const PAGE_KEY_SET = new Set(PAGE_PROFILE_KEYS);
const pageEncoder = new TextEncoder();
const pageDecoder = new TextDecoder('utf-8', { fatal: true });

function isQuotaError(error) {
  if (!error) return false;
  if (typeof error === 'string') return /quota|enospc|edquot|no space|disk full/i.test(error);
  const name = typeof error.name === 'string' ? error.name : '';
  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED') return true;
  if (error.code === 22 || error.code === 1014 || error.code === 'ENOSPC' || error.code === 'EDQUOT') return true;
  const message = typeof error.message === 'string' ? error.message : '';
  return /quota|enospc|edquot|no space|disk full/i.test(message);
}

// The title needs settings and worker init needs the profile. A silent host
// must not strand either screen. Timeout is a read failure, never an empty
// record, and writes still wait for the host's actual commit verdict.
async function readPlayerRecord(pending) {
  let timer;
  try {
    return await Promise.race([pending, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Player record read timed out')), 10000);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

function assertScope(folder, header) {
  if (saveFolder(header) !== folder) throw new Error('Save scope mismatch');
}

function checkSlot(slot) {
  if (!validSaveName(slot)) throw new Error('Invalid save slot');
  return slot;
}

// Keep damaged bytes available for export, but never mistake a valid file
// from a different campaign for a damaged slot of this one.
async function readCopy(backend, folder, slot, recovery, optional = false) {
  const bytes = await backend.read(folder, slot, recovery);
  if (bytes == null) return null;
  const header = await readSfsHeader(bytes).catch(() => null);
  if (header && saveFolder(header) !== folder) {
    if (optional) return null;
    throw new Error('Save scope mismatch');
  }
  return { bytes, header, recovery };
}

// Neither copy of the file is readable. A timeout, a lock or a newer build's
// record is a different failure and never counts as damage.
export function isDamagedSave(error) {
  return !!error?.message?.endsWith('Damaged save');
}

// The host checks the envelope independently of the caller. A corrupt primary
// must never displace an intact backup, even after a crash between renames.
async function incumbent(backend, folder, slot) {
  let damaged = false;
  for (const recovery of [false, true]) {
    const entry = await readCopy(backend, folder, slot, recovery);
    if (entry?.header) return entry;
    if (entry) damaged = true;
  }
  if (damaged) throw new Error('Damaged save');
  return null;
}

// Concurrent callers share a read. Successful write/delete receipts invalidate
// in-flight reads only, so all waiters see the same refreshed snapshot.
export function createSharedPass() {
  const pending = new Map();
  return Object.freeze({
    share(key, make) {
      const active = pending.get(key);
      if (active) return active.promise;
      const pass = { dirty: false };
      pass.promise = Promise.resolve().then(async () => {
        try {
          let result;
          do {
            pass.dirty = false;
            result = await make();
          } while (pass.dirty);
          return result;
        } finally {
          // Close before resolving. A later caller must never join a settled read.
          pending.delete(key);
        }
      });
      pending.set(key, pass);
      return pass.promise;
    },
    bump(key) {
      const pass = pending.get(key);
      if (pass) pass.dirty = true;
    },
    bumpAll() {
      for (const pass of pending.values()) pass.dirty = true;
    },
  });
}

// Both hosts perform the compare inside their writer lock, after staging the new file.
export function createSaveHandler(backend) {
  // One shared verification pass per folder.
  const listings = createSharedPass();
  return async function handle({ op, kind, campaignId, slot, bytes, expectedGeneration }) {
    if (op === 'legacy' && kind === 'profile' && campaignId === null)
      return backend.legacy ? backend.legacy() : [];
    if (op === 'campaignIds' && kind === 'campaign' && campaignId === null)
      return (await backend.campaignIds()).filter(validSaveName).sort();
    const folder = saveFolder({ kind, campaignId });
    if (op === 'list') {
      return listings.share(folder, async () => {
        const names = (await backend.slots(folder)).filter(validSaveName);
        const rows = await Promise.all(names.map(async name => {
          try {
            const entry = await incumbent(backend, folder, name);
            if (!entry) return null;
            const card = { slot: name, header: entry.header, recovery: entry.recovery };
            if (kind === 'campaign') {
              const backup = !entry.recovery && await readCopy(backend, folder, name, true, true);
              if (backup?.header) card.backupHeader = backup.header;
              card.hasBackup = entry.recovery || !!backup?.header;
            }
            return card;
          } catch (error) {
            if (kind === 'campaign' && error.message === 'Damaged save') return { slot: name, damaged: true };
            if (error.message !== 'Damaged save' && error.message !== 'Save scope mismatch') throw error;
            return null;
          }
        }));
        return rows.filter(row => row !== null);
      });
    }
    checkSlot(slot);
    if (kind === 'campaign' && (op === 'readBackup' || op === 'raw')) {
      const entry = await readCopy(backend, folder, slot, op === 'readBackup');
      if (entry && !entry.header && op === 'readBackup') throw new Error('Damaged save');
      return entry && { bytes: entry.bytes, recovery: entry.recovery };
    }
    if (op === 'read') {
      const entry = await incumbent(backend, folder, slot);
      return entry && { bytes: entry.bytes, recovery: entry.recovery };
    }
    if (op !== 'delete' && op !== 'write') throw new Error('Invalid save operation');
    // The primary can already have moved to backup when promotion fails.
    // Invalidate only in-flight readers, including on an uncertain result.
    try {
      if (op === 'delete') {
        return await backend.remove(folder, slot, expectedGeneration === undefined ? null : async () => {
          const current = await incumbent(backend, folder, slot);
          if (current?.header.generation !== expectedGeneration) throw new Error('Save generation changed');
        });
      }
      const { header } = await decodeSfs(bytes);
      assertScope(folder, header);
      return await backend.commit(folder, slot, bytes, async () => {
        let current;
        try { current = await incumbent(backend, folder, slot); }
        catch (error) {
          // Settings and preferences may start again over a damaged file. The
          // caller says so by expecting no readable record, and the damaged
          // bytes are renamed first, never overwritten.
          if (kind !== 'profile' || expectedGeneration !== null || !isDamagedSave(error)) throw error;
          await backend.setAside(folder, slot);
          return null;
        }
        if (current && current.header.schema > header.schema) throw new Error('Newer save schema');
        if (expectedGeneration !== undefined && (current?.header.generation ?? null) !== expectedGeneration)
          throw new Error('Save generation changed');
        return current;
      });
    } finally {
      listings.bump(folder);
    }
  };
}

function httpTransport(fetch) {
  async function send({ bytes, ...request }) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(request)) {
      if (value !== undefined) query.set(key, JSON.stringify(value));
    }
    const response = await fetch(SAVE_ROUTE + '?' + query, {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' },
      body: bytes, cache: 'no-store', redirect: 'error',
    });
    if (!response.ok) throw new Error(await response.text() || 'Save request failed');
    // The same loopback origin can serve a disposable store or a player launch.
    send.temporary = response.headers.get('X-SFS-Temporary') === '1';
    if (response.status === 204) return null;
    if (request.op === 'list' || request.op === 'campaignIds' || request.op === 'legacy') return response.json();
    return { recovery: response.headers.get('X-SFS-Recovery') === '1', bytes: new Uint8Array(await response.arrayBuffer()) };
  }
  return send;
}

// Hosted pages have no filesystem. Web Locks serialize compare-and-commit across
// tabs, and one IDB transaction replaces the whole slot including its backup.
function hostedBackend(indexedDB, locks) {
  let opening;
  function database() {
    if (opening) return opening;
    // A late close or error from the old connection cannot evict its replacement.
    let attempt;
    const invalidate = () => {
      if (opening === attempt) opening = undefined;
    };
    let settled = false;
    attempt = new Promise((resolve, reject) => {
      const request = indexedDB.open('spaceface-saves', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('slots');
      // Blocked by another connection's upgrade: settle the pending callers
      // with a failure instead of hanging them on a dead shared attempt. The
      // catch below detaches it, so the next operation opens again.
      request.onblocked = () => {
        settled = true;
        reject(new Error('Save database open blocked'));
      };
      request.onerror = () => {
        settled = true;
        reject(request.error ?? new Error('Save database open failed'));
      };
      request.onsuccess = () => {
        const db = request.result;
        // A success arriving after blocked/error already settled the attempt
        // must not leak a connection nobody owns.
        if (settled) {
          db.close?.();
          return;
        }
        settled = true;
        db.onversionchange = () => {
          invalidate();
          db.close?.();
        };
        db.onclose = invalidate;
        resolve(db);
      };
    });
    opening = attempt;
    attempt.catch(invalidate);
    return attempt;
  }
  const staleRead = Symbol('stale-read');
  function txFailure(tx, request) {
    const error = tx.error ?? request?.error ?? null;
    if (isQuotaError(error) && !/quota/i.test(error?.message || '')) {
      const wrapped = new Error(`QuotaExceededError: ${error?.message || 'Storage quota exceeded'}`);
      wrapped.name = 'QuotaExceededError';
      wrapped.cause = error;
      return wrapped;
    }
    return error ?? new Error('Save transaction aborted');
  }
  async function transaction(mode, run) {
    // One restart covers a connection superseded before or while this
    // operation issued nothing durable: no request had been issued yet, or a
    // readonly snapshot merely completed late. A readwrite transaction that
    // actually completes resolves on its own completion, and one that aborts
    // or errors rejects with its real error — never a missing receipt.
    let restarted = false;
    while (true) {
      const attempt = database();
      const db = await attempt;
      if (opening !== attempt) {
        if (restarted) throw new Error('Save database connection changed');
        restarted = true;
        continue;
      }
      let created = false;
      try {
        return await new Promise((resolve, reject) => {
          let tx;
          try {
            tx = db.transaction('slots', mode, { durability: 'strict' });
            created = true;
          } catch (error) {
            reject(error);
            return;
          }
          const request = run(tx.objectStore('slots'));
          let settledTx = false;
          const fail = error => {
            if (settledTx) return;
            settledTx = true;
            reject(error);
          };
          tx.oncomplete = () => {
            if (settledTx) return;
            settledTx = true;
            if (mode === 'readonly' && opening !== attempt) {
              reject(staleRead);
              return;
            }
            resolve(request.result);
          };
          tx.onerror = () => fail(txFailure(tx, request));
          tx.onabort = () => fail(txFailure(tx, request));
        });
      } catch (error) {
        if (error === staleRead) {
          if (restarted) throw new Error('Save database connection changed');
          restarted = true;
          continue;
        }
        const staleBeforeStart = !created
          && (opening !== attempt || error?.name === 'InvalidStateError');
        if (staleBeforeStart && !restarted) {
          restarted = true;
          if (opening === attempt) opening = undefined;
          db.close?.();
          continue;
        }
        throw error;
      }
    }
  }
  // The generation check and the commit span transactions. Without the
  // cross-tab lock we can still read and export, but cannot safely mutate.
  function write(work) {
    if (typeof locks?.request !== 'function') throw new Error('save_locks_unavailable');
    return locks.request('spaceface-saves', work);
  }
  // '/' (0x2F) and '0' (0x30) are consecutive code points, so the inclusive
  // [prefix, prefix-with-trailing-'/'-replaced-by-'0') range holds exactly the
  // keys starting with prefix: the char after the shared stem can lie in
  // ['/', '0') only by being '/', strings past '0' sort at or after the upper
  // bound, and a bare stem sorts before the lower bound. Callers still run
  // their exact key validation on the narrowed result.
  function prefixRange(prefix) {
    return globalThis.IDBKeyRange.bound(prefix, prefix.slice(0, -1) + '0', false, true);
  }
  return {
    async campaignIds() {
      const ids = new Set();
      const keys = await transaction('readonly', store => store.getAllKeys(prefixRange('campaigns/')));
      for (const key of keys) {
        const [folder, id, slot, extra] = key.split('/');
        if (folder === 'campaigns' && validSaveName(slot) && extra === undefined) ids.add(id);
      }
      return [...ids];
    },
    async slots(folder) {
      const prefix = folder + '/';
      const keys = await transaction('readonly', store => store.getAllKeys(prefixRange(prefix)));
      return keys.filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length));
    },
    async read(folder, slot, recovery) {
      const row = await transaction('readonly', store => store.get(folder + '/' + slot));
      // IDBObjectStore.get already returns a private structured clone.
      return recovery ? row?.backup : row?.file;
    },
    commit(folder, slot, file, compare) {
      return write(async () => {
        const backup = (await compare())?.bytes;
        await transaction('readwrite', store => store.put({ file, backup }, folder + '/' + slot));
      });
    },
    // Runs inside commit's writer lock. The dotted key is not a valid slot name,
    // so no listing or read can mistake the kept copy for a save.
    async setAside(folder, slot) {
      const key = folder + '/' + slot;
      const row = await transaction('readonly', store => store.get(key));
      await transaction('readwrite', store => store.put(row, key + '.damaged-' + wallNowIso()));
    },
    remove(folder, slot, compare) {
      return write(async () => {
        await compare?.();
        await transaction('readwrite', store => store.delete(folder + '/' + slot));
      });
    },
  };
}

export function createSaveFileTransport() {
  const shell = globalThis.spacefaceShell;
  if (shell) return request => shell.saveFile(request);
  if (['localhost', '127.0.0.1', '[::1]'].includes(globalThis.location?.hostname))
    return httpTransport(globalThis.fetch.bind(globalThis));
  return createSaveHandler(hostedBackend(globalThis.indexedDB, globalThis.navigator?.locks));
}

// Only the composition root has the factory. Hand each session its frozen handle,
// never a path, a choice of backend, or the factory itself.
export function createSaveFileStore(request = createSaveFileTransport()) {
  // Concurrent discovery shares one request per key; writes/deletes bump
  // the affected keys on completion (see createSharedPass).
  const discovery = createSharedPass();
  function handle(kind, campaignId = null) {
    const scope = { kind, campaignId };
    const folder = saveFolder(scope);
    async function read(op, slot) {
      const entry = await request({ op, ...scope, slot: checkSlot(slot) });
      if (!entry) return null;
      const decoded = await decodeSfs(entry.bytes);
      assertScope(folder, decoded.header);
      return { ...decoded, recovery: entry.recovery };
    }
    async function mutate(change) {
      try {
        return await request({ ...scope, ...change });
      } finally {
        discovery.bump('list:' + folder);
        if (kind === 'campaign') discovery.bump('campaignIds');
      }
    }
    return Object.freeze({
      get temporary() { return request.temporary === true; },
      list: () => discovery.share('list:' + folder, () => request({ op: 'list', ...scope })),
      read: slot => kind === 'campaign' ? read('read', slot) : readPlayerRecord(read('read', slot)),
      ...(kind === 'campaign' && {
        readBackup: slot => read('readBackup', slot),
        async raw(slot) {
          const entry = await request({ op: 'raw', ...scope, slot: checkSlot(slot) });
          return entry && new Uint8Array(entry.bytes);
        },
      }),
      async write(slot, header, payload, expectedGeneration) {
        checkSlot(slot);
        assertScope(folder, header);
        const bytes = await encodeSfs(header, payload);
        await mutate({ op: 'write', slot, bytes, expectedGeneration });
      },
      delete: async (slot, expectedGeneration) =>
        mutate({ op: 'delete', slot: checkSlot(slot), expectedGeneration }),
    });
  }
  return Object.freeze({
    legacy: () => discovery.share('legacy', () => readPlayerRecord(request({ op: 'legacy', kind: 'profile', campaignId: null }))),
    quarantine: () => handle('quarantine'),
    profile: () => handle('profile'),
    swarm: () => handle('swarm'),
    campaignIds: () => discovery.share('campaignIds', () => request({ op: 'campaignIds', kind: 'campaign', campaignId: null })),
    campaign: id => handle('campaign', id),
  });
}

// LIFE-34 pinned save revision (SAVE-S2 surface): a staged candidate must
// resolve exactly the bytes revision it was opened against, never whatever
// a concurrent autosave wrote in the meantime. The pin is the header
// generation plus the recovery flag of the read that minted it; resolving
// re-reads through the same campaign handle and refuses on any change.
// Absence is its own state: an absent slot pins present:false, distinct
// from a present slot whose legacy header carries no generation
// (present:true, generation:null). Conflating the two let a null-generation
// file appear behind an absent pin and resolve instead of refusing.
export async function pinSaveRevision(handle, slot) {
  const decoded = await handle.read(slot);
  if (!decoded) return Object.freeze({ slot, present: false, generation: null, recovery: false });
  return Object.freeze({
    slot,
    present: true,
    generation: decoded.header?.generation ?? null,
    recovery: decoded.recovery === true,
  });
}

export async function resolvePinnedSaveRevision(handle, pin) {
  if (!pin || typeof pin !== 'object') throw new Error('Invalid save revision pin');
  const decoded = await handle.read(pin.slot);
  // Pins minted before the present flag existed never persist across builds
  // (they are attempt-scoped), so the fallback only guards in-flight shapes.
  const wasPresent = pin.present === true || (pin.present === undefined && pin.generation != null);
  if (!decoded) {
    if (!wasPresent) return null;
    throw new Error('Save revision changed');
  }
  if (!wasPresent) throw new Error('Save revision changed');
  if ((decoded.header?.generation ?? null) !== (pin.generation ?? null)
    || (decoded.recovery === true) !== (pin.recovery === true)) {
    throw new Error('Save revision changed');
  }
  return decoded;
}

let activePageProfile = null;
const memoryPageRows = new Map();

function memoryPageStorage() {
  return {
    getItem: key => (memoryPageRows.has(key) ? memoryPageRows.get(key) : null),
    setItem: (key, value) => { memoryPageRows.set(key, value); },
    removeItem: key => { memoryPageRows.delete(key); },
  };
}

export function isPageProfileKey(key) {
  return typeof key === 'string' && PAGE_KEY_SET.has(key);
}

export function pageProfile() {
  return activePageProfile;
}

export function installPageProfile(store, { clearMemory = false } = {}) {
  const previous = activePageProfile;
  activePageProfile = store || null;
  if (clearMemory) memoryPageRows.clear();
  return previous;
}

export function readPageProfileItem(key, storage) {
  if (!isPageProfileKey(key)) return null;
  const target = storage ?? activePageProfile ?? memoryPageStorage();
  try {
    const value = target?.getItem?.(key);
    return typeof value === 'string' ? value : null;
  } catch {
    return null;
  }
}

export function writePageProfileItem(key, value, storage) {
  if (!isPageProfileKey(key) || typeof value !== 'string') {
    throw new Error('Invalid page profile key');
  }
  const target = storage ?? activePageProfile ?? memoryPageStorage();
  target?.setItem?.(key, value);
}

function decodePageProfile(entry) {
  if (!entry) return { values: {}, importedOrigins: [] };
  if (entry.header.schema !== 1) throw new Error('Unsupported page profile schema');
  const parsed = JSON.parse(pageDecoder.decode(entry.payload));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid page profile record');
  }
  const rawValues = parsed.values;
  if (!rawValues || typeof rawValues !== 'object' || Array.isArray(rawValues)) {
    throw new Error('Invalid page profile record');
  }
  const values = {};
  for (const key of PAGE_PROFILE_KEYS) {
    if (Object.hasOwn(rawValues, key) && typeof rawValues[key] === 'string') {
      values[key] = rawValues[key];
    }
  }
  const importedOrigins = Array.isArray(parsed.importedOrigins)
    ? [...new Set(parsed.importedOrigins.filter(item => typeof item === 'string' && item))]
    : [];
  return { values, importedOrigins };
}

// Page-owned preferences and local records live in one profile file (profile/page-prefs.sfs)
// behind the store's profile handle. Reads stay synchronous from the hydrated map; writes
// serialize through compare-and-commit without touching Adventure campaigns or Swarm slots.
export function openPageProfile(profileHandle, {
  gameVersion = 'page',
  legacyStorage = null,
  origin = null,
  onWriteError = null,
  install = true,
} = {}) {
  let handle = profileHandle;
  let version = typeof gameVersion === 'string' && gameVersion.trim() ? gameVersion : 'page';
  let rows = {};
  let stored = {};
  let importedOrigins = [];
  let generation;
  let opened = false;
  let dirty = new Map();
  let pending = null;
  let failure = null;
  let reported = false;
  const resolvedOrigin = origin
    || (globalThis.spacefaceShell ? 'electron' : globalThis.location?.origin || 'browser');

  function applyDirtyToRows(base) {
    const next = { ...base };
    for (const [key, value] of dirty) {
      if (value === null) delete next[key];
      else next[key] = value;
    }
    rows = next;
  }

  function importLegacy(savedValues, savedOrigins) {
    if (!legacyStorage || handle?.temporary === true || savedOrigins.includes(resolvedOrigin)) return false;
    const found = [];
    try {
      for (const key of PAGE_PROFILE_KEYS) {
        if (Object.hasOwn(savedValues, key) || dirty.has(key)) continue;
        const value = legacyStorage.getItem(key);
        if (typeof value === 'string') found.push([key, value]);
      }
    } catch {
      return false;
    }
    if (!found.length) return false;
    for (const [key, value] of found) dirty.set(key, value);
    if (!importedOrigins.includes(resolvedOrigin)) importedOrigins = [...importedOrigins, resolvedOrigin];
    return true;
  }

  async function open() {
    let entry = null, damage = null;
    try { entry = await handle.read(PAGE_PROFILE_SLOT); }
    catch (error) {
      if (!isDamagedSave(error)) throw error;
      damage = error;
    }
    let decoded;
    // A record this build cannot read must not refuse every later preference write: start empty
    // and let the next write replace it at the same generation.
    try { decoded = decodePageProfile(entry); }
    catch { decoded = { values: {}, importedOrigins: [] }; }
    stored = decoded.values;
    importedOrigins = decoded.importedOrigins;
    generation = entry?.header.generation ?? null;
    importLegacy(stored, importedOrigins);
    applyDirtyToRows(stored);
    opened = true;
    // Preferences start again. The page still says once that they were lost.
    failure = damage;
  }

  async function commit() {
    if (!opened) await open();
    let retried = false;
    while (dirty.size > 0) {
      const snapshot = new Map(dirty);
      const nextValues = { ...stored };
      let changed = false;
      for (const [key, value] of snapshot) {
        if (value === null) {
          if (Object.hasOwn(nextValues, key)) {
            delete nextValues[key];
            changed = true;
          }
        } else if (nextValues[key] !== value) {
          nextValues[key] = value;
          changed = true;
        }
      }
      if (!changed) {
        for (const [key, value] of snapshot) {
          if (dirty.get(key) === value) dirty.delete(key);
        }
        continue;
      }
      const nextGeneration = (generation ?? 0) + 1;
      const body = importedOrigins.length
        ? { schema: 1, values: nextValues, importedOrigins }
        : { schema: 1, values: nextValues };
      try {
        await handle.write(PAGE_PROFILE_SLOT, {
          kind: 'profile',
          campaignId: null,
          schema: 1,
          gameVersion: version,
          savedAt: wallNowIso(),
          generation: nextGeneration,
          playtime: 0,
          card: { name: PAGE_PROFILE_SLOT },
        }, pageEncoder.encode(JSON.stringify(body)), generation);
        generation = nextGeneration;
        stored = nextValues;
        failure = null;
        reported = false;
        retried = false;
        for (const [key, value] of snapshot) {
          if (dirty.get(key) === value) dirty.delete(key);
        }
      } catch (error) {
        if (generation !== null && isDamagedSave(error)) {
          // The file broke while the page was open. The page still has it all.
          generation = null;
          continue;
        }
        if (!retried && error?.message?.endsWith('Save generation changed')) {
          retried = true;
          const latest = await handle.read(PAGE_PROFILE_SLOT);
          const decoded = decodePageProfile(latest);
          stored = decoded.values;
          importedOrigins = [...new Set([...decoded.importedOrigins, ...importedOrigins])];
          generation = latest?.header.generation ?? null;
          applyDirtyToRows(stored);
          continue;
        }
        throw error;
      }
    }
  }

  function queueWrite() {
    pending ??= opening.then(commit).catch(error => {
      failure = error;
      storage.onWriteError?.(error, { slot: PAGE_PROFILE_SLOT, quota: isQuotaError(error) });
    }).finally(() => { pending = null; });
    return pending;
  }

  const storage = {
    onWriteError,
    get lastError() { return failure; },
    getItem(key) {
      if (!isPageProfileKey(key)) return null;
      return Object.hasOwn(rows, key) ? rows[key] : null;
    },
    setItem(key, value) {
      if (!isPageProfileKey(key) || typeof value !== 'string') {
        throw new Error('Invalid page profile key');
      }
      if (rows[key] === value && !dirty.has(key)) return;
      rows = { ...rows, [key]: value };
      dirty.set(key, value);
      reported = false;
      queueWrite();
    },
    removeItem(key) {
      if (!isPageProfileKey(key)) throw new Error('Invalid page profile key');
      if (!Object.hasOwn(rows, key) && !dirty.has(key)) return;
      const next = { ...rows };
      delete next[key];
      rows = next;
      dirty.set(key, null);
      reported = false;
      queueWrite();
    },
    bindHandle(nextHandle, nextVersion) {
      if (nextHandle) handle = nextHandle;
      if (typeof nextVersion === 'string' && nextVersion.trim()) version = nextVersion;
    },
    async flush() {
      await storage.ready;
      if (pending) await pending;
      if (dirty.size > 0) await queueWrite();
      if (!dirty.size || reported) return { ok: true };
      reported = true;
      return { ok: false, reason: failure?.message || 'Save I/O failed', quota: isQuotaError(failure) };
    },
  };

  if (install) installPageProfile(storage);
  const opening = open().catch(error => { failure = error; });
  storage.ready = opening.then(async () => {
    if (opened && dirty.size > 0) await queueWrite();
    return { ...rows };
  });
  return storage;
}
