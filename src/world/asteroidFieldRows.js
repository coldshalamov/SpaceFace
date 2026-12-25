// Both realms index the same rock shapes. Only the worker allocates IDs,
// simulates drift, admits native bodies or owns persistent state.
import { finite } from '../core/math.js';
import { clearEntityRuntime } from '../core/entity.js';
import { asteroidColliderRadius } from '../data/asteroidColliders.js';
import { OPTIC_LATTICE_SPACING, OPTIC_SITE_IDS } from '../data/opticLattice.js';
import { asteroidCellKey } from './fieldGridDisc.js';
import { markAuxRowDirty, markAuxRowRemoved } from './auxRowJournal.js';

export const ASTEROID_FIELD_SCHEMA = 'spaceface.asteroidField.v1';
const fieldCollisionBounds = new WeakMap();
const CANONICAL_OPTIC_STRUCTURES = new Set(Object.values(OPTIC_SITE_IDS));

export function ensureAsteroidField(state) {
  if (!state || typeof state !== 'object') return null;
  const world = state.world || (state.world = {});
  let field = world.asteroidField;
  if (field && field.schema === ASTEROID_FIELD_SCHEMA && Array.isArray(field.rocks)) {
    if (!(field.byId instanceof Map)) field.byId = new Map(field.rocks.map((row) => [row.id, row]));
    if (!(field.dirtyPoseIds instanceof Set)) field.dirtyPoseIds = new Set();
    if (!(field.grid instanceof Map)) rebuildGrid(field);
    return field;
  }
  field = {
    schema: ASTEROID_FIELD_SCHEMA,
    version: 0,
    rocks: [],
    byId: new Map(),
    dirtyPoseIds: new Set(),
    grid: new Map(),
    // Ledger-collect walk markers (presentationSources sizes the rock query disc
    // from these): high-water dormant-row |vel| and the lowest lastExactT among
    // rows that ever carried drift, so a shelved rock's stored↔ballistic pos gap
    // stays covered by the walk disc. Conservative both ways — never decrease.
    maxRockSpeed: 0,
    minDriftRockLastExactT: null,
  };
  fieldCollisionBounds.set(field, 0);
  world.asteroidField = field;
  return field;
}

// High-water drift markers for the ledger walk disc. Called wherever a field row
// gains or refreshes vel (insert, ballistic catch-up). A row that slows keeps the
// older, larger marker — that only ever widens the query disc, so it stays a safe
// superset of the rows the collect verdict can admit.
export function noteFieldRockMotion(field, rec) {
  if (!field || !rec) return;
  const vx = finite(rec.vel && rec.vel.x);
  const vz = finite(rec.vel && rec.vel.z);
  const speed = (vx !== 0 || vz !== 0) ? Math.hypot(vx, vz) : 0;
  if (!(speed > 0)) return;
  if (!(Number.isFinite(field.maxRockSpeed) && field.maxRockSpeed >= speed)) {
    field.maxRockSpeed = speed;
  }
  if (!Number.isFinite(field.minDriftRockLastExactT)
    || rec.lastExactT < field.minDriftRockLastExactT) {
    field.minDriftRockLastExactT = rec.lastExactT;
  }
}

function gridAdd(field, rec, key = asteroidCellKey(finite(rec.pos?.x), finite(rec.pos?.z))) {
  noteFieldCollisionRadius(field, rec);
  rec._cell = key;
  let bucket = field.grid.get(key);
  if (!bucket) {
    bucket = [];
    field.grid.set(key, bucket);
  }
  bucket.push(rec);
}

function gridRemove(field, rec) {
  const key = rec && rec._cell;
  // Numeric keys: cell (-CELL_KEY_OFFSET, -CELL_KEY_OFFSET) encodes to 0, which is falsy —
  // test for absence, not truthiness.
  if (key == null || !field.grid) return;
  const bucket = field.grid.get(key);
  if (!bucket) return;
  const idx = bucket.indexOf(rec);
  if (idx >= 0) bucket.splice(idx, 1);
  if (bucket.length === 0) field.grid.delete(key);
}

function rebuildGrid(field) {
  field.grid = new Map();
  fieldCollisionBounds.set(field, 0);
  for (let i = 0; i < field.rocks.length; i++) gridAdd(field, field.rocks[i]);
}

/** Conservative private bound; a prebuilt restored grid initializes its cache only once. */
export function asteroidFieldCollisionRadiusBound(state) {
  const field = state?.world?.asteroidField;
  return field ? fieldCollisionRadiusBound(field) : 0;
}

function fieldCollisionRadiusBound(field) {
  const cached = fieldCollisionBounds.get(field);
  if (cached !== undefined) return cached;
  let max = 0;
  for (const rec of field.rocks || []) max = Math.max(max, masslineObstacleRadius(rec));
  fieldCollisionBounds.set(field, max);
  return max;
}

function noteFieldCollisionRadius(field, rec) {
  const bound = fieldCollisionRadiusBound(field);
  const radius = masslineObstacleRadius(rec);
  if (radius > bound) fieldCollisionBounds.set(field, radius);
}

export function isOpticRockData(data) {
  // Lattice cells carry opticStructureId. Ordinary ore also stamps opticMaterial
  // ('metal' / 'diamond') as a surface tag — that must not shelve a field rock.
  return !!(data && typeof data.opticStructureId === 'string' && data.opticStructureId);
}

export function opticColliderRadius(data, radius) {
  const visualRadius = Math.max(0.5, finite(radius, 8));
  if (data.opticMaterial !== 'stone') return visualRadius;
  let pitch = data.opticLatticeSpacing;
  // Old world caches predate pitch metadata. Only the canonical compiler's known rows
  // inherit its spacing; an unrecognized/custom structure must supply its own pitch.
  if (!(Number.isFinite(pitch) && pitch > 0)) {
    const canonical = CANONICAL_OPTIC_STRUCTURES.has(data.opticStructureId)
      || /^scatter:.+:[0-9]+$/.test(data.opticStructureId);
    if (!canonical) return visualRadius;
    pitch = OPTIC_LATTICE_SPACING;
  }
  // The visual stone seam laps, but its dynamic native bodies must not interpenetrate at rest.
  return Math.min(visualRadius, pitch / 2);
}

/** The collision disc a massline has to clear for this rock. A live body carries the radius the
 * physics authority minted it with; a dormant record has not been promoted yet, so use the same
 * ordinary/optic collider rules promotion will apply. */
function masslineObstacleRadius(rock) {
  const body = rock && rock.physicsBody;
  const bodyRadius = body && typeof body === 'object' ? finite(body.radius, NaN) : NaN;
  if (Number.isFinite(bodyRadius) && bodyRadius > 0) return bodyRadius;
  const visual = Math.max(0.5, finite(rock && rock.radius, 8));
  if (!rock || rock.fieldResident !== true) return visual;
  const data = rock.data && typeof rock.data === 'object' ? rock.data : {};
  return isOpticRockData(data)
    ? opticColliderRadius(data, visual)
    : asteroidColliderRadius(data.typeId, visual);
}

export { masslineObstacleRadius as physicalBodyCollisionRadius };

export function removeFieldRecord(field, rec) {
  if (!field || !rec) return false;
  const idx = field.rocks.indexOf(rec);
  if (idx >= 0) field.rocks.splice(idx, 1);
  retireFieldRecord(field, rec);
  return true;
}

function retireFieldRecord(field, rec) {
  field.byId.delete(rec.id);
  gridRemove(field, rec);
  field.version++;
  rec.alive = false;
  markAuxRowRemoved(field, rec.id);
  clearEntityRuntime(rec);
}

// Sector exit and restore retire rows in reverse order for the aux journal.
// Pack survivors toward the tail, then move the run back to the front once.
// This preserves both the rocks array and its order without a search per row.
export function dropFieldRecords(field, matches) {
  const rows = field?.rocks;
  if (!Array.isArray(rows)) return 0;
  let dropped = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    if (row && matches(row)) {
      retireFieldRecord(field, row);
      dropped++;
    } else if (dropped) rows[i + dropped] = row;
  }
  if (dropped) {
    rows.copyWithin(0, dropped);
    rows.length -= dropped;
  }
  return dropped;
}

export function insertFieldRecord(field, rec) {
  field.rocks.push(rec);
  field.byId.set(rec.id, rec);
  publishFieldRecord(field, rec);
}

function publishFieldRecord(field, rec) {
  gridAdd(field, rec);
  field.dirtyPoseIds.add(rec.id);
  noteFieldRockMotion(field, rec);
  field.version++;
  markAuxRowDirty(field, rec.id);
}

/**
 * A dormant row changed shape or state in place (rock regrowth: a spent core forms, or its slot
 * restocks). Re-file it in the grid and publish it to the presentation journal like an insert.
 */
export function refreshAsteroidFieldRow(state, rec) {
  const field = state && state.world && state.world.asteroidField;
  if (!field || !rec || field.byId.get(rec.id) !== rec) return false;
  gridRemove(field, rec);
  publishFieldRecord(field, rec);
  return true;
}

export function getAsteroidFieldRock(state, id) {
  const field = state && state.world && state.world.asteroidField;
  if (!field || !field.byId) return null;
  return field.byId.get(id) || null;
}

// The presentation realm owns this projection only. The worker still owns
// IDs, collisions, promotion, persistence and all field mutations.
export function applyAsteroidFieldPresentationDelta(state, upserts = [], removals = []) {
  let field = state.world?.asteroidField;
  for (const update of upserts) {
    if (!Number.isSafeInteger(update?.id)) continue;
    let row = field?.byId.get(update.id);
    if (update.kind !== 'rock' || update.alive === false || update.liveEntityId != null) {
      if (row) removeFieldRecord(field, row);
      continue;
    }
    if (!row) {
      field = field || ensureAsteroidField(state);
      row = {
        id: update.id, type: 'asteroid', fieldResident: true, alive: true,
        liveEntityId: null, pos: {}, vel: {}, data: {},
      };
      field.byId.set(row.id, row);
      field.rocks.push(row);
    }
    const x = finite(update.x), z = finite(update.z);
    const nextCell = asteroidCellKey(x, z);
    const changedCell = row._cell !== nextCell;
    if (changedCell) gridRemove(field, row);
    row.fieldRockLife = Number.isSafeInteger(update.fieldRockLife) && update.fieldRockLife > 0
      ? update.fieldRockLife : 0;
    row.pos.x = x;
    row.pos.z = z;
    row.vel.x = finite(update.vx);
    row.vel.z = finite(update.vz);
    row.rot = finite(update.rot);
    row.angVel = finite(update.angVel);
    row.radius = finite(update.radius, 8);
    row.lastExactT = update.lastExactT;
    row.homeSectorId = update.sectorId;
    row.data = update.rockAppearance || {};
    row._noMesh = update.noMesh === true;
    if (changedCell) gridAdd(field, row, nextCell);
    else noteFieldCollisionRadius(field, row);
    noteFieldRockMotion(field, row);
    field.dirtyPoseIds.add(row.id);
    field.version++;
  }
  for (const id of removals) {
    const row = field?.byId?.get(id);
    if (row) removeFieldRecord(field, row);
  }
}
