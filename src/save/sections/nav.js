// nav save section, moved out of saveSystem.js (STRUCT-SPLIT-SAVE-SECTIONS).
// Zero behaviour change: bodies are the host methods verbatim with this. -> save.;
// saveSystem.js keeps one-line delegates.

import { navString } from '../slotCard.js';
import { clonePlain, navEntityId, sanitizeNavState } from '../sanitize.js';
export function serializeNav(save, links) {
    return sanitizeNavState(navWithStableEntityIdentity(save.state, links));
  }

export function restoreNav(save, d) {
    const restored = sanitizeNavState(d, { forRestore: true });
    save.state.nav = restored;
    if (save.bus && typeof save.bus.emit === 'function') {
      save.bus.emit('nav:waypoint', restored.waypoint || null);
      if (restored.autopilot && restored.autopilot.status === 'rendezvous-replot') {
        save.bus.emit('toast', { text: 'Replot the recovery course — the saved burn was chasing a moving ship.', kind: 'info', ttl: 4 });
      }
    }
  }

export function restoreTrackedMissionFromNav(save) {
    const wp = save.state.nav && save.state.nav.waypoint;
    const ui = save.state.ui;
    if (!ui || !wp || wp.kind !== 'mission' || wp.missionId == null) return;
    const active = save.state.missions && save.state.missions.active;
    if (Array.isArray(active) && active.some((m) => m && m.id === wp.missionId && m.status === 'active')) {
      ui.trackedMissionId = wp.missionId;
    }
  }

function navWithStableEntityIdentity(state, links) {
  const nav = clonePlain(state?.nav || {});
  // Distress scenes are transient and their live coordinator is not saved. Retain
  // the destination they borrowed without changing the pilot's current live mark.
  // Resolve one owned lease only; another transient mark is rejected below.
  if (nav.waypoint?.kind === 'distress_assist') {
    const live = state.encounterDirector?.live?.[nav.waypoint.encounterId];
    nav.waypoint = live?.script === 'distress' && live.id === nav.waypoint.encounterId
      && live.data?.markSaved === true ? clonePlain(live.data.previousWaypoint) : null;
  }
  for (const target of [nav.waypoint, nav.autopilot]) {
    if (!target || typeof target !== 'object') continue;
    // The stamped bind is the truth — it was proven at arm time and re-proven every tick.
    // Reading the durable id off the stamp keeps the save honest after the bound body
    // rematerializes: targetEntityId can still name a dead slot, or worse a recycled occupant
    // whose record would persist a wrong-body bind (review).
    const stableKey = navString(target.stable && target.stable.key);
    if (stableKey && stableKey.startsWith('record:')) {
      const recordId = navString(stableKey.slice('record:'.length));
      if (recordId) {
        target.targetWorldRecordId = recordId;
        continue;
      }
    }
    const runtimeId = navEntityId(target.targetEntityId);
    if (!runtimeId) continue;
    let entity = state?.entities?.get?.(target.targetEntityId) || null;
    if (!entity && /^\d+$/.test(runtimeId)) entity = state?.entities?.get?.(Number(runtimeId)) || null;
    if (entity) entity = links?.carriers.get(entity.id) || entity;
    const worldRecordId = navString(entity?.data?.worldRecordId);
    if (worldRecordId) target.targetWorldRecordId = worldRecordId;
  }
  return nav;
}
