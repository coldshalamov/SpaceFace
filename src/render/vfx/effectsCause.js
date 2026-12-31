// Decisions for cause-readable effects. Presentation only: no sim writes.
// Geometry that must be seen is drawn by causeMarks.js from these records.

import { finite } from '../../core/math.js';

// A manual bank can project backwards onto the nose. In chase the stick
// supplies pitch, so the helm publishes cruise on the pose instead of moveZ.
// Keep the automatic helm and the pilot's brake out of this exception.
export function pilotMainCommand(player, input) {
  if (!input || input.brake || input.blocked) return 0;
  const chase = Number.isFinite(input.pitchIntent)
    ? finite(player?._flightFrame?.commandedThrottle, finite(player?.presentationThrottle)) : 0;
  return Math.max(0, Math.min(1.15, Math.max(finite(input.moveZ), chase)));
}

/** How much longer a runway hull's flame gets from the first press to the top of the run. */
const RUNWAY_FLAME = 1.2;
export function runwayFlame(ship) {
  return ship.flags?.boosting ? 1 + RUNWAY_FLAME * Math.max(0, finite(ship._flightFrame?.buildUp)) : 1;
}

/** Engines knocked out by a crash: dark, but for two coughs and the catch. `steady` leaves the coughs out. */
export function enginesDark(ship, steady) {
  const left = -finite(ship._flightFrame?.buildUp);
  if (!(left > 0)) return false;
  return steady || !engineCoughs(ship);
}

/** The two coughs and the catch themselves: a gout of flame each, whatever the throttle says. */
export function engineCoughs(ship) {
  const left = -finite(ship._flightFrame?.buildUp);
  return left > 0 && ((left > 0.8 && left < 0.9) || (left > 0.52 && left < 0.62) || left < 0.2);
}

/**
 * Plume the plasma stream should draw. Leaves the published drive record alone.
 *
 * The motor's own push cannot say whether the pilot is burning: at top speed, after a boost and
 * on a rope swing it reads ~0 with W still down. The drive row's throttle does say it. It is the
 * held key or the motor's push as a share of its full push, whichever is more, so the jet draws
 * the row as it is. The brake, the retros and an open hand are dark.
 */
export function plumeAchievedPicture(driveInfo, actuators) {
  const src = driveInfo || {};
  const out = {
    drive: finite(src.drive),
    throttle: finite(src.throttle),
    speed: finite(src.speed),
    speedDrive: finite(src.speedDrive),
    boost: finite(src.boost),
    cruise: finite(src.cruise),
    reverse: finite(src.reverse),
    retroOnly: !!src.retroOnly,
    brake: finite(src.brake),
    dashFired: !!src.dashFired,
    stutter: finite(src.stutter),
    paceStretch: Number.isFinite(src.paceStretch) ? src.paceStretch : 1,
    // God-rank player trail scale (fh2-feel-swarm-curve-25), authored as 1 for every
    // other hull; the plasma stream clamps it.
    trailScale: Number.isFinite(src.trailScale) ? src.trailScale : 1,
    picture: 'jet',
  };
  if (!actuators) return out;
  const main = Math.max(0, finite(actuators.main));
  // The row clears its reverse while the pilot holds forward, so retros here are never a held burn.
  if (out.retroOnly || (out.reverse > 0.05 && main <= 0.02)) {
    out.drive = 0;
    out.throttle = 0;
    out.speedDrive = 0;
    out.picture = 'retro-dark';
    return out;
  }
  if (out.boost > 0.5 || src.fightingPull) {
    out.picture = out.boost > 0.5 ? 'boost' : 'work';
    return out;
  }
  // Only a dead motor puts the row's drive far under its throttle: nobody is burning that.
  // `main` is an acceleration, not a share: it says whether the motor pushes, never how hard.
  if (out.throttle <= 0.05 || out.drive < out.throttle * 0.5 || (actuators.pilotBrake && main <= 0.02)) {
    out.throttle = 0;
    out.drive = 0;
    out.speedDrive = 0;
    out.picture = 'coast-dark';
    return out;
  }
  out.picture = 'work';
  return out;
}

/** Unsigned hull contacts. The grammar treats an unknown class as a pinprick, so the middle band must say slam itself. */
export function collisionEventClass(severity) {
  const s = Number(severity);
  if (!(s >= 0)) return undefined;
  if (s < 0.22) return 'graze';
  if (s >= 0.8) return 'breakup';
  return 'slam';
}

export function createScarBook(capacity = 24) {
  return { capacity, slots: [], serial: 1 };
}

/** Store the striking weapon's identity color on a scar slot (null when unnamed). */
function scarWeaponColor(slot, weapon) {
  const wr = weapon ? finite(weapon[0]) : NaN;
  const wg = weapon ? finite(weapon[1]) : NaN;
  const wb = weapon ? finite(weapon[2]) : NaN;
  if (Number.isFinite(wr) && Number.isFinite(wg) && Number.isFinite(wb)) {
    slot.wr = Math.min(1, Math.max(0, wr));
    slot.wg = Math.min(1, Math.max(0, wg));
    slot.wb = Math.min(1, Math.max(0, wb));
  } else {
    // Slots are reused objects: an unnamed strike must clear the previous life's weapon.
    slot.wr = null;
    slot.wg = null;
    slot.wb = null;
  }
}

export function noteHullScar(book, hit) {
  if (!book || hit == null || hit.hullId == null) return null;
  const lx = finite(hit.lx);
  const ly = finite(hit.ly);
  const lz = finite(hit.lz);
  const len = Math.hypot(finite(hit.tx), finite(hit.tz)) || 1;
  const ux = finite(hit.tx) / len;
  const uz = finite(hit.tz) / len;
  for (let i = 0; i < book.slots.length; i++) {
    const slot = book.slots[i];
    if (slot.hullId !== hit.hullId || slot.hullGeneration !== (hit.hullGeneration ?? null)
        || slot.onPlate !== !!hit.onPlate) continue;
    const dx = slot.lx - lx, dy = slot.ly - ly, dz = slot.lz - lz;
    if (dx * dx + dy * dy + dz * dz <= 1.2 ** 2) {
      slot.severity = Math.max(slot.severity, finite(hit.severity));
      // A fresh strike on an existing wound re-heats it and re-names the weapon that made it.
      slot.born = finite(hit.now);
      scarWeaponColor(slot, hit.weapon);
      return slot;
    }
  }
  let slot;
  if (book.slots.length >= book.capacity) {
    slot = book.slots[0];
    for (let i = 1; i < book.slots.length; i++) {
      if (book.slots[i].born < slot.born) slot = book.slots[i];
    }
    slot.payload = null;
  } else {
    slot = {};
    book.slots.push(slot);
  }
  slot.hullId = hit.hullId;
  slot.hullGeneration = hit.hullGeneration ?? null;
  slot.lx = lx;
  slot.ly = ly;
  slot.lz = lz;
  slot.onPlate = !!hit.onPlate;
  slot.ux = ux;
  slot.uz = uz;
  slot.severity = finite(hit.severity) || 0.2;
  slot.born = finite(hit.now);
  slot.serial = book.serial++;
  scarWeaponColor(slot, hit.weapon);
  return slot;
}

/** Seconds a fresh scar glows in the striking weapon's own colors before cooling to burn amber. */
export const SCAR_WEAPON_COOL_S = 2.6;

const BURN_SCAR_RGB = Object.freeze([0.86, 0.62, 0.34]);

/**
 * Draw color of one hull scar: a fresh wound still glows in the weapon's own colors, so a crowd
 * of scars reads as who is hitting whom with what; the cooled scar wears the shared burn amber
 * every old mark has always worn. Writes [r,g,b] into `out` and returns it. No allocation.
 */
export function scarDrawColor(slot, now, out) {
  out[0] = BURN_SCAR_RGB[0];
  out[1] = BURN_SCAR_RGB[1];
  out[2] = BURN_SCAR_RGB[2];
  if (!slot || slot.wr == null) return out;
  const age = Math.max(0, finite(now) - finite(slot.born));
  const heat = 1 - Math.min(1, age / SCAR_WEAPON_COOL_S);
  if (heat <= 0) return out;
  const glow = heat * heat * (3 - 2 * heat);
  out[0] = BURN_SCAR_RGB[0] + (slot.wr - BURN_SCAR_RGB[0]) * glow;
  out[1] = BURN_SCAR_RGB[1] + (slot.wg - BURN_SCAR_RGB[1]) * glow;
  out[2] = BURN_SCAR_RGB[2] + (slot.wb - BURN_SCAR_RGB[2]) * glow;
  return out;
}

export function scarHalfLength(slot, now) {
  const age = Math.max(0, finite(now) - finite(slot && slot.born));
  const grow = Math.min(1, age / 0.4);
  const base = 0.35 + Math.min(1, finite(slot && slot.severity)) * 1.4;
  return base * (0.2 + 0.8 * grow);
}

export function hullLocalHit(hull, x, z, tx, tz) {
  const rot = finite(hull && hull.rot);
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const dx = finite(x) - finite(hull && hull.pos && hull.pos.x);
  const dz = finite(z) - finite(hull && hull.pos && hull.pos.z);
  return {
    lx: c * dx + s * dz,
    lz: -s * dx + c * dz,
    tx: c * finite(tx) + s * finite(tz),
    tz: -s * finite(tx) + c * finite(tz),
  };
}

export function scarWorldEnds(slot, hull, now, out = {}) {
  if (!slot || !hull || hull.alive === false || !hull.pos) return null;
  if (slot.hullGeneration != null && slot.hullGeneration !== hull.occupantGeneration) return null;
  const rot = finite(hull.rot);
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const half = scarHalfLength(slot, now);
  const x = hull.pos.x + c * slot.lx - s * slot.lz, z = hull.pos.z + s * slot.lx + c * slot.lz;
  const dx = (c * slot.ux - s * slot.uz) * half, dz = (s * slot.ux + c * slot.uz) * half;
  out.ax = x + dx; out.az = z + dz;
  out.bx = x - dx; out.bz = z - dz;
  return out;
}

export function releaseHullScars(book, hullId) {
  if (!book) return;
  book.slots = book.slots.filter((slot) => slot.hullId !== hullId);
}

export function createHandoffBook() {
  return { pending: [], active: null };
}

export function noteKillHandoff(book, kill, now) {
  if (!book || !kill) return null;
  const pres = kill.presentation || {};
  const pos = pres.position || kill.pos || null;
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return null;
  const vel = pres.targetVelocity || kill.targetVelocity || kill.vel || {};
  const normal = pres.normal || pres.direction || {};
  const rec = {
    victimId: kill.id,
    x: pos.x,
    z: pos.z,
    vx: finite(vel.x),
    vz: finite(vel.z),
    nx: finite(normal.x),
    nz: finite(normal.z) || 1,
    at: finite(now),
    wreckId: null,
    bound: false,
  };
  book.pending.push(rec);
  if (book.pending.length > 4) book.pending.shift();
  return rec;
}

export function offerWreckHandoff(book, entity, now) {
  if (!book || !entity || entity.type !== 'wreck' || !entity.pos) return null;
  if (book.active && book.active.wreckId === entity.id && finite(now) < book.active.until) return null;
  let best = null;
  let bestD = 48;
  const t = finite(now);
  for (let i = 0; i < book.pending.length; i++) {
    const pending = book.pending[i];
    if (pending.bound) continue;
    if (t - pending.at > 1.4) continue;
    const d = Math.hypot(entity.pos.x - pending.x, entity.pos.z - pending.z);
    if (d < bestD) {
      best = pending;
      bestD = d;
    }
  }
  if (!best) return null;
  best.bound = true;
  best.wreckId = entity.id;
  book.active = {
    wreckId: entity.id,
    vx: best.vx,
    vz: best.vz,
    nx: best.nx,
    nz: best.nz,
    until: t + 0.7,
    flashed: false,
  };
  return book.active;
}

/** Bind a pending kill only to a wreck id that is already in the entity book. */
export function bindKillStreak(book, entities, now, wreckScan) {
  if (!book || !book.pending || !book.pending.length || !entities || typeof entities.get !== 'function') {
    return null;
  }
  const t = finite(now);
  let waiting = false;
  for (let i = 0; i < book.pending.length; i++) {
    const pending = book.pending[i];
    if (!pending.bound && t - pending.at <= 1.4) waiting = true;
  }
  if (!waiting) return null;
  const candidates = wreckScan
    ? wreckScan
    : (typeof entities.values === 'function' ? entities.values() : null);
  if (!candidates) return null;
  let bound = null;
  for (let i = 0; i < book.pending.length; i++) {
    const pending = book.pending[i];
    if (pending.bound || t - pending.at > 1.4) continue;
    let best = null;
    let bestD = 48;
    for (const entity of candidates) {
      if (!entity || entity.type !== 'wreck' || entity.id == null || !entity.pos) continue;
      if (entities.get(entity.id) !== entity) continue;
      const d = Math.hypot(entity.pos.x - pending.x, entity.pos.z - pending.z);
      if (d < bestD) {
        best = entity;
        bestD = d;
      }
    }
    if (!best) continue;
    const hand = offerWreckHandoff(book, best, t);
    if (hand) bound = hand;
  }
  return bound;
}

/** Play-plane streak on that wreck, or nothing when the book has no such id. */
export function wreckStreakOn(book, entities, now, out) {
  const active = book && book.active;
  if (!active || active.wreckId == null || !entities || typeof entities.get !== 'function') return null;
  if (finite(now) > finite(active.until)) return null;
  const wreck = entities.get(active.wreckId);
  if (!wreck || wreck.id !== active.wreckId || wreck.type !== 'wreck' || wreck.alive === false || !wreck.pos) {
    return null;
  }
  const speed = Math.hypot(active.vx, active.vz);
  const dx = speed > 1 ? active.vx / speed : active.nx;
  const dz = speed > 1 ? active.vz / speed : active.nz;
  const len = 2.4 + Math.min(6, speed * 0.02);
  const dest = out || {};
  dest.wreckId = wreck.id;
  dest.ax = wreck.pos.x;
  dest.az = wreck.pos.z;
  dest.bx = wreck.pos.x + (Number.isFinite(dx) ? dx : 1) * len;
  dest.bz = wreck.pos.z + (Number.isFinite(dz) ? dz : 0) * len;
  return dest;
}

export function createSpectacleBook() {
  // Keep the short lived event history in a recyclable queue.  `spectacleFor`
  // is called from the presentation path for every combat picture; allocating
  // a Set and rescanning the same 450 ms window on every call showed up as a
  // measurable self-time/GC source in the native race profile.  The counters
  // below preserve the event-window behavior while making the crowd verdict an
  // O(1) lookup.
  return {
    events: [],
    eventStart: 0,
    freeEvents: [],
    releaseCount: 0,
    fieldCount: 0,
    impactCount: 0,
    lastTime: null,
    __sfSpectacleCountersReady: true,
  };
}

function resetSpectacleWindow(book, now) {
  const events = book.events;
  const start = Math.min(
    events.length,
    Number.isInteger(book.eventStart) && book.eventStart >= 0 ? book.eventStart : 0,
  );
  // Entries before eventStart are already in freeEvents. Recycle the active
  // suffix as well so a new game/load epoch starts with the same allocation
  // profile and no stale crowd verdict.
  for (let i = start; i < events.length; i++) {
    const event = events[i];
    if (event) book.freeEvents.push(event);
  }
  events.length = 0;
  book.eventStart = 0;
  book.releaseCount = 0;
  book.fieldCount = 0;
  book.impactCount = 0;
  book.lastTime = now;
}

export function spectacleFor(book, kind, now, x, z, reduced) {
  const px = finite(x);
  const pz = finite(z);
  const t = finite(now);
  let dup = false;
  if (!book.events) book.events = [];

  // Accept books created before the counters were introduced.  This keeps the
  // helper safe for a restored presentation object while the normal constructor
  // stays allocation-free after warm-up.
  if (!Number.isInteger(book.eventStart) || book.eventStart < 0) book.eventStart = 0;
  if (!Array.isArray(book.freeEvents)) book.freeEvents = [];

  // The VFX instance survives the game:new/save:loaded boundary, while the
  // simulation clock is reset by those routes. A recycled-prefix queue is only
  // valid within one monotonic clock epoch; drop the active suffix on regression
  // so a prior run cannot arm the new run's crowd gate or duplicate suppression.
  if (!Number.isFinite(book.lastTime)) {
    let latestEventTime = -Infinity;
    for (let i = book.eventStart; i < book.events.length; i++) {
      const eventTime = Number(book.events[i] && book.events[i].t);
      if (Number.isFinite(eventTime) && eventTime > latestEventTime) latestEventTime = eventTime;
    }
    book.lastTime = latestEventTime === -Infinity ? null : latestEventTime;
  }
  if (Number.isFinite(book.lastTime) && t < book.lastTime) {
    resetSpectacleWindow(book, t);
  } else {
    book.lastTime = t;
  }

  if (book.__sfSpectacleCountersReady !== true) {
    let releaseCount = 0;
    let fieldCount = 0;
    let impactCount = 0;
    while (book.eventStart < book.events.length && t - book.events[book.eventStart].t > 0.45) {
      book.freeEvents.push(book.events[book.eventStart++]);
    }
    for (let i = book.eventStart; i < book.events.length; i++) {
      const eventKind = book.events[i].kind;
      if (eventKind === 'release') releaseCount++;
      else if (eventKind === 'field') fieldCount++;
      else if (eventKind === 'impact') impactCount++;
    }
    book.releaseCount = releaseCount;
    book.fieldCount = fieldCount;
    book.impactCount = impactCount;
    book.__sfSpectacleCountersReady = true;
  }
  if (!Number.isFinite(book.releaseCount)) book.releaseCount = 0;
  if (!Number.isFinite(book.fieldCount)) book.fieldCount = 0;
  if (!Number.isFinite(book.impactCount)) book.impactCount = 0;

  const events = book.events;
  let start = book.eventStart;
  // Calls advance with the simulation clock, so expired entries form a prefix.
  // Retain the same event objects for the next burst and compact occasionally
  // to keep the externally visible history bounded.
  while (start < events.length && t - events[start].t > 0.45) {
    const expired = events[start++];
    book.freeEvents.push(expired);
    if (expired.kind === 'release') book.releaseCount = Math.max(0, book.releaseCount - 1);
    else if (expired.kind === 'field') book.fieldCount = Math.max(0, book.fieldCount - 1);
    else if (expired.kind === 'impact') book.impactCount = Math.max(0, book.impactCount - 1);
  }
  book.eventStart = start;

  for (let i = events.length - 1; i >= start; i--) {
    const ev = events[i];
    if (ev.kind === kind && t - ev.t < 0.12 && Math.hypot(ev.x - px, ev.z - pz) < 8) {
      dup = true;
      break;
    }
  }

  const event = book.freeEvents.pop() || {};
  event.kind = kind;
  event.t = t;
  event.x = px;
  event.z = pz;
  events.push(event);
  if (kind === 'release') book.releaseCount += 1;
  else if (kind === 'field') book.fieldCount += 1;
  else if (kind === 'impact') book.impactCount += 1;

  // Avoid retaining a long expired prefix after a burst.  This is deliberately
  // amortized; normal combat never pays an O(history) splice on every event.
  if (start >= 64 && start * 2 >= events.length) {
    events.splice(0, start);
    book.eventStart = 0;
  }
  const crowded = book.releaseCount > 0 && book.fieldCount > 0 && book.impactCount > 0;
  if (dup) {
    return {
      drawSprites: false,
      priorityScale: 0.2,
      peakScale: reduced ? 0.12 : 0,
      shape: true,
      crowded,
      vanish: false,
    };
  }
  let peakScale = reduced ? 0.12 : 1;
  let priorityScale = 1;
  if (crowded && kind === 'impact') {
    peakScale = reduced ? 0.12 : 0.62;
    priorityScale = 0.72;
  }
  return { drawSprites: true, priorityScale, peakScale, shape: true, crowded, vanish: false };
}

/** A second bomb in the same place drops the extra flash. The detonation shape stays. */
export function duplicateBombDropsFlash(gate) {
  return !!(gate && gate.drawSprites === false && gate.shape === true);
}

// The presenter retires natural expirations by id. Impacts can precede their
// first draw sample, so keep a bounded index of stops awaiting retirement.
class ProjectileBodies extends Map {
  stoppedIds = new Set();

  delete(id) {
    this.stoppedIds.delete(id);
    return super.delete(id);
  }

  clear() {
    this.stoppedIds.clear();
    super.clear();
  }
}

export function createProjectileBodies() {
  return new ProjectileBodies();
}

export function stepProjectileBody(book, entity, dt) {
  if (!book || !entity || entity.id == null || !entity.pos) {
    return { stopped: true, reset: false, span: 0 };
  }
  const x = finite(entity.pos.x);
  const z = finite(entity.pos.z);
  let rec = book.get(entity.id);
  if (!rec) {
    rec = { x, z, stopped: false, reset: false, span: 0 };
    book.set(entity.id, rec);
    forgetDeadShots(book);
    return rec;
  }
  if (rec.stopped || entity.alive === false) {
    if (!rec.stopped) stopProjectileBody(book, entity.id);
    return rec;
  }
  const jump = Math.hypot(x - rec.x, z - rec.z);
  const frame = Math.max(0.016, finite(dt) || 0.016);
  const speed = Math.hypot(finite(entity.vel && entity.vel.x), finite(entity.vel && entity.vel.z));
  const expected = speed * frame * 4 + 8;
  if (jump > Math.max(48, expected)) {
    rec.reset = true;
    rec.span = 0;
  } else {
    rec.reset = false;
    rec.span = jump;
  }
  rec.x = x;
  rec.z = z;
  return rec;
}

/** Over the cap, drop stopped shots only. A live trail is not a free slot. */
function forgetDeadShots(book) {
  if (book.size <= 256 || !book.stoppedIds?.size) return;
  for (const id of book.stoppedIds) book.delete(id);
  book.stoppedIds.clear();
}

export function stopProjectileBody(book, id) {
  if (!book || id == null) return;
  const rec = book.get(id) || { x: 0, z: 0, span: 0, reset: false, stopped: false };
  rec.stopped = true;
  rec.span = 0;
  book.set(id, rec);
  (book.stoppedIds ??= new Set()).add(id);
  forgetDeadShots(book);
}

export function fieldDodgeEdge(field) {
  const radius = Number(field && field.radius);
  if (!(radius > 0)) return { alive: false, drawDisc: false, radius: 0, shape: 'none' };
  const expire = Number(field && field.expireAt);
  const now = Number(field && field.now);
  if (Number.isFinite(expire) && Number.isFinite(now) && now >= expire) {
    return { alive: false, drawDisc: false, radius, shape: 'expired' };
  }
  const dx = finite(field && field.dirX) || 1;
  const dz = finite(field && field.dirZ);
  const len = Math.hypot(dx, dz) || 1;
  return {
    alive: true,
    drawDisc: false,
    radius,
    dirX: dx / len,
    dirZ: dz / len,
    shape: 'edge',
  };
}

export function bombPhasePicture(data, now, reduced) {
  const phase = data && data.phase;
  const armed = !!(data && data.armed);
  let name = 'unarmed';
  let silhouette = 'growing-collar';
  let motion = 'arm-sweep';
  if (phase === 'field' || phase === 'spent') {
    name = 'detonated';
    silhouette = 'payload-consequence';
    motion = 'consequence';
  } else if (phase === 'warning') {
    name = 'near-fuse';
    silhouette = 'tight-collar';
    motion = reduced ? 'held-shiver' : 'shiver';
  } else if (armed) {
    name = 'armed';
    silhouette = 'closed-collar';
    motion = reduced ? 'still-collar' : 'slow-turn';
  }
  return {
    phase: name,
    silhouette,
    motion,
    vanish: false,
    colorOnly: false,
    reduced: !!reduced,
    now: finite(now),
  };
}

export function attachedHazardPose(sample, prev, teleport = 80) {
  if (!sample || !Number.isFinite(sample.x) || !Number.isFinite(sample.z)) {
    return { reset: true, x: 0, z: 0, trail: false };
  }
  if (!prev || !Number.isFinite(prev.x) || !Number.isFinite(prev.z)) {
    return { reset: false, x: sample.x, z: sample.z, trail: false };
  }
  const jump = Math.hypot(sample.x - prev.x, sample.z - prev.z);
  if (jump > teleport) return { reset: true, x: sample.x, z: sample.z, trail: false };
  return { reset: false, x: sample.x, z: sample.z, trail: true, fromX: prev.x, fromZ: prev.z };
}

export function releaseCuePicture(ux, uz, vx, vz, reduced) {
  const chord = Math.hypot(finite(ux), finite(uz)) || 1;
  return {
    tangent: { x: finite(ux) / chord, z: finite(uz) / chord },
    ballistic: { x: finite(vx), z: finite(vz) },
    ghostRope: false,
    aimDiamond: false,
    vanish: false,
    decay: reduced ? 'static-tangent' : 'cable-then-ballistic',
    peakScale: reduced ? 0.12 : 1,
  };
}

/** The cut the cable actually was: one segment on the tangent, never a camera-facing flash. */
export function releaseCutMark(cue, endpoints) {
  if (!cue || cue.vanish || cue.sprite || !endpoints) return null;
  const ax = Number(endpoints.ax);
  const az = Number(endpoints.az);
  const bx = Number(endpoints.bx);
  const bz = Number(endpoints.bz);
  if (![ax, az, bx, bz].every(Number.isFinite)) return null;
  const tx = cue.tangent && Number.isFinite(cue.tangent.x) ? cue.tangent.x : 0;
  const tz = cue.tangent && Number.isFinite(cue.tangent.z) ? cue.tangent.z : 0;
  const gain = Math.max(0.1, Number(cue.peakScale) > 0 ? Number(cue.peakScale) : 0.1);
  return {
    ax, az, bx, bz, tx, tz,
    gain,
    vanish: false,
    sprite: false,
    reduced: cue.decay === 'static-tangent',
  };
}

export function machineryPicture(native, paused, reduced) {
  const mode = native && (native.power || native.status || native.mode);
  if (mode === 'power-off' || mode === 'offline' || native?.powered === false) {
    return { advance: false, silhouette: 'dark-arm', phaseHold: true, vanish: false };
  }
  if (mode === 'jammed' || native?.jammed === true) {
    return { advance: false, silhouette: 'bound-arm', phaseHold: true, vanish: false };
  }
  if (paused) return { advance: false, silhouette: 'operating', phaseHold: true, vanish: false };
  if (reduced) return { advance: false, silhouette: 'operating-still', phaseHold: true, vanish: false };
  return { advance: true, silhouette: 'operating', phaseHold: false, vanish: false };
}

export function ricochetSecondPath(into, terminated) {
  if (terminated) return null;
  if (!(into > 0) || into > 0.38) return null;
  return { showOutgoing: true, into };
}

export function createEffectOwner(capacity = 8) {
  return { capacity, live: [], free: [] };
}

export function effectCreate(owner, kind) {
  const slot = owner.free.pop() || { id: owner.live.length + owner.free.length + 1 };
  slot.kind = kind;
  slot.phase = 'create';
  slot.age = 0;
  slot.payload = null;
  owner.live.push(slot);
  return slot;
}

export function effectDispose(owner, slot) {
  slot.phase = 'dispose';
  slot.payload = null;
  slot.kind = null;
  slot.age = 0;
  const index = owner.live.indexOf(slot);
  if (index >= 0) owner.live.splice(index, 1);
  owner.free.push(slot);
}

export function effectReuse(owner, slot, kind) {
  effectDispose(owner, slot);
  const next = effectCreate(owner, kind);
  if (next.payload != null || next.kind !== kind || next.age !== 0) {
    throw new Error('effect reuse leaked the previous life');
  }
  return next;
}

export const CAUSE_SILHOUETTES = Object.freeze({
  undock: Object.freeze({ silhouette: 'reversed-cradle', motion: 'depart-along-outward', primitive: 'compression' }),
  jettison: Object.freeze({ silhouette: 'fling', motion: 'along-impulse', primitive: 'pressure' }),
  stationArm: Object.freeze({ silhouette: 'reach', motion: 'operating', primitive: 'connection' }),
  stationArmJammed: Object.freeze({ silhouette: 'bound-reach', motion: 'held', primitive: 'capture' }),
  stationArmDark: Object.freeze({ silhouette: 'dark-reach', motion: 'still', primitive: 'connection' }),
  planetHarvest: Object.freeze({ silhouette: 'collector-arc', motion: 'intake', primitive: 'deposition' }),
  planetPlunge: Object.freeze({ silhouette: 'plunge-sheath', motion: 'along-fall', primitive: 'compression' }),
  planetRecovery: Object.freeze({ silhouette: 'burn-wake', motion: 'aft', primitive: 'compression' }),
  planetDeny: Object.freeze({ silhouette: 'refused-deposit', motion: 'still', primitive: 'deposition', hud: false }),
  pod: Object.freeze({ silhouette: 'capsule', family: 'cargo' }),
  wreck: Object.freeze({ silhouette: 'opened-hull', family: 'metal' }),
});

const CAUSE_SILHOUETTE_EVENT = Object.freeze({
  'dock:undocked': 'undock',
  'cargo:jettisoned': 'jettison',
  'planet:plungeStage': 'planetPlunge',
  'planet:recoveryBurn': 'planetRecovery',
  'planet:collector': 'planetHarvest',
  'planet:harvestDenied': 'planetDeny',
});

function silhouetteSeg(ox, oz, ux, uz, px, pz, a0, a1, b0, b1) {
  return {
    ax: ox + ux * a0 + px * a1,
    az: oz + uz * a0 + pz * a1,
    bx: ox + ux * b0 + px * b1,
    bz: oz + uz * b0 + pz * b1,
  };
}

/** Play-plane shape from the silhouette table. A generic verb stroke is not this picture. */
export function causeSilhouetteSegments(eventName, x, z, dx, dz) {
  const spec = CAUSE_SILHOUETTES[CAUSE_SILHOUETTE_EVENT[eventName]];
  if (!spec) return null;
  const ox = Number(x);
  const oz = Number(z);
  if (!Number.isFinite(ox) || !Number.isFinite(oz)) return null;
  let ux = Number(dx);
  let uz = Number(dz);
  const span = Math.hypot(ux, uz);
  if (!(span > 1e-6)) {
    ux = 1;
    uz = 0;
  } else {
    ux /= span;
    uz /= span;
  }
  const px = -uz;
  const pz = ux;
  const line = (a0, a1, b0, b1) => silhouetteSeg(ox, oz, ux, uz, px, pz, a0, a1, b0, b1);
  let segments = null;
  if (spec.silhouette === 'reversed-cradle') {
    segments = [line(0.2, 0.9, -1.2, 0.4), line(0.2, -0.9, -1.2, -0.4), line(-1.2, 0.4, -1.2, -0.4)];
  } else if (spec.silhouette === 'fling') {
    segments = [line(-0.3, 0.75, 1.4, 0), line(-0.3, -0.75, 1.4, 0)];
  } else if (spec.silhouette === 'plunge-sheath') {
    segments = [line(1.7, 0.18, -1.5, 0.55), line(1.7, -0.18, -1.5, -0.55), line(1.7, 0.18, 1.7, -0.18)];
  } else if (spec.silhouette === 'burn-wake') {
    segments = [line(0.15, 0, 1.9, 0), line(0.35, 0, 1.7, 0.6), line(0.35, 0, 1.7, -0.6)];
  } else if (spec.silhouette === 'collector-arc') {
    segments = [line(0.15, 1.15, 1.05, 0.4), line(1.05, 0.4, 1.05, -0.4), line(1.05, -0.4, 0.15, -1.15)];
  } else if (spec.silhouette === 'refused-deposit') {
    segments = [line(-0.2, 0.85, -0.2, -0.85), line(0.4, 0.85, 0.4, -0.85)];
  }
  if (!segments) return null;
  return {
    silhouette: spec.silhouette,
    motion: spec.motion,
    sprite: false,
    vanish: false,
    hud: spec.hud === false ? false : true,
    segments,
  };
}
