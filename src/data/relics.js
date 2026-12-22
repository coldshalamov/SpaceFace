// src/data/relics.js — the eight relics: one table, bolted to their power.
//
// A relic is not a module. It is owned through the grant ledger the save already
// keeps (state.world.alienEcology.uniqueGrants, id -> simTime): touching a relic
// writes its id there and it works from that moment, with no inventory slot and
// nothing to fit. Ownership is a read of that ledger (hasRelic); granting is the
// only write (grantRelic).
import { ensureAlienEcologyState } from './alienEcologyState.js';

export const RELICS = Object.freeze([
  Object.freeze({ id: 'mod_resonant_massline_m', name: 'The Filament', power: 'rope', rung: 1, line: 'A taut Rope stuns what crosses it.' }),
  Object.freeze({ id: 'mod_lattice_coupler_s', name: 'The Coupler', power: 'pin', rung: 2, line: 'Rope a stake and the pinned ship swings with it.' }),
  Object.freeze({ id: 'relic_counterweight', name: 'The Counterweight', power: 'telekinesis', rung: 3, line: 'What you hold weighs nothing to your mind.' }),
  Object.freeze({ id: 'relic_seal', name: 'The Seal', power: 'pin', rung: 4, line: 'A pinned ship cannot fire for three seconds.' }),
  Object.freeze({ id: 'mod_quiet_equation_s', name: 'The Equation', power: 'pull', rung: 5, line: 'Hold Pull: what it gathers orbits, then leaves as a volley.' }),
  Object.freeze({ id: 'mod_precursor_handshake_s', name: 'The Handshake', power: 'telekinesis', rung: 6, line: 'Draw a second box while the first is held.' }),
  Object.freeze({ id: 'relic_crook', name: 'The Crook', power: 'pull', rung: 7, line: 'Pull a ship and the well rides it, gathering rocks onto it.' }),
  Object.freeze({ id: 'relic_eye', name: 'The Eye', power: 'rope', rung: 8, line: 'Let go and the Rope stays strung for four seconds.' }),
]);

export const RELIC_BY_ID = new Map(RELICS.map((row) => [row.id, row]));

/** Relic row by id, or null for an unknown id. */
export function relicById(id) {
  return RELIC_BY_ID.get(id) || null;
}

/** True when the save's grant ledger already holds this relic. A read: never creates state. */
export function hasRelic(state, id) {
  return state?.world?.alienEcology?.uniqueGrants?.[id] != null;
}

/** How many of the eight relics this save owns. */
export function relicCount(state) {
  let count = 0;
  for (const row of RELICS) if (hasRelic(state, row.id)) count++;
  return count;
}

/** Owned relic rows for one power ('rope' | 'pin' | 'pull' | 'telekinesis'), in rung order. */
export function relicsForPower(state, power) {
  return RELICS.filter((row) => row.power === power && hasRelic(state, row.id));
}

/**
 * Grant a relic to the ledger, once per save. Returns false for an unknown id
 * or a relic already owned; otherwise records simTime, emits `relic:fitted`
 * when a bus is given, and returns true. Works the moment it is touched:
 * no slot is taken and no inventory is touched.
 */
export function grantRelic(state, bus, id, via) {
  const row = relicById(id);
  if (!row) return false;
  if (!state || typeof state !== 'object') return false;
  const ae = ensureAlienEcologyState(state);
  if (!ae.uniqueGrants) ae.uniqueGrants = {};
  if (ae.uniqueGrants[id] != null) return false;
  ae.uniqueGrants[id] = Number(state.simTime) || 0;
  if (bus && typeof bus.emit === 'function') {
    bus.emit('relic:fitted', { relicId: row.id, power: row.power, name: row.name, line: row.line, via });
  }
  return true;
}
