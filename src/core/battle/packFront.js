// helpers.pack: the one door to light enemies for everything that hurts, aims at or counts them. While the old
// Brood still runs it is asked too, and with an empty table every answer is exactly the Brood's own.
import * as L from './battleLayout.js';
import { burnOf } from '../../data/lightKinds.js';
import { STATUS_DEFS } from '../../data/combatDefs.js';
import { bombSurfaceFalloff } from '../../combat/bombDynamics.js';
import { CRYO_LOCK_STATUS_ID, cryoLockControlScale } from '../../combat/cryoLock.js';

const NO_STRIKE = Object.freeze({ hits: 0, killed: 0 });
/** The Brood's own cap on bodies cut by one line (swarmBrood DIRECT_HIT_MAX). */
const LINE_HIT_MAX = 4;
const ID = /^light:(\d+):(\d+)$/;
/** A blast leaves what it throws out of control this long, and free of its top speed this long. Chosen. */
export const LIGHT_BLAST = Object.freeze({ tumbleS: 1.2, flingS: 0.5 });
/** The share of a status's slow a row takes: what the status takes off a ship's movement. */
export const slowOf = (id) => id === CRYO_LOCK_STATUS_ID ? 1 - cryoLockControlScale(1)
  : 1 - (STATUS_DEFS.find((d) => d.id === id)?.effects?.multipliers?.movement ?? 1);

const causeOf = (cause) => cause === 'explosive' ? L.C_BLAST : cause === 'collision' ? L.C_CRASH
  : cause === 'fire' ? L.C_FIRE : cause === 'tether' ? L.C_ROPE : L.C_SHOT;

/**
 * @param {object} io
 * @param {Function} io.table     the light table, or null while nothing has ever been spawned
 * @param {Function} io.brood     today's helpers.brood, or null
 * @param {Function} io.arena     the swarmArena system, or null (Brood bolt and turret doors)
 * @param {Function} io.credited  (ownerId) => is this the pilot's own source
 * @param {Function} io.getEntity (id) => entity
 * @param {Function} io.spawn     queue one light enemy
 * @param {Function} io.queued    how many wait to be born
 * @param {Function} [io.held]    enemies a full body is playing (roped or lifted)
 */
export function createPackFront(io) {
  const struckBy = new WeakMap();
  const active = () => { const t = io.table(); return t && t.rows() > 0 ? t : null; };

  function targetable(t, i) {
    const c = t.world.mark.CLASS[i];
    return (c === L.ENEMY || c === L.MINE) && !t.dead(i);
  }

  /** A row read as the plain body every pack consumer already understands (type 'brood'). */
  function target(t, i) {
    const gen = t.world.mark.GEN[i];
    return { id: `light:${i}:${gen}`, type: 'brood', alive: true,
      pos: { x: t.x(i), z: t.z(i) }, vel: { x: t.world.body.VX[i], z: t.world.body.VZ[i] },
      radius: t.world.body.RAD[i], valid: true, score: 0, statuses: [] };
  }

  /** Rows crossed by a segment, nearest first. */
  function onSegment(t, from, to, radius) {
    const dx = to.x - from.x, dz = to.z - from.z;
    const len2 = dx * dx + dz * dz;
    const hits = [];
    for (const i of t.disc(from.x + dx / 2, from.z + dz / 2, Math.sqrt(len2) / 2 + radius)) {
      if (!targetable(t, i)) continue;
      const rx = from.x - t.x(i), rz = from.z - t.z(i);
      const reach = radius + t.world.body.RAD[i];
      const c = rx * rx + rz * rz - reach * reach;
      let at = 0;
      if (c > 0) {
        const b = rx * dx + rz * dz;
        const disc = b * b - len2 * c;
        if (len2 <= 0 || b >= 0 || disc < 0) continue;
        at = (-b - Math.sqrt(disc)) / len2;
        if (at > 1) continue;
      }
      hits.push({ i, t: at });
    }
    return hits.sort((a, b) => a.t - b.t || a.i - b.i);
  }

  const finiteXZ = (p) => !!p && Number.isFinite(p.x) && Number.isFinite(p.z);

  /** What a status on a blast does to a row: fire, a slow, loss of control. */
  function afflict(t, i, statuses) {
    for (const status of statuses) {
      const fire = burnOf({ statuses: [status] });
      if (fire.seconds > 0) t.burn(i, fire.seconds, fire.heat);
      else if (status.id === 'status_tumbling') t.tumble(i, LIGHT_BLAST.tumbleS);
      else t.mire(i, slowOf(status.id));
    }
  }

  /**
   * THE blast rule for rows: full strength at the middle of a body's near side, falling in a straight line to
   * `edge` at the rim (bombSurfaceFalloff, the Bomb's own law). `anyone` lets a blast that is not the pilot's
   * still hurt; it just claims and pays nothing.
   */
  function strikeRows(t, { pos, radius, damage = 0, dv = 0, flingS = 0, edge = 1, cause = 'direct', dir = null,
    halfAngleDeg = 0, maxHits = Infinity, ownerId, anyone = false, tangent = 0, statuses = null, fullRadius = 0 } = {}) {
    if (!finiteXZ(pos) || !(radius > 0)) return NO_STRIKE;
    const credited = io.credited(ownerId);
    if (!credited && !anyone) return NO_STRIKE;
    const blast = cause === 'explosive';
    const found = [];
    for (const i of t.disc(pos.x, pos.z, radius)) {
      if (!targetable(t, i)) continue;
      const dx = t.x(i) - pos.x, dz = t.z(i) - pos.z;
      const r = t.world.body.RAD[i];
      const d = Math.hypot(dx, dz);
      if (d > radius + r) continue;
      if (dir && d > r) {
        const off = Math.abs(Math.atan2(dir.x * dz - dir.z * dx, dir.x * dx + dir.z * dz));
        if (off > halfAngleDeg * Math.PI / 180 + Math.asin(Math.min(1, r / d))) continue;
      }
      found.push({ i, d, nx: d > 1e-4 ? dx / d : 0, nz: d > 1e-4 ? dz / d : 1,
        share: edge + (1 - edge) * bombSurfaceFalloff(d, r, radius) });
    }
    if (found.length > maxHits) {
      found.sort((a, b) => a.d - b.d || a.i - b.i);
      found.length = maxHits;
    }
    let killed = 0;
    for (const hit of found) {
      const push = dv * hit.share;
      if (push) {
        // A cross-current bends the push and keeps its size (the Havoc bomb).
        const norm = Math.hypot(1, tangent);
        const x = (hit.nx - hit.nz * tangent) / norm, z = (hit.nz + hit.nx * tangent) / norm;
        // Thrown by a blast, a row tumbles and bowls into its neighbours; the claim travels with it.
        t.push(hit.i, x * push, z * push, blast ? Math.max(flingS, LIGHT_BLAST.flingS) : flingS, credited);
        if (blast) t.tumble(hit.i, LIGHT_BLAST.tumbleS);
      }
      if (statuses) afflict(t, hit.i, statuses);
      if (damage > 0) {
        // Full damage out to fullRadius, then the same line down to the rim (impulse charges; the push keeps falling).
        const share = fullRadius > 0 && radius > fullRadius ? Math.min(1, hit.share * radius / (radius - fullRadius)) : hit.share;
        t.hit(hit.i, damage * share, causeOf(cause), credited);
        if (t.dead(hit.i)) killed++;
      }
    }
    return { hits: found.length, killed };
  }

  function parse(id) {
    const t = active();
    const match = typeof id === 'string' ? ID.exec(id) : null;
    if (!t || !match) return null;
    const i = Number(match[1]);
    return t.live(i, Number(match[2])) ? { t, i } : null;
  }

  /** A row by id, hurt whoever the owner is; only the pilot's own work claims it. */
  function wound(id, damage, ownerId, cause = 'explosive') {
    const row = parse(id);
    if (!row) return false;
    row.t.hit(row.i, damage, causeOf(cause), io.credited(ownerId));
    return true;
  }

  const pack = {
    wound,

    /** A one-off blast on the rows only, whoever set it off. The old Brood hears blasts through their events. */
    blast(request) {
      const t = active();
      return t ? strikeRows(t, { cause: 'explosive', edge: 0, ...request, anyone: true }) : NO_STRIKE;
    },

    /** Every live enemy row touching a disc, for a room law with its own shape: visit(table, slot). */
    visit(pos, radius, fn) {
      const t = active();
      if (!t || !finiteXZ(pos) || !(radius > 0)) return;
      for (const i of t.disc(pos.x, pos.z, radius)) if (t.world.mark.CLASS[i] === L.ENEMY && !t.dead(i)) fn(t, i);
    },

    /** The nearest live enemy row whose centre is within `radius` and passes `test`, or null. */
    rowIn(pos, radius, test = null) {
      let best = null, nearest = radius;
      pack.visit(pos, radius, (t, i) => {
        const d = Math.hypot(t.x(i) - pos.x, t.z(i) - pos.z);
        if (d <= nearest && (!test || test(t, i))) { nearest = d; best = target(t, i); }
      });
      return best;
    },

    strike(request) {
      const b = io.brood()?.strike(request);
      const t = active();
      const own = t ? strikeRows(t, request) : NO_STRIKE;
      if (!own.hits) return b || NO_STRIKE;
      return { hits: (b?.hits || 0) + own.hits, killed: (b?.killed || 0) + own.killed };
    },

    line(request = {}) {
      const arena = io.arena();
      const b = arena?.damageBroodSegment ? arena.damageBroodSegment(request) : io.brood()?.line(request);
      const t = active();
      const { from, to, radius = 0, damage, ownerId, cause = 'direct', maxTargets = LINE_HIT_MAX } = request;
      let hits = 0, killed = 0;
      if (t && finiteXZ(from) && finiteXZ(to) && damage > 0) {
        const credited = io.credited(ownerId);
        for (const { i } of onSegment(t, from, to, radius).slice(0, maxTargets)) {
          t.hit(i, damage, causeOf(cause), credited);
          hits++;
          if (t.dead(i)) killed++;
        }
      }
      if (!hits) return b || { hits: 0, killed: 0 };
      return { hits: (b?.hits || 0) + hits, killed: (b?.killed || 0) + killed };
    },

    targetsNear(pos, range, out = []) {
      io.brood()?.targetsNear(pos, range, out);
      const t = active();
      if (!t || !finiteXZ(pos) || !(range > 0)) return out;
      for (const i of t.disc(pos.x, pos.z, range)) {
        if (targetable(t, i) && Math.hypot(t.x(i) - pos.x, t.z(i) - pos.z) <= range) out.push(target(t, i));
      }
      return out;
    },

    targetOnLine(request) {
      const b = io.brood()?.targetOnLine(request) || null;
      const t = active();
      if (!t) return b;
      const { from, to, radius = 0 } = request;
      const first = onSegment(t, from, to, radius)[0];
      if (!first) return b;
      const row = target(t, first.i);
      const far = (p) => (p.x - from.x) ** 2 + (p.z - from.z) ** 2;
      return b && far(b.pos) <= far(row.pos) ? b : row;
    },

    strikeTarget(id, request = {}) {
      if (typeof id !== 'string' || !id.startsWith('light:')) return io.brood()?.strikeTarget(id, request) || false;
      const { damage = 0, dv = 0, dir = null, cause = 'direct', ownerId } = request;
      const row = parse(id);
      if (!row || !io.credited(ownerId)) return false;
      if (dv && dir) row.t.push(row.i, dir.x * dv, dir.z * dv, 0, true);
      if (damage > 0) row.t.hit(row.i, damage, causeOf(cause), true);
      return true;
    },

    turnLobs(...args) { return io.brood()?.turnLobs(...args); },

    /** The first body a swept round meets. Fills `out`, or returns null. */
    sweep(request, out = {}) {
      const b = io.arena()?.queryBroodProjectileHit?.(request, out) || null;
      const t = active();
      const { from, to, radius = 0, projectile = null } = request;
      if (!t || !finiteXZ(from) || !finiteXZ(to)) return b;
      const struck = projectile ? struckBy.get(projectile) : null;
      const first = onSegment(t, from, to, radius).find(({ i }) => !struck?.has(`${i}:${t.world.mark.GEN[i]}`));
      if (!first || (b && b.t <= first.t)) return b;
      out.ok = true;
      out.wave = null;
      out.kind = 'light';
      out.slot = first.i;
      out.life = t.world.mark.GEN[first.i];
      out.t = first.t;
      out.x = from.x + (to.x - from.x) * first.t;
      out.z = from.z + (to.z - from.z) * first.t;
      return out;
    },

    commit(candidate, request = {}) {
      if (candidate?.kind !== 'light') {
        return io.arena()?.commitBroodProjectileHit?.(candidate, request) || { ok: false, reason: 'brood_unavailable' };
      }
      const { projectileId, ownerId, damage, sourceId, damageType } = request;
      const t = active();
      const projectile = projectileId == null ? null : io.getEntity(projectileId);
      if (!t || !projectile || projectile.type !== 'projectile') return { ok: false, reason: 'stale_light_contact' };
      const i = candidate.slot, key = `${i}:${candidate.life}`;
      let struck = struckBy.get(projectile);
      if (!t.live(i, candidate.life) || struck?.has(key)) return { ok: false, reason: 'stale_light_life' };
      if (!(damage > 0)) return { ok: false, reason: 'invalid_damage' };
      const contact = target(t, i);
      const hullBefore = t.world.body.HULL[i];
      t.hit(i, damage, L.C_SHOT, io.credited(ownerId));
      const fire = burnOf(projectile.data?.damagePacket);
      if (fire.seconds > 0) t.burn(i, fire.seconds, fire.heat);
      if (!struck) struckBy.set(projectile, struck = new Set());
      struck.add(key);
      const hullAfter = t.world.body.HULL[i];
      return { ok: true, projectileId, ownerId: ownerId ?? null, sourceId: sourceId || null,
        damageType: damageType || null, wave: null, targetKind: 'light', targetId: contact.id,
        targetLife: candidate.life, pos: { x: candidate.x, z: candidate.z }, damage: hullBefore - hullAfter,
        hullBefore, hullAfter, killed: t.dead(i), target: contact };
    },

    /** Nearest body for a turret or a called ally. */
    nearest(request, out = {}) {
      const b = io.arena()?.queryBroodTarget?.(request, out) || null;
      const t = active();
      const { from, range } = request || {};
      if (!t || !finiteXZ(from) || !(range >= 0)) return b;
      const i = t.nearest(from.x, from.z, range);
      if (i < 0) return b;
      const distanceSq = (t.x(i) - from.x) ** 2 + (t.z(i) - from.z) ** 2;
      if (b && b.distanceSq <= distanceSq) return b;
      const row = target(t, i);
      return Object.assign(out, { ok: true, wave: null, kind: 'light', id: row.id, life: t.world.mark.GEN[i],
        radius: row.radius, distanceSq, pos: row.pos, vel: row.vel });
    },

    /** Anything a bolt or blast could meet, dropped mines included. */
    any: () => !!active(),
    /** Queue a light enemy: {enemyId, x, z, vx?, vz?, hx?, hz?, swarm?}. Born at the next step. */
    spawn: (request) => io.spawn(request),
    /** Light enemies alive, grabbed or waiting to be born. The Brood keeps its own count. */
    count: () => (io.table()?.enemies() || 0) + io.queued() + (io.held?.() || 0),
  };
  return pack;
}
