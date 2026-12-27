import { resolveVfxAccessibilityProfile, flashScreenCapSize, motionReducedFromSettings } from '../vfxAccessibility.js';
import { BURNS, explosionPattern01 } from '../combat/phasedExplosions.js';
import { sceneLightPool } from '../nocturne/bridge.js';
import { SHOCKWAVE_SWEEP_LAW } from '../../combat/shockwaveSweep.js';
import { arcadeEffectsLevel } from '../../data/swarmJuice.js';
import { getLoadSession } from '../../core/loadSession.js';

export const RESIDUE_SMOKE_COLOUR = '#4c4744';
export const RESIDUE_SMOKE_PEAK_OPACITY = 0.16;
export const RESIDUE_SMOKE_LIFE_S = 2.6;
export const RESIDUE_SMOKE_END_OPACITY = 0;

const point = p => Number.isFinite(p?.x) && Number.isFinite(p?.z) ? p : null;

// The combat receipt's position is the hit point. Its cause describes the
// weapon, so only the destroyed substance can authorize heat.
function destructionInput(p, center, radius, materialId, entity) {
  const cue = p.presentation || {};
  const generation = p.cueTargetGeneration ?? p.occupantGeneration;
  const victim = generation == null || generation === entity?.occupantGeneration ? entity : null;
  const breach = point(cue.breachPoint) || point(p.breachPoint) || point(p.breach)
    || point(cue.position) || point(p.hit?.pos) || center;
  const direction = point(cue.direction) || point(p.direction) || point(p.approach) || point(p.vel);
  const normal = point(cue.normal) || point(p.normal);
  let targetVelocity = point(cue.targetVelocity) || point(p.targetVelocity)
    || point(p.sourceVelocity) || point(p.vel) || point(victim?.vel);
  // Older collision receipts only froze XZ. Keep the snapshot's planar impulse and
  // borrow the missing climb rate while the same victim is still present.
  if (targetVelocity && !Number.isFinite(targetVelocity.y)) {
    const vy = p.targetVelocity?.y ?? p.sourceVelocity?.y ?? p.vel?.y ?? victim?.vel?.y;
    if (Number.isFinite(vy) && vy !== 0) targetVelocity = { x: targetVelocity.x, y: vy, z: targetVelocity.z };
  }
  const extent = Math.max(0.1, cue.extent || p.extent || p.radius || entity?.radius || radius);
  const raw = cue.destructionEnergy ?? p.destructionEnergy ?? cue.energy ?? p.energy
    ?? cue.impact?.impactDamage ?? p.damage;
  const energy = Number.isFinite(raw) ? Math.max(0, raw) : extent * 4;
  const power = Math.min(1.6, 0.55 + 0.45 * Math.sqrt(energy / (4 * extent)));
  const axis = normal || point(cue.direction) || point(p.direction) || point(p.approach);
  const length = axis ? Math.hypot(axis.x, axis.z) : 0;
  // A cooked pocket opens along a fault in the spinning rock. Use the
  // dying body's orientation when there is no measured impact direction.
  const angle = length > 1e-8 ? Math.atan2(axis.z, axis.x)
    : p.type === 'volatile' ? (p.rot || 0) + 2 * Math.PI
      * explosionPattern01(p.id ?? center.x, 'ignition', p.occupantGeneration ?? center.z, 7) : 0;
  const kick = length > 1e-8 ? Math.min(32, 3 + extent * 0.6) * power / length : 0;
  const failure = cue.secondaryFailure ?? p.secondaryFailure;
  return {
    breach, direction, normal, targetVelocity, materialId, extent, energy, power, angle,
    y: breach.y ?? center.y ?? victim?.pos?.y ?? 0,
    combustible: materialId === 'fuel' || materialId === 'reactor',
    fuelBlastRadius: p.fuelBlastRadius,
    secondary: failure === true || failure?.ignition === true || cue.secondaryIgnition === true
      || p.secondaryIgnition === true,
    impulseX: (targetVelocity?.x || 0) + (axis?.x || 0) * kick,
    impulseZ: (targetVelocity?.z || 0) + (axis?.z || 0) * kick,
  };
}

// The film is a camera-facing quad. Its long edge follows the projected
// direction of the vent at release, including in the banked chase view.
function ventRoll(camera, angle) {
  const m = camera?.matrixWorldInverse?.elements;
  if (!m) return angle;
  const x = Math.cos(angle), z = Math.sin(angle);
  return Math.atan2(x * m[1] + z * m[9], x * m[0] + z * m[8]);
}

// Direct phase authors supply an ignition cue without a lifecycle clock.
// Scheduled kills always carry a boolean, including inert hulls.
function paintsBody(entry) {
  return entry.combustible ?? (entry.materialId === 'reactor' || entry.materialId === 'fuel'
    || (!entry.materialId && entry.sourceType === 'ship' && (!entry.cause || entry.cause === 'generic')));
}

// The plates have already separated. On the later debris beat, the last
// welds pull into bright slivers along the shear, trailing smaller red chips.
function throwWelds(owner, entry) {
  const { materialId, cause, schedule, targetVelocityX: vx, targetVelocityZ: vz } = entry;
  if (!schedule || entry.ion || entry.age >= schedule.duration || !owner._leanEffects?.spawnStreak) return;
  if (materialId !== 'hull' && materialId !== 'armor' && materialId !== 'metal' && materialId !== 'industrial') return;
  const collision = cause === 'terrain_collision' || cause === 'ship_collision';
  const kinetic = cause === 'kinetic';
  if (!collision && !kinetic && cause !== 'explosive') return;
  if (!(collision ? entry.hasNormal : entry.hasDirection)) return;
  const settings = owner.state?.settings;
  if (motionReducedFromSettings(settings)) return;
  const profile = resolveVfxAccessibilityProfile(settings);
  const tight = entry.classId === 'small' || settings?.video?.particleQuality === 'low'
    || owner._explosions?.activeCount > 4 || owner._leanEffects.fragments?.budget;
  // A collision normal is unsigned. Use the same seam when the solver
  // reverses the pair. A through-shot instead sends a narrow forward fork.
  let axis = Math.atan2(entry.dirZ, entry.dirX);
  if (collision) {
    const { normalX: nx, normalZ: nz } = entry;
    const sign = nx < 0 || (nx === 0 && nz < 0) ? -1 : 1;
    axis = Math.atan2(nz * sign, nx * sign);
  }
  const size = entry.extent > 0 ? entry.extent : entry.radius;
  const scale = Math.min(1.5, Math.max(.7, Math.sqrt(size / 10) * entry.power));
  const x = entry.x + vx * entry.frameStart, z = entry.z + vz * entry.frameStart;
  const vy = entry.targetVelocityY || 0;
  const y = (entry.y || 0) + vy * entry.frameStart;
  for (let i = 0; i < (tight ? 2 : 4); i++) {
    const seed = explosionPattern01(entry.serial, 'debris', i, 72);
    const twist = explosionPattern01(entry.serial, 'debris', i, 73);
    const hot = i < 2;
    const spread = collision ? Math.PI / 2 + (twist - .5) * .38
      : kinetic ? .08 + twist * .22 : .6 + twist * .86;
    const angle = axis + (i % 2 ? -1 : 1) * (spread + (hot ? 0 : .16));
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const speed = (hot ? 46 + seed * 26 : 26 + seed * 14) * scale * (kinetic ? 1.22 : 1);
    const length = Math.min(8, speed * (hot ? .088 : .06)) * profile.flashSizeScale;
    const life = Math.min(schedule.duration - entry.frameStart, hot ? .43 + twist * .09 : .19 + twist * .1);
    const color = hot ? owner._c0.setRGB(3.8, 1.15 + seed * .5, .14) : owner._c0.setRGB(2.1, .33, .035);
    owner._spawnLeanStreak(x + dx * length * .5, y + 1.1, z + dz * length * .5,
      life, (hot ? .58 : .35) * scale * profile.flashSizeScale, length, .87 * profile.flashOpacityScale,
      color, vx + dx * speed, vz + dz * speed, dx, dz, entry.priority, vy, 0);
  }
}

export function createExplosionPresentationMethods({ SPR_COMBUSTION, SPR_FLASH, SPR_PUFF, SPR_PRESSURE }) {
  return {
    _destructionInput: destructionInput,

    // Ordnance burns its own charge at the point where it stopped. Reuse
    // the staged burn and its light budget, with no fictitious hull kill,
    // gameplay blast, or second fan of large plates.
    _emitWarheadBurst(x, z, nx, nz, torpedo, priority, y = 0) {
      if (!this._explosions || getLoadSession(this.state?.render)?.holds.vfxFrozen === true
          || this._tableVfxCulled(x, z)) return;
      const radius = torpedo ? 41 : 18;
      const recoil = torpedo ? 9 : 13;
      this._explosions.start({
        x, y, z, radius, classId: torpedo ? 'ordinary' : 'small',
        sourceType: 'warhead', materialId: 'fuel', cause: 'explosive',
        angle: Math.atan2(nz, nx), impulseX: nx * recoil, impulseZ: nz * recoil,
        priority,
      });
    },

    _emitHeroPressure(beat) {
      const pos = point(beat?.pos);
      const settings = this.state?.settings;
      if (!this._scene || !pos || arcadeEffectsLevel(settings) !== 'full'
          || motionReducedFromSettings(settings) || this._tableVfxCulled(pos.x, pos.z)) return;
      const y = pos.y || 0;
      const cause = beat.cause;
      const release = cause === 'razorRelease';
      const haul = cause === 'haulBurst';
      // A boss census may resolve to the pilot after the hull has gone. Only
      // receipts that name an actual collision or a release can place a front.
      if (!release && !haul && cause !== 'throwKillHeavy'
          && cause !== 'ploughKill' && cause !== 'caromKill') return;
      const profile = resolveVfxAccessibilityProfile(settings);
      const heavy = haul || beat.massClass === 'heavy';
      // An open circumference can travel farther than its solid core.
      const cap = flashScreenCapSize(this.state?.camera?.liveZoom);
      const reach = Math.min(cap * 1.9, release ? 84 : heavy ? 103 : 65) * profile.flashSizeScale;
      const normal = point(beat.impactNormal);
      const angle = normal ? Math.atan2(normal.z, normal.x) : 0;
      // A crushed hull vents through the torn seam. Spread across the
      // normal, between the two fans of fast metal. Keep the long axis at
      // the authored reach and compress the short one, leaving the pilot
      // and flight path clear. A release or a burst still expands radially.
      const shear = !release && !haul && normal && normal.x * normal.x + normal.z * normal.z > 1e-8;
      const aspect = shear ? 1.72 : 1;
      const heading = shear ? angle + Math.PI / 2 : angle;
      const life = release ? 0.32 : heavy ? 0.34 : 0.26;
      // The charge is blue as it leaves the Line. At the far end, the same
      // travelling cut takes the colour of torn, incandescent steel.
      const tint = release ? '#21baff' : '#ff641a';
      const front = this._spawnSprite(SPR_PRESSURE, pos.x, y + 0.5, pos.z, life,
        2 / aspect, reach * 2 / aspect, (shear ? 0.76 : 0.92) * profile.flashOpacityScale,
        0, tint, 0, 0, aspect, heading, 1);
      if (!front || profile.flashOpacityScale < 1) return;
      const serial = front.admissionSerial;
      if (!release && !haul) {
        // A moment of incandescent metal, then the core goes dark while
        // the detached plates keep travelling. No persistent fire on a cold hull.
        const glow = this._flashSize(Math.min(cap, heavy ? 32 : 23));
        this._spawnSprite(SPR_COMBUSTION, pos.x, y + 1.1, pos.z, shear ? 0.28 : 0.42,
          glow * 0.41, glow * (shear ? 0.78 : 1), 0.97, 0, '#ffae5c', 0, 0,
          shear ? 2.1 : 1.48, angle + Math.PI / 2, 1);
        this._eventLight(pos, 'explosion', { severity: 'burst', groundSize: heavy ? 'large-kill' : 'small-kill',
          ttl: life, distance: reach * 2, priority: 1 });
        if (this._leanEffects?.fragments) {
          const local = this._toLocalXZ(pos.x, pos.z, this._spawnLocalXZ);
          this._leanEffects.fragments.spawnShearedMetal(local.x, local.z, angle, serial, heavy, y);
        }
      } else if (release) {
        this._spawnSprite(SPR_FLASH, pos.x, y + 2.2, pos.z, 0.19,
          reach * 0.31, reach * 0.83, 0.92, 0, '#6bdfff', 0, 0, 1, angle, 1);
        this._eventLight(pos, 'tether', { severity: 'release', color: tint, ttl: life, distance: reach * 2, priority: 1 });
      }
      // A contact normal is unsigned here. Split the spray along the seam
      // and let a handful of hotter splinters overtake the travelling lip.
      this._c0.set(release ? '#53ccff' : '#ffb250').multiplyScalar(release ? 3.75 : 4.8);
      this._c1.set(release ? '#1460ff' : '#ff4610');
      const pairs = Math.max(3, Math.round((release ? 12 : heavy ? 18 : 10) * (this._burst || 1)));
      for (let i = 0; i < pairs * 2; i++) {
        const seed = explosionPattern01(serial, 'pressure', i, 2);
        const strand = explosionPattern01(serial, 'pressure', i, 3);
        // Pairs split from the same fork. Short charged splinters peel
        // away from a few fast needles instead of painting clock hands.
        const fork = Math.floor(i / 2);
        const a = angle + (i % 2) * Math.PI + (release
          ? ((fork & ~1) + (fork % 2) * .29 + strand * .53) * Math.PI / pairs
          : haul ? (fork + strand * 0.58) * Math.PI / pairs
          : Math.PI / 2 + (strand - 0.5) * (i % 3 ? 1.45 : 3.9));
        const dx = Math.cos(a), dz = Math.sin(a);
        const needle = release && (fork & 1) === 0;
        const speed = reach / life * (release ? (needle ? 1.74 : .87) + seed * .82 : 0.71 + seed * 1.76);
        const length = release ? (needle ? .113 + strand*.25 : .047 + seed*.09) : .15 + strand*.33;
        this._spawnParticle(pos.x + dx, pos.z + dz, dx * speed, dz * speed,
          life * (0.83 + strand * 0.67), release ? .57+seed*.92 : 1.35+seed*1.65, 0.25,
          this._c0, this._c1, 2.3, y + 1.35, 2 + strand * (release ? 32 : 14),
          a, reach * length, 0.88);
      }
    },

    _emitBlastPressure(p, pos, priority) {
      // bombs._spawnSweep publishes radius / 150, floored at 0.6 for the
      // particle cue. Its paired detonation supplies the unrounded radius.
      const magnitude = Number(p.magnitude);
      const radius = Math.min(3, magnitude > 0 ? magnitude : 1) * 150 * SHOCKWAVE_SWEEP_LAW.maxRadiusFrac;
      const settings = this.state?.settings;
      const profile = resolveVfxAccessibilityProfile(settings);
      if (motionReducedFromSettings(settings)) {
        // Keep the point of detonation visible without a rapid screen crossing.
        this._spawnSprite(SPR_FLASH, pos.x, (pos.y || 0) + 0.4, pos.z, 0.17, 6, 5, 0.5, 0,
          '#9adfff', 0, 0, 1.6, 0, priority);
        return;
      }
      const opacity = p.flashReduced ? Math.min(0.3, profile.flashOpacityScale) : profile.flashOpacityScale;
      const front = this._spawnSprite(SPR_PRESSURE, pos.x, (pos.y || 0) + 0.4, pos.z,
        radius / SHOCKWAVE_SWEEP_LAW.waveSpeedWuPerS, 0, radius * 2,
        0.66 * opacity, 0, '#54beff', 0, 0, 1, 0, priority);
      this._smallSweep = magnitude === 0.6 ? front : null;
    },

    _matchBlastPressure(p) {
      // This receipt follows the impulse cue before the first picture. A
      // missing cue (e.g. goo has no shove) must never create a second front.
      const front = this._smallSweep;
      this._smallSweep = null;
      if (!front?.alive || front.kind !== SPR_PRESSURE || front.age !== 0 || front.size0 !== 0
          || !point(p?.pos) || !(p.radius > 0 && p.radius < 90)) return;
      const local = this._toLocalXZ(p.pos.x, p.pos.z, this._spawnLocalXZ);
      if (local.x !== front.x || local.z !== front.z) return;
      const radius = p.radius * SHOCKWAVE_SWEEP_LAW.maxRadiusFrac;
      front.size1 = radius * 2;
      front.life = radius / SHOCKWAVE_SWEEP_LAW.waveSpeedWuPerS;
    },

    _emitExplosionPhase(phase, entry) {
      const burning = paintsBody(entry);
      if (!burning || phase === 'rupture' || phase === 'internal' || phase === 'internal-secondary') {
        this._explosionRupture?.emitPhase(phase, entry, this.state?.settings);
      } else if (phase === 'ignition' && entry.materialId === 'reactor') {
        this._explosionRupture?.emitPhase('rupture', entry, this.state?.settings);
      }
      if (burning) this._emitPaintedExplosionBody(phase, entry);
      else if (phase === 'debris') throwWelds(this, entry);
      // Bounce the brief cut off nearby ships as a large hull opens. A cold
      // rupture reflects the arc without borrowing the flame or smoke of fuel.
      else if (entry.classId === 'capital' && (entry.age ?? 0) < .1
          && (entry.materialId == null || entry.materialId === 'hull' || entry.materialId === 'armor')
          && (entry.schedule ? entry.phaseAt === 0 : phase === 'ignition')) {
        if (entry.schedule) entry.lightPool = sceneLightPool(this._scene);
        const size = 1.12 * Math.max(.78, Math.min(1.65, Math.sqrt(entry.radius / 8)));
        this._eventLight?.(entry, 'explosion', {
          contact: entry, severity: 'capital', sizeMul: size, color: entry.ion ? '#74e9ff' : undefined,
          height: entry.y ? entry.y + Math.min(6, entry.radius * .35) : undefined,
          ttl: .19 - (entry.age ?? 0), groundSize: 'large-kill',
        });
      }
    },

    _emitPaintedExplosionBody(phase, entry) {
      if (!paintsBody(entry)) return;
      const contact = entry;
      const direct = !entry.schedule;
      if (direct) {
        entry = { angle: Math.atan2(entry.dirZ || 0, entry.dirX || 1),
          impulseX: entry.targetVelocityX || 0, impulseZ: entry.targetVelocityZ || 0,
          extent: entry.radius, power: 1, frameStart: 0, age: 0, phaseAt: 0, ...entry,
          schedule: BURNS[entry.classId] || BURNS.ordinary };
      }
      const { angle, impulseX: vx, impulseZ: vz, extent, power, frameStart: age, serial } = entry;
      const duration = entry.schedule.duration;
      const compact = entry.classId === 'small';
      const settings = this.state?.settings;
      const profile = resolveVfxAccessibilityProfile(settings);
      const cap = flashScreenCapSize(this.state?.camera?.liveZoom);
      const warhead = entry.sourceType === 'warhead';
      const reservoir = entry.fuelBlastRadius > 0;
      const seam = entry.sourceType === 'volatile' && !reservoir && !motionReducedFromSettings(settings);
      const span = Math.min(cap / 1.35, reservoir ? entry.fuelBlastRadius * .59
        : Math.min(warhead ? 57 : 38, Math.max(3, extent * power * 1.42)));
      const x = entry.x + vx * age, z = entry.z + vz * age;
      // Loose fuel can be on the deck below the ships. Keep every phase
      // relative to its source, including late smoke and the light pool.
      const vy = entry.targetVelocityY || 0;
      const y = (Number.isFinite(entry.y) ? entry.y : 0) + vy * age;
      const lightHeight = y === 0 ? undefined : y + Math.min(6, extent * .65);
      const remaining = fraction => duration * fraction - age;
      const fade = fraction => Math.min(1, Math.max(0, duration * fraction - entry.age)
        / (duration * fraction - entry.phaseAt));
      const fragments = this._leanEffects?.fragments;
      const eject = count => {
        if (!fragments?.spawnHotEdges) return;
        // A kill may arrive between a settings change and the first rendered frame.
        fragments.reduced = profile.id !== 'full';
        const local = this._toLocalXZ(x, z, this._spawnLocalXZ);
        fragments.spawnHotEdges(local.x, local.z, entry, count, profile.flashOpacityScale);
      };

      if (phase === 'ignition') {
        if (entry.age >= duration * 0.36) return;
        const flashLife = warhead ? 0.17 : 0.1;
        if (!entry.killFlash && entry.age < flashLife) {
          this._spawnSprite(SPR_FLASH, x, y + (warhead ? 2.8 : 0.6), z, flashLife - age,
            span * (warhead ? 0.55 : 0.14), span * (warhead ? 0.93 : 0.4),
            0.85 * (direct ? profile.flashOpacityScale : 1), 0, '#fff1cc', vx, vz, 1, angle, entry.priority, vy);
        }
        // The sprite pool applies flash accessibility to film radiance. A crowd bursting at once
        // shares the picture's flash budget: the first few are full size, the rest stay local.
        const lit = this._flashSize ? this._flashSize(span) : span;
        this._spawnSprite(SPR_COMBUSTION, x, y + 0.75, z, remaining(0.36),
          lit * (warhead ? 0.55 : 0.18), lit, 0.96 * fade(0.36), 0,
          '#fff2d2', vx, vz, seam ? 1.38 + 0.67 * explosionPattern01(serial, phase, 0, 6) : 1.14,
          seam ? ventRoll(this.state?.render?.camera, angle) : angle, entry.priority, vy);
        // The station has already applied one blast. Send one skin of
        // compressed gas to that radius from the centre, then vent the
        // remaining fuel out of the split casing. This is purely visual.
        if (reservoir && entry.age < .42 && !motionReducedFromSettings(settings)) {
          this._spawnSprite(SPR_PRESSURE, entry.centerX, y + 1.15, entry.centerZ, .42 - age,
            extent * 1.4, entry.fuelBlastRadius * 2, .69 * profile.flashOpacityScale, 0,
            '#ff822d', 0, 0, 1, angle, entry.priority);
        }
        if (warhead && profile.id === 'full') {
          // The casing breaks back towards the open side of the impact.
          // Thin jets leave the fireball first, then the slower chunks roll out.
          const count = Math.round((compact ? 4 : 15) * (this._burst || 1));
          if (!compact && this._explosions?.activeCount <= 4 && !motionReducedFromSettings(settings)
              && arcadeEffectsLevel(settings) === 'full') {
            // The first reflected edge catches a little of the charge. Keep
            // this short and broken, below the brightness of a heavy throw.
            this._spawnSprite(SPR_PRESSURE, x, y + 0.65, z, 0.27, lit * 0.37, lit * 2.76,
              0.56, 0, '#ff7322', vx, vz, 1, angle, entry.priority, vy);
          }
          this._c0.set('#ffdf90').multiplyScalar(4.5);
          this._c1.set('#ff5313');
          for (let i = 0; i < count; i++) {
            const seed = explosionPattern01(serial, phase, i, 1);
            const a = angle + ((i + seed) / count - 0.5) * 3.05;
            const speed = lit * (3.4 + explosionPattern01(serial, phase, i, 2) * 6.3);
            const dx = Math.cos(a), dz = Math.sin(a);
            this._spawnParticle(x + dx, z + dz, dx * speed, dz * speed,
              0.22 + seed * 0.19, 1.15 + seed * 1.25, 0.2, this._c0, this._c1,
              2.9, y + 1.8, 3 + seed * 12, a, lit * (0.33 + seed * 0.49), entry.priority);
          }
        } else {
          eject(reservoir ? 11 : compact ? 4 : 7);
        }
        if (!direct) contact.lightPool = sceneLightPool(this._scene);
        this._eventLight?.({ x, z }, 'explosion', {
          contact, severity: entry.materialId === 'reactor' ? 'reactor' : warhead || reservoir ? 'burst' : 'beat',
          distance: 36 + span * 2, decay: reservoir ? 10 : compact ? 28 : 15, peakMul: power,
          groundSize: compact ? 'small-kill' : 'large-kill', height: lightHeight,
        });
        return;
      }

      // Reserve the near face first. At close zoom or during a burst shed
      // the outer curl and reduce the projected area of the residual puff.
      const tight = span * 1.35 >= cap * 0.8 || this._explosions?.activeCount > 4
        || this._leanEffects?.fragments?.budget;
      if (phase === 'rupture') {
        this._eventLight?.({ x, z }, 'explosion', { contact, severity: 'breach', height: lightHeight,
          distance: 36 + span, decay: 20, peakMul: power * 0.5 });
      } else if (phase === 'debris') {
        if (entry.age < duration * 0.65) eject(compact ? 2 : 4);
      } else if (phase === 'residue') {
        const size = span * (tight ? 0.46 : reservoir ? 1.04 : 0.82);
        this._spawnSprite(SPR_PUFF, x, y + (reservoir ? extent*.7 : -0.9), z, remaining(1), size * 0.46, size,
          RESIDUE_SMOKE_PEAK_OPACITY * fade(1), RESIDUE_SMOKE_END_OPACITY, RESIDUE_SMOKE_COLOUR,
          vx, vz, 1.18, angle - 0.6, 0.15, vy);
        if (!tight && entry.sourceType === 'ship' && !compact && entry.age < duration * 0.87) {
          this._spawnSprite(SPR_PUFF, x - Math.cos(angle) * size * 0.24, y - 1.1,
            z - Math.sin(angle) * size * 0.24, remaining(0.87), size * 0.26, size * 0.63,
            0.1 * fade(0.87), 0, RESIDUE_SMOKE_COLOUR, vx, vz, 1.1, angle, 0.15, vy);
        }
      } else if (phase === 'roll' || phase === 'curl' || phase === 'secondary') {
        const second = phase === 'secondary', outer = phase === 'curl';
        if ((outer && tight) || (second && !entry.secondary)) return;
        const life = remaining(second ? 0.71 : outer ? 0.63 : 0.54);
        const opacity = fade(second ? 0.71 : outer ? 0.63 : 0.54);
        if (opacity <= 0) return;
        const seed = explosionPattern01(serial, phase, 0, 4);
        // The same two fuel lobes now escape from opposite lips of the
        // fault. The first jet outruns the plug, the backwash cools close in.
        if (seam && !second) {
          const turn = angle + (outer ? Math.PI : 0) + (seed - .5) * .72
            + Math.max(-.55, Math.min(.55, (entry.angVel || 0) * entry.phaseAt));
          const dx = Math.cos(turn), dz = Math.sin(turn);
          const offset = span * (outer ? .31 : .39);
          const speed = span * (outer ? .43 : .85);
          const size = span * (outer ? .48 : .64);
          this._spawnSprite(SPR_COMBUSTION, x + dx * offset, y + .52, z + dz * offset,
            life, size * .35, size, .56 * opacity, 0, outer ? '#ff7035' : '#ffbb68',
            vx + dx * speed, vz + dz * speed, outer ? 1.85 : 2.65,
            ventRoll(this.state?.render?.camera, turn), entry.priority, vy);
          return;
        }
        const turn = angle + (outer ? -1 : 1) * (second ? 2.6 : 1.1 + seed * 0.55);
        const offset = span * (second ? 0.39 : outer ? 0.32 : 0.24);
        const size = span * (second ? reservoir ? .65 : .41 : outer ? .55 : .69);
        const height = reservoir ? extent * (second ? 1.05 : outer ? .78 : .51) : .52;
        this._spawnSprite(SPR_COMBUSTION, x + Math.cos(turn) * offset, y + height,
          z + Math.sin(turn) * offset, life, size * 0.31, size,
          (second ? 0.72 : 0.56) * opacity, 0, '#ff812c', vx, vz, 1.32, turn, entry.priority, vy);
      }
    },
  };
}
