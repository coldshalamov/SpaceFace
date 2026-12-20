import { motionReducedFromSettings, resolveVfxAccessibilityProfile } from '../vfxAccessibility.js';
import {
  admitStructuralFxCue,
} from '../../presentation/cueArbitration.js';
import {
  deriveVfxAdmissionMetadata,
  isPlayerFacingVfxAdmission,
} from '../../presentation/vfxAdmissionPriority.js';
import {
  createProjectileBodies,
  ricochetSecondPath,
  stopProjectileBody,
} from './effectsCause.js';
import { resolveImpactPresentationProfile } from '../vfxProfiles.js';
import { impactMaterialForTarget } from '../../presentation/causalVfxGrammar.js';
import { impactForceScale, impactRadiusWU, impactSeverityForAmount } from './impactFeel.js';
import { recipeUsesSweptMuzzle, resolveWeaponRecipe } from '../weapons/index.js';
import { gunFamilyOf } from '../../data/gunFamilies.js';
import { weaponEffect } from '../../data/vfxProfiles.js';
import { weaponReceiptOwner } from '../../runtime/requiredWeaponOutcomes.js';
import { canRepresentCombatBeam } from '../../runtime/combatBeamFrames.js';
import { worldNowFor } from '../worldFrame.js';
import { hash32 } from '../../core/rng.js';
import { spawnImpactSparks } from './combatContactVfx.js';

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
  _impactOpts,
  hashVfxId,
  resolveRicochet,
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
    if (!origin && this.helpers.socketWorldPos && p.ownerId != null) {
      const sock = this.helpers.socketWorldPos(p.ownerId, 'SOCKET_Weapon_Front');
      if (sock) origin = sock;
    }
    if (!origin) return;
    let base = this._dirAngle(p.dir, p.ownerId);
    const owner = p.ownerGeneration != null ? weaponReceiptOwner(this.state, p) : this._ent(p.ownerId);
    // Off-axis muzzle scatter while tumbling — guns whip with the thrash.
    const scatter = owner && owner.presentation && owner.presentation.tumble
      ? Math.max(0, owner.presentation.tumble.muzzleScatter || 0)
      : 0;
    if (scatter > 0.05) {
      base += (Math.random() - 0.5) * scatter * 1.1;
    }
    const profile = this._muzzleProfile(p, owner);
    // The kit adds each gun family's own muzzle grammar (hose fizz vs thump blast), vfx/kit/powerFx.js.
    if (p.continuous !== true) this._ensurePowerFx()?.gunMuzzle(gunFamilyOf(p.weaponId), origin.x, origin.z, base, p.ownerId === (this.state && this.state.playerId));
    if (p.continuous === true && p.to && this._combatBeams) {
      if (ownsBeam) this._combatBeams.applyCombatFrame(committedBeams, this._t, this._packetBeamProfile);
      if (!ownsBeam || p.presentationCommitted === true) {
        const startsBefore = this._combatBeams.startCount;
        const accepted = this._combatBeams.upsert(p, this._t, profile);
        if (accepted && p.weaponId === 'wpn_incinerator_m' && p.thermalContact === 'material') {
          // Each ray has its own hot work face, but emits at a capped presentation cadence.
          const key = String(p.ownerId) + ':thermal-seat:' + p.beamKey;
          const now = Number.isFinite(worldNowFor(this.state)) ? worldNowFor(this.state) : this._t;
          if (now >= (this._beamDamageCueNext.get(key) ?? -Infinity)) {
            this._beamDamageCueNext.set(key, now + 0.09);
            const x = p.to.x, z = p.to.z, back = base + Math.PI;
            const dx = Math.cos(back), dz = Math.sin(back);
            const reduced = resolveVfxAccessibilityProfile(this.state?.settings).id !== 'full';
            const n = Math.floor(now * 60) + hashVfxId(p.beamKey);
            const variation = 0.5 + 0.5 * Math.sin(n * 2.399963);
            // Overlapping flame volumes, rolling dark exhaust, a coherent incandescent pool.
            // The beam shader carries the stable white-hot tip; never strobe a white flash at 11 Hz.
            this._spawnSprite(SPR_COMBUSTION, x, 0.30, z, 0.30, 1.35, 3.2 + variation * 1.3,
              reduced ? 0.26 : 0.8, 0, '#ff4510', dx * 5, dz * 5, 1.65, back);
            this._spawnSprite(SPR_PUFF, x + dx * 1.2, 0.15, z + dz * 1.2, 0.54, 1.1, 4.6,
              reduced ? 0.18 : 0.38, 0, '#49302b', dx * 7, dz * 7, 1.9, back);
            if (!reduced) {
              this._spawnSprite(SPR_COMBUSTION, x, 0.38, z, 0.18, 0.8, 2.0,
                0.76, 0, '#ffd68a', dx * 3, dz * 3, 1.2, back + variation * 0.6);
              const pool = this._leanEffects;
              if (pool && !this._tableVfxCulled(x, z)) {
                const local = this._toLocalXZ(x, z, this._spawnLocalXZ);
                for (let i = 0; i < 5; i++) {
                  const a = back + (i - 2) * 0.48 + (variation - 0.5) * 0.4;
                  const speed = 18 + 24 * (0.5 + 0.5 * Math.sin(n + i * 2.1));
                  pool.spawnEmber(local.x, 0.3, local.z, Math.cos(a) * speed, 12 + i * 4, Math.sin(a) * speed,
                    hash32(p.ownerId, p.beamKey, n, i));
                }
              }
              this._eventLight({ x, z }, 'impact', { color: '#ff381c', peak: 2.8, decay: 7, distance: 24, sizeMul: 1.25 });
            }
          }
        }
        if (!(ownsBeam && p.phase === 'begin')
            && (!accepted || this._combatBeams.startCount === startsBefore)) return;
        if (p.weaponId === 'wpn_incinerator_m') {
          this._spawnMuzzleBeam(origin, base, profile, this._burst || 1);
          return;
        }
      } else if (p.phase !== 'begin') return;
    }
    const burst = this._burst || 1;
    if (this._weaponPresenter && recipeUsesSweptMuzzle(resolveWeaponRecipe(p && p.weaponId, p))) {
      // Casings are owned by the presenter's fragment ejection for a recipe that declares them;
      // the legacy particle-pool loop here double-ejected every kinetic shot.
      // The presenter seats the flash on the hull's SOCKET_Weapon_Front pose, but the sim spawns
      // each round from its own mount socket (modelTruthShotOrigin by slotIndex). When the two
      // disagree, the flash must follow the round: seat it on the payload origin instead.
      let useLiveSocket = p.ownerGeneration == null || (owner && this.state.render?.meshes?.get(p.ownerId)
        ?.userData?.presentationOccupantGeneration === p.ownerGeneration);
      if (useLiveSocket && origin && p.ownerId != null && this.helpers?.socketWorldPos) {
        const sock = this.helpers.socketWorldPos(p.ownerId, 'SOCKET_Weapon_Front');
        if (sock && Math.hypot(sock.x - origin.x, sock.z - origin.z) > 1.0) useLiveSocket = false;
      }
      this._weaponPresenter.handleFire(p, origin, base, profile, useLiveSocket);
      this._emitBallisticMuzzleExhaust(origin, base, profile, burst);
      return;
    }
    switch (profile.lane) {
      case 'beam': this._spawnMuzzleBeam(origin, base, profile, burst); break;
      case 'energy': this._spawnMuzzleEnergy(origin, base, profile, burst); break;
      case 'explosive': this._spawnMuzzleExplosive(origin, base, profile, burst); break;
      default: this._spawnMuzzleBallistic(origin, base, profile, burst); break;
    }
  },

  _onBeamStop(p) {
    if (this._combatBeams) this._combatBeams.stop(p, this._t);
    if (p?.weaponId === 'wpn_incinerator_m' && p.beamKey != null) {
      this._beamDamageCueNext.delete(String(p.ownerId) + ':thermal-seat:' + p.beamKey);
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

  // Ballistic muzzle exhaust for the presenter-live path: a sharp bore-gas punch along
  // the shot axis plus dark propellant-carbon flecks. Recipes without bore gas return
  // immediately (their ignition is fully presenter-owned). No 3D casings: at top-down
  // distance the Mach tracer plus carbon read 100x better with zero mesh overhead.
  _emitBallisticMuzzleExhaust(origin, base, profile, burst) {
    const muzzle = weaponEffect(profile?.variant)?.muzzle;
    if (!muzzle) return;
    const sm = profile.sizeMul || 1;
    const cosBase = Math.cos(base);
    const sinBase = Math.sin(base);
    const mx = origin.x + cosBase * 1.2;
    const mz = origin.z + sinBase * 1.2;
    // Sharp bore-gas slit along the shot axis (additive glow, not a stacked card).
    this._spawnSprite(SPR_FLASH, mx, 0.2, mz, 0.08, 0.9 * sm, 2.4 * sm, 0.8, 0,
      (profile && profile.coreColor) || '#ffffff', cosBase * 6, sinBase * 6, 3.0, base);
    // One breath of bore smoke, then dark carbon flecks (normal-blended smoke bucket:
    // the only substrate that can render dark matter over the void).
    this._spawnSprite(SPR_PUFF, mx, 0.1, mz, 0.42 * sm, 0.8 * sm, 2.6 * sm, 0.32, 0,
      '#2a2320', cosBase * 9, sinBase * 9, 2.2, base);
    const flecks = Math.max(1, Math.min(3, Math.round(2 * (burst || 1))));
    for (let k = 0; k < flecks; k++) {
      const a = base + (k - (flecks - 1) * 0.5) * 0.4 + (Math.random() - 0.5) * 0.2;
      const sp = muzzle.gasSpeedWUS + Math.random() * 10;
      this._spawnSprite(SPR_PUFF, mx, 0.12, mz, 0.3 + Math.random() * 0.2,
        0.45 * sm, 1.3 * sm, 0.5, 0, '#14100d',
        Math.cos(a) * sp, Math.sin(a) * sp, 1.6, a);
    }
  },

  _spawnMuzzleBallistic(origin, base, profile, burst) {
    const sm = profile.sizeMul || 1;
    const col = profile.accentColor || '#ffcc88';
    const mx = origin.x + Math.cos(base) * 1.5, mz = origin.z + Math.sin(base) * 1.5;
    const rail = profile.family === 'rail';
    const siege = profile.variant === 'siege-lance';
    if (rail) {
      const length = (siege ? 8.5 : 5.4) * sm;
      this._spawnProjectileTrailStreak(mx, 0.28, mz, siege ? 0.10 : 0.075,
        (siege ? 0.38 : 0.27) * sm, length * 1.22, 0.96, '#f4fbff',
        Math.cos(base) * 24, Math.sin(base) * 24);
      for (const offset of [-0.24, 0.24]) {
        const a = base + offset;
        this._spawnProjectileTrailStreak(origin.x, 0.18, origin.z, 0.09,
          0.17 * sm, 2.8 * sm, 0.58, '#8ecfff', Math.cos(a) * 18, Math.sin(a) * 18);
      }
    } else {
      this._spawnProjectileTrailStreak(mx, 0.16, mz, 0.085 * sm, 0.22 * sm, 3.2 * sm,
        0.72, profile.coreColor || '#ffffff', Math.cos(base) * 20, Math.sin(base) * 20);
    }
    this._eventLight({ x: origin.x, z: origin.z }, 'muzzle', {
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
        0.18, 0.85, 0.08, this._c0, this._c1, 2.8, 0, 0);
    }
  },

  _spawnMuzzleEnergy(origin, base, profile, burst) {
    const sm = profile.sizeMul || 1;
    const col = profile.accentColor || '#39d0ff';
    const mx = origin.x + Math.cos(base) * 1.6, mz = origin.z + Math.sin(base) * 1.6;
    const emp = profile.family === 'emp';
    const thermal = profile.variant === 'thermal-bolt';
    const pulse = profile.variant === 'pulse-bolt';
    if (emp) {
      for (const offset of [-0.42, 0, 0.42]) {
        const a = base + offset;
        this._spawnProjectileTrailStreak(mx, 0.24, mz, 0.12, 0.19 * sm,
          (2.2 + Math.abs(offset) * 2) * sm, 0.72, offset === 0 ? '#f4ffff' : '#668cff',
          Math.cos(a) * 22, Math.sin(a) * 22);
      }
    } else if (thermal) {
      // A thermal lance ignites as a hot slit along the shot axis (same rule as pulse: the round
      // combustion card reads as a fireball bolted to the nose, not a directed burn).
      this._spawnSprite(SPR_FLASH, mx, 0.20, mz, 0.11, 0.85 * sm, 3.4 * sm,
        0.85, 0, '#ffd9a0', Math.cos(base) * 7, Math.sin(base) * 7, 3.4, base);
      this._spawnSprite(SPR_FLASH, mx, 0.20, mz, 0.07, 0.55 * sm, 2.1 * sm,
        0.62, 0, '#ff7a24', Math.cos(base) * 10, Math.sin(base) * 10, 3.0, base);
      for (const offset of [-0.22, 0, 0.22]) {
        const a = base + offset;
        this._spawnProjectileTrailStreak(mx, 0.18, mz, 0.16, 0.25 * sm,
          (2.1 + (offset === 0 ? 1.4 : 0)) * sm, 0.62, col,
          Math.cos(a) * 16, Math.sin(a) * 16);
      }
    } else if (pulse) {
      // Directional cyan ignition on the barrel: SPR_FLASH with aspect+roll is a slit along the
      // shot axis, not the circular flash card. Do not reuse the orange combustion sprite.
      const pulseCore = profile.coreColor || '#34cfff';
      this._spawnSprite(SPR_FLASH, mx, 0.22, mz, 0.09,
        1.15 * sm, 2.8 * sm, 0.95, 0, pulseCore,
        Math.cos(base) * 8, Math.sin(base) * 8, 3.4, base);
      // White-hot core riding inside the saturated cyan sheath: two streaks, one bolt.
      this._spawnProjectileTrailStreak(mx, 0.22, mz, 0.09 * sm,
        0.15 * sm, 3.2 * sm, 0.95, '#ffffff',
        Math.cos(base) * 22, Math.sin(base) * 22);
      this._spawnProjectileTrailStreak(mx, 0.22, mz, 0.10 * sm,
        0.32 * sm, 5.2 * sm, 0.88, pulseCore,
        Math.cos(base) * 22, Math.sin(base) * 22);
    } else {
      this._spawnProjectileTrailStreak(mx, 0.20, mz, 0.095, 0.24 * sm, 4.8 * sm,
        0.78, profile.coreColor || '#e8f8ff', Math.cos(base) * 25, Math.sin(base) * 25);
    }
    this._eventLight({ x: origin.x, z: origin.z }, 'muzzle', {
      severity: emp ? 'emp' : (thermal ? 'thermal' : (pulse ? 'pulse' : undefined)),
      color: profile.lightColor || col,
      sizeMul: sm,
    });
  },

  _spawnMuzzleExplosive(origin, base, profile, burst) {
    const sm = profile.sizeMul || 1;
    const col = profile.accentColor || '#ff8844';
    const mx = origin.x + Math.cos(base) * 1.4, mz = origin.z + Math.sin(base) * 1.4;
    const torpedo = profile.variant === 'torpedo';
    this._spawnProjectileTrailStreak(origin.x, 0.15, origin.z, torpedo ? 0.16 : 0.12,
      (torpedo ? 0.34 : 0.25) * sm, (torpedo ? 5.2 : 3.8) * sm, 0.76,
      profile.coreColor || '#fff0d0', -Math.cos(base) * 13, -Math.sin(base) * 13);
    this._spawnSprite(SPR_COMBUSTION, mx, 0.14, mz, torpedo ? 0.20 : 0.14,
      (torpedo ? 0.9 : 0.65) * sm, (torpedo ? 1.8 : 1.3) * sm, 0.58, 0,
      '#ff7a24', -Math.cos(base) * 3, -Math.sin(base) * 3, 2.2, base + Math.PI);
    this._spawnSprite(SPR_PUFF, origin.x - Math.cos(base) * 0.9, 0, origin.z - Math.sin(base) * 0.9,
      0.38 * sm, 1.15 * sm, 3.6 * sm, 0.24, 0.0, '#3a312d',
      -Math.cos(base) * 8, -Math.sin(base) * 8, 2.6, base + Math.PI);
    this._eventLight({ x: origin.x, z: origin.z }, 'muzzle', {
      severity: torpedo ? 'torpedo' : 'explosive',
      color: profile.lightColor || col,
      sizeMul: sm,
    });
  },

  _spawnMuzzleBeam(origin, base, profile, burst) {
    const sm = profile.sizeMul || 1;
    const col = profile.accentColor || '#66ccff';
    const mx = origin.x + Math.cos(base) * 2.0, mz = origin.z + Math.sin(base) * 2.0;
    const continuous = profile.family === 'beam';
    this._spawnProjectileTrailStreak(mx, 0.24, mz, 0.09 * sm,
      0.22 * sm, 5.4 * sm, 0.88, profile.coreColor || '#d8f0ff',
      Math.cos(base) * 18, Math.sin(base) * 18);
    this._eventLight({ x: mx, z: mz }, 'beam', {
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

  // resolve a heading angle from a payload `dir` that may be a number (radians), a {x,z} vector, or
  // absent (fall back to the owner entity's rotation, else +X).
  _dirAngle(dir, ownerId) {
    if (typeof dir === 'number') return dir;
    if (dir && typeof dir.x === 'number' && typeof dir.z === 'number') return Math.atan2(dir.z, dir.x);
    const e = this._ent(ownerId);
    return e ? e.rot : 0;
  },

  _onProjectileHit(p) {
    if (p && p.projectileId != null) {
      if (!this._projectileBodies) this._projectileBodies = createProjectileBodies();
      stopProjectileBody(this._projectileBodies, p.projectileId);
    }
    if (!this._scene) return;
    const pos = this._posFrom(p, p.targetId);
    if (!pos) return;
    if (this.state && admitStructuralFxCue('projectile:hit', p, this.state)) {
      this._onArcadeBankShot(p, 'projectile:hit');
    }
    const live = this._ent(p.targetId);
    const tgt = p.targetGeneration == null || p.targetGeneration === live?.occupantGeneration ? live : null;
    const surface = p.impactTarget || tgt;
    const fid = surface?.factionId || null;
    const hitShield = surface?.shield > 0;
    const profile = resolveImpactPresentationProfile(p && p.weaponId, p);
    const scale = profile.scale || 1;
    const recipe = resolveWeaponRecipe(p && p.weaponId, p);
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
        && contact.boltX === pos.x && contact.boltZ === pos.z) return;
      contact.boltSlot = p.bolt.slot;
      contact.boltGeneration = p.bolt.generation;
      contact.boltX = pos.x;
      contact.boltZ = pos.z;
    }
    const effect = weaponEffect(recipe.variant);
    const response = effect.contact;
    const sparkEnergy = Math.max(0, p.damage ?? p.amount ?? response.damage.fallbackHP);
    const damageReach = response.damage.reach + sparkEnergy / response.damage.hpPerReach;
    const struck = response.receiver === (hitShield ? 'shield' : 'hull')
      && this._emitContactStrokes(pos, p, effect, scale, Math.min(response.damage.reachMax, damageReach));
    // Shield hits ripple and pass; only bare hull keeps the wound — and the wound names the weapon.
    if (!hitShield && tgt && tgt.pos) {
      const approach0 = p && (p.approach || p.dir) || null;
      let wax = approach0 && Number(approach0.x) || 0;
      let waz = approach0 && Number(approach0.z) || 0;
      const wl = Math.hypot(wax, waz) || 1;
      this._noteWeaponHitScar(pos, tgt, wax / wl, waz / wl, profile);
    }
    let presenterHit = null;
    // The bounce is resolved after the worker snapshots this contact, so it cannot ride the
    // snapshot: its receipt waited on this presenter (see _noteProjectileBounce) and is carried
    // onto the committed contact here. The bounce fan is the contact's one flash — drawn at this
    // presented surface instead of the hit fan beside it.
    const bounce = this._takeProjectileBounce(p);
    if (bounce) {
      p.bounced = bounce;
      bounce.x = pos.x;
      bounce.z = pos.z;
      if (p.weaponId != null) bounce.weaponId = p.weaponId;
    }
    if (this._weaponPresenter) {
      presenterHit = bounce
        ? this._weaponPresenter.handleBounce(bounce)
        : this._weaponPresenter.handleHit(p, hitShield);
    }
    {
      // Each family hits the way it plays: hose pin-pricks, thump wallop (vfx/kit/powerFx.js).
      const n0 = p && (p.normal || p.approach || p.dir);
      let knx = n0 && Number(n0.x) || 0; let knz = n0 && Number(n0.z) || 0;
      if (n0 && !p.normal) { knx = -knx; knz = -knz; }
      if (!knx && !knz) knx = 1;
      this._ensurePowerFx()?.gunImpact(gunFamilyOf(p && p.weaponId), pos.x, pos.z, knx, knz, hitShield, response.heavy, p && p.targetId, p && p.weaponId);
    }
    const approach = p && (p.approach || p.dir) || null;
    let ax = approach && Number(approach.x) || 0;
    let az = approach && Number(approach.z) || 0;
    const approachLen = Math.hypot(ax, az) || 1;
    ax /= approachLen;
    az /= approachLen;
    let nx = p && p.normal && Number(p.normal.x);
    let nz = p && p.normal && Number(p.normal.z);
    if (!Number.isFinite(nx) || !Number.isFinite(nz) || Math.hypot(nx, nz) < 1e-6) {
      nx = -ax || 1;
      nz = -az;
    }
    const normalLength = Math.hypot(nx, nz) || 1;
    nx /= normalLength;
    nz /= normalLength;
    const normalAngle = Math.atan2(nz, nx);
    // Contact geometry lies exactly on the gameplay collider. Depth-tested streaks centered there
    // lost half (or all) of their area inside the target hull at the chase camera. Bias release
    // residue a fraction of a world unit along the outward normal while keeping the gouge attached.
    const surfaceX = pos.x + nx * 0.42 * scale;
    const surfaceZ = pos.z + nz * 0.42 * scale;
    const reducedSparks = this._isReduced();
    const sparkCount = (response.damage.sparks + sparkEnergy / response.damage.hpPerSpark) * (recipe.hull.sparks ? 1 : 0.65) * (reducedSparks ? 0.5 : 1);
    const sparkSeed = hash32(p.projectileId ?? p.ownerId, p.targetId, p.tick ?? this.state?.tick);
    // Bare hull/armor throws the pooled hot-spark fan; an intact shield is a field — the shield
    // presenter owns its contact and no hull sparks spray off it.
    if (!hitShield) {
      if (contact) contact.sparksPictured = true;
      if (!this._emitRicochetIfGrazing(pos, p, recipe, scale, hitShield, sparkCount, sparkSeed)) {
        const reach = Math.min(response.damage.reachMax, damageReach * (recipe.hull.sparkScale || 1))
          * (reducedSparks ? 0.65 : 1);
        this._impactParticleCone(surfaceX, surfaceZ, normalAngle, 1.05, 18 * reach, 60 * reach,
          sparkCount, sparkSeed, Number.isFinite(pos.y) ? pos.y + 0.3 : 0.3);
      }
    }
    if (presenterHit && !response.body) return;
    const materialColor = hitShield ? this._shieldColor(fid) : profile.accentColor;
    const burst = this._burst || 1;

    // HIT-FEEL-1 — the surface answers as the material it is. The family branches below make a
    // pulse bolt, rail spike or missile read as that weapon; this composed contact makes the SAME
    // point fail as armor plate, pressed hull, rock, ice or ceramic. It is routed through the one
    // contact receipt, so the later combat:damage handler contributes heat/residue rather than a
    // second structural burst. Shield is a field and never throws solid ejecta.
    if (!hitShield && (contact == null || contact.damagePictured !== true)) {
      const armorNow = surface && (Number(surface.armor) || Number(surface.armorHp) || 0);
      const layer = armorNow > 0 ? 'armor' : 'hull';
      const materialId = impactMaterialForTarget(surface, layer);
      const amount = Number.isFinite(p && p.damage)
        ? p.damage
        : (Number.isFinite(p && p.amount) ? p.amount : 18);
      const force = impactForceScale(amount, profile);
      _impactOpts.vx = ax;
      _impactOpts.vy = 0;
      _impactOpts.vz = az;
      _impactOpts.serial = hashVfxId(String(p && p.ownerId) + ':m:' + String(p && p.targetId));
      _impactOpts.targetId = p && p.targetId != null ? p.targetId : null;
      _impactOpts.eventClass = undefined;
      _impactOpts.priority = Math.max(effect.importance + force * 0.18, contactPriority);
      _impactOpts.hero = false;
      this._impactPartialAdmission = playerContact;
      const materialPictured = this._composeImpact(
        surfaceX, 0.2, surfaceZ, nx, 0, nz, true,
        impactSeverityForAmount(amount, profile),
        materialId,
        impactRadiusWU(surface?.radius || 6, amount, profile),
        _impactOpts,
      );
      this._impactPartialAdmission = false;
      if (materialPictured && contact) contact.damagePictured = true;
    }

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
        this._spawnProjectileTrailStreak(surfaceX, 0.28, surfaceZ,
          profile.life * 0.68, 0.28 * scale, 3.4 * scale, 0.82,
          profile.coreColor, nx * 1.2, nz * 1.2, nx, nz);
        this._spawnProjectileTrailStreak(
          surfaceX + flakTangentX * 0.16 * scale, 0.25,
          surfaceZ + flakTangentZ * 0.16 * scale,
          profile.life * 0.58, 0.14 * scale, 2.2 * scale, 0.58,
          profile.accentColor, flakTangentX * 2.4, flakTangentZ * 2.4,
          flakTangentX, flakTangentZ);
        const fragmentStreaks = Math.max(6, Math.round(6 * burst));
        for (let k = 0; k < fragmentStreaks; k++) {
          const a = normalAngle + (k / fragmentStreaks) * Math.PI * 2
            + (k % 2 ? 0.10 : -0.06);
          const speed = (18 + (k % 3) * 6) * scale;
          this._spawnProjectileTrailStreak(
            surfaceX + Math.cos(a) * 0.22 * scale, 0.20,
            surfaceZ + Math.sin(a) * 0.22 * scale,
            profile.life * (1.05 + (k % 3) * 0.12),
            (0.12 + (k % 2) * 0.035) * scale,
            (3.0 + (k % 3) * 0.72) * scale,
            k % 2 ? 0.66 : 0.78,
            k % 2 ? profile.accentColor : profile.coreColor,
            Math.cos(a) * speed, Math.sin(a) * speed,
            Math.cos(a), Math.sin(a));
        }
        break;
      }
      case 'penetration-streak': {
        // Rail contact leaves a narrow axial cut fixed at the contact while a much smaller exit fan
        // departs along the surface normal. The cooler ionized scar survives the launch-white core,
        // so release frames retain a family-specific line rather than collapsing to a few points.
        // This branch must run on the presenter-live path (the rail recipe has a contact body) so the
        // axial family is not replaced by a generic spark cone.
        const railReduced = resolveVfxAccessibilityProfile(
          this.state && this.state.settings,
        ).flashOpacityScale < 1;
        this._spawnProjectileTrailStreak(surfaceX, 0.3, surfaceZ,
          profile.life * (railReduced ? 1.2 : 1.75), (railReduced ? 0.22 : 0.32) * scale,
          (railReduced ? 8.5 : 13.5) * scale, railReduced ? 0.72 : 1.0, profile.coreColor,
          0, 0, ax, az);
        this._spawnProjectileTrailStreak(surfaceX - ax * 0.55 * scale, 0.2, surfaceZ - az * 0.55 * scale,
          profile.life * (railReduced ? 1.5 : 2.35), (railReduced ? 0.12 : 0.18) * scale,
          (railReduced ? 5.4 : 8.8) * scale, railReduced ? 0.48 : 0.64, materialColor,
          nx * (railReduced ? 1.1 : 1.8), nz * (railReduced ? 1.1 : 1.8), ax, az);
        if (!railReduced) {
          this._spawnProjectileTrailStreak(surfaceX, 0.2, surfaceZ,
            profile.life * 2.05, 0.28 * scale, 5.2 * scale, 0.58, '#6cbfe8',
            nx * 6, nz * 6, nx, nz);
        }
        break;
      }
      case 'thermal-splash': {
        // Plasma becomes a lopsided attached thermal body, then peels into a few broad tongues.
        // Two overlapping sheared volumes keep the contact visible at the gameplay camera without
        // turning it into the missile family's three-lobed combustion burst or a generic flash.
        this._spawnSprite(SPR_COMBUSTION, surfaceX, 0.22, surfaceZ, profile.life * 1.08,
          1.35 * scale, 4.6 * scale, 0.92, 0, profile.accentColor,
          nx * 2.4, nz * 2.4, 1.5, normalAngle);
        const tx = -nz;
        const tz = nx;
        this._spawnSprite(SPR_COMBUSTION,
          surfaceX + tx * 0.55 * scale, 0.20, surfaceZ + tz * 0.55 * scale,
          profile.life * 0.9, 0.9 * scale, 3.2 * scale, 0.62, 0, '#ffb04c',
          nx * 1.8 + tx * 1.2, nz * 1.8 + tz * 1.2, 1.15, normalAngle - 0.45);
        this._spawnProjectileTrailStreak(surfaceX, 0.24, surfaceZ, 0.18 * scale,
          0.38 * scale, 4.2 * scale, 0.90, profile.coreColor, 0, 0, nx, nz);
        const tendrils = Math.max(3, Math.round(3 * burst));
        for (let k = 0; k < tendrils; k++) {
          const a = normalAngle + (k - (tendrils - 1) * 0.5) * 0.30 + (Math.random() - 0.5) * 0.12;
          this._spawnProjectileTrailStreak(surfaceX, 0.16, surfaceZ, 0.32 + Math.random() * 0.14,
            0.30 * scale, (2.7 + Math.random() * 2.0) * scale, 0.64, profile.accentColor,
            Math.cos(a) * (9 + Math.random() * 10), Math.sin(a) * (9 + Math.random() * 10));
        }
        // Normal-blended cooling plasma remains attached after the additive tongues peel away.
        this._spawnSprite(SPR_PUFF,
          surfaceX - ax * 0.45 * scale, 0.08, surfaceZ - az * 0.45 * scale,
          profile.life * 1.45, 1.0 * scale, 5.4 * scale, 0.34, 0,
          '#8a341e', nx * 1.8, nz * 1.8, 2.35, normalAngle + 0.22);
        break;
      }
      case 'combustion-burst': {
        // Missile contact is a clustered, asymmetric ignition volume followed by casing debris.
        // It never reuses the orange line starburst or an expanding ring.
        for (let k = -1; k <= 1; k++) {
          const ignitionAngle = normalAngle + k * 0.48;
          const offset = Math.abs(k) * 0.8 * scale;
          this._spawnSprite(SPR_COMBUSTION,
            surfaceX + Math.cos(ignitionAngle) * offset, 0.2,
            surfaceZ + Math.sin(ignitionAngle) * offset,
            (0.24 + Math.abs(k) * 0.08) * scale,
            (k === 0 ? 1.5 : 1.0) * scale, (k === 0 ? 4.4 : 3.0) * scale,
            k === 0 ? 0.94 : 0.68, 0,
            k === 0 ? profile.coreColor : profile.accentColor,
            Math.cos(ignitionAngle) * 4, Math.sin(ignitionAngle) * 4,
            k === 0 ? 1.6 : 2.2, ignitionAngle);
        }
        this._spawnSprite(SPR_PUFF, surfaceX - ax * 1.3, 0, surfaceZ - az * 1.3,
          profile.life * 1.1, 2.0 * scale, 6.2 * scale, 0.42, 0, '#554038',
          -ax * 7, -az * 7, 2.4, Math.atan2(-az, -ax));
        const missileTangentX = -nz;
        const missileTangentZ = nx;
        this._spawnSprite(SPR_PUFF,
          surfaceX + missileTangentX * 0.75 * scale, 0.04,
          surfaceZ + missileTangentZ * 0.75 * scale,
          profile.life * 1.45, 1.45 * scale, 5.3 * scale, 0.34, 0, '#5f463c',
          -ax * 4 + missileTangentX * 2.2, -az * 4 + missileTangentZ * 2.2,
          2.75, Math.atan2(-az, -ax) - 0.32);
        break;
      }
      case 'disruption-arcs': {
        // EMP contact forks along the surface in several short, high-frequency branches.
        for (const offset of [-0.78, -0.28, 0.34, 0.82]) {
          const a = normalAngle + offset;
          this._spawnProjectileTrailStreak(pos.x, 0.28, pos.z, profile.life * (0.72 + Math.abs(offset) * 0.25),
            0.10 * scale, (2.6 + Math.abs(offset) * 2.2) * scale, 0.78,
            offset < 0 ? profile.coreColor : materialColor, Math.cos(a) * 20, Math.sin(a) * 20);
        }
        break;
      }
      case 'sustained-contact': {
        this._spawnProjectileTrailStreak(surfaceX, 0.26, surfaceZ,
          profile.life * 2.0, 0.34 * scale, 5.4 * scale, 0.96, materialColor, 0, 0, nx, nz);
        const beamTangentX = -nz;
        const beamTangentZ = nx;
        for (let k = 0; k < 3; k++) {
          const side = k - 1;
          const scintillationAngle = normalAngle + side * 0.48;
          this._spawnProjectileTrailStreak(
            surfaceX + beamTangentX * side * 0.18 * scale, 0.24,
            surfaceZ + beamTangentZ * side * 0.18 * scale,
            0.15 + k * 0.02, 0.10 * scale, (2.1 + Math.abs(side) * 0.65) * scale,
            0.70, k === 1 ? profile.coreColor : materialColor,
            Math.cos(scintillationAngle) * (8 + Math.abs(side) * 5),
            Math.sin(scintillationAngle) * (8 + Math.abs(side) * 5));
        }
        break;
      }
      case 'ion-sting': {
        // Pulse contact: a cyan slit along the inbound path plus a short surface sting.
        // Identity is the ion scar, not plasma's orange thermal splash and not a circular flash.
        this._spawnSprite(SPR_FLASH, surfaceX, 0.24, surfaceZ, 0.07,
          0.9 * scale, 2.2 * scale, 0.88, 0, profile.coreColor,
          0, 0, 3.0, Math.atan2(az, ax));
        this._spawnProjectileTrailStreak(surfaceX, 0.26, surfaceZ,
          profile.life * 2.2, 0.36 * scale, 5.8 * scale, 0.94, profile.coreColor, 0, 0, ax, az);
        this._spawnProjectileTrailStreak(surfaceX, 0.22, surfaceZ,
          profile.life * 1.6, 0.18 * scale, 3.4 * scale, 0.72, materialColor,
          nx * 4, nz * 4, nx, nz);
        const stingTangentX = -nz;
        const stingTangentZ = nx;
        this._spawnProjectileTrailStreak(
          surfaceX + stingTangentX * 0.12 * scale, 0.20,
          surfaceZ + stingTangentZ * 0.12 * scale,
          profile.life * 1.2, 0.12 * scale, 2.4 * scale, 0.58, profile.accentColor,
          stingTangentX * 8, stingTangentZ * 8, stingTangentX, stingTangentZ);
        break;
      }
      case 'concussive-slam': {
        // impact_concussion port (VFX NEXT recipe, signed-direction branch — a slug knows its
        // approach; the axis-only branch lives in _onCollisionConsequence). The family's identity
        // is a compressed flash that COLLAPSES while the shock front expands beneath it — two
        // things growing at once reads as one soft blob. Ported onto the live pools: no vfxnext
        // code ships. Sizes carry the lab calibration (event radius 3 wu at the 110 wu band).
        const slamScale = 3 * scale;
        const reflectAngle = Math.atan2(-az, -ax); // spall opens back toward the shooter
        const slamReduced = resolveVfxAccessibilityProfile(
          this.state && this.state.settings,
        ).flashOpacityScale < 1;
        // 1 — compressed impact flash: size0 > size1 so it collapses as the front expands.
        this._spawnSprite(SPR_FLASH, surfaceX, 0.20, surfaceZ, 0.08,
          2.2 * slamScale, 0.9 * slamScale, 0.65, 0, '#ffe8c8', 0, 0, 1, normalAngle);
        // 2 — leading shock front oriented across the force path and bowed forward along it (the
        // recipe's DOME): opposed bars elongated on the contact normal, centres pushed a touch
        // along the approach. SPR_FLASH carries aspect+roll, so the front is structure, not a card.
        for (const side of [-1, 1]) {
          this._spawnSprite(SPR_FLASH,
            surfaceX + nx * side * 0.3 * slamScale + ax * 0.22 * slamScale, 0.18,
            surfaceZ + nz * side * 0.3 * slamScale + az * 0.22 * slamScale,
            slamReduced ? 0.18 : 0.22, 0.5 * slamScale, (slamReduced ? 1.4 : 1.8) * slamScale,
            slamReduced ? 0.36 : 0.46, 0,
            '#ffe8c8', 0, 0, 3.2, normalAngle);
        }
        // 3 — trailing pressure wash: genuinely slower and dimmer than the lead front. Two fronts
        // at different speeds is what turns "a ring" into "a shock".
        if (!slamReduced) {
          for (const side of [-1, 1]) {
            this._spawnSprite(SPR_FLASH,
              surfaceX + nx * side * 0.24 * slamScale + ax * 0.13 * slamScale, 0.16,
              surfaceZ + nz * side * 0.24 * slamScale + az * 0.13 * slamScale,
              0.30, 0.75 * slamScale, 1.4 * slamScale, 0.24, 0,
              profile.accentColor, 0, 0, 3.0, normalAngle);
          }
        }
        // 4 — the largest fragments leave short trails back along the approach.
        const debrisCount = slamReduced ? 2 : 4;
        for (let k = 0; k < debrisCount; k++) {
          const a = slamReduced
            ? reflectAngle + (k - (debrisCount - 1) * 0.5) * 0.38
            : reflectAngle + (k - 1.5) * 0.38 + (Math.random() - 0.5) * 0.2;
          this._spawnProjectileTrailStreak(surfaceX, 0.2, surfaceZ,
            slamReduced ? 0.32 : 0.5 + Math.random() * 0.3, 0.16 * scale,
            (slamReduced ? 1.6 : 2.2 + k * 0.5) * scale, slamReduced ? 0.5 : 0.7,
            k % 2 ? '#ffd9a8' : profile.accentColor,
            Math.cos(a) * (slamReduced ? 12 : 20 + k * 6) * scale,
            Math.sin(a) * (slamReduced ? 12 : 20 + k * 6) * scale,
            Math.cos(a), Math.sin(a));
        }
        // 5 — surface dust: slow, warm, and still saying "something hit here" after the light dies.
        if (!slamReduced) {
          for (let k = 0; k < 3; k++) {
            const a = reflectAngle + (Math.random() - 0.5) * 1.4;
            this._spawnSprite(SPR_PUFF,
              surfaceX + Math.cos(a) * 0.3 * slamScale, 0.06,
              surfaceZ + Math.sin(a) * 0.3 * slamScale,
              1.3 + Math.random() * 1.1, 0.5 * slamScale, 2.0 * slamScale, 0.4, 0,
              '#8a6a52', Math.cos(a) * 4, Math.sin(a) * 4, 2.0, a);
          }
        }
        break;
      }
      case 'radial-shove': {
        // Impulse-mine / charge family: shock sheets and ribbons along the real signed shove,
        // never a spherical ring. Projectile-hit uses the inbound approach.
        const shoveReduced = resolveVfxAccessibilityProfile(
          this.state && this.state.settings,
        ).flashOpacityScale < 1;
        this._emitDirectionalShoveSheets(
          { x: surfaceX, z: surfaceZ },
          [{ dx: ax, dz: az, mag: 1 }],
          profile,
          shoveReduced,
          scale,
        );
        break;
      }
      default: {
        // An attached incidence gouge, unless the recipe's own strokes already cut one.
        if (struck) break;
        this._spawnProjectileTrailStreak(surfaceX, 0.2, surfaceZ,
          0.35, 0.30 * scale, 4.2 * scale, 0.96, profile.coreColor, 0, 0, ax, az);
        break;
      }
    }

    // Shield material bends a pair of streaks along the surface; it never adds a full impact ring.
    if (hitShield) {
      const tx = -nz;
      const tz = nx;
      this._spawnProjectileTrailStreak(pos.x, 0.18, pos.z, 0.18, 0.21 * scale, 3.4 * scale,
        0.48, materialColor, 0, 0, tx, tz);
      this._spawnProjectileTrailStreak(pos.x, 0.18, pos.z, 0.18, 0.19 * scale, 2.7 * scale,
        0.38, materialColor, 0, 0, -tx, -tz);
    }
    // The contact receipt resolved above owns the light too: `combat:damage` for the same
    // attacker/target/tick shares this record and will not light a second contact.
    this._emitContactLight(
      contact,
      { x: pos.x, z: pos.z },
      hitShield ? 'shield' : 'impact',
      {
        color: materialColor,
        peak: profile.lightPeak * scale,
        distance: 110 * scale,
      },
      playerContact ? contactPriority : undefined,
    );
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
        origin.x + dx * 0.4 * scale, 0.22, origin.z + dz * 0.4 * scale,
        life, 0.55 * scale, (reduced ? 1.6 : 2.6) * scale, reduced ? 0.55 : 0.78, 0,
        profile.coreColor, dx * (reduced ? 6 : 14), dz * (reduced ? 6 : 14),
        3.15, angle);
      if (!reduced) {
        this._spawnSprite(SPR_FLASH,
          origin.x + dx * 0.18 * scale, 0.18, origin.z + dz * 0.18 * scale,
          life * 1.15, 0.9 * scale, 2.1 * scale, 0.4, 0,
          profile.accentColor, dx * 8, dz * 8, 2.8, angle);
      }
      this._spawnProjectileTrailStreak(
        origin.x, 0.2, origin.z,
        reduced ? 0.22 : life, (reduced ? 0.1 : 0.16) * scale,
        reduced ? Math.max(2.4, reach * 0.55) : reach,
        reduced ? 0.48 : 0.74, profile.accentColor,
        dx * (reduced ? 10 : 22), dz * (reduced ? 10 : 22), dx, dz);
    }
  },

  // The recipe's ordered contact strokes: a cut along the flight line, plate kicked back off the
  // surface, shards shed down the line of travel. Presentation only; nothing here collides,
  // simulates, or lives past ~0.5 s. Returns whether a cut was drawn.
  _emitContactStrokes(pos, p, effect, scale, reach) {
    const strokes = effect.contact.strokes;
    if (!strokes.length) return false;
    const approach = p.approach || p.dir || null;
    let ax = approach && Number(approach.x) || 0;
    let az = approach && Number(approach.z) || 0;
    let nx = p.normal && Number(p.normal.x) || 0;
    let nz = p.normal && Number(p.normal.z) || 0;
    const nLen = Math.hypot(nx, nz);
    if (nLen > 1e-6) { nx /= nLen; nz /= nLen; }
    const aLen = Math.hypot(ax, az);
    if (aLen > 1e-6) { ax /= aLen; az /= aLen; }
    else if (nLen > 1e-6) { ax = -nx; az = -nz; }
    else { ax = 1; az = 0; }
    if (!(nLen > 1e-6)) { nx = -ax; nz = -az; }
    const reduced = this._isReduced();
    const settings = this.state?.settings;
    const motion = motionReducedFromSettings(settings) ? effect.reduced.motion : 1;
    const flash = resolveVfxAccessibilityProfile(settings).id.includes('flash') ? effect.reduced.flash : 1;
    let cut = false;
    for (const stroke of strokes) {
      const count = reduced ? stroke.reducedCount : stroke.count;
      if (stroke.path === 'spall') {
        for (let k = 0; k < count; k++) {
          // Bias along the impact vector with a bounded scatter — shards deflect, not disperse.
          const spread = (k - (count - 1) / 2) * stroke.fanRad + (Math.random() - 0.5) * 0.22;
          const ca = Math.cos(spread), sa = Math.sin(spread);
          const dx = ax * ca - az * sa;
          const dz = ax * sa + az * ca;
          const speed = (stroke.speedWUS + Math.random() * stroke.speedJitterWUS) * scale;
          this._spawnProjectileTrailStreak(
            pos.x, stroke.yWU, pos.z,
            reduced ? stroke.reducedLifeS : stroke.lifeS + Math.random() * stroke.lifeJitterS,
            stroke.widthWU * scale, stroke.lengthWU * scale, stroke.opacity,
            stroke.colors[k % stroke.colors.length],
            dx * speed, dz * speed, dx, dz,
          );
        }
        continue;
      }
      if (!count) continue;
      // Seated just off the collider so the plate does not hide half the stroke; length follows damage.
      const along = stroke.path === 'approach';
      const speed = stroke.speedWUS * scale * motion;
      this._spawnProjectileTrailStreak(
        pos.x + nx * stroke.seatWU * scale, stroke.yWU, pos.z + nz * stroke.seatWU * scale,
        stroke.lifeS, stroke.widthWU * scale, stroke.lengthWU * scale * reach, stroke.opacity * flash,
        stroke.color, nx * speed, nz * speed, along ? ax : -nz, along ? az : nx,
      );
      if (along) cut = true;
    }
    return cut;
  },

  // Grazing kinetic skip: an acute-angle round glances off angled plate and carries on
  // as a directional spark burst plus a skipping tracer leader. Presentation-only — no sim
  // event, no new projectile, no ArcadeStructural bank burst (those stay combat-owned).
  // Explicit contact geometry only: a fallen-back normal always reads head-on anyway.
  _emitRicochetIfGrazing(pos, p, recipe, scale, hitShield, sparkCount, sparkSeed) {
    if (hitShield) return false;
    const graze = weaponEffect(recipe?.variant)?.contact.graze;
    if (!graze) return false;
    const approach = (p && (p.approach || p.dir)) || null;
    const normal = (p && p.normal) || null;
    if (!approach || !normal) return false;
    const ax = Number(approach.x);
    const az = Number(approach.z);
    const nx = Number(normal.x);
    const nz = Number(normal.z);
    if (!Number.isFinite(ax) || !Number.isFinite(az)
      || !Number.isFinite(nx) || !Number.isFinite(nz)) return false;
    if (!this._ricochetScratch) this._ricochetScratch = { rx: 0, rz: 0, graze: 0 };
    const skip = resolveRicochet(ax, az, nx, nz, this._ricochetScratch);
    if (!skip) return false;
    const reduced = this._isReduced();
    const nlen = Math.hypot(nx, nz) || 1;
    const sx = pos.x + (nx / nlen) * 0.42 * scale;
    const sz = pos.z + (nz / nlen) * 0.42 * scale;
    const reflectAngle = Math.atan2(skip.rz, skip.rx);
    const speedScale = (reduced ? 0.7 : 1) * graze.speedScale;
    const terminated = !(p?.bounced || p?.pierceThrough || p?.attackContinued);
    const second = ricochetSecondPath(skip.graze, terminated);
    this._impactParticleCone(sx, sz, reflectAngle, 0.42,
      55 * speedScale, 120 * speedScale,
      sparkCount, sparkSeed, Number.isFinite(pos.y) ? pos.y + 0.3 : 0.3);
    if (second && second.showOutgoing) {
      this._spawnProjectileTrailStreak(sx, 0.22, sz, 0.3, 0.14 * scale, 7.5 * scale, 0.85,
        '#fff6e8', skip.rx * 90 * speedScale, skip.rz * 90 * speedScale, skip.rx, skip.rz);
      if (!reduced) {
        this._spawnProjectileTrailStreak(sx, 0.18, sz, 0.24, 0.08 * scale, 4.5 * scale, 0.5,
          '#ffb36a', skip.rx * 70, skip.rz * 70, skip.rx, skip.rz);
      }
    }
    return true;
  },

  _impactParticleCone(x, z, base, spread, speedMin, speedMax, count, seed, y = 0.3) {
    const pool = this._leanEffects;
    if (!pool || this._tableVfxCulled(x, z)) return;
    const local = this._toLocalXZ(x, z, this._spawnLocalXZ);
    spawnImpactSparks(pool, local.x, y, local.z, base, spread, speedMin, speedMax, count, seed,
      this._isReduced() ? 0.5 : 1);
  },

  // A weak-point hit is a material event, not another generic damage bloom. The exposed hull opens
  // along the actual contact normal: oriented shard geometry sprays out of the breach while three
  // short pooled streaks describe the torn seam. The event is presentation-only; combat already
  // applied the multiplier and owns every gameplay value.
  _onWeakPointHit(p) {
    if (!this._scene || !p) return;
    const pos = this._posFrom(p, p.targetId);
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;

    const target = this._ent(p.targetId);
    let nx = p.normal && Number(p.normal.x);
    let nz = p.normal && Number(p.normal.z);
    if (!Number.isFinite(nx) || !Number.isFinite(nz) || Math.hypot(nx, nz) < 1e-6) {
      const center = target && target.pos;
      nx = center && Number.isFinite(center.x) ? pos.x - center.x : NaN;
      nz = center && Number.isFinite(center.z) ? pos.z - center.z : NaN;
    }
    if (!Number.isFinite(nx) || !Number.isFinite(nz) || Math.hypot(nx, nz) < 1e-6) {
      const rot = target && Number(target.rot);
      nx = Number.isFinite(rot) ? Math.cos(rot) : 1;
      nz = Number.isFinite(rot) ? Math.sin(rot) : 0;
    }
    const normalLength = Math.hypot(nx, nz) || 1;
    nx /= normalLength;
    nz /= normalLength;
    const tangentX = -nz;
    const tangentZ = nx;
    const normalAngle = Math.atan2(nz, nx);
    const mult = Number.isFinite(p.mult) ? Math.max(1, Math.min(2.4, p.mult)) : 1;
    const scale = 0.9 + (mult - 1) * 0.2;
    const settings = this.state && this.state.settings;
    const video = settings && settings.video;
    const a11y = resolveVfxAccessibilityProfile(settings);
    const reducedMotion = !!(video && video.motionReduce);
    const reducedFlash = a11y.flashOpacityScale < 1;
    const burst = this._burst || 1;

    this._emitJuiceCue('combat.weakPoint', p, 2);

    // IMPACTS: an exposed weak point is the clearest legitimate SIGNED normal in the game — the
    // breach faces outward by construction. Composed first so the recipe owns the timing; the
    // authored shard fan below remains as the weak-point's own signature on top of it.
    _impactOpts.vx = 0; _impactOpts.vy = 0; _impactOpts.vz = 0;
    _impactOpts.serial = hashVfxId('wp:' + String(p.targetId));
    _impactOpts.targetId = p.targetId ?? null;
    _impactOpts.eventClass = 'breach';
    _impactOpts.priority = 0.72;
    _impactOpts.hero = false;
    this._composeImpact(
      pos.x, 0.22, pos.z, nx, 0, nz, true,
      Math.max(0.3, Math.min(0.56, 0.3 + (mult - 1) * 0.18)),
      'hull', Math.max(1.4, ((target && target.radius) || 6) * 0.34), _impactOpts,
    );

    // Shards are instanced swept geometry, so the fan remains readable as metal even when the
    // camera catches the surface edge. Fixed offsets keep the receipt visually stable without
    // touching the deterministic simulation RNG.
    this._c0.set('#fff5dc');
    this._c1.set('#56636c');
    const shardCount = Math.max(8, Math.round(10 * burst));
    const half = (shardCount - 1) * 0.5 || 1;
    const fanHalfAngle = reducedMotion ? 0.28 : 0.48;
    for (let k = 0; k < shardCount; k++) {
      const fan = (k - half) / half;
      const angle = normalAngle + fan * fanHalfAngle;
      const speed = (24 + (k % 3) * 6) * scale * (reducedMotion ? 0.52 : 1);
      const life = (0.18 + (k % 3) * 0.035) * (reducedMotion ? 1.18 : 1);
      this._spawnParticle(
        pos.x + nx * 0.18 * scale,
        pos.z + nz * 0.18 * scale,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed,
        life,
        (reducedFlash ? 0.72 : 0.95) * scale,
        0.06,
        this._c0,
        this._c1,
        2.8,
        0.16,
        0,
        angle,
        reducedMotion ? 2.0 : 3.1,
      );
    }

    // A central outward tear, then two cooler cross-grain fragments. These are real pooled swept
    // streaks, not an expanding ring or a camera-facing glow card.
    const seamSpeed = reducedMotion ? 4.5 : 9;
    this._spawnProjectileTrailStreak(
      pos.x + nx * 0.24 * scale,
      0.24,
      pos.z + nz * 0.24 * scale,
      reducedMotion ? 0.24 : 0.18,
      0.15 * scale,
      (3.2 + (mult - 1) * 1.8) * scale,
      reducedFlash ? 0.54 : 0.9,
      '#d6e4eb',
      nx * seamSpeed,
      nz * seamSpeed,
      nx,
      nz,
    );
    this._spawnProjectileTrailStreak(
      pos.x + tangentX * 0.34 * scale,
      0.20,
      pos.z + tangentZ * 0.34 * scale,
      reducedMotion ? 0.21 : 0.16,
      0.085 * scale,
      2.35 * scale,
      reducedFlash ? 0.38 : 0.66,
      '#8298a5',
      tangentX * (reducedMotion ? 2.8 : 6.5),
      tangentZ * (reducedMotion ? 2.8 : 6.5),
      tangentX,
      tangentZ,
    );
    this._spawnProjectileTrailStreak(
      pos.x - tangentX * 0.28 * scale,
      0.18,
      pos.z - tangentZ * 0.28 * scale,
      reducedMotion ? 0.18 : 0.14,
      0.06 * scale,
      1.65 * scale,
      reducedFlash ? 0.28 : 0.48,
      '#52616b',
      -tangentX * (reducedMotion ? 1.8 : 4.2),
      -tangentZ * (reducedMotion ? 1.8 : 4.2),
      -tangentX,
      -tangentZ,
    );

    // The shared event-light pool supplies a brief hot reflection; accessibility scales or removes
    // it, while the directional geometry above remains the readable receipt.
    this._eventLight(pos, 'pickup', { sizeMul: scale });
  },

  };
}
