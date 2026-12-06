import { requireCapitalBossEncounter } from '../data/encounters/capital-boss.js';
import { LAST_ARGUMENT } from '../data/lastArgument.js';

/**
 * The one boss read. Every surface that shows a score-backed boss's health (the live Swarm
 * plate, the run-over's last read, the Adventure overlay) asks here, so the fight has one
 * truth: `{ id, name, hull, hullMax, plates, winMeter }`.
 *
 *  - `winMeter` is 'hull' unless the boss's score says the fight ends on parts
 *    (`score.winMeter === 'parts'`). It names the thing that ends the fight.
 *  - `plates` are weak-point pips: `{ id, label, attached }` for every plate the score authors.
 *    They are drawn on the bar, never as the bar's fill unless the score's winMeter is 'parts'.
 *    A fight record that cannot account for every authored plate reports no plates at all
 *    (corrupted data is not a stripped colossus).
 *
 * Pure read: owns no state, writes nothing.
 */
export function buildCapitalBossRecord(state, fight) {
  if (!state || !fight || fight.bossId == null) return null;
  const entities = state.entities;
  const boss = entities && typeof entities.get === 'function' ? entities.get(fight.bossId) : null;
  if (!boss) return null;
  let spec = null;
  try { spec = requireCapitalBossEncounter(fight.encounterId); } catch { spec = null; }
  const hullMax = Number.isFinite(boss.hullMax) && boss.hullMax > 0 ? boss.hullMax : 0;
  const hull = Math.max(0, Number.isFinite(boss.hull) ? boss.hull : 0);
  const plates = [];
  // The Last Argument's authored parts are data-only: it has no plates to draw.
  const plateSpecs = spec && Array.isArray(spec.plates) && fight.encounterId !== LAST_ARGUMENT.scoreId ? spec.plates : null;
  const plateRecs = Array.isArray(fight.plates) ? fight.plates : null;
  if (plateSpecs && plateRecs) {
    let matched = 0;
    for (const pspec of plateSpecs) {
      if (!pspec) continue;
      const rec = plateRecs.find((q) => q && q.id === pspec.id);
      if (!rec) continue;
      matched += 1;
      plates.push({ id: pspec.id, label: pspec.label || pspec.id, attached: rec.attached === true });
    }
    if (matched !== plateSpecs.filter(Boolean).length) plates.length = 0;
  }
  const score = spec && spec.score;
  return {
    id: boss.id,
    name: (boss.data && boss.data.arenaBossName) || (score && score.name) || '',
    hull,
    hullMax,
    plates,
    winMeter: score && score.winMeter === 'parts' && plates.length > 0 ? 'parts' : 'hull',
  };
}

/** The boss's own meter, 0..1: hull for a hull boss, attached plates for a parts boss. */
export function capitalBossMeterFraction(record) {
  if (!record) return null;
  if (record.winMeter === 'parts' && record.plates.length > 0) {
    let attached = 0;
    for (const plate of record.plates) if (plate.attached) attached += 1;
    return attached / record.plates.length;
  }
  return record.hullMax > 0 ? Math.max(0, Math.min(1, record.hull / record.hullMax)) : null;
}

/** The record of the live fight a boss entity is the hull of, or null. */
export function capitalBossRecordFor(state, bossId) {
  const fights = state && state.capitalBossEncounters && state.capitalBossEncounters.fights;
  if (!fights || typeof fights !== 'object' || bossId == null) return null;
  for (const key in fights) {
    const fight = fights[key];
    if (!fight || fight.terminal != null || fight.bossId !== bossId) continue;
    return buildCapitalBossRecord(state, fight);
  }
  return null;
}
