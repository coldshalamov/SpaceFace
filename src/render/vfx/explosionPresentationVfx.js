import { resolveVfxAccessibilityProfile, flashScreenCapSize } from '../vfxAccessibility.js';
import { BURNS, explosionPattern01 } from '../combat/phasedExplosions.js';
import { sceneLightPool } from '../nocturne/bridge.js';

export const RESIDUE_SMOKE_COLOUR = '#4c4744';
export const RESIDUE_SMOKE_PEAK_OPACITY = 0.16;
export const RESIDUE_SMOKE_LIFE_S = 2.6;
export const RESIDUE_SMOKE_END_OPACITY = 0;

const point = p => Number.isFinite(p?.x) && Number.isFinite(p?.z) ? p : null;

// The combat receipt's position is the hit point. Its cause describes the
// weapon, so only the destroyed substance can authorize heat.
function destructionInput(p, center, radius, materialId, entity) {
  const cue = p.presentation || {};
  const breach = point(cue.breachPoint) || point(p.breachPoint) || point(p.breach)
    || point(cue.position) || point(p.hit?.pos) || center;
  const direction = point(cue.direction) || point(p.direction) || point(p.approach) || point(p.vel);
  const normal = point(cue.normal) || point(p.normal);
  const targetVelocity = point(cue.targetVelocity) || point(p.targetVelocity)
    || point(p.sourceVelocity) || point(p.vel) || point(entity?.vel);
  const extent = Math.max(0.1, cue.extent || p.extent || p.radius || entity?.radius || radius);
  const raw = cue.destructionEnergy ?? p.destructionEnergy ?? cue.energy ?? p.energy
    ?? cue.impact?.impactDamage ?? p.damage;
  const energy = Number.isFinite(raw) ? Math.max(0, raw) : extent * 4;
  const power = Math.min(1.6, 0.55 + 0.45 * Math.sqrt(energy / (4 * extent)));
  const axis = normal || point(cue.direction) || point(p.direction) || point(p.approach);
  const length = axis ? Math.hypot(axis.x, axis.z) : 0;
  const angle = axis ? Math.atan2(axis.z, axis.x) : 0;
  const kick = length > 1e-8 ? Math.min(32, 3 + extent * 0.6) * power / length : 0;
  const failure = cue.secondaryFailure ?? p.secondaryFailure;
  return {
    breach, direction, normal, targetVelocity, materialId, extent, energy, power, angle,
    combustible: materialId === 'fuel' || materialId === 'reactor',
    secondary: failure === true || failure?.ignition === true || cue.secondaryIgnition === true
      || p.secondaryIgnition === true,
    impulseX: (targetVelocity?.x || 0) + (axis?.x || 0) * kick,
    impulseZ: (targetVelocity?.z || 0) + (axis?.z || 0) * kick,
  };
}

// Direct phase authors supply an ignition cue without a lifecycle clock.
// Scheduled kills always carry a boolean, including inert hulls.
function paintsBody(entry) {
  return entry.combustible ?? (entry.materialId === 'reactor' || entry.materialId === 'fuel'
    || (!entry.materialId && entry.sourceType === 'ship' && (!entry.cause || entry.cause === 'generic')));
}

export function createExplosionPresentationMethods({ SPR_COMBUSTION, SPR_FLASH, SPR_PUFF }) {
  return {
    _destructionInput: destructionInput,

    _emitExplosionPhase(phase, entry) {
      const burning = paintsBody(entry);
      if (!burning || phase === 'rupture' || phase === 'internal' || phase === 'internal-secondary') {
        this._explosionRupture?.emitPhase(phase, entry, this.state?.settings);
      } else if (phase === 'ignition' && entry.materialId === 'reactor') {
        this._explosionRupture?.emitPhase('rupture', entry, this.state?.settings);
      }
      if (burning) this._emitPaintedExplosionBody(phase, entry);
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
      const span = Math.min(cap / 1.35, 38, Math.max(3, extent * power * 1.42));
      const x = entry.x + vx * age, z = entry.z + vz * age;
      const remaining = fraction => duration * fraction - age;
      const fade = fraction => Math.min(1, Math.max(0, duration * fraction - entry.age)
        / (duration * fraction - entry.phaseAt));
      const fragments = this._leanEffects?.fragments;
      const eject = count => {
        if (!fragments?.spawnHotEdges) return;
        const local = this._toLocalXZ(x, z, this._spawnLocalXZ);
        fragments.spawnHotEdges(local.x, local.z, entry, count, profile.flashOpacityScale);
      };

      if (phase === 'ignition') {
        if (entry.age >= duration * 0.36) return;
        if (!entry.killFlash && entry.age < 0.1) {
          this._spawnSprite(SPR_FLASH, x, 0.6, z, 0.1 - age, span * 0.14, span * 0.4,
            0.85 * (direct ? profile.flashOpacityScale : 1), 0, '#fff1cc', vx, vz, 1, angle, entry.priority);
        }
        // The sprite pool applies flash accessibility to film radiance. A crowd bursting at once
        // shares the picture's flash budget: the first few are full size, the rest stay local.
        const lit = this._flashSize ? this._flashSize(span) : span;
        this._spawnSprite(SPR_COMBUSTION, x, 0.75, z, remaining(0.36),
          lit * 0.18, lit, 0.96 * fade(0.36), 0, '#fff2d2', vx, vz, 1.14, angle, entry.priority);
        eject(compact ? 4 : 7);
        if (!direct) contact.lightPool = sceneLightPool(this._scene);
        this._eventLight?.({ x, z }, 'explosion', {
          contact, severity: entry.materialId === 'reactor' ? 'reactor' : 'beat',
          distance: 36 + span * 2, decay: compact ? 28 : 15, peakMul: power,
          groundSize: compact ? 'small-kill' : 'large-kill',
        });
        return;
      }

      // Reserve the near face first. At close zoom or during a burst shed
      // the outer curl and reduce the projected area of the residual puff.
      const tight = span * 1.35 >= cap * 0.8 || this._explosions?.activeCount > 4
        || this._leanEffects?.fragments?.budget;
      if (phase === 'rupture') {
        this._eventLight?.({ x, z }, 'explosion', { contact, severity: 'breach',
          distance: 36 + span, decay: 20, peakMul: power * 0.5 });
      } else if (phase === 'debris') {
        if (entry.age < duration * 0.65) eject(compact ? 2 : 4);
      } else if (phase === 'residue') {
        const size = span * (tight ? 0.46 : 0.82);
        this._spawnSprite(SPR_PUFF, x, -0.9, z, remaining(1), size * 0.46, size,
          RESIDUE_SMOKE_PEAK_OPACITY * fade(1), RESIDUE_SMOKE_END_OPACITY, RESIDUE_SMOKE_COLOUR,
          vx, vz, 1.18, angle - 0.6, 0.15);
        if (!tight && entry.sourceType === 'ship' && !compact && entry.age < duration * 0.87) {
          this._spawnSprite(SPR_PUFF, x - Math.cos(angle) * size * 0.24, -1.1,
            z - Math.sin(angle) * size * 0.24, remaining(0.87), size * 0.26, size * 0.63,
            0.1 * fade(0.87), 0, RESIDUE_SMOKE_COLOUR, vx, vz, 1.1, angle, 0.15);
        }
      } else if (phase === 'roll' || phase === 'curl' || phase === 'secondary') {
        const second = phase === 'secondary', outer = phase === 'curl';
        if ((outer && tight) || (second && !entry.secondary)) return;
        const life = remaining(second ? 0.71 : outer ? 0.63 : 0.54);
        const opacity = fade(second ? 0.71 : outer ? 0.63 : 0.54);
        if (opacity <= 0) return;
        const seed = explosionPattern01(serial, phase, 0, 4);
        const turn = angle + (outer ? -1 : 1) * (second ? 2.6 : 1.1 + seed * 0.55);
        const offset = span * (second ? 0.39 : outer ? 0.32 : 0.24);
        const size = span * (second ? 0.41 : outer ? 0.55 : 0.69);
        this._spawnSprite(SPR_COMBUSTION, x + Math.cos(turn) * offset, 0.52,
          z + Math.sin(turn) * offset, life, size * 0.31, size,
          (second ? 0.72 : 0.56) * opacity, 0, '#ff812c', vx, vz, 1.32, turn, entry.priority);
      }
    },
  };
}
