// helpers.pack: the one door to light enemies (ships and Brood) for everything that hurts, aims at or counts them.
import * as L from './battleLayout.js';
import { burnOf } from '../../data/lightKinds.js';
import { STATUS_DEFS } from '../../data/combatDefs.js';
import { bombSurfaceFalloff } from '../../combat/bombDynamics.js';
import { CRYO_LOCK_STATUS_ID, cryoLockControlScale } from '../../combat/cryoLock.js';

const NO_STRIKE = Object.freeze({ hits: 0, killed: 0 });
/** Bodies one line cuts. */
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
 * @param {Function} io.credited  (ownerId) => is this the pilot's own source
 * @param {Function} io.getEntity (id) => entity
 * @param {Function} io.spawn     queue one light enemy
 * @param {Function} io.queued    how many wait to be born
 * @param {Function} [io.held]    enemies a full body is playing (roped or lifted)
 * @param {Function} [io.broodCount] how many of them are Brood, alive or queued
 * @param {Function} [io.paused]  true while a Swarm round is paused: a blast then neither removes nor reports
 * @param {Function} [io.blastKill] (slot, gen, pos) told when a blast kills a row, with the blast centre
 */
export function createPackFront(io) {
  const struckBy = new WeakMap();
  const active = () => { const t = io.table(); return t && t.rows() > 0 ? t : null; };

  function targetable(t, i) {
    const c = t.world.mark.CLASS[i];
    return (c === L.ENEMY || c === L.MINE) && !t.dead(i) && t.world.mark.PHASE[i] !== L.BURIED;
  }

  /** A row read as the plain body every pack consumer already understands (type 'brood'). */
  function target(t, i) {
    const gen = t.world.mark.GEN[i];
    return { id: `light:${i}:${gen}`, type: 'brood', alive: true,
      pos: { x: t.x(i), z: t.z(i) }, vel: { x: t.world.body.VX[i], z: t.world.body.VZ[i] },
      radius: t.world.body.RAD[i], valid: true, score: 0, statuses: [] };
  }

  const finiteXZ = (p) => !!p && Number.isFinite(p.x) && Number.isFinite(p.z);

  /** Piercing belongs to this shot's life, even if a projectile shell is reused. */
  function priorHits(projectile) {
    const shot = projectile && struckBy.get(projectile);
    return shot && shot.id === projectile.id && shot.life === projectile.occupantGeneration ? shot.rows : null;
  }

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
    if (io.paused?.()) return NO_STRIKE;
    const credited = io.credited(ownerId);
    if (!credited && !anyone) return NO_STRIKE;
    const blast = cause === 'explosive';
    // Uncapped radial effects have no per-row selection or status callbacks.
    // Keep cones, nearest-N cuts and status lists on their ordered path below.
    if (!dir && maxHits === Infinity && (!statuses || statuses.length === 0) && t.world.caps.bodies <= 0xffff) {
      const result = t.strikeDisc(pos.x, pos.z, radius, dv, blast ? Math.max(flingS, LIGHT_BLAST.flingS) : flingS,
        edge, damage, tangent, fullRadius, causeOf(cause), credited, blast ? LIGHT_BLAST.tumbleS : 0);
      if (blast && result.killed && io.blastKill) {
        // A listener may immediately run another query and spend the answer buffer.
        const slots = t.world.found.slice(0, result.killed);
        for (const i of slots) io.blastKill(i, t.world.mark.GEN[i], { x: pos.x, z: pos.z });
      }
      return result;
    }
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
        if (t.dead(hit.i)) { killed++; if (blast) io.blastKill?.(hit.i, t.world.mark.GEN[hit.i], { x: pos.x, z: pos.z }); }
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

    /** A one-off blast on the rows only, whoever set it off and whichever side they are on. */
    blast(request) {
      const t = active();
      return t ? strikeRows(t, { cause: 'explosive', edge: 0, ...request, anyone: true }) : NO_STRIKE;
    },

    /** Every live enemy row touching a disc, for a room law with its own shape: visit(table, slot). */
    visit(pos, radius, fn) {
      const t = active();
      if (!t || !finiteXZ(pos) || !(radius > 0)) return;
      for (const i of t.disc(pos.x, pos.z, radius)) if (t.world.mark.CLASS[i] === L.ENEMY && !t.dead(i) && t.world.mark.PHASE[i] !== L.BURIED) fn(t, i);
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
      const t = active();
      return t ? strikeRows(t, request) : NO_STRIKE;
    },

    line(request = {}) {
      const t = active();
      const { from, to, radius = 0, damage, ownerId, cause = 'direct', maxTargets = LINE_HIT_MAX } = request;
      let hits = 0, killed = 0;
      if (t && finiteXZ(from) && finiteXZ(to) && damage > 0) {
        const credited = io.credited(ownerId);
        const n = t.line(from.x, from.z, to.x, to.z, radius);
        if (n) {
          // A hit can run another query. Copy just the slots this cut will use, in native order.
          const slots = t.world.found.subarray(0, n).slice(0, maxTargets);
          for (const i of slots) {
            t.hit(i, damage, causeOf(cause), credited);
            hits++;
            if (t.dead(i)) killed++;
          }
        }
      }
      return { hits, killed };
    },

    targetsNear(pos, range, out = []) {
      const t = active();
      if (!t || !finiteXZ(pos) || !(range > 0)) return out;
      for (const i of t.disc(pos.x, pos.z, range)) {
        if (targetable(t, i) && Math.hypot(t.x(i) - pos.x, t.z(i) - pos.z) <= range) out.push(target(t, i));
      }
      return out;
    },

    targetOnLine(request) {
      const t = active();
      if (!t) return null;
      const { from, to, radius = 0 } = request;
      const n = t.line(from.x, from.z, to.x, to.z, radius);
      return n ? target(t, t.world.found[0]) : null;
    },

    strikeTarget(id, request = {}) {
      const { damage = 0, dv = 0, dir = null, cause = 'direct', ownerId } = request;
      const row = parse(id);
      if (!row || !io.credited(ownerId)) return false;
      if (row.t.world.mark.PHASE[row.i] === L.BURIED) return false;
      if (dv && dir) row.t.push(row.i, dir.x * dv, dir.z * dv, 0, true);
      if (damage > 0) row.t.hit(row.i, damage, causeOf(cause), true);
      return true;
    },

    /** Lobs in a disc change course: back where they came from, or (home) into the middle. A turned one hurts
     *  nobody. `out` receives where and when each will land. */
    turnLobs(pos, radius, speed, home, out = null) {
      // Shots outlive the last body row, so this asks for the table itself, never for rows.
      const t = io.table();
      if (!t || !finiteXZ(pos)) return;
      const { shot, h } = t.world, o = t.origin;
      for (let s = 0; s < h[L.H_QN]; s++) {
        if (shot.Q_STYLE[s] !== 2 || !(shot.Q_DAMAGE[s] > 0)) continue;
        const sx = shot.Q_X[s] + o.x, sz = shot.Q_Z[s] + o.z;
        if ((sx - pos.x) ** 2 + (sz - pos.z) ** 2 > radius * radius) continue;
        const flown = Math.max(0, shot.Q_SPAN[s] - shot.Q_LIFE[s]);
        const x = home ? pos.x : sx - shot.Q_VX[s] * flown;
        const z = home ? pos.z : sz - shot.Q_VZ[s] * flown;
        const seconds = Math.max(0.12, Math.hypot(x - sx, z - sz) / speed);
        shot.Q_TX[s] = x - o.x;
        shot.Q_TZ[s] = z - o.z;
        shot.Q_VX[s] = (x - sx) / seconds;
        shot.Q_VZ[s] = (z - sz) / seconds;
        shot.Q_LIFE[s] = shot.Q_SPAN[s] = seconds;
        shot.Q_DAMAGE[s] = 0;
        if (out) out.push({ x, z, at: io.now() + seconds });
      }
    },

    /** The first body a swept round meets (catch radii counted, bt_first). Fills `out`, or returns null.
     *  Rows this round already struck are left out by slot; a slot reused by a new life is not. */
    sweep(request, out = {}) {
      const t = active();
      const { from, to, radius = 0, projectile = null } = request;
      if (!t || !finiteXZ(from) || !finiteXZ(to)) return null;
      const slot = t.first(from.x, from.z, to.x, to.z, radius, priorHits(projectile), from.y, to.y);
      if (slot < 0) return null;
      const time = t.world.times[0];
      out.ok = true;
      out.wave = null;
      out.kind = 'light';
      out.projectileId = projectile?.id;
      out.projectileGeneration = projectile?.occupantGeneration;
      out.slot = slot;
      out.life = t.world.mark.GEN[slot];
      out.t = time;
      out.x = from.x + (to.x - from.x) * time;
      out.z = from.z + (to.z - from.z) * time;
      return out;
    },

    commit(candidate, request = {}) {
      if (candidate?.kind !== 'light') return { ok: false, reason: 'stale_light_contact' };
      const { projectileId, ownerId, damage, sourceId, damageType } = request;
      const t = active();
      const projectile = projectileId == null ? null : io.getEntity(projectileId);
      if (!t || !projectile || projectile.type !== 'projectile' || projectile.alive === false
        || (candidate.projectileId != null && candidate.projectileId !== projectileId)
        || (candidate.projectileGeneration != null && candidate.projectileGeneration !== projectile.occupantGeneration)) {
        return { ok: false, reason: 'stale_light_contact' };
      }
      const i = candidate.slot;
      let struck = priorHits(projectile);
      if (!t.live(i, candidate.life) || struck?.get(i) === candidate.life) return { ok: false, reason: 'stale_light_life' };
      if (!(damage > 0)) return { ok: false, reason: 'invalid_damage' };
      const contact = target(t, i);
      const hullBefore = t.world.body.HULL[i];
      t.hit(i, damage, L.C_SHOT, io.credited(ownerId));
      const fire = burnOf(projectile.data?.damagePacket);
      if (fire.seconds > 0) t.burn(i, fire.seconds, fire.heat);
      if (!struck) {
        struck = new Map();
        struckBy.set(projectile, { id: projectile.id, life: projectile.occupantGeneration, rows: struck });
      }
      struck.set(i, candidate.life);
      const hullAfter = t.world.body.HULL[i];
      return { ok: true, projectileId, ownerId: ownerId ?? null, sourceId: sourceId || null,
        damageType: damageType || null, wave: null, targetKind: 'light', targetId: contact.id,
        targetLife: candidate.life, pos: { x: candidate.x, z: candidate.z }, damage: hullBefore - hullAfter,
        hullBefore, hullAfter, killed: t.dead(i), target: contact };
    },

    /** Nearest body for a turret or a called ally. */
    nearest(request, out = {}) {
      const t = active();
      const { from, range } = request || {};
      if (!t || !finiteXZ(from) || !(range >= 0)) return null;
      const i = t.nearest(from.x, from.z, range);
      if (i < 0) return null;
      const distanceSq = (t.x(i) - from.x) ** 2 + (t.z(i) - from.z) ** 2;
      const row = target(t, i);
      return Object.assign(out, { ok: true, wave: null, kind: 'light', id: row.id, life: t.world.mark.GEN[i],
        radius: row.radius, distanceSq, pos: row.pos, vel: row.vel });
    },

    /** Anything a bolt or blast could meet, dropped mines included. */
    any: () => !!active(),
    /** Queue a light enemy: {enemyId, x, z, vx?, vz?, hx?, hz?, swarm?, hull?, shield?, burn?, credit?, tag?}. Born at the next step. */
    spawn: (request) => io.spawn(request),
    /** Light ships alive, grabbed or waiting to be born. The Brood is counted apart (helpers.broodRows). */
    count: () => (io.table()?.enemies() || 0) + io.queued() + (io.held?.() || 0) - (io.broodCount?.() || 0),
  };
  return pack;
}
