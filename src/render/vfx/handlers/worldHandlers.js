// worldHandlers vfx event handlers, moved out of vfx.js (STRUCT-SPLIT-VFX-HANDLERS-WORLD).
// Zero behaviour change: bodies are the host methods verbatim with this. -> vfx.;
// vfx.js keeps one-line delegates; subscriptions dispatch through them.

import { ActionVfx } from '../../actionVfx.js';
import { EVENT_LIGHT_BUDGET } from '../../dynamicLightPool.js';
import { GHOST_RESOLVE_PRIORITY, ghostColorCss, ghostEscapePlan, ghostEscapePosition, ghostHues, ghostResolvePlan, isGhostEscapeMoment, isGhostRevealMoment } from '../ghostResolveRead.js';
import { HullScorchPool } from '../../weapons/index.js';
import { PLAYER_FACING_CONTACT_PRIORITY_FLOOR, SPR_FLASH, SPR_PUFF, SPR_RING, _arcadeStructuralBurstReq, _impactOpts, hashVfxId, oreColor, weaponImpacts } from './shared.js';
import { SAUCER_ID } from '../../../data/saucer.js';
import { STRUCTURAL_FX_CUE_KIND } from '../../../presentation/cueArbitration.js';
import { WRECK_PING_WINDOW_S, WRECK_RESOLVE_PRIORITY, isWreckResolveMoment, wreckResolvePlan } from '../wreckResolveRead.js';
import { deriveVfxAdmissionMetadata, isPlayerFacingVfxAdmission, normalizeVfxAdmissionPriority } from '../../../presentation/vfxAdmissionPriority.js';
import { fieldSignature } from '../../forceLanguage/catalog.js';
import { gateEmergenceArm } from '../../gateEmergenceRead.js';
import { globalShipMicroMotion } from '../../shipMicroMotion.js';
import { hash32 } from '../../../core/rng.js';
import { impactMaterialForTarget, isQuietRemoval } from '../../../presentation/causalVfxGrammar.js';
import { impactRadiusWU, impactSeverityForAmount } from '../impactFeel.js';
import { isIonStrike } from '../weaponImpactVfx.js';
import { markKindForMaterial } from '../../weapons/contactMarks.js';

import { occupantGenerationOf } from '../../../core/entity.js';
import { presentAnchor, presentBowl, presentBroadside, presentCurve, presentMark, presentPlate, presentTrawl } from '../shipTrickVfx.js';
import { createRamReader } from '../../../presentation/ramPicture.js';
import { readWeaponContact } from '../../combat/impactRead.js';
import { resolveFractureProgress, resolveVeinFracturePattern } from '../../asteroidMotionPresentation.js';
import { resolveImpactPresentationProfile } from '../../vfxProfiles.js';
import { resolveStationSideEventVfxProfile } from '../../stationSideEventVfx.js';
import { resolveStormCrossingBeat } from '../../hazardStormRead.js';
import { resolveStormDepartureBeat } from '../../stormDepartureRead.js';
import { resolveVfxAccessibilityProfile } from '../../vfxAccessibility.js';
import { stopProjectileBody } from '../effectsCause.js';
import { worldNowFor } from '../../worldFrame.js';
export function onArcadeWebGlContextLost(vfx) {
    if (vfx._arcadeStructural && typeof vfx._arcadeStructural.handleContextLost === 'function') {
      vfx._arcadeStructural.handleContextLost();
    } else if (vfx._arcadeStructural && typeof vfx._arcadeStructural.dispose === 'function') {
      vfx._arcadeStructural.dispose();
    }
    vfx._arcadeStructural = null;
  }

export function onProjectileHit(vfx, p) {
    if (vfx._contactReceipt(p)?.bouncePictured && !(p.hullDamage > 0 || p.armorDamage > 0)) {
      stopProjectileBody(vfx._projectileBodies, p.projectileId);
      return;
    }
    // A shield-intercepted bolt has a structural remainder, not a second
    // bare-metal discharge. Seat that remainder once from the settled hit.
    if (!(p?.bolt && p.shieldDamage > 0 && (p.hullDamage > 0 || p.armorDamage > 0))
      || resolveImpactPresentationProfile(p.weaponId, p).mode === 'proximity-burst') {
      // The fallback fan in weaponImpactVfx passes sprite-scaled light peaks.
      const previous = vfx._fanLightOpacity;
      vfx._fanLightOpacity = resolveVfxAccessibilityProfile(vfx.state?.settings).flashOpacityScale;
      try { return weaponImpacts._onProjectileHit.call(vfx, p); }
      finally { vfx._fanLightOpacity = previous; }
    }
    stopProjectileBody(vfx._projectileBodies, p.projectileId);
    if (!vfx._scene) return;
    const target = vfx._ent(p.targetId);
    const hit = vfx._weaponContact = readWeaponContact(p, target, vfx._weaponContact);
    if (!hit.hasPoint || !hit.axisSigned || (target && hit.targetGeneration != null
      && target.occupantGeneration !== hit.targetGeneration)) return;
    const contact = vfx._contactReceipt(p);
    if (contact?.damagePictured) return;
    if (contact) contact.damagePictured = true;
    const profile = resolveImpactPresentationProfile(p.weaponId, p);
    const pos = p.pos ?? p.receipt.point;
    const admission = deriveVfxAdmissionMetadata(p, vfx.state);
    const player = isPlayerFacingVfxAdmission(admission);
    vfx._impactPartialAdmission = player;
    try {
      vfx._composeImpact(pos.x, hit.y + .2, pos.z, hit.nx, hit.ny, hit.nz, true,
        impactSeverityForAmount(hit.solidDamage, profile),
        impactMaterialForTarget(target, hit.hullDamage > 0 ? 'hull' : 'armor'),
        impactRadiusWU(target?.radius || 6, hit.solidDamage, profile), {
          vx: hit.vx, vy: hit.vy, vz: hit.vz, targetId: p.targetId, hero: false,
          serial: hash32(p.projectileId, p.targetId, p.tick),
          priority: Math.max(player ? PLAYER_FACING_CONTACT_PRIORITY_FLOOR : .55, admission.admissionPriority),
        }, isIonStrike(profile));
    } finally {
      vfx._impactPartialAdmission = false;
    }
  }

export function onPresentationCue(vfx, p) {
    if (!vfx._scene || !p) return;
    if (p.id === 'inertFieldPass' || p.kind === 'inertFieldPass') {
      vfx._drawInertFieldPass(p);
      return;
    }
    if (p.id === 'thermal.mark' || p.kind === 'thermalMark') {
      vfx._drawThermalMark(p);
      return;
    }
    // The normalized cue retains measured subsystem identity before the generic adapter drops it.
    if (p.id === 'subsystem.disabled' || p.id === 'subsystem.restored') return;
    // Pin already owns its stake, cable and one retained source on these same receipts.
    if (p.id === 'massSeed.frameLock' || p.id === 'massSeed.collapse') return;
    if (p.lane === STRUCTURAL_FX_CUE_KIND || p.kind === STRUCTURAL_FX_CUE_KIND) {
      vfx._onArcadeStructuralPresentationCue(p);
      return;
    }
    // The travel.cruise.* surface recipes draw cruise. This receipt is for audio and contracts.
    if (typeof p.id === 'string' && p.id.startsWith('cruise.')) return;
    // These phases have an explicit retained surface owner. Do not stack the old generic
    // particle ring/flash on top; deny/interact and unknown field cues keep their normal route.
    if (typeof p.id === 'string' && p.id.startsWith('field.')) {
      const parts = p.id.split('.');
      if (fieldSignature(parts[1]) && (parts[2] === 'deploy' || parts[2] === 'collapse')) return;
    }
    // R3B owns release shape through the paired retained endpoints, destination annulus, and the
    // released body's actual-velocity streak. Keep the normalized cue for camera/audio/UI/caption
    // lanes, but never layer the generic tether ring/particle family over that causal handoff.
    if (typeof p.id === 'string' && p.id.startsWith('tether.release.')) return;
    const particlesRequested = budgetInt(p.particles);
    const lightsRequested = budgetInt(p.lights);
    if (particlesRequested <= 0 && lightsRequested <= 0) return;
    const pos = vfx._presentationPos(p);
    if (!pos) return;

    const style = vfx._presentationStyle(p);
    const radius = vfx._presentationRadius(p);
    const angle = vfx._dirAngle(p.direction, p.sourceId);
    const admissionPriority = normalizeVfxAdmissionPriority(p.admissionPriority);
    const particlesSpawned = particlesRequested > 0
      ? vfx._spawnPresentationParticles(
        p, pos, style, particlesRequested, angle, radius, admissionPriority,
      )
      : 0;
    if (particlesRequested > 0) {
      vfx._spawnPresentationSprite(p, pos, style, radius, admissionPriority);
    }

    const maxLights = Math.min(lightsRequested, EVENT_LIGHT_BUDGET);
    let lightsActivated = 0;
    for (let i = 0; i < maxLights; i++) {
      const off = i - (maxLights - 1) * 0.5;
      const dx = Math.cos(angle + Math.PI / 2) * off * radius * 0.35;
      const dz = Math.sin(angle + Math.PI / 2) * off * radius * 0.35;
      if (vfx._eventLight(
        { x: pos.x + dx, z: pos.z + dz },
        'cue',
        {
          color: style.lightColor || style.color0,
          peak: style.lightPeak,
          decay: style.lightDecay,
          distance: style.lightDistance,
          priority: admissionPriority,
        },
      )) {
        lightsActivated++;
      }
    }

    vfx._presentationCueCount++;
    vfx._presentationParticleCount += particlesSpawned;
    vfx._presentationLightCount += lightsActivated;
    vfx._lastPresentationCue = {
      id: p.id || null,
      lane: p.lane || null,
      material: p.material || 'unknown',
      particlesRequested,
      particlesSpawned,
      lightsRequested,
      lightsActivated,
      flashReduced: !!p.flashReduced,
      admissionPriority,
    };
  }

/** Two cues steer pictures drawn elsewhere: the live seam's pulse, and the sweep down a hull in transit. */
export function onSteeringCue(vfx, p) {
    if (p?.id === 'mining.seam.quality') {
      if (Array.isArray(p.tags) && p.tags.includes('on_seam')) {
        vfx._miningSeamPulseId = p.targetId;
        vfx._miningSeamPulseUntil = (vfx.state && worldNowFor(vfx.state) || 0) + 0.6;
      } else if (vfx._miningSeamPulseId === p.targetId) {
        vfx._miningSeamPulseId = null;
      }
    } else if (p?.id === 'travel.transition.continuity' && !vfx._isReduced()) {
      vfx._transitSweepT = 0;
      vfx._transitSweepSpawned = 0;
    }
  }

export function onDestroyed(vfx, p) {
    // entity:destroyed fires for ALL entities (incl. projectiles/pickups). Only blow up things with
    // meaningful size; projectiles/pickups despawn cleanly. entity:killed already handled ships, so
    // here we cover asteroids/wrecks/drones that never emit entity:killed.
    // Combat marks the cleanup of a station, drone or wreck it already killed.
    // A separate wreck rupture still owns its explosion, even under a reused id.
    // Save restore and new-game boot retire the outgoing roster after clearing transient pools.
    // The intact Counterweight bodies also retire silently after scoring.
    const reason = p?.reason;
    if (isQuietRemoval(reason)) return;
    if (!vfx._scene) return;
    const t = p.type;
    if (reason === 'combat_killed' && (t === 'wreck' || t === 'drone' || t === 'station')) return;
    if (t === 'projectile' || t === 'pickup' || t === 'fx') return;
    if (t === 'ship') return; // ships handled by entity:killed (avoid double explosion)
    vfx._explode(p, false);
  }

export function onArcadeCausalReceipt(vfx, eventName, p) {
    if (!vfx._scene || !p) return false;
    const pos = vfx._posFrom(p, p.targetId ?? p.entityId ?? p.sourceId ?? p.id);
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return false;
    const direction = p.direction || p.dir || null;
    const req = _arcadeStructuralBurstReq;
    req.x = pos.x;
    req.z = pos.z;
    req.y = Number.isFinite(pos.y) ? pos.y : NaN;
    req.classId = 'ordinary';
    req.radius = Math.max(2, Number(p.radius) || Number(p.magnitude) || 4);
    if (direction && Number.isFinite(direction.x) && Number.isFinite(direction.z)) {
      req.dirX = direction.x;
      req.dirZ = direction.z;
      req.hasDir = 1;
    } else {
      req.dirX = 0;
      req.dirZ = 0;
      req.hasDir = 0;
    }
    req.velX = 0;
    req.velY = 0;
    req.velZ = 0;
    req.victimId = p.targetId ?? p.entityId ?? p.sourceId ?? p.id;
    req.axisAngle = 0;
    req.magnitude = Math.max(0.6, Number(p.magnitude) || 1);
    req.dv = 0;
    req.terrain = 0;
    req.hero = 0;
    return vfx._admitAndSpawnArcadeStructural(eventName, p);
  }

export function onArcadeStructuralPresentationCue(vfx, p) {
    const pos = (p && p.position) || vfx._posFrom(p, p && (p.targetId ?? p.sourceId));
    if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return false;
    const direction = p.direction || null;
    const req = _arcadeStructuralBurstReq;
    req.x = pos.x;
    req.z = pos.z;
    req.y = Number.isFinite(pos.y) ? pos.y : NaN;
    req.classId = 'ordinary';
    req.radius = Math.max(2, Number(p.radius) || Number(p.magnitude) || 4);
    if (direction && Number.isFinite(direction.x) && Number.isFinite(direction.z)) {
      req.dirX = direction.x;
      req.dirZ = direction.z;
      req.hasDir = 1;
    } else {
      req.dirX = 0;
      req.dirZ = 0;
      req.hasDir = 0;
    }
    req.velX = 0;
    req.velY = 0;
    req.velZ = 0;
    req.victimId = p.targetId ?? p.sourceId ?? p.id;
    req.axisAngle = 0;
    req.magnitude = Math.max(0.6, Number(p.magnitude) || 1);
    req.dv = 0;
    req.terrain = 0;
    return vfx._admitAndSpawnArcadeStructural('presentation:vfxCue', p);
  }

export function onStationSideEvent(vfx, p) {
    vfx._wakeVfx('stationSideEvents', 'stationOperation');
    const profile = resolveStationSideEventVfxProfile(p && p.kind);
    const from = p && p.from;
    const to = p && p.to;
    if (!profile || !from || !to
      || !Number.isFinite(from.x) || !Number.isFinite(from.z)
      || !Number.isFinite(to.x) || !Number.isFinite(to.z)) return false;

    const eventId = p.eventId == null ? null : String(p.eventId);
    const slots = vfx._stationSideEventSlots;
    if (!slots || !slots.length) return false;
    if (eventId != null) {
      for (let i = 0; i < slots.length; i++) {
        if (slots[i].alive && slots[i].eventId === eventId) return false;
      }
    }

    let station = vfx._ent(p.stationId);
    if (!station && typeof p.stationId === 'string') {
      const numericId = Number(p.stationId);
      if (Number.isFinite(numericId)) station = vfx._ent(numericId);
    }
    // Orbit/crawl paths require their station center. Refuse a phantom local loop if the station
    // vanished on a sector boundary before the renderer saw the event.
    if ((profile.trajectory === 'hull-crawl' || profile.trajectory === 'docking-orbit'
      || profile.trajectory === 'dish-sweep')
      && (!station || !station.pos)) return false;

    let slot = null;
    for (let i = 0; i < slots.length; i++) {
      const index = (vfx._stationSideEventCursor + i) % slots.length;
      if (!slots[index].alive) {
        slot = slots[index];
        vfx._stationSideEventCursor = (index + 1) % slots.length;
        break;
      }
    }
    if (!slot) {
      slot = slots[vfx._stationSideEventCursor];
      vfx._stationSideEventCursor = (vfx._stationSideEventCursor + 1) % slots.length;
    } else {
      vfx._stationSideEventActive++;
    }

    slot.alive = true;
    slot.age = 0;
    slot.duration = Math.max(0.25, Math.min(180,
      Number.isFinite(p.durationS) ? p.durationS : profile.defaultDurationS));
    slot.eventId = eventId;
    slot.stationId = station && station.id != null ? station.id : p.stationId;
    slot.entityId = p.entityIds && p.entityIds.length ? p.entityIds[0] : null;
    slot.kind = profile.id;
    slot.profile = profile;
    slot.bearing = Number.isFinite(p.bearing) ? p.bearing : 0;
    slot.fromX = from.x;
    slot.fromZ = from.z;
    slot.toX = to.x;
    slot.toZ = to.z;
    slot.centerX = station && station.pos ? station.pos.x : (from.x + to.x) * 0.5;
    slot.centerZ = station && station.pos ? station.pos.z : (from.z + to.z) * 0.5;

    vfx._stationSideEventStarts++;
    vfx._lastStationSideEventKind = profile.id;
    vfx._getStationOperationVfx().acceptStation(slot, vfx.state);
    return true;
  }

export function onCeresJobActionReceipt(vfx, receipt) {
    vfx._wakeVfx('ceresJobActions', 'stationOperation');
    if (!vfx._ceresJobActionVfx?.accept(receipt, vfx.state)) return false;
    for (const slot of vfx._ceresJobActionVfx.slots) {
      if (slot.alive && slot.receiptId === receipt.receiptId) {
        vfx._getStationOperationVfx().acceptJob(slot, receipt, vfx.state);
        break;
      }
    }
    return true;
  }

export function onMiningStart(vfx, p) {
    vfx._wakeVfx('miningBeam', 'seamMarkers');
    if (!vfx._miningBeam) {
      if (!vfx._scene) return;
      vfx._initMiningBeam();
    }
    if (!vfx._miningBeam) return;
    const beam = vfx._miningBeam;
    // Retargeting mid-beam must not re-spool: the attack only resets on an inactive -> active edge.
    if (!beam.active) {
      beam.attack = 0; beam.t = 0; beam.sparkAcc = 0.06;
      beam.shaderShared.seed.value = (++beam.serial * 2.399963 + String(p?.targetId || '').length * .71) % 6.283185;
      const player = vfx.helpers?.player?.() || vfx._ent(vfx.state.playerId);
      beam.sourceSocket = player?.view?.root?.getObjectByName?.('SOCKET_Mining_Front') || null;
    }
    beam.shaderShared.stop.value = -1;
    beam.release = 0;
    beam.active = true;
    beam.cutContact = null;
    beam.lip = null;
    beam.chipAt = -1;
    beam.work = 0;
    beam.shaderShared.delivery.value = -10;
    vfx._miningBeam.targetId = (p && p.targetId) || null;
    vfx._miningBeam.verb = (p && p.verb) || 'extract';
    beam.shaderShared.verb.value = beam.verb === 'cut' ? 1 : beam.verb === 'repair' ? 2 : beam.verb === 'transfer' ? 3 : 0;
    const target = p && p.targetId ? vfx._ent(p.targetId) : null;
    beam.targetGeneration = occupantGenerationOf(target);
    beam.sourceGeneration = occupantGenerationOf(vfx.helpers?.player?.() || vfx._ent(vfx.state.playerId));
    let col = '#60d0ff';
    if (vfx._miningBeam.verb === 'cut') {
      col = '#fffaf0';
    } else if (vfx._miningBeam.verb === 'repair') {
      col = '#ffc35c';
    } else if (vfx._miningBeam.verb === 'transfer') {
      col = '#39d0ff';
    } else if (target && target.data) {
      col = oreColor(target.data.typeId);
    }
    vfx._miningBeam.color = col;
    if (vfx._miningBeam.mesh && vfx._miningBeam.mesh.material) vfx._miningBeam.mesh.material.color.set(col);
    if (vfx._miningBeam.glow && vfx._miningBeam.glow.material) vfx._miningBeam.glow.material.color.set(col);
  }

export function onMiningStop(vfx) {
    if (!vfx._miningBeam) return;
    const beam = vfx._miningBeam;
    if (!beam.active) return;
    // Stop feeding immediately; already launched matter clears the chord before the work faces cool.
    beam.active = false;
    beam.release = 1;
    beam.shaderShared.stop.value = beam.t;
  }

export function onBladeStruck(vfx, p) {
    // Any hull can carry a blade (Swarm's Plating 3), so the receipt is the only gate.
    drawRam(vfx, p?.pos && p.impactNormal ? ramsOf(vfx).blade(p) : null);
  }

/** A bare bow has no blade receipt, so its hits are read off the collision's. */
export function onBowHit(vfx, p) {
    drawRam(vfx, p?.pos ? ramsOf(vfx).bow(p, vfx.state.playerId) : null);
  }

const ramsOf = (vfx) => vfx._ramReader || (vfx._ramReader = createRamReader());
function drawRam(vfx, hit) {
    const view = hit && vfx._trickView();
    if (!view) return;
    presentBowl(vfx, view, hit.pos, -hit.dx, -hit.dz, hit.side, hit.stopped, hit.weight);
    // One white flash where the hulls met, as big as what was hit. Drawn over the hulls, not
    // between them, and off the face of whatever stopped the ship.
    const w = hit.weight, off = hit.stopped ? -14 : 6, x = hit.pos.x + hit.dx * off, z = hit.pos.z + hit.dz * off;
    const y = (view.ship.pos.y || 0) + (view.ship.radius || 10) * 0.9;
    vfx._spawnSprite(SPR_FLASH, x, y, z, 0.08 + 0.12 * w, 16 + 44 * w, 30 + 90 * w, 1, 0, '#fff3d6', 0, 0, 1, 0,
      PLAYER_FACING_CONTACT_PRIORITY_FLOOR);
  }

export function onHullTrick(vfx, p) {
    if (p?.trick === 'plate' || p?.trick === 'bow') {
      const view = vfx._trickView();
      if (view) presentPlate(vfx, view, view.ship, p.fresh, p.trick === 'bow');
    } else if (p?.trick === 'trawl') {
      const view = vfx._trickView('Trawl');
      if (view) presentTrawl(vfx, view, p);
    } else if (p?.trick === 'brace') {
      const view = vfx._trickView('Anchor');
      if (view) presentAnchor(vfx, view, view.ship, p);
    } else if (p?.trick === 'broadside') {
      const view = vfx._trickView('Broadside');
      if (view) presentBroadside(vfx, view, view.ship, p);
    } else if (p?.trick === 'mark' || p?.trick === 'curve') {
      const view = vfx._trickView('Mark'), body = view && vfx._ent(p.targetId);
      if (!body?.pos) return;
      if (p.trick === 'mark') return presentMark(vfx, view, body, p.fresh);
      const goal = vfx._ent(p.markId);
      if (goal?.pos) presentCurve(vfx, view, body, goal);
    }
  }

export function onHazardBoundary(vfx, p, entering) {
    vfx._wakeVfx('stormRead', 'stormZones');
    const state = vfx.state;
    if (!state || !p || p.entityId == null) return;
    // Only the player's own hull reads the boundary; NPC zone traffic stays unhurried.
    if (p.entityId !== state.playerId) return;
    const zoneType = String(p.zoneType || '');
    if (!zoneType) return;
    if (!entering) {
      const hadPresence = vfx._stormPresence && vfx._stormPresence[zoneType] != null;
      if (vfx._stormPresence) { delete vfx._stormPresence[zoneType]; vfx._rebuildStormTypes(); }
      // inf-storm-departure: leaving the zone sheds — one last discharge flicker of the
      // zone's own hue drifting OFF the hull, thinner and slower than the entry charge.
      // The sustained static stops with the presence flag; the shed is the goodbye.
      if (!vfx._scene) return;
      const shedPlayer = (vfx.helpers && vfx.helpers.player ? vfx.helpers.player() : vfx._ent(state.playerId));
      if (!shedPlayer || shedPlayer.alive === false || !shedPlayer.pos) return;
      const shedAccess = resolveVfxAccessibilityProfile(state && state.settings);
      const shedReduced = shedAccess.id.includes('motion');
      const shedSimTime = Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : 0;
      const shed = resolveStormDepartureBeat(p, shedSimTime, shedReduced);
      if (!shed) return;
      const shedR = Math.max(4, shedPlayer.radius || 6);
      vfx._c0.set(shed.colorHex); vfx._c1.set(shed.colorHex);
      for (let k = 0; k < shed.angles.length; k++) {
        const a = shed.angles[k];
        vfx._spawnParticle(
          shedPlayer.pos.x + Math.cos(a) * shedR * 1.05,
          shedPlayer.pos.z + Math.sin(a) * shedR * 1.05,
          Math.cos(a) * shed.shedSpeed, Math.sin(a) * shed.shedSpeed,
          shed.lifeS, 1.4, 0.2, vfx._c0, vfx._c1, 1.4, 0.5, 0, a, 1.6,
        );
      }
      if (shedAccess.eventLightPeakScale > 0 && hadPresence) {
        vfx._eventLight({ x: shedPlayer.pos.x, z: shedPlayer.pos.z }, 'impact', {
          severity: shed.lightSeverity,
          color: shed.colorHex,
          peakMul: 0.45 + shed.intensity * 0.3,
        });
      }
      return;
    }
    const intensity = Math.max(0, Math.min(1, Number(p.intensity) || 0));
    vfx._stormPresence = vfx._stormPresence || {};
    vfx._stormPresence[zoneType] = intensity;
    vfx._rebuildStormTypes();
    if (!vfx._scene) return;
    const player = (vfx.helpers && vfx.helpers.player ? vfx.helpers.player() : vfx._ent(state.playerId));
    if (!player || player.alive === false || !player.pos) return;
    const accessibility = resolveVfxAccessibilityProfile(state && state.settings);
    const reduced = accessibility.id.includes('motion');
    const simTime = Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : 0;
    const beat = resolveStormCrossingBeat(p, simTime, reduced);
    if (!beat) return;
    const r = Math.max(4, player.radius || 6);
    for (let k = 0; k < beat.angles.length; k++) {
      const a = beat.angles[k];
      const speed = 13 + beat.intensity * 15;
      vfx._c0.set(beat.colorHex); vfx._c1.set(beat.colorHex);
      vfx._spawnParticle(
        player.pos.x + Math.cos(a) * r * 0.9, player.pos.z + Math.sin(a) * r * 0.9,
        Math.cos(a) * speed, Math.sin(a) * speed,
        0.28 + beat.intensity * 0.22, 1.7, 0.3, vfx._c0, vfx._c1, 2.2, 0.5, 0, a, 2.4,
      );
    }
    if (accessibility.eventLightPeakScale > 0) {
      vfx._eventLight({ x: player.pos.x, z: player.pos.z }, 'impact', {
        severity: beat.lightSeverity,
        color: beat.colorHex,
        peakMul: 0.7 + beat.intensity * 0.5,
      });
    }
  }

export function onFreightLaneWarning(vfx, p) {
    vfx._wakeVfx('freightLane');
    if (!p) return;
    vfx._freightLaneState = {
      laneId: p.stringId ?? p.laneId ?? p.id,
      sectorId: vfx.state?.world?.currentSectorId,
      x0: Number.isFinite(p.x0) ? p.x0 : 0,
      z0: Number.isFinite(p.z0) ? p.z0 : 0,
      x1: Number.isFinite(p.x1) ? p.x1 : 0,
      z1: Number.isFinite(p.z1) ? p.z1 : 0,
      litSince: Number.isFinite(p.t) ? p.t : null,
      blinkHz: Number.isFinite(p.blinkHz) ? p.blinkHz : 2,
    };
  }

export function onJumpArriveGateEmergence(vfx, p) {
    vfx._wakeVfx('gateEmergence');
    const state = vfx.state;
    if (!state || !p || !p.toPos) { vfx._resetGateEmergence(); return; }
    const ents = state.entities;
    const gates = [];
    if (ents && typeof ents.forEach === 'function') {
      ents.forEach((ent) => {
        if (!ent || !ent.data || ent.data.isGate !== true || !ent.pos
          || !Number.isFinite(ent.pos.x) || !Number.isFinite(ent.pos.z)) return;
        if (ent.data.sectorId && p.sectorId && ent.data.sectorId !== p.sectorId) return;
        gates.push({
          id: ent.id,
          pos: ent.pos,
          wormhole: ent.data.isWormhole === true,
          throatR: Number.isFinite(ent.data.dockRadius) ? ent.data.dockRadius
            : (Number.isFinite(ent.radius) ? ent.radius * 2 : 70),
        });
      });
    }
    const accessibility = resolveVfxAccessibilityProfile(state && state.settings);
    const arm = gateEmergenceArm(
      p, gates,
      Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : 0,
    );
    vfx._gateEmergenceReduced = accessibility.id.includes('motion');
    vfx._gateEmergenceLastStep = null;
    if (!arm) { vfx._gateEmergence = null; return; }
    arm.throatR = gates.length ? gates[0].throatR : 70;
    // Match the arm's gate to its entity throat radius (resolveGateEmergenceGate picked it).
    for (const g of gates) {
      if (String(g.id) === arm.gateId) { arm.throatR = g.throatR; break; }
    }
    vfx._gateEmergence = arm;
    if (vfx._scene && accessibility.eventLightPeakScale > 0) {
      vfx._eventLight({ x: arm.x, z: arm.z }, 'impact', {
        severity: 'contact',
        color: arm.hue,
        peakMul: arm.wormhole ? 1.1 : 0.9,
      });
    }
  }

export function onChargeDetonated(vfx, p) {
    vfx._emitJuiceCue('combat.damage.charge', p, 2);
    if (!vfx._scene || !p || !p.pos) return;
    // The charge's same pooled lamp becomes the room pulse; host metadata fixes the fireball
    // size and preserves kicked debris momentum after the simulation removes the charge.
    vfx._ensurePowerFx()?.bomb(p.pos.x, p.pos.z, Math.max(4, Number(p.radius) || 12), p.id ?? p.ownerId, { y: p.pos.y, shoves: p.shoves, hostRadius: p.hostRadius, velocity: p.hostVelocity });
  }

export function onLightBlast(vfx, p) {
    if (vfx._scene && p?.pos) vfx._ensurePowerFx()?.lightBlast(p.pos.x, p.pos.z, p.radius);
  }

export function onAsteroidShatter(vfx, p, chunked) {
    if (!vfx._scene || !p) return;
    let pos = p.pos || null;
    if (!pos && p.chunkId != null) {
      const chunk = vfx._ent(p.chunkId);
      if (chunk && chunk.pos) pos = chunk.pos;
    }
    if (!pos) return;
    const source = vfx._ent(p.chunkId ?? p.id);
    const crystal = (p.material || source?.data?.material) === 'crystal';
    const materialId = crystal ? 'ice' : 'rock';
    const col = crystal ? '#d8f6ff' : oreColor(p.commodityId || p.typeId);
    // IMPACTS: brittle failure. A rock does not explode -- it opens conchoidal cleavage planes in
    // sequence, cold, with the dust lagging behind them. No ignition, no reward firework.
    // Swarm and mining send a terminal cue after the synchronous chunk cues.
    // Only native material fractures also report the surviving count on that cue.
    if (chunked) vfx._shatterParentId = p.parentId;
    const hasChunks = chunked || (Number.isFinite(p.count) && p.count > 0)
      || (p.id != null && p.id === vfx._shatterParentId);
    if (!chunked) vfx._shatterParentId = null;
    const radius = Math.max(3, (Number.isFinite(p.radius) && p.radius)
      || (Number.isFinite(source?.radius) && source.radius) || (chunked ? 4 : 9));
    _impactOpts.splitRadius = hasChunks ? 0 : radius;
    _impactOpts.vx = Number.isFinite(source?.vel?.x) ? source.vel.x : Number.isFinite(p.vel?.x) ? p.vel.x : 0;
    _impactOpts.vy = 0;
    _impactOpts.vz = Number.isFinite(source?.vel?.z) ? source.vel.z : Number.isFinite(p.vel?.z) ? p.vel.z : 0;
    _impactOpts.angVel = Number.isFinite(source?.angVel) ? source.angVel : Number.isFinite(p.angVel) ? p.angVel : 0;
    _impactOpts.rot = Number.isFinite(source?.rot) ? source.rot : Number.isFinite(p.rot) ? p.rot : NaN;
    _impactOpts.serial = hashVfxId('shatter:' + String(p.chunkId ?? p.id ?? p.commodityId));
    _impactOpts.targetId = p.chunkId ?? p.id ?? null;
    _impactOpts.eventClass = chunked ? 'fracture' : undefined;
    _impactOpts.priority = chunked ? 0.5 : 0.66;
    _impactOpts.hero = false;
    const fractured = vfx._composeImpact(
      pos.x, 0.3, pos.z, 0, 0, 1, false,
      chunked ? 0.34 : 0.62, materialId, radius, _impactOpts,
    );
    _impactOpts.angVel = 0; _impactOpts.rot = NaN; _impactOpts.splitRadius = 0;
    if (!fractured && vfx._leanEffects?.fragments) {
      const local = vfx._toLocalXZ(pos.x, pos.z, vfx._spawnLocalXZ);
      vfx._leanEffects.fragments.spawnCollisionSpall(
        local.x, 0.3, local.z, 0, 1, 0, chunked ? 6 : 10, crystal ? 'ice' : p.commodityId || p.typeId,
      );
    }
    vfx._spawnSprite(SPR_FLASH, pos.x, 0.4, pos.z, 0.3, 3.0, 8.0, 0.8, 0.0, col, 0, 0);
    vfx._spawnSprite(SPR_PUFF, pos.x, 0.3, pos.z, 0.9, 3.2, 9.0, 0.4, 0.0, crystal ? '#c2dce8' : col,
      (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6);
    if (vfx._gas) {
      // Granular fracture dust: lumpy, unlit, heavy, and it disperses instead of rising.
      const rock = p.chunkId != null ? vfx._ent(p.chunkId) : null;
      const rockR = Math.max(3, Number(p.radius) || (rock && rock.radius) || 9);
      const h = ((p.chunkId != null ? (p.chunkId | 0) : 0) * 2246822519) >>> 0;
      const angle = ((h & 0xffff) / 0xffff) * Math.PI * 2;
      vfx._gas.emitFractureDust({
        x: pos.x,
        y: 0.3,
        z: pos.z,
        heading: angle,
        severity: chunked ? 0.55 : 0.95,
        scale: rockR * (chunked ? 1.25 : 2.0),
        seed: ((h >>> 16) & 0xffff) / 0xffff,
        occluderX: pos.x,
        occluderY: 0,
        occluderZ: pos.z,
        occluderRadius: rockR * 0.7,
      });
    }
    vfx._eventLight({ x: pos.x, z: pos.z }, 'mining', { severity: 'shatter', color: col });
    vfx._emitJuiceCue(
      chunked ? 'presentation.mining.chunk' : 'presentation.mining.shatter',
      { pos },
      chunked ? 0.8 : 1.2,
    );
  }

export function onWreckResolved(vfx, p) {
    if (!isWreckResolveMoment(p) || !vfx._scene) return;
    const pos = p.pos;
    const reduced = vfx._isReduced();
    const plan = wreckResolvePlan(WRECK_PING_WINDOW_S, reduced);
    vfx._spawnSprite(SPR_RING, pos.x, 0.4, pos.z, plan.landing.ring.life, plan.landing.ring.size0,
      plan.landing.ring.size1, plan.landing.ring.op0, 0.0, plan.landing.ring.color,
      0, 0, 1, null, WRECK_RESOLVE_PRIORITY);
    vfx._spawnSprite(SPR_FLASH, pos.x, 0.5, pos.z, plan.landing.core.life, plan.landing.core.size0,
      plan.landing.core.size1, plan.landing.core.op0, 0.0, plan.landing.core.color,
      0, 0, 1, null, WRECK_RESOLVE_PRIORITY);
    // The marker lamp outlives the beat many times over — one quiet soft body per resolved
    // wreck. It rides the puff family, never a flash: the S8 law caps every flash at 0.2 s,
    // and a lamp is not a flash. All sprites retire on sector change, so the lamp can never
    // haunt the next sector.
    vfx._spawnSprite(SPR_PUFF, pos.x, 0.6, pos.z, plan.marker.life, plan.marker.size0,
      plan.marker.size1, plan.marker.op0, 0.0, plan.marker.color,
      0, 0, 1, null, WRECK_RESOLVE_PRIORITY);
    vfx._eventLight({ x: pos.x, z: pos.z }, plan.light.kind,
      { color: plan.marker.color, peak: plan.light.peak, distance: plan.light.distance });
  }

export function onGhostResolved(vfx, p) {
    if (!isGhostRevealMoment(p) || !vfx._scene) return;
    const contact = p.entityId != null ? vfx._ent(p.entityId) : null;
    const pos = contact && contact.pos && Number.isFinite(contact.pos.x) && Number.isFinite(contact.pos.z)
      ? contact.pos
      : null;
    if (!pos) return;
    const plan = ghostResolvePlan(vfx._isReduced());
    const holo = ghostColorCss(ghostHues().holo);
    vfx._spawnSprite(SPR_FLASH, pos.x, 0.5, pos.z, plan.snap.life, plan.snap.size0,
      plan.snap.size1, plan.snap.op0, 0.0, plan.snap.color, 0, 0, 1, null, GHOST_RESOLVE_PRIORITY);
    vfx._spawnSprite(SPR_PUFF, pos.x, 0.4, pos.z, plan.settle.life, plan.settle.size0,
      plan.settle.size1, plan.settle.op0, 0.0, holo, plan.settle.drift, -plan.settle.drift,
      1, null, GHOST_RESOLVE_PRIORITY);
    vfx._eventLight({ x: pos.x, z: pos.z }, plan.light.kind,
      { color: holo, peak: plan.light.peak, distance: plan.light.distance });
  }

export function onGhostEscaped(vfx, p) {
    if (!isGhostEscapeMoment(p) || !vfx._scene) return;
    const contact = p.entityId != null ? vfx._ent(p.entityId) : null;
    const pos = ghostEscapePosition(p, contact);
    if (!pos) return;
    const plan = ghostEscapePlan(vfx._isReduced());
    const melt = ghostColorCss(ghostHues().melt);
    for (let i = 0; i < GHOST_MELT_FAN.length; i++) {
      const bearing = GHOST_MELT_FAN[i];
      vfx._spawnSprite(SPR_PUFF, pos.x, 0.4, pos.z, plan.dissolve.life, plan.dissolve.size0,
        plan.dissolve.size1, plan.dissolve.op0, 0.0, melt,
        Math.cos(bearing) * plan.dissolve.drift,
        Math.sin(bearing) * plan.dissolve.drift,
        1, null, GHOST_RESOLVE_PRIORITY);
    }
    vfx._eventLight({ x: pos.x, z: pos.z }, plan.light.kind,
      { color: melt, peak: plan.light.peak, distance: plan.light.distance });
  }

export function onEnvironmentDetonated(vfx, p) {
    if (!p?.pos || !Number.isFinite(p.pos.x) || !Number.isFinite(p.pos.z)) return false;
    // This receipt means volatile material actually reacted. Its legacy bomb:exploded
    // alias has no render subscriber; route once into the existing staged fuel rupture.
    // Fuel scrolls and cooling gas replace reactor tongues/hull plates for these bodies.
    return vfx._queueExplosion({ ...p, materialId: 'fuel', type: 'volatile', cause: 'explosive' },
      'ordinary', Math.max(5, Math.min(48, Number(p.radius) || 9)), 'explosive');
  }

export function onSalvageCutComplete(vfx, p) {
    if (!p) return;
    const plate = p.payloadId != null ? vfx._ent(p.payloadId) : null;
    const target = p.targetId != null ? vfx._ent(p.targetId) : null;
    const pos = (plate && plate.pos) || (target && target.pos) || p.pos;
    if (!pos) return;
    vfx._emitJuiceCue('presentation.salvage.plate_release', { pos }, 1);
  }

export function onSalvageCompleted(vfx, p) {
    if (!vfx._scene || !p) return;
    const pos = vfx._posFrom(p, p.wreckId != null ? p.wreckId : null);
    if (!pos) return;
    vfx.bus.emit('audio:cue', {
      id: 'sfx_salvage_plate',
      position: { x: pos.x, z: pos.z },
      gain: 0.7,
    });
  }

export function onActionVfx(vfx, name, payload) {
    if (!vfx._scene) return false;
    if (name === 'bombs:detonated' && vfx._bombFlashDropped(payload)) return false;
    // A second, generic ignition would lag behind the jets during a fast dash.
    if (name === 'ship:boostPreKick' && payload?.shipId != null && payload.shipId === vfx.state?.playerId
        && (vfx._energy?.plasmaStream || vfx._openingPlayerPlasma)
        && vfx._ent(payload.shipId)?.data?.defId !== SAUCER_ID) return false;
    vfx._noteCauseSilhouette(name, payload);
    if (!vfx._actionVfx) {
      // A missing pre-cook warm must not compile a brand-new batch inside a presented flight
      // frame. The receipt is cosmetic; skip it for this tick rather than brick the picture.
      if (vfx.state && vfx.state.mode === 'flight') return false;
      vfx._actionVfx = new ActionVfx(vfx._scene,
        vfx._combatBeamLocalizer || ((x, z, out) => vfx._toLocalXZ(x, z, out)));
    }
    const drawn = vfx._actionVfx.emit(name, payload, vfx.state);
    if (drawn && payload?.id === 'mining.rich_core.completed') richCorePayout(vfx, payload);
    return drawn;
  }

/** Loose ore and light off the opened core. The composed harvest draws the rock's own face. */
function richCorePayout(vfx, p) {
    const pos = vfx._posFrom(p, p.targetId);
    if (!pos) return;
    vfx._eventLight(pos, 'vein', { severity: 'payout' });
    if (vfx._isReduced()) return;
    vfx._c0.set('#d7e6ff'); vfx._c1.set('#8d66ff');
    const count = Math.max(6, Math.min(12, Math.round(8 * (vfx._burst || 1))));
    for (let k = 0; k < count; k++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 7 + Math.random() * 12;
      vfx._spawnParticle(pos.x, pos.z, Math.cos(a) * speed, Math.sin(a) * speed,
        0.65 + Math.random() * 0.3, 3.0, 0.45, vfx._c0, vfx._c1, 1.6, pos.y || 0, 3 + Math.random() * 4);
    }
  }

export function onHaulSlam(vfx, p) {
    if (p?.victimId == null) return;
    const presented = worldNowFor(vfx.state);
    const now = Number.isFinite(presented) ? presented : (vfx._t || 0);
    globalShipMicroMotion.showSlammedWreck(p.memberId, now);
    for (let i = 0; i < vfx._detonationCount; i++) {
      const rec = vfx._pendingDetonations[i];
      if (rec.p.id !== p.victimId) continue;
      rec.at = 0;
      return;
    }
    // The kill waits for the picture to reach its tick, so this is usually told first.
    const victims = vfx._slamVictims ??= new Map();
    for (const [id, until] of victims) if (until <= now) victims.delete(id);
    victims.set(p.victimId, now + SLAM_NOTE_S);
  }

export function onMiningTick(vfx, p) {
    if (!vfx._scene) return;
    const beam = vfx._miningBeam;
    if (beam?.active && p?.sourceEntityId === vfx.state.playerId && p.targetId === beam.targetId
      && Number.isFinite(p.contactLocal?.x) && Number.isFinite(p.contactLocal?.z)) {
      if (beam.targetGeneration !== occupantGenerationOf(vfx._ent(p.targetId))) return;
      const cut = beam.cutContact ??= {};
      cut.x = p.contactLocal.x;
      cut.z = p.contactLocal.z;
      cut.dy = p.contactPos?.y == null ? 0 : p.contactPos.y - (vfx._ent(p.targetId)?.pos?.y ?? 1.5);
      beam.lastCut = beam.t;
      if (p.contactPos) {
        const lip = beam.lip ??= {};
        lip.x = p.contactPos.x; lip.z = p.contactPos.z;
        lip.y = p.contactPos.y ?? vfx._ent(p.targetId)?.pos?.y ?? .3;
      }
      beam.work = p.seamHit ? Math.min(1, .36 + (p.cutBonusPct || 0) / 100) : 0;
      // The drill can report work on every fixed step, including several
      // in one picture. Follow every bite, spend debris once per chip.
      if (beam.t < beam.chipAt) return;
      beam.chipAt = beam.t + (p.seamHit ? .069 : .112);
    }
    const pos = vfx._posFrom(p, null);
    if (!pos) return;
    const col = oreColor(p.oreType);
    // A cutting contact, not a fountain: a brief tangential heat fan supported by solid
    // mineral chips and the existing fracture steam/scar. Matter has its own lit owner below.
    const miner = (p && (p.sourceEntityId || p.droneId || p.entityId) && vfx._ent(p.sourceEntityId || p.droneId || p.entityId))
      || (vfx.helpers && vfx.helpers.player ? vfx.helpers.player() : vfx._ent(vfx.state.playerId));
    const targetId = p.targetId ?? (miner?.id === vfx.state.playerId ? vfx._miningBeam?.targetId : null);
    let backA = null;
    if (miner && miner.pos) {
      const dx = miner.pos.x - pos.x, dz = miner.pos.z - pos.z;
      if (dx * dx + dz * dz > 1) backA = Math.atan2(dz, dx);
    }
    const rock = targetId != null ? vfx._ent(targetId) : null;
    const height = pos.y ?? rock?.pos?.y ?? .3;
    const spin = rock?.angVel || 0;
    const vx = (rock?.vel?.x || 0) - spin * (pos.z - (rock?.pos?.z ?? pos.z));
    const vz = (rock?.vel?.z || 0) + spin * (pos.x - (rock?.pos?.x ?? pos.x));
    const seedBase = hash32(p.sourceEntityId, targetId, p.tick ?? vfx.state?.tick);
    const pick = (seedBase & 255) / 255;
    const rich = p.seamHit === true;
    const pool = vfx._leanEffects;
    if (pool && !vfx._tableVfxCulled(pos.x, pos.z)) {
      const local = vfx._toLocalXZ(pos.x, pos.z, vfx._spawnLocalXZ);
      const count = vfx._isReduced() ? 2 : p.seamHit === false ? 3 : 5;
      for (let i = 0; i < count; i++) {
        const seed = hash32(p.sourceEntityId, targetId, p.tick ?? vfx.state?.tick, i);
        const jitter = (seed & 255) / 255;
        const a = backA == null ? jitter * Math.PI * 2
          : backA + ((i < 3) === (pick < .5) ? .78 : -.54) + (jitter - .5) * .66;
        const speed = 16 + ((seed >>> 8) & 255) / 255 * 18;
        pool.spawnSpark(local.x, height, local.z, vx + Math.cos(a) * speed, 2 + i * jitter, vz + Math.sin(a) * speed, seed);
      }
    }
    // Keep the hot point at the bite. The colder dust is already free.
    vfx._spawnSprite(SPR_FLASH, pos.x, height, pos.z, .095, rich ? 2.4 : 1.6, rich ? 4.8 : 3, .64, 0, col, vx, vz);
    const out = (backA ?? 0) + (pick - .5) * 1.3;
    vfx._spawnSprite(SPR_PUFF, pos.x, height, pos.z, .39 + .19 * pick, 1.3, 3.8, .37, 0, col,
      vx + Math.cos(out) * 9, vz + Math.sin(out) * 9);
    // A steam jet inherits the velocity at its rotating vein.
    const steamTargetId = targetId;
    const steamRock = rock;
    if (steamRock && steamRock.pos) {
      const rd = steamRock.data || {};
      const fracture = resolveFractureProgress(
        Number.isFinite(rd.oreHP) ? rd.oreHP : steamRock.hull,
        Number.isFinite(rd.oreHPMax) ? rd.oreHPMax : steamRock.hullMax,
      );
      if (fracture > 0.05) {
        const pattern = resolveVeinFracturePattern(steamTargetId, fracture, _veinPatternScratch);
        const rockR = steamRock.radius || 8;
        const nSteam = vfx._isReduced() ? 1 : 1 + Math.floor(fracture * 1.999);
        for (let k = 0; k < nSteam; k++) {
          const vein = pattern.veins[(k + (seedBase >>> 8)) % pattern.veins.length];
          if (vein.open <= 0.05) continue;
          const angle = vein.angle + (rock.rot || 0);
          const vdx = Math.cos(angle), vdz = Math.sin(angle);
          const rim = rockR * .92;
          const vent = 5 + fracture * (6 + pick * 4);
          vfx._spawnSprite(SPR_PUFF,
            rock.pos.x + vdx * rim, height, rock.pos.z + vdz * rim,
            .48 + pick * .26,
            0.9 + fracture * 1.1, 2.8 + fracture * 2.2,
            0.28 + vein.open * 0.22, 0.0, '#e8f2f8',
            (rock.vel?.x || 0) + vdx * vent - spin * vdz * rim,
            (rock.vel?.z || 0) + vdz * vent + spin * vdx * rim);
        }
      }
    }
    // Strong ore-tinted dynamic light at contact — brighter, wider
    vfx._eventLight({ x: pos.x, z: pos.z }, 'mining', { severity: 'contact', color: col });
    if (vfx._leanEffects?.fragments) {
      const local = vfx._toLocalXZ(pos.x, pos.z, vfx._spawnLocalXZ);
      const nx = backA != null ? Math.cos(backA) : 0;
      const nz = backA != null ? Math.sin(backA) : 1;
      const motion = vfx._miningMotion ??= {};
      motion.vx = vx; motion.vz = vz;
      vfx._leanEffects.fragments.spawnMiningEjecta(local.x, height, local.z, nx, .4, nz, rich ? 6 : 4, p.oreType, motion);
    }
    // IMPACTS: the worked face. A CUT has no ignition beat anywhere in its sheet -- the heat is the
    // cut, not a fire -- and its two ejecta beats stage so the second is slower and duller than the
    // first, which is what makes the face read as PROGRESSING. The normal points at the tool, which
    // is a real signed direction, so the chips leave toward it and never into the rock. This adds
    // no radial reward flash of any kind.
    if (backA != null) {
      _impactOpts.vx = vx; _impactOpts.vy = 0; _impactOpts.vz = vz;
      _impactOpts.serial = seedBase;
      _impactOpts.targetId = targetId ?? null;
      _impactOpts.eventClass = 'cut';
      _impactOpts.priority = 0.4;
      _impactOpts.hero = false;
      vfx._composeImpact(
        pos.x, height, pos.z, Math.cos(backA), 0, Math.sin(backA), true,
        0.1, 'rock', 2.4, _impactOpts,
      );
    }
    // Carve a molten work-face into the rock at a slow cadence. The shared 32-scar ring
    // absorbs combat and mining together, oldest first. Each miner's receipt names its own
    // worked body so drone cuts stay attached to that moving rock.
    if (vfx._weaponPresenter && typeof vfx._weaponPresenter.stampMiningScar === 'function') {
      const simTime = vfx.state && Number.isFinite(worldNowFor(vfx.state)) ? worldNowFor(vfx.state) : null;
      const now = simTime != null ? simTime : (vfx._t || 0);
      if (!Number.isFinite(vfx._miningScarAt)) vfx._miningScarAt = -10;
      if (now - vfx._miningScarAt >= 0.6) {
        vfx._miningScarAt = now;
        const scarLocal = vfx._toLocalXZ(pos.x, pos.z, vfx._spawnLocalXZ);
        const nx = backA != null ? Math.cos(backA + Math.PI) : 0;
        const nz = backA != null ? Math.sin(backA + Math.PI) : 1;
        // IMPACTS: a mined face is chipped rock, not molten metal. The scar pool now takes a mark
        // kind; `gouge` gives a dark rim around a fresh pale face with radial cracks, and the
        // fracture channel grows the crack count as the body is worked down.
        // The presenter forwards these material/progress values to HullScorchPool so the scar's
        // surface and crack pattern follow the worked rock rather than defaulting to a hull scorch.
        const scarRock = targetId != null ? vfx._ent(targetId) : null;
        const scarData = (scarRock && scarRock.data) || {};
        const scarFracture = scarRock
          ? resolveFractureProgress(
            Number.isFinite(scarData.oreHP) ? scarData.oreHP : scarRock.hull,
            Number.isFinite(scarData.oreHPMax) ? scarData.oreHPMax : scarRock.hullMax,
          )
          : 0;
        vfx._weaponPresenter.stampMiningScar(
          targetId, scarLocal.x, height, scarLocal.z, nx, 0.4, nz, 1.7, 1.0,
          markKindForMaterial('rock'),
          scarFracture,
        );
      }
    }
  }

export function onMiningYield(vfx, p) {
    if (!vfx._scene) return;
    let pos = vfx._posFrom(p, null);
    if (!pos) return;
    const col = oreColor(p.commodityId);
    const qty = p.qty || 1;
    // Mining reports the centre of the deposit. Use the current bite only
    // for that miner, that body and that cut. Free drops still own their
    // trip through space. No delivery pulse for a full hold or loose ore.
    const beam = vfx._miningBeam;
    let rock = null;
    if (beam?.active && beam.verb === 'extract' && p.minerId != null && p.minerId === vfx.state.playerId
        && beam.lip && beam.t - beam.lastCut <= .14) {
      const body = vfx._ent(beam.targetId);
      if (body?.alive && body.pos && occupantGenerationOf(body) === beam.targetGeneration
          && (p.targetId != null ? p.targetId === body.id : Math.hypot(pos.x-body.pos.x, pos.z-body.pos.z) <= (body.radius || 8))) {
        rock = body;
        pos = beam.lip;
        if (p.acceptedAmount > 0 && beam.t - beam.shaderShared.delivery.value >= .24) {
          beam.shaderShared.delivery.value = beam.t;
        }
      }
    }
    const y = pos.y ?? .3, spin = rock?.angVel || 0;
    const vx = (rock?.vel?.x || 0) - spin * (pos.z - (rock?.pos?.z ?? pos.z));
    const vz = (rock?.vel?.z || 0) + spin * (pos.x - (rock?.pos?.x ?? pos.x));
    vfx._spawnSprite(SPR_FLASH, pos.x, y, pos.z, .17, 2.4, 4.8, .76, 0, col, vx, vz);
    vfx._spawnSprite(SPR_PUFF, pos.x, y, pos.z, .54, 2.5, 5.8, .41, 0, col, vx, vz);
    if (vfx._gas) {
      const rockPos = rock?.pos || null;
      const rockR = Math.max(3, (rock && rock.radius) || 8);
      vfx._gas.emitFractureDust({
        x: pos.x,
        y,
        z: pos.z,
        heading: rockPos ? Math.atan2(pos.z - rockPos.z, pos.x - rockPos.x) : 0,
        severity: Math.min(1, 0.32 + qty * 0.07),
        scale: rockR * 0.95,
        seed: (((qty * 2654435761) >>> 16) & 0xffff) / 0xffff,
        occluderX: rockPos ? rockPos.x : pos.x,
        occluderY: 0,
        occluderZ: rockPos ? rockPos.z : pos.z,
        occluderRadius: rockR * 0.9,
      });
    }
    vfx._eventLight({ x: pos.x, z: pos.z }, 'mining', { severity: 'yield', color: col });
    if (vfx._leanEffects?.fragments) {
      const local = vfx._toLocalXZ(pos.x, pos.z, vfx._spawnLocalXZ);
      const direction = rock ? Math.atan2(pos.z - rock.pos.z, pos.x - rock.pos.x) : 0;
      // A drone tick may have reused the scratch vector since this cut.
      const motion = rock && (vfx._miningMotion ??= {});
      if (motion) { motion.vx = vx; motion.vz = vz; }
      vfx._leanEffects.fragments.spawnMiningEjecta(local.x, y, local.z,
        rock ? Math.cos(direction) : 0, rock ? .34 : 1, rock ? Math.sin(direction) : 0,
        Math.min(12, 4 + qty), p.commodityId, motion);
    }
  }


const GHOST_MELT_FAN = Object.freeze([0.4, 1.9, 3.4, 4.9]);

const SLAM_NOTE_S = 2;

const _veinPatternScratch = {
  axisAngle: 0,
  swell: 0,
  veins: [{ angle: 0, open: 0 }, { angle: 0, open: 0 }, { angle: 0, open: 0 }],
};

function budgetInt(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.max(0, Math.floor(n));
}