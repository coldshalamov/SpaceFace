import {
  DEFAULT_VFX_ADMISSION_PRIORITY,
  normalizeVfxAdmissionPriority,
} from '../../presentation/vfxAdmissionPriority.js';

function schedule(duration, events) {
  return Object.freeze({ duration, events: Object.freeze(events.map((event) => Object.freeze(event))) });
}

function finite(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

const EXPLOSION_CAUSES = new Set([
  'generic',
  'kinetic',
  'explosive',
  'terrain_collision',
  'ship_collision',
]);

function normalizeExplosionCause(value) {
  // A slingshot has its own scoring name, but the contact is still a
  // collision between moving bodies. Keep the shear, the opposing plates
  // and the normal from the impact instead of defaulting to an engine fire.
  if (value === 'body_collision') return 'ship_collision';
  return EXPLOSION_CAUSES.has(value) ? value : 'generic';
}

// Explosion layout needs authored irregularity, but Math.random() made the same destruction receipt
// produce a different silhouette in every capture and could occasionally collapse all lobes into a
// soft disc. This integer mixer gives each resident event a repeatable, allocation-free pattern.
// It is presentation-only and deliberately does not consume simulation RNG.
const PHASE_SALTS = Object.freeze({
  ignition: 0x11f03a75,
  'kinetic-tear': 0x2c716b09,
  'contact-compression': 0x35dc20e1,
  'terrain-spall': 0x4a72d3c5,
  'collision-shear': 0x582e91af,
  internal: 0x43a6972d,
  'internal-secondary': 0x7ed16f4b,
  breakup: 0xa51c93e7,
  rupture: 0xc31d84af,
  debris: 0xe8075b91,
  pressure: 0x253ab58d,
  residue: 0x6d2b79f5,
});

function mix32(value) {
  let x = value >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d);
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b);
  x ^= x >>> 16;
  return x >>> 0;
}

export function explosionPattern01(serial, phase, index = 0, channel = 0) {
  const stableSerial = Number.isFinite(serial) ? serial | 0 : 0;
  const phaseSalt = PHASE_SALTS[phase] || 0x9e3779b9;
  const seed = phaseSalt
    ^ Math.imul(stableSerial + 1, 0x85ebca6b)
    ^ Math.imul((index | 0) + 1, 0xc2b2ae35)
    ^ Math.imul((channel | 0) + 1, 0x27d4eb2f);
  return mix32(seed) / 4294967296;
}

export function explosionPatternSigned(serial, phase, index = 0, channel = 0) {
  return explosionPattern01(serial, phase, index, channel) * 2 - 1;
}

export const EXPLOSION_SCHEDULES = Object.freeze({
  small: schedule(0.82, [
    { phase: 'ignition', at: 0 },
    { phase: 'rupture', at: 0.045 },
    { phase: 'debris', at: 0.10 },
    { phase: 'pressure', at: 0.16 },
    { phase: 'residue', at: 0.24 },
  ]),
  ordinary: schedule(1.42, [
    { phase: 'ignition', at: 0 },
    { phase: 'internal', at: 0.085 },
    { phase: 'rupture', at: 0.16 },
    { phase: 'debris', at: 0.23 },
    { phase: 'pressure', at: 0.28 },
    { phase: 'residue', at: 0.40 },
  ]),
  // VANQUISH-1: a heavy death is its own pool class. The ordinary burst reads as a crisp
  // one-and-a-half-second pop; a bruiser or bastion keeps the same causal grammar but gives the
  // tear time to cross the hull, then carries a longer ember/smoke tail behind the wreck.
  heavy: schedule(2.05, [
    { phase: 'ignition', at: 0 },
    { phase: 'internal', at: 0.12 },
    { phase: 'internal-secondary', at: 0.25 },
    { phase: 'breakup', at: 0.34 },
    { phase: 'rupture', at: 0.43 },
    { phase: 'debris', at: 0.52 },
    { phase: 'pressure', at: 0.62 },
    { phase: 'residue', at: 0.82 },
  ]),
  capital: schedule(3.4, [
    { phase: 'ignition', at: 0 },
    { phase: 'internal', at: 0.16 },
    { phase: 'internal-secondary', at: 0.38 },
    { phase: 'breakup', at: 0.54 },
    { phase: 'rupture', at: 0.64 },
    { phase: 'debris', at: 0.71 },
    { phase: 'pressure', at: 0.82 },
    { phase: 'residue', at: 1.02 },
  ]),
});

// One normalized burn. Secondary is a separate authored vent, never a replay
// of ignition. Compact bodies shed their edges directly into the smoke tail.
function burn(duration, compact = false) {
  return schedule(duration, [
    { phase: 'ignition', at: 0 },
    ...compact ? [] : [
      { phase: 'roll', at: duration * 0.12 },
      { phase: 'curl', at: duration * 0.23 },
    ],
    { phase: 'secondary', at: duration * 0.38 },
    { phase: 'debris', at: duration * 0.43 },
    { phase: 'residue', at: duration * 0.49 },
  ]);
}
export const BURNS = { small: burn(0.58, true), ordinary: burn(1.55), heavy: burn(2.05), capital: burn(2.6) };

// Cause schedules are presentation grammar, not damage timing. Generic receipts retain the exact
// accepted class schedules above; immutable non-generic receipts select a distinct causal cadence.
// The exported set is the ordinary-class reference used by checks and art review.
export const EXPLOSION_CAUSE_SCHEDULES = Object.freeze({
  generic: EXPLOSION_SCHEDULES.ordinary,
  kinetic: schedule(0.72, [
    { phase: 'ignition', at: 0 },
    { phase: 'kinetic-tear', at: 0.035 },
    { phase: 'rupture', at: 0.07 },
    { phase: 'debris', at: 0.105 },
    { phase: 'residue', at: 0.22 },
  ]),
  explosive: schedule(1.18, [
    { phase: 'ignition', at: 0 },
    { phase: 'internal', at: 0.06 },
    { phase: 'internal-secondary', at: 0.14 },
    { phase: 'rupture', at: 0.22 },
    { phase: 'debris', at: 0.28 },
    { phase: 'pressure', at: 0.36 },
    { phase: 'residue', at: 0.52 },
  ]),
  terrain_collision: schedule(1.24, [
    { phase: 'contact-compression', at: 0 },
    { phase: 'terrain-spall', at: 0.04 },
    { phase: 'rupture', at: 0.11 },
    { phase: 'internal', at: 0.24 },
    { phase: 'debris', at: 0.30 },
    { phase: 'residue', at: 0.55 },
  ]),
  ship_collision: schedule(1.06, [
    { phase: 'collision-shear', at: 0 },
    { phase: 'ignition', at: 0.04 },
    { phase: 'rupture', at: 0.11 },
    { phase: 'debris', at: 0.18 },
    { phase: 'pressure', at: 0.25 },
    { phase: 'residue', at: 0.42 },
  ]),
});

const CAUSE_CLASS_TIME_SCALE = Object.freeze({ small: 0.78, ordinary: 1, heavy: 1.28, capital: 1.65 });

function scaledCauseSchedule(base, classId) {
  if (classId === 'ordinary') return base;
  const scaleValue = CAUSE_CLASS_TIME_SCALE[classId];
  const events = [];
  let insertedBreakup = false;
  for (const event of base.events) {
    if ((classId === 'capital' || classId === 'heavy') && !insertedBreakup && event.phase === 'rupture') {
      const previousAt = events.length ? events[events.length - 1].at : 0;
      const ruptureAt = event.at * scaleValue;
      events.push({ phase: 'breakup', at: previousAt + (ruptureAt - previousAt) * 0.55 });
      insertedBreakup = true;
    }
    events.push({ phase: event.phase, at: event.at * scaleValue });
  }
  return schedule(base.duration * scaleValue, events);
}

const EXPLOSION_CAUSE_CLASS_SCHEDULES = Object.freeze(Object.fromEntries(
  Object.entries(EXPLOSION_CAUSE_SCHEDULES).map(([cause, base]) => [cause, Object.freeze({
    small: cause === 'generic' ? EXPLOSION_SCHEDULES.small : scaledCauseSchedule(base, 'small'),
    ordinary: cause === 'generic' ? EXPLOSION_SCHEDULES.ordinary : base,
    heavy: cause === 'generic' ? EXPLOSION_SCHEDULES.heavy : scaledCauseSchedule(base, 'heavy'),
    capital: cause === 'generic' ? EXPLOSION_SCHEDULES.capital : scaledCauseSchedule(base, 'capital'),
  })]),
));

/** How far through its authored schedule a live entry is, 0..1. Retired entries read as done. */
function scheduleProgress(entry) {
  if (!entry || !entry.active) return 1;
  const scheduleDef = entry.schedule;
  const duration = scheduleDef.duration > 1e-6 ? scheduleDef.duration : 1;
  const progress = entry.age / duration;
  return progress < 0 ? 0 : (progress > 1 ? 1 : progress);
}

export function explosionScheduleFor(classId, cause = 'generic') {
  const safeClass = EXPLOSION_SCHEDULES[classId] ? classId : 'small';
  const safeCause = normalizeExplosionCause(cause);
  return EXPLOSION_CAUSE_CLASS_SCHEDULES[safeCause][safeClass];
}

// Class weight for eviction. A massacre of small deaths must not be able to interrupt the capital
// breakup happening behind it: the audit's one named gap for this family was that the shared
// lifecycle cap "could truncate a massacre", and the truncation that actually hurts is a big,
// long, structurally-interesting event being recycled to draw another one-second pop.
const CLASS_WEIGHT = Object.freeze({ small: 0, ordinary: 1, heavy: 1.5, capital: 2 });

function classWeight(classId) {
  const weight = CLASS_WEIGHT[classId];
  return Number.isFinite(weight) ? weight : 0;
}

export class PhasedExplosionLifecycle {
  constructor(options = {}) {
    this.capacity = Math.max(1, options.capacity || 24);
    this.activeCount = 0;
    // Measured occupancy, for the cost note. `truncated` counts events the pool refused outright;
    // `evicted` counts events cut short to make room for a more important one.
    this.peakActive = 0;
    this.evicted = 0;
    this.truncated = 0;
    this._serial = 0;
    this.entries = Array.from({ length: this.capacity }, (_, slot) => ({
      slot,
      active: false,
      serial: -1,
      admissionSerial: -1,
      priority: DEFAULT_VFX_ADMISSION_PRIORITY,
      classId: 'small',
      age: 0,
      phaseIndex: 0,
      x: 0,
      y: 0,
      z: 0,
      radius: 3,
      dirX: 1,
      dirZ: 0,
      cause: 'generic',
      ion: false,
      hasNormal: false,
      normalX: 0,
      normalZ: 0,
      targetVelocityX: 0,
      targetVelocityY: 0,
      targetVelocityZ: 0,
      angVel: 0, rot: NaN,
      sourceType: null,
    }));
  }

  start(input = {}) {
    const priority = normalizeVfxAdmissionPriority(
      input.admissionPriority ?? input.priority,
      DEFAULT_VFX_ADMISSION_PRIORITY,
    );
    let entry = null;
    for (let i = 0; i < this.entries.length; i++) {
      if (!this.entries[i].active) {
        entry = this.entries[i];
        break;
      }
    }
    const classId = EXPLOSION_SCHEDULES[input.classId] ? input.classId : 'small';
    if (!entry) {
      // Saturated. Choose the cheapest thing to lose, in this order:
      //   1. lowest admission priority        — flavor before anything the player cares about;
      //   2. lowest class weight              — a small pop before an ordinary, an ordinary before
      //                                         a capital breakup, whatever their priorities tie at;
      //   3. furthest through its schedule    — a burst that has already shown most of its beats,
      //                                         never one that just started.
      // Before this, the tiebreak was oldest-admitted, so the longest-running event — which is
      // always the biggest one — was the first thing a crowd of small deaths took.
      const incomingWeight = classWeight(classId);
      entry = this.entries[0];
      let bestWeight = classWeight(entry.classId);
      let bestProgress = scheduleProgress(entry);
      for (let i = 1; i < this.entries.length; i++) {
        const candidate = this.entries[i];
        const weight = classWeight(candidate.classId);
        const progress = scheduleProgress(candidate);
        if (candidate.priority < entry.priority
          || (candidate.priority === entry.priority && weight < bestWeight)
          || (candidate.priority === entry.priority && weight === bestWeight
            && progress > bestProgress)) {
          entry = candidate;
          bestWeight = weight;
          bestProgress = progress;
        }
      }
      // Refuse rather than interrupt something more important than the arrival.
      if (priority < entry.priority
        || (priority === entry.priority && incomingWeight < bestWeight)) {
        this.truncated++;
        return null;
      }
      this._releaseLight(entry);
      this.evicted++;
    } else {
      this.activeCount++;
      if (this.activeCount > this.peakActive) this.peakActive = this.activeCount;
    }
    const direction = input.direction || null;
    let dx = finite(direction && direction.x, 0);
    let dz = finite(direction && direction.z, 0);
    const length = Math.hypot(dx, dz);
    if (length > 1e-8) {
      dx /= length;
      dz /= length;
    } else {
      dx = 1;
      dz = 0;
    }
    entry.active = true;
    entry.serial = this._serial++;
    entry.admissionSerial = entry.serial;
    entry.priority = priority;
    entry.classId = classId;
    entry.age = 0;
    entry.phaseIndex = 0;
    entry.x = finite(input.x, 0);
    entry.y = finite(input.breach?.y, finite(input.y, 0));
    entry.z = finite(input.z, 0);
    entry.centerX = entry.x;
    entry.centerZ = entry.z;
    entry.x = finite(input.breach?.x, entry.x);
    entry.z = finite(input.breach?.z, entry.z);
    entry.materialId = input.materialId;
    entry.mass = input.mass;
    entry.hasDirection = length > 1e-8;
    entry.combustible = input.materialId === 'fuel' || input.materialId === 'reactor';
    entry.ion = input.ion === true;
    entry.killFlash = input.killFlash === true;
    entry.fuelBlastRadius = input.materialId === 'fuel' && Number.isFinite(input.fuelBlastRadius)
      ? Math.max(0, input.fuelBlastRadius) : 0;
    entry.secondary = input.secondary === true || entry.fuelBlastRadius > 0;
    entry.energy = input.energy;
    entry.extent = input.extent ?? input.radius;
    entry.power = input.power ?? 1;
    entry.impulseX = input.impulseX ?? input.targetVelocity?.x ?? 0;
    entry.impulseZ = input.impulseZ ?? input.targetVelocity?.z ?? 0;
    entry.angle = input.angle ?? Math.atan2(dz, dx);
    entry.radius = Math.max(1, finite(input.radius, 3));
    entry.dirX = dx;
    entry.dirZ = dz;
    entry.cause = normalizeExplosionCause(input.cause);
    // A fixed reservoir vents for longer than loose cargo of the same mass.
    entry.schedule = entry.fuelBlastRadius > 0 ? BURNS.heavy
      : entry.combustible ? BURNS[classId] : explosionScheduleFor(classId, entry.cause);
    const normal = input.normal || null;
    let nx = finite(normal && normal.x, 0);
    let nz = finite(normal && normal.z, 0);
    const normalLength = Math.hypot(nx, nz);
    entry.hasNormal = normalLength > 1e-8;
    if (entry.hasNormal) {
      nx /= normalLength;
      nz /= normalLength;
    } else {
      nx = 0;
      nz = 0;
    }
    entry.normalX = nx;
    entry.normalZ = nz;
    const targetVelocity = input.targetVelocity || null;
    entry.targetVelocityX = finite(targetVelocity && targetVelocity.x, 0);
    entry.targetVelocityY = finite(targetVelocity?.y, 0);
    entry.targetVelocityZ = finite(targetVelocity && targetVelocity.z, 0);
    entry.angVel = finite(input.angVel, 0);
    entry.rot = Number.isFinite(input.rot) ? input.rot : NaN;
    entry.sourceType = input.sourceType || null;
    return entry;
  }

  update(dt, emit) {
    // Quiet open flight: capacity walk (prod 40) only continues on dead slots when
    // activeCount===0. Trust the counter (start ++ / _release -- / clear); picture
    // unchanged — emit never runs for inactive entries.
    if (!(this.activeCount > 0)) return 0;
    const step = Math.max(0, finite(dt, 0));
    for (let entryIndex = 0; entryIndex < this.entries.length; entryIndex++) {
      const entry = this.entries[entryIndex];
      if (!entry.active) continue;
      entry.frameStart = entry.age;
      entry.age += step;
      const scheduleDef = entry.schedule;
      // A jump past the end must not mint a fresh burst on the retirement frame.
      if (entry.combustible && entry.age >= scheduleDef.duration) {
        this._release(entry);
        continue;
      }
      while (entry.phaseIndex < scheduleDef.events.length) {
        const event = scheduleDef.events[entry.phaseIndex];
        if (event.at > entry.age) break;
        if (event.phase !== 'secondary' || entry.secondary) {
          entry.phaseAt = event.at;
          emit(event.phase, entry, entry.phaseIndex);
        }
        entry.phaseIndex++;
      }
      if (entry.age >= scheduleDef.duration) this._release(entry);
    }
    return this.activeCount;
  }

  clear() {
    for (const entry of this.entries) if (entry.active) this._release(entry);
  }

  /** Measured occupancy for the cost note and for tests. Allocates one small object per call. */
  stats() {
    let capitals = 0;
    for (const entry of this.entries) if (entry.active && entry.classId === 'capital') capitals++;
    return {
      capacity: this.capacity,
      active: this.activeCount,
      peakActive: this.peakActive,
      activeCapitals: capitals,
      evicted: this.evicted,
      truncated: this.truncated,
    };
  }

  _releaseLight(entry) {
    if (entry.lightSource) entry.lightPool?.releaseEffect(entry.lightSource);
    entry.lightSource = entry.lightPool = null;
  }

  _release(entry) {
    if (!entry.active) return;
    this._releaseLight(entry);
    entry.active = false;
    entry.serial = -1;
    entry.admissionSerial = -1;
    entry.priority = DEFAULT_VFX_ADMISSION_PRIORITY;
    entry.phaseIndex = 0;
    entry.age = 0;
    entry.dirX = 1;
    entry.dirZ = 0;
    entry.cause = 'generic';
    entry.ion = false;
    entry.hasNormal = false;
    entry.normalX = 0;
    entry.normalZ = 0;
    entry.targetVelocityX = 0;
    entry.targetVelocityY = 0;
    entry.targetVelocityZ = 0;
    entry.angVel = 0;
    entry.rot = NaN;
    entry.sourceType = null;
    entry.fuelBlastRadius = 0;
    this.activeCount = Math.max(0, this.activeCount - 1);
  }
}
