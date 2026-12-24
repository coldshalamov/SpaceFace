import { projectileSkipsVisualFactoryMesh } from '../data/vfxProfiles.js';

// Both the worker and the presentation runner rebuild the journal from live
// entities and dressing. Field and far rows belong to the separate mesh walk.
// Writers must use the same eligibility rule or every rebuild misses a spawn.
function isTargetableWorldSiteSensor(e) {
  const data = e?.data;
  return e?.type === 'wreck' && e._noMesh === true && data?.role === 'world_site_component'
    && data.worldSiteTargetable === true && data.worldSiteProxy?.bodyType === 'sensor'
    && typeof data.worldSiteId === 'string' && typeof data.worldSiteComponentId === 'string';
}

export function entityIsJournaled(e) {
  return !!(e && (e._noMesh !== true || isTargetableWorldSiteSensor(e))
    && !(e.type === 'projectile' && projectileSkipsVisualFactoryMesh(e)));
}

// Industrial sites have their own pose packet. The Line can latch those
// visible bodies, but never an invisible wall or setpiece collider.
export function entityIsPresented(e) {
  return entityIsJournaled(e) || (e?._noMesh === true && e.data?.industrialDisasterSiteId != null);
}

function pushAlive(out, row) {
  if (!row || row.alive === false || !entityIsJournaled(row)) return;
  out.push(row);
}

// The sector cook observes every row. Recovery can check the clock in small
// batches while keeping the same ordering and the same arrival reconciliation.
export function* collectJournalPresentationEntitiesChunked(state, out = [], batchSize = 1) {
  out.length = 0;
  const batch = Math.max(1, batchSize | 0);
  let remaining = batch;
  // Snapshot the walked arrays at mint: a suspended walk resumes after providers
  // splice/swap-pop these same arrays, and a live-index cursor silently skips the
  // row moved under it (or drops it from the committed set entirely). Dead refs
  // still filter through pushAlive's alive check at push time.
  const list = state?.entityList?.slice();
  if (list) {
    for (let i = 0; i < list.length; i++) {
      pushAlive(out, list[i]);
      if (--remaining === 0) { remaining = batch; yield; }
    }
  }
  const dressing = state?.world?.dressing;
  const rows = Array.isArray(dressing?.rows) ? dressing.rows.slice() : null;
  if (rows) {
    for (let i = 0; i < rows.length; i++) {
      pushAlive(out, rows[i]);
      if (--remaining === 0) { remaining = batch; yield; }
    }
  }
  // Rows appended while the walk was suspended do not only sit past the snapshot
  // tail: a destroy's swap-pop plus a later spawn leaves the live list no longer
  // than the snapshot while the newcomer hides inside it. Sweep every disturbed
  // position (identity mismatch or beyond the snapshot span) in both walked
  // arrays; the Set dedupe keeps each committed row exactly-once.
  yield* appendArrivals(state?.entityList, list, out);
  yield* appendArrivals(dressing?.rows, rows, out);
  return out;
}

function* appendArrivals(live, snapshot, out) {
  if (!live || !snapshot) return;
  let seen, scanned = 0;
  for (let i = 0; i < live.length; i++) {
    const row = live[i];
    if (row !== snapshot[i] && !(seen ??= new Set(snapshot)).has(row)) {
      seen.add(row);
      pushAlive(out, row);
      yield;
    } else if (++scanned % 64 === 0) yield;
  }
}

// A synchronous read cannot yield to a spawn or removal. Walk each source
// directly without snapshots, membership sets or per-row iterator results.
export function collectJournalPresentationEntities(state, out = []) {
  out.length = 0;
  const list = state?.entityList, rows = state?.world?.dressing?.rows;
  if (list) for (let i = 0; i < list.length; i++) pushAlive(out, list[i]);
  if (Array.isArray(rows)) for (let i = 0; i < rows.length; i++) pushAlive(out, rows[i]);
  return out;
}
