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
    return () => {
      fs.renameSync(lock, stage);
      removeEmptyLock(path.join(stage, owner));
      removeEmptyLock(stage);
    };
  } catch (error) {
    removeEmptyLock(path.join(stage, owner));
    removeEmptyLock(stage);
    throw error;
  }
}

module.exports = { acquireStoreWriter };
