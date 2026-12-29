// watchlist save section, moved out of saveSystem.js (STRUCT-SPLIT-SAVE-SECTIONS).
// Zero behaviour change: bodies are the host methods verbatim with this. -> save.;
// saveSystem.js keeps one-line delegates.

import { normalizeWatchlist } from '../watchlist.js';
export function serializeWatchlist(save) {
    return normalizeWatchlist(save.state && save.state.ui && save.state.ui.watchlist);
  }

export function restoreWatchlist(save, raw) {
    if (!save.state.ui || typeof save.state.ui !== 'object') save.state.ui = {};
    save.state.ui.watchlist = normalizeWatchlist(raw);
  }
