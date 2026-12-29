// boundedMemory save section, moved out of saveSystem.js (STRUCT-SPLIT-SAVE-SECTIONS).
// Zero behaviour change: bodies are the host methods verbatim with this. -> save.;
// saveSystem.js keeps one-line delegates.

import { clonePlain } from '../sanitize.js';
import { DEFAULT_CONFIG as CHRONICLER_CONFIG, MAX_RETAINED_FACTS } from '../../chronicler/schema.js';
import { PROVENANCE_CHAIN_CAP, PROVENANCE_NODE_CAP, PROVENANCE_OPEN_INCIDENT_CAP } from '../../systems/provenanceLedger.js';
import { FENCES } from '../../data/fences.js';
export function serializeBoundedMemory(save, key) {
    const owner = key === 'provenance' ? 'provenanceLedger' : key;
    const snapshot = save._callSerialize(owner) || clonePlain(save.state[key] || {});
    if (save._rollbackCaptureActive) return snapshot;
    // Owners return detached snapshots. Never invoke the live archive's pruning policy here.
    const fields = key === 'chronicler'
      ? [['stories', 'updatedAt'], ['seen'], ['recallKeys'], ['profiles', 'lastAt'],
        ['legends', 'formedAt'], ['pending', 't']]
      : [['chains', 't', -1]]; // Provenance stores newest first, including same-tick chains.
    trimSaveMemory(snapshot, SAVE_MEMORY_MAX_BYTES[key], fields, () => {
      if (key === 'chronicler') {
        if (!snapshot.stories?.some(s => s.id === snapshot.activeWanted)) snapshot.activeWanted = null;
      } else {
        const ids = new Set((snapshot.chains || []).map(c => c.id));
        for (const [id, info] of Object.entries(snapshot.openIncidents || {})) {
          if (!ids.has(info.chainId)) delete snapshot.openIncidents[id];
        }
      }
    });
    return snapshot;
  }

// UTF-8 allowances per retained record, including its JSON keys and graph references.
// Reserve 1 MiB for the focused soak's non-memory state; this is not a cap on possessions
// or the physics snapshot. The independent import/write ceiling still covers the full save.
export const SAVE_MEMORY_MAX_BYTES = Object.freeze({
  chronicler: (MAX_RETAINED_FACTS + CHRONICLER_CONFIG.maxPending) * 1024
    + CHRONICLER_CONFIG.maxSeen * 128 + CHRONICLER_CONFIG.maxProfiles * 1024
    + CHRONICLER_CONFIG.maxLegends * 1024,
  provenance: PROVENANCE_CHAIN_CAP * (PROVENANCE_NODE_CAP * 1024 + 512)
    + PROVENANCE_OPEN_INCIDENT_CAP * 256,
  fences: FENCES.length * 1024,
});
export const SAVE_MEMORY_TEXT_ENCODER = new TextEncoder();

function trimSaveMemory(snapshot, maxBytes, fields, repair) {
  let size = SAVE_MEMORY_TEXT_ENCODER.encode(JSON.stringify(snapshot)).byteLength;
  if (size <= maxBytes) return;
  for (const [key, timeKey, tieOrder = 1] of fields) {
    const rows = snapshot[key];
    if (!Array.isArray(rows)) continue;
    const oldest = rows.map((row, index) => ({ row, index }))
      .sort((a, b) => (timeKey ? (a.row[timeKey] || 0) - (b.row[timeKey] || 0) : 0)
        || tieOrder * (a.index - b.index));
    const dropped = new Set();
    for (const { row, index } of oldest) {
      if (size <= maxBytes) break;
      dropped.add(index);
      size -= SAVE_MEMORY_TEXT_ENCODER.encode(JSON.stringify(row)).byteLength + (rows.length > dropped.size ? 1 : 0);
    }
    snapshot[key] = rows.filter((_, index) => !dropped.has(index));
    repair();
    if (size <= maxBytes) break;
  }
}
