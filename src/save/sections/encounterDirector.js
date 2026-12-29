// encounterDirector save section, moved out of saveSystem.js (STRUCT-SPLIT-SAVE-SECTIONS).
// Zero behaviour change: bodies are the host methods verbatim with this. -> save.;
// saveSystem.js keeps one-line delegates.

import { clonePlain } from '../sanitize.js';
import { SAVE_MEMORY_MAX_BYTES, SAVE_MEMORY_TEXT_ENCODER } from './boundedMemory.js';
export function serializeEncounterDirector(save) {
    const d = save.state.encounterDirector;
    if (!d || typeof d !== 'object') return {};
    const nestVisit = save.helpers?.captureNestVisit ? save.helpers.captureNestVisit() : d.nestVisit;
    const snapshot = clonePlain({
      ...(nestVisit !== undefined ? { nestVisit } : {}),
      named: d.named || {},
      receipts: Array.isArray(d.receipts) ? d.receipts.slice(-12) : [],
      cooldowns: d.cooldowns || {},
      stats: d.stats || {},
    });
    save.registry?.get('encounterDirector')?.projectEncounterStats(snapshot.stats);
    const fences = snapshot.stats.fences;
    if (fences?.byId && !save._rollbackCaptureActive) {
      const rows = Object.entries(fences.byId).sort((a, b) =>
        (a[1]?.lastChangeEpoch || 0) - (b[1]?.lastChangeEpoch || 0)
        || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      for (const [id] of rows) {
        if (SAVE_MEMORY_TEXT_ENCODER.encode(JSON.stringify(fences)).byteLength <= SAVE_MEMORY_MAX_BYTES.fences) break;
        delete fences.byId[id];
      }
    }
    return snapshot;
  }
