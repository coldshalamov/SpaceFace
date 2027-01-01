// Per-frame rope update passes, moved out of vfx.js (STRUCT-SPLIT-VFX-UPDATES).
// Verbatim; vfx.js keeps one-line delegates so per-frame order is unchanged.

import * as THREE from 'three';
import { EVENT_LIGHT_GAIN } from '../../vfxColorLightDirector.js';
import { FieldForcePresentation } from '../../forceLanguage/fieldForcePresentation.js';
import { GyreSnarePresentation } from '../../forceLanguage/gyreSnarePresentation.js';
import { updateMonofilamentBlade as updateMonofilamentBladeLib } from '../monofilamentBlade.js';
import { powerHeld, powerPreviewPlan } from '../../../data/powerPreview.js';











import { frameClock, worldNowFor } from '../../worldFrame.js';
import { LOOT_MAGNET_MAX_TRAILED, SPR_FLASH, VFX_POWER_PREVIEW_HZ, collisionVisualEntity, lootTrailColorFor, releaseKillHold, resolveMasslineAccessibilityPolicy, writeWinchMouth } from '../handlers/shared.js';

import { entityIndexLaneVersion, indexedTypeScan } from '../../../world/livingWorldViews.js';

import { updateEnergyMaterial } from '../../energy/energyMaterials.js';



import { readPresentedPose } from '../../presentedFrameRecord.js';
import { tableVfxDrawWuFromState } from '../../tabletopPolicy.js';
import { resolveVfxAccessibilityProfile } from '../../vfxAccessibility.js';

import { bindKillStreak } from '../effectsCause.js';

import { drawLootWake } from '../lootWake.js';
export function updateCauseMarks(vfx) {
    const layer = vfx._causeMarks || vfx._ensureCauseMarks();
    if (!layer) return;
    const sector = vfx.state && vfx.state.sectorId;
    if (sector !== vfx._causeSectorId) {
      vfx._causeSectorId = sector;
      layer.clear();
    }
    const entities = vfx.state && vfx.state.entities;
    const now = vfx._causeNow();
    if (entities && typeof entities.get === 'function') {
      bindKillStreak(layer.handoff, entities, now, indexedTypeScan(vfx.state, 'wrecks'));
    }
    vfx._causeEntityResolver ||= (id, generation) => collisionVisualEntity(vfx, id, generation);
    layer.update(now, vfx._causeEntityResolver, vfx._isReduced(), entities);
  }

export function updatePendingDetonations(vfx) {
    const list = vfx._pendingDetonations;
    if (vfx._heldShots) vfx._heldShots.length = 0;
    if (!vfx._detonationCount) return;
    const presented = worldNowFor(vfx.state);
    const now = Number.isFinite(presented) ? presented : (vfx._t || 0);
    // Keep survivors in receipt order. Reuse released records at the tail.
    let keep = 0;
    for (let i = 0; i < vfx._detonationCount; i++) {
      const rec = list[i];
      if (now >= rec.at) {
        const payload = rec.p;
        releaseKillHold(rec, vfx._freeKillParts);
        vfx._startKillFireball(payload, rec.classId, rec.radius, rec.cause, rec.mass);
      } else {
        if (rec.showShot) (vfx._heldShots ??= []).push(rec.shot);
        list[i] = list[keep];
        list[keep++] = rec;
      }
    }
    vfx._detonationCount = keep;
  }

const FRIEND_LIGHT = new THREE.Color(0x3fc4ff);

export function updateVerbMarks(vfx) {
    const clk = frameClock(vfx.state);
    const opts = vfx._telekinesisOpts;
    if (!opts) return;
    opts.reduced = vfx._isReduced();
    opts.wallDt = clk.wallDt;
    opts.wallT = clk.wallT;
    opts.frame = clk.frame;
    opts.rate = clk.rate;
    if (vfx._telekinesisVfx) vfx._telekinesisVfx.update(vfx.state, vfx._telekinesisLocalize, opts);
    opts.held = vfx._telekinesisVfx?.held() || null;
    opts.preview = vfx._powerPreviewPlan;
    opts.cable = vfx._tetherCable;
    const reticle = vfx._targetReticle;
    if (!reticle) return;
    // The swarm's tail lives in the winch, wherever the hull carries it this frame.
    const ship = vfx.state.entities?.get?.(vfx.state.playerId);
    const mouth = opts.mouth ||= { ax: 0, ay: 0, az: 0, pose: { misses: 3 } };
    opts.winch = ship?.alive && writeWinchMouth(ship, mouth, vfx._renderInterpolationAlpha(), vfx.state) ? mouth : null;
    reticle.update(vfx.state, vfx._telekinesisLocalize, opts);
    // A little of its light on whatever it hangs over, from the pool every effect shares and behind all of them.
    const { body } = reticle.swarm, frame = reticle._debug.frame;
    if (body.visible && !frame.asleep && !frame.crowd && frame.fade > 0.5) {
      const at = frame.body;
      vfx._sustainEffect('friend', at.x, at.y + 4, at.z, FRIEND_LIGHT, 70 / EVENT_LIGHT_GAIN, 62, 0.04, 'self');
    }
  }

export function updatePowerPreview(vfx, dt) {
    const pv = vfx._powerPreview;
    if (!pv) return false;
    const state = vfx.state;
    const held = state ? powerHeld(state) : null;
    if (!held) return vfx._updateHeldThrow(pv, state);
    const replan = vfx._consumeCadence('_cadencePowerPreview', dt, VFX_POWER_PREVIEW_HZ);
    if (replan || !vfx._powerPreviewPlan || vfx._powerPreviewPlan.power !== held) {
      vfx._powerPreviewPlan = powerPreviewPlan(state, held);
    }
    return pv.update(vfx._powerPreviewPlan, vfx._powerPreviewLocalize, state);
  }

export function updateMonofilamentBlade(vfx) {
    if (!vfx._monofilamentBlade) return false;
    const state = vfx.state;
    const tether = state && state.player && state.player.tether;
    const player = vfx.helpers && typeof vfx.helpers.player === 'function'
      ? vfx.helpers.player()
      : (state && vfx._ent(state.playerId));
    return updateMonofilamentBladeLib(
      vfx._monofilamentBlade,
      state,
      tether,
      player,
      vfx._ent,
      vfx,
      vfx._monofilamentBlade.writeEndpoints,
      vfx._renderInterpolationAlpha,
      vfx._toLocalXZ,
      resolveMasslineAccessibilityPolicy,
    );
  }

export function updatePowerFx(vfx, dt) {
    if (!vfx._powerFx) {
      // Normally created and warmed at init; this covers a scene that arrived later.
      if (!vfx.state || vfx.state.mode !== 'flight') return;
      if (!vfx._ensurePowerFx()) return;
      vfx._powerFx.warm();
    }
    vfx._powerFx.update(dt, vfx.state);
  }

export function updateFieldGeometry(vfx, dt) {
    if (!vfx._fieldGeomInitialized) {
      if (!vfx._fieldFlowRelevant()) return;
      vfx._initFieldGeometry();
    }
    if (vfx._fieldGeom) {
      // Swept surfaces grow every frame by the frame's own delta (no 30 Hz stepping).
      vfx._fieldGeomLast = vfx._fieldGeom.update(dt, vfx.state);
      return vfx._fieldGeomLast;
    }
  }

export function updateGyreSnare(vfx, dt) {
    if (!vfx._gyreSnareFx && vfx._gyreRelevant()) vfx._initGyreSnare();
    if (vfx._gyreSnareFx) vfx._gyreSnareFx.update(dt, vfx.state);
    vfx._updateGyrePayloadLight();
  }

export function updateGyrePayloadLight(vfx) {
    const source = vfx._gyreSnareFx?.payloadLight;
    if (!source?.active) return;
    // The presenter bakes its material calm factor into this read. Recover the authored
    // peak so the same accessibility conversion applies to every requested light.
    const profile = resolveVfxAccessibilityProfile(vfx.state?.settings);
    const calm = profile.id.includes('flash') ? 0.55 : 1;
    vfx._sustainEffect('gyre-payload', source.x, source.y, source.z, source.color,
      source.intensity / calm, source.range, 0.9, vfx.state?.gyreSnare?.launchedId ?? vfx.state?.playerId);
  }

export function updateLootMagnet(vfx, step) {
    vfx._lootMagnetLive = 0;
    const state = vfx.state;
    if (vfx._lootMagnetQuietEmpty) {
      if (entityIndexLaneVersion(state, LOOT_MAGNET_LANES) === vfx._lootMagnetQuietIndexVersion) return 0;
      vfx._lootMagnetQuietEmpty = false;
    }
    const player = vfx.helpers?.player ? vfx.helpers.player() : vfx._ent(state.playerId);
    if (!player?.alive || !player.pos) return 0;
    const pickups = indexedTypeScan(state, 'pickups');
    const payloads = indexedTypeScan(state, 'payloads');
    if (!pickups.length && !payloads.length) {
      vfx._lootMagnetQuietIndexVersion = entityIndexLaneVersion(state, LOOT_MAGNET_LANES);
      vfx._lootMagnetQuietEmpty = vfx._lootMagnetQuietIndexVersion !== -1;
      return 0;
    }
    const tableWu = vfx._tableVfxDrawWu || tableVfxDrawWuFromState(state);
    const now = worldNowFor(state);
    const bay = readPresentedPose(player, state, _lootIntakePose);
    let drawn = 0;
    for (let pass = 0; pass < 2 && drawn < LOOT_MAGNET_MAX_TRAILED; pass++) {
      const list = pass === 0 ? pickups : payloads;
      // Unindexed fallback returns the same entityList for both buckets — one pass covers it.
      if (list === pickups && pass === 1) break;
      for (let i = 0; i < list.length && drawn < LOOT_MAGNET_MAX_TRAILED; i++) {
        if (drawLootWake(vfx, list[i], player, bay, now, step, tableWu, SPR_FLASH, lootTrailColorFor)) drawn++;
      }
    }
    vfx._lootMagnetLive = drawn;
    return drawn > 0 ? 1 : 0;
  }

export function updateMomentumSinkPresentation(vfx) {
    // Quiet-empty residual: consecutive cadence ticks still paid combat.entities
    // for-in + MOMENTUM_SINK status probes with zero live sinks. Latch after first
    // empty collect when statusNextPendingSeq is trustworthy; wake on seq bump.
    // Soft-GPU fps not claimed.
    const combat = vfx.state && vfx.state.combat;
    const pendingSeq = combat && Number.isInteger(combat.statusNextPendingSeq)
      ? combat.statusNextPendingSeq
      : null;
    if (vfx._momentumSinkQuietEmpty
      && pendingSeq != null
      && pendingSeq === vfx._momentumSinkQuietSeq) {
      return 0;
    }
    const sinks = vfx._momentumSinks;
    const count = sinks.collect(vfx.state);
    let emittedTargets = 0;
    try {
      const matter = count ? vfx._ensureStatusMatterVfx() : null;
      for (let i = 0; i < sinks.count; i++) {
        const row = sinks.rows[i];
        if (matter?.touchMomentum(row.entity, row.status, row, vfx.state)) emittedTargets++;
      }
    } finally {
      // No presentation seat may retain a body or combat record across restores.
      sinks.clear();
    }
    if (count === 0 && pendingSeq != null) {
      vfx._momentumSinkQuietEmpty = true;
      vfx._momentumSinkQuietSeq = pendingSeq;
    } else {
      vfx._momentumSinkQuietEmpty = false;
    }
    return emittedTargets;
  }

export function updateEnergyMassline(vfx, dt) {
    const { ribbon } = vfx._energy;
    const player = vfx.state.entities && vfx.state.entities.get(vfx.state.playerId);
    if (!player || !player.alive) { ribbon.visible = false; return; }
    // Find an active attachment owned or targeted by the player to render the ribbon along.
    const attachments = vfx.state.combat && vfx.state.combat.attachments && vfx.state.combat.attachments.byId;
    let att = null;
    if (attachments) {
      for (const key in attachments) {
        const a = attachments[key];
        // Player-OWNED tethers are drawn by the segmented tether cable (sag/whip/strain) — the
        // straight HDR ribbon here would double-draw as a stiff stick on top of it. The ribbon
        // still covers attachments where the player is the TARGET (something latched onto us).
        if (a.state === 'active' && a.ownerId === player.id && vfx._tetherCable) continue;
        if (a.state === 'active' && (a.ownerId === player.id || a.targetId === player.id)) { att = a; break; }
      }
    }
    if (!att) { ribbon.visible = false; return; }
    const other = vfx.state.entities.get(att.ownerId === player.id ? att.targetId : att.ownerId);
    if (!other || !other.alive) { ribbon.visible = false; return; }
    const dx = other.pos.x - player.pos.x, dz = other.pos.z - player.pos.z;
    const dist = Math.hypot(dx, dz);
    if (!(dist > 0.5)) { ribbon.visible = false; return; }
    const pLocal = vfx._toLocalXZ(player.pos.x, player.pos.z, vfx._spawnLocalXZ);
    ribbon.position.set(pLocal.x, 0, pLocal.z);
    // The authored cylinder extends from local 0 to +Z; rotate that axis onto the other endpoint.
    ribbon.rotation.y = Math.atan2(dx, dz);
    ribbon.scale.set(1, 1, dist);
    ribbon.visible = true;
    // Tension from the massline controller telemetry (set by attachments.js); overload drives the
    // chatter + color shift baked into the energy shader via the pulse uniform.
    const ml = att.masslineTelemetry;
    const tension = ml ? Math.min(1, ml.tensionFraction || 0) : 0;
    // Overload is the line's one load envelope (attachments.js publishes loadRatio), not a
    // second controller reading.
    const overload = Number(att.loadRatio) > 1;
    const core = ribbon.userData.energyCore;
    const halo = ribbon.userData.energyHalo;
    const intensity = 2.2 + tension * 2.4 + (overload ? 1.8 : 0);
    const radianceScale = vfx._bloomRadianceScale();
    const masslineA11y = resolveMasslineAccessibilityPolicy(vfx.state && vfx.state.settings);
    // Radiance is free to run above 1 (that is what makes a core clip to white); COVERAGE is not —
    // an alpha above ~0.8 on an additive volume stops reading as a volume and starts reading as a
    // painted decal. Clamp the two independently.
    const opacityScale = Math.min(1.35, Math.sqrt(radianceScale));
    const pulseTime = masslineA11y.animatePulse ? vfx._t : 0;
    if (core) updateEnergyMaterial(core.material, {
      time: pulseTime,
      intensity: intensity * radianceScale * masslineA11y.radianceScale,
      opacity: 0.42 * opacityScale * masslineA11y.opacityScale,
      pulse: (1.0 + tension * 0.9) * masslineA11y.pulseScale,
    });
    if (halo) updateEnergyMaterial(halo.material, {
      time: pulseTime,
      intensity: intensity * 0.35 * radianceScale * masslineA11y.radianceScale,
      opacity: 0.11 * opacityScale * masslineA11y.opacityScale,
      pulse: (1.0 + tension * 0.6) * masslineA11y.pulseScale,
    });
  }

const LOOT_MAGNET_LANES = ['pickups', 'payloads'];

const _lootIntakePose = { x: 0, y: 0, z: 0, rot: 0 };





export function localizeCueStrip(host, { positions, indexCount }) {
  const delta = host._toLocalXZ(0, 0, host._spawnLocalXZ);
  const count = indexCount * 2; // 6 indices per 4 xyz vertices
  for (let i = 0; i < count; i += 3) {
    const x = positions[i], z = positions[i + 2];
    positions[i] = (Number.isFinite(x) ? x : 0) + delta.x;
    positions[i + 2] = (Number.isFinite(z) ? z : 0) + delta.z;
  }
}

export function initFieldGeometry(vfx) {
    if (!vfx._scene || vfx._fieldGeomInitialized) return;
    vfx._fieldGeom = new FieldForcePresentation(vfx._scene, {
      toLocal: vfx._combatBeamLocalizer || ((x, z, out) => vfx._toLocalXZ(x, z, out)),
    });
    vfx._fieldGeomInitialized = true;
  }

export function initGyreSnare(vfx) {
    if (!vfx._scene || vfx._gyreSnareFx) return;
    vfx._gyreSnareFx = new GyreSnarePresentation(vfx._scene, {
      toLocal: vfx._combatBeamLocalizer || ((x, z, out) => vfx._toLocalXZ(x, z, out)),
    });
  }
