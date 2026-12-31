// src/ui/fightGlass.js — in a fight the glass shows ranges as pips, never units.
// "In a fight" is Swarm always, or Adventure while hud.js paints
// data-hud-attention="fight" on the HUD root / document.body (hudAttention.js).
import { WEAPON_BY_ID, mountCooldownS, usesOrdnance } from '../data/weapons.js';
import { effectiveTetherMaxLength } from '../combat/attachments.js';
import { STANDARD_LINE } from './line/model.js';
import { isSwarmGlass } from './swarmGlass.js';

export const RANGE_PIP_CLOSING_FAST = 60;
export const EDGE_ARROW_FAR_WU = 1600;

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
      const r = Number(w.range ?? WEAPON_BY_ID.get(w.defId)?.range);
      if (Number.isFinite(r) && r > best) best = r;
    }
  }
  return best > 0 ? best : 320;
}

// Where the sight is drawn: the centred combat-stick sight, the pad's projected aim point, else
// the mouse pointer (the same order uiRoot's reticle uses). Null when there is no sight on screen.
export function reticleScreenPoint(input, projections, world, screen) {
  if (!input) return null;
  const w = projections.width, h = projections.height;
  if (input.autoFire) { screen.x = w / 2; screen.y = h / 2; return screen; }
  const aim = input.aimWorld;
  if ((input.aimFromStick || input.viewAimHeld) && aim && Number.isFinite(aim.x) && Number.isFinite(aim.z)) {
    world.x = aim.x; world.y = Number.isFinite(aim.y) ? aim.y : 0; world.z = aim.z;
    const at = projections.project(world, screen);
    if (!at || at.behind || !Number.isFinite(at.x) || !Number.isFinite(at.y)) return null;
    // The sight pins to the glass edge when the pad aims past it (uiRoot): the words follow it.
    at.x = Math.min(Math.max(0, at.x), Math.max(0, w));
    at.y = Math.min(Math.max(0, at.y), Math.max(0, h));
    return at;
  }
  const ptr = input.pointerScreen;
  if (!ptr || !ptr.active || !Number.isFinite(ptr.x) || !Number.isFinite(ptr.y)) return null;
  screen.x = ptr.x; screen.y = ptr.y;
  return screen;
}

// A selection is also used for information. Only a live firing solution
// should put a warning under the pilot's sight.
export function aimedGunWarning(player, target, truth, denial) {
  if (!target?.alive || truth?.manualAimAuthoritative || target.id == null
      || target.id !== truth?.effectiveGunTargetId) return '';
  if (denial?.by === 'shield-panel') return 'Shield wall';
  if (denial?.by === 'body') return 'Shot blocked';
  if (!player?.pos || !target.pos || !player.data?.weapons?.length) return '';
  const dx = target.pos.x - player.pos.x, dz = target.pos.z - player.pos.z;
  const dy = (target.pos.y || 0) - (player.pos.y || 0);
  const reach = gunRangeWu(player) + (target.radius || 0);
  return dx * dx + dy * dy + dz * dz > reach * reach ? 'Close in' : '';
}

// Show one small stroke only through a real pause in the whole battery.
// Rapid fire and beams have their own visible rhythm. Do not infer a timer
// from catalog rates: a spin-up or Swarm modifier can change it mid-shot.
export function gunRecoveryFraction(player, now) {
  const weapons = player?.data?.weapons;
  if (!Array.isArray(weapons)) return null;
  let next = Infinity, recovery = null;
  for (const w of weapons) {
    if (!w) continue;
    const def = WEAPON_BY_ID.get(w.defId), left = mountCooldownS(w, now);
    if (w.continuous || def?.continuous || def?.emergentPrimitive) return null;
    if (usesOrdnance(def, w)) {
      if ((w.tracking || def?.tracking) === 'homing' && !(player.data.combat?.lockProgress >= 1)) continue;
      const cost = w.energyCost ?? def?.energyCost;
      if (left > 0 || !(cost > 0 && player.cap >= 0 && player.cap < cost)) return null;
      if (next === Infinity) recovery = Math.max(recovery || 0, player.cap / cost);
    } else {
      const interval = w._shotInterval;
      if (!(interval >= 0.5 && left > 0 && left <= interval)) return null;
      if (left < next) {
        next = left;
        recovery = 1 - next / interval;
      }
    }
  }
  return recovery;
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
