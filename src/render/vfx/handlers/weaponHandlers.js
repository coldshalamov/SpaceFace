// weaponHandlers vfx event handlers, moved out of vfx.js (STRUCT-SPLIT-VFX-HANDLERS-COMBAT).
// Zero behaviour change: bodies are the host methods verbatim with this. -> vfx.;
// vfx.js keeps one-line delegates; subscriptions dispatch through them.

import { sceneLightPool } from '../../nocturne/bridge.js';
import { BombDetonationVfx } from '../bombDetonationVfx.js';
import { CombatContactVfx, sampleCollisionMatter, spawnCollisionSparks } from '../combatContactVfx.js';
import { collisionEventClass } from '../effectsCause.js';
import { BreakawayHardware, breaksFitting } from '../breakawayHardware.js';
import { CRUSH_PRIORITY, crushColorCss, crushHue, crushPlan, isCrushMoment } from '../crushRead.js';
import { HIT_TONE_ARMOR, HIT_TONE_HULL, HIT_TONE_PLAYER, reflectAxis, seed01, seedSigned } from '../bodyHitRead.js';
import { MINE_STRIKE_PRIORITY, isMineStrikeMoment, isMineTurnMoment, mineStrikeColorCss, mineStrikeHue, mineStrikePlan, mineTurnPlan } from '../mineStrikeRead.js';
import { addShieldContact } from '../../weapons/shieldContacts.js';
import { collisionDisplayDeltaV, collisionImpactLight, collisionImpactMagnitude } from '../../combat/collisionImpactScale.js';
import { collisionThrowRead } from '../../combat/impactRead.js';
import { damageLayer, strikeAxes } from '../../feel.js';
import { deriveVfxAdmissionMetadata, isPlayerFacingVfxAdmission } from '../../../presentation/vfxAdmissionPriority.js';
import { drawnBody } from '../../frameView.js';
import { explosionPattern01, explosionPatternSigned } from '../../combat/phasedExplosions.js';
import { getLoadSession } from '../../../core/loadSession.js';
import { hash32 } from '../../../core/rng.js';
import { hullHitFlashBook } from '../../hullHitFlash.js';
import { impactMaterialForTarget } from '../../../presentation/causalVfxGrammar.js';
import { impactRadiusWU, impactSeverityForAmount } from '../impactFeel.js';
import { isIonStrike } from '../weaponImpactVfx.js';
import { isMortalBlowContact, resolveMortalBlowPlan } from '../mortalBlowRead.js';
import { motionReducedFromSettings, resolveVfxAccessibilityProfile } from '../../vfxAccessibility.js';
import { planPlayerShieldSplash } from '../../weapons/playerSurfaceSplash.js';
import { readPresentedPose } from '../../presentedFrameRecord.js';
import { resolveImpactPresentationProfile } from '../../vfxProfiles.js';
import { tumbleVentPose } from '../presentedSockets.js';
import { worldNowFor } from '../../worldFrame.js';
import { shouldDrawTableVfx, tableLookAtDelta, tableVfxDrawWuFromState } from '../../tabletopPolicy.js';
import { PLAYER_FACING_CONTACT_PRIORITY_FLOOR, SPR_COMBUSTION, SPR_FLASH, SPR_PUFF, _arcadeStructuralBurstReq, _impactOpts, _tableLookAtScratch, collisionVisualEntity, hashVfxId, isCollisionEntityId } from './shared.js';
export function onDamage(vfx, p) {
    if (!vfx._scene) return;
    const contact = vfx._contactReceipt(p);
    if (contact?.damageReceived) return;
    if (contact) {
      contact.damageReceived = true;
      if (!contact.hitReceived || contact.pendingHit) {
        contact.layers = { shieldDamage: p.shieldDamage, armorDamage: p.armorDamage,
          hullDamage: p.hullDamage, before: p.before, after: p.after };
      }
      if (contact.pendingHit) {
        const pending = contact.pendingHit;
        contact.pendingHit = null;
        vfx._onProjectileHit({ ...pending, ...contact.layers });
        contact.layers = null;
      }
    }
    const pos = p.bolt ? p.pos : vfx._posFrom(p, p.targetId);
    if (!pos) return;
    const tgt = collisionVisualEntity(vfx, p.targetId, p.targetGeneration);
    if (p.beamContact && !vfx.state.render?.combatBeams?.active) vfx._seatCut(p.beamContact);
    const layer = damageLayer(p);
    if (!layer) return;
    const fid = tgt?.factionId || p.factionId || null;
    const impactProfile = resolveImpactPresentationProfile(p.weaponId, p);
    const ion = isIonStrike(impactProfile);
    const { nx, nz, ax, az } = strikeAxes(p,
      p.presentedTargetX ?? tgt?.pos?.x ?? p.cueTargetX, p.presentedTargetZ ?? tgt?.pos?.z ?? p.cueTargetZ, _strike);
    // Surface and centre are separate. A high ship can take a hit at deck
    // height. Keep the sparks at that point and discharge the shell around its hub.
    const cy = p.presentedTargetY ?? tgt?.pos?.y ?? p.cueTargetY;
    const y = Number.isFinite(pos.y) ? pos.y : p.receipt?.point?.y ?? cy ?? 0;
    const vy = tgt?.vel?.y || 0;
    const normalSigned = !!(nx || nz);
    const normalAngle = Math.atan2(nz, nx);
    const ship = tgt?.type === 'ship' || tgt?.type === 'drone' || tgt?.type === 'freighter'
      || p.isPlayer || (!tgt && p.cueTargetId != null);
    if (ship && breaksFitting(p, tgt) && !vfx._leanEffects?.fragments?.budget && !motionReducedFromSettings(vfx.state?.settings)) {
      const root = vfx.state?.render?.meshes?.get(p.targetId) || tgt.view?.root;
      if (root?.visible && !vfx._tableVfxCulled(pos.x, pos.z)) {
        const rig = vfx._looseHardware ??= new BreakawayHardware();
        rig.launch(vfx._scene, root, tgt, vfx._t || 0, nx, nz);
      }
    }
    if (ship && normalSigned) {
      const r = tgt?.radius || p.cueTargetRadius || p.targetRadius || 8;
      const cx = p.presentedTargetX ?? tgt?.pos?.x ?? p.cueTargetX ?? (pos.x - nx * r);
      const cz = p.presentedTargetZ ?? tgt?.pos?.z ?? p.cueTargetZ ?? (pos.z - nz * r);
      // The receipt's contact sits on the drawn plate. A long hull struck on its beam is far
      // narrower than its bounding radius, so the flank read starts there whenever the receipt
      // carries a real surface point, and falls back to the radius only for a centre-seated tick.
      const onPlate = Math.hypot(pos.x - cx, pos.z - cz) > r * .3;
      // The shield owns its glass. A solid hit flares the plates round the spot it struck.
      if (layer !== 'shield' && tgt) {
        // How much of the ship this blow took decides how far along the hull it glows.
        const bite = tgt.hullMax > 0 ? Math.min(1, (p.applied || p.amount || 0) / tgt.hullMax * 3) : .4;
        // A slender hull is a third as wide as its radius: far enough in, and wide enough, to reach its plates.
        _struckSpot.x = onPlate ? pos.x - cx : nx * r * .5;
        _struckSpot.z = onPlate ? pos.z - cz : nz * r * .5;
        // A body that was run into folds there. Lit from end to end it is a white ghost, and the hold of a hard blow keeps it.
        _struckSpot.r = p.impactorId != null ? r * .55 : r * (.7 + .6 * bite);
        _struckSpot.tone = p.attackerId === vfx.state.playerId ? HIT_TONE_PLAYER
          : layer === 'armor' ? HIT_TONE_ARMOR : HIT_TONE_HULL;
        hullHitFlashBook.noteHit(tgt.id, worldNowFor(vfx.state), .7 + .3 * bite,
          tgt.occupantGeneration, _struckSpot);
      }
      // A projectile can arrive on either side of its settled damage. Whichever
      // draws the measured fan first consumes this contact's one spark budget.
      if (!contact?.sparksPictured) {
        if (contact) contact.sparksPictured = true;
        reflectAxis(ax, az, nx, nz, _bodyReflectOut);
        const reach = vfx._isReduced() ? .6 : 1;
        const seat = layer === 'shield' ? r : r * .8;
        const solidOnPlate = onPlate && layer !== 'shield';
        vfx._impactParticleCone(solidOnPlate ? pos.x : cx + nx * seat, solidOnPlate ? pos.z : cz + nz * seat,
          Math.atan2(_bodyReflectOut.z, _bodyReflectOut.x), .75, 22 * reach, 68 * reach,
          Math.min(10, 3 + (p.applied || p.amount || 0) / 8) * reach,
          hash32(p.attackerId, p.targetId, p.tick ?? vfx.state.tick), y + 0.3, ion);
      }
    } else if (!ship && tgt && layer !== 'shield' && !p.bolt && !p.beamContact && p.weaponId !== 'wpn_incinerator_m') {
      const share = tgt.hullMax > 0 ? Math.min(1, .45 + (p.amount || 0) / tgt.hullMax * 4) : .7;
      const sizeScale = tgt.radius > 40 ? Math.max(.25, 40 / tgt.radius) : 1;
      // Wreckage that is run into is hot where it was hit, like a ship. The whole of it lit would be the same white ghost.
      const spot = tgt.type === 'wreck' && p.impactorId != null && tgt.pos ? _struckSpot : null;
      if (spot) {
        spot.x = pos.x - tgt.pos.x; spot.z = pos.z - tgt.pos.z;
        spot.r = (tgt.radius || 8) * .55; spot.tone = HIT_TONE_ARMOR;
      }
      hullHitFlashBook.noteHit(tgt.id, worldNowFor(vfx.state), share * sizeScale, tgt.occupantGeneration, spot);
    }
    if (impactProfile.family === 'beam') {
      if (vfx._combatBeams && p.weaponId !== 'wpn_incinerator_m') vfx._combatBeams.retarget(p, vfx._t);
      const cueKey = p.weaponId === 'wpn_incinerator_m' && p.origin?.beamKey
        ? `${String(p.attackerId)}:thermal-hit:${p.origin.beamKey}`
        : `${String(p.attackerId)}:${String(p.targetId)}:${String(p.weaponId)}`;
      const now = Number(vfx.state && worldNowFor(vfx.state)) || vfx._t;
      if (!p.brokeShield && now < (vfx._beamDamageCueNext.get(cueKey) || 0)) return;
      vfx._beamDamageCueNext.set(cueKey, now + 0.08);
      if ((p.beamContact || p.weaponId === 'wpn_incinerator_m') && !p.shieldAbsorbed && !p.brokeShield) {
        // The heat-specific work face is seated by the authoritative ray receipt, not by
        // generic projectile breach flashes every tick. Keep a real combat feedback cue.
        if (p.hullHit) vfx._emitJuiceCue('combat.damage.hull', p, 1);
        else if (p.armorHit) vfx._emitJuiceCue('combat.damage.armor', p, 1);
        return;
      }
    }
    // The contact's own receipt decides admission. `combat:damage` carries the attacker/target
    // pair, so a player-caused or player-target hit derives the high priority its player deserves,
    // while an NPC-on-NPC or terrain tick keeps the ambient band.
    const admission = deriveVfxAdmissionMetadata(p || {}, vfx.state);
    const playerContact = isPlayerFacingVfxAdmission(admission);
    const contactPriority = playerContact
      ? Math.max(admission.admissionPriority, PLAYER_FACING_CONTACT_PRIORITY_FLOOR)
      : admission.admissionPriority;
    // Damage dispatch nests inside the projectile event. Reserve the solid
    // picture for that bolt even when damage arrives first or the mesh is absent.
    const primaryPicture = !p.bolt && !p.beamContact && p.weaponId !== 'wpn_incinerator_m';
    // NOTE: on combat:damage, `p.type` is the DAMAGE type (kinetic/energy/…), not a shield flag — so
    // the shield branch keys off `shieldAbsorbed` (authoritative: true when any shield HP absorbed
    // damage this hit) plus `brokeShield` (shield HP just hit zero). Both trigger shield VFX.
    if (p.shieldAbsorbed || p.brokeShield || layer === 'shield') {
      vfx._emitJuiceCue('combat.damage.shield', p, p.brokeShield ? 2 : 1);
      const col = vfx._shieldColor(fid);
      const r = (tgt && tgt.radius) || 8;
      const cx = p.presentedTargetX ?? tgt?.pos?.x ?? p.cueTargetX ?? pos.x;
      const cz = p.presentedTargetZ ?? tgt?.pos?.z ?? p.cueTargetZ ?? pos.z;
      const centerY = cy ?? y;
      const reducedFlash = vfx._isReduced();

      // Bulk depletion without a measured direction has no local strike.
      if (tgt && normalSigned) {
        const splash = planPlayerShieldSplash(p, tgt, { x: nx, z: nz }, { x: ax, z: az });
        addShieldContact(tgt.id, nx, 0.12, nz, 1, splash);
      }
      if (p.brokeShield) {
        // Ships tear at the struck flank only. Reserve the bulk discharge
        // for non-craft shields.
        if (primaryPicture && !ship) {
          if (!reducedFlash) {
            vfx._emitContactLight(
              contact, { x: cx, y: centerY, z: cz }, 'shield', { severity: 'break' },
              playerContact ? contactPriority : undefined,
            );
          }
          // The shield's energy glass shares the same bounded, GPU-aged shard pool as the
          // rest of the fight. Positions are world coordinates; the pool applies its own origin.
          vfx._c0.set('#9fefff'); vfx._c1.set('#1684b8');
          const shardCount = reducedFlash ? 8 : 28;
          for (let k = 0; k < shardCount; k++) {
            const a = (k / shardCount) * Math.PI * 2;
            const speed = reducedFlash ? 35 + Math.random() * 30 : 140 + Math.random() * 120;
            vfx._spawnParticle(cx, cz, Math.cos(a) * speed, Math.sin(a) * speed,
              0.5, 1.1, 0.05, vfx._c0, vfx._c1, 0.9, centerY + 0.35, vy, a, 2.2, contactPriority);
          }
          if (!reducedFlash) {
            vfx._spawnSprite(SPR_PUFF, cx, centerY + 0.35, cz, 0.32, r * 0.3, r * 0.9,
              0.36, 0, '#9fefff', 0, 0, 1, 0, contactPriority, vy);
          }
        }
        vfx._c0.set(col); vfx._c1.set('#102040');
        const bn = Math.max(8, Math.round(14 * (vfx._burst || 1)));
        for (let k = 0; k < bn; k++) {
          const a = normalAngle + (Math.random() - 0.5) * 2.5;
          const dist = r * (0.78 + Math.random() * 0.3);
          const sp = 24 + Math.random() * 34;
          vfx._spawnParticle(cx + Math.cos(a) * dist, cz + Math.sin(a) * dist,
            Math.cos(a) * sp, Math.sin(a) * sp, 0.36, 2.0, 0.0, vfx._c0, vfx._c1, 2.0, y, vy);
        }
        for (let k = 0; k < 5; k++) {
          const a = normalAngle - 1.25 + k * 0.62 + Math.random() * 0.16;
          const tx = -Math.sin(a);
          const tz = Math.cos(a);
          vfx._spawnProjectileTrailStreak(cx + Math.cos(a) * r * 0.75, y + 0.22, cz + Math.sin(a) * r * 0.75,
            0.28, 0.12, r * (0.45 + Math.random() * 0.28), 0.58, col,
            0, 0, tx, tz, undefined, vy, 0);
        }
      } else if (tgt && !ship) {
        // Ordinary shield receipt is the contact scar only. A second streak reads as a second hit.
        if (!reducedFlash) {
          vfx._emitContactLight(
            contact, { x: pos.x, y, z: pos.z }, 'shield', { severity: 'contact', color: col },
            playerContact ? contactPriority : undefined,
          );
        }
      }
    }
    if (layer === 'shield') return;
    if (p.armorHit) vfx._emitJuiceCue('combat.damage.armor', p, 1);
    if (p.armorHit && primaryPicture) {
      // IMPACTS: armour is the hard-surface case. A signed normal is legitimate here — a projectile
      // contact normal really does face the side the round came from — so the spall fan is
      // reflected off the ACTUAL incoming path rather than blown symmetrically off the surface.
      // The `_impactParticleCone` fallback below runs only if the structural mount is unavailable;
      _impactOpts.vx = (p.approach && Number(p.approach.x)) || 0;
      _impactOpts.vy = p.approach?.y || 0;
      _impactOpts.vz = (p.approach && Number(p.approach.z)) || 0;
      _impactOpts.serial = hashVfxId(String(p.attackerId) + ':' + String(p.targetId));
      _impactOpts.targetId = p.targetId ?? null;
      _impactOpts.eventClass = undefined;
      // Legacy authored floor, lifted by the receipt's derived priority. A player contact never
      // loses to an ambient one; an ambient tick keeps exactly the band it had.
      _impactOpts.priority = Math.max(0.45, contactPriority);
      _impactOpts.hero = false;
      vfx._impactPartialAdmission = playerContact;
      const armorAmount = Number.isFinite(p.armorDamage) ? p.armorDamage : (Number(p.amount) || 0);
      const armored = vfx._composeImpact(
        pos.x, y + 0.18, pos.z, nx, 0, nz, true,
        impactSeverityForAmount(armorAmount, impactProfile),
        impactMaterialForTarget(tgt, 'armor'),
        impactRadiusWU((tgt && tgt.radius) || 6, armorAmount, impactProfile), _impactOpts, ion,
      );
      vfx._impactPartialAdmission = false;
      if (!ship && !armored && !playerContact && normalSigned && !contact?.sparksPictured) {
        // The cone is the mount-unavailable fallback; with no measured axis it would aim at a
        // fabricated +X, so a directionless armor tick refuses it (SFQ-B183). A player contact
        // never falls back to this fixed-palette cone: its own group admission keeps the primary
        // structure, and a fully saturated pool draws residue instead of a generic replacement.
        const count = Math.max(5, Math.min(10, Math.round(8 * (vfx._burst || 1))));
        vfx._impactParticleCone(pos.x, pos.z, normalAngle, 0.82, 24, 56, count,
          hash32(p.attackerId, p.targetId, p.tick ?? vfx.state?.tick), y + 0.3, ion);
      }
      vfx._spawnProjectileTrailStreak(pos.x, y + 0.16, pos.z, 0.17, 0.18, 2.2,
        0.44, '#b7aa96', 0, 0, nx, nz, undefined, vy, 0);
      if (!ship && !vfx._isReduced()) {
        vfx._emitContactLight(
          contact, { x: pos.x, y, z: pos.z }, 'graze', undefined,
          playerContact ? contactPriority : undefined,
        );
      }
    }
    if (p.hullHit) vfx._emitJuiceCue('combat.damage.hull', p, 1);
    if (p.hullHit && primaryPicture) {
      if (ion) {
        // Brief, collimated blue-white cut at the measured contact. The
        // projectile route already has its own seated discharge surface.
        vfx._spawnSprite(SPR_FLASH, pos.x, y + 0.3, pos.z, 0.105, 1.85, 0.55,
          0.92, 0, '#60eaff', nx * 5, nz * 5, 3.15, normalAngle, contactPriority, vy);
      } else if (impactProfile.family !== 'missile') {
        vfx._spawnSprite(SPR_PUFF, pos.x + nx * 0.3, y, pos.z + nz * 0.3,
          0.58, 1.2, 3.8, 0.48, 0.0, '#292521', nx * 5, nz * 5,
          2.2, normalAngle, undefined, vy);
        vfx._spawnSprite(SPR_COMBUSTION, pos.x, y + 0.14, pos.z, 0.22, 0.55, 1.35,
          0.42, 0, impactProfile.family === 'plasma' ? '#ff6a24' : '#d87332',
          nx * 2, nz * 2, 1.7, normalAngle, undefined, vy);
      }
      // IMPACTS: a hull penetration is a BREACH — the event's subject is the hole. Hot interior
      // vents out of it and a torn flap stays on the rim, instead of another orange spray.
      _impactOpts.vx = (p.approach && Number(p.approach.x)) || 0;
      _impactOpts.vy = p.approach?.y || 0;
      _impactOpts.vz = (p.approach && Number(p.approach.z)) || 0;
      _impactOpts.serial = hashVfxId(String(p.attackerId) + ':h:' + String(p.targetId));
      _impactOpts.targetId = p.targetId ?? null;
      _impactOpts.eventClass = undefined;
      _impactOpts.priority = Math.max(0.55, contactPriority);
      _impactOpts.hero = false;
      vfx._impactPartialAdmission = playerContact;
      const hullAmount = Number.isFinite(p.hullDamage) ? p.hullDamage : (Number(p.amount) || 0);
      const breached = vfx._composeImpact(
        pos.x, y + 0.2, pos.z, nx, 0, nz, true,
        impactSeverityForAmount(hullAmount, impactProfile),
        impactMaterialForTarget(tgt, 'hull'),
        impactRadiusWU((tgt && tgt.radius) || 6, hullAmount, impactProfile), _impactOpts, ion,
      );
      vfx._impactPartialAdmission = false;
      if (!ship && !breached && !playerContact && normalSigned && !contact?.sparksPictured) {
        reflectAxis(ax, az, nx, nz, _bodyReflectOut);
        const coneAngle = Math.atan2(_bodyReflectOut.z, _bodyReflectOut.x);
        vfx._impactParticleCone(pos.x, pos.z, coneAngle, 0.95, 9, 24,
          Math.max(3, Math.round(5 * (vfx._burst || 1))), hash32(p.attackerId, p.targetId, p.tick ?? vfx.state?.tick), y + 0.3, ion);
      }
    }
    if (p.hullHit) {
      const mortal = isMortalBlowContact(p);
      const exit = p.exitPoint;
      const dx = exit?.x - pos.x, dz = exit?.z - pos.z;
      const dy = Number.isFinite(exit?.y) ? exit.y - y : 0;
      const distance = dy ? Math.hypot(dx, dy, dz) : Math.hypot(dx, dz);
      const reported = Number.isFinite(exit?.x) && Number.isFinite(exit?.z) && distance > 1e-6;
      if (mortal || reported) {
        const victimRadius = (tgt && tgt.radius) || 8;
        resolveMortalBlowPlan({
          targetRadius: victimRadius,
          amount: Number(p.amount) || 0,
          overkill: Math.max(0, (Number(p.amount) || 0) - (Number(p.before && p.before.hull) || 0)),
          normalX: nx, normalZ: nz,
          approachX: p.approach && Number(p.approach.x),
          approachZ: p.approach && Number(p.approach.z),
        }, _mortalBlowPlan);
        if (reported) {
          const ex = dx / distance, ez = dz / distance;
          vfx._showBoltExit(p, exit, ex, ez, distance, victimRadius, _mortalBlowPlan.pierceLife,
            playerContact ? contactPriority : undefined, dy / distance, y);
        }
      }
      if (!ship && (primaryPicture || mortal) && !vfx._isReduced()) {
        vfx._emitContactLight(
          contact, { x: pos.x, y, z: pos.z }, 'impact',
          { severity: mortal ? 'mortal' : 'hull' },
          playerContact ? contactPriority : undefined,
        );
      }
    }
  }

export function onFloorLanding(vfx, p) {
    if (!p || !(p.speed > 0) || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return false;
    const receipt = vfx._floorLandingReceipt || (vfx._floorLandingReceipt = {
      pos: { x: 0, y: 0, z: 0 }, normal: { x: 1, z: 0 }, aId: null, bId: null, tick: 0,
      dp: 0, impulse: 0, preSolveClosingSpeed: 0, surface: 'terrain', floorLanding: true,
    });
    const serial = (Number(p.entityId) || 0) * 0.618 + (Number(vfx.state && vfx.state.tick) || 0) * 0.37;
    receipt.pos.x = p.x; receipt.pos.y = Number.isFinite(p.y) ? p.y : 0; receipt.pos.z = p.z;
    receipt.normal.x = Math.cos(serial); receipt.normal.z = Math.sin(serial);
    receipt.aId = p.entityId ?? null;
    receipt.tick = Number(vfx.state && vfx.state.tick) || 0;
    const mass = Number.isFinite(p.mass) && p.mass > 0 ? p.mass : 16;
    receipt.dp = p.speed * mass * 0.5;
    receipt.impulse = receipt.dp;
    receipt.preSolveClosingSpeed = p.speed;
    return vfx._emitLowCollisionContact(receipt);
  }

export function onPhysicsImpact(vfx, p) {
    // Shipping SG-02/Rapier publishes only this versioned receipt. Custom station contact also
    // publishes only this receipt; ordinary custom contact follows it with legacy `collision`, which
    // the shared pair/tick cooldown consumes rather than drawing twice.
    if (!isProductionPhysicsImpactReceipt(p) || !vfx._admitLowCollisionContact(p)) return false;
    vfx._drawThrownBlow(p);
    return vfx._emitLowCollisionContact(p);
  }

export function onCollision(vfx, p) {
    if (!isLegacyCollisionReceipt(p) || !vfx._admitLowCollisionContact(p)) return false;
    return vfx._emitLowCollisionContact(p);
  }

export function onArcadeBankShot(vfx, p, eventName) {
    if (!vfx._scene || !p) return false;
    const pos = p.receipt?.point || vfx._posFrom(p, p.targetId ?? p.id);
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return false;
    const approach = p.outgoing || p.approach || p.direction || p.dir || null;
    const req = _arcadeStructuralBurstReq;
    req.x = pos.x;
    req.z = pos.z;
    req.y = Number.isFinite(pos.y) ? pos.y : NaN;
    req.classId = 'ordinary';
    req.radius = Math.max(2, Number(p.radius) || 4);
    if (approach && Number.isFinite(approach.x) && Number.isFinite(approach.z)) {
      req.dirX = approach.x;
      req.dirZ = approach.z;
      req.hasDir = 1;
    } else {
      req.dirX = 0;
      req.dirZ = 0;
      req.hasDir = 0;
    }
    req.velX = 0;
    req.velY = 0;
    req.velZ = 0;
    req.victimId = p.targetId ?? p.id;
    req.axisAngle = 0;
    req.magnitude = Math.max(0.6, Number(p.magnitude) || 1);
    req.dv = 0;
    req.terrain = 0;
    const material = p.material || p.receipt?.material;
    const contactKind = material === 'mirror' ? 'mirror' : material === 'bank_stone' ? 'bank' : null;
    // Player bolts draw the measured turn at the committed contact. Keep
    // the bank sound and material response, without a second random fan.
    const measured = eventName === 'combat:bounceContinued' && p.projectileId != null
      && p.ownerId === vfx.state?.playerId && p.outgoing;
    return vfx._admitAndSpawnArcadeStructural(eventName, p, !measured, contactKind);
  }

export function onLawHeatChanged(vfx, payload) {
    vfx._wakeVfx('lawHeatTelegraph');
    if (!vfx._lawHeatTelegraph) return null;
    vfx._lawHeatWakeSeq = (vfx._lawHeatWakeSeq | 0) + 1;
    vfx._lawHeatQuietEmpty = false;
    return vfx._lawHeatTelegraph.acceptHeat(payload || {});
  }

export function onBombDetonated(vfx, p) {
    if (vfx._smallSweep) vfx._matchBlastPressure(p);
    if (p && p.pos && Number.isFinite(p.pos.x) && Number.isFinite(p.pos.z)) vfx._bombFlashDropped(p);
    return vfx._emitBombMaterial('bombs:detonated', p);
  }

export function onShockwavePass(vfx, p) {
    if (!vfx._scene || !p || p.level == null || getLoadSession(vfx.state?.render)?.holds.vfxFrozen === true) return;
    const body = vfx._ent(p.targetId);
    if (!body?.pos || body.alive === false) return;
    const pos = readPresentedPose(body, vfx.state, _shockwavePose);
    if (!Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return;
    const player = vfx._ent(vfx.state?.playerId);
    if (player && player.pos) {
      const look = tableLookAtDelta(vfx.state, player.pos, pos, _tableLookAtScratch);
      if (!shouldDrawTableVfx(look.x, look.z, vfx._tableVfxDrawWu || tableVfxDrawWuFromState(vfx.state))) return;
    }
    const reduced = vfx._isReduced();
    const tumble = p.level === 'tumble';
    const dirX = Number(p.dirX) || 0;
    const dirZ = Number(p.dirZ) || 0;
    const size = Math.max(2.4, (Number(body.radius) || 6) * 2.1);
    const angle = (dirX || dirZ) ? Math.atan2(dirZ, dirX) : 0;
    const vy = body.vel?.y || 0;
    vfx._spawnSprite(SPR_FLASH, pos.x, pos.y + 0.12, pos.z,
      reduced ? 0.14 : 0.20, size * 0.28, size * 0.7, tumble ? 0.42 : 0.28, 0, '#b8d8ff', dirX * 12, dirZ * 12, 2.4, angle, 0.72, vy);
    if (!reduced && (dirX || dirZ)) {
      vfx._spawnSprite(SPR_PUFF, pos.x + dirX * (Number(body.radius) || 6) * 0.5, pos.y + 0.1,
        pos.z + dirZ * (Number(body.radius) || 6) * 0.5,
        0.2, size * 0.22, 0.06, tumble ? 0.34 : 0.2, 0, '#e8f2ff', dirX * 26, dirZ * 26, 1, null, 0.66, vy);
    }
  }

export function onBombFieldEnded(vfx, p) { return vfx._emitBombMaterial('bombs:fieldEnded', p); }

export function onBombDestroyed(vfx, p) { return vfx._emitBombMaterial('bombs:destroyed', p); }

export function onCollisionConsequence(vfx, p) {
    if (!vfx._scene || !p || !p.pos) return false;
    const realControl = p.control === 'stagger' || p.control === 'tumble';
    const realDamage = Math.max(0, Number(p.impactDamage) || 0) > 0;
    if (!realControl && !realDamage) return false;
    vfx._rememberMediumCollision(p);
    if (vfx._emitCombatContact('consequence', p)) {
      // The seat drew. The class and the scar still have to land on the hull the player sees.
      const seatAngle = vfx._collisionContactAxis(p);
      const seatNx = Math.cos(seatAngle);
      const seatNz = Math.sin(seatAngle);
      const seatDp = Number(p && p.exchangedMomentum)
        || Number(p && p.dp)
        || Math.abs(Number(p && p.impulse))
        || 0;
      const seatSeverity = Math.max(0.06, Math.min(0.95, 0.06 + seatDp / 14000));
      vfx._noteHullScarFromContact(p, -seatNz, seatNx, seatSeverity);
      // No impact-beats composition at the seat. The collision receipt's structural answer is the
      // ONE family burst below — arcs and shards on a tumble, nothing on a stagger (the arbiter's
      // verdict; a stag composing a graze sheet here leaked blades the family does not own). And
      // every consequence-bearing contact carries a physics:impact sibling whose low-contact rung
      // already owns the graze/slam/breakup matter ladder, so a seat compose double-spawned the
      // pools for real contacts. Matter seat, scar, light and throw spray still draw.
      // SFQ-B183 — a signed throw names which way the contact THREW the hull: this additive fan
      // draws only the thrown side at the receipt contact point, so the shove's displacement has
      // a visible cause before the drift begins. Unsigned receipts draw nothing — no direction,
      // no fan.
      const seatThrow = collisionThrowRead(p);
      if (seatThrow.signed) vfx._spawnCollisionThrowSpray(p, seatThrow);
      // Keep receipt admission/audio and the separate physical debris event. Geometry
      // now maps body extent and closing speed, never dimensionless camera trauma.
      if (p.control === 'tumble') {
        // A tumble still requests its structural shear on top of the contact seat — the
        // collision family owns opposed arcs and shards (no blades), same as the bank rung
        // that draws contact matter AND its burst. The request fields must be filled here:
        // _arcadeStructuralBurstReq is module-level scratch that otherwise carries whatever
        // the previous burst caller left behind.
        vfx._fillCollisionStructuralReq(p);
        vfx._admitAndSpawnArcadeStructural('combat:collisionConsequence', p);
      }
      const light = collisionImpactLight(p);
      const collisionAdmission = vfx._collisionAdmission(p, seatSeverity);
      vfx._eventLight(p.pos, 'collision', {
        severity: p.surface === 'terrain' ? 'terrain' : undefined,
        peak: light.intensity,
        distance: light.range,
        ...(isPlayerFacingVfxAdmission(collisionAdmission)
          ? { priority: collisionAdmission.admissionPriority } : null),
      });
      return true;
    }
    const pos = p.pos;
    const acc = resolveVfxAccessibilityProfile(vfx.state && vfx.state.settings);
    const reduced = acc.flashOpacityScale < 1;
    // §22 B5: the slam's size reads the pre-solve closing speed, not the solver-capped share —
    // a 150 WU/s ram must not draw a 40 WU/s nudge's flash.
    const dv = collisionDisplayDeltaV(p);
    const hard = p.control === 'tumble';
    const magnitude = collisionImpactMagnitude(p);
    const authoredScale = magnitude;
    const scale = magnitude * acc.flashSizeScale;
    const op = acc.flashOpacityScale;
    const axisAngle = vfx._collisionContactAxis(p);
    const axisX = Math.cos(axisAngle), axisZ = Math.sin(axisAngle);
    const tx = -axisZ, tz = axisX;
    const terrain = p.surface === 'terrain';
    // SFQ-B183 — the axis stays the presentation spine. Without a signed throw, the opposed bars
    // and tangent fans present the receipted contact axis without pretending either normal half
    // is outward. With one, the fan collapses to the thrown side: the spray names the direction
    // the hull was actually thrown, and nothing is drawn on the unthrown half.
    const fallbackThrow = collisionThrowRead(p);
    const sides = fallbackThrow.signed
      ? [Math.sign(Math.cos(fallbackThrow.angle) * axisX + Math.sin(fallbackThrow.angle) * axisZ) || 1]
      : [-1, 1];
    const puffsPerSide = reduced ? 1 : (hard ? 3 : 2);
    for (const side of sides) {
      vfx._spawnSprite(SPR_FLASH,
        pos.x + axisX * side * 0.08 * authoredScale, 0,
        pos.z + axisZ * side * 0.08 * authoredScale,
        0.10, 1.1 * authoredScale, 3.4 * authoredScale, 0.9, 0.0,
        terrain ? '#ffe9c4' : '#dfefff', axisX * side * 6, axisZ * side * 6,
        2.6, axisAngle);
      for (let k = 0; k < puffsPerSide; k++) {
        const spread = (k - (puffsPerSide - 1) * 0.5) * 0.5;
        const vx = axisX * side * (10 + dv * 0.4) + tx * spread * 14;
        const vz = axisZ * side * (10 + dv * 0.4) + tz * spread * 14;
        vfx._spawnSprite(SPR_PUFF,
          pos.x + axisX * side * 0.10, 0.05, pos.z + axisZ * side * 0.10,
          0.5 + 0.2 * scale, 1.6 * scale, 4.2 * scale,
          0.42 * op, 0.0, terrain ? '#c9a878' : '#aac4e0', vx, vz,
          1.8, Math.atan2(vz, vx));
      }
      // Reduced settings shorten travel/count/opacity but retain both explicit axis halves.
      vfx._spawnProjectileTrailStreak(
        pos.x + axisX * side * 0.06, 0.18, pos.z + axisZ * side * 0.06,
        reduced ? 0.24 : (hard ? 0.44 : 0.34),
        (reduced ? 0.07 : 0.10) * scale,
        (reduced ? 1.8 : (hard ? 4.8 : 3.4)) * scale,
        (reduced ? 0.28 : 0.60) * op,
        terrain ? '#f0d0a0' : '#d4e6f5',
        axisX * side * (reduced ? 4 : 10), axisZ * side * (reduced ? 4 : 10),
        axisX * side, axisZ * side,
      );
    }
    // impact_concussion port (VFX NEXT recipe, axis-only branch): the compressed core flash
    // COLLAPSES (size0 > size1) against the expanding compression bars above — the timing split
    // that keeps a heavy slam from reading as one soft blob — and a genuinely slower, dimmer
    // second front pair trails the lead bars (two fronts at different speeds turn "a ring" into
    // "a shock"). Bilateral like every element here: the SG-02 receipt licenses no side. Full
    // motion only — the reduced profile keeps the accepted bilateral bar pair alone, and the
    // SPR_FLASH auto transform applies its opacity/size scaling exactly once, same as the bars.
    if (!reduced) {
      vfx._spawnSprite(SPR_FLASH,
        pos.x, 0.24, pos.z,
        0.10, 3.4 * authoredScale, 1.1 * authoredScale, 0.92, 0.0,
        '#ffffff', 0, 0, 1, axisAngle);
      for (const side of [-1, 1]) {
        vfx._spawnSprite(SPR_FLASH,
          pos.x + axisX * side * 0.14 * authoredScale, 0.20,
          pos.z + axisZ * side * 0.14 * authoredScale,
          0.34, 1.2 * authoredScale, 3.8 * authoredScale, 0.34, 0.0,
          terrain ? '#e8c49a' : '#b8cfe8', 0, 0, 3.0, axisAngle);
      }
    }
    if (acc.eventLightPeakScale > 0) {
      const light = collisionImpactLight(p);
      const fallbackAdmission = vfx._collisionAdmission(p);
      vfx._eventLight({ x: pos.x, z: pos.z }, 'collision', {
        severity: terrain ? 'terrain' : undefined,
        peak: light.intensity,
        distance: light.range,
        ...(isPlayerFacingVfxAdmission(fallbackAdmission)
          ? { priority: fallbackAdmission.admissionPriority } : null),
      });
    }
    vfx._fillCollisionStructuralReq(p);
    // A stagger is a control, not a structural hit. The arbiter already refuses it.
    // A tumble uses that one admitted family (opposed arcs and shards, no blades).
    // A second impact sheet here was drawing blades the family does not own.
    let slammed = false;
    if (hard) {
      slammed = vfx._admitAndSpawnArcadeStructural('combat:collisionConsequence', p);
    }
    if (!slammed && hard && vfx._leanEffects?.fragments) {
      const local = vfx._toLocalXZ(pos.x, pos.z, vfx._spawnLocalXZ);
      vfx._leanEffects.fragments.spawnCollisionSpall(
        local.x, 0.2, local.z,
        axisX, 0.4, axisZ,
        reduced ? 8 : 16,
      );
    }
    return true;
  }

export function onCollisionDebris(vfx, p) {
    if (!vfx._scene || !p || !p.pos || !vfx._consumeMediumCollision(p)) return false;
    const acc = resolveVfxAccessibilityProfile(vfx.state && vfx.state.settings);
    const count = Math.max(0, Math.min(18, Math.round(Number(p.count) || 0)));
    if (count <= 0) return false;
    const pos = p.pos;
    const baseAng = vfx._collisionContactAxis(p);
    const terrain = p.surface === 'terrain';
    vfx._c0.set(terrain ? '#d8c090' : '#c4d8ec');
    vfx._c1.set(terrain ? '#6a4a28' : '#33506e');
    const scaledCount = Math.max(1, Math.round(count * (acc.flashOpacityScale < 1 ? 0.5 : 1)));
    const emit = Math.min(18, Math.max(2, Math.ceil(scaledCount / 2) * 2));
    const serial = vfx._collisionPatternSerial(p);
    for (let pair = 0; pair < emit / 2; pair++) {
      const offset = explosionPatternSigned(serial, 'terrain-spall', pair, 23) * 0.7;
      const speed = 24 + explosionPattern01(serial, 'terrain-spall', pair, 24) * 60;
      const life = 0.3 + explosionPattern01(serial, 'terrain-spall', pair, 25) * 0.35;
      for (let half = 0; half < 2; half++) {
        const angle = baseAng + offset + half * Math.PI;
        vfx._spawnParticle(pos.x, pos.z, Math.cos(angle) * speed, Math.sin(angle) * speed,
          life, 1.2, 0.0, vfx._c0, vfx._c1, 2.2, 0, 0, angle,
          acc.flashOpacityScale < 1 ? 1.8 : 2.8);
      }
    }
    return true;
  }

export function onCollisionTearOff(vfx, p) {
    if (!vfx._scene || !p || !p.pos) return false;
    const acc = resolveVfxAccessibilityProfile(vfx.state && vfx.state.settings);
    const reduced = acc.flashOpacityScale < 1;
    const momentum = Math.max(0, Number(p.momentum) || 0);
    const heat = Math.min(1, momentum / 22000);
    const baseAng = vfx._collisionContactAxis({ aId: p.victimId, otherId: null, normal: p.normal });
    const axisX = Math.cos(baseAng), axisZ = Math.sin(baseAng);
    const tx = -axisZ, tz = axisX;
    const serial = vfx._collisionPatternSerial({ aId: p.victimId, bId: p.victimId, tick: p.tick });
    vfx._c0.set('#e8ecff');
    vfx._c1.set('#4a3f2e');
    const chips = reduced ? 3 : 4 + Math.round(heat * 4);
    for (let i = 0; i < chips; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const spread = explosionPatternSigned(serial, 'tearoff', i, 31) * 0.55;
      const speed = (16 + explosionPattern01(serial, 'tearoff', i, 32) * 30) * (0.7 + heat * 0.6);
      const angle = baseAng + side * (0.5 + spread);
      vfx._spawnParticle(
        p.pos.x, p.pos.z, Math.cos(angle) * speed, Math.sin(angle) * speed,
        0.45 + heat * 0.35, 1.6, 0.0, vfx._c0, vfx._c1, 2.8, 0, 0, angle, reduced ? 2.0 : 3.2,
      );
    }
    for (const side of [-1, 1]) {
      vfx._spawnProjectileTrailStreak(
        p.pos.x + axisX * side * 0.1, 0.2, p.pos.z + axisZ * side * 0.1,
        reduced ? 0.3 : 0.5, 0.09, (reduced ? 2.2 : 4.0) * (0.7 + heat * 0.6),
        (reduced ? 0.3 : 0.55) * acc.flashOpacityScale,
        '#caa06a', axisX * side * 8, axisZ * side * 8, tx * side, tz * side,
      );
    }
    return true;
  }

export function onMineStruck(vfx, p) {
    if (!isMineStrikeMoment(p) || !vfx._scene) return;
    const pos = p.pos;
    const body = p.bodyId != null ? vfx._ent(p.bodyId) : null;
    const contact = (body && body.pos && Number.isFinite(body.pos.x) && Number.isFinite(body.pos.z))
      ? {
        x: pos.x + (body.pos.x - pos.x) * 0.5,
        z: pos.z + (body.pos.z - pos.z) * 0.5,
      }
      : pos;
    const along = (body && body.pos && Number.isFinite(body.pos.x) && Number.isFinite(body.pos.z))
      ? Math.atan2(contact.z - pos.z, contact.x - pos.x)
      : null;
    const hue = mineStrikeHue(p.custody);
    const plan = mineStrikePlan(p.speed, hue, along);
    const vent = mineStrikeColorCss(hue);
    vfx._spawnSprite(SPR_FLASH, contact.x, 0.4, contact.z, plan.contact.life, plan.contact.size0,
      plan.contact.size1, plan.contact.op0, 0.0, plan.contact.color, 0, 0, 1,
      plan.contact.along, MINE_STRIKE_PRIORITY);
    if (plan.scrape) {
      // Sparks scatter downrange of the throw on a fixed fan (no per-event randomness —
      // the same strike replays the same scrape).
      for (let i = 0; i < MINE_STRIKE_SCATTER_FAN.length; i++) {
        const bearing = along + MINE_STRIKE_SCATTER_FAN[i];
        vfx._spawnSprite(SPR_PUFF, contact.x, 0.3, contact.z, plan.scrape.life, plan.scrape.size0,
          plan.scrape.size1, plan.scrape.op0, 0.0, vent,
          Math.cos(bearing) * plan.scrape.drift,
          Math.sin(bearing) * plan.scrape.drift,
          1, null, MINE_STRIKE_PRIORITY);
      }
    }
    vfx._spawnSprite(SPR_FLASH, contact.x, 0.5, contact.z, plan.star.life, plan.star.size0,
      plan.star.size1, plan.star.op0, 0.0, plan.star.color, 0, 0, 1, null, MINE_STRIKE_PRIORITY);
    vfx._eventLight({ x: contact.x, z: contact.z }, 'impact',
      { color: vent, peak: plan.light.peak, distance: plan.light.distance });
  }

export function onMineTurned(vfx, p) {
    if (!isMineTurnMoment(p) || !vfx._scene) return;
    const pos = p.pos;
    const plan = mineTurnPlan();
    vfx._spawnSprite(SPR_FLASH, pos.x, 0.5, pos.z, plan.claim.life, plan.claim.size0,
      plan.claim.size1, plan.claim.op0, 0.0, plan.claim.color, 0, 0, 1, null, MINE_STRIKE_PRIORITY);
    vfx._eventLight({ x: pos.x, z: pos.z }, 'impact',
      { color: plan.claim.color, peak: plan.light.peak, distance: plan.light.distance });
  }

export function onCrushed(vfx, p) {
    // A bank off a wall draws itself where it hit (combat:wallBank).
    if (!isCrushMoment(p) || p.bounceSpeed > 0 || !vfx._scene) return;
    const victim = p.entityId != null ? vfx._ent(p.entityId) : null;
    const pos = victim && victim.pos && Number.isFinite(victim.pos.x) && Number.isFinite(victim.pos.z)
      ? victim.pos
      : null;
    if (!pos) return;
    const killed = victim.alive === false;
    const vx = Number.isFinite(victim.vel?.x) ? victim.vel.x : 0;
    const vz = Number.isFinite(victim.vel?.z) ? victim.vel.z : 0;
    const moving = Math.hypot(vx, vz) > 1;
    const along = moving ? Math.atan2(vz, vx) : null;
    const reduced = vfx._isReduced();
    const plan = crushPlan(p.speed, p.damage, killed, along, reduced);
    const steel = crushColorCss(crushHue());
    // A bearing flattens the pop along the closing axis; without one it stays round rather
    // than lying about a direction it does not know.
    vfx._spawnSprite(SPR_FLASH, pos.x, 0.4, pos.z, plan.pop.life, plan.pop.size0,
      plan.pop.size1, plan.pop.op0, 0.0, plan.pop.color, 0, 0,
      along == null ? 1 : 2.2, plan.pop.along, CRUSH_PRIORITY);
    if (plan.sparks) {
      for (let i = 0; i < CRUSH_SPARK_FAN.length; i++) {
        const bearing = along + CRUSH_SPARK_FAN[i];
        vfx._spawnSprite(SPR_PUFF, pos.x, 0.3, pos.z, plan.sparks.life, plan.sparks.size0,
          plan.sparks.size1, plan.sparks.op0, 0.0, steel,
          Math.cos(bearing) * plan.sparks.drift,
          Math.sin(bearing) * plan.sparks.drift,
          1, null, CRUSH_PRIORITY);
      }
    }
    if (plan.kill) {
      vfx._spawnSprite(SPR_FLASH, pos.x, 0.5, pos.z, plan.kill.life, plan.kill.size0,
        plan.kill.size1, plan.kill.op0, 0.0, plan.kill.color, 0, 0, 1, null, CRUSH_PRIORITY);
    }
    vfx._eventLight({ x: pos.x, z: pos.z }, plan.light.kind,
      { severity: killed ? 'crush' : null, color: steel, peak: plan.light.peak, distance: plan.light.distance });
  }

export function onWeaponVent(vfx, payload) {
    if (!vfx._scene || !payload || payload.phase !== 'start') return;
    const owner = vfx._ent(payload.ownerId);
    if (!owner || !owner.pos) return;
    // Lateral sheets when the overflow ribbon pool is live. Puffs stay only if that
    // pool was never built — a missing helper, not a second art language on top.
    if (!vfx._admitOverflowVent(owner)) {
      const heading = Number.isFinite(owner.rot) ? owner.rot : 0;
      for (const sgn of [1, -1]) {
        const jetAngle = heading + sgn * (Math.PI / 2);
        const jvx = Math.cos(jetAngle) * 32;
        const jvz = Math.sin(jetAngle) * 32;
        for (let k = 0; k < 4; k++) {
          vfx._spawnSprite(SPR_PUFF, owner.pos.x, 0.2, owner.pos.z,
            0.55 + Math.random() * 0.2, 1.2, 3.5, 0.45, 0.0,
            '#e2ecf8', jvx + (Math.random() - 0.5) * 8, jvz + (Math.random() - 0.5) * 8,
            2.0, jetAngle);
        }
      }
    }
    if (vfx._weaponPresenter && vfx._weaponPresenter.distortion) {
      vfx._weaponPresenter.distortion.spawn({
        x: owner.pos.x,
        y: 0.3,
        z: owner.pos.z,
        radius: (owner.radius || 5) * 2.2,
        strength: 0.6,
        life: 1.8,
      });
    }
  }

export function onCombatTumbled(vfx, p) {
    if (!vfx._scene || !p || p.victimId == null) return;
    if (vfx.state && p.victimId === vfx.state.playerId) return;
    const now = Number(vfx.state && worldNowFor(vfx.state)) || 0;
    if (vfx.state && vfx.state.render) {
      const evMap = vfx.state.render.tumbleEvents || (vfx.state.render.tumbleEvents = new Map());
      const startedAt = Number.isFinite(p.startedAt) ? p.startedAt : now;
      const until = Number.isFinite(p.until) ? p.until : (startedAt + Math.max(0.2, Number(p.durationS) || 1.2));
      evMap.set(p.victimId, {
        mode: 'tumbling',
        cause: typeof p.cause === 'string' ? p.cause : null,
        attackerId: p.attackerId == null ? null : p.attackerId,
        startedAt,
        until,
        spin: Number.isFinite(p.spin) ? p.spin : 0,
        flipSpin: Number.isFinite(p.flipSpin) ? p.flipSpin : (Number.isFinite(p.spin) ? p.spin : 0),
        leverArm: Number.isFinite(p.leverArm) ? p.leverArm : null,
        inDurationS: Number.isFinite(p.inDurationS) ? p.inDurationS : 0.133,
        dirX: Number.isFinite(p.dirX) ? p.dirX : NaN,
        dirZ: Number.isFinite(p.dirZ) ? p.dirZ : NaN,
        hitSide: p.hitSide === -1 ? -1 : 1,
        phase: 'in',
      });
    }
    const tgt = drawnBody(vfx.state, p.victimId, _hitDrawnBody);
    if (!tgt || !tgt.alive || !tgt.pos) return;
    const r = Math.max(4, Number(tgt.radius) || 10);
    const reduced = vfx._isReduced();
    const tick = (vfx.state && vfx.state.tick | 0) || 0;
    const hullScale = Math.max(0.9, Math.min(2.4, r / 12));
    const { x: aftX, y: aftY, z: aftZ, ax, ay, az } = tumbleVentPose(vfx, tgt, p.hitSide, _tumbleVent);
    const svx = (tgt.vel && Number(tgt.vel.x)) || 0;
    const svy = (tgt.vel && Number(tgt.vel.y)) || 0;
    const svz = (tgt.vel && Number(tgt.vel.z)) || 0;
    vfx._spawnSprite(
      SPR_PUFF, aftX, aftY, aftZ,
      0.38, r * 0.34, r * 0.95,
      reduced ? 0.34 : 0.62, 0, '#857d76',
      svx * 0.25 - ax * 18, svz * 0.25 - az * 18,
      1, null, undefined, svy * 0.25 - ay * 18,
    );
    vfx._c0.set('#ffb464');
    vfx._c1.set('#302a26');
    const coughCount = reduced ? 2 : 4;
    for (let k = 0; k < coughCount; k++) {
      const spread = seedSigned(tgt.id, tick + k, 241) * 0.55;
      const c = Math.cos(spread), s = Math.sin(spread);
      const esp = (18 + seed01(tgt.id, tick + k, 251) * 28) * (0.75 + hullScale * 0.25);
      vfx._spawnParticle(
        aftX, aftZ,
        svx * 0.2 + (az * s - ax * c) * esp,
        svz * 0.2 - (az * c + ax * s) * esp,
        0.30 + k * 0.05, 1.55 * hullScale, 0.3 * hullScale,
        vfx._c0, vfx._c1, 2.2, aftY, 0.5 + svy * 0.2 - ay * esp,
      );
    }
  }


const CRUSH_SPARK_FAN = Object.freeze([-0.7, -0.25, 0.2, 0.65]);

const MINE_STRIKE_SCATTER_FAN = Object.freeze([-0.45, 0.1, 0.6]);

const _bodyReflectOut = { x: 0, z: 0 };

const _hitDrawnBody = { pos: { x: 0, y: 0, z: 0 } };

const _mortalBlowPlan = {
  mortal: false, measured: false, exitX: 0, exitZ: 0, exitRadius: 0,
  flashSize: 0, flashLife: 0, pierceLife: 0, lightSeverity: 'mortal',
};

const _shockwavePose = { x: 0, y: 0, z: 0, rot: 0 };

const _strike = {};

const _struckSpot = { x: 0, z: 0, r: 0, tone: 0 };

const _tumbleVent = { x: 0, y: 0, z: 0, ax: 0, ay: 0, az: 0 };

function isLegacyCollisionReceipt(payload) {
  if (!payload
    || !isCollisionEntityId(payload.aId) || !isCollisionEntityId(payload.bId)
    || String(payload.aId) === String(payload.bId)
    || !payload.pos || !Number.isFinite(payload.pos.x) || !Number.isFinite(payload.pos.z)) return false;
  const hasImpulse = Number.isFinite(payload.impulse) && payload.impulse > 0;
  const hasDeltaMomentum = Number.isFinite(payload.dp) && payload.dp > 0;
  return hasImpulse || hasDeltaMomentum;
}

function isProductionPhysicsImpactReceipt(payload) {
  if (!payload || (payload.backend !== 'rapier-dynamic' && payload.backend !== 'custom')) return false;
  if (payload.consequenceKernelVersion !== 1
    || !Number.isFinite(payload.tick) || payload.tick < 0
    || !isCollisionEntityId(payload.aId) || !isCollisionEntityId(payload.bId)
    || String(payload.aId) === String(payload.bId)
    || !payload.pos || !Number.isFinite(payload.pos.x) || !Number.isFinite(payload.pos.z)
    || !Number.isFinite(payload.impulse) || !(payload.impulse > 0)) return false;
  return true;
}

export function emitLowCollisionContact(vfx, p) {
    if (!vfx._scene || !p || !p.pos) return false;
    const video = vfx.state && vfx.state.settings && vfx.state.settings.video;
    const lowQuality = !!video && (
      video.particleQuality === 'low'
      || video.qualityPreset === 'low'
      || video.qualityPreset === 'integrated'
      || video.qualityPreset === 'igpu60'
    );
    const maxLowContacts = lowQuality ? 6 : 12;
    if ((vfx._frameLowContactEmits | 0) >= maxLowContacts) return false;
    vfx._frameLowContactEmits = (vfx._frameLowContactEmits | 0) + 1;
    // The contact seat can draw and still must not skip the slam class or the scar.
    const seated = vfx._emitCombatContact('contact', p) === true;
    const accessibility = resolveVfxAccessibilityProfile(vfx.state && vfx.state.settings);
    const reduced = accessibility.flashOpacityScale < 1;
    const base = vfx._collisionContactAxis(p);
    const nx = Math.cos(base);
    const nz = Math.sin(base);
    const tx = -nz;
    const tz = nx;
    const serial = vfx._collisionPatternSerial(p);
    // Severity from real exchanged momentum: dp is impulse·impactScale (mass·wu/s), so a full
    // speed hull contact (~8-20k) reads meaningfully hotter than a docking graze (~hundreds).
    // The composed hit and the bespoke spall scale together — a hard bounce throws further.
    const impactDp = Number(p && p.dp) || Math.abs(Number(p && p.impulse)) || 0;
    const severity = Math.max(0.06, Math.min(0.95, 0.06 + impactDp / 14000));
    const mag = 0.7 + severity * 0.9;
    // The receipt's own causality decides its structural band: a player ram outranks an ambient
    // NPC/terrain scrape, and a player-facing contact admits per primitive group.
    const admission = vfx._collisionAdmission(p, severity);
    const playerContact = isPlayerFacingVfxAdmission(admission);
    const matter = sampleCollisionMatter(vfx._contactMatter ||= {},
      collisionVisualEntity(vfx, p.aId, p.aGeneration), collisionVisualEntity(vfx, p.bId, p.bGeneration), p, tx, tz);
    if (matter.filings && vfx._leanEffects && !vfx._tableVfxCulled(p.pos.x, p.pos.z)) {
      const local = vfx._toLocalXZ(p.pos.x, p.pos.z, vfx._spawnLocalXZ);
      spawnCollisionSparks(vfx._leanEffects, local, p, base, reduced, serial, matter.slide, matter.filings);
    }
    // Opposed tangent scars and dust tongues keep the contact axis readable without inventing an
    // outward half-space or escalating a routine solver contact into damage/control/destruction.
    const gate = vfx._spectacleGate('impact', p.pos.x, p.pos.z);
    vfx._noteHullScarFromContact(p, tx, tz, severity);
    if (!seated) {
    for (const side of [-1, 1]) {
      vfx._spawnProjectileTrailStreak(
        p.pos.x + nx * side * 0.06, 0.16, p.pos.z + nz * side * 0.06,
        reduced ? 0.20 : 0.28, 0.05 * mag, (reduced ? 1.1 : 1.8) * mag,
        (reduced ? 0.24 : 0.46) * accessibility.flashOpacityScale,
        '#ead6b8', 0, 0, tx * side, tz * side,
      );
      if (gate.drawSprites) {
        vfx._spawnSprite(SPR_PUFF,
          p.pos.x + nx * side * 0.12, 0.04, p.pos.z + nz * side * 0.12,
          reduced ? 0.36 : 0.52, 0.45 * mag, (reduced ? 1.1 : 1.8) * mag,
          (reduced ? 0.12 : 0.22) * accessibility.flashOpacityScale * gate.peakScale, 0,
          '#786a5b', nx * side * 1.2 * mag, nz * side * 1.2 * mag, 2.2, base,
        );
      }
    }
    }
    // Both bodies met on the same axis. Neither half is an outward normal.
    _impactOpts.vx = matter.vx; _impactOpts.vy = 0; _impactOpts.vz = matter.vz;
    _impactOpts.serial = serial;
    _impactOpts.targetId = matter.targetId;
    _impactOpts.eventClass = collisionEventClass(severity);
    _impactOpts.priority = Math.max(0.3 + severity * 0.4, admission.admissionPriority);
    _impactOpts.hero = false;
    vfx._impactPartialAdmission = playerContact;
    const composed = vfx._composeImpact(
      p.pos.x, matter.height, p.pos.z, nx, 0, nz, false, severity, matter.material, 1.6 * mag, _impactOpts,
    );
    vfx._impactPartialAdmission = false;
    if (!seated && !composed && vfx._leanEffects?.fragments) {
      const local = vfx._toLocalXZ(p.pos.x, p.pos.z, vfx._spawnLocalXZ);
      vfx._leanEffects.fragments.spawnCollisionSpall(local.x, matter.height, local.z, nx, 0.4, nz, reduced ? 6 : 12, matter.material);
    }
    return true;
  }

export function emitBombMaterial(vfx, event, p) {
    if (!vfx._scene || !p?.pos) return false;
    if (!vfx._bombDetonationVfx) vfx._bombDetonationVfx = new BombDetonationVfx(vfx._scene, {
      toLocal: vfx._combatBeamLocalizer || ((x, z, out) => vfx._toLocalXZ(x, z, out)),
    });
    return vfx._bombDetonationVfx.emit(event, p, vfx.state);
  }

export function emitCombatContact(vfx, kind, p) {
    if (!vfx._scene?.add || !p || getLoadSession(vfx.state?.render)?.holds.vfxFrozen === true) return false;
    const pos = p.receipt?.point || p.position || p.pos || vfx._ent(p.targetId ?? p.aId)?.pos;
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return false;
    const player = vfx._ent(vfx.state?.playerId);
    if (player?.pos) {
      const look = tableLookAtDelta(vfx.state, player.pos, pos, _tableLookAtScratch);
      if (!shouldDrawTableVfx(look.x, look.z, vfx._tableVfxDrawWu || tableVfxDrawWuFromState(vfx.state))) return false;
    }
    if (!vfx._combatContactVfx) vfx._combatContactVfx = new CombatContactVfx(vfx._scene, {
      toLocal: vfx._weaponPresenterLocalizer,
    });
    return vfx._combatContactVfx.emit(kind, p, vfx.state);
  }

export function emitContactLight(vfx, contact, pos, kind, opts, priority) {
    const band = vfx._contactLightPriority(kind, opts, priority);
    const owned = contact?.lightSource;
    if (owned) {
      if (sceneLightPool(vfx._scene)?.registry.get(owned.id) !== owned) {
        contact.lightOwner = contact.lightSource = null;
        contact.lightPriority = 0;
      } else if (band <= contact.lightPriority + 1e-6) return true;
    }
    const request = { ...opts, priority: band, contact };
    if (vfx._fanLightOpacity && request.peak != null) request.peak /= vfx._fanLightOpacity;
    const ok = vfx._eventLight(pos, kind, request);
    if (ok && contact) {
      contact.lightOwner = kind;
      contact.lightPriority = band;
    }
    return ok;
  }
