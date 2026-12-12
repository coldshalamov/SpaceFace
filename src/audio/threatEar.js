import { queryNearbyEntities } from '../core/spatialQuery.js';

export const THREAT_EAR_CAP = 6;
/** Lock-hum envelope: a hunter locking you is heard (hum, then gun) out to this range. */
export const THREAT_EAR_RANGE_WU = 1600;
/** A locking shooter's routed shot sits at this share of its recipe gain, before distance falloff — under your own gun. */
export const LOCKING_GUN_GAIN = 0.45;
/** The generic discharge recipe an uncatalogued weapon falls back to; a locking shot on it is dropped, hum only. */
export const LOCKING_GUN_UNKNOWN_RECIPE = 'sfx_wpn_unclassified';
/** Rear lockers drop to this share of their hum pitch, alongside the rear muffling
 *  cutoff — redundant timbre over pan, so front/rear survives on one mono speaker.
 *  Front lockers keep full pitch; stereo pan is unchanged. */
export const THREAT_EAR_REAR_PITCH_RATE = 0.82;

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

/**
 * Ship-local bearing of a hostile locking you, but only in the band the ordinary
 * positional mix has already culled: beyond `hearingFarWu`, inside the lock-hum
 * envelope. Inside hearing the normal gun voice owns the shot; beyond the
 * envelope there is no lock hum to keep. Pure; `origin` is a world {x,z}.
 */
export function lockingGunBearing(player, owner, origin, hearingFarWu) {
  if (!player || !owner || !origin || player.alive === false || owner.alive === false) return null;
  if (!player.pos) return null;
  if (owner.id === player.id) return null;
  if (player.team != null && owner.team != null && owner.team === player.team) return null;
  const combat = owner.data?.combat;
  if (combat?.targetId !== player.id && combat?.lockTarget !== player.id) return null;
  const bearing = threatEarBearing(player, { pos: origin });
  const far = Number(hearingFarWu);
  if (!Number.isFinite(bearing.distance) || !(bearing.distance > far) || bearing.distance > THREAT_EAR_RANGE_WU) return null;
  return {
    ...bearing,
    pan: bearing.distance > 0 ? Math.max(-1, Math.min(1, bearing.right / bearing.distance)) : 0,
  };
}

/**
 * The routed shot for a locking gun beyond ordinary hearing: its own recipe at
 * its ship-local bearing, quieter than your own gun and falling off with range.
 * Unknown weapons resolve to null — the shot is dropped and only the lock hum
 * (threatEar voices, released when the lock ends) remains.
 */
export function resolveLockingGunCue(input = {}) {
  const { player, owner, origin, recipeId, hearingFarWu } = input;
  const id = String(recipeId || '');
  if (!id || id === LOCKING_GUN_UNKNOWN_RECIPE) return null;
  const bearing = input.bearing || lockingGunBearing(player, owner, origin, hearingFarWu);
  if (!bearing) return null;
  return {
    recipeId: id,
    pan: bearing.pan,
    distance: bearing.distance,
    gainScale: LOCKING_GUN_GAIN * clamp01(1 - bearing.distance / (THREAT_EAR_RANGE_WU + 200)),
  };
}
export function threatEarBearing(player, entity) {
  const dx = entity.pos.x - player.pos.x, dz = entity.pos.z - player.pos.z;
  const rot = Number(player.rot) || 0;
  const right = dx * -Math.sin(rot) + dz * Math.cos(rot);
  const forward = dx * Math.cos(rot) + dz * Math.sin(rot);
  const distance = Math.hypot(dx, dz);
  return {
    right, forward, distance,
    cutoff: forward < 0 ? 1500 : 6000,
    pitchRate: forward < 0 ? THREAT_EAR_REAR_PITCH_RATE : 1,
  };
}

export function createThreatEar(ctx, destination) {
  const voices = new Map(), scratch = [];
  const stop = voice => { try { voice.osc.stop(); } catch (_) {} for (const n of [voice.osc, voice.filter, voice.gain, voice.pan]) try { n.disconnect(); } catch (_) {} };
  return {
    voices,
    update(state, player, enabled = true) {
      const chosen = [];
      if (enabled && player && player.alive !== false && player.pos) {
        const fallback = state.entityIndex?.ships || state.entityList || [];
        for (const e of queryNearbyEntities(state, player.pos, THREAT_EAR_RANGE_WU, scratch, fallback)) {
          if (!e?.alive || e.type !== 'ship' || e.id === player.id || e.team === player.team || !e.pos) continue;
          const combat = e.data?.combat;
          if (combat?.targetId !== player.id && combat?.lockTarget !== player.id) continue;
          const bearing = threatEarBearing(player, e);
          if (bearing.distance <= THREAT_EAR_RANGE_WU) chosen.push({ e, bearing });
        }
        chosen.sort((a, b) => a.bearing.distance - b.bearing.distance || String(a.e.id).localeCompare(String(b.e.id)));
        chosen.length = Math.min(THREAT_EAR_CAP, chosen.length);
      }
      const live = new Set(chosen.map(v => v.e.id));
      for (const [id, voice] of voices) if (!live.has(id)) { stop(voice); voices.delete(id); }
      for (const { e, bearing } of chosen) {
        let v = voices.get(e.id);
        if (!v) {
          const osc = ctx.createOscillator(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
          const pan = typeof ctx.createPanner === 'function' ? ctx.createPanner() : ctx.createStereoPanner();
          const baseFreq = 96 + (Number(e.id) || 0) % 7 * 13;
          osc.type = 'triangle'; osc.frequency.value = baseFreq * bearing.pitchRate;
          filter.type = 'lowpass';
          gain.gain.value = 0;
          if ('panningModel' in pan || !pan.pan) {
            pan.panningModel = 'HRTF'; pan.distanceModel = 'inverse'; pan.refDistance = 1; pan.maxDistance = 8; pan.rolloffFactor = 1;
          }
          osc.connect(filter); filter.connect(gain); gain.connect(pan); pan.connect(destination); osc.start();
          v = { osc, filter, gain, pan, baseFreq, pitchRate: bearing.pitchRate }; voices.set(e.id, v);
        }
        const t = ctx.currentTime;
        v.filter.frequency.setTargetAtTime(bearing.cutoff, t, 0.08);
        if (bearing.pitchRate !== v.pitchRate) {
          v.pitchRate = bearing.pitchRate;
          v.osc.frequency.setTargetAtTime(v.baseFreq * v.pitchRate, t, 0.08);
        }
        v.gain.gain.setTargetAtTime(0.018 * Math.max(0, 1 - bearing.distance / 1800), t, 0.1);
        const x = bearing.right / 200, z = -bearing.forward / 200;
        if (v.pan.positionX) {
          v.pan.positionX.setTargetAtTime(x, t, 0.08); v.pan.positionY.setTargetAtTime(0, t, 0.08); v.pan.positionZ.setTargetAtTime(z, t, 0.08);
        } else if (v.pan.setPosition) v.pan.setPosition(x, 0, z);
        else if (v.pan.pan) v.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, x / 4)), t, 0.08);
      }
    },
    destroy() { for (const voice of voices.values()) stop(voice); voices.clear(); },
  };
}
