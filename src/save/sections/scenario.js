// scenario save section, moved out of saveSystem.js (STRUCT-SPLIT-SAVE-SECTIONS).
// Zero behaviour change: bodies are the host methods verbatim with this. -> save.;
// saveSystem.js keeps one-line delegates.

import { clonePlain } from '../sanitize.js';
export function restoreScenario(save, d) {
    const sys = save.registry && save.registry.get && save.registry.get('scenarioRuntime');
    if (sys && typeof sys.deserialize === 'function') {
      // SFQ-B228: through the wrapper so a throw names the region on the receipt.
      save._callDeserialize('scenarioRuntime', d);
      return;
    }
    if (d && typeof d === 'object') save.state.scenario = clonePlain(d);
  }
