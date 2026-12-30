// The game's one record of faults that something caught and survived.
//
// A caught fault keeps the game running, so nothing else shows it: the bus, the warn dedup and the
// presented-stage guard all swallow the error after a console line. Each one reports here instead,
// one row per site with a count and the first error. The simulation worker has its own copy of this
// module; its rows ride the clock diagnostics to the page, which keeps them beside its own.
//
// Separate from the error boundary's ring on purpose: a listener that throws every step would push
// every uncaught error out of a twenty-entry list.

import { describeError, sanitizeErrorText } from './errorText.js';
import { wallNowMs } from './wallNow.js';

export const MAX_FAULT_SITES = 64;
// The live worker, and the ones it replaced after a failed launch.
const MAX_SIM_SOURCES = 3;
const OVERFLOW_SITE = 'other sites';

const local = new Map();
const simulation = new Map();

/** Count one caught fault. Only a site's first fault is described, so a storm costs a counter. */
export function reportFault(site, error) {
  let row = local.get(site);
  if (!row) {
    // The first sites to fail are usually the cause, so a full table keeps them.
    if (local.size >= MAX_FAULT_SITES) site = OVERFLOW_SITE;
    row = local.get(site);
    if (!row) {
      const { message, stack } = describeError(error);
      row = { site: sanitizeErrorText(site, 160), count: 0, at: Math.round(wallNowMs()), message, stack };
      local.set(site, row);
    }
  }
  row.count += 1;
}

/** This realm's rows, or null when nothing has failed. */
export function localFaults() {
  return local.size ? Array.from(local.values(), row => ({ ...row })) : null;
}

/** Adopt a worker's rows. Its counts are running totals, so each delivery replaces the last. */
export function mergeSimulationFaults(source, rows) {
  if (!Array.isArray(rows) || !rows.length) return;
  if (!simulation.has(source) && simulation.size >= MAX_SIM_SOURCES) {
    simulation.delete(simulation.keys().next().value);
  }
  simulation.set(source, rows);
}

/** Every caught fault the page knows of, most frequent first. */
export function caughtFaults() {
  const rows = (localFaults() || []).map(row => ({ ...row, realm: 'page' }));
  for (const list of simulation.values()) for (const row of list) rows.push({ ...row, realm: 'sim' });
  return rows.sort((a, b) => b.count - a.count);
}

/** Tests only. */
export function resetFaults() {
  local.clear();
  simulation.clear();
}
