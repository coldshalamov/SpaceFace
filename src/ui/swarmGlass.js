// src/ui/swarmGlass.js — what a live Swarm round may show (design/program/finish/swarm/README.md §4).
// Pure. Outside a live Swarm run every rule admits, so Adventure is untouched.
import { SWARM_RULESET } from '../data/swarmMode.js';

export const SWARM_CALLOUT_MAX = 3;
export const SWARM_CALLOUT_WORDS = 3;

/** A Swarm round's spoken opener never shows: its banner and Madame Kiln open the round. */
export function swarmOpenerId(id) {
  return /^survival:w\d+:open$/.test(id);
}
const FIGHT_SOURCES = new Set(['swarm-callout', 'boss', 'danger', 'round', 'system', 'warn', 'combat']);
const JARGON = /\b(snag|messy|window|logged|mass|tonn|winch|strain|payload|ride|budge|shunted|ignition|flare|nova)\b|\b(?:mixed|terrain|direct)\s*\+\s*\d|\d+\s*t\b/i;
const BARE_NUMBER = /(^|\s)\d{2,}(\s|$)/;

// The one door predicate (FND-STRUCT-DOOR-UI): a live survival run of any ruleset owns the
// glass. Every other "in Swarm" test (comms arena gate, objective tracker, cargo bar, hail
// watch, berth offer) reads this instead of re-deriving it.
export function inSwarmRun(state) {
  const run = state && state.run;
  return !!(run && run.kind === 'survival' && run.phase !== 'inactive');
}
export function isSwarmGlass(state) {
  return inSwarmRun(state) && state.run.ruleset === SWARM_RULESET;
}
export function isSwarmHudActive(state) {
  const run = state && state.run;
  if (!run || run.kind !== 'survival' || run.ruleset !== SWARM_RULESET) return false;
  if (run.phase === 'inactive' || run.phase === 'ended' || run.phase === 'victory') return false;
  if (state.mode !== 'flight') return false;
  if (state.ui && state.ui.docked) return false;
  return true;
}
export function swarmGlassAdmits(state, { source = '' } = {}) {
  return !isSwarmGlass(state) || FIGHT_SOURCES.has(String(source));
}
export function swarmCalloutText(text) {
  const line = String(text || '').replace(/\s+/g, ' ').trim();
  if (!line || JARGON.test(line) || BARE_NUMBER.test(line)) return null;
  const words = line.split(' ').filter((w) => !/^[—–-]$/.test(w));
  return words.length > SWARM_CALLOUT_WORDS ? null : line.toUpperCase();
}
