'use strict';

const fs = require('node:fs/promises');
const { mkdtempSync, rmSync } = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { setTimeout: wait } = require('node:timers/promises');
const { acquireStoreWriter } = require('./storeWriter.cjs');
const { createSaveHandler, SAVE_ROUTE } = require('../../src/save/store/saveFileStore.js');
const { MAX_SFS_BYTES } = require('../../src/save/store/sfsCodec.js');
const STORAGE_KEYS = require('../../src/save/storageKeys.json');

// Keep reports and user-selected overrides at their established locations.
// Neither shell writes saves to the legacy diagnostics directory.
function resolvePlayerSaveDir(env = process.env) {
  const override = String(env && env.SPACEFACE_PLAYER_STORE_DIR || '').trim();
  if (override) return path.resolve(override);
  if (process.platform === 'win32') {
    const appData = env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'SpaceFace', 'player-saves');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'SpaceFace', 'player-saves');
  }
  const dataHome = env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(dataHome, 'SpaceFace', 'player-saves');
}

function browserSaveRoots(env, argv) {
  if (env.SPACEFACE_PLAYER_STORE_DIR?.trim()) {
    const playerStoreDir = resolvePlayerSaveDir(env);
    return { playerStoreDir, saveRoot: path.join(playerStoreDir, 'saves') };
  }
  if (!argv.includes('--player-saves')) {
    const sandbox = mkdtempSync(path.join(os.tmpdir(), 'spaceface-server-'));
    process.once('exit', () => rmSync(sandbox, { recursive: true, force: true }));
    return { playerStoreDir: null, saveRoot: path.join(sandbox, 'saves') };
  }
  // The old store used XDG_DATA_HOME on Linux. Electron uses XDG_CONFIG_HOME.
  const home = os.homedir();
  const base = process.platform === 'win32' ? env.APPDATA || path.join(home, 'AppData', 'Roaming')
    : process.platform === 'darwin' ? path.join(home, 'Library', 'Application Support')
    : env.XDG_CONFIG_HOME || path.join(home, '.config');
  return { playerStoreDir: resolvePlayerSaveDir(env), saveRoot: path.join(base, 'SpaceFace', 'saves') };
}

async function statOrNull(file) {
  try { return await fs.lstat(file); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

// Antivirus, backup and sync tools hold a save open for a moment, and Windows
// refuses the rename or read until they let go. One budget covers a whole
// operation so it still ends well inside another writer's five-second wait.
function lockRetry(budgetMs = 2000) {
  const deadline = Date.now() + budgetMs;
  return async work => {
    for (;;) {
      try { return await work(); }
      catch (error) {
        if (!['EPERM', 'EBUSY', 'EACCES'].includes(error.code) || Date.now() >= deadline) throw error;
        await wait(50);
      }
    }
  };
}

async function syncDirectory(dir) {
  // Windows and some filesystems do not support opening or flushing directories.
  try {
    const handle = await fs.open(dir, 'r');
    try { await handle.sync(); } finally { await handle.close(); }
  } catch { /* the file itself was flushed before either rename */ }
}

// Only the launcher chooses these directories. Never accept a path from IPC or
// the loopback route, follow links, or return unrelated files from Documents.
async function legacyFiles(legacyDir, recoveredDir) {
  const rows = [];
  for (const dir of [legacyDir, recoveredDir]) {
    if (!dir || !(await statOrNull(dir))?.isDirectory()) continue;
    const recovered = dir === recoveredDir;
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const name = entry.name;
      if (!entry.isFile()) continue;
      if (recovered ? !/(recover|helios).*\.(json|sav|sfs)$/i.test(name)
        : !/^sf\.(?:(?:save|recovery)\.[A-Za-z0-9._-]+|settings\.profile\.v1)\.json$/.test(name)
          || name === `${STORAGE_KEYS.indexKey}.json`) continue;
      const file = path.join(dir, name);
      const stat = await fs.lstat(file);
      if (!stat.isFile() || stat.size > MAX_SFS_BYTES) continue;
      const raw = await fs.readFile(file, 'utf8');
      if (recovered && !/"fmt"\s*:\s*"spaceface-save(?:-gz)?"/.test(raw.slice(0, 256))) continue;
      rows.push([recovered ? 'recovered' : name.slice(0, -5), raw]);
    }
  }
  return rows;
}

function createSaveFileHost(root, { afterStep, temporary = false, legacyDir, recoveredDir } = {}) {
  if (!root || !path.isAbsolute(root)) throw new Error('Invalid saves root');

  // Reject links at every user-selected component, including an existing slot.
  async function directory(folder, create = false) {
    let dir = root;
    for (const part of ['', ...folder.split('/')]) {
      dir = path.join(dir, part);
      if (create) await fs.mkdir(dir, { recursive: true });
      const stat = await statOrNull(dir);
      if (!stat) return null;
      if (!stat.isDirectory()) throw new Error('Invalid save directory');
    }
    return dir;
  }

  async function withWriter(folder, work) {
    const dir = await directory(folder, true);
    const deadline = Date.now() + 5000;
    let release;
    while (!release) {
      try { release = acquireStoreWriter(root); }
      catch (error) {
        if (error.code !== 'STORE_BUSY' || Date.now() >= deadline) throw error;
        await wait(25);
      }
    }
    try { return await work(dir); } finally { release(); }
  }

  const request = createSaveHandler({
    legacy: () => legacyFiles(legacyDir, recoveredDir),
    async campaignIds() {
      const dir = await directory('campaigns');
      if (!dir) return [];
      const entries = await fs.readdir(dir, { withFileTypes: true });
      return entries.filter(entry => entry.isDirectory()).map(entry => entry.name);
    },
    async slots(folder) {
      const dir = await directory(folder);
      if (!dir) return [];
      const names = new Set();
      for (const name of await fs.readdir(dir)) {
        if (/\.(sfs|bak)$/.test(name)) names.add(name.slice(0, -4));
      }
      return [...names].sort();
    },
    async read(folder, slot, recovery) {
      const dir = await directory(folder);
      if (!dir) return null;
      const file = path.join(dir, slot + (recovery ? '.bak' : '.sfs'));
      const stat = await statOrNull(file);
      if (!stat) return null;
      if (!stat.isFile()) throw new Error('Invalid save file');
      if (stat.size > MAX_SFS_BYTES) return new Uint8Array();
      try { return await lockRetry()(() => fs.readFile(file)); }
      catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    },
    commit(folder, slot, bytes, compare) {
      return withWriter(folder, async dir => {
        const primary = path.join(dir, slot + '.sfs');
        const tmp = primary + '.tmp';
        const backup = path.join(dir, slot + '.bak');
        const unlocked = lockRetry();
        await unlocked(() => fs.rm(tmp, { force: true }));
        try {
          const file = await fs.open(tmp, 'wx', 0o600);
          // The pending temp handle always closes on a failure path, and
          // a close failure never replaces the write/sync failure that
          // came first. With no earlier failure the close error surfaces.
          let failure;
          let failed = false;
          try {
            await file.writeFile(bytes);
            await afterStep?.('write');
            await file.sync();
            await afterStep?.('sync');
          } catch (error) { failed = true; failure = error; }
          try { await file.close(); } catch (error) { if (!failed) { failed = true; failure = error; } }
          if (failed) throw failure;
          const current = await compare();
          await afterStep?.('verify');
          const displaced = current && !current.recovery;
          if (displaced) await unlocked(() => fs.rename(primary, backup));
          await afterStep?.('backup');
          try { await unlocked(() => fs.rename(tmp, primary)); }
          catch (error) {
            // The previous save is still whole. Put it back where it was; if
            // that is refused too, reads fall back to the backup copy.
            if (displaced) await fs.rename(backup, primary).catch(() => {});
            throw error;
          }
          await afterStep?.('rename');
          await syncDirectory(dir);
          await afterStep?.('directory');
        } catch (error) {
          // Drop only the pending temp file, best-effort. A failure at or
          // after the rename leaves no temp file, and the promoted
          // generation at `primary`/`backup` is never this target. A
          // cleanup failure must not mask the promotion error; the next
          // commit retries this removal before recreating the temp file.
          try { await fs.rm(tmp, { force: true }); } catch { /* keep the original error */ }
          throw error;
        }
      });
    },
    // Runs inside commit's writer lock. The new endings keep the copies out of
    // every listing and read.
    async setAside(folder, slot) {
      const dir = await directory(folder);
      const unlocked = lockRetry();
      const kept = '.damaged-' + Date.now();
      for (const suffix of ['.sfs', '.bak']) {
        const file = path.join(dir, slot + suffix);
        if (await statOrNull(file)) await unlocked(() => fs.rename(file, file + kept));
      }
    },
    remove(folder, slot, compare) {
      return withWriter(folder, async dir => {
        await compare?.();
        for (const suffix of ['.sfs.tmp', '.bak', '.sfs']) {
          await fs.rm(path.join(dir, slot + suffix), { force: true });
        }
        await syncDirectory(dir);
      });
    },
  });

  const route = {
    test: (method, url) => method === 'POST' && url.startsWith(SAVE_ROUTE + '?'),
    stateChanging: true,
    async handle(req, res) {
      res.setHeader('Cache-Control', 'no-store');
      if (temporary) res.setHeader('X-SFS-Temporary', '1');
      try {
        if (req.headers['content-type'] !== 'application/octet-stream') throw new Error('Invalid save type');
        const query = new URL(req.url, 'http://localhost').searchParams;
        const message = {};
        for (const key of ['op', 'kind', 'campaignId', 'slot', 'expectedGeneration']) {
          if (query.has(key)) message[key] = JSON.parse(query.get(key));
        }
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > MAX_SFS_BYTES) throw new Error('SFS too large');
          chunks.push(chunk);
        }
        if (message.op === 'write') message.bytes = Buffer.concat(chunks);
        const result = await request(message);
        if (message.op === 'list' || message.op === 'campaignIds' || message.op === 'legacy') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(result));
        } else if (result?.bytes) {
          res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'X-SFS-Recovery': result.recovery ? '1' : '0' });
          res.end(result.bytes);
        } else {
          res.writeHead(204);
          res.end();
        }
      } catch (error) {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        const quota = error.code === 'ENOSPC' || error.code === 'EDQUOT';
        res.end(quota ? 'Storage quota exceeded' : error.code ? 'Save I/O failed' : error.message);
      }
    },
  };
  return { request, route };
}

module.exports = { createSaveFileHost, browserSaveRoots, resolvePlayerSaveDir, SAVE_ROUTE };
