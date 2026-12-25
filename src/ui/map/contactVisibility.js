import { playerSensorBlock } from '../../systems/scannerReadModel.js';

/* Inside a nebula the scanner really does wash out (hazardLanguage: "sensors wash out"). Presentation
   only - detection, AI sensors and targeting are untouched. Contacts inside 45 % of the radar range
   read normally; between 45 % and 75 % they fade to unknown ghost marks (no identity, no colour);
   beyond 75 % they vanish. Stations and gates are charted, not sensed, and keep their marks. */
export const NEBULA_VEIL_GHOST_FRACTION = 0.45;
export const NEBULA_VEIL_HIDE_FRACTION = 0.75;
export const VEIL_CLEAR = 0;
export const VEIL_GHOST = 1;
export const VEIL_HIDDEN = 2;

/**
 * Dead or jammed sensor bank. Sensed marks leave the scope: ships, wrecks,
 * pickups, pings, and the firing lead. Charted stations, gates, the belt,
 * and the plotted waypoint stay — those are not the sensor board.
 */
export function radarBoardBlind(state, player) {
  const who = player || (state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null);
  return playerSensorBlock(state, who) != null;
}

/** True while the player's current hazard read is a nebula (sector hazard or nebula_fog zone). */
export function nebulaVeilActive(state) {
  const read = state && state.ui && state.ui.hazardRead;
  if (!read || (read.type !== 'nebula' && read.type !== 'nebula_fog')) return false;
  // A read stamped in another sector is stale: the veil applies only inside a nebula of THIS sector.
  const here = state.world && state.world.currentSectorId;
  return !(read.sectorId && here && read.sectorId !== here);
}

/** Veil band for a contact at `distanceSq` on a radar of `rangeSq` (squared WU). */
export function nebulaVeilBand(distanceSq, rangeSq) {
  if (!(rangeSq > 0)) return VEIL_CLEAR;
  const ghostSq = rangeSq * NEBULA_VEIL_GHOST_FRACTION * NEBULA_VEIL_GHOST_FRACTION;
  if (distanceSq <= ghostSq) return VEIL_CLEAR;
  const hideSq = rangeSq * NEBULA_VEIL_HIDE_FRACTION * NEBULA_VEIL_HIDE_FRACTION;
  return distanceSq <= hideSq ? VEIL_GHOST : VEIL_HIDDEN;
}

/**
 * Visibility of one chart mark (a feature or a remembered track) under the live
 * sensor state — the per-mark form of `chartContactRead` for the chart layers
 * (src/ui/chart/chartLayers.js). Charted marks (stations, gates, terrain,
 * rock fields, hazards) pass `charted: true` and always keep their identity:
 * they are charted, not sensed. A sensed mark is hidden while the sensor bank
 * is blind, hidden past the nebula veil's hide fraction, and a ghost (visible,
 * no identity) inside the veil's ghost band. Sensor RANGE is deliberately not
 * applied here: a remembered track past range is memory the chart shows faded,
 * not a fresh return — live sensed marks gate on range through
 * `chartContactRead(...).sees` at observation time, as the screen already does.
 */
export function chartContactVisibility(state, player, target, { charted = false } = {}) {
  if (charted) return Object.freeze({ visible: true, ghost: false, identity: true, band: 'charted' });
  if (radarBoardBlind(state, player)) {
    return Object.freeze({ visible: false, ghost: false, identity: false, band: 'blind' });
  }
  const pos = target && (target.pos || target.position || target);
  const who = player || (state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null);
  const from = who && who.pos;
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z) || !from) {
    return Object.freeze({ visible: true, ghost: false, identity: true, band: 'clear' });
  }
  if (!nebulaVeilActive(state)) {
    return Object.freeze({ visible: true, ghost: false, identity: true, band: 'clear' });
  }
  const range = Number(state?.ui?.radarRange) || 4000;
  const rangeSq = range * range;
  const dx = pos.x - from.x;
  const dz = pos.z - from.z;
  const band = nebulaVeilBand(dx * dx + dz * dz, rangeSq);
  if (band === VEIL_HIDDEN) return Object.freeze({ visible: false, ghost: false, identity: false, band: 'veil-hidden' });
  if (band === VEIL_GHOST) return Object.freeze({ visible: true, ghost: true, identity: false, band: 'veil-ghost' });
  return Object.freeze({ visible: true, ghost: false, identity: true, band: 'clear' });
}

/** Identity is available only for a fresh, unobscured sensor return. */
export function chartContactRead(state, player) {
  const blind = radarBoardBlind(state, player);
  const veil = nebulaVeilActive(state);
  const range = Number(state?.ui?.radarRange) || 4000;
  const rangeSq = range * range;
  return {
    key: `${blind}:${veil}:${range}`,
    sees(entity) {
      if (blind || !player?.pos || !entity?.pos) return false;
      const dx = entity.pos.x - player.pos.x;
      const dz = entity.pos.z - player.pos.z;
      const distanceSq = dx * dx + dz * dz;
      return distanceSq <= rangeSq && (!veil || nebulaVeilBand(distanceSq, rangeSq) === VEIL_CLEAR);
    },
  };
}
