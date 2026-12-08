import { requireCapitalBossEncounter } from '../data/encounters/capital-boss.js';
import { LAST_ARGUMENT } from '../data/lastArgument.js';

/**
 * THE ONE BOSS RECORD. A boss hull is given `data.boss` once, at spawn, and every system that
 * has to know "is this hull a boss" asks it (`bossOf`). Plain JSON, no rng, no clocks; the key
 * order is fixed here so state hashes are stable.
 *
 *  - `kind`: 'swarm' (a champion body), 'commander' (circuit commander), 'capital' (a mission
 *    capital hull or the gauntlet regent), 'sector' (the sector-boss POI Dreadnought).
 *  - `name`: the one display name (the arena table's for an arena boss).
 *  - `wave`: the Swarm round (0 outside Swarm). `fightId` / `scoreId`: set when the hull is
 *    handed to a score. `mode`: 'swarm' | 'gauntlet' | 'adventure'.
 */
export function stampBoss(target, { kind, name = '', wave = 0, fightId = null, scoreId = null, mode = 'adventure' } = {}) {
  if (!target) return null;
  const data = target.data || (target.data = {});
  const boss = {
    kind,
    name: typeof name === 'string' ? name : '',
    wave: Number.isInteger(wave) ? wave : 0,
    fightId: typeof fightId === 'string' ? fightId : null,
    scoreId: typeof scoreId === 'string' ? scoreId : null,
    mode,
  };
  data.boss = boss;
  if (boss.name) data.scanLabel = boss.name;
  return boss;
}

/** The hull's own boss record, or null for an ordinary ship. */
export function bossOf(entity) {
  const boss = entity && entity.data && entity.data.boss;
  return boss || null;
}

/**
 * The only place a fight id string is built: `swarm:w10`, `swarm:w10:kraken`, `gauntlet:w30`.
 * Fight ids are keys; read `record.mode` and `record.wave`, never the string.
 */
export function bossFightId(mode, wave, variant = null) {
  const round = Number.isInteger(wave) ? wave : 0;
  return `${mode}:w${round}${variant ? `:${variant}` : ''}`;
}

/** Old records and hand-built starts carry only an id: the migration read of mode and wave. */
export function fightModeOf(fightId) {
  if (typeof fightId !== 'string') return 'adventure';
  if (fightId.startsWith('swarm:')) return 'swarm';
  if (fightId.startsWith('gauntlet:')) return 'gauntlet';
  return 'adventure';
}
export function fightWaveOf(fightId) {
  const m = typeof fightId === 'string' ? fightId.match(/:w(\d+)/) : null;
  return m ? Number(m[1]) : 0;
}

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
export function buildCapitalBossRecord(state, fight, out = null) {
  if (!state || !fight || fight.bossId == null) return null;
  const entities = state.entities;
  const boss = entities && typeof entities.get === 'function' ? entities.get(fight.bossId) : null;
  if (!boss) return null;
  let spec = null;
  try { spec = requireCapitalBossEncounter(fight.encounterId); } catch { spec = null; }
  const hullMax = Number.isFinite(boss.hullMax) && boss.hullMax > 0 ? boss.hullMax : 0;
  const hull = Math.max(0, Number.isFinite(boss.hull) ? boss.hull : 0);
  const plates = out ? out.plates : [];
  let plateN = 0;
  // The Last Argument's authored parts are data-only: it has no plates to draw.
  const plateSpecs = spec && Array.isArray(spec.plates) && fight.encounterId !== LAST_ARGUMENT.scoreId ? spec.plates : null;
  const plateRecs = Array.isArray(fight.plates) ? fight.plates : null;
  if (plateSpecs && plateRecs) {
    let matched = 0;
    let authored = 0;
    for (let i = 0; i < plateSpecs.length; i++) {
      const pspec = plateSpecs[i];
      if (!pspec) continue;
      authored += 1;
      let rec = null;
      for (let j = 0; j < plateRecs.length; j++) {
        const q = plateRecs[j];
        if (q && q.id === pspec.id) { rec = q; break; }
      }
      if (!rec) continue;
      matched += 1;
      const label = pspec.label || pspec.id;
      const attached = rec.attached === true;
      if (out) {
        const pip = plates[plateN];
        if (pip) { pip.id = pspec.id; pip.label = label; pip.attached = attached; }
        else plates[plateN] = { id: pspec.id, label, attached };
      } else {
        plates.push({ id: pspec.id, label, attached });
      }
      plateN += 1;
    }
    if (matched !== authored) plateN = 0;
  }
  plates.length = plateN;
  const score = spec && spec.score;
  const name = (boss.data && boss.data.boss && boss.data.boss.name) || (score && score.name) || '';
  const winMeter = score && score.winMeter === 'parts' && plates.length > 0 ? 'parts' : 'hull';
  if (out) {
    out.id = boss.id; out.name = name; out.hull = hull; out.hullMax = hullMax; out.winMeter = winMeter;
    return out;
  }
  return { id: boss.id, name, hull, hullMax, plates, winMeter };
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
