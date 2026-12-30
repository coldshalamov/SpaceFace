// Ordered save-schema migrations (ARCHITECTURE §4.5). Each entry: { from, to, fn(data) } where
// fn mutates the `data` envelope payload in place to move it one version forward. loadEnvelope
// runs the matching chain from the save's version up to CURRENT_VERSION. Migrations must be pure
// and re-runnable; a throw aborts the load (no partial mutation of live state — we migrate a
// candidate copy first).
//
// Only the supported window [OLDEST_SUPPORTED_SAVE_VERSION, CURRENT_VERSION) carries migrations;
// each step lives in src/save/migrations/vNToVN+1.js with one fixture under
// test/fixtures/save-migrations/. Older saves are refused as older_version before any migration
// runs (src/save/saveVersionWindow.js), never half-loaded.
//
// The chain must be contiguous: exactly one step from every version in
// [OLDEST_SUPPORTED_SAVE_VERSION, CURRENT_VERSION) to the next. assertMigrationChainContiguous
// runs at module load so a gap fails loudly in tests/dev instead of silently loading unmigrated
// data; runMigrations also refuses (returns false) if a step is ever missing at load time.
//
// CURRENT_VERSION lives in src/data/saveVersion.js (the single source of truth) and is re-exported
// here for convenience. When the schema changes: bump CURRENT_VERSION in saveVersion.js and add
// { from:N-1, to:N, fn } in src/save/migrations/vN-1ToVN.js. When a Play release advances the
// floor, delete the retired step modules and fixtures.
import { validateCinderglassJob } from '../features/cinderglassJob/persistence.js';
import { CURRENT_VERSION } from '../data/saveVersion.js';
import { OLDEST_SUPPORTED_SAVE_VERSION } from './saveVersionWindow.js';
import { migrateV26ToV27 } from './migrations/v26ToV27.js';
import { migrateV27ToV28 } from './migrations/v27ToV28.js';
import { migrateV28ToV29 } from './migrations/v28ToV29.js';
import { migrateV29ToV30 } from './migrations/v29ToV30.js';
import { migrateV30ToV31 } from './migrations/v30ToV31.js';
import { migrateV31ToV32 } from './migrations/v31ToV32.js';
import { migrateV32ToV33 } from './migrations/v32ToV33.js';
import { migrateV33ToV34 } from './migrations/v33ToV34.js';
import { migrateV34ToV35 } from './migrations/v34ToV35.js';
import { migrateV35ToV36 } from './migrations/v35ToV36.js';
import { migrateV36ToV37 } from './migrations/v36ToV37.js';
import { migrateV37ToV38 } from './migrations/v37ToV38.js';
import { migrateV38ToV39 } from './migrations/v38ToV39.js';
import { migrateV39ToV40 } from './migrations/v39ToV40.js';
import { migrateV40ToV41 } from './migrations/v40ToV41.js';
import { migrateV41ToV42 } from './migrations/v41ToV42.js';
import { migrateV42ToV43 } from './migrations/v42ToV43.js';
export { CURRENT_VERSION, OLDEST_SUPPORTED_SAVE_VERSION };

export const MIGRATIONS = [
  { from: 26, to: 27, fn: migrateV26ToV27 },
  { from: 27, to: 28, fn: migrateV27ToV28 },
  { from: 28, to: 29, fn: migrateV28ToV29 },
  { from: 29, to: 30, fn: migrateV29ToV30 },
  { from: 30, to: 31, fn: migrateV30ToV31 },
  { from: 31, to: 32, fn: migrateV31ToV32 },
  { from: 32, to: 33, fn: migrateV32ToV33 },
  { from: 33, to: 34, fn: migrateV33ToV34 },
  { from: 34, to: 35, fn: migrateV34ToV35 },
  { from: 35, to: 36, fn: migrateV35ToV36 },
  { from: 36, to: 37, fn: migrateV36ToV37 },
  { from: 37, to: 38, fn: migrateV37ToV38 },
  { from: 38, to: 39, fn: migrateV38ToV39 },
  { from: 39, to: 40, fn: migrateV39ToV40 },
  { from: 40, to: 41, fn: migrateV40ToV41 },
  { from: 41, to: 42, fn: migrateV41ToV42 },
  { from: 42, to: 43, fn: migrateV42ToV43 },
];

/**
 * First version whose outgoing step is missing, duplicated, mis-targeted or not runnable,
 * or a stray step outside the ladder; null when the chain is contiguous from
 * OLDEST_SUPPORTED_SAVE_VERSION up to currentVersion.
 */
export function migrationChainGap(migrations = MIGRATIONS, currentVersion = CURRENT_VERSION) {
  for (let v = OLDEST_SUPPORTED_SAVE_VERSION; v < currentVersion; v++) {
    const steps = migrations.filter((m) => m && m.from === v);
    if (steps.length !== 1 || steps[0].to !== v + 1 || typeof steps[0].fn !== 'function') return v;
  }
  const stray = migrations.find((m) => !m || !Number.isInteger(m.from)
    || m.from < OLDEST_SUPPORTED_SAVE_VERSION || m.from >= currentVersion);
  if (stray) return Number.isInteger(stray?.from) ? stray.from : OLDEST_SUPPORTED_SAVE_VERSION;
  return null;
}

/** Throws naming the first gap; returns true when the chain is contiguous. Runs at module load. */
export function assertMigrationChainContiguous(migrations = MIGRATIONS, currentVersion = CURRENT_VERSION) {
  const gap = migrationChainGap(migrations, currentVersion);
  if (gap != null) {
    throw new Error(
      `save migration chain gap at v${gap}->v${gap + 1}: every version `
      + `${OLDEST_SUPPORTED_SAVE_VERSION}..${currentVersion} needs exactly one migration step`,
    );
  }
  return true;
}

assertMigrationChainContiguous();

/**
 * The cinderglass feature's migrate: its saved job (inside world) must validate before the
 * chain runs, whichever version the envelope started at. Throws 'cinderglass_invalid_save'
 * on a bad record; runMigrations turns that into a refused load instead of a raw throw.
 */
export function migrateCinderglassJob(data) {
  if (!validateCinderglassJob(data?.world?.cinderglassJob)) throw new Error('cinderglass_invalid_save');
}

// Drill section v1 is additive within the same envelope version. Older captures
// already settled any planted charge and have no outstanding payment to resolve.
export function migrateDrillSection(data) {
  if (!Object.hasOwn(data, 'drill')) data.drill = null;
}

// Run the ordered migration chain from `fromVer` up to CURRENT_VERSION, mutating `data` in place.
// Returns false if the cinderglass migrate rejects the data, if a migration throws, or if the
// chain has a gap at `fromVer` (caller aborts the load without touching live state or the slot:
// a half-migrated save is never loaded as-is). Exported for the migration-ladder proof.
export function runMigrations(data, fromVer) {
  try { migrateCinderglassJob(data); } catch (err) { console.error('[save] cinderglass job invalid', err); return false; }
  const byFrom = new Map();
  for (const m of MIGRATIONS) { const f = m.from; if (!byFrom.has(f)) byFrom.set(f, m); }
  let v = fromVer | 0;
  let guard = 0;
  while (v < CURRENT_VERSION && guard++ < 64) {
    const step = byFrom.get(v);
    if (!step) {
      console.error('[save] migration chain gap at v' + v + ': refusing to load unmigrated data');
      return false;
    }
    try { step.fn(data); } catch (err) { console.error('[save] migration ' + v + '→' + step.to, err); return false; }
    v = step.to;
  }
  return v === CURRENT_VERSION;
}
