// Presenter/atlas dressing. POI markers, landmarks, and band props are not combat entities.

import { finite } from '../core/math.js';
import { allocateEntityId, clearEntityRuntime, Masks } from '../core/entity.js';
import { initializePresentationAdmission } from '../core/presentationAdmission.js';
import { racingDressingSpec } from './racingCorridor.js';
import { markAuxRowDirty, markAuxRowRemoved } from './auxRowJournal.js';

export const DRESSING_TABLE_SCHEMA = 'spaceface.dressingTable.v1';

const physicsDressing = new WeakMap();
// The auxiliary channel carries poses, but a new mesh needs the same complete
// identity that a sector rebuild sends. Bind once per simulation, outside the
// saved world and its replaceable table. Pose-only changes stay on the aux path.
const presentationByState = new WeakMap();

export function bindDressingPresentation(state, publish) {
  presentationByState.set(state, publish);
  return () => {
    if (presentationByState.get(state) === publish) presentationByState.delete(state);
  };
}

export function isSolidDressingRow(row) {
  return !!row && row.alive !== false && row.collides === true && row.physicsBody !== false;
}

function physicsDressingState(table) {
  let physical = physicsDressing.get(table);
  if (!physical) {
    const rows = new WeakSet();
    for (const row of table.rows) if (isSolidDressingRow(row)) rows.add(row);
    physical = { version: table.version, rows, dirtyYawRows: new Set() };
    physicsDressing.set(table, physical);
  }
  return physical;
}

export function dressingPhysicsVersion(table) {
  return physicsDressingState(table).version;
}

/**
 * Solid rows whose yaw alone moved since the physics owner last looked. A pure spin leaves the
 * static roster and every collider position as they were, so it rides this set and never bumps
 * dressingPhysicsVersion (which would rebuild the static layers every tick).
 */
export function dressingPhysicsDirtyYawRows(table) {
  return physicsDressingState(table).dirtyYawRows;
}

// Fold physical dressing into each owner's static roster. The record that
// tracks membership and spin changes also owns these two independent caches.
const DRESSING_VERSION_SPAN = 0x2000000;
const EMPTY_BASE_STATICS = Object.freeze([]);
const layerYawRows = new WeakMap();

export function dressingDirtyYawRowsForLayer(statics) {
  return layerYawRows.get(statics) ?? null;
}

export function dressingStaticVersion(state, baseVersion = 0) {
  return dressingPhysicsVersion(ensureDressingTable(state)) * DRESSING_VERSION_SPAN
    + Math.max(0, baseVersion | 0);
}

export function dressingStaticLayerFor(state, baseStatics = EMPTY_BASE_STATICS, baseVersion = 0) {
  // Every spatial query can arrive after a same-tick placement. Only a new
  // table needs its indexes initialized before reading the live generation.
  let table = state.world?.dressing;
  let physical = physicsDressing.get(table);
  if (!physical) {
    table = ensureDressingTable(state);
    physical = physicsDressingState(table);
  }
  const roster = Array.isArray(baseStatics) ? baseStatics : EMPTY_BASE_STATICS;
  const base = Math.max(0, baseVersion | 0);
  const layers = physical.layers ??= new WeakMap();
  const cached = layers.get(roster);
  if (cached && cached.dressingVersion === physical.version && cached.baseVersion === base) return cached;
  const statics = roster.slice();
  for (const row of table.rows) if (isSolidDressingRow(row)) statics.push(row);
  const layer = {
    dressingVersion: physical.version, baseVersion: base, statics,
    staticVersion: physical.version * DRESSING_VERSION_SPAN + base,
  };
  layers.set(roster, layer);
  layerYawRows.set(statics, physical.dirtyYawRows);
  return layer;
}

function publishDressingPhysicsChange(physical, row) {
  if (isSolidDressingRow(row)) {
    physical.rows.add(row);
    physical.version++;
  } else if (physical.rows.delete(row)) {
    physical.version++;
  }
}

export function ensureDressingTable(state) {
  if (!state || typeof state !== 'object') return null;
  const world = state.world || (state.world = {});
  let table = world.dressing;
  if (table && table.schema === DRESSING_TABLE_SCHEMA && Array.isArray(table.rows)) {
    if (!(table.byId instanceof Map)) table.byId = new Map(table.rows.map((row) => [row.id, row]));
    if (!(table.dirtyPoseIds instanceof Set)) table.dirtyPoseIds = new Set();
    return table;
  }
  table = {
    schema: DRESSING_TABLE_SCHEMA,
    version: 0,
    rows: [],
    byId: new Map(),
    dirtyPoseIds: new Set(),
  };
  world.dressing = table;
  return table;
}

function allocateDressingId(state, table, reserved = 0) {
  if (Number.isSafeInteger(reserved) && reserved > 0
    && !table.byId.has(reserved)
    && !(state && state.entities && state.entities.has(reserved))) {
    // A caller-supplied id claims the authoritative allocator slot, just like a live entity id.
    // Otherwise the next automatic presentation row can collide with this reserved row.
    if (Array.isArray(state && state.freeIds)) {
      for (let i = state.freeIds.length - 1; i >= 0; i--) {
        if (state.freeIds[i] === reserved) state.freeIds.splice(i, 1);
      }
    }
    if (Number.isSafeInteger(state && state.nextEntityId)
      && state.nextEntityId <= reserved
      && reserved < Number.MAX_SAFE_INTEGER) {
      state.nextEntityId = reserved + 1;
    }
    return reserved;
  }
  if (Number.isSafeInteger(state && state.nextEntityId) && state.nextEntityId >= 1) {
    return allocateEntityId(state);
  }
  let id = 1;
  while (table.byId.has(id) || (state && state.entities && state.entities.has(id))) id++;
  return id;
}

export function insertDressingRow(state, spec = {}) {
  spec = racingDressingSpec(state, spec);
  const table = ensureDressingTable(state);
  const physical = physicsDressingState(table);
  const id = allocateDressingId(state, table, spec.id);
  const row = {
    id,
    type: spec.type || 'fx',
    alive: true,
    dressingResident: true,
    pos: { x: finite(spec.pos && spec.pos.x), z: finite(spec.pos && spec.pos.z) },
    rot: finite(spec.rot),
    radius: Math.max(0.5, finite(spec.radius, 10)),
    // Default stays a presentation ghost. Solid dressing rows opt in through their spec
    // (solidDressing.js census plan): collides plus an authored fixed-body spec; the measured
    // collider itself rides data.collisionProxy = 'skin:<census row>'.
    collides: spec.collides === true,
    homeSectorId: spec.homeSectorId || (spec.data && spec.data.homeSectorId) || null,
    data: spec.data && typeof spec.data === 'object' ? spec.data : {},
  };
  if (row.collides && spec.physicsBody && typeof spec.physicsBody === 'object') {
    row.physicsBody = { ...spec.physicsBody };
    // Station-category structure for the projectile-sweep and pair mask gates (physics.js).
    row.collisionMask = Masks.STATION;
  }
  initializePresentationAdmission(row);
  table.rows.push(row);
  table.byId.set(id, row);
  table.dirtyPoseIds.add(id);
  table.version++;
  publishDressingPhysicsChange(physical, row);
  markAuxRowDirty(table, id);
  presentationByState.get(state)?.('recordSpawn', row);
  return row;
}

export function getDressingRow(state, id) {
  const table = state && state.world && state.world.dressing;
  if (!table || !table.byId) return null;
  return table.byId.get(id) || null;
}

/** Journal a pose-affecting write to a live row; the version bump fires the renderer pose gate. */
export function markDressingRowPoseDirty(state, id) {
  const table = state && state.world && state.world.dressing;
  const row = table && table.byId && table.byId.get(id);
  if (!row) return false;
  const physical = physicsDressingState(table);
  if (!(table.dirtyPoseIds instanceof Set)) table.dirtyPoseIds = new Set();
  table.dirtyPoseIds.add(id);
  table.version++;
  publishDressingPhysicsChange(physical, row);
  markAuxRowDirty(table, id);
  return true;
}

function journalDressingRow(table, row) {
  if (!(table.dirtyPoseIds instanceof Set)) table.dirtyPoseIds = new Set();
  table.dirtyPoseIds.add(row.id);
  table.version++;
  markAuxRowDirty(table, row.id);
}

/** Solid-ness of the row differs from what the physics owner last published. */
function solidityFlipped(physical, row) {
  return isSolidDressingRow(row) !== physical.rows.has(row);
}

/**
 * Journal a yaw-only write (a spinning prop). Visual journal as the pose mark does, but a row
 * that stays solid joins the dirty-yaw set instead of bumping the physics version; only a
 * solidity flip publishes a physics change.
 */
export function markDressingRowYawDirty(state, id) {
  const table = state && state.world && state.world.dressing;
  const row = table && table.byId && table.byId.get(id);
  if (!row) return false;
  const physical = physicsDressingState(table);
  if (solidityFlipped(physical, row)) {
    physical.dirtyYawRows.delete(row);
    publishDressingPhysicsChange(physical, row);
  } else if (isSolidDressingRow(row)) {
    physical.dirtyYawRows.add(row);
  }
  journalDressingRow(table, row);
  return true;
}

/** Journal a visual-only write (label, integrity); the physics version moves only on a solidity flip. */
export function markDressingRowVisualDirty(state, id) {
  const table = state && state.world && state.world.dressing;
  const row = table && table.byId && table.byId.get(id);
  if (!row) return false;
  const physical = physicsDressingState(table);
  if (solidityFlipped(physical, row)) {
    physical.dirtyYawRows.delete(row);
    publishDressingPhysicsChange(physical, row);
  }
  journalDressingRow(table, row);
  return true;
}

export function dropDressingRow(state, id) {
  const table = state && state.world && state.world.dressing;
  if (!table || id == null) return false;
  const row = table.byId && table.byId.get(id);
  if (!row) return false;
  const physical = physicsDressingState(table);
  const idx = table.rows.indexOf(row);
  // Stamp dead before unlinking: a stepped journal collect holding a snapshot
  // ref must read alive=false at publish or the dropped row respawns.
  row.alive = false;
  if (idx >= 0) table.rows.splice(idx, 1);
  table.byId.delete(id);
  table.version++;
  physical.dirtyYawRows.delete(row);
  publishDressingPhysicsChange(physical, row);
  markAuxRowRemoved(table, id);
  presentationByState.get(state)?.('recordDestroy', row);
  clearEntityRuntime(row);
  return true;
}

/** Drop every row homed in `sectorId`; an optional `keep(row)` predicate retains matching rows. */
export function dropDressingSector(state, sectorId, keep = null) {
  const table = state && state.world && state.world.dressing;
  if (!table || !sectorId) return 0;
  const physical = physicsDressingState(table);
  let dropped = 0;
  for (let i = table.rows.length - 1; i >= 0; i--) {
    const row = table.rows[i];
    const home = row && (row.homeSectorId || (row.data && row.data.homeSectorId));
    if (home !== sectorId) continue;
    if (typeof keep === 'function' && keep(row)) continue;
    // Same dead stamp — snapshot refs held by an in-flight collect skip it.
    row.alive = false;
    table.rows.splice(i, 1);
    table.byId.delete(row.id);
    physical.dirtyYawRows.delete(row);
    publishDressingPhysicsChange(physical, row);
    markAuxRowRemoved(table, row.id);
    presentationByState.get(state)?.('recordDestroy', row);
    clearEntityRuntime(row);
    dropped++;
  }
  if (dropped) table.version++;
  return dropped;
}

export function dressingCensus(state) {
  const table = state && state.world && state.world.dressing;
  const rows = table && Array.isArray(table.rows) ? table.rows.length : 0;
  let liveFx = 0;
  for (const e of state && state.entityList || []) {
    if (e && e.alive !== false && e.type === 'fx') liveFx++;
  }
  return { dressingRows: rows, liveFx };
}

export function forEachDressingRow(state, fn) {
  const table = state && state.world && state.world.dressing;
  if (!table || typeof fn !== 'function') return 0;
  let n = 0;
  for (let i = 0; i < table.rows.length; i++) {
    const row = table.rows[i];
    if (!row || row.alive === false) continue;
    fn(row);
    n++;
  }
  return n;
}
