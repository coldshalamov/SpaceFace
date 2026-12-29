// worldNews save section, moved out of saveSystem.js (STRUCT-SPLIT-SAVE-SECTIONS).
// Zero behaviour change: bodies are the host methods verbatim with this. -> save.;
// saveSystem.js keeps one-line delegates.

import { clonePlain } from '../sanitize.js';
export function serializeWorldNews(save) {
    const bag = save.state.worldNews;
    if (!bag || typeof bag !== 'object') return null;
    const pickMap = (value) => (value && typeof value === 'object' && !Array.isArray(value))
      ? clonePlain(value)
      : null;
    return {
      schemaVersion: 1,
      markers: Array.isArray(bag.markers)
        ? clonePlain(bag.markers.filter((row) => row && row.id).slice(-48))
        : [],
      starved: pickMap(bag.starved) || {},
      sectorSnap: pickMap(bag.sectorSnap),
      claimLegs: pickMap(bag.claimLegs),
      // Older bulletins can carry nested details. The writer may encode
      // them after flight resumes, so detach the bounded rows at capture.
      dockLines: Array.isArray(bag.dockLines) ? clonePlain(bag.dockLines.slice(-12)) : [],
      lastDigest: Number.isFinite(bag.lastDigest) ? bag.lastDigest : null,
      legendDay: Number.isFinite(bag.legendDay) ? bag.legendDay : null,
    };
  }

export function restoreWorldNews(save, raw) {
    const state = save.state;
    state.worldNews = {};
    if (!raw || typeof raw !== 'object') return;
    const bag = state.worldNews;
    if (Array.isArray(raw.markers)) {
      bag.markers = raw.markers
        .filter((row) => row && typeof row === 'object' && typeof row.id === 'string')
        .slice(-48)
        .map((row) => clonePlain(row));
    }
    if (raw.starved && typeof raw.starved === 'object' && !Array.isArray(raw.starved)) {
      bag.starved = clonePlain(raw.starved);
    }
    if (raw.sectorSnap && typeof raw.sectorSnap === 'object') bag.sectorSnap = clonePlain(raw.sectorSnap);
    if (raw.claimLegs && typeof raw.claimLegs === 'object') bag.claimLegs = clonePlain(raw.claimLegs);
    if (Array.isArray(raw.dockLines)) bag.dockLines = raw.dockLines.slice(-12);
    if (Number.isFinite(raw.lastDigest)) bag.lastDigest = raw.lastDigest;
    if (Number.isFinite(raw.legendDay)) bag.legendDay = raw.legendDay;
    // The chart lives on the page, outside the worker's state. Stage only the
    // restored fields there until save:restoreCommitted accepts this load.
    save.bus?.emit('save:worldNewsRestored', bag);
  }
