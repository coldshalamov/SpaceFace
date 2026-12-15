import { decodeSfs, encodeSfs, readSfsHeader, saveFolder, validSaveName } from './sfsCodec.js';

export const SAVE_ROUTE = '/__spaceface_saves';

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

// Both hosts perform the compare inside their writer lock, after staging the new file.
export function createSaveHandler(backend) {
  return async function handle({ op, kind, campaignId, slot, bytes, expectedGeneration }) {
    if (op === 'legacy' && kind === 'profile' && campaignId === null)
      return backend.legacy ? backend.legacy() : [];
    if (op === 'campaignIds' && kind === 'campaign' && campaignId === null)
      return (await backend.campaignIds()).filter(validSaveName).sort();
    const folder = saveFolder({ kind, campaignId });
    if (op === 'list') {
      const cards = [];
      for (const name of await backend.slots(folder)) {
        if (!validSaveName(name)) continue;
        try {
          const entry = await incumbent(backend, folder, name);
          if (!entry) continue;
          const card = { slot: name, header: entry.header, recovery: entry.recovery };
          if (kind === 'campaign') {
            const backup = !entry.recovery && await readCopy(backend, folder, name, true, true);
            if (backup?.header) card.backupHeader = backup.header;
            card.hasBackup = entry.recovery || !!backup?.header;
          }
          cards.push(card);
        } catch (error) {
          if (kind === 'campaign' && error.message === 'Damaged save') cards.push({ slot: name, damaged: true });
          if (error.message !== 'Damaged save' && error.message !== 'Save scope mismatch') throw error;
        }
      }
      return cards;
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
    if (op === 'delete') return backend.remove(folder, slot, expectedGeneration === undefined ? null : async () => {
      const current = await incumbent(backend, folder, slot);
      if (current?.header.generation !== expectedGeneration) throw new Error('Save generation changed');
    });
    if (op !== 'write') throw new Error('Invalid save operation');
    const { header } = await decodeSfs(bytes);
    assertScope(folder, header);
    return backend.commit(folder, slot, bytes, async () => {
      const current = await incumbent(backend, folder, slot);
      if (current && current.header.schema > header.schema) throw new Error('Newer save schema');
      if (expectedGeneration !== undefined && (current?.header.generation ?? null) !== expectedGeneration)
        throw new Error('Save generation changed');
      return current;
    });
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
    return opening ??= new Promise((resolve, reject) => {
      const request = indexedDB.open('spaceface-saves', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('slots');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
  }
  async function transaction(mode, run) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('slots', mode, { durability: 'strict' });
      const request = run(tx.objectStore('slots'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  }
  const write = work => locks.request('spaceface-saves', work);
  return {
    async campaignIds() {
      const ids = new Set();
      const keys = await transaction('readonly', store => store.getAllKeys());
      for (const key of keys) {
        const [folder, id, slot, extra] = key.split('/');
        if (folder === 'campaigns' && validSaveName(slot) && extra === undefined) ids.add(id);
      }
      return [...ids];
    },
    async slots(folder) {
      const prefix = folder + '/';
      const keys = await transaction('readonly', store => store.getAllKeys());
      return keys.filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length));
    },
    async read(folder, slot, recovery) {
      const row = await transaction('readonly', store => store.get(folder + '/' + slot));
      return recovery ? row?.backup : row?.file;
    },
    commit(folder, slot, file, compare) {
      return write(async () => {
        const backup = (await compare())?.bytes;
        await transaction('readwrite', store => store.put({ file, backup }, folder + '/' + slot));
      });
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
    return Object.freeze({
      get temporary() { return request.temporary === true; },
      list: () => request({ op: 'list', ...scope }),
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
        await request({ op: 'write', ...scope, slot, bytes, expectedGeneration });
      },
      delete: (slot, expectedGeneration) => request({ op: 'delete', ...scope, slot: checkSlot(slot), expectedGeneration }),
    });
  }
  return Object.freeze({
    legacy: () => readPlayerRecord(request({ op: 'legacy', kind: 'profile', campaignId: null })),
    quarantine: () => handle('quarantine'),
    profile: () => handle('profile'),
    swarm: () => handle('swarm'),
    campaignIds: () => request({ op: 'campaignIds', kind: 'campaign', campaignId: null }),
    campaign: id => handle('campaign', id),
  });
}
