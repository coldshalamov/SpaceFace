// helpers.pack: the one door to light enemies (ships and Brood) for everything that hurts, aims at or counts them.
import * as L from './battleLayout.js';
import { pushLightHull } from './shoveFront.js';
import { measureHitLeverArm } from '../../combat/impulseKernel.js';
import { burnOf } from '../../data/lightKinds.js';
import { STATUS_DEFS } from '../../data/combatDefs.js';
import { CRYO_LOCK_STATUS_ID, cryoLockControlScale } from '../../combat/cryoLock.js';

const NO_STRIKE = Object.freeze({ hits: 0, killed: 0 });
/** Bodies one line cuts. */
const LINE_HIT_MAX = 4;
// Still a straight bolt for movement, contact and drawing. While caught, TX/TZ
// carry its orbit centre, so both a table rebase and swap-removal carry it along.
const ORBITING_BOLT = 4;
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
 * @param {Function} [io.waiting] how many of those are light ships, not Brood
 * @param {Function} [io.held]    enemies a full body is playing (roped or lifted)
 * @param {Function} [io.broodCount] how many of them are Brood, alive or queued
 * @param {Function} [io.paused]  true while a Swarm round is paused: a blast then neither removes nor reports
 * @param {Function} [io.blastKill] (slot, gen, pos) told when a blast kills a row, with the blast centre
 */
export function createPackFront(io) {
  const struckBy = new WeakMap();
  const bolt = { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, center: { x: 0, z: 0 } };
  const active = () => { const t = io.table(); return t && t.rows() > 0 ? t : null; };

  const count = () => (io.table()?.enemies() || 0) + io.queued() + (io.held?.() || 0) - (io.broodCount?.() || 0);

  function targetable(t, i) {
    const c = t.world.mark.CLASS[i];
    return (c === L.ENEMY || c === L.MINE) && !t.dead(i) && t.world.mark.PHASE[i] !== L.BURIED;
  }

  function movableHullMass(t, i) {
    const { mark, body, k } = t.world;
    const kind = mark.KIND[i] * L.K_W;
    if (mark.CLASS[i] !== L.ENEMY || mark.PHASE[i] === L.LATCHED || mark.PHASE[i] === L.BURIED || !(body.INVM[i] > 0)
      || (k[kind + L.K_BITS] & (L.B_BROOD | L.B_ROOTED))) return 0;
    return k[kind + L.K_MASS];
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

  /**
   * A status list reduced to the four numbers Blood applies per victim: fire seconds, fire heat,
   * tumble seconds, mire share. Same split as the old per-status loop (fire, else tumbling, else
   * mire) and the same final columns: each column only ever took the maximum.
   */
  function statusNumbers(statuses) {
    let fireSec = 0, fireHeat = 0, tumbleSec = 0, mireShare = 0;
    if (statuses) for (const status of statuses) {
      const fire = burnOf({ statuses: [status] });
      if (fire.seconds > 0) {
        fireSec = Math.max(fireSec, fire.seconds);
        fireHeat = Math.max(fireHeat, fire.heat);
      } else if (status.id === 'status_tumbling') tumbleSec = Math.max(tumbleSec, LIGHT_BLAST.tumbleS);
      else mireShare = Math.max(mireShare, slowOf(status.id));
    }
    return [fireSec, fireHeat, tumbleSec, mireShare];
  }

  /**
   * THE blast rule for rows: full strength at the middle of a body's near side, falling in a straight line to
   * `edge` at the rim, floored by minShare for a card burst. `anyone` lets a blast that is not the pilot's
   * still hurt; it just claims and pays nothing.
   */
  function strikeRows(t, { pos, radius, damage = 0, dv = 0, flingS = 0, edge = 1, cause = 'direct', dir = null,
    halfAngleDeg = 0, maxHits = Infinity, ownerId, anyone = false, tangent = 0, statuses = null, fullRadius = 0, daisyGen = 0,
    excludeId = null, broodDamage = 0, minShare = 0 } = {}) {
    if (!finiteXZ(pos) || !(radius > 0)) return NO_STRIKE;
    if (io.paused?.()) return NO_STRIKE;
    const credited = io.credited(ownerId);
    if (!credited && !anyone) return NO_STRIKE;
    const blast = cause === 'explosive';
    // One Blood call per strike, cone and cap and statuses included. Blood has no trigonometry,
    // so the cone arrives normalised with cos/sin of the half-angle; a zero or NaN direction and
    // a half-angle of pi or more keep every body, as the old atan2 test did.
    const bodies = t.world.caps.bodies;
    const limit = Number.isFinite(maxHits) ? Math.min(bodies, Math.max(0, Math.trunc(maxHits))) : bodies;
    let coneOn = 0, dirX = 1, dirZ = 0, cosHalf = 1, sinHalf = 0;
    if (dir) {
      const len = Math.hypot(dir.x, dir.z);
      const half = Math.min(Math.PI, Math.max(0, halfAngleDeg * Math.PI / 180));
      if (len > 0 && half < Math.PI) {
        coneOn = 1; dirX = dir.x / len; dirZ = dir.z / len;
        cosHalf = Math.cos(half); sinHalf = Math.sin(half);
      }
    }
    const [fireSec, fireHeat, statusTumble, mireShare] = statusNumbers(statuses);
    // Only skip the life the bullet actually pierced. The slot can be a fresh enemy by now.
    const exclude = typeof excludeId === 'string' ? parse(excludeId)?.i : undefined;
    const result = t.strikeDisc(pos.x, pos.z, radius, dv, blast ? Math.max(flingS, LIGHT_BLAST.flingS) : flingS,
      edge, damage, tangent, fullRadius, causeOf(cause), credited, blast ? LIGHT_BLAST.tumbleS : 0,
      coneOn, dirX, dirZ, cosHalf, sinHalf, limit, fireSec, fireHeat, statusTumble, mireShare, exclude, broodDamage, minShare);
    if (blast && result.killed && io.blastKill) {
      // A listener may immediately run another query and spend the answer buffer.
      const slots = t.world.found.slice(0, result.killed);
      for (const i of slots) {
        const source = { x: pos.x, z: pos.z };
        if (credited && Number.isInteger(daisyGen) && daisyGen > 0) source.daisyGen = daisyGen;
        io.blastKill(i, t.world.mark.GEN[i], source);
      }
    }
    return result;
  }

  function parse(id) {
    const t = active();
    const match = typeof id === 'string' ? ID.exec(id) : null;
    if (!t || !match) return null;
    const i = Number(match[1]);
    return t.live(i, Number(match[2])) ? { t, i } : null;
  }

  function shipRow(id) {
    const row = parse(id);
    if (!row) return null;
    const { t, i } = row, { mark, k } = t.world;
    return mark.CLASS[i] === L.ENEMY && mark.PHASE[i] !== L.BURIED
      && !(k[mark.KIND[i] * L.K_W + L.K_BITS] & L.B_BROOD) ? row : null;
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
        const limit = Number.isNaN(maxTargets) ? 0 : maxTargets === Infinity ? L.LINE_MAX
          : Math.min(L.LINE_MAX, Math.max(0, Math.trunc(maxTargets)));
        const result = t.lineHit(from.x, from.z, to.x, to.z, radius, damage, causeOf(cause), credited, limit);
        hits = result.hits;
        killed = result.killed;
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

    /** Snapshot a bounded set of contacts before a cut or ignition spends the line query. */
    targetsOnLine(from, to, radius, limit) {
      const t = active(), out = [];
      if (!t || !finiteXZ(from) || !finiteXZ(to) || !(radius >= 0) || !(limit > 0)) return out;
      const { mark, k, found } = t.world;
      const n = Math.min(Math.trunc(limit), t.line(from.x, from.z, to.x, to.z, radius));
      for (let j = 0; j < n; j++) {
        const i = found[j], row = target(t, i);
        if (mark.CLASS[i] === L.ENEMY && !(k[mark.KIND[i] * L.K_W + L.K_BITS] & L.B_BROOD)) row.type = 'ship';
        out.push(row);
      }
      return out;
    },

    igniteTarget(id, seconds, ownerId) {
      const row = parse(id);
      if (!row || !io.credited(ownerId) || row.t.world.mark.PHASE[row.i] === L.BURIED || !(seconds > 0)) return false;
      const fire = burnOf({ statuses: [{ id: 'status_burning', durationTicks: seconds * 60 }] });
      return row.t.burn(row.i, fire.seconds, fire.heat, true);
    },

    isShip(id) { return !!shipRow(id); },

    /** The third impact is damage, never another projectile or another pierce. */
    lanceTarget(id, damage, ownerId) {
      const row = shipRow(id);
      if (!row || !io.credited(ownerId) || !(damage > 0)) return false;
      const { t, i } = row, { body } = t.world;
      const shield = body.SHIELD[i];
      const lost = t.hit(i, damage, L.C_SHOT, true);
      if (!(lost > 0 || body.SHIELD[i] < shield)) return false;
      if (!t.dead(i) && movableHullMass(t, i) > 0) t.tumble(i, 1);
      return true;
    },

    /** The pilot slings a ship into the load. Leave it under its own solver through impact. */
    slingTarget(id, to, speed, ownerId) {
      const row = parse(id);
      if (!row || !io.credited(ownerId) || !finiteXZ(to) || !(speed > 0 && Number.isFinite(speed))) return false;
      const { t, i } = row;
      if (!(movableHullMass(t, i) > 0)) return false;
      const dx = to.x - t.x(i), dz = to.z - t.z(i);
      const d = Math.hypot(dx, dz);
      if (!(d >= 1)) return false;
      const owner = io.getEntity(ownerId);
      pushLightHull(t, i, dx / d, dz / d, speed, owner?.physicsBody?.mass || owner?.mass || 1, true);
      return true;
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

    /** Visit enemy gun rounds in the field and any rounds a previous Pull kept.
     * The visitor borrows one view and returns the new velocity. Blood still
     * owns the swept contact and lifetime, including after the pilot takes a shot. */
    turnBolts(field, visit) {
      const t = io.table();
      if (!t) return;
      const { shot: q, h } = t.world, o = t.origin;
      for (let i = 0; i < h[L.H_QN]; i++) {
        const caught = q.Q_STYLE[i] === ORBITING_BOLT;
        if (!caught && (!field || q.Q_STYLE[i] !== 0 || q.Q_TEAM[i] !== 1)) continue;
        if (!(q.Q_LIFE[i] > 0 && q.Q_DAMAGE[i] > 0)) continue;
        const x = q.Q_X[i] + o.x, z = q.Q_Z[i] + o.z;
        if (!caught && (x - field.x) ** 2 + (z - field.z) ** 2 > field.radius ** 2) continue;
        bolt.pos.x = x; bolt.pos.z = z;
        bolt.vel.x = q.Q_VX[i]; bolt.vel.z = q.Q_VZ[i];
        bolt.center.x = q.Q_TX[i] + o.x; bolt.center.z = q.Q_TZ[i] + o.z;
        bolt.held = caught;
        bolt.team = q.Q_TEAM[i]; bolt.damage = q.Q_DAMAGE[i]; bolt.ttl = q.Q_LIFE[i];
        const velocity = visit(bolt);
        if (!velocity) {
          // Swallowed. Zero life leaves no segment to strike on this step.
          q.Q_LIFE[i] = q.Q_DAMAGE[i] = 0;
          continue;
        }
        q.Q_VX[i] = velocity.x; q.Q_VZ[i] = velocity.z;
        q.Q_TEAM[i] = bolt.team; q.Q_DAMAGE[i] = bolt.damage;
        q.Q_LIFE[i] = bolt.ttl;
        if (bolt.held !== caught) {
          q.Q_STYLE[i] = bolt.held ? ORBITING_BOLT : 0;
          q.Q_TX[i] = bolt.center.x - o.x; q.Q_TZ[i] = bolt.center.z - o.z;
        }
      }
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
      // A mine shares the pack's contact adapter, but isn't an enemy hull.
      if (t.world.mark.CLASS[i] === L.MINE) contact.mine = true;
      const hullBefore = t.world.body.HULL[i];
      const shieldBefore = t.world.body.SHIELD[i];
      t.hit(i, damage, L.C_SHOT, io.credited(ownerId));
      // A turned seeker must pass the same shot wards as any other missile.
      // Only the life it actually killed can earn the room bonus.
      if (projectile.data?.seeker && projectile.data.returned && !contact.mine && t.dead(i)) {
        io.returnedKill?.(i, candidate.life);
      }
      const fire = burnOf(projectile.data?.damagePacket);
      if (fire.seconds > 0) t.burn(i, fire.seconds, fire.heat);
      if (!struck) {
        struck = new Map();
        struckBy.set(projectile, { id: projectile.id, life: projectile.occupantGeneration, rows: struck });
      }
      struck.set(i, candidate.life);
      const hullAfter = t.world.body.HULL[i];
      // Physics hands this very contact to weapons for settlement before the
      // round can pierce or bounce. Link shields and wards absorb the whole hit.
      const shot = struckBy.get(projectile);
      shot.pending = hullAfter < hullBefore || t.world.body.SHIELD[i] < shieldBefore ? contact : null;
      shot.slot = i;
      return { ok: true, projectileId, ownerId: ownerId ?? null, sourceId: sourceId || null,
        damageType: damageType || null, wave: null, targetKind: 'light', targetId: contact.id,
        targetLife: candidate.life, pos: { x: candidate.x, z: candidate.z }, damage: hullBefore - hullAfter,
        hullBefore, hullAfter, killed: t.dead(i), target: contact };
    },

    // The accepted life owns one impulse. An id-only event, a later pierce,
    // or either slot being reused cannot spend it again.
    kickShot(projectile, contact, impulse, pos) {
      const shot = struckBy.get(projectile);
      if (!shot || shot.pending !== contact || !contact) return false;
      shot.pending = null;
      const t = active(), i = shot.slot;
      if (!t?.live(i, shot.rows.get(i)) || !priorHits(projectile) || projectile.alive === false) return false;
      const mass = movableHullMass(t, i);
      const magnitude = Math.hypot(impulse.x, impulse.z);
      if (!(mass > 0 && magnitude > 0 && Number.isFinite(magnitude))) return false;
      const owner = io.getEntity(projectile.ownerId);
      const leverArm = measureHitLeverArm(contact, impulse, { pos });
      pushLightHull(t, i, impulse.x / magnitude, impulse.z / magnitude, magnitude / mass,
        owner?.physicsBody?.mass || owner?.mass || 1, io.credited(projectile.ownerId), leverArm);
      return true;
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
    count,
    /** Those of them really out there: born, and not yet dead. */
    living: () => count() - (io.waiting?.() || 0),
  };
  return pack;
}
