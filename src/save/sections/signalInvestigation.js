// signalInvestigation save section, moved out of saveSystem.js (STRUCT-SPLIT-SAVE-SECTIONS).
// Zero behaviour change: bodies are the host methods verbatim with this. -> save.;
// saveSystem.js keeps one-line delegates.

import { clonePlain } from '../sanitize.js';
import { normalizeSurveyMemory } from '../../data/surveyCartography.js';
export function serializeSignalInvestigation(save) {
    const snapshot = save._callSerialize('scanner');
    if (snapshot) return snapshot;
    // Scanner owns this saved namespace; headless/absent-owner captures use the same shelf.
    return { ...clonePlain(save.state.signalInvestigation || {}),
      wreckSurvey: save._callSerialize('scanReveal') || normalizeSurveyMemory(save.state.scanReveal) };
  }

export function restoreSignalInvestigation(save, data) {
    if (save.registry?.get?.('scanner')) save._callDeserialize('scanner', data);
    else {
      save.state.signalInvestigation = clonePlain(data || {});
      save._callDeserialize('scanReveal', data?.wreckSurvey);
    }
  }
