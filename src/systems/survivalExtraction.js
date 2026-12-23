// Extraction experiment (PQ-133.10b).
// Cash out at a ten-wave boundary or keep the run. No UI; a bus request or
// this helper asks the run machine to end as extracted.

import { isExtractionWindow } from '../data/survivalWaves.js';

export { isExtractionWindow };

export function canExtract(run) {
  if (!run || typeof run !== 'object') return false;
  if (run.kind !== 'survival') return false;
  if (run.phase !== 'cleanup' && run.phase !== 'refit') return false;
  return isExtractionWindow(run.wave);
}

/**
 * Ask the live run to cash out. Emits run:extractionRequested when a bus is
 * present; tests can also emit that event directly.
 */
export function requestSurvivalExtraction(bus) {
  if (!bus || typeof bus.emit !== 'function') return false;
  bus.emit('run:extractionRequested', {});
  return true;
}

/** Salvage already banked out of this run's purse, or 0. Never goes back on the table. */
export function securedBountyOf(run) {
  const telemetry = run && typeof run === 'object' ? run.telemetry : null;
  const secured = Number(telemetry && telemetry.securedBounty);
  return Number.isFinite(secured) && secured > 0 ? Math.trunc(secured) : 0;
}

export function nonBankableRunCredits(run) {
  const credits = run?.telemetry?.nonBankableCredits;
  return Number.isSafeInteger(credits) && credits > 0 ? credits : 0;
}

/** Opening funds and Bench resale stay spendable for the life of the run. */
export function bankableRunCredits(run, credits = run?.credits) {
  const purse = Number.isFinite(Number(credits)) ? Math.max(0, Math.round(Number(credits))) : 0;
  return Math.max(0, purse - nonBankableRunCredits(run));
}
