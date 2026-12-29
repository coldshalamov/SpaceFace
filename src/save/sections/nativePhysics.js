// nativePhysics save section, moved out of saveSystem.js (STRUCT-SPLIT-SAVE-SECTIONS).
// Zero behaviour change: bodies are the host methods verbatim with this. -> save.;
// saveSystem.js keeps one-line delegates.

import { workNowMs } from '../writer.js';
export function serializeNativePhysics(save) {
    const timings = save._activePacedSave?.liveQuickCapture?.serializerTimings;
    const started = timings ? workNowMs() : 0;
    const physics = save._callSerialize('physics');
    if (timings) timings.push({ key: 'physics.export', ms: workNowMs() - started });
    return physics;
  }
