// TRAITS-UI-1 — the plain-word tags a part earns from the ship sheet's own deltas.
//
// One job: turn `shipStatDelta()` rows into one or two short words a player can read on a gear
// row ("+Firepower", "−Handling"). This module never derives a stat: it takes the delta list the
// one stat model already produced. The same helper feeds the Swarm refit's row tags, its detail
// line and the Shipworks comparison chips, so no surface can invent a second vocabulary.
//
// `traitPreview()` is the "fit with and without the item" call the packet asks for. It reads
// `shipStatSheet()` twice — before and after — and returns both sheets plus the delta in tenths.
// A caller that wants the ghost bars mounts the BEFORE sheet and paints the DELTA on it; a caller
// that wants the tags reads `tags`. Nothing here touches tuning, the sim or a screen.

import { shipStatDelta, shipStatSheet } from './shipStats.js';

const DEFAULT_LIMIT = 2;

function toneFor(delta) {
  return delta > 0 ? 'gain' : (delta < 0 ? 'loss' : 'same');
}

/** The signed tenths as the words a row prints: `+0.6`, `−0.4`. */
export function signedTenthsText(delta) {
  const tenths = Math.round(Number(delta) || 0);
  if (!tenths) return '';
  const sign = tenths > 0 ? '+' : '\u2212';
  return `${sign}${(Math.abs(tenths) / 10).toFixed(1)}`;
}

/**
 * The one or two strongest moves, said as traits. Sorted by size, so a part that mostly raises
 * Firepower and slightly lowers Handling reads `+Firepower · −Handling`. A wash returns an empty
 * list: the caller decides whether to say "No trait change" or stay quiet.
 *
 * @param {Array<{id:string,label:string,delta:number,tone?:string}>} deltaRows `shipStatDelta()` rows
 * @param {{limit?: number}} [options]
 * @returns {Array<{id:string,label:string,text:string,detail:string,tone:string,delta:number}>}
 */
export function traitTagsForDelta(deltaRows, { limit = DEFAULT_LIMIT } = {}) {
  const rows = (Array.isArray(deltaRows) ? deltaRows : [])
    .filter((row) => row && Number.isFinite(Number(row.delta)) && Number(row.delta) !== 0)
    .slice()
    .sort((a, b) => Math.abs(Number(b.delta)) - Math.abs(Number(a.delta)));
  const max = Math.max(0, Math.min(6, Number.isInteger(limit) ? limit : DEFAULT_LIMIT));
  return rows.slice(0, max).map((row) => {
    const delta = Math.round(Number(row.delta));
    const sign = delta > 0 ? '+' : '\u2212';
    const label = String(row.label || row.id || '');
    return Object.freeze({
      id: String(row.id || label),
      label,
      text: `${sign}${label}`,
      detail: `${sign}${(Math.abs(delta) / 10).toFixed(1)} ${label}`,
      tone: toneFor(delta),
      delta,
    });
  });
}

/** `+Firepower · −Handling`, or `''` for a wash. */
export function traitTagsText(tags) {
  return (Array.isArray(tags) ? tags : []).map((tag) => tag && tag.text).filter(Boolean).join(' \u00b7 ');
}

/**
 * A fittings array with one hardpoint changed. `defId` null/absent empties the slot (a strip).
 * The array is copied; the caller's fit is never mutated.
 */
export function fittingsWithSlot(fittings, slotIndex, defId = null) {
  const index = Number.isInteger(slotIndex) ? slotIndex : Number(slotIndex);
  if (!Number.isInteger(index) || index < 0) return Array.isArray(fittings) ? fittings.slice() : [];
  const next = (Array.isArray(fittings) ? fittings : []).map((entry) => entry || null);
  while (next.length <= index) next.push(null);
  next[index] = defId || null;
  return next;
}

/**
 * The ship sheet with and without one part, and the tags its move earns.
 *
 * @param {object} input
 * @param {string} input.shipId
 * @param {Array} input.fittings the live fit
 * @param {object|null} [input.player]
 * @param {number} input.slotIndex
 * @param {string|null} [input.defId] the part to fit; null/absent strips the slot
 * @returns {null | {before: object, after: object, afterFittings: Array, delta: Array, tags: Array}}
 */
export function traitPreview({ shipId, fittings, player = null, slotIndex, defId = null } = {}) {
  if (!shipId || !Number.isInteger(Number(slotIndex))) return null;
  const before = shipStatSheet({ shipId, fittings, player });
  if (!before) return null;
  const afterFittings = fittingsWithSlot(fittings, Number(slotIndex), defId);
  const after = shipStatSheet({ shipId, fittings: afterFittings, player });
  if (!after) return null;
  const delta = shipStatDelta(before, after);
  return Object.freeze({
    before,
    after,
    afterFittings,
    delta,
    tags: traitTagsForDelta(delta),
  });
}
