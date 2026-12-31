// The walls' part of the battle table's outside rows.
//
// A resting wall's rows are kept and copied, never worked out again: core/fixedWalls.js names the ones that
// changed. Rows keep the order of the 'stations' lane, because the Blood passes break ties by row.
import { borrowProxyWorldPrimitives, proxyScaleFor, resolveCollisionProxyManifest } from '../../data/collisionProxyManifests.js';
import { mayHoldAssistChain } from '../../combat/impulseKernel.js';
import { collidesFlipEpoch, entityIndexLaneVersion, indexedTypeScan } from '../../world/livingWorldViews.js';
import { fixedWallMarks, isWallAtRest, visitFixedWallMarks } from '../fixedWalls.js';

const LANE = ['stations'];
const EDGE_WU = 64; // a wall this near the window's edge is asked each step, so the kept rows last at least this much travel

/**
 * Write the rows of every station at rows.n. `write(e)` puts one station's rows there, or none when it is out of
 * the window. Only stations that are not at rest, and walls just marked, are asked anything.
 */
export function writeStations(rows, state, signature, origin, window, write) {
  const lane = indexedTypeScan(state, LANE[0]);
  const version = rows.plain ? -1 : entityIndexLaneVersion(state, LANE);
  // A hot lure can be any body: the mark is never a wall in its own table.
  if (version < 0 || signature.type === 'station') { rows.walls = null; return writeLane(lane, write); }
  const marks = fixedWallMarks(), collides = collidesFlipEpoch(), { x, z } = signature.pos;
  const same = (w) => w.version === version && w.collides === collides && w.lane === lane
    && w.originX === origin.x && w.originZ === origin.z;
  const w = rows.walls;
  if (w && same(w)) {
    if (!w.resting) { if (w.marks === marks) return writeLane(lane, write); }
    // Inside this much travel no resting wall crosses the edge of the window.
    else if (Math.abs(x - w.x) < w.slack && Math.abs(z - w.z) < w.slack && refresh(w)) return;
  }
  build();

  /** What the pilot holds or drags is his while he does. Claims by throw or blast run out by themselves. */
  function rests(e) {
    const tether = state.player?.tether, load = state.player?.masslineImpacts;
    return isWallAtRest(e) && !(tether?.active && tether.targetId === e.id)
      && !(load?.tracking && load.massId === e.id) && !mayHoldAssistChain(e, state);
  }

  function refresh(w) {
    const { awake } = w, wake = (cell) => { if (cell?.rest) { cell.rest = false; awake.push(cell); } };
    if (!visitFixedWallMarks(w.marks, (e) => wake(w.cells.get(e)))) return false;
    w.marks = marks;
    const tether = state.player?.tether, load = state.player?.masslineImpacts;
    if (tether?.active) wake(w.cells.get(state.entities?.get?.(tether.targetId)));
    if (load?.tracking) wake(w.cells.get(state.entities?.get?.(load.massId)));
    const base = rows.n;
    if (base + w.size > rows.cap) return false;
    if (w.base !== base) place(w, base);
    for (let k = 0; k < awake.length;) {
      const cell = awake[k];
      rows.n = base + cell.first;
      write(cell.e);
      if (rows.n !== base + cell.first + cell.count) { rows.n = base; return false; }
      const spare = margin(cell.e, w.x, w.z, window);
      if (spare >= EDGE_WU && rests(cell.e)) {
        keep(w, base, cell.first, cell.count);
        cell.rest = true;
        w.slack = Math.min(w.slack, spare);
        awake[k] = awake[awake.length - 1];
        awake.pop();
      } else k++;
    }
    rows.n = base + w.size;
    return true;
  }

  function build() {
    const base = rows.n, cells = new Map(), awake = [];
    let slack = Infinity, resting = 0;
    for (const e of lane) {
      if (e?.type !== 'station') continue;
      const first = rows.n - base;
      write(e);
      const spare = margin(e, x, z, window);
      const cell = { e, first, count: rows.n - base - first, rest: spare >= EDGE_WU && rests(e) };
      cells.set(e, cell);
      if (!cell.rest) { awake.push(cell); continue; }
      resting++;
      slack = Math.min(slack, spare);
    }
    const size = rows.n - base;
    const w = rows.walls = { version, collides, lane, marks, originX: origin.x, originZ: origin.z, x, z,
      slack, cells, awake, resting, base, size, bodies: [], shapes: [], columns: [] };
    if (!resting) return;
    // A table that could not take every row says so again each step, the plain way.
    if (rows.n >= rows.cap) { rows.walls = null; return; }
    for (const name in rows.out) w.columns.push([rows.out[name], new Float32Array(size)]);
    keep(w, base, 0, size);
  }

  /** Copy finished rows out of the table. */
  function keep(w, base, first, count) {
    for (const [out, kept] of w.columns) kept.set(out.subarray(base + first, base + first + count), first);
    for (let i = first; i < first + count; i++) { w.bodies[i] = rows.list[base + i]; w.shapes[i] = rows.shapes[base + i]; }
  }

  /** The rows before the walls grew or shrank: put the kept ones where they belong now. */
  function place(w, base) {
    for (const [out, kept] of w.columns) out.set(kept, base);
    for (let i = 0; i < w.size; i++) { rows.list[base + i] = w.bodies[i]; rows.shapes[base + i] = w.shapes[i]; }
    w.base = base;
  }
}

/** How far the pilot can go along either axis from (x, z) before this wall enters or leaves the window. */
function margin(e, x, z, window) {
  if (!e.pos) return 0;
  return Math.abs(window - Math.max(Math.abs(e.pos.x - x), Math.abs(e.pos.z - z))) - 1e-6;
}

function writeLane(lane, write) {
  for (const e of lane) if (e?.type === 'station') write(e);
}

/**
 * The wall rows of a fixed body with a foundryHallBox or levelSolidBox: one shape per solid primitive
 * of its resolved collision shape (borrowed world primitives, read at once). A circle stays a disc,
 * an obb and a capsule become boxes (a capsule as its tight box), a compact hull its tight box in the
 * body's own turn. No manifest primitives: the declared axis-aligned box. No box data: no shapes.
 */
const wallShapeCache = new WeakMap();
const noWallShapes = Object.freeze([]);

export function wallShapes(e) {
  const data = e.data;
  const box = data?.foundryHallBox || data?.levelSolidBox || data?.vaultBulkhead || (e.dressingResident && data);
  if (!box) return noWallShapes;
  // Walls stand still for thousands of steps; resolving and borrowing primitives every step is the
  // waste. Keep dimensions by value since a room can resize an existing box.
  const hit = wallShapeCache.get(e);
  const rot = Number.isFinite(e.rot) ? e.rot : 0;
  if (hit && hit.x === e.pos.x && hit.z === e.pos.z && hit.rot === rot
    && hit.radius === e.radius && hit.own === e.physicsBody?.collisionProxyManifest
    && hit.named === data.collisionProxy && hit.box === box && hit.hx === box.hx && hit.hz === box.hz
    && hit.dockRadius === data.dockRadius && hit.bearing === data.corridorBearingDeg
    && hit.dressing === e.dressingResident && hit.place === data.placeId && hit.scale === data.passageStoneScale) return hit.shapes;
  const manifest = resolveCollisionProxyManifest(e) || e.physicsBody?.collisionProxyManifest || null;
  const remember = (shapes) => {
    wallShapeCache.set(e, { x: e.pos.x, z: e.pos.z, rot, radius: e.radius,
      own: e.physicsBody?.collisionProxyManifest, named: data.collisionProxy, box, hx: box.hx, hz: box.hz,
      dockRadius: data.dockRadius, bearing: data.corridorBearingDeg, dressing: e.dressingResident,
      place: data.placeId, scale: data.passageStoneScale, shapes });
    return shapes;
  };
  if (e.dressingResident && e.data.passageStoneScale) {
    // Positive extents opt into swept wall handling. The actual contact
    // surface comes from the mesh planes, never a bounding box.
    return remember([{ x: e.pos.x, z: e.pos.z, r: e.radius, hx: e.radius, hz: e.radius,
      cos: Math.cos(rot), sin: Math.sin(rot), stone: e.data.placeId, scale: e.data.passageStoneScale }]);
  }
  if (manifest?.compactHull?.length) {
    const scale = proxyScaleFor(e, manifest);
    let loX = Infinity, hiX = -Infinity, loZ = Infinity, hiZ = -Infinity;
    for (const p of manifest.compactHull) {
      loX = Math.min(loX, p.x * scale); hiX = Math.max(hiX, p.x * scale);
      loZ = Math.min(loZ, p.z * scale); hiZ = Math.max(hiZ, p.z * scale);
    }
    const hx = (hiX - loX) / 2, hz = (hiZ - loZ) / 2;
    const c = Math.cos(rot), s = Math.sin(rot);
    const mx = (loX + hiX) / 2, mz = (loZ + hiZ) / 2;
    return remember([{ x: e.pos.x + c * mx - s * mz, z: e.pos.z + s * mx + c * mz,
      hx, hz, r: Math.hypot(hx, hz), cos: c, sin: s }]);
  }
  const shapes = [];
  for (const p of manifest ? borrowProxyWorldPrimitives(e, manifest) : []) {
    if (p.kind === 'circle') {
      shapes.push({ x: p.x, z: p.z, hx: 0, hz: 0, r: p.r, cos: 1, sin: 0 });
    } else if (p.kind === 'capsule') {
      const dx = p.bx - p.ax, dz = p.bz - p.az, len = Math.hypot(dx, dz);
      if (e.dressingResident && len > 0) {
        shapes.push({ x: (p.ax + p.bx) / 2, z: (p.az + p.bz) / 2, hx: len / 2, hz: 0, round: p.r,
          r: len / 2 + p.r, cos: dx / len, sin: dz / len });
        continue;
      }
      const hx = len / 2 + p.r;
      shapes.push({ x: (p.ax + p.bx) / 2, z: (p.az + p.bz) / 2, hx, hz: p.r,
        r: Math.hypot(hx, p.r), cos: len ? dx / len : 1, sin: len ? dz / len : 0 });
    } else if (p.kind === 'obb') {
      shapes.push({ x: p.x, z: p.z, hx: p.hx, hz: p.hz, r: Math.hypot(p.hx, p.hz),
        cos: Math.cos(p.rot || 0), sin: Math.sin(p.rot || 0) });
    }
  }
  if (shapes.length) return remember(shapes);
  const hx = Number(box.hx) || 0, hz = Number(box.hz) || 0;
  return remember(hx || hz ? [{ x: e.pos.x, z: e.pos.z, hx, hz, r: Math.hypot(hx, hz), cos: 1, sin: 0 }] : []);
}
