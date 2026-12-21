'use strict';
const fs = require('node:fs');
const path = require('node:path');

// Publish a nonempty directory atomically. A crashed process leaves its PID,
// so another shell can reclaim the lock without expiring a slow live writer.
function processExists(pid) {
  try { process.kill(pid, 0); return true; }
  catch (err) { return err.code !== 'ESRCH'; }
}

function removeEmptyLock(lock) {
  try { fs.rmdirSync(lock); }
  catch (err) { if (!['ENOENT', 'ENOTEMPTY', 'EEXIST', 'EPERM'].includes(err.code)) throw err; }
}

function acquireStoreWriter(root) {
  const lock = path.join(root, '.writer-lock');
  const stage = fs.mkdtempSync(path.join(root, `.writer-${process.pid}-`));
  const owner = path.basename(stage);
  try {
    fs.mkdirSync(path.join(stage, owner));
    try { fs.renameSync(stage, lock); }
    catch (err) {
      if (!['EEXIST', 'ENOTEMPTY', 'EPERM', 'EACCES'].includes(err.code)) throw err;
      let owners = [];
      try { owners = fs.readdirSync(lock); }
      catch (err) { if (err.code !== 'ENOENT') throw err; }
      const marker = owners.length === 1 && /^\.writer-(\d+)-[\w-]+$/.exec(owners[0]);
      const stale = marker && !processExists(Number(marker[1]));
      if (stale) removeEmptyLock(path.join(lock, owners[0]));
      // A live lock always has a unique marker. Removing an empty directory
      // cannot remove a successor whose marker arrived after our read.
      if (!owners.length || stale) removeEmptyLock(lock);
      try { fs.renameSync(stage, lock); }
      catch (retry) {
        if (!['EEXIST', 'ENOTEMPTY', 'EPERM', 'EACCES'].includes(retry.code)) throw retry;
        throw Object.assign(new Error('player store writer busy'), { code: 'STORE_BUSY' });
      }
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      // Name-bound, empty-only removal, never check-then-claim: our marker
      // name is unique, so a successor's marker misses by name (ENOENT,
      // swallowed) and the lock dir itself refuses removal while non-empty
      // (ENOTEMPTY). A reclaim interleaving between the two ops therefore
      // cannot be stolen, and a missing lock must never mask the result
      // of the work this lease protected.
      try { removeEmptyLock(path.join(lock, owner)); } catch { /* a leaked lease stays reclaimable by PID */ }
      try { removeEmptyLock(lock); } catch { /* a leaked lease stays reclaimable by PID */ }
    };
  } catch (error) {
    // Cleanup must never replace the acquire failure: STORE_BUSY drives
    // the caller's retry loop, so its identity has to survive.
    try { removeEmptyLock(path.join(stage, owner)); } catch { /* keep the original error */ }
    try { removeEmptyLock(stage); } catch { /* keep the original error */ }
    throw error;
  }
}

module.exports = { acquireStoreWriter };
