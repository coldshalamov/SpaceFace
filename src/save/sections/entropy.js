// entropy save section, moved out of saveSystem.js (STRUCT-SPLIT-SAVE-SECTIONS).
// Zero behaviour change: bodies are the host methods verbatim with this. -> save.;
// saveSystem.js keeps one-line delegates.

import { captureEntropy, restoreEntropy as restoreEntropyFromRegistry } from '../sectionRegistry.js';
export function serializeEntropy(save) {
    return captureEntropy(save);
  }

export function restoreEntropy(save, entropy) {
    restoreEntropyFromRegistry(save, entropy);
  }
