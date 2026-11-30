// src/ui/station/icons.js — Orbital Command icon set.
// Hand-drawn line glyphs on a 24x24 grid, stroke = currentColor, so every icon
// inherits tile/text color and stays visually consistent (no emoji, no mixed weights).
// Each entry is the INNER svg markup; wrap() adds the <svg> frame.
//
// J05 (build_map §11.12) folded scattered icon vocabularies into this one file: the station's
// dock actions and status marks below, and the fit-tree slot glyphs (were Unicode, incl. a ⛴ ferry
// boat standing in for a starship hull). Two things it also took in are drawn elsewhere now, each in
// the instrument hand: the 14 faction crests (src/ui/orrery/crests.js) and the seven tab glyphs
// (src/ui/icons/stationGlyphs.js).
//
// This module is deliberately DEPENDENCY-FREE. It imports nothing — not `src/data/factions/`, not
// game state — so `_uilab.html` can import it directly and snapshot the *shipped* icons rather
// than a hand-copied duplicate that silently drifts.

const P = 'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';

const RAW = {
  // --- dock actions ---
  repair: `<path ${P} d="M14.5 4.2a3.8 3.8 0 0 0-4.9 4.9l-5 5a1.7 1.7 0 0 0 2.4 2.4l5-5a3.8 3.8 0 0 0 4.9-4.9l-2.2 2.2-2.1-.6-.6-2.1Z"/>`,
  repair: `<path ${P} d="M14.5 4.2a3.8 3.8 0 0 0-4.9 4.9l-5 5a1.7 1.7 0 0 0 2.4 2.4l5-5a3.8 3.8 0 0 0 4.9-4.9l-2.2 2.2-2.1-.6-.6-2.1Z"/>`,
  refuel: `<path ${P} d="M12 3.5c3 3.6 5 6.3 5 9.1a5 5 0 0 1-10 0c0-2.8 2-5.5 5-9.1Z"/><path ${P} d="M10 13.5a2.2 2.2 0 0 0 2.2 2.2" opacity="0.8"/>`,
  resupply: `<path ${P} d="M4 8.5 12 5l8 3.5-8 3.5Z"/><path ${P} d="M4 8.5v7L12 19l8-3.5v-7M12 12v7" opacity="0.85"/>`,
  undock: `<path ${P} d="M12 4.5 6.5 10M12 4.5 17.5 10M12 4.5V15"/><path ${P} d="M6 19h12" opacity="0.7"/>`,

  // --- misc / status ---
  credits: `<circle cx="12" cy="12" r="8" ${P}/><path ${P} d="M14.5 9.5a3 3 0 1 0 0 5" opacity="0.9"/>`,
  hull: `<path ${P} d="M12 3.5 19 6.5v5c0 4-3 7.3-7 8.5-4-1.2-7-4.5-7-8.5v-5Z"/>`,
  fuel: `<path ${P} d="M12 4c2.4 2.9 4 5 4 7.2a4 4 0 0 1-8 0C8 9 9.6 6.9 12 4Z"/>`,
  cargo: `<path ${P} d="M4 8.5 12 5l8 3.5-8 3.5Z"/><path ${P} d="M4 8.5v7L12 19l8-3.5v-7" opacity="0.85"/>`,
  info: `<circle cx="12" cy="12" r="8.2" ${P}/><path ${P} d="M12 11v5M12 8.2v.2" opacity="0.95"/>`,
  chevron: `<path ${P} d="m9 6 6 6-6 6"/>`,
  // Dismiss. The set previously had no close glyph, so panels reached for `undock` — a launch
  // arrow — and every chooser shipped with an up-arrow where its close button should be.
  close: `<path ${P} d="M7 7l10 10M17 7 7 17"/>`,
  // Locked hold. Marks cargo the player cannot sell (active-contract or story cargo) in the HUD
  // hold; replaces the 🔒 emoji, which rendered in a different visual language from every other
  // HUD mark and left the restriction unexplained.
  lock: `<rect x="5.5" y="10.5" width="13" height="9" rx="1.8" ${P}/><path ${P} d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/><path ${P} d="M12 14v2.4" opacity="0.85"/>`,
  spark: `<path ${P} d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M18 6l-2.5 2.5M6 18l2.5-2.5M18 18l-2.5-2.5" opacity="0.9"/>`,
  target: `<circle cx="12" cy="12" r="7.5" ${P}/><circle cx="12" cy="12" r="2.4" ${P}/><path ${P} d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>`,
  route: `<circle cx="5.5" cy="17.5" r="2.1" ${P}/><circle cx="18.5" cy="6.5" r="2.1" ${P}/><path ${P} stroke-dasharray="2 2.6" d="M7 16 17 8"/>`,
  clock: `<circle cx="12" cy="12" r="8" ${P}/><path ${P} d="M12 7.5V12l3 2"/>`,

  // --- status semantics (paired with SEMANTIC_PALETTE in ../accessibility.js) -------------------
  // These are the DOM/innerHTML channel. The palette also keeps a plain-text `icon` glyph for
  // textContent call sites — see the two-channel note in accessibility.js before swapping either.
  shield: `<path ${P} d="M12 3.6 19 6.4v5.2c0 4.2-3 7.6-7 8.8-4-1.2-7-4.6-7-8.8V6.4Z"/><path ${P} d="M8.5 10c2-1.6 5-1.6 7 0" opacity="0.75"/>`,
  energy: `<path ${P} d="M13.2 3.2 6.6 12.6h4.8l-1 8.2 7-9.4h-4.8Z"/>`,
  heat: `<path ${P} d="M12 3.4c1.8 2.6 4.8 5 4.8 8.8 0 3.6-2.2 6.2-4.8 7.4-2.6-1.2-4.8-3.8-4.8-7.4 0-2.4 1.2-4.4 2.6-5.8"/><path ${P} d="M12 12.4c1.2 1.2 1.8 2.4 1.8 3.8 0 1.8-1 2.8-1.8 3.4-.8-.6-1.8-1.6-1.8-3.4 0-1.2.6-2.4 1.8-3.8" opacity="0.8"/>`,
  danger: `<circle cx="12" cy="12" r="8.4" ${P}/><path ${P} d="M6.1 6.1 17.9 17.9"/>`,
  warning: `<path ${P} d="M12 4.2 19.8 19.2H4.2Z"/><path ${P} d="M12 9.4v4.4M12 16.8v.2"/>`,
  boost: `<path ${P} d="M6.4 6.2 12 12l-5.6 5.8M12.8 6.2 18.4 12l-5.6 5.8"/>`,

  // --- fit-tree slot types (were Unicode ◆ ▣ ⬡ ▦ ✦ ◎ and a ⛴ ferry boat for the hull) ----------
  slot_hull: `<path ${P} d="M12 3.4c2.8 2.4 5 6.2 5 11 0 2.4-.8 4.4-2.4 5.8H9.4c-1.6-1.4-2.4-3.4-2.4-5.8 0-4.8 2.2-8.6 5-11Z"/><path ${P} d="M8.2 11.6h7.6M9.2 15.8h5.6" opacity="0.75"/>`,
  slot_weapon: `<path ${P} d="M4 7.5v9M7 9h5.5v6H7ZM12.5 10.5h7v3h-7M19.5 8.5v7"/><path ${P} d="M4 12h3" opacity="0.75"/>`,
  slot_shield: `<path ${P} d="M6.5 19.5h11l-1.8-5h-7.4Z"/><path ${P} d="M4 12.5C4 7 7.6 4 12 4s8 3 8 8.5"/><path ${P} d="M7.5 12.5C7.5 8.8 9.5 7.2 12 7.2s4.5 1.6 4.5 5.3" opacity="0.75"/>`,
  slot_engine: `<path ${P} d="M8.2 4.2h7.6l2 9.2H6.2Z"/><path ${P} d="M9 13.4l-2.2 6.8h10.4L15 13.4M12 13.4v6.8" opacity="0.8"/>`,
  slot_cargo: `<path ${P} d="M4.4 8.2 12 4.4l7.6 3.8-7.6 3.8Z"/><path ${P} d="M4.4 8.2v7.6l7.6 3.8 7.6-3.8V8.2M12 12v7.6" opacity="0.85"/>`,
  slot_mining: `<path ${P} d="M5 18.5 12.5 8M6 6.5c4-2 9-.5 12.5 3.5"/><path ${P} d="M14 16.5 16.5 13.5l3.5 1 1 3.5-3.5 2.5Z"/>`,
  slot_utility: `<rect x="7.2" y="7.2" width="9.6" height="9.6" rx="1.6" ${P}/><path ${P} d="M9.6 3.6v3.6M14.4 3.6v3.6M9.6 16.8v3.6M14.4 16.8v3.6M3.6 9.6h3.6M3.6 14.4h3.6M16.8 9.6h3.6M16.8 14.4h3.6"/><path ${P} d="M10.2 10.2h3.6v3.6h-3.6Z" opacity="0.8"/>`,
};

/** Return an <svg> string for the named icon. size in px. */
export function icon(name, size = 24) {
  const inner = RAW[name] || RAW.info;
  return `<svg class="sx-ico" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" focusable="false">${inner}</svg>`;
}

export const ICON_NAMES = Object.keys(RAW);

/** True when `name` resolves to a real glyph rather than falling back to `info`. */
export function hasIcon(name) {
  return Object.prototype.hasOwnProperty.call(RAW, String(name || ''));
}
