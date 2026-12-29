// screenMemory save section, moved out of saveSystem.js (STRUCT-SPLIT-SAVE-SECTIONS).
// Zero behaviour change: bodies are the host methods verbatim with this. -> save.;
// saveSystem.js keeps one-line delegates.

import { createScreenMemory } from '../../ui/screenMemory.js';
export function serializeScreenMemory(save) {
    return createScreenMemory(save.state).serialize();
  }

export function restoreScreenMemory(save, raw) {
    // SFQ-B228: not a registry system, so the wrapper cannot fetch it — annotate inline.
    try {
      createScreenMemory(save.state).deserialize(raw);
    } catch (err) {
      throw save._annotateRegion(err, 'screenMemory');
    }
  }
