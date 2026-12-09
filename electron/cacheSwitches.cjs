'use strict';

const fs = require('fs');
const path = require('path');

// Chromium keeps both caches in the launch profile (userData): the HTTP
// disk cache beside the GPU program cache. Sizing the disk cache for the
// shipped library makes a relaunch pay only decode, never transport; the
// 256 MB GPU program cache keeps the driver's compiled shaders between
// launches so a second launch does not rebuild them behind the loading
// card. Isolated-evidence launches keep their own throwaway profile, so
// they get the same sizes — the profile differs, not the switch.
const DISK_CACHE_SIZE = String(1024 * 1024 * 1024);
const GPU_PROGRAM_CACHE_SIZE_KB = '262144';

function cacheSwitches({ isolatedEvidence } = {}) {
  void isolatedEvidence;
  return [
    ['disk-cache-size', DISK_CACHE_SIZE],
    ['gpu-program-cache-size-kb', GPU_PROGRAM_CACHE_SIZE_KB],
  ];
}

// Warm/cold state of the GPU program cache for the launch receipt: warm
// when a previous launch left compiled shaders on disk (bytes > 0), cold
// on a first launch or an empty/missing cache. Never throws — a stat
// failure must not cost the launch its server-ready receipt.
function summarizeGpuCache(userDataPath) {
  if (!userDataPath) return { gpuCache: 'cold', bytes: 0 };
  let bytes = 0;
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
            bytes += fs.statSync(entryPath).size;
          } catch {
            // A file vanishing mid-scan just contributes nothing.
          }
        }
      }
    }
  } catch {
    return { gpuCache: 'cold', bytes: 0 };
  }
  return { gpuCache: bytes > 0 ? 'warm' : 'cold', bytes };
}

module.exports = {
  DISK_CACHE_SIZE,
  GPU_PROGRAM_CACHE_SIZE_KB,
  cacheSwitches,
  summarizeGpuCache,
};
