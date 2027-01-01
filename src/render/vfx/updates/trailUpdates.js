// Per-frame trail update passes, moved out of vfx.js (STRUCT-SPLIT-VFX-UPDATES).
// Verbatim; vfx.js keeps one-line delegates so per-frame order is unchanged.

import * as THREE from 'three';
import { resolveSteeringView } from '../../../systems/racingSteer.js';
import { createCeresWorkfleetPlumeBatch, ceresWorkfleetPropulsionAwake, isCeresWorkfleetPropulsion } from '../../ceresWorkfleetVisuals.js';
import { createEnergyVolume } from '../../energy/energyMaterials.js';
import { createLatchNinePlumeBatch, latchNinePropulsionAwake } from '../../latchNineVisuals.js';
import { readPresentedPose } from '../../presentedFrameRecord.js';
import { wreckMountRoot, wreckOutlet } from '../../salvageSeams.js';
import {
  SEEKER_TELL_COLOR_OTHER, SEEKER_TELL_COLOR_YOU, SEEKER_TELL_COLOR_RETURNED,
  SEEKER_TELL_GAIN_OTHER, SEEKER_TELL_GAIN_YOU, SEEKER_TELL_GAIN_RETURNED,
  SEEKER_TELL_LIFE_S, SEEKER_TELL_MAX_RANGE_WU, SEEKER_TELL_REDUCED_PERIOD_MUL, SEEKER_TELL_MAX_ACTIVE,
  seekerSampleTimeToImpact, seekerUrgencyAt, seekerTellDangerTone, seekerTellLit, seekerTellPhase, seekerTellReturned, seekerTellSizes,
} from '../../seekerTell.js';
import { PLAYER_PLASMA_STREAM_RECIPE, PLAYER_RETRO_VOLUME_RECIPE } from '../../thruster/recipes/plasmaStreamRecipe.js';
import { resolveThrusterRecipes } from '../../thruster/recipes/registry.js';
import { ContinuousPlumeSystem } from '../../thruster/systems/continuousPlume.js';
import { FLEET_MAX_SHIPS, FLEET_SOCKETS_PER_SHIP, FamilyProductionFleet } from '../../thruster/systems/familyFleet.js';
import { PlasmaStreamSystem } from '../../thruster/systems/plasmaStream.js';
import { PlayerRetroJets, reverseNeedleEmissionAllowed, applyPlayerRetroVolume } from '../../thruster/systems/playerRetroVolume.js';
import { readOwnedExceptionalSpeed } from '../../velocityLanguage.js';
import { buildProjectileTrailSpawnPlan } from '../../vfxProfiles.js';
import { BODY_TIER_FIRE, bodyDamageTier, tierEmitRates, BODY_TIER_SPARKS, seed01, seedSigned } from '../bodyHitRead.js';
import { stepProjectileBody, pilotMainCommand, plumeAchievedPicture } from '../effectsCause.js';
import { loadKestrelThrusterTextures, BOOST_BURST_NOZZLE_CLEARANCE, DYING_FIRE_AT, DYING_SPARK_AT, DYING_STAGED_CAP, PROJECTILE_TRAIL_DIAG_CLASSES, RIBBON_DISCONTINUITY_MAX_WU, RIBBON_NPC_OWNER_CAP, SHIP_MANEUVER_VFX_HELPERS, SPR_COMBUSTION, SPR_FLASH, SPR_PUFF, _trailDrawnBody, hashVfxId, masslineReleaseFlashReduced, richEngineTrailsEnabled, socketViewFor, thrusterSocketFor } from '../handlers/shared.js';
import { createSideJets } from '../sideJets.js';
import { collectHullWounds, resolveWoundBeat, woundWorldPoint } from '../woundSmoke.js';
import { resolvePropulsionProfile } from '../../../core/flight/propulsionCatalog.js';
import { indexedTypeScan } from '../../../world/livingWorldViews.js';

import { explosionPattern01, explosionPatternSigned } from '../../combat/phasedExplosions.js';
import { ENGINE_WASH_RANGE_WU, engineWashEmitPayload, engineWashSlot, prepareEngineWashEmitter, shouldEmitEngineWash, writeEngineWashHit } from '../../engineWash.js';
import { drawnBody } from '../../frameView.js';
import { resolveHullDustWakePlan, sampleHullDisplacement } from '../../hullDustWake.js';

import { globalShipMicroMotion } from '../../shipMicroMotion.js';
import { pitchPresentationEpoch, shipPitchCandidates } from '../../shipPitchPresentation.js';
import { collectStatusAttachedVictims, statusAttachedCadence } from '../../statusAttachedVfx.js';
import { THRUSTER_DEADBAND, THRUSTER_ROLES, allocateThrusters, buildCommandedWrench, resolveHullThrusterLayout } from '../../thruster/thrusterAllocator.js';
import { motionReducedFromSettings, resolveVfxAccessibilityProfile } from '../../vfxAccessibility.js';


import { collectManeuverEmitters, emitTumbleTrail, ignitionPose } from '../shipManeuverVfx.js';
import { hash32 } from '../../../core/rng.js';
import { SAUCER_ID } from '../../../data/saucer.js';

import { HULL_COOLING_S, bindHullRupture } from '../../hullHitFlash.js';

import { npcPropulsionVisible } from '../../npcPropulsionOwnership.js';
import { presentedAnchorRot, presentedAnchorXZ } from '../../presentedAnchor.js';
import { TABLE_TRAIL_TIER as TRAIL_TIER, tableVfxDrawWuFromState } from '../../tabletopPolicy.js';
import { BODY_SOCKET_ROLES } from '../../thruster/bodySockets.js';


import { worldNowFor } from '../../worldFrame.js';

import { projectDamagePoint } from '../damagedPortVfx.js';


import { resolveWreckAgeS, wreckBurnPicture } from '../wreckAftermathState.js';
export function updateDyingHulls(vfx, dt) {
    const list = vfx._dyingHulls;
    if (!list || !list.length || !vfx._scene) return;
    const now = Number.isFinite(vfx.state && worldNowFor(vfx.state)) ? worldNowFor(vfx.state) : (vfx._t || 0);
    const reduced = vfx._isReduced();
    const cadence = reduced ? DYING_TRAIL_CADENCE_REDUCED_S : DYING_TRAIL_CADENCE_S;
    for (let i = list.length - 1; i >= 0; i--) {
      const d = list[i];
      const wreck = vfx._ent(d.wreckId);
      if (!wreck || wreck.alive === false || !wreck.pos || now > d.ruptureAt + HULL_COOLING_S
          || (d.generation != null && d.generation !== wreck.occupantGeneration)) {
        list.splice(i, 1);
        continue;
      }
      const progress = Math.max(0, Math.min(1, (now - d.startedAt) / d.windowS));
      // List order is begin order: the first DYING_STAGED_CAP hulls are staged (full recipe),
      // any beyond keep smoke only.
      const staged = i < DYING_STAGED_CAP;
      if (staged && now <= d.ruptureAt) {
        const root = vfx.state.render?.meshes?.get(d.wreckId);
        if (root) bindHullRupture(root, wreck, d);
      }
      d.acc += dt;
      if (d.acc >= cadence) {
        d.acc = 0;
        // Smoke from t0, on the damage-stages seam: wounded (~22%) at the start of the window,
        // "death's door" by the end.
        vfx._emitDamageSmoke(wreck, 0.22 * (1 - progress), cadence);
        // Venting sparks join once the failure is a third through its window (staged hulls
        // only): a short hot sputter off the stern every fourth smoke cadence.
        d.ventIndex = (d.ventIndex || 0) + 1;
        if (!reduced && staged && progress >= DYING_SPARK_AT && (d.ventIndex & 3) === 0) {
          vfx._emitDyingSputter(wreck);
        }
        // VANQUISH-1 fire licks, now staged: from DYING_FIRE_AT of the window they lick out of
        // the breach and keep growing (size, life, whitening) to the rupture, rather than
        // waiting for one clean burst at the end or burning from the first second. One narrow
        // pooled combustion card every other smoke cadence keeps the flame attached to the
        // moving, tumbling wreck; the pattern is keyed to the wreck id, so replaying the same
        // kill licks in the same places.
        d.fireIndex = (d.fireIndex || 0) + 1;
        if (!reduced && staged && progress >= DYING_FIRE_AT && (d.fireIndex & 1) === 0) {
          const serial = hashVfxId(d.wreckId);
          const r = Math.max(2, wreck.radius || 4);
          const heading = Number.isFinite(wreck.rot) ? wreck.rot : 0;
          const side = explosionPattern01(serial, 'ignition', d.fireIndex, 91) < 0.5 ? -1 : 1;
          const seamAngle = heading + side * (Math.PI * 0.5)
            + explosionPatternSigned(serial, 'ignition', d.fireIndex, 92) * 0.55;
          const lip = wreckOutlet(vfx.state, wreck, seamAngle - heading, vfx._frameMembrane);
          if (lip === false) continue;
          const outAngle = (lip ? Math.atan2(lip.dz, lip.dx) : seamAngle)
            + explosionPatternSigned(serial, 'ignition', d.fireIndex, 93) * 0.34;
          const ox = Math.cos(seamAngle), oz = Math.sin(seamAngle);
          const vx = wreck.vel && Number.isFinite(wreck.vel.x) ? wreck.vel.x : 0;
          const vz = wreck.vel && Number.isFinite(wreck.vel.z) ? wreck.vel.z : 0;
          const tierScale = d.tier === 'capital' ? 1.35 : (d.tier === 'heavy' ? 1.15 : 0.9);
          const px = wreck.pos.x + ox * r * (0.34 + explosionPattern01(serial, 'ignition', d.fireIndex, 94) * 0.22);
          const pz = wreck.pos.z + oz * r * (0.34 + explosionPattern01(serial, 'ignition', d.fireIndex, 95) * 0.22);
          const outward = (4 + explosionPattern01(serial, 'ignition', d.fireIndex, 96) * 8) * tierScale;
          const horizontal = lip ? Math.hypot(lip.dx, lip.dz) : 1;
          vfx._spawnSprite(SPR_COMBUSTION, lip?.x ?? px, lip?.y ?? ((wreck.pos.y || 0) - .42), lip?.z ?? pz,
            0.20 + progress * 0.10,
            r * 0.09 * tierScale, r * (0.24 + progress * 0.12) * tierScale,
            0.48 + progress * 0.18, 0, progress > 0.85 ? '#fff0bd' : '#ff8f32',
            vx * 0.58 + Math.cos(outAngle) * outward * horizontal,
            vz * 0.58 + Math.sin(outAngle) * outward * horizontal,
            2.25, outAngle, undefined, (wreck.vel?.y || 0) * .58 + (lip?.dy || 0) * outward);
        }
      }
    }
  }

export function updateHullDustWake(vfx) {
    const state = vfx.state;
    if (!state) return false;
    const palette = state.render && state.render.sectorPalette;
    if (!palette) return false;
    const player = (vfx.helpers && vfx.helpers.player ? vfx.helpers.player() : vfx._ent(state.playerId));
    if (!player || player.alive === false || !player.pos || !player.vel) return false;
    if (player.flags && player.flags.docked) return false;
    const simTime = worldNowFor(state);
    const sample = vfx._hullDustSample ||= {};
    if (!sampleHullDisplacement(sample, player, player.pos, simTime)) return false;
    const { vx, vz } = sample;
    if (vx === 0 && vz === 0) return false;
    const accessibility = resolveVfxAccessibilityProfile(state && state.settings);
    const reduced = accessibility.id.includes('motion');
    const plan = resolveHullDustWakePlan({
      velX: vx, velZ: vz,
      maxSpeed: player.maxSpeed,
      palette, simTime, reducedMotion: reduced,
      lastStep: vfx._hullDustWakeLastStep,
    });
    if (!plan) return false;
    vfx._hullDustWakeLastStep = plan.step;
    const r = Math.max(4, player.radius || 6);
    const heading = Math.atan2(vz, vx);
    const cosH = Math.cos(heading);
    const sinH = Math.sin(heading);
    vfx._c0.set(plan.dustHex); vfx._c1.set(plan.dustHex);
    for (const grain of plan.grains) {
      // Spawn at the flank (perpendicular to travel), a step behind the nose — the comb.
      const sx = player.pos.x + (-sinH) * grain.lateral * r * 0.6 - cosH * r * 0.6;
      const sz = player.pos.z + (cosH) * grain.lateral * r * 0.6 - sinH * r * 0.6;
      vfx._spawnParticle(
        sx, sz,
        grain.vx * grain.speedMul, grain.vz * grain.speedMul,
        plan.lifeS, 1.4, 0.25, vfx._c0, vfx._c1, 1.2, 0.4, 0, heading, 1.8,
      );
    }
    return true;
  }

export function updateEngineWash(vfx) {
    const gas = vfx._suppressBreakupGas ? null : vfx._gas;
    const state = vfx.state;
    if (!gas || !state || !state.entities || !state.entities.get) return false;
    const slot = engineWashSlot(worldNowFor(state));
    const rows = vfx._ensurePresentedSockets().rows;
    const slots = vfx._engineWashSlots ??= new Map();
    const emitters = vfx._engineWashEmitters ??= [];
    let candidates = 0, count = 0;
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < rows.length && candidates < 8; i++) {
      const row = rows[i];
      const e = row?.entity;
      if (!row?.alive || !e || e.alive === false || e.flags?.docked || !(row.driveValue > 0.3)
          || !Number.isFinite(e.pos?.x) || !Number.isFinite(e.pos?.z)) continue;
      if (e.id === state.playerId ? state.ui?.docked === true
        : !(row.propulsionVisible ??= npcPropulsionVisible(state, e, vfx._scene))) continue;
      // The first eight working drives own the slots, including spent ones.
      if (!candidates && slots.size > 48) slots.clear();
      const id = e.id ?? candidates;
      candidates++;
      if (slots.get(id) === slot || !shouldEmitEngineWash(row.driveValue, slot, id)) continue;
      const emitter = prepareEngineWashEmitter(e, row.driveValue, emitters[count] ??= {});
      emitter.id = id;
      const range = ENGINE_WASH_RANGE_WU + e.radius * 2;
      emitter.rangeSq = range * range;
      minX = Math.min(minX, emitter.ex);
      minZ = Math.min(minZ, emitter.ez);
      maxX = Math.max(maxX, emitter.ex);
      maxZ = Math.max(maxZ, emitter.ez);
      count++;
    }
    if (!count) return false;
    const contact = vfx._engineWashContact ??= {};
    const payload = vfx._engineWashPayload ??= {};
    let emitted = 0;
    // Reject distant surfaces once for the whole group. A possible contact
    // still gets the exact individual distance test in original bucket order.
    for (const bucketName of ENGINE_WASH_BUCKETS) {
      const bucket = indexedTypeScan(state, bucketName);
      if (!Array.isArray(bucket)) continue;
      for (let i = 0; i < bucket.length; i++) {
        const surf = bucket[i];
        if (!surf || surf.alive === false || !surf.pos) continue;
        const x = surf.pos.x;
        if (!Number.isFinite(x) || minX - x > ENGINE_WASH_RANGE_WU || x - maxX > ENGINE_WASH_RANGE_WU) continue;
        const z = surf.pos.z;
        if (!Number.isFinite(z) || minZ - z > ENGINE_WASH_RANGE_WU || z - maxZ > ENGINE_WASH_RANGE_WU) continue;
        const kind = surf.type === 'station' ? 'station' : surf.type === 'wreck' ? 'wreck' : 'rock';
        const surfR = Math.max(2, Number(surf.radius) || 10);
        for (let c = 0; c < count; c++) {
          const emitter = emitters[c];
          if (emitter.id == null) continue;
          const dx = x - emitter.x, dz = z - emitter.z;
          if (dx * dx + dz * dz > emitter.rangeSq) continue;
          if (!writeEngineWashHit(emitter, x, z, Number.isFinite(surfR) ? surfR : 10, kind, contact)) continue;
          slots.set(emitter.id, slot);
          engineWashEmitPayload(contact, emitter.id, slot, payload);
          emitter.id = null;
          gas.emitFractureDust({
            ...payload,
            occluderX: x,
            occluderY: 0,
            occluderZ: z,
            occluderRadius: surfR * 0.9,
          });
          emitted += 1;
          if (emitted === count) return true;
        }
      }
    }
    return emitted > 0;
  }

export function updateApexFlare(vfx, _dt) {
    const f = vfx._apexFlare;
    if (!f?.active) return false;
    return f.updateRelease(vfx._t, vfx._ent(f.targetId),
      motionReducedFromSettings(vfx.state?.settings),
      masslineReleaseFlashReduced(vfx.state?.settings));
  }

export function updateWreckWisps(vfx) {
    const state = vfx.state;
    const player = vfx.helpers && vfx.helpers.player ? vfx.helpers.player() : vfx._ent(state.playerId);
    if (!player || !player.pos) return 0;
    const wrecks = indexedTypeScan(state, 'wrecks');
    const slots = vfx._wreckWispSlots || (vfx._wreckWispSlots = new Map());
    _wispFits.remaining = 4;
    const simTime = Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : (vfx._t || 0);
    const tableWu = vfx._tableVfxDrawWu || tableVfxDrawWuFromState(state);
    const drawSq = tableWu * tableWu;
    let emitted = 0;
    for (let i = 0; i < wrecks.length; i++) {
      const e = wrecks[i];
      if (!e || e.alive === false || e.type !== 'wreck' || !e.pos) continue;
      const pdx = e.pos.x - player.pos.x;
      const pdz = e.pos.z - player.pos.z;
      if (pdx * pdx + pdz * pdz > drawSq) continue;
      const h = hashVfxId(e.id);
      const phase = ((h & 0xffff) / 0xffff) * WRECK_WISP_INTERVAL_S;
      const slot = Math.floor((simTime + phase) / WRECK_WISP_INTERVAL_S);
      const previous = slots.get(e.id);
      if (previous?.slot === slot && previous.generation === e.occupantGeneration) continue;
      const angle = (((h >>> 16) & 0xff) / 255) * Math.PI * 2;
      const lip = wreckOutlet(state, e, angle, vfx._frameMembrane, _wispFits);
      if (lip === false) continue;
      const receipt = previous || {};
      receipt.slot = slot;
      receipt.generation = e.occupantGeneration;
      if (!previous) slots.set(e.id, receipt);
      // A wreck the sim stamped as freshly killed burns and smokes at the breach, then cools
      // into the cold husk that only vents (wreckAftermathState shapes the envelopes; killedAt
      // is the sim's own kill-time truth). Unstamped set dressing stays cold, as before.
      const ageS = resolveWreckAgeS(e.data, simTime);
      const pic = wreckBurnPicture(ageS, _wreckBurnScratch);
      const a = lip ? Math.atan2(lip.dz, lip.dx) : angle;
      const ca = lip?.dx ?? Math.cos(a);
      const sa = lip?.dz ?? Math.sin(a);
      const up = lip?.dy ?? 0;
      const breach = (e.radius || 6) * 0.5;
      const rs = Math.min(2.2, Math.max(0.7, (e.radius || 6) / 8));
      const bx = lip?.x ?? e.pos.x + ca * breach;
      const by = lip?.y ?? ((e.pos.y || 0) + .5);
      const bz = lip?.z ?? e.pos.z + sa * breach;
      // A parcel inherits the velocity at the vent, including the spin
      // of the whole wreck. It no longer gets left behind at world rest.
      const spin = e.angVel || 0;
      const vx = (e.vel?.x || 0) - spin * (bz - e.pos.z);
      const vz = (e.vel?.z || 0) + spin * (bx - e.pos.x);
      const vy = e.vel?.y || 0;
      const wobble = seedSigned(e.id, slot, 9) * .55;
      const pressure = .88 + .24 * seed01(e.id, slot, 11);
      // The pressure vent was always here: pale gas drifting outward as the hull cools.
      vfx._spawnSprite(SPR_PUFF,
        bx, by, bz,
        1.6, 0.9, 3.6, 0.20, 0.0, '#cfe8ff',
        vx + ca * 1.6 - sa * wobble, vz + sa * 1.6 + ca * wobble, 1, null, undefined, vy + up * 1.6);
      // The fire of one aboard a haul is out while it hangs there.
      if (pic.burn > 0.02 && !vfx._isHauled(e)) {
        // Open flame: a combustion body licking out along the breach azimuth. SPR_COMBUSTION
        // carries its own accessibility scaling inside _spawnSprite — no extra dimming here.
        vfx._spawnSprite(SPR_COMBUSTION,
          bx, by, bz,
          1.06 * pressure, (0.9 + 0.5 * pic.burn) * rs, 3.2 * rs,
          0.55 * pic.burn, 0, '#ff8a3c',
          vx + ca * 2.2, vz + sa * 2.2, 1.3, a, undefined, vy + up * 2.2);
        // Dark smoke — normal-blended so it reads against the void while the metal is hot.
        if (pic.smoke > 0.05) {
          vfx._spawnSprite(SPR_PUFF,
            bx, by + .4, bz,
            2.46 * pressure, 1.1 * rs, 4.6 * rs,
            0.34 * pic.smoke, 0, '#17110d',
            vx + ca * 1.1 - sa * wobble * .5, vz + sa * 1.1 + ca * wobble * .5, 1, null, undefined, vy + up * 1.1);
        }
        // Embers: hot flecks thrown off the breach while the fire is live.
        if (pic.burn > 0.4 && vfx._leanEffects) {
          const seed = hash32(e.id, slot);
          const ea = a + seedSigned(e.id, slot, 1) * 0.45;
          const speed = 7 + seed01(e.id, slot, 2) * 6;
          const local = vfx._toLocalXZ(bx, bz, vfx._spawnLocalXZ);
          vfx._leanEffects.spawnEmber(local.x, by - .1, local.z,
            vx + Math.cos(ea) * speed, vy + 8 + seed01(e.id, slot, 3) * 7, vz + Math.sin(ea) * speed, seed);
        }
      }
      emitted++;
    }
    if (slots.size > WRECK_WISP_MAX_TRACKED) {
      const cutoff = Math.floor(simTime / WRECK_WISP_INTERVAL_S) - 2;
      for (const [id, receipt] of slots) {
        if (receipt.slot < cutoff) slots.delete(id);
      }
    }
    return emitted;
  }

export function updateDamageVenting(vfx, _dt) {
    if (!vfx._damagedPortVfx || !vfx.state) return 0;
    const table = vfx._ensurePresentedSockets();
    const rows = table.damageRows;
    if (!rows.length) return 0;
    const state = vfx.state;
    const player = vfx.helpers && vfx.helpers.player ? vfx.helpers.player() : vfx._ent(state.playerId);
    const drawWu = vfx._tableVfxDrawWu || tableVfxDrawWuFromState(state);
    const drawSq = drawWu * drawWu;
    let emitted = 0;
    for (const row of rows) {
      const shipRow = table.rowFor(row.entityId);
      const body = shipRow && shipRow.alive ? shipRow.entity : null;
      if (!body) continue;
      if (player?.pos && body.pos) {
        const dx = shipRow.x - player.pos.x;
        const dz = shipRow.z - player.pos.z;
        if (dx * dx + dz * dz > drawSq) continue;
      }
      const point = row.contactPoint;
      const velX = Number.isFinite(point.vel?.x) ? point.vel.x : 0;
      const velZ = Number.isFinite(point.vel?.z) ? point.vel.z : 0;
      if (row.fault && row.rates.spark > 0 && vfx._leanEffects) {
        const reduced = vfx._isReduced();
        const seed = hash32(row.key, row.seed, 'fault');
        const interval = vfx._damagedPortVfx.cadenceTicks / 60;
        if (seed01(seed, 0, 41) < row.rates.spark * interval * (reduced ? 0.5 : 1)) {
          const local = vfx._toLocalXZ(point.x, point.z, vfx._spawnLocalXZ);
          const angle = row.heading + seedSigned(seed, 0, 51) * 0.8;
          const speed = 14 + seed01(seed, 0, 61) * 22;
          vfx._leanEffects.spawnSpark(local.x, point.y, local.z, velX + Math.cos(angle) * speed,
            6, velZ + Math.sin(angle) * speed, seed, reduced ? 0.5 : 0.85);
        }
      }
      if (row.mode === 'rupture' && vfx._scene) {
        // ActionVfx owns the broad folded vent primitive. A subsystem-qualified kind keeps two
        // independent damaged ports on one hull from collapsing into one slot.
        if (vfx._onActionVfx('salvage:reactorVented', {
          targetId: row.entityId,
          subsystemId: row.subsystemId,
          kind: `${row.subsystemId}:${row.phase}`,
          contactPoint: point,
          direction: row.direction,
          radius: row.radius,
          attachToTarget: true,
          seed: row.seed,
        })) emitted++;
      }
      if (vfx._gas) {
        const occluder = row.occluder;
        if (vfx._gas.emitVent({
          world: true,
          x: point.x,
          y: point.y,
          z: point.z,
          velX, velZ,
          heading: row.heading,
          severity: row.severity,
          scale: row.scale,
          lifeScale: row.lifeScale,
          seed: row.seed,
          occluderX: occluder.x,
          occluderY: occluder.y,
          occluderZ: occluder.z,
          occluderRadius: occluder.radius,
        })) emitted++;
      }
    }
    return emitted;
  }

export function updateEnergy(vfx, dt) {
    const productionThrusterEnabled = vfx._productionThrusterEnabled();
    const legacyEnergyMaterialsEnabled = vfx._energyMaterialsEnabled();
    if (!productionThrusterEnabled && !legacyEnergyMaterialsEnabled) {
      vfx._disposeEnergy();
      return false;
    }
    vfx._ensurePresentedSockets();
    // The production Hitch exhaust is the ship's primary propulsion feedback. It follows the
    // Engine trails setting and must not disappear because a legacy profile disabled the older
    // HDR-energy-material experiment. That legacy toggle continues to own only the Massline volume.
    const plumeRelevant = productionThrusterEnabled && vfx._energyWakeActive();
    const masslineRelevant = legacyEnergyMaterialsEnabled && vfx._masslineAttachmentActive();
    if (!plumeRelevant && !masslineRelevant) {
      if (vfx._energy) {
        vfx._hideEnergyPlumes(0);
        if (vfx._energy.ribbon) vfx._energy.ribbon.visible = false;
      }
      return false;
    }
    if (!vfx._energy) vfx._initEnergy();
    if (!vfx._energy) return false;
    let active = false;
    if (plumeRelevant) {
      vfx._energyPlumeWasRelevant = true;
      vfx._updateEnergyPlume(dt);
      active = true;
    } else {
      vfx._energyPlumeWasRelevant = false;
      vfx._hideEnergyPlumes(0);
    }
    if (masslineRelevant) {
      vfx._updateEnergyMassline(dt);
      active = true;
    } else if (vfx._energy.ribbon) {
      vfx._energy.ribbon.visible = false;
    }
    return active;
  }

export function updateEnergyPlume(vfx, dt) {
    const energy = vfx._energy;
    if (!energy?.fleet) return;
    const table = vfx._ensurePresentedSockets();
    const player = vfx.state.entities?.get(vfx.state.playerId);
    // Retire any previous hull's jet when switching to the pressure field.
    if (player?.data?.defId === SAUCER_ID && energy.plasmaStream?.group?.visible) {
      energy.plasmaStream.reset();
      vfx._releasePlayerPlumeEventLight();
    }
    const playerRow = player ? table.rowFor(player.id) : null;
    const playerShipRow = playerRow && playerRow.entity === player && playerRow.alive ? playerRow : null;
    const a11y = vfx._productionThrusterA11y;
    const video = vfx.state.settings && vfx.state.settings.video || {};
    const accessibility = vfx.state.settings && vfx.state.settings.accessibility || {};
    const particleQuality = video.particleQuality || 'high';
    a11y.reducedMotion = !!video.motionReduce;
    a11y.reducedFlash = !!accessibility.flashReduce;
    const compactPropulsion = !vfx._extendedEngineTrailsEnabled();
    a11y.lowQuality = particleQuality === 'low' || compactPropulsion;
    a11y.qualityTier = compactPropulsion
      ? 'low'
      : (particleQuality === 'med' ? 'medium' : particleQuality);

    // The Ceres workfleet and Latch Nine batches walk every entity. With no bound hull thrusting
    // and nothing lit last frame they have nothing to draw: one awake probe, no walk.
    const ceres = energy.ceresWorkfleet;
    const ceresActive = ceres && (ceres.activeCount > 0 || ceres.plume?.pool?.activeCount > 0
      || ceresWorkfleetPropulsionAwake(vfx.state))
      ? ceres.update(vfx.state, dt, a11y) || 0
      : 0;
    const latch = energy.latchNine;
    const latchActive = latch && ((energy.latchNineLit | 0) > 0 || latch.plume?.pool?.activeCount > 0
      || latchNinePropulsionAwake(vfx.state))
      ? latch.update(vfx.state, dt, a11y) || 0
      : 0;
    energy.latchNineLit = latchActive;
    const fleet = energy.fleet;
    const fleetA11y = vfx._fleetThrusterA11y;
    fleetA11y.reducedMotion = a11y.reducedMotion;
    fleetA11y.reducedFlash = a11y.reducedFlash;
    fleet.beginFrame(fleetA11y);

    const rows = table.fleetRows;
    // Keep incumbents first and preserve encounter order for new arrivals.
    const arrivals = energy.arrivals ??= [];
    arrivals.length = 0;
    for (let phase = 0; phase < 2; phase++) {
      const retain = phase === 0;
      const candidates = retain ? rows : arrivals;
      if (!retain) fleet.beginAdmitPhase();
      for (let i = retain ? -1 : 0; i < candidates.length; i++) {
        const row = i < 0 ? playerShipRow : candidates[i];
        if (!row) continue;
        const e = row.entity;
        if (e?.data?.defId === SAUCER_ID) continue;
        const hero = row === playerShipRow;
        if (retain) {
          if (i < 0) {
            if (!e?.alive || e.type !== 'ship' || row.workfleet) continue;
          } else if (player?.id === e.id) continue;
          if (!fleet.hadEntity(e.id)) {
            arrivals.push(row);
            continue;
          }
        }
        if (fleet.hasEntity(e.id)) continue;
        if (!hero && !(row.propulsionVisible ??= npcPropulsionVisible(vfx.state, e, vfx._scene))) continue;
        const profileId = row.profileId;
        const ship = retain
          ? fleet.retainShip(e.id, profileId, hero, e.occupantGeneration)
          : fleet.admitShip(e.id, profileId, hero, e.occupantGeneration);
        if (!ship) continue;
        // The fleet copies each pose into its retained slot. NPCs can feed it directly
        // from this row. Keep the hero scratch for the plasma stream and event lights.
        const plume = hero ? null : row.plume;
        const socketCount = plume ? Math.min(vfx._productionPlumeSockets.length, plume.count)
          : vfx._writeProductionPlumeSockets(e, !hero);
        const driveInfo = row.drive;
        fleet.setShipDrive(ship, driveInfo);
        if (hero && energy.plasmaStream) {
          // The hero stream owns the exhaust. The slot still drives the RCS family.
          const cam = vfx.state.render?.camera;
          if (cam) energy.plasmaStream.setCamera?.(cam);
          energy.plasmaStream.update(dt, vfx._productionPlumeSocketView,
            plumeAchievedPicture(driveInfo, driveInfo.actuators === undefined ? vfx._actuatorsFor(e) : driveInfo.actuators), a11y, e, worldNowFor(vfx.state), profileId, driveInfo.driveSubsystem);
        } else {
          fleet.setShipSockets(ship, plume ? plume.poses : vfx._productionPlumeSocketView, socketCount);
        }
        if (hero) {
          energy.engineProfileId = profileId;
          energy.plumeSystem = fleet.familyPlume(profileId);
          energy.rcsSystem = fleet.playerRcsSystem();
        } else fleet.setShipSpin(ship, e.angVel);
        const rgb = row.look && row.look.factionRgb;
        if (rgb) fleet.setShipFactionRgb(ship, rgb.r, rgb.g, rgb.b, rgb.warmth);
      }
    }
    arrivals.length = 0;
    const diag = fleet.endFrame(dt);
    energy.fleetDiag = diag;
    vfx._productionOwnedCount = diag.shipsActive;
    energy.plumeDrive = latchActive > 0 || ceresActive > 0 || diag && (diag.shipsActive - (diag.idleShips || 0)) > 0 ? 1 : 0;
    // Player drive snapshot for sleep/relevance heuristics.
    if (playerShipRow && player && player.alive) {
      const pd = playerShipRow.drive;
      energy.plumeDrive = Math.max(energy.plumeDrive, pd.drive);
      energy.boostBlend = pd.boost;
    }
    // Family endUpdate writes an aggregate max-drive light at a fallback socket. Reacquire the
    // retained player and its possibly migrated family only now, then overwrite that preallocated
    // CPU record from the player's smoothed drive state and exact frame-local nozzle.
    vfx._syncPlayerPlumeEventLight(player);
    vfx._updateProductionRcs(player, dt, a11y);
  }

export function updateProductionRcs(vfx, player, dt, a11y) {
    const energy = vfx._energy;
    if (!energy) return;
    vfx._ensurePresentedSockets();
    let playerRcsSystem = null;
    if (player?.data?.defId === SAUCER_ID || isCeresWorkfleetPropulsion(player)) {
      energy.retroVolume?.reset(); energy.sideJets?.reset();
      energy.rcsSystem?.reset();
    } else {
      const playerRow = player && vfx._presentedRowFor(player);
      const acts = playerRow?.drive?.actuators === undefined ? vfx._actuatorsFor(player) : playerRow.drive.actuators;
      const alloc = player ? vfx._allocateShipThrusters(player, acts, vfx._thrusterAllocScratch, playerRow?.drive?.pull) : null;
      // Retro is a sustained bow jet and does not need the impulse RCS system. Lighting it only
      // after playerRcsSystem() resolved is how reverse demand could sit at 55 while the jets stayed dark.
      vfx._updateRetroVolume(player, acts, dt, a11y, alloc);
      const occupied = energy.sideJets?.stepSide(player, playerRow, acts, vfx._rcsScaleFor(player?._nozzleControl || player?._flightFrame).strafe, vfx.state.input?.moveX,
        vfx._profileIdForRow(player), vfx.state.render?.camera, dt, a11y);
      // Player RCS rides the active family system (corner quads from least-squares allocation).
      const rcsSystem = (energy.fleet && energy.fleet.playerRcsSystem()) || energy.rcsSystem;
      if (rcsSystem) {
        playerRcsSystem = rcsSystem;
        energy.rcsSystem = rcsSystem;
        energy.rcsCooldown = Math.max(0, energy.rcsCooldown - dt);
        // player can be absent between death and respawn while the family system still reports
        // actuators for it (_actuatorsFor treats a null entity as the player) — no pose, no firing.
        if (alloc && player && energy.rcsCooldown <= 0 && alloc.rcsPeak > THRUSTER_DEADBAND) {
          const fired = vfx._fireControlJets(rcsSystem, playerRow, alloc, undefined, occupied);
          if (fired > 0) energy.rcsCooldown = Math.max(a11y.reducedMotion ? 0.18 : 0.11, rcsSystem.pulseInterval || 0);
        }
      }
    }
    vfx._updateEnemyAllocatedThrusters(player, dt, a11y);
    // Update every active family RCS pool ONCE per frame after both player and enemy firings
    // have been queued, so newly fired impulses appear on the same frame with zero double-step.
    if (playerRcsSystem) playerRcsSystem.update(dt, a11y);
    const families = energy.fleet && energy.fleet.families;
    if (families) {
      for (let i = 0; i < families.length; i++) {
        const famRcs = families[i].rcs;
        if (!famRcs || famRcs === playerRcsSystem) continue;
        const pool = famRcs.pool;
        const hasLive = pool?.activeImpulseCount > 0 || famRcs.group?.visible;
        if (hasLive) famRcs.update(dt, a11y);
      }
    }
  }

export function updateEnemyAllocatedThrusters(vfx, player, dt, a11y) {
    const energy = vfx._energy;
    const fleet = energy && energy.fleet;
    const list = vfx._ensurePresentedSockets().fleetRows;
    if (!fleet || !list.length) return;
    const rcsInterval = a11y && a11y.reducedMotion ? 0.22 : 0.13;
    const frameDt = Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 0));

    for (let i = 0; i < list.length; i++) {
      const row = list[i];
      const e = row.entity;
      if (e.data?.defId === SAUCER_ID || (player && e.id === player.id)) continue;
      const a = e._nozzleControl;
      // Age the refractory period through coasts. A loss of helm ends it, so
      // the first true arrest torque can bite immediately on an otherwise quiet hull.
      row.cornerWait = a?.disabled || row.cornerPool !== fleet ? 0 : Math.max(0, row.cornerWait - frameDt);
      row.cornerPool = fleet;
      if (a && (a.disabled || (!a.reverse && (row.cornerWait > 0 || (!a.yaw && !a.lateral))))) continue;
      if (!(row.propulsionVisible ??= npcPropulsionVisible(vfx.state, e, vfx._scene))) continue;
      const alloc = vfx._allocateShipThrusters(e, row.drive?.actuators, vfx._thrusterAllocScratch, row.drive?.pull);
      if (!alloc || alloc.litCount === 0) continue;

      // Enemy bow retro jets: visible for EVERY braking or pull-fighting enemy hull (including
      // ships admitted to FamilyProductionFleet, which previously skipped bow retros).
      if (alloc.retroPortActivation > THRUSTER_DEADBAND || alloc.retroStarboardActivation > THRUSTER_DEADBAND) {
        if (!vfx._overflowJets) vfx._ensureOverflowJets();
        for (let j = 0; j < alloc.litCount; j++) {
          const f = alloc.firings[j];
          if (f.role === THRUSTER_ROLES.RETRO_PORT) {
            vfx._admitOverflowReverseJet(e, 'reverse-left', f.activation, f);
          } else if (f.role === THRUSTER_ROLES.RETRO_STARBOARD) {
            vfx._admitOverflowReverseJet(e, 'reverse-right', f.activation, f);
          }
        }
      }

      // Enemy corner RCS quads: fired into the ship's family RcsImpulseSystem (same CX-051 cone language).
      if (alloc.rcsPeak > THRUSTER_DEADBAND && row.cornerWait <= 0) {
        const profileId = row.profileId;
        const famRcs = typeof fleet.familyRcs === 'function' ? fleet.familyRcs(profileId) : null;
        if (famRcs) {
          // A hostile's control jets burn the same warm trim as its drive (fh2-x-read-the-enemy-2).
          const fired = vfx._fireControlJets(famRcs, row, alloc, row.look?.factionRgb ?? null);
          if (fired > 0) row.cornerWait = Math.max(rcsInterval, famRcs.pulseInterval || 0);
        }
      }
    }
  }

export function updateRetroVolume(vfx, player, actuators, dt, a11y, allocation = null) {
    const energy = vfx._energy;
    const volume = energy && energy.retroVolume;
    if (!volume) return;
    if (!player || !player.pos) {
      vfx._retroBrakeEngaged = false;
      volume.reset();
      return;
    }
    if (typeof volume.configure === 'function') {
      volume.configure(vfx._profileIdForRow(player), player.radius);
    }

    const pose = vfx._rcsPoseScratch;
    pose.x = player.pos && Number.isFinite(player.pos.x) ? player.pos.x : 0;
    pose.z = player.pos && Number.isFinite(player.pos.z) ? player.pos.z : 0;
    pose.rot = player.rot || 0;
    pose.radius = player.radius || 6;

    let alloc = allocation;
    if (!alloc && actuators) {
      if (typeof vfx._allocateShipThrusters === 'function') {
        alloc = vfx._allocateShipThrusters(player, actuators);
      } else {
        const wrench = buildCommandedWrench(
          actuators,
          typeof vfx._rcsScaleFor === 'function' ? vfx._rcsScaleFor(player._nozzleControl || player._flightFrame) : null,
          { boosting: !!(player.flags && player.flags.boosting), rot: pose.rot },
          vfx._thrusterWrenchScratch,
        );
        alloc = allocateThrusters(
          resolveHullThrusterLayout(player),
          wrench,
          pose,
          vfx._thrusterAllocScratch,
        );
      }
    }

    // Same rule as the main bell in _engineDriveFor: a thrusting carve projects backwards onto the
    // hull axis, but with forward held that is the turn, not a brake, so the bow pair stays cold
    // unless the ship is actively fighting a forward external pull.
    const fightingPull = !!(alloc && alloc.fightingPull);
    const pilotHoldsDrive = !fightingPull && !actuators?.pilotBrake
      && pilotMainCommand(player, vfx.state.input) > 0.05;

    const view = vfx._retroSocketView;
    view.length = 0;
    let peak = 0;
    if (alloc && !pilotHoldsDrive && alloc.retroPeak > THRUSTER_DEADBAND) {
      for (let i = 0; i < alloc.litCount && view.length < vfx._retroSockets.length; i++) {
        const jet = alloc.firings[i];
        if (jet.role !== THRUSTER_ROLES.RETRO_PORT && jet.role !== THRUSTER_ROLES.RETRO_STARBOARD) continue;
        if (!(jet.activation > THRUSTER_DEADBAND)) continue;
        const retroRole = jet.role === THRUSTER_ROLES.RETRO_PORT ? 'reverse-left' : 'reverse-right';
        const sock = vfx._retroSockets[view.length];
        const row = vfx._presentedRowFor(player);
        const roleKey = retroRole === 'reverse-left'
          ? BODY_SOCKET_ROLES.RETRO_PORT : BODY_SOCKET_ROLES.RETRO_STARBOARD;
        const tablePose = row?.controlPose(roleKey);
        let usedAuthored = false;
        if (tablePose && tablePose.present) {
          sock.x = tablePose.x; sock.y = tablePose.y; sock.z = tablePose.z;
          sock.ax = tablePose.ax; sock.ay = tablePose.ay; sock.az = tablePose.az;
          sock.retroIris = tablePose.retroIris;
          usedAuthored = true;
        } else if (!row) {
          const authoredSocket = thrusterSocketFor(vfx, player, roleKey);
          if (authoredSocket) {
            usedAuthored = vfx._writeRetroSocketPose(authoredSocket, sock, socketViewFor(authoredSocket, player));
          }
        }
        if (!usedAuthored) {
          const local = vfx._toLocalXZ(jet.x, jet.z, vfx._spawnLocalXZ);
          sock.x = local.x;
          sock.y = 0;
          sock.z = local.z;
          // Socket convention: `a` points opposite the exhaust, and the plume grows along -a.
          sock.ax = -jet.dirX;
          sock.ay = 0;
          sock.az = -jet.dirZ;
        }
        sock.role = retroRole;
        view.push(sock);
        if (jet.activation > peak) peak = jet.activation;
      }
    }

    if (!view.length) {
      vfx._retroBrakeEngaged = false;
      // Release tail: the demand is gone but the spool may still be winding down. Rebuild the
      // bow pose under the hull's CURRENT transform so the pair shrinks in place on the ship
      // instead of being left hanging at the world spot where the brake let go (B10).
      const spool = Number.isFinite(volume.spool) ? volume.spool : 0;
      if (vfx._retroHeldCount > 0 && spool > 0) {
        const cf = Math.cos(pose.rot || 0);
        const sf = Math.sin(pose.rot || 0);
        const shipLocal = vfx._toLocalXZ(pose.x, pose.z, vfx._spawnLocalXZ);
        for (let i = 0; i < vfx._retroHeldCount; i++) {
          const held = vfx._retroHeldSockets[i];
          const sock = vfx._retroSockets[i];
          const row = vfx._presentedRowFor(player);
          const roleKey = held.role === 'reverse-left'
            ? BODY_SOCKET_ROLES.RETRO_PORT : BODY_SOCKET_ROLES.RETRO_STARBOARD;
          const tablePose = row?.controlPose(roleKey);
          const mounted = !row ? thrusterSocketFor(vfx, player, roleKey) : null;
          const usedTable = tablePose && tablePose.present;
          if (usedTable) {
            sock.x = tablePose.x; sock.y = tablePose.y; sock.z = tablePose.z;
            sock.ax = tablePose.ax; sock.ay = tablePose.ay; sock.az = tablePose.az;
            sock.retroIris = tablePose.retroIris;
          } else if (!(mounted && vfx._writeRetroSocketPose(mounted, sock, socketViewFor(mounted, player)))) {
            sock.x = shipLocal.x + held.lx * cf - held.lz * sf;
            sock.y = held.ly || 0;
            sock.z = shipLocal.z + held.lx * sf + held.lz * cf;
            sock.ax = held.lax * cf - held.laz * sf;
            sock.ay = 0;
            sock.az = held.lax * sf + held.laz * cf;
          }
          view.push(sock);
        }
        const cam = vfx.state.render && vfx.state.render.camera;
        if (cam) volume.setCamera(cam);
        applyPlayerRetroVolume(volume, view, 0, dt, a11y, vfx._retroParams);
        return;
      }
      volume.reset();
      vfx._retroBrakeEngaged = false;
      return;
    }

    // Retain the live pose in ship-local space for the release tail: store the socket's offset
    // from the hull origin and its axis rotated by -rot, so the tail can rebuild it wherever
    // the hull has moved (or turned) by the time demand dies.
    vfx._retroHeldCount = Math.min(view.length, vfx._retroHeldSockets.length);
    if (vfx._retroHeldCount > 0) {
      const cf = Math.cos(pose.rot || 0);
      const sf = Math.sin(pose.rot || 0);
      const shipLocal = vfx._toLocalXZ(pose.x, pose.z, vfx._spawnLocalXZ);
      for (let i = 0; i < vfx._retroHeldCount; i++) {
        const dst = vfx._retroHeldSockets[i];
        const src = view[i];
        const dx = src.x - shipLocal.x;
        const dz = src.z - shipLocal.z;
        dst.lx = dx * cf + dz * sf;
        dst.ly = src.y;
        dst.lz = -dx * sf + dz * cf;
        dst.lax = src.ax * cf + src.az * sf;
        dst.laz = -src.ax * sf + src.az * cf;
        dst.role = src.role;
      }
    }

    // The actuator supplies the real counter-force. A short view displacement at deliberate
    // high-speed engagement makes the hull's initial change of acceleration readable without
    // adding an unphysical velocity impulse or changing the ship's stopping distance.
    const vx = Number.isFinite(player.vel?.x) ? player.vel.x : 0;
    const vz = Number.isFinite(player.vel?.z) ? player.vel.z : 0;
    const speed = Math.hypot(vx, vz);
    const deliberateBrake = !!(actuators && actuators.pilotBrake && peak > 0.18 && speed > 20);
    if (deliberateBrake && !vfx._retroBrakeEngaged && !(a11y && a11y.reducedMotion)) {
      const ctrl = vfx.state.render && vfx.state.render.cameraCtrl;
      if (ctrl && typeof ctrl.pushZoom === 'function') ctrl.pushZoom(-0.014, 0.32);
    }
    vfx._retroBrakeEngaged = deliberateBrake;

    const cam = vfx.state.render && vfx.state.render.camera;
    if (cam) volume.setCamera(cam);

    // Envelope: PLAYER_RETRO_VOLUME_RECIPE (stubby jet). applyPlayerRetroVolume → volume.update(dt, view, params).
    applyPlayerRetroVolume(volume, view, peak, dt, a11y, vfx._retroParams);
  }

export function updateStatusAttachedVfx(vfx, dt) {
    if (!vfx._scene || !vfx.state || vfx.state.mode !== 'flight') {
      vfx._statusAttachedQuietEmpty = false;
      return;
    }
    if (!vfx._statusAttachedCd) vfx._statusAttachedCd = new Map();
    if (!vfx._statusAttachedVictims) vfx._statusAttachedVictims = [];
    // Quiet-empty residual: consecutive idle ticks still paid Object.keys(combat.entities)
    // collect + Set/Map housekeeping with zero burn/goo victims. Latch after first
    // empty collect + empty cooldown; wake when statusNextPendingSeq advances (new
    // status apply). Soft-GPU fps not claimed.
    const combat = vfx.state.combat;
    const pendingSeq = combat && Number.isInteger(combat.statusNextPendingSeq)
      ? combat.statusNextPendingSeq
      : 0;
    if (vfx._statusAttachedQuietEmpty
      && pendingSeq === vfx._statusAttachedQuietSeq) {
      return;
    }
    // Far latch: every live victim sat beyond the table draw range (the submit-cull box with its
    // speed lookahead, so off screen). Nothing of theirs is drawn; re-collect when a new status
    // lands or STATUS_ATTACHED_FAR_RECHECK_S of world time has passed, not on every frame.
    const worldNow = worldNowFor(vfx.state);
    const nowS = Number.isFinite(worldNow) ? worldNow : vfx._t;
    if (vfx._statusAttachedFarSeq === pendingSeq
      && nowS >= vfx._statusAttachedFarFrom && nowS < vfx._statusAttachedFarUntil) {
      return;
    }
    const victims = collectStatusAttachedVictims(vfx.state, vfx._statusAttachedVictims);
    const live = vfx._statusAttachedLive || (vfx._statusAttachedLive = new Set());
    live.clear();
    const cd = vfx._statusAttachedCd;
    const frameDt = Math.max(0, dt || 0);
    const drawWu = vfx._tableVfxDrawWu || tableVfxDrawWuFromState(vfx.state);
    const draw2 = drawWu * drawWu;
    let inRange = 0;
    for (let i = 0; i < victims.length; i++) {
      const victim = victims[i];
      // Beyond the draw range the residue would only be drawn off screen: no cadence, no slot.
      if (victim.dist2 > draw2) continue;
      inRange++;
      const key = victim.key;
      live.add(key);
      const plan = statusAttachedCadence(victim, cd.get(key) || 0, frameDt);
      cd.set(key, plan.nextCadenceAgeS);
      if (!plan.emit) continue;
      vfx._ensureStatusMatterVfx()?.touchStatus(victim, vfx.state);
    }
    if (cd.size > live.size) {
      for (const key of cd.keys()) if (!live.has(key)) cd.delete(key);
    }
    if (victims.length === 0 && cd.size === 0) {
      vfx._statusAttachedQuietEmpty = true;
      vfx._statusAttachedQuietSeq = pendingSeq;
      vfx._statusAttachedFarSeq = -1;
    } else {
      vfx._statusAttachedQuietEmpty = false;
      if (inRange === 0 && cd.size === 0) {
        vfx._statusAttachedFarSeq = pendingSeq;
        vfx._statusAttachedFarFrom = nowS;
        vfx._statusAttachedFarUntil = nowS + STATUS_ATTACHED_FAR_RECHECK_S;
      } else {
        vfx._statusAttachedFarSeq = -1;
      }
    }
  }

export function updateTumbleBodyLanguageVfx(vfx, dt) {
    if (!vfx._scene || !vfx.state || vfx.state.mode !== 'flight') {
      vfx._tumbleBodyQuietEmpty = false;
      return;
    }
    if (!vfx._tumbleVfxCd) vfx._tumbleVfxCd = new Map();
    // Quiet latch: after first empty shipLike walk + empty cadence, skip until
    // pitchPresentationEpoch advances (updateShipPitchPresentation wrote active
    // tumble/thrown/recover). entityIndexVersion alone is unsafe — tumble can
    // start on an existing ship without an index bump. Soft-GPU fps not claimed.
    const epoch = pitchPresentationEpoch();
    // Require empty cadence too — entity death / inactivity walks must still
    // retire stale cd keys even if presentation has not bumped the epoch.
    if (vfx._tumbleBodyQuietEmpty
      && epoch === vfx._tumbleBodyQuietEpoch
      && vfx._tumbleVfxCd.size === 0) {
      return;
    }
    const now = worldNowFor(vfx.state);
    const cd = vfx._tumbleVfxCd;
    const frameDt = Math.max(0, dt || 0);
    const emitters = collectManeuverEmitters(vfx, shipPitchCandidates(vfx.state), frameDt);
    const anyActive = emitters.length > 0;
    for (let i = 0; i < emitters.length; i++) {
      const e = emitters[i];
      emitters[i] = null;
      if (!e) continue;
      const body = drawnBody(vfx.state, e.id, _trailDrawnBody) || e;
      const thrown = e.presentation.thrownTrail;
      if (thrown?.active === true) {
        vfx._spawnThrownTail(body.pos || e.pos, thrown);
      } else {
        const rec = globalShipMicroMotion.peekRecord(e.id);
        const local = rec && rec.generation === e.occupantGeneration ? rec.localPose : null;
        emitTumbleTrail(vfx, e, frameDt, SHIP_MANEUVER_VFX_HELPERS, body, local, now);
      }
    }
    // Bound map growth: drop ids for dead entities occasionally.
    if (cd.size > 48) {
      for (const key of cd.keys()) {
        const id = key && typeof key === 'object' ? key.id : key;
        const ent = vfx.state.entities && vfx.state.entities.get(id);
        if (!ent || !ent.alive || (key && typeof key === 'object' && ent !== key)) cd.delete(key);
      }
    }
    if (!anyActive && cd.size === 0) {
      vfx._tumbleBodyQuietEmpty = true;
      vfx._tumbleBodyQuietEpoch = epoch;
    } else {
      vfx._tumbleBodyQuietEmpty = false;
    }
  }

export function updateEngineFeelPuffs(vfx, dt) {
    const state = vfx.state;
    const player = state && state.entities && state.entities.get(state.playerId);
    const table = vfx._ensurePresentedSockets();
    const playerRow = player ? table.rowFor(player.id) : null;
    const row = playerRow && playerRow.entity === player && playerRow.alive ? playerRow : null;
    const live = !!(vfx._scene && player && player.alive && player.type === 'ship' && row
      && !(player.flags && player.flags.docked)
      && !(state.mode && state.mode !== 'flight')
      && !isCeresWorkfleetPropulsion(player));
    if (!live) {
      vfx._engineFeelPrevThrottle = 0;
      vfx._engineFeelNextTurnPuffS = 0;
      return;
    }
    const drive = row.drive;
    const throttle = drive.throttle;
    const prev = vfx._engineFeelPrevThrottle || 0;
    vfx._engineFeelPrevThrottle = throttle;
    const now = Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : (vfx._t || 0);
    const a11y = resolveVfxAccessibilityProfile(state.settings);
    if (a11y.id === 'reduced-motion' || a11y.id === 'reduced-motion-and-flash') {
      vfx._engineFeelNextTurnPuffS = now;
      return;
    }
    if (player.data?.defId === SAUCER_ID) {
      const leaving = state.run?.telemetry?.discharge === true;
      const radius = player.radius || 9;
      if (!leaving) vfx._discDeparture = false;
      if (leaving && !vfx._discDeparture) {
        vfx._discDeparture = true;
        for (let i = 0; i < 24; i++) {
          const angle = i * Math.PI / 12;
          const dx = Math.cos(angle), dz = Math.sin(angle);
          const speed = i % 2 ? 265 : 475;
          vfx._spawnSprite(SPR_FLASH, player.pos.x + dx * radius, (player.pos.y || 0) + 0.25, player.pos.z + dz * radius,
            0.8, 3.6, 0.3, 0.86, 0, i % 2 ? '#ae73ff' : '#21ffbe', dx * speed, dz * speed, 7, angle);
        }
      }
      const vx = player.vel?.x || 0, vz = player.vel?.z || 0;
      const speed = Math.hypot(vx, vz);
      if (speed < 1 || (now >= vfx._discWakeAt && now - vfx._discWakeAt < 0.032)) return;
      vfx._discWakeAt = now;
      // Opposite rim marks close on the path after the ship has left it.
      const angle = Math.atan2(vz, vx);
      for (let side = -1; side <= 1; side += 2) {
        const x = -side * vz / speed * radius, z = side * vx / speed * radius;
        vfx._spawnSprite(SPR_FLASH, player.pos.x + x, (player.pos.y || 0) + 0.1, player.pos.z + z, 0.21,
          1.9, 0.25, 0.76, 0, side < 0 ? '#ad71ff' : '#21ffbe', -x * 4.7, -z * 4.7,
          Math.min(6, 1.4 + speed * 0.009), angle);
      }
      return;
    }
    if (prev <= 0.03 && throttle > 0.03 && drive.speed < 5) {
      const kick = ignitionPose(vfx._bellPose ||= {}, player, row.wake.present ? row.wake : null,
        player.radius || 6, BOOST_BURST_NOZZLE_CLEARANCE);
      vfx._spawnSprite(SPR_PUFF, kick.x, kick.y + .05, kick.z, IGNITION_COUGH_LIFE_S, 0.9, 2.8,
        0.5, 0.0, vfx._SMOKE_DARK, kick.dx * 5, kick.dz * 5, 1.4, Math.atan2(kick.dz, kick.dx), undefined, kick.dy * 5);
    }
    const angVel = Number.isFinite(player.angVel) ? player.angVel : 0;
    const profile = row.look ? row.look.propulsion : resolvePropulsionProfile(player, state);
    const maxYaw = profile && Number.isFinite(profile.maxYawRate) ? profile.maxYawRate : 0;
    if (maxYaw > 0 && Math.abs(angVel) > TURN_PUFF_YAW_FRACTION * maxYaw) {
      if (now >= (vfx._engineFeelNextTurnPuffS || 0)) {
        vfx._engineFeelNextTurnPuffS = now + TURN_PUFF_PERIOD_S;
        // angVel > 0 swings the nose to starboard (the rcsJets sign convention), so the outside
        // of the turn is the port side — where the bow thruster's exhaust actually leaves.
        const side = angVel > 0 ? -1 : 1;
        const offset = (player.radius || 6) * .85;
        const tip = projectDamagePoint(vfx._turnPuffPose ||= {}, player, 0, side * offset);
        const rx = (tip.x - player.pos.x) / offset, rz = (tip.z - player.pos.z) / offset;
        const ry = (tip.y - (player.pos.y || 0)) / offset;
        vfx._spawnSprite(SPR_PUFF, tip.x, tip.y + .05, tip.z, 0.45, 0.5, 1.9,
          0.45, 0.0, row.look ? row.look.engineHex : vfx._engineColor(player), rx * 6, rz * 6,
          1.3, Math.atan2(rz, rx), undefined, ry * 6);
      }
    } else {
      // Out of the hard band — re-arm so the next onset puffs on its first frame.
      vfx._engineFeelNextTurnPuffS = now;
    }
  }

export function updateRibbonTrails(vfx, dt) {
    if (!vfx._ribbonTrails || !vfx._scene) return false;
    const settings = vfx.state && vfx.state.settings;
    const video = settings && settings.video || EMPTY_VIDEO_SETTINGS;
    const enabled = richEngineTrailsEnabled(video);
    if (!enabled) {
      if (vfx._ribbonTrailsEnabledLast !== false) vfx._resetRibbonTrails();
      vfx._ribbonTrailsEnabledLast = false;
      return false;
    }
    vfx._ribbonTrailsEnabledLast = true;
    const table = vfx._ensurePresentedSockets();
    const state = vfx.state;
    const ctx = vfx._trailContext();
    const accessibilityProfile = resolveVfxAccessibilityProfile(settings);
    const flashReduce = accessibilityProfile.flashOpacityScale < 1;
    let active = false;
    let npcOwners = 0;
    let ordinaryNpcOwners = 0;
    const targetEntity = ctx.targetId != null ? state.entities.get(ctx.targetId) : null;
    const reserveTargetOwner = !!(targetEntity && targetEntity.alive
      && (targetEntity.type === 'ship' || targetEntity.type === 'drone')
      && (targetEntity.radius || 0) >= 22);
    const ordinaryCap = RIBBON_NPC_OWNER_CAP - (reserveTargetOwner ? 1 : 0);
    const scroll = (vfx._t * (flashReduce ? 0.18 : 0.34)) % 1;
    const frameSeconds = Math.max(1 / 60, Math.min(0.1, Number.isFinite(dt) ? dt : 0));
    const rows = table.ribbonRows;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i], e = row.entity;
      // The player uses the plasma stream. Only large NPCs own strips.
      if (row.player || e.data?.defId === SAUCER_ID || e.flags?.docked || row.trailTier === TRAIL_TIER.SKIP || row.workfleet) {
        vfx._retireRibbonTrail(e.id);
        continue;
      }
      const driveInfo = row.drive;
      const speed = Math.hypot((e.vel && e.vel.x) || 0, (e.vel && e.vel.z) || 0);
      if (speed < 4 && driveInfo.drive < 0.04) {
        // INF-047: a stopped hull stops EARNING history; the committed wake stays where it
        // was laid and fades by age alone (trail.retire), never wiped because the speed
        // read zero. Only the age factor changes its visibility.
        const retiring = vfx._ribbonTrails.get(e.id);
        if (retiring) {
          retiring.retire(vfx._t);
          retiring.rebuild(0.6, scroll, vfx._t, 1.5);
          if (retiring.hasLive) active = true;
        }
        continue;
      }
      const isPriorityTarget = reserveTargetOwner && e.id === ctx.targetId;
      if ((!isPriorityTarget && ordinaryNpcOwners >= ordinaryCap)
        || (isPriorityTarget && npcOwners >= RIBBON_NPC_OWNER_CAP)) {
        vfx._retireRibbonTrail(e.id);
        continue;
      }
      if (!isPriorityTarget) ordinaryNpcOwners++;
      npcOwners++;
      let trail = vfx._ribbonTrails.get(e.id);
      if (!trail) {
        const w = Math.max(1.45, (e.radius || 14) * 0.095);
        // Player ribbons were retired above; every live mint here is an NPC wake. The batched
        // lane shares the fleet geometry.
        trail = vfx._mintNpcRibbonTrail(e, w);
        if (!trail) continue;
        vfx._ribbonTrails.set(e.id, trail);
      }
      const sock = row.wake.present ? row.wake : null;
      let txG, tzG;
      if (sock) {
        txG = sock.x;
        tzG = sock.z;
      } else {
        // Socket-less hulls still need the displayed pose, not the next sim tick.
        const alpha = vfx._renderInterpolationAlpha();
        const rot = presentedAnchorRot(e, alpha, -1, state);
        const anchor = presentedAnchorXZ(e, alpha, vfx._presentedAnchorXZScratch(), -1, state);
        const back = (e.radius || 14) * 0.88;
        txG = anchor.x - Math.cos(rot) * back;
        tzG = anchor.z - Math.sin(rot) * back;
      }
      const local = vfx._toLocalXZ(txG, tzG, vfx._spawnLocalXZ);
      const radius = Math.max(4, e.radius || 14);
      const spacing = Math.max(RIBBON_MIN_SAMPLE_SPACING_WU, radius * 0.12);
      const expectedTravel = speed * frameSeconds;
      const discontinuity = Math.min(
        RIBBON_DISCONTINUITY_MAX_WU,
        Math.max(
          RIBBON_DISCONTINUITY_FLOOR_WU,
          radius * 12,
          expectedTravel * 1.75 + radius * 2,
        ),
      );
      trail.follow(
        local.x,
        local.z,
        sock ? sock.angle + Math.PI : e.rot,
        dt,
        e,
        spacing,
        discontinuity,
        1 / VFX_RIBBON_TRAILS_HZ,
      );
      const speedRatio = speed / Math.max(1, e.maxSpeed || (e.data && e.data.maxSpeed) || 1);
      const opacity = Math.min(0.86,
        0.28 + Math.min(1, driveInfo.drive) * 0.42 + driveInfo.boost * 0.12
          + Math.min(1, speedRatio / 2) * 0.10) * (flashReduce ? 0.58 : 1);
      const radiance = (1.5 + driveInfo.boost * 0.28 + Math.min(1, speedRatio / 2) * 0.22)
        * (flashReduce ? 0.72 : 1);
      trail.rebuild(opacity, scroll, vfx._t, radiance);
      active = active || !!(trail.getMesh && trail.getMesh().visible);
    }
    // Dispose dead/non-candidate entities; a replacement object retaining the same id is reset by
    // follow's owner-identity check before it can inherit the previous hull's wake.
    for (const [id, trail] of vfx._ribbonTrails) {
      const row = table.rowFor(id);
      const e = row && row.alive ? row.entity : null;
      const eligible = e && e.alive
        && (e.type === 'ship' || e.type === 'drone')
        && (e.id === state.playerId || (e.radius || 0) >= 22);
      if (!eligible) { trail.dispose(); vfx._ribbonTrails.delete(id); }
    }
    return active;
  }

const EMPTY_VIDEO_SETTINGS = Object.freeze({});

const DYING_TRAIL_CADENCE_S = 0.034;

const DYING_TRAIL_CADENCE_REDUCED_S = 0.07;

const WRECK_WISP_INTERVAL_S = 2.4;

const _wreckBurnScratch = { burn: 0, smoke: 0, vent: 1 };

const VFX_RIBBON_TRAILS_HZ = 30;

const RIBBON_MIN_SAMPLE_SPACING_WU = 2.0;

const RIBBON_DISCONTINUITY_FLOOR_WU = 160;

const ENGINE_WASH_BUCKETS = ['asteroids', 'stations', 'wrecks'];

const IGNITION_COUGH_LIFE_S = 0.4;

const STATUS_ATTACHED_FAR_RECHECK_S = 0.25;

const TURN_PUFF_PERIOD_S = 0.25;

const TURN_PUFF_YAW_FRACTION = 0.7;

const WRECK_WISP_MAX_TRACKED = 64;

const _wispFits = { remaining: 0 };

export function emitDyingSputter(vfx, wreck) {
    const r = Math.max(2, wreck.radius || 4);
    const heading = Number.isFinite(wreck.rot) ? wreck.rot : 0;
    const root = wreckMountRoot(vfx.state, wreck);
    if (root === false) return;
    // A detached view can still carry the previous hull's socket cache.
    let nozzle = null;
    if (!wreck.view?.root) nozzle = vfx._trailSocketWorldPose(wreck);
    else if (wreck.view.root === root) {
      const queried = vfx._queryBodySockets(wreck, BODY_SOCKET_ROLES.PLUME);
      if (queried?.length) nozzle = vfx._trailSocketPoseFromObject(queried[0], null);
      // Empty socket markers may hide themselves. Their parent plate must
      // still be mounted and visible, including after a stage change.
      if (!nozzle) for (const socket of vfx._trailSocketObjects(wreck)) {
        let node = socket.parent;
        while (node && node !== root && node.visible) node = node.parent;
        if (node !== root) continue;
        nozzle = vfx._trailSocketPoseFromObject(socket, wreck.view);
        if (nozzle) break;
      }
    }
    const stern = nozzle || wreckOutlet(vfx.state, wreck, Math.PI, vfx._frameMembrane, null, false);
    if (stern === false) return;
    const bx = nozzle?.forwardX ?? stern?.dx ?? -Math.cos(heading);
    const bz = nozzle?.forwardZ ?? stern?.dz ?? -Math.sin(heading);
    const dy = nozzle?.forwardY ?? stern?.dy ?? 0;
    const horizontal = Math.hypot(bx, bz);
    vfx._c0.set('#ff9a3c'); vfx._c1.set('#3a1c08');
    for (let k = 0; k < 3; k++) {
      const a = Math.atan2(bz, bx) + (k - 1) * 0.55;
      const sp = 14 + k * 5;
      const dx = Math.cos(a) * horizontal, dz = Math.sin(a) * horizontal;
      vfx._spawnProjectileTrailStreak(
        stern?.x ?? wreck.pos.x + bx * r * 0.7, stern?.y ?? ((wreck.pos.y || 0) + .4), stern?.z ?? wreck.pos.z + bz * r * 0.7,
        0.16, 0.10, 0.75, 0.9, '#ffb35c',
        dx * sp + (wreck.vel ? wreck.vel.x * 0.6 : 0), dz * sp + (wreck.vel ? wreck.vel.z * 0.6 : 0), dx, dz,
        undefined, dy * sp + (wreck.vel?.y || 0) * .6, dy,
      );
    }
  }

export function emitReverseNozzleTrail(vfx, e, role, strength) {
    if (!vfx._scene || !e || !(strength > 0)) return;
    if (!reverseNeedleEmissionAllowed(vfx._usesProductionThruster(e))) return;
    // Production reverse is the player bow pair. Everyone else gets one swept sheet
    // per bow, or silence when the pool cannot admit them. No flash, no needle.
    vfx._admitOverflowReverseJet(e, role, strength);
  }

export function emitEngineTrail(vfx, e, throttle, dt, out = vfx._trailSpawnScratch) {
    const result = out || (vfx._trailSpawnScratch = { particles: 0, streaks: 0 });
    result.particles = 0;
    result.streaks = 0;
    if (!vfx._scene || !e) return result;
    if (vfx._usesProductionThruster(e)) return result;
    const drive = Math.max(0, Math.min(1.35, Number.isFinite(throttle) ? throttle : 0));
    if (drive <= 0.03) return result;
    vfx._admitOverflowMainJet(e, drive);
    return result;
  }

export function initEnergy(vfx) {
    if (!vfx._scene) return;
    const textures = loadKestrelThrusterTextures();
    const fleet = new FamilyProductionFleet(THREE, {
      textures,
      maxShips: FLEET_MAX_SHIPS,
      socketsPerShip: FLEET_SOCKETS_PER_SHIP,
      admitSubjectPipelines: (subject) => {
        const render = vfx.state && vfx.state.render;
        return render && typeof render.compileObjectPipelines === 'function'
          ? render.compileObjectPipelines(subject)
          : null;
      },
    });
    fleet.attachToScene(vfx._scene);
    const player = vfx.state.entities && vfx.state.entities.get(vfx.state.playerId);
    const profileId = vfx._profileIdForRow(player);
    const pack = resolveThrusterRecipes(profileId);
    vfx._productionEngineProfileId = pack.profileId;

    // Exact source nozzles, including the wreck-typed cutter head, share the production
    // continuous batch writer with sixteen retained independent channel responses.
    const ceresPlume = new ContinuousPlumeSystem(THREE, resolveThrusterRecipes('engine_industrial').main, {
      textures, maxSockets: 16, distortionEnabled: false,
    });
    vfx._scene.add(ceresPlume.group);
    ceresPlume.bindDynamicBuffers(vfx._scene);
    const ceresWorkfleet = createCeresWorkfleetPlumeBatch(ceresPlume, THREE.Vector3);
    const latchPlume=new ContinuousPlumeSystem(THREE,resolveThrusterRecipes('engine_industrial').main,{textures,maxSockets:8,distortionEnabled:false});vfx._scene.add(latchPlume.group);latchPlume.bindDynamicBuffers(vfx._scene);
    const latchNine=createLatchNinePlumeBatch(latchPlume,THREE.Vector3);

    // Unified plasma stream: player hero thruster (soft particles for root + history wake).
    // Solid ribbon + continuous card plume remain for NPCs / fallback; player hero uses plasma.
    const plasmaStream = vfx._openingPlayerPlasma
      || new PlasmaStreamSystem(THREE, PLAYER_PLASMA_STREAM_RECIPE);
    vfx._openingPlayerPlasma = null;
    plasmaStream.attach(vfx._scene);

    // Bow retro jets: the same swept-ribbon + forge family as the main drive, driven continuously
    // from signed reverse demand. See PLAYER_RETRO_VOLUME_RECIPE for why this is no longer an impulse.
    const retroVolume = new PlayerRetroJets(THREE, {
      name: 'sf-retro-jets',
      recipe: PLAYER_RETRO_VOLUME_RECIPE,
    });
    retroVolume.attach(vfx._scene);

    // Massline ribbon: a thin tube energy volume drawn between the player and a tethered target.
    // Reuses the energy shader (turbulent core + halo) rather than the dedicated ribbon shader so it
    // needs no per-vertex aAlong/aSide attributes (the tube geometry already provides them implicitly).
    const ribbonGeo = new THREE.CylinderGeometry(0.18, 0.18, 1.0, 8, 1, true);
    ribbonGeo.translate(0, 0.5, 0); // pivot at one end so we can scale along the tether axis
    ribbonGeo.rotateX(Math.PI / 2);
    const ribbonCore = createEnergyVolume(ribbonGeo, {
      name: 'sf-energy-massline',
      colorA: 0x42f5d4, colorB: 0x2ad4ff,
      coreIntensity: 5.0, haloIntensity: 2.2, noiseScale: 2.4, flowSpeed: 3.2, pulse: 1.4,
    });

    ribbonCore.visible = false;
    vfx._scene.add(ribbonCore);
    // Compatibility aliases: plumeSystem/rcsSystem point at the player's active family.
    const playerPlume = fleet.familyPlume(profileId) || fleet.families[0].plume;
    const playerRcs = fleet.playerRcsSystem() || fleet.families[0].rcs;
    vfx._energy = {
      fleet,
      ceresWorkfleet,
      latchNine,
      plumeSystem: playerPlume,
      rcsSystem: playerRcs,
      plasmaStream,
      retroVolume, sideJets: createSideJets(THREE, vfx._scene),
      thrusterTextures: textures,
      engineProfileId: pack.profileId,
      recipePack: pack,
      ribbon: ribbonCore,
      ribbonGeo,
      plumeDrive: 0,
      boostBlend: 0,
      rcsCooldown: 0,
      fleetDiag: null,
    };
    if (!vfx._retroSockets) {
      // Exactly the bow retro pair. Preallocated and mutated so the render path never allocates.
      vfx._retroSockets = [
        { x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 },
        { x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 },
      ];
      vfx._retroSocketView = [];
      // Last held bow pose in SHIP-LOCAL space (offset from hull origin + local axis), so a
      // released brake can spool down attached to the hull — a frozen render-local pose would
      // stay behind in the world while the ship flies on (B10).
      vfx._retroHeldSockets = [
        { lx: 0, ly: 0, lz: 0, lax: 1, laz: 0, role: 'reverse-left' },
        { lx: 0, ly: 0, lz: 0, lax: 1, laz: 0, role: 'reverse-right' },
      ];
      vfx._retroHeldCount = 0;
      vfx._retroParams = { ...PLAYER_RETRO_VOLUME_RECIPE, drive: 0, boost: 0, turbulence: 0 };
    }
  }

export function emitSeekerTells(vfx, dt) {
    if (!vfx._scene) return false;
    const frame = vfx._weaponPresenter?.projectileSample;
    const pursuing = frame?.pursuingPlayer.length || 0;
    const total = pursuing + (frame?.otherSeekers.length || 0);
    if (!total) {
      vfx._clearSeekerTells();
      return false;
    }
    const state = vfx.state;
    const simTime = Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : (vfx._t || 0);
    const reduced = !!(state.settings && state.settings.video && state.settings.video.motionReduce);
    const flashReduced = !!(state.settings?.accessibility?.flashReduce || state.settings?.video?.flashReduce);
    const player = vfx.helpers && vfx.helpers.player ? vfx.helpers.player() : vfx._ent(state.playerId);
    if (player?.alive === false || !Number.isFinite(player?.pos?.x) || !Number.isFinite(player.pos.z)) {
      vfx._clearSeekerTells(); return false;
    }
    const pose = readPresentedPose(player, state, vfx._seekerPilotPose ||= { x: 0, y: 0, z: 0, rot: 0 });
    const next = vfx._seekerTellNext || (vfx._seekerTellNext = new Map());
    const stamp = (vfx._seekerTellStamp = (vfx._seekerTellStamp + 1) >>> 0);
    const range2 = SEEKER_TELL_MAX_RANGE_WU * SEEKER_TELL_MAX_RANGE_WU;
    const sizes = vfx._seekerTellSizesScratch || (vfx._seekerTellSizesScratch = {});
    let retained = 0, anyLit = false, soonest = Infinity, incoming = null;
    // The bolt walk grouped only guided rounds, in their displayed order.
    // Keep the pilot's pursuers first without visiting ordinary tracers.
    for (let i = 0; i < total && (i < pursuing || retained < SEEKER_TELL_MAX_ACTIVE); i++) {
      const sample = i < pursuing ? frame.pursuingPlayer[i] : frame.otherSeekers[i - pursuing];
      const e = sample.guidance;
      if (!e?.alive || vfx._ent(sample.id) !== e || (e.occupantGeneration ?? 0) !== sample.life) continue;
      const returned = seekerTellReturned(e.data);
      const huntsYou = !returned && i < pursuing;
      // Audio and the chase clamp follow the first impact even when all
      // lamp slots are full. A fast missile may arrive before a nearer one.
      const eta = huntsYou ? seekerSampleTimeToImpact(sample, player, pose) : Infinity;
      if (eta < soonest) { soonest = eta; incoming = sample; }
      if (retained >= SEEKER_TELL_MAX_ACTIVE) continue;
      const ex = sample.x, ez = sample.z;
      const dx = pose.x - ex, dy = pose.y - (sample.y || 0), dz = pose.z - ez;
      if (dx * dx + dy * dy + dz * dz > range2) continue;
      retained++;
      let entry = next.get(e.id);
      if (entry && (entry.entity !== e || entry.generation !== e.occupantGeneration || entry.worldEpoch !== sample.worldEpoch)) {
        vfx._retireSeekerTell(entry);
        next.delete(e.id); entry = null;
      }
      if (!entry) {
        entry = { entity: e, generation: e.occupantGeneration, worldEpoch: sample.worldEpoch, phase: seekerTellPhase(e.id),
          sprite: null, slot: -1, serial: -1, stamp };
        next.set(e.id, entry);
      }
      entry.stamp = stamp;
      if (entry.huntsYou !== huntsYou || entry.returned !== returned
        || entry.reduced !== reduced || entry.flashReduced !== flashReduced) {
        vfx._retireSeekerTell(entry);
        entry.returned = returned;
        entry.huntsYou = huntsYou; entry.reduced = reduced; entry.flashReduced = flashReduced;
      }
      // Break-roll timing: a round hunting the pilot inside 1.2 s of impact pulses faster
      // and swells as the clamp closes (seekerTell.js owns the read; urgency 0 otherwise).
      const urgency = seekerUrgencyAt(eta);
      if (!returned && !seekerTellLit(e.id, simTime, reduced, flashReduced, entry.phase, urgency)) {
        vfx._retireSeekerTell(entry); continue;
      }
      const ey = (sample.y || 0) + 0.35;
      let sprite = entry.sprite;
      if (!sprite || !sprite.alive || sprite.admissionSerial !== entry.serial) {
        seekerTellSizes(e.radius, sizes, urgency);
        const scale = returned ? 1.2 : 1;
        const gain = returned ? SEEKER_TELL_GAIN_RETURNED : huntsYou ? SEEKER_TELL_GAIN_YOU : SEEKER_TELL_GAIN_OTHER;
        const color = returned ? SEEKER_TELL_COLOR_RETURNED : huntsYou ? SEEKER_TELL_COLOR_YOU : SEEKER_TELL_COLOR_OTHER;
        sprite = vfx._spawnSprite(SPR_FLASH, ex, ey, ez,
          SEEKER_TELL_LIFE_S * (reduced ? SEEKER_TELL_REDUCED_PERIOD_MUL : 1),
          sizes.size0 * scale, sizes.size1 * scale, gain, 0, color, 0, 0, 1, 0);
        if (!sprite) continue;
        entry.sprite = sprite;
        entry.serial = sprite.admissionSerial;
        entry.slot = vfx._activeSprites[vfx._liveSpriteCount - 1];
      }
      // Attach to the current presented projectile pose.
      const local = vfx._toLocalXZ(ex, ez, vfx._spawnLocalXZ);
      sprite.x = local.x; sprite.y = ey; sprite.z = local.z;
      if (flashReduced || returned) sprite.age = 0;
      anyLit = true;
    }
    vfx._seekerTellCullEach ||= (entry, id) => {
      if (entry.stamp !== vfx._seekerTellStamp) { vfx._retireSeekerTell(entry); vfx._seekerTellNext.delete(id); }
    };
    next.forEach(vfx._seekerTellCullEach);
    // Break-roll timing cues from the most urgent pursuer: chase-view clamp jaws either
    // side of the hull (racing steering view only) and the climbing danger tone on the
    // audio:cue seam (same seam as the lock-transition cues above). seekerTell.js owns
    // both reads; this adapter owns cadence and the sprite pool.
    const maxUrgency = seekerUrgencyAt(soonest);
    vfx._syncSeekerClampJaws(player, resolveSteeringView(state) === 'racing' ? maxUrgency : 0, reduced, pose);
    if (soonest <= 3 && vfx.bus) {
      const tone = seekerTellDangerTone(maxUrgency);
      const first = vfx._seekerDangerAcc == null;
      vfx._seekerDangerAcc = (vfx._seekerDangerAcc ?? 0) + (Number.isFinite(dt) ? dt : 0);
      // A brief loss of guidance or a handoff across the 3s line isn't a new salvo.
      const gap = simTime - vfx._seekerLastThreat;
      const announce = first && !(gap >= 0 && gap < 1.5);
      vfx._seekerLastThreat = simTime;
      if (announce || (tone.intervalS > 0 && vfx._seekerDangerAcc >= tone.intervalS)) {
        vfx._seekerDangerAcc = 0;
        vfx.bus.emit('audio:cue', { id: 'sfx_seeker_inbound', gain: tone.gain || 0.26,
          position: { x: incoming.x, z: incoming.z },
          rate: maxUrgency > 0 ? tone.rate : 0.8, captionOwned: !announce });
      }
    } else {
      vfx._seekerDangerAcc = null;
    }
    return anyLit;
  }

export function emitProjectileTrails(vfx, dt) {
    if (!vfx._scene) return false;
    resetProjectileTrailDiag(vfx._projectileTrailDiag);
    const frame = vfx._weaponPresenter?.projectileSample;
    const diag = vfx._projectileTrailDiag;
    diag.candidates = frame?.count ?? 0;
    const list = frame?.trails;
    if (!list?.length) return false;

    const video = vfx.state.settings && vfx.state.settings.video;
    const q = (video && video.particleQuality) || 'high';
    const qualityMul = q === 'low' ? 0.45 : (q === 'med' || q === 'medium' ? 0.72 : 1.0);
    const motionMul = (video && video.motionReduce) ? 0.5 : 1.0;
    const burst = (vfx._burst || 1) * qualityMul * motionMul;
    const exceptionalSpeed = vfx._exceptionalSpeed
      ?? ((video && video.motionReduce) ? 0 : readOwnedExceptionalSpeed(vfx.state));

    let anySpawned = false;
    for (let i = 0; i < list.length; i++) {
      const sample = list[i];
      const e = sample.entity;
      const bodyRec = stepProjectileBody(frame.bodies, e, dt);
      if (!sample.onFrame || bodyRec.reset || bodyRec.stopped) continue;
      const plan = buildProjectileTrailSpawnPlan(sample.recipe.trail, e, burst, vfx._projectileTrailPlanScratch, sample);
      if (plan.skip) continue;
      if (plan.mode === 'propelled') {
        // Smoke is time-cadenced (20 Hz), not frame-cadenced: a 30 Hz present must not halve
        // the wake density. The accumulator rides the projectile body record, so it dies with
        // the shot and each round keeps a stable phase offset instead of pulsing in lockstep.
        plan.emitSmoke = vfx._projectileSmokeCadenceStep(bodyRec, e.id, dt);
      }
      const playerExceptional = e.ownerId === vfx.state.playerId ? exceptionalSpeed : 0;
      if (vfx._executeProjectileTrailPlan(plan, diag, playerExceptional)) anySpawned = true;
    }
    return anySpawned;
  }

export function emitTrails(vfx, dt) {
    vfx._trailAcc = (vfx._trailAcc || 0) + dt;
    // emit at ~60 Hz cadence (one trail particle per ship per ~16ms)
    if (vfx._trailAcc < 0.016) return false;
    const step = vfx._trailAcc; vfx._trailAcc = 0;
    vfx._trailFrameIndex++;
    resetTrailBudgetDiag(vfx._trailBudgetDiag);
    const table = vfx._ensurePresentedSockets();
    const list = table.trailRows;
    const ctx = vfx._trailContext();
    // Damage-emission budget for this tick: only the DAMAGE_EMIT_CAP damaged hulls nearest the
    // camera may smoke/spark/burn (see _damageEmitAllows); the rest stay silent this tick.
    vfx._refreshDamageEmitRanking(table.damagedHulls, ctx.cameraX, ctx.cameraZ, true);
    vfx._trailBudgetDiag.trailCandidates = table.count;
    vfx._trailBudgetDiag.trailEmittersSkipped = table.skippedTrails;

    for (let i = 0; i < list.length; i++) {
      const row = list[i];
      const e = row.entity;
      const driveInfo = row.drive;
      const braking = !!(driveInfo.retroOnly || (driveInfo.reverse > 0.05));
      if (driveInfo.drive < 0.055 && !braking) {
        // OVH-06b: a wounded body smokes even at rest (the ladder is hull truth, not throttle).
        if (e.hullMax && e.hull < e.hullMax && bodyDamageTier(e.hull, e.hullMax) > 0) {
          vfx._emitDamageSmoke(e, e.hull / e.hullMax, step);
        }
        continue; // idle ships emit no engine trail
      }
      const spawned = vfx._trailSpawnScratch
        || (vfx._trailSpawnScratch = { particles: 0, streaks: 0 });
      spawned.particles = 0;
      spawned.streaks = 0;
      if (driveInfo.drive > 0.03) {
        vfx._emitEngineTrail(e, driveInfo.drive, step, spawned);
      }
      vfx._recordTrailBudget(row.trailTier, spawned);
      // Overflow brake is a bow sheet. Production ships already own an honest retro jet.
      if (braking && !vfx._usesProductionThruster(e)) {
        const strength = Math.max(driveInfo.reverse || 0, driveInfo.brake || 0, 0.45);
        vfx._emitReverseNozzleTrail(e, 'reverse-left', strength);
        vfx._emitReverseNozzleTrail(e, 'reverse-right', strength);
      }
      if (e.hullMax && e.hull < e.hullMax && bodyDamageTier(e.hull, e.hullMax) > 0) {
        vfx._emitDamageSmoke(e, e.hull / e.hullMax, step);
      }
    }
    vfx._publishTrailBudgetDiag();
    return true;
  }

export function emitDamageSmoke(vfx, e, frac, dt) {
    if (!vfx._scene) return;
    // Emission budget: beyond the DAMAGE_EMIT_CAP damaged hulls nearest the camera this hull
    // emits no smoke, sparks or fire (dying wrecks are exempt — see _damageEmitAllows).
    if (!vfx._damageEmitAllows(e)) return;
    // severity 0..1: 0 at the first damage state (60%, OVH-06b), 1 at death's door (0%)
    const severe = Math.max(0, Math.min(1, (0.60 - frac) / 0.60));
    const bodyTier = bodyDamageTier(e.hull, e.hullMax);
    // emit rate scales with severity; cap so a swarm of wounded ships can't drown the pool.
    // throttle the smoke to ~every other trail tick to stay cheap, harder when critical.
    // Per-body cadence: one global accumulator let a single wounded ship starve every other.
    const smokeAcc = vfx._smokeAccById || (vfx._smokeAccById = new Map());
    if (smokeAcc.size > 256) smokeAcc.clear();
    const acc = (smokeAcc.get(e.id) || 0) + dt * (0.6 + severe * 1.4);
    if (acc < 0.032) { smokeAcc.set(e.id, acc); return; }
    const n = acc >= 0.064 ? 2 : 1;
    smokeAcc.set(e.id, 0);

    // Plate wounds follow the same pose as the sockets. A failed port controls the tinted vent.
    const fitted = hasFittedSubsystem(vfx.state?.combat?.entities?.[String(e.id)]?.subsystems);
    const causeLayer = vfx._ensureCauseMarks();
    const wounds = causeLayer
      ? collectHullWounds(causeLayer.scars, e.id, vfx._causeNow(), vfx._woundScratch || (vfx._woundScratch = []))
      : null;
    const hasWounds = !!(wounds && wounds.length);
    const pointOut = vfx._woundPointScratch ||= {};
    if (hasWounds) vfx._woundBeatScratch ||= {};
    const r = e.radius || 4;
    // Released gas keeps some of the carrier's velocity on all three axes.
    const vx = (e.vel.x || 0) * 0.15, vy = (e.vel.y || 0) * 0.15, vz = (e.vel.z || 0) * 0.15;
    const now = vfx._causeNow();

    for (let k = 0; k < n; k++) {
      let slot = null;
      let point;
      if (hasWounds) {
        // Round-robin the hottest wounds so one emit cycle samples the damage map instead of
        // always the same hole. Deterministic off the emit counter — no sim RNG consumed.
        vfx._woundCursor = ((vfx._woundCursor || 0) + 1) % wounds.length;
        slot = wounds[vfx._woundCursor].slot;
        point = woundWorldPoint(slot, e, pointOut);
        if (!point) slot = null;
      }
      if (!slot) {
        // Once the wound cools, only the port planner may vent a fitted ship.
        if (fitted) continue;
        // pick a spot on the hull: alternate rear-ish and mid-side so the smoke looks like it's
        // venting from multiple breaches, not a single exhaust.
        const off = (k === 0 ? -0.3 : 0.25) * r + (Math.random() - 0.5) * r * 0.4;
        const lat = (Math.random() - 0.5) * r * 0.7;
        point = projectDamagePoint(pointOut, e, off, lat);
      }
      const { x: sx, y: sy, z: sz } = point;
      const beat = slot ? resolveWoundBeat(slot, now, vfx._woundBeatScratch) : null;

      // grey smoke puff: grows, drifts back, fades. Long life + low drag = a lingering trail.
      vfx._c0.set(vfx._SMOKE_GREY); vfx._c1.set(vfx._SMOKE_DARK);
      const drift = 4 + Math.random() * 6;
      const da = Math.atan2(-(e.vel.z || drift), -(e.vel.x || 0)) + (Math.random() - 0.5) * 1.2;
      vfx._spawnParticle(
        sx, sz,
        vx + Math.cos(da) * drift * 0.4, vz + Math.sin(da) * drift * 0.4,
        0.9 + severe * 0.6,        // life: longer when worse
        2.2 + severe * 1.5,        // size0: small
        6.0 + severe * 5.0,        // size1: billows out
        vfx._c0, vfx._c1,
        0.6,                        // drag: low, so it lingers
        sy + 0.3 + Math.random() * 0.5,
        vy + 3.0 + Math.random() * 2.0,
      );

      // Fresh energy-weapon wound: a short breath of the striking weapon's own tinted vapor,
      // dimmer and tighter than the grey billow, gone well before the scar's weapon glow —
      // the vent names the gun, the grey smoke keeps saying "hurt here" after it clears.
      if (beat && beat.vent01 > 0) {
        vfx._c0.setRGB(beat.r, beat.g, beat.b);
        vfx._c1.set(vfx._SMOKE_GREY);
        vfx._spawnParticle(
          sx, sz,
          vx * 0.5, vz * 0.5,
          0.45 + beat.vent01 * 0.25, // short breath, tied to the vent window
          1.2 + beat.heat,           // tighter than the grey puff
          3.4 + beat.heat * 1.6,
          vfx._c0, vfx._c1,
          1.2,                       // more drag: the gas stalls at the tear
          sy + 0.2, vy * 0.5 + 4.2,
        );
      }

      // OVH-06b damage ladder. <=60%: the smoke above. <=30%: sparks off the wound seat.
      // <=10%: flame at the seat. Seeded from the body id and the trail frame, so the same
      // moment draws the same picture and nothing here touches state.rng or Math.random.
      if (bodyTier >= BODY_TIER_SPARKS && vfx._leanEffects) {
        const local = vfx._toLocalXZ(sx, sz, vfx._spawnLocalXZ);
        const rates = tierEmitRates(bodyTier);
        const frameKey = vfx._trailFrameIndex | 0;
        const flashReduced = vfx._isReduced();
        if (seed01(e.id, frameKey, 41 + k) < rates.spark / 24 * (flashReduced ? 0.5 : 1)) {
          const a = seedSigned(e.id, frameKey, 51 + k) * Math.PI;
          const sp = 14 + seed01(e.id, frameKey, 61 + k) * 22;
          vfx._leanEffects.spawnSpark(local.x, sy + 0.3, local.z, Math.cos(a) * sp + vx, vy + 6,
            Math.sin(a) * sp + vz, hash32(e.id, frameKey, k, 'wound'), flashReduced ? 0.5 : 0.85);
        }
        if (bodyTier >= BODY_TIER_FIRE && seed01(e.id, frameKey, 71 + k) < rates.fire / 24) {
          const fa = seedSigned(e.id, frameKey, 81 + k) * 0.6;
          vfx._leanEffects.spawnEmber(local.x, sy + 0.8, local.z, vx + Math.cos(fa) * 3,
            vy + 16 + seed01(e.id, frameKey, 91 + k) * 10, vz + Math.sin(fa) * 3,
            hash32(e.id, frameKey, k, 'fire'));
        }
      }
    }
  }

function hasFittedSubsystem(subsystems) {
  for (const id in subsystems) if (subsystems[id]) return true;
  return false;
}

function resetTrailBudgetDiag(diag) {
  diag.trailCandidates = 0;
  diag.trailEmittersFull = 0;
  diag.trailEmittersNormal = 0;
  diag.trailEmittersReduced = 0;
  diag.trailEmittersSkipped = 0;
  diag.trailParticlesSpawned = 0;
  diag.trailStreaksSpawned = 0;
  diag.trailSpritesSpawned = 0;
  return diag;
}

function resetProjectileTrailDiag(diag) {
  diag.candidates = 0;
  diag.particlesSpawned = 0;
  diag.streaksSpawned = 0;
  diag.spritesSpawned = 0;
  for (let i = 0; i < PROJECTILE_TRAIL_DIAG_CLASSES.length; i++) {
    const totals = diag.byClass[PROJECTILE_TRAIL_DIAG_CLASSES[i]];
    totals.particles = 0;
    totals.streaks = 0;
    totals.sprites = 0;
  }
  return diag;
}
