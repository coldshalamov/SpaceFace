// src/ui/fightGlass.js — in a fight the glass shows ranges as pips, never units.
// "In a fight" is Swarm always, or Adventure while hud.js paints
// data-hud-attention="fight" on the HUD root / document.body (hudAttention.js).
import { WEAPONS } from '../data/weapons.js';
import { effectiveTetherMaxLength } from '../combat/attachments.js';
import { STANDARD_LINE } from './line/model.js';
import { isSwarmGlass } from './swarmGlass.js';

export const RANGE_PIP_CLOSING_FAST = 60;
export const EDGE_ARROW_FAR_WU = 1600;

const WEAPON_RANGE_BY_ID = new Map(WEAPONS.map((d) => [d.id, d.range]));

export function fightGlassOn(state, el = (typeof document !== 'undefined' ? document.body : null)) {
  return isSwarmGlass(state) || el?.getAttribute?.('data-hud-attention') === 'fight';
}

/** The pilot's longest gun reach, straight from the fitted weapons (no clamping). */
export function gunRangeWu(player) {
  let best = 0;
  const weapons = player?.data?.weapons;
  if (Array.isArray(weapons)) {
    for (const w of weapons) {
      if (!w) continue;
      const r = Number(w.range ?? WEAPON_RANGE_BY_ID.get(w.defId));
      if (Number.isFinite(r) && r > best) best = r;
    }
  }
  return best > 0 ? best : 320;
}

export function ropeReachWu(player, state) {
  return effectiveTetherMaxLength(STANDARD_LINE, player, state);
}

/** 3: guns reach it. 2: inside twice the Rope. 1: far. */
export function rangePipCount(distWu, gunWu, ropeWu) {
  const dist = Number(distWu);
  if (dist <= gunWu) return 3;
  if (dist <= 2 * ropeWu) return 2;
  return 1;
}

/** Edge-arrow length: 26px at gun range, 14px at far range, linear between. */
export function edgeArrowLengthPx(distWu, gunWu, farWu = EDGE_ARROW_FAR_WU) {
  const dist = Number(distWu);
  const gun = Number(gunWu);
  const far = Number(farWu);
  if (dist <= gun) return 26;
  if (dist >= far) return 14;
  const span = far - gun;
  const t = span > 0 ? (dist - gun) / span : 1;
  const clamped = Math.max(0, Math.min(1, t));
  return Math.round((26 + (14 - 26) * clamped) * 2) / 2;
}
