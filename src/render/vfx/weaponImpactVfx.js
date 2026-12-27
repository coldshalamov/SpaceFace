import { isEnvironmentalBody } from '../../core/physicalResponse.js';
import { resolveVfxAccessibilityProfile } from '../vfxAccessibility.js';
import {
  admitStructuralFxCue,
} from '../../presentation/cueArbitration.js';
import {
  deriveVfxAdmissionMetadata,
  isPlayerFacingVfxAdmission,
} from '../../presentation/vfxAdmissionPriority.js';
import {
  stopProjectileBody,
} from './effectsCause.js';
import { resolveImpactPresentationProfile } from '../vfxProfiles.js';
import { readWeaponContact } from '../combat/impactRead.js';
import { readPresentedPose } from '../presentedFrameRecord.js';
import { boltHueFamily, boltHueFor, recipeUsesSweptMuzzle, resolveWeaponRecipe } from '../weapons/index.js';
import { gunFamilyOf } from '../../data/gunFamilies.js';
import { weaponEffect } from '../../data/vfxProfiles.js';
import { weaponReceiptOwner } from '../../runtime/requiredWeaponOutcomes.js';
import { canRepresentCombatBeam } from '../../runtime/combatBeamFrames.js';
import { hash32 } from '../../core/rng.js';
import { spawnImpactSparks } from './combatContactVfx.js';
import { reflectAxis } from './bodyHitRead.js';

const reflected = {};

// A packet of ionised light sheds charged needles. The human plasma cannon
// deliberately stays on the thermal path with the rest of the molten metal.
export function isIonStrike(profile) {
  return profile.variant === 'pulse-bolt' || profile.variant === 'saucer-bolt'
    || profile.variant === 'saucer-ray' || profile.variant === 'disruptor';
}

// A fast bolt can bank twice within one step. Match each committed contact
// to its own surface, even if its flight slot is already back in use.
function bounceKey(p) {
  return p.bolt
    ? `${p.projectileId}/${p.bolt.slot}/${p.bolt.generation}/${p.tick}/${p.targetId}`
    : String(p.projectileId);
}

// The VFX instance remains the event, beam, and shared-pool owner. These methods render its
// existing weapon-fire and impact pictures without a second pool or lifecycle.
export function createWeaponImpactVfxMethods({
  IMPULSE_SHOVE_RENDER_CAP,
  PLAYER_FACING_CONTACT_PRIORITY_FLOOR,
  SPR_COMBUSTION,
  SPR_FLASH,
  SPR_PUFF,
}) {
  return {
  _onFire(p) {
    if (!this._scene) return;
    const committedBeams = this.state?.render?.combatBeams;
    const ownsBeam = committedBeams?.active && canRepresentCombatBeam(p);
    if (ownsBeam && p.phase === 'update') return;
    let origin = (p.from && typeof p.from.x === 'number')
      ? p.from
      : ((p.origin && typeof p.origin.x === 'number') ? p.origin : this._posFrom(p, p.ownerId));
    const socketOrigin = !origin;
    if (socketOrigin && p.ownerId != null) {
      origin = this.helpers?.socketWorldPose?.(p.ownerId, 'SOCKET_Weapon_Front')
        ?? this.helpers?.socketWorldPos?.(p.ownerId, 'SOCKET_Weapon_Front');
    }
    if (!origin) return;
    let base = this._dirAngle(p.dir, p.ownerId);
    const owner = p.ownerGeneration != null ? weaponReceiptOwner(this.state, p) : this._ent(p.ownerId);
    if (owner && p.ownerId === this.state?.playerId) {
      const view = this.state.render?.meshes?.get(p.ownerId) ?? owner.view?.root;
      const life = view?.userData?.presentationOccupantGeneration;
      if (life == null || p.ownerGeneration == null || life === p.ownerGeneration) {
        view?.userData?.hull?.userData?.fireFittedGun?.(p);
      }
    }
    // Off-axis muzzle scatter while tumbling — guns whip with the thrash.
    const scatter = owner && owner.presentation && owner.presentation.tumble
      ? Math.max(0, owner.presentation.tumble.muzzleScatter || 0)
      : 0;
    const recipe = resolveWeaponRecipe(p.weaponId, p);
    if (!recipe.coneRange && scatter > 0.05) {
      base += (Math.random() - 0.5) * scatter * 1.1;
    }
    const profile = this._muzzleProfile(p, owner);
    if (recipe.delivery === 'contact') return;
    if (p.continuous === true && p.to && this._combatBeams) {
      if (ownsBeam) this._combatBeams.applyCombatFrame(committedBeams, this._t, this._packetBeamProfile);
      if (!ownsBeam || p.presentationCommitted === true) {
        const startsBefore = this._combatBeams.startCount;
        const accepted = this._combatBeams.upsert(p, this._t, profile);
        if (accepted && p.weaponId === 'wpn_incinerator_m') this._seatCut(p);
        if (!(ownsBeam && p.phase === 'begin')
            && (!accepted || this._combatBeams.startCount === startsBefore)) return;
      } else if (p.phase !== 'begin') return;
    }
    const burst = this._burst || 1;
    if (this._weaponPresenter && recipeUsesSweptMuzzle(recipe)) {
      // Casings are owned by the presenter's fragment ejection for a recipe that declares them;
      // the legacy particle-pool loop here double-ejected every kinetic shot.
      // The presenter seats the flash on the hull's SOCKET_Weapon_Front pose, but the sim spawns
      // each round from its own mount socket (modelTruthShotOrigin by slotIndex). When the two
      // disagree, the flash must follow the round: seat it on the payload origin instead.
      let useLiveSocket = p.ownerGeneration == null || (!!owner && this.state.render?.meshes?.get(p.ownerId)
        ?.userData?.presentationOccupantGeneration === p.ownerGeneration);
      if (useLiveSocket && !socketOrigin && p.ownerId != null) {
        // socketWorldPos is planar. Only compare height when both sources provide it.
        const hasHeight = Number.isFinite(origin.y);
        const sock = hasHeight && this.helpers?.socketWorldPose
          ? this.helpers.socketWorldPose(p.ownerId, 'SOCKET_Weapon_Front')
          : this.helpers?.socketWorldPos?.(p.ownerId, 'SOCKET_Weapon_Front');
        if (sock) {
          const dy = hasHeight && Number.isFinite(sock.y) ? sock.y - origin.y : 0;
          if (Math.hypot(sock.x - origin.x, sock.z - origin.z, dy) > 1) useLiveSocket = false;
        }
      }
      this._weaponPresenter.handleFire(p, origin, base, profile, useLiveSocket, recipe);
      this._emitBallisticMuzzleExhaust(origin, base, profile, burst, owner);
      return;
    }
    if (p.continuous !== true) this._ensurePowerFx()?.gunMuzzle(gunFamilyOf(p.weaponId), origin.x, origin.z, base, p.ownerId === this.state?.playerId, Number.isFinite(origin.y) ? origin.y : 0);
    switch (profile.lane) {
      case 'beam': this._spawnMuzzleBeam(origin, base, profile, burst); break;
      case 'energy': this._spawnMuzzleEnergy(origin, base, profile, burst); break;
      case 'explosive': this._spawnMuzzleExplosive(origin, base, profile, burst); break;
      default: this._spawnMuzzleBallistic(origin, base, profile, burst); break;
    }
  },

  _seatCut(p) {
    const presenter = this._weaponPresenter;
    if (!presenter) return;
    const target = this._ent(p.contactId);
    if ((p.thermalContact !== 'material' && !(target && isEnvironmentalBody(target))) || !p.blocked || p.contactLife == null
      || !Number.isFinite(p.contactLocalX) || !Number.isFinite(p.contactLocalZ)) {
      presenter.scorches.endCut(p.beamKey);
      return;
    }
    const spatial = p.spatial ?? (Number.isFinite(p.contactLocalY)
      || (Number.isFinite(p.from?.y) && Number.isFinite(p.to?.y)));
    const hitY = spatial && Number.isFinite(p.to?.y) ? p.to.y : .35;
    // A draw packet can admit the ray without admitting the victim. Only
    // its reported endpoint is usable then. Never leave a retained seam.
    if (!target && !presenter._mesh(p.contactId)) {
      presenter.scorches.endCut(p.beamKey);
      if (!Number.isFinite(p.to?.x) || !Number.isFinite(p.to?.z) || !Number.isFinite(p.dir)
        || this._tableVfxCulled(p.to.x, p.to.z)) return;
      const end = this._toLocalXZ(p.to.x, p.to.z, this._spawnLocalXZ);
      const dx = p.from?.x - p.to.x, dy = p.from?.y - hitY, dz = p.from?.z - p.to.z;
      const length = spatial ? Math.hypot(dx, dy, dz) : 0;
      presenter.scorches.workFace(p, end, length ? dx/length : -Math.cos(p.dir), length ? dz/length : -Math.sin(p.dir),
        resolveVfxAccessibilityProfile(this.state.settings).flashOpacityScale, hitY, length ? dy/length : .25);
      return;
    }
    if (!target || target.alive === false || target.occupantGeneration !== p.contactLife) return;
    const meshLife = this.state.render?.meshes?.get(p.contactId)?.userData?.presentationOccupantGeneration;
    if (meshLife != null && meshLife !== p.contactLife) return;
    const centre = readPresentedPose(target, this.state, this._cutCentre ||= { x: 0, y: 0, z: 0, rot: 0 });
    const yaw = centre.rot;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const dx = c * p.contactLocalX - s * p.contactLocalZ;
    const dz = s * p.contactLocalX + c * p.contactLocalZ;
    const y = spatial && Number.isFinite(p.contactLocalY) ? centre.y + p.contactLocalY : hitY;
    const dy = spatial ? y - centre.y : 0;
    const r = Math.hypot(dx, dy, dz);
    if (!(r > 1e-5) || this._tableVfxCulled(centre.x + dx, centre.z + dz)) return;
    const local = this._toLocalXZ(centre.x + dx, centre.z + dz, this._spawnLocalXZ);
    const seat = presenter._captureTargetLocal(p.contactId, local.x, y, local.z, dx/r, spatial ? dy/r : .08, dz/r, 0, 0, 0, p, spatial);
    if (!seat.attached) {
      presenter.scorches.endCut(p.beamKey);
      if (!presenter._mesh(p.contactId)) presenter.scorches.workFace(p, local, dx/r, dz/r,
        resolveVfxAccessibilityProfile(this.state.settings).flashOpacityScale, y, spatial ? dy/r : .25);
      return;
    }
    presenter.scorches.cut(p, seat, resolveVfxAccessibilityProfile(this.state.settings).flashOpacityScale);
  },

  _onBeamStop(p) {
    if (this._combatBeams) this._combatBeams.stop(p, this._t);
    if (p?.weaponId === 'wpn_incinerator_m' && p.beamKey != null) {
      this._weaponPresenter?.scorches.endCut(p.beamKey);
      this._beamDamageCueNext.delete(String(p.ownerId) + ':thermal-hit:' + p.beamKey);
      return;
    }
    if (p && p.ownerId != null) {
      const prefix = `${String(p.ownerId)}:`;
      for (const key of this._beamDamageCueNext.keys()) {
        if (key.startsWith(prefix)) this._beamDamageCueNext.delete(key);
      }
    }
  },

  // Ballistic muzzle exhaust for the presenter-live path: one hot slit of the gun's own colour along
  // the shot axis. It keeps the ship's speed, so it stays at the barrel that made it. Only a heavy
  // bore also breathes smoke, small beside the hull, dark, and gone in a fifth of a second: a small
  // gun fires hundreds of rounds, and their smoke was fog. Recipes without bore gas return at once.
  _emitBallisticMuzzleExhaust(origin, base, profile, burst, owner = null) {
    const muzzle = weaponEffect(profile?.variant)?.muzzle;
    if (!muzzle) return;
    const sm = profile.sizeMul || 1;
    const cosBase = Math.cos(base);
    const sinBase = Math.sin(base);
    const vx = owner?.vel?.x || 0;
    const vz = owner?.vel?.z || 0;
    const hasHeight = Number.isFinite(origin.y);
    const y = hasHeight ? origin.y : 0;
    const vy = hasHeight && Number.isFinite(owner?.vel?.y) ? owner.vel.y : 0;
    // A sprite is drawn about its centre, so it starts half its length ahead of the bore.
    const slit = (muzzle.boreSmoke ? 1.7 : 1.2) * sm;
    const color = boltHueFamily(owner?.team) === 'warm' ? boltHueFor(owner.team).core
      : (profile.accentColor || '#ffcc88');
    this._spawnSprite(SPR_FLASH, origin.x + cosBase * slit * 1.5, y + 0.2, origin.z + sinBase * slit * 1.5,
      0.08, slit * 0.5, slit, 0.9, 0, color, vx + cosBase * 6, vz + sinBase * 6, 3.0, base, undefined, vy);
    if (!muzzle.boreSmoke) return;
    const mx = origin.x + cosBase * 1.2;
    const mz = origin.z + sinBase * 1.2;
    // One breath of bore smoke, then dark carbon flecks (normal-blended smoke bucket:
    // the only substrate that can render dark matter over the void).
    this._spawnSprite(SPR_PUFF, mx, y + 0.1, mz, 0.2, 0.5 * sm, 1.3 * sm, 0.4, 0,
      '#1a1512', vx + cosBase * 9, vz + sinBase * 9, 2.2, base, undefined, vy);
    const flecks = Math.max(1, Math.min(3, Math.round(2 * (burst || 1))));
    for (let k = 0; k < flecks; k++) {
      const a = base + (k - (flecks - 1) * 0.5) * 0.4 + (Math.random() - 0.5) * 0.2;
      const sp = muzzle.gasSpeedWUS + Math.random() * 10;
      this._spawnSprite(SPR_PUFF, mx, y + 0.12, mz, 0.14 + Math.random() * 0.08,
        0.3 * sm, 0.8 * sm, 0.5, 0, '#14100d',
        vx + Math.cos(a) * sp, vz + Math.sin(a) * sp, 1.6, a, undefined, vy);
    }
  },

  _spawnMuzzleBallistic(origin, base, profile, burst) {
    const y = Number.isFinite(origin.y) ? origin.y : 0;
    const sm = profile.sizeMul || 1;
    const col = profile.accentColor || '#ffcc88';
    const mx = origin.x + Math.cos(base) * 1.5, mz = origin.z + Math.sin(base) * 1.5;
    const rail = profile.family === 'rail';
    const siege = profile.variant === 'siege-lance';
    if (rail) {
      const length = (siege ? 8.5 : 5.4) * sm;
      this._spawnProjectileTrailStreak(mx, y + 0.28, mz, siege ? 0.10 : 0.075,
        (siege ? 0.38 : 0.27) * sm, length * 1.22, 0.96, '#f4fbff',
        Math.cos(base) * 24, Math.sin(base) * 24);
      for (const offset of [-0.24, 0.24]) {
        const a = base + offset;
        this._spawnProjectileTrailStreak(origin.x, y + 0.18, origin.z, 0.09,
          0.17 * sm, 2.8 * sm, 0.58, '#8ecfff', Math.cos(a) * 18, Math.sin(a) * 18);
      }
    } else {
      this._spawnProjectileTrailStreak(mx, y + 0.16, mz, 0.085 * sm, 0.22 * sm, 3.2 * sm,
        0.72, profile.coreColor || '#ffffff', Math.cos(base) * 20, Math.sin(base) * 20);
    }
    this._eventLight({ x: origin.x, y, z: origin.z }, 'muzzle', {
      severity: rail ? 'rail' : undefined,
      color: profile.coreColor,
      sizeMul: sm,
    });
    if (!rail) this._spawnMuzzleCasings(origin, base, profile, burst);
  },

  _spawnMuzzleCasings(origin, base, profile, burst) {
    this._c0.set('#fff0c8'); this._c1.set('#50463b');
    const side = base + Math.PI * 0.5;
    const casingCount = Math.max(1, Math.round(2 * burst * (profile.rapid ? 0.6 : 1)));
    for (let k = 0; k < casingCount; k++) {
      const a = side + (Math.random() - 0.5) * 0.34;
      const sp = 12 + Math.random() * 16;
      this._spawnParticle(origin.x, origin.z, Math.cos(a) * sp, Math.sin(a) * sp,
        0.18, 0.85, 0.08, this._c0, this._c1, 2.8, Number.isFinite(origin.y) ? origin.y : 0, 0);
    }
  },

  _spawnMuzzleEnergy(origin, base, profile, burst) {
    const y = Number.isFinite(origin.y) ? origin.y : 0;
    const sm = profile.sizeMul || 1;
    const col = profile.accentColor || '#39d0ff';
    const mx = origin.x + Math.cos(base) * 1.6, mz = origin.z + Math.sin(base) * 1.6;
    const emp = profile.family === 'emp';
    const thermal = profile.variant === 'thermal-bolt';
    const pulse = profile.variant === 'pulse-bolt';
    if (emp) {
      for (const offset of [-0.42, 0, 0.42]) {
        const a = base + offset;
        this._spawnProjectileTrailStreak(mx, y + 0.24, mz, 0.12, 0.19 * sm,
          (2.2 + Math.abs(offset) * 2) * sm, 0.72, offset === 0 ? '#f4ffff' : '#668cff',
          Math.cos(a) * 22, Math.sin(a) * 22);
      }
    } else if (thermal) {
      // A thermal lance ignites as a hot slit along the shot axis (same rule as pulse: the round
      // combustion card reads as a fireball bolted to the nose, not a directed burn).
      this._spawnSprite(SPR_FLASH, mx, y + 0.20, mz, 0.11, 0.85 * sm, 3.4 * sm,
        0.85, 0, '#ffd9a0', Math.cos(base) * 7, Math.sin(base) * 7, 3.4, base);
      this._spawnSprite(SPR_FLASH, mx, y + 0.20, mz, 0.07, 0.55 * sm, 2.1 * sm,
        0.62, 0, '#ff7a24', Math.cos(base) * 10, Math.sin(base) * 10, 3.0, base);
      for (const offset of [-0.22, 0, 0.22]) {
        const a = base + offset;
        this._spawnProjectileTrailStreak(mx, y + 0.18, mz, 0.16, 0.25 * sm,
          (2.1 + (offset === 0 ? 1.4 : 0)) * sm, 0.62, col,
          Math.cos(a) * 16, Math.sin(a) * 16);
      }
    } else if (pulse) {
      // Directional cyan ignition on the barrel: SPR_FLASH with aspect+roll is a slit along the
      // shot axis, not the circular flash card. Do not reuse the orange combustion sprite.
      const pulseCore = profile.coreColor || '#34cfff';
      this._spawnSprite(SPR_FLASH, mx, y + 0.22, mz, 0.09,
        1.15 * sm, 2.8 * sm, 0.95, 0, pulseCore,
        Math.cos(base) * 8, Math.sin(base) * 8, 3.4, base);
      // White-hot core riding inside the saturated cyan sheath: two streaks, one bolt.
      this._spawnProjectileTrailStreak(mx, y + 0.22, mz, 0.09 * sm,
        0.15 * sm, 3.2 * sm, 0.95, '#ffffff',
        Math.cos(base) * 22, Math.sin(base) * 22);
      this._spawnProjectileTrailStreak(mx, y + 0.22, mz, 0.10 * sm,
        0.32 * sm, 5.2 * sm, 0.88, pulseCore,
        Math.cos(base) * 22, Math.sin(base) * 22);
    } else {
      this._spawnProjectileTrailStreak(mx, y + 0.20, mz, 0.095, 0.24 * sm, 4.8 * sm,
        0.78, profile.coreColor || '#e8f8ff', Math.cos(base) * 25, Math.sin(base) * 25);
    }
    this._eventLight({ x: origin.x, y, z: origin.z }, 'muzzle', {
      severity: emp ? 'emp' : (thermal ? 'thermal' : (pulse ? 'pulse' : undefined)),
      color: profile.lightColor || col,
      sizeMul: sm,
    });
  },

  _spawnMuzzleExplosive(origin, base, profile, burst) {
    const y = Number.isFinite(origin.y) ? origin.y : 0;
    const sm = profile.sizeMul || 1;
    const col = profile.accentColor || '#ff8844';
    const mx = origin.x + Math.cos(base) * 1.4, mz = origin.z + Math.sin(base) * 1.4;
    const torpedo = profile.variant === 'torpedo';
    this._spawnProjectileTrailStreak(origin.x, y + 0.15, origin.z, torpedo ? 0.16 : 0.12,
      (torpedo ? 0.34 : 0.25) * sm, (torpedo ? 5.2 : 3.8) * sm, 0.76,
      profile.coreColor || '#fff0d0', -Math.cos(base) * 13, -Math.sin(base) * 13);
    this._spawnSprite(SPR_COMBUSTION, mx, y + 0.14, mz, torpedo ? 0.20 : 0.14,
      (torpedo ? 0.9 : 0.65) * sm, (torpedo ? 1.8 : 1.3) * sm, 0.58, 0,
      '#ff7a24', -Math.cos(base) * 3, -Math.sin(base) * 3, 2.2, base + Math.PI);
    this._spawnSprite(SPR_PUFF, origin.x - Math.cos(base) * 0.9, y, origin.z - Math.sin(base) * 0.9,
      0.38 * sm, 1.15 * sm, 3.6 * sm, 0.24, 0.0, '#3a312d',
      -Math.cos(base) * 8, -Math.sin(base) * 8, 2.6, base + Math.PI);
    this._eventLight({ x: origin.x, y, z: origin.z }, 'muzzle', {
      severity: torpedo ? 'torpedo' : 'explosive',
      color: profile.lightColor || col,
      sizeMul: sm,
    });
  },

  _spawnMuzzleBeam(origin, base, profile, burst) {
    const y = Number.isFinite(origin.y) ? origin.y : 0;
    const sm = profile.sizeMul || 1;
    const col = profile.accentColor || '#66ccff';
    const mx = origin.x + Math.cos(base) * 2.0, mz = origin.z + Math.sin(base) * 2.0;
    const continuous = profile.family === 'beam';
    this._spawnProjectileTrailStreak(mx, y + 0.24, mz, 0.09 * sm,
      0.22 * sm, 5.4 * sm, 0.88, profile.coreColor || '#d8f0ff',
      Math.cos(base) * 18, Math.sin(base) * 18);
    this._eventLight({ x: mx, y, z: mz }, 'beam', {
      color: profile.lightColor || col,
      sizeMul: sm,
    });
  },

  // A bounced bolt survives its contact, so the sim announces the bounce beside the hit — but
  // the hit's committed picture is snapshotted in the worker before the weapons handler resolves
  // the bounce, so the snapshot cannot carry it. Hold the bounce receipt by projectile until the
  // committed hit presents, then draw its fan once at that presented surface (see _onProjectileHit).
  // Bounded: a bounce whose hit never presents (an ambient contact the outcome lane dropped) is
  // evicted oldest-first and simply draws nothing.
  _noteProjectileBounce(p) {
    if (!p) return;
    if (p.projectileId == null) {
      // No contact identity to pair on: keep the immediate fan.
      this._weaponPresenter?.handleBounce(p);
      return;
    }
    let pending = this._pendingProjectileBounces;
    if (!pending) pending = this._pendingProjectileBounces = new Map();
    const key = bounceKey(p);
    pending.delete(key);
    if (pending.size >= 64) {
      const oldest = pending.keys().next();
      if (!oldest.done) pending.delete(oldest.value);
    }
    pending.set(key, {
      x: Number(p.x) || 0, z: Number(p.z) || 0,
      nx: Number(p.nx) || 0, ny: Number(p.ny) || 0,
      outX: p.outX, outY: p.outY, outZ: p.outZ,
      weaponId: p.weaponId ?? null, rank: p.rank ?? null,
      projectileId: p.projectileId, ownerId: p.ownerId ?? null, targetId: p.targetId ?? null,
    });
  },

  _takeProjectileBounce(p) {
    if (!p || p.projectileId == null || !this._pendingProjectileBounces) return null;
    const key = bounceKey(p);
    const bounce = this._pendingProjectileBounces.get(key);
    if (!bounce) return null;
    if (bounce.targetId != null && p.targetId != null && bounce.targetId !== p.targetId) return null;
    if (bounce.ownerId != null && p.ownerId != null && bounce.ownerId !== p.ownerId) return null;
    this._pendingProjectileBounces.delete(key);
    return bounce;
  },

  _showBoltExit(p, exit, ex, ez, distance, victimRadius, life, priority, ey = 0, entryY = p.pos?.y ?? 0) {
    const mine = p.attackerId != null && p.attackerId === this.state?.playerId;
    const light = resolveVfxAccessibilityProfile(this.state?.settings).flashOpacityScale;
    const y = Number.isFinite(exit.y) ? exit.y : entryY;
    this._spawnProjectileTrailStreak(exit.x, y + .32, exit.z,
      mine ? .21 : life, mine ? 1.85 : .14,
      mine ? Math.max(14, Math.min(31, distance * 1.65)) : victimRadius * 1.15,
      (mine ? 1 : .72) * light, mine ? 0x2cfff2 : 0xeaf6ff, ex * 30, ez * 30, ex, ez,
      priority, ey * 30, ey);
    if (mine && !this._isReduced() && !this._tableVfxCulled(exit.x, exit.z)) {
      // Peel two short fins off the far face, leaving a needle down
      // the bore. Never infer a far surface from a target radius.
      for (let sign = -1; sign <= 1; sign += 2) {
        const fx = ex - ez * sign * .48, fz = ez + ex * sign * .48;
        const fy = ey ? ey / Math.hypot(fx, ey, fz) : 0;
        this._spawnProjectileTrailStreak(exit.x + fx * 3.8, y + .51 + ey * 3.8, exit.z + fz * 3.8,
          .17, 1.32, 8.6, .97 * light, 0x49ffce, fx * 24, fz * 24, fx, fz, priority, ey * 24, fy);
      }
      this._spawnProjectileTrailStreak(exit.x + ex * 11, y + .54 + ey * 11, exit.z + ez * 11,
        .18, .86, 22, light, 0xe1ffff, ex * 60, ez * 60, ex, ez, priority, ey * 60, ey);
    }
  },

  // One impact fan, then a brief trace of the two measured legs. The
  // projectile's world velocity includes steering off moving steel. Transport
  // both axes by the same turn as the presented seat, never reflect it again.
  _showBoltTurn(p, hit, bounce) {
    const { x, y = 0, z } = hit;
    this._weaponPresenter?.handleBounce({ ...bounce, x, y, z, nx: hit.nx, ny: hit.nz });
    if (bounce.ownerId == null || bounce.ownerId !== this.state?.playerId
      || this._tableVfxCulled(x, z)) return;
    const incoming = p.projectileVelocity || p.receipt?.velocity;
    const up = incoming?.y || 0, outUp = bounce.outY || 0;
    const speed = up ? Math.hypot(incoming.x, up, incoming.z) : Math.hypot(incoming?.x, incoming?.z);
    const after = outUp ? Math.hypot(bounce.outX, outUp, bounce.outZ) : Math.hypot(bounce.outX, bounce.outZ);
    if (!(speed > .01 && after > .01 && Number.isFinite(speed + after))) return;
    const turn = Number.isFinite(p.presentedTargetRot) && Number.isFinite(p.cueTargetRot)
      ? p.presentedTargetRot - p.cueTargetRot : 0;
    const c = Math.cos(turn), s = Math.sin(turn);
    const dx = (c * bounce.outX - s * bounce.outZ) / after;
    const dz = (s * bounce.outX + c * bounce.outZ) / after;
    const ax = (c * incoming.x - s * incoming.z) / speed;
    const az = (s * incoming.x + c * incoming.z) / speed;
    const light = resolveVfxAccessibilityProfile(this.state.settings).flashOpacityScale;
    const calm = this._isReduced();
    const ay = up / speed, dy = outUp / after;
    const back = ax * dx + ay * dy + az * dz < -.96;
    const length = Math.min(calm ? 9 : 26, after * .052);
    const tail = Math.min(15, speed * .032);
    // A returning disc retraces its own wake. Keep a single, two-tone cut.
    if (!calm && !back) {
      this._spawnProjectileTrailStreak(x - ax * tail * .5, y + .52 - ay * tail * .5, z - az * tail * .5,
        .145, 1.65, tail, .94 * light, 0xde5bff, 0, 0, ax, az, .71, 0, ay);
    }
    this._spawnProjectileTrailStreak(x + dx * length * .5, y + .56 + dy * length * .5, z + dz * length * .5,
      .225, calm ? 1.3 : 2.4, length, light, 0xb650ff, 0, 0, dx, dz, .74, 0, dy);
    if (!calm) {
      this._spawnProjectileTrailStreak(x + dx * length * .36, y + .58 + dy * length * .36, z + dz * length * .36,
        .16, .83, length * .72, light, back ? 0x65fff5 : 0xffccff,
        dx * 43, dz * 43, dx, dz, .74, dy * 43, dy);
    }
  },

  // resolve a heading angle from a payload `dir` that may be a number (radians), a {x,z} vector, or
  // absent (fall back to the owner entity's rotation, else +X).
  _dirAngle(dir, ownerId) {
    if (typeof dir === 'number') return dir;
    if (dir && typeof dir.x === 'number' && typeof dir.z === 'number') return Math.atan2(dir.z, dir.x);
    const e = this._ent(ownerId);
    return e ? e.rot : 0;
  },

  _onProjectileHit(p) {
    stopProjectileBody(this._projectileBodies, p?.projectileId);
    if (!this._scene || !p) return;
    const live = this._ent(p.targetId);
    const hit = this._weaponContact = readWeaponContact(p, live, this._weaponContact);
    if (!hit.hasPoint || (live && hit.targetGeneration != null
      && hit.targetGeneration !== live.occupantGeneration)) return;
    const pos = p.pos ?? p.receipt.point;
    if (this.state && admitStructuralFxCue('projectile:hit', p, this.state)) {
      this._onArcadeBankShot(p, 'projectile:hit');
    }
    const profile = resolveImpactPresentationProfile(p.weaponId, p);
    const scale = profile.scale || 1;
    const recipe = resolveWeaponRecipe(p.weaponId, p);
    // One contact identity and admission decision for the whole hit: the weapon-family picture,
    // the material failure, the light, and the later combat:damage residue all read this receipt.
    const admission = deriveVfxAdmissionMetadata(p, this.state);
    const playerContact = isPlayerFacingVfxAdmission(admission);
    const contactPriority = playerContact
      ? Math.max(admission.admissionPriority, PLAYER_FACING_CONTACT_PRIORITY_FLOOR)
      : admission.admissionPriority;
    const contact = this._contactReceipt(p);
    // A bolt life meets one point of one target once. A second delivery of that contact draws nothing.
    if (contact && p.bolt?.slot >= 0) {
      if (contact.boltSlot === p.bolt.slot && contact.boltGeneration === p.bolt.generation
        && contact.boltX === pos.x && contact.boltY === pos.y && contact.boltZ === pos.z) return;
      contact.boltSlot = p.bolt.slot;
      contact.boltGeneration = p.bolt.generation;
      contact.boltX = pos.x;
      contact.boltY = pos.y;
      contact.boltZ = pos.z;
    }
    const bounce = this._takeProjectileBounce(p);
    if (bounce) hit.result = 'bounce';
    const { nx, ny, nz, y } = hit;
    const flash = resolveVfxAccessibilityProfile(this.state?.settings).flashOpacityScale;
    // Rock and a raised shield have no plate to hurt, yet the blast shoves everything
    // around them. The charge burns there too; a damaged plate lights it further down.
    if (profile.family === 'missile' && hit.axisSigned && hit.result !== 'bounce' && hit.result !== 'pierce'
      && (hit.materialId === 'shield' || (hit.hasSplit && !hit.solidDamage))) {
      this._emitWarheadBurst(pos.x, pos.z, nx, nz, profile.variant === 'torpedo', contactPriority, pos.y || 0);
      if (hit.materialId !== 'shield') return;
    }
    if (!hit.axisSigned || (!hit.hasVelocity && hit.result !== 'bounce') || (hit.result !== 'bounce' && (hit.hasSplit
      ? !hit.solidDamage && !hit.shieldDamage : !(p.damage > 0)))) {
      this._spawnSprite(SPR_FLASH, pos.x, y + .22, pos.z, .08, .4, .85, .52 * flash, 0,
        profile.coreColor, 0, 0, 1, 0);
      return;
    }
    if (hit.result === 'bounce') {
      this._showBoltTurn(p, hit, bounce || p);
      if (!hit.hasSplit || !hit.solidDamage || !hit.hasVelocity) return;
    }
    // combat:damage owns the measured field response (including a break and
    // any solid remainder). Never spend this packet's raw HP on that surface.
    if (hit.materialId === 'shield') return;
    const speed = hit.vy ? Math.hypot(hit.vx, hit.vy, hit.vz) : Math.hypot(hit.vx, hit.vz);
    const ax = hit.vx / speed, ay = hit.vy / speed, az = hit.vz / speed;
    const response = weaponEffect(recipe.variant).contact;
    const amount = hit.hasSplit ? hit.solidDamage : Math.max(0, p.damage ?? p.amount ?? 0);
    // A proximity-fuzed shell bursts in every direction: it has no graze and no bounce fan.
    const volume = profile.mode === 'proximity-burst';
    const graze = hit.graze && !volume && (response.graze != null || recipe.variant === 'concussion-slug');
    const mesh = this.state?.render?.meshes?.get(p.targetId);
    const attached = live && live.alive !== false && mesh && (mesh.userData?.presentationOccupantGeneration == null
      || mesh.userData.presentationOccupantGeneration === hit.targetGeneration);
    // Never let the presenter turn a missing anchor into a stationary world decal.
    const fan = this._fanSeat ||= {};
    fan.x = pos.x; fan.y = y; fan.z = pos.z; fan.onPlate = false;
    const presented = attached && this._weaponPresenter?.handleHit({
      ...p, pos, normal: { x: nx, y: ny, z: nz }, approach: { x: ax, y: ay, z: az },
      contactRead: hit, damage: amount,
    }, false, fan);
    // Only a real plate hit can heat the hull. Store the clipped contact,
    // not the outer collision bubble, before a heavy impact takes over.
    if (fan.onPlate && amount > 0) this._noteWeaponHitScar(fan, live, ax, az, profile);
    if (contact && presented) contact.damagePictured = true;
    const normalAngle = Math.atan2(nz, nx);
    const surfaceX = pos.x, surfaceZ = pos.z;
    const materialColor = profile.accentColor;
    // The charge belongs to the projectile. One direct contact consumes it,
    // even if the victim survives. A splash or a kill cannot ignite it again.
    if (profile.family === 'missile' && hit.result !== 'bounce' && hit.result !== 'pierce') {
      this._emitWarheadBurst(fan.x, fan.z, nx, nz, profile.variant === 'torpedo', contactPriority, fan.y);
    }
    const burst = this._burst || 1;
    const reduced = this._isReduced();
    const sparkCount = (response.damage.sparks + amount / response.damage.hpPerSpark)
      * (recipe.hull.sparks ? 1 : .65) * (reduced ? .5 : 1);
    const sparkSeed = hash32(p.projectileId ?? p.ownerId, p.targetId, p.tick ?? this.state?.tick);
    const reach = Math.min(response.damage.reachMax, response.damage.reach + amount / response.damage.hpPerReach)
      * (reduced ? .65 : 1);
    if (!volume && !contact?.sparksPictured) {
      reflectAxis(ax, az, nx, nz, reflected);
      const angle = Math.atan2(reflected.z, reflected.x);
      this._impactParticleCone(fan.x, fan.z, angle, graze ? .42 : .85,
        (graze ? 10 : 18) * reach, (graze ? 32 : 55) * reach,
        sparkCount, sparkSeed, fan.y + .3, isIonStrike(profile));
      if (contact) contact.sparksPictured = true;
    }
    if (graze || (presented && recipe.hull.surface && this._weaponPresenter.heavyImpacts.supports(recipe.variant))) return;
    if (presented && !response.body) return;
    switch (profile.mode) {
      case 'proximity-burst': {
        // Flak is a proximity-fuzed volume event, not a surface incidence gouge. The profile had
        // declared this mode since PQ-023, but without a renderer branch it fell through to the
        // autocannon default below. Two crossed, pooled streaks make the compact ignition a piece of
        // directional structure instead of the shared circular flash card. Keep the light below
        // autocannon so dense point-defense fire does not wash the scene; the primary identity is
        // still the full-volume fragment spread and its longer outward release.
        const flakTangentX = -nz;
        const flakTangentZ = nx;
        this._spawnProjectileTrailStreak(surfaceX, y + 0.28, surfaceZ,
          profile.life * 0.68, 0.28 * scale, 3.4 * scale, 0.82 * flash,
          profile.coreColor, nx * 1.2, nz * 1.2, nx, nz);
        this._spawnProjectileTrailStreak(
          surfaceX + flakTangentX * 0.16 * scale, y + 0.25,
          surfaceZ + flakTangentZ * 0.16 * scale,
          profile.life * 0.58, 0.14 * scale, 2.2 * scale, 0.58 * flash,
          profile.accentColor, flakTangentX * 2.4, flakTangentZ * 2.4,
          flakTangentX, flakTangentZ);
        const fragmentStreaks = Math.max(6, Math.round(6 * burst));
        for (let k = 0; k < fragmentStreaks; k++) {
          const a = normalAngle + (k / fragmentStreaks) * Math.PI * 2
            + (k % 2 ? 0.10 : -0.06);
          const speed = (18 + (k % 3) * 6) * scale;
          this._spawnProjectileTrailStreak(
            surfaceX + Math.cos(a) * 0.22 * scale, y + 0.20,
            surfaceZ + Math.sin(a) * 0.22 * scale,
            profile.life * (1.05 + (k % 3) * 0.12),
            (0.12 + (k % 2) * 0.035) * scale,
            (3.0 + (k % 3) * 0.72) * scale,
            (k % 2 ? 0.66 : 0.78) * flash,
            k % 2 ? profile.accentColor : profile.coreColor,
            Math.cos(a) * speed, Math.sin(a) * speed,
            Math.cos(a), Math.sin(a));
        }
        this._impactParticleCone(surfaceX, surfaceZ, normalAngle, Math.PI * 2, 16, 48,
          Math.max(12, Math.round(profile.fragmentCount * burst * 0.8)) * (reduced ? .5 : 1),
          sparkSeed, Number.isFinite(pos.y) ? pos.y + .3 : .3);
        break;
      }
      case 'radial-shove': {
        // Impulse-mine / charge family: shock sheets and ribbons along the real signed shove,
        // never a spherical ring. Projectile-hit uses the inbound approach.
        const shoveReduced = resolveVfxAccessibilityProfile(
          this.state && this.state.settings,
        ).flashOpacityScale < 1;
        this._emitDirectionalShoveSheets(
          { x: surfaceX, y, z: surfaceZ },
          [{ dx: ax, dz: az, mag: 1 }],
          profile,
          shoveReduced,
          scale,
        );
        break;
      }
      default:
        this._spawnProjectileTrailStreak(pos.x, y + .2, pos.z, .09, .22 * scale, 1.4 * scale,
          .78 * flash, profile.coreColor, -nx * 3, -nz * 3, nx, nz);
    }
    const craft = live?.type === 'ship' || live?.type === 'drone' || live?.type === 'freighter';
    if (!presented && !(craft && hit.hasSplit)) this._emitContactLight(contact, pos, 'impact', {
      color: materialColor, peak: profile.lightPeak * scale * flash, distance: 110 * scale,
    }, playerContact ? contactPriority : undefined);
  },

  // A directional shock sheet and ribbon follow each signed shove.
  _emitDirectionalShoveSheets(origin, shoves, profile, reduced, sizeScale = 1) {
    if (!origin || !profile) return;
    const list = Array.isArray(shoves) ? shoves : [];
    const n = Math.min(list.length, IMPULSE_SHOVE_RENDER_CAP);
    const scale = Math.max(0.7, sizeScale);
    const life = (profile.life || 0.36) * (reduced ? 0.7 : 1);
    for (let i = 0; i < n; i++) {
      const row = list[i];
      let dx = Number(row && row.dx);
      let dz = Number(row && row.dz);
      const len = Math.hypot(dx, dz);
      if (!(len > 1e-6)) continue;
      dx /= len;
      dz /= len;
      const mag = Math.max(0, Number(row && row.mag) || 1);
      const angle = Math.atan2(dz, dx);
      const magReach = mag > 2 ? Math.min(mag * 0.01, 10) : 3.4;
      const reach = Math.min(16, (4.8 + magReach) * scale);
      this._spawnSprite(SPR_FLASH,
        origin.x + dx * 0.4 * scale, (origin.y || 0) + 0.22, origin.z + dz * 0.4 * scale,
        life, 0.55 * scale, (reduced ? 1.6 : 2.6) * scale, reduced ? 0.55 : 0.78, 0,
        profile.coreColor, dx * (reduced ? 6 : 14), dz * (reduced ? 6 : 14),
        3.15, angle);
      if (!reduced) {
        this._spawnSprite(SPR_FLASH,
          origin.x + dx * 0.18 * scale, (origin.y || 0) + 0.18, origin.z + dz * 0.18 * scale,
          life * 1.15, 0.9 * scale, 2.1 * scale, 0.4, 0,
          profile.accentColor, dx * 8, dz * 8, 2.8, angle);
      }
      this._spawnProjectileTrailStreak(
        origin.x, (origin.y || 0) + 0.2, origin.z,
        reduced ? 0.22 : life, (reduced ? 0.1 : 0.16) * scale,
        reduced ? Math.max(2.4, reach * 0.55) : reach,
        reduced ? 0.48 : 0.74, profile.accentColor,
        dx * (reduced ? 10 : 22), dz * (reduced ? 10 : 22), dx, dz);
    }
  },

  _impactParticleCone(x, z, base, spread, speedMin, speedMax, count, seed, y = 0.3, ion = false) {
    const pool = this._leanEffects;
    if (!pool || this._tableVfxCulled(x, z)) return;
    const local = this._toLocalXZ(x, z, this._spawnLocalXZ);
    spawnImpactSparks(pool, local.x, y, local.z, base, spread, speedMin, speedMax, count, seed,
      this._isReduced() ? 0.5 : 1, false, ion);
  },

  // The arc bonus is announced before routeDamage. It cannot establish a breach.
  _onWeakPointHit(p) {
    if (!this._scene || !Number.isFinite(p?.pos?.x) || !Number.isFinite(p.pos.z)) return;
    this._emitJuiceCue('combat.weakPoint', p, 2);
    const flash = resolveVfxAccessibilityProfile(this.state?.settings).flashOpacityScale;
    const y = Number.isFinite(p.pos.y) ? p.pos.y : (this._ent?.(p.targetId)?.pos?.y ?? 0);
    this._spawnSprite(SPR_FLASH, p.pos.x, y + .24, p.pos.z, .09, .55, 1.1, .62 * flash, 0,
      '#fff5dc', 0, 0, 1, 0);
  },
  };
}
