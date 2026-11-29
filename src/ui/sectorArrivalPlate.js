// sectorArrivalPlate.js — PLACES-1 (INV-25 item 7): arrival names the place, in its own voice.
//
// On `sector:enter` (a real arrival, not a continuous boundary handoff), the place speaks ONE line:
// the FIRST of its shipped greeting barks (`SECTOR_GREETING_BARKS`, src/data/barks.js V-01) — the
// line a local might say on an open hail.
//
// One arrival card (owner bug, UI bench 2026-12): this module used to mount its own name card while
// the sector postcard (sectorPostcard.js) mounted another, so "Helios Prime" printed twice, one card
// over the other. The postcard is now the ONE arrival surface; it prints this module's voice line
// under the sector name. This module owns only the line and its carve:
//   • buildArrivalPlate(sectorId, sectorRecord) — PURE. Same inputs → same plate. Degrades to a
//     bare name for an unknown sector (never throws).
//   • arrivalPlateFor(state, payload) — the carve: null for a continuous Voronoi handoff (cruise,
//     not arrival) and while OPENING-1b's "one voice during lessons" rule holds (05_ADVENTURE.md §8:
//     until the pilot has docked once, the objective line is the only voice).
//   • sectorArrivalPlate (registry SYSTEMS-only entry) — records the arrival on state.ui.sectorArrival
//     (additive UI state, NOT in the sim snapshot hash). No DOM of its own.

import { SECTORS } from '../data/sectors.js';
import { sectorGreetingBarkFor } from '../data/barks.js';
import { openingQuiet } from '../onboarding/openingQuiet.js';

/** De-prefixed human fallback for an unknown sector id. */
function prettySectorName(sectorId) {
  return String(sectorId || 'unknown sector').replace(/^sector_/, '').replace(/_/g, ' ');
}

/**
 * buildArrivalPlate(sectorId, sectorRecord?) -> { sectorId, name, line }
 *
 * PURE + deterministic over shipped data. `line` is the sector's FIRST greeting bark — the
 * same table the ambient hail reads, picked through the same exported deterministic picker
 * (`sectorGreetingBarkFor(sectorId, 0)`), so there is exactly one source of sector voice.
 * Unknown sector → bare name card, never throws.
 */
export function buildArrivalPlate(sectorId, sectorRecord = null) {
  const id = String(sectorId || '');
  const known = sectorRecord && typeof sectorRecord.name === 'string' && sectorRecord.name
    ? sectorRecord
    : SECTORS.find((s) => s && s.id === id) || null;
  const name = known ? known.name : prettySectorName(id);
  const line = sectorGreetingBarkFor(id, 0);
  return { sectorId: id, name, line };
}

/**
 * arrivalPlateFor(state, payload) -> plate | null — the arrival carve, shared by the record below
 * and the postcard that prints the line. Pure over its inputs.
 */
export function arrivalPlateFor(state, p) {
  if (!state || !p || !p.sectorId) return null;
  // A continuous Voronoi handoff is cruise, not arrival — 38 of these an hour would make the voice
  // line wallpaper. The world's own comms line carves the same case.
  if (p.continuous === true) return null;
  // OPENING-1b: while the opening rail speaks (until the first dock) the glass carries one voice.
  if (openingQuiet(state)) return null;
  return buildArrivalPlate(p.sectorId, p.sector);
}

// ── registry SYSTEMS-only entry (no update; event-driven, records the arrival, no DOM) ─────────

export const sectorArrivalPlate = {
  name: 'sectorArrivalPlate',

  init(ctx) {
    this._state = ctx && ctx.state;
    this._bus = ctx && ctx.bus;
    this._onEnter = (p) => this._handleEnter(p || {});
    if (this._bus && this._bus.on) this._bus.on('sector:enter', this._onEnter);
  },

  _handleEnter(p) {
    const state = this._state;
    const plate = arrivalPlateFor(state, p);
    if (!plate) return;
    if (!state.ui || typeof state.ui !== 'object') state.ui = {};
    state.ui.sectorArrival = { ...plate, t: Number.isFinite(state.simTime) ? state.simTime : 0 };
  },

  destroy() {
    if (this._bus && this._bus.off && this._onEnter) this._bus.off('sector:enter', this._onEnter);
    this._onEnter = null;
    this._bus = null;
    this._state = null;
  },
};

export default sectorArrivalPlate;
