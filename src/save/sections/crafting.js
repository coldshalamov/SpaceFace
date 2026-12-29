// crafting save section, moved out of saveSystem.js (STRUCT-SPLIT-SAVE-SECTIONS).
// Zero behaviour change: bodies are the host methods verbatim with this. -> save.;
// saveSystem.js keeps one-line delegates.

import { clonePlain } from '../sanitize.js';
export function serializeCrafting(save) {
    return clonePlain(save.state.crafting || { queues: {} });
  }

export function restoreCrafting(save, d) {
    const payload = d || { queues: {} };
    const sys = save.registry && save.registry.get && save.registry.get('crafting');
    if (sys && typeof sys.deserialize === 'function') {
      // SFQ-B228: through the wrapper so a throw names the region on the receipt.
      save._callDeserialize('crafting', payload);
      return;
    }
    save.state.crafting = clonePlain(payload);
  }
