// meta save section, moved out of saveSystem.js (STRUCT-SPLIT-SAVE-SECTIONS).
// Zero behaviour change: bodies are the host methods verbatim with this. -> save.;
// saveSystem.js keeps one-line delegates.

import { CURRENT_VERSION } from '../migrations.js';
import { isSimWindow } from '../../world/simWindow.js';
export function serializeMeta(save) {
    const m = save.state.meta;
    return {
      version: CURRENT_VERSION,
      seed: m.seed,
      playtimeS: Math.floor(m.playtimeS || 0),
      createdAt: m.createdAt || '',
      lastSavedAt: new Date().toISOString(),
      ...(isSimWindow(m.simWindow) ? { simWindow: m.simWindow } : null),
    };
  }

export function restoreMeta(save, m) {
    if (!m) return;
    const meta = save.state.meta;
    if (typeof m.seed === 'number') meta.seed = m.seed >>> 0;
    // Finite, non-negative, and bounded — a corrupt 1e308/negative playtime corrupts the
    // HUD readout and any cadence derived from it.
    if (Number.isFinite(m.playtimeS) && m.playtimeS >= 0 && m.playtimeS < 1e9) meta.playtimeS = m.playtimeS;
    // Older saves name no window. The flight then takes the one it is opened in.
    if (isSimWindow(m.simWindow)) meta.simWindow = m.simWindow;
    else delete meta.simWindow;
    if (m.createdAt) meta.createdAt = m.createdAt;
    if (m.lastSavedAt) meta.lastSavedAt = m.lastSavedAt;
    meta.version = CURRENT_VERSION;
  }

export function restoreSimClock(save, data) {
    const state = save.state;
    const entities = data && data.entities;
    const simTime = entities && entities.simTime;
    const tick = entities && entities.tick;
    state.simTime = Number.isFinite(simTime) && simTime >= 0 ? simTime : 0;
    state.tick = Number.isFinite(tick) && tick >= 0 ? Math.floor(tick) : 0;
    state.accumulator = 0;
    state.days = Math.max(0, Math.floor(state.simTime / 600));
  }
