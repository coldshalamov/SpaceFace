'use strict';

const fs = require('fs');
const path = require('path');

// Both caches live in the launch profile. The GPU program cache can
// reuse compatible driver binaries. A disk footprint alone cannot tell
// whether the driver accepted them on this launch.
const DISK_CACHE_SIZE = String(1024 * 1024 * 1024);
const GPU_PROGRAM_CACHE_SIZE_KB = '262144';

function cacheSwitches({ isolatedEvidence } = {}) {
  void isolatedEvidence;
  return [
    ['disk-cache-size', DISK_CACHE_SIZE],
    ['gpu-program-cache-size-kb', GPU_PROGRAM_CACHE_SIZE_KB],
  ];
}

// An empty index is created even without a cached program. Only payload
// files count as a warm profile. Keep reporting total bytes for diagnostics.
function summarizeGpuCache(userDataPath) {
  if (!userDataPath) return { gpuCache: 'cold', bytes: 0 };
  let bytes = 0;
  let payload = false;
  try {
    const pending = [path.join(String(userDataPath), 'GPUCache')];
    while (pending.length > 0) {
      const dir = pending.pop();
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        const entryPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          pending.push(entryPath);
        } else if (entry.isFile()) {
          try {
            const size = fs.statSync(entryPath).size;
            bytes += size;
            if (size > 0 && !/^(?:index|the-real-index|index-dir|lock)$/i.test(entry.name)) payload = true;
          } catch {
            // A file vanishing mid-scan just contributes nothing.
          }
        }
      }
    }
  } catch {
    return { gpuCache: 'cold', bytes: 0 };
  }
  return { gpuCache: payload ? 'warm' : 'cold', bytes };
}

module.exports = {
  DISK_CACHE_SIZE,
  GPU_PROGRAM_CACHE_SIZE_KB,
  cacheSwitches,
  summarizeGpuCache,
};
