// powerHandlers vfx event handlers, moved out of vfx.js (STRUCT-SPLIT-VFX-HANDLERS-COMBAT).
// Zero behaviour change: bodies are the host methods verbatim with this. -> vfx.;
// vfx.js keeps one-line delegates; subscriptions dispatch through them.

import { worldNowFor } from '../../worldFrame.js';
export function onLawHeatScan(vfx, payload) {
    vfx._wakeVfx('lawHeatTelegraph');
    if (!vfx._lawHeatTelegraph) return false;
    vfx._lawHeatWakeSeq = (vfx._lawHeatWakeSeq | 0) + 1;
    vfx._lawHeatQuietEmpty = false;
    const p = payload && typeof payload === 'object' ? { ...payload } : {};
    const state = vfx.state;
    // Resolve scanned hull position from authoritative entity truth when the payload omits pos.
    if (!(p.pos && Number.isFinite(p.pos.x) && Number.isFinite(p.pos.z))) {
      const targetId = p.targetId != null
        ? p.targetId
        : (state && state.playerId != null ? state.playerId : null);
      if (p.targetId == null && targetId != null) p.targetId = targetId;
      const ent = targetId != null ? vfx._ent(targetId) : null;
      if (ent && ent.pos) p.pos = { x: ent.pos.x || 0, z: ent.pos.z || 0 };
    } else if (p.targetId == null && state && state.playerId != null) {
      p.targetId = state.playerId;
    }
    const nowS = state && Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : vfx._t || 0;
    return vfx._lawHeatTelegraph.acceptScan(p, nowS);
  }

export function onPickup(vfx, p) {
    // Native ActionVfx handles successful pickup receipts.
  }
