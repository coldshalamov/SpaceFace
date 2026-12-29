// Per-frame world update passes, moved out of vfx.js (STRUCT-SPLIT-VFX-UPDATES).
// Verbatim; vfx.js keeps one-line delegates so per-frame order is unchanged.

import { lockCueGain, lockCueRecipe } from '../../../audio/combatVerbCues.js';
import { createPointerRay } from '../../../core/pointerRay.js';
import { discEmitter, SAUCER_WEAPON_SLOTS } from '../../../data/saucer.js';
import { ACTIVE_COMBAT_BEAM_CAPACITY } from '../../../runtime/combatBeamFrames.js';
import { weaponReceiptOwner } from '../../../runtime/requiredWeaponOutcomes.js';
import { ActionVfx } from '../../actionVfx.js';
import { ArcadeStructuralFx } from '../../combat/arcadeStructuralFx.js';
import { CombatRewardFlight } from '../../combat/combatRewardFlight.js';
import { ExplosionRupture } from '../../combat/explosionRupture.js';
import { createGasSystem } from '../../combat/gas/gasVolumeField.js';
import { createInstancedSpriteBuckets } from '../../combat/instancedSpritePool.js';
import { NpcCableFx } from '../../combat/npcCableFx.js';
import { PersistentCombatBeamPool } from '../../combat/persistentBeams.js';
import { TetherWebFx } from '../../combat/tetherWebFx.js';
import { createDockingCradle, createDockingCradleGeometry, DOCKING_CRADLE_HOT_TINT, liveDockingReadout, updateDockingCradle as updateDockingCradleLib, writeDockingCradleGeometry } from '../../dockingCradle.js';
import { registerDynamicBufferOwner, assertDynamicBufferOwnerWritable, commitDynamicBufferOwner, markDynamicBufferItems } from '../../dynamicBufferRanges.js';
import { createPlumeMaterial, createPlumeVolume, updateEnergyMaterial } from '../../energy/energyMaterials.js';
import { createMasslineCenterline } from '../../masslineCableSurface.js';
import { createMasslineChainReadout, createMasslineChainReadoutGeometry } from '../../masslineChainReadout.js';
import { MASSLINE_CABLE_AMBER, MASSLINE_CABLE_BLUE, resolveMasslineCableProfile } from '../../masslinePresentation.js';
import { createMasslineReleaseArcPlan } from '../../masslineReleaseArc.js';
import { createMasslineRopeMaterial, createMasslineRopeSurface } from '../../masslineRope.js';
import { MASSLINE_SWING_TRACE_CAPACITY, MASSLINE_SWING_TRACE_REACH_RAD, createMasslineSwingTrace, createMasslineSwingTraceGeometry, createSwingHaul } from '../../masslineSwingTrace.js';
import { createPowerPreview } from '../../powerPreview.js';
import { readPresentedPose } from '../../presentedFrameRecord.js';
import { RockCuePresentation } from '../../rockCuePresentation.js';
import { createSalvageLampGeometry, SALVAGE_LAMP_CAP, SALVAGE_LAMP_MAX_RANGE_WU, salvageLampGlow01, salvageLampHalfWidthWu, salvageLampLive, writeSalvageLampQuads } from '../../salvageLamp.js';
import { createBerthSplatGeometry, createBerthSplatTexture } from '../../stationBerthLights.js';
import { createStormZoneGeometry, STORM_REDUCED_CHURN_MUL, STORM_RING1_RATE, STORM_RING2_RATE, resolveStormZonePlans, writeStormZoneGeometry } from '../../stormZoneField.js';
import { createTargetReticle } from '../../targetReticle.js';
import { createTelekinesisVfx } from '../../telekinesisVfx.js';
import { createToolConduitGeometry, installToolConduitShader } from '../../toolConduit.js';
import { fittedMuzzlePose } from '../../weapons/clearedSocket.js';
import { WEAPON_SOCKET_NAME, createWeaponVfxPresenter } from '../../weapons/index.js';
import { GateAperture } from '../gateAperture.js';
import { SPR_FLASH, resolveMasslineAccessibilityPolicy, writeTetherVisualEndpoints, MINING_BEAM_RELEASE_S, SPR_COMBUSTION, SPR_PUFF, VFX_POWER_PREVIEW_HZ, _tableLookAtScratch, _trailDrawnBody, cueChanged, hideCue, publishCue, scaleTint, wantedRingRimHalfWidth } from '../handlers/shared.js';
import { MasslineReleaseMatter } from '../masslineReleaseMatter.js';
import { createMonofilamentBlade } from '../monofilamentBlade.js';
import { createSeamMarkerPipelineMesh } from '../salvoSections.js';
import { POP_CAP, SPRITE_CAP } from '../transientSprites.js';
import * as THREE from 'three';
import { createCatalystPresentationAdapter } from '../../../features/kineticCatalysts/presentation.js';
import { createStormChasePresentation } from '../../../features/stormChase/presentation.js';
import { readWantedSearchVolume } from '../../../presentation/wantedSearchVolume.js';

import { SweptSurfaceBatch } from '../../forceLanguage/sweptSurfaceBatch.js';
import { gateEmergenceTickPlan } from '../../gateEmergenceRead.js';
import { wearHaulRims } from '../../haulPresentation.js';
import { STORM_STATIC_CADENCE_HZ, STORM_STATIC_REDUCED_CADENCE_HZ, stormStaticTickPlan } from '../../hazardStormRead.js';

import { salvageSeams } from '../../salvageSeams.js';

import { shouldDrawTableVfx, tableLookAtOrigin, tableVfxDrawWuFromState } from '../../tabletopPolicy.js';

import { occupantGenerationOf } from '../../../core/entity.js';
import { seamWorldPoint } from '../../../data/mining.js';
import { planHeldThrow, readHeldThrow, throwInHand } from '../../../data/powerPreview.js';
import { createSwitchbackView } from '../../../features/convoyRaid/view.js';
import { readCustomsWeir } from '../../../presentation/customsWeir.js';
import { ROUTE_RIBBON_BRIGHTNESS, routeRibbon, setPieceRibbons } from '../../../presentation/routeRibbon.js';
import { getPromptDeck } from '../../../ui/promptDeck.js';
import { entityMembershipVersion, indexedTypeScan } from '../../../world/livingWorldViews.js';
import { BeaconLampLayer } from '../../beaconLampLife.js';



import { drawnBody } from '../../frameView.js';
import { hullHitFlashBook } from '../../hullHitFlash.js';
import { presentedAnchorRot, presentedAnchorXZ } from '../../presentedAnchor.js';

import { clearThrownBodyTails, createThrownBodyTails, stepThrownBodyTails } from '../../thrownBodyTails.js';
import { resolveVfxAccessibilityProfile } from '../../vfxAccessibility.js';
import { frameClock, worldNowFor } from '../../worldFrame.js';
import { hitFlashLevel } from '../bodyHitRead.js';

import { ShipMarkers } from '../kit/shipMarkers.js';
import { mineralSeamTint, writeMineralSeam } from '../mineralSeams.js';
import { StationNightLightLayer } from '../stationNightLights.js';
import { collectHeatedMaterialBodies } from '../statusMatterVfx.js';
import { indexMembershipEpoch } from '../vfxWakeRegistry.js';
export function updateTransitSweep(vfx, dt) {
    if (vfx._transitSweepT < 0) return false;
    vfx._transitSweepT += dt;
    const k = vfx._transitSweepT / TRANSIT_SWEEP_DUR;
    const player = vfx.helpers && vfx.helpers.player ? vfx.helpers.player() : vfx._ent(vfx.state && vfx.state.playerId);
    if (k >= 1 || !player || !player.pos) {
      vfx._transitSweepT = -1;
      return false;
    }
    const heading = Number.isFinite(player.rot) ? player.rot : 0;
    const dx = Math.cos(heading), dz = Math.sin(heading);
    const half = (Number.isFinite(player.radius) ? player.radius : 3) * 2.2;
    const want = Math.floor(k * TRANSIT_SWEEP_COUNT);
    while (vfx._transitSweepSpawned < want) {
      const s = vfx._transitSweepSpawned / Math.max(1, TRANSIT_SWEEP_COUNT - 1);
      const off = half * (1 - 2 * s);
      vfx._spawnSprite(SPR_COMBUSTION,
        player.pos.x + dx * off, 0.3, player.pos.z + dz * off,
        0.4, 0.6, 1.8, 0.75, 0, '#7fe8ff', dx * 6, dz * 6, 0.3, Math.atan2(dz, dx));
      vfx._transitSweepSpawned++;
    }
    return true;
  }

export function updateStationSideEvents(vfx, step) {
    const slots = vfx._stationSideEventSlots;
    if (!slots || !slots.length) return 0;

    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      if (!slot.alive) continue;
      slot.age += step;
      if (slot.age >= slot.duration) {
        vfx._retireStationSideEvent(slot);
        continue;
      }

      const station = vfx._ent(slot.stationId);
      if (station && station.pos) {
        slot.centerX = station.pos.x;
        slot.centerZ = station.pos.z;
      } else if (slot.profile.trajectory === 'hull-crawl'
        || slot.profile.trajectory === 'docking-orbit'
        || slot.profile.trajectory === 'dish-sweep') {
        vfx._retireStationSideEvent(slot);
        continue;
      }
      // A bound patrol ends with its real ship. Unbound cosmetic launches run to expiry.
      if (slot.kind === 'patrol_launch' && slot.entityId != null) {
        const entity = vfx._ent(slot.entityId);
        if (!entity || entity.alive === false || !entity.pos) vfx._retireStationSideEvent(slot);
      }
    }
    return 0; // This lifecycle pass emits no sprites or trails.
  }

export function updateStationOperationVfx(vfx) {
    return vfx._stationOperationVfx?.update(vfx.state, vfx._inVfxFrame ? vfx._tableVfxDrawWu : undefined) || 0;
  }

export function updateStationNightLights(vfx) {
    if (!vfx.state) return 0;
    if (!vfx._stationNightLights) vfx._stationNightLights = new StationNightLightLayer();
    return vfx._stationNightLights.update(indexedTypeScan(vfx.state, 'stations'), vfx.state, vfx._berthLayer);
  }

export function updateBeaconLampLife(vfx) {
    if (!vfx.state) return 0;
    if (!vfx._beaconLampLife) vfx._beaconLampLife = new BeaconLampLayer();
    const accessibility = resolveVfxAccessibilityProfile(vfx.state && vfx.state.settings);
    // Beacons join and leave only with the non-projectile membership: walk the contacts for them on
    // a membership change, then hand the layer the few beacons (it keeps its own alive/pos check).
    const epoch = indexMembershipEpoch(vfx.state);
    const beacons = vfx._beaconLampScan || (vfx._beaconLampScan = []);
    const index = vfx.state.entityIndex;
    if (epoch === null || epoch !== vfx._beaconLampScanEpoch || index !== vfx._beaconLampScanIndex) {
      beacons.length = 0;
      for (const entity of indexedTypeScan(vfx.state, 'radarContacts')) {
        if (entity && entity.type === 'beacon') beacons.push(entity);
      }
      vfx._beaconLampScanEpoch = epoch;
      vfx._beaconLampScanIndex = index;
    }
    return vfx._beaconLampLife.update(
      beacons,
      Number.isFinite(worldNowFor(vfx.state)) ? worldNowFor(vfx.state) : vfx._t,
      accessibility.id !== 'full',
    );
  }

export function updateCeresJobActionVfx(vfx, dt) {
    if (!vfx._ceresJobActionVfx) return 0;
    const accessibility = resolveVfxAccessibilityProfile(vfx.state && vfx.state.settings);
    const reducedMotion = accessibility.id === 'reduced-motion'
      || accessibility.id === 'reduced-motion-and-flash';
    return vfx._ceresJobActionVfx.update(
      dt,
      reducedMotion,
      accessibility.flashOpacityScale < 1,
      vfx._ceresJobActionEmitter,
    );
  }

export function updateLawHeatTelegraph(vfx, dt) {
    if (!vfx._lawHeatTelegraph) return 0;
    // Quiet settled flight: idle law/heat still paid a11y resolve + controller.update
    // + stamp() alloc + light-pool find/release every tick with no live cues. Latch
    // after first empty publish; wake on scan/heat accept seq. Soft-GPU fps not claimed.
    const wakeSeq = vfx._lawHeatWakeSeq | 0;
    if (vfx._lawHeatQuietEmpty && wakeSeq === vfx._lawHeatQuietSeq) {
      return 0;
    }
    const accessibility = resolveVfxAccessibilityProfile(vfx.state && vfx.state.settings);
    const reducedMotion = accessibility.id === 'reduced-motion'
      || accessibility.id === 'reduced-motion-and-flash';
    const heatValue = vfx.state && vfx.state.player && Number.isFinite(vfx.state.player.heat)
      ? vfx.state.player.heat
      : null;
    const live = vfx._lawHeatTelegraph.update(dt, { reducedMotion, heatValue });
    vfx._applyLawHeatTelegraphLights(reducedMotion);
    if (live === 0) {
      vfx._lawHeatQuietEmpty = true;
      vfx._lawHeatQuietSeq = wakeSeq;
    } else {
      vfx._lawHeatQuietEmpty = false;
    }
    return live;
  }

export function updateMiningBeam(vfx, dt) {
    const beam = vfx._miningBeam;
    if (!beam || (!beam.active && beam.release <= 0)) return;
    const accessibility = resolveVfxAccessibilityProfile(vfx.state?.settings);
    const reduced = accessibility.id.includes('motion');
    beam.t += dt;
    beam.shaderShared.time.value = beam.t;
    beam.shaderShared.power.value = accessibility.flashOpacityScale;
    beam.shaderShared.motion.value = reduced ? 0 : 1;
    beam.shaderShared.flow.value = beam.verb === 'extract' ? -1 : 1;
    if (!beam.active) {
      beam.release = Math.max(0, beam.release - dt / MINING_BEAM_RELEASE_S);
      if (beam.release <= 0) { beam.mesh.visible = beam.glow.visible = false; return; }
    } else beam.attack = Math.min(1, beam.attack + dt / MINING_BEAM_ATTACK_S);
    const player = vfx.helpers?.player?.() || vfx._ent(vfx.state.playerId);
    const target = beam.targetId ? vfx._ent(beam.targetId) : null;
    // Cooling follows the same two machines. A replacement body in the
    // same slot must never pull either end of a dying conduit across space.
    if (!player?.alive || !target?.alive || occupantGenerationOf(target) !== beam.targetGeneration
        || occupantGenerationOf(player) !== beam.sourceGeneration) { vfx._onMiningStop(); return; }
    const alpha = vfx._renderInterpolationAlpha();
    const source = presentedAnchorXZ(player, alpha, beam.sourceAnchor, -1, vfx.state);
    const destination = presentedAnchorXZ(target, alpha, beam.targetAnchor, -1, vfx.state);
    const heading = presentedAnchorRot(player, alpha, -1, vfx.state);
    let sxG = source.x + Math.cos(heading) * (player.radius || 6) * .82;
    let szG = source.z + Math.sin(heading) * (player.radius || 6) * .82, sy = 1.5;
    const pose = vfx.helpers?.socketWorldPose?.(player.id, 'SOCKET_Mining_Front');
    if (pose) { sxG = pose.x; szG = pose.z; sy = pose.y || 0; }
    else if (beam.sourceSocket?.parent) {
      beam.sourceSocket.updateWorldMatrix(true, false);
      beam.sourceSocket.getWorldPosition(beam.socketPoint);
      const global = beam.sourceAnchor;
      global.x = beam.socketPoint.x; global.z = beam.socketPoint.z;
      vfx._frameMembrane?.toGlobal(global, global);
      sxG = global.x; szG = global.z; sy = beam.socketPoint.y;
    }
    const dx = sxG - destination.x, dz = szG - destination.z, dist = Math.hypot(dx, dz) || 1;
    const r = target.radius || 6;
    let txG = destination.x + dx / dist * r;
    let tzG = destination.z + dz / dist * r;
    if (beam.cutContact) {
      const yaw = presentedAnchorRot(target, alpha, -1, vfx.state);
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const { x, z } = beam.cutContact;
      txG = destination.x + x * c - z * s;
      tzG = destination.z + x * s + z * c;
    }
    // Only the broad-phase radius is known before the first cut. Let opaque
    // rock depth terminate the channel until the miner supplies its local hit.
    beam.shaderShared.embed.value = target.type === 'asteroid' && !beam.cutContact ? r : 0;
    const start = vfx._toLocalXZ(sxG, szG, vfx._spawnLocalXZ);
    const end = vfx._toLocalXZ(txG, tzG, vfx._entityLocalXZ);
    beam.shaderShared.start.value.set(start.x, sy, start.z);
    beam.shaderShared.end.value.set(end.x, (target.pos?.y ?? 1.5) + (beam.cutContact?.dy ?? 0), end.z);
    const verb = beam.verb || 'extract';
    // Substantial three-dimensional channels, independent of arrival/cutoff. The shader moves
    // material through them and articulates the receiving surface, including the cooling tail.
    // Energy collects on the work face. The transit stays narrow.
    beam.shaderShared.coreRadius.value = verb === 'cut' ? .46 : verb === 'repair' ? .75 : verb === 'transfer' ? .81 : .56;
    beam.shaderShared.sheathRadius.value = verb === 'cut' ? .93 : verb === 'repair' ? 1.27 : verb === 'transfer' ? 1.32 : 1.1;
    // One contact cadence for all tools. The conduit owns the continuous
    // work face, including reduced motion and the cooling tail.
    // Match the conduit shader's 130 ms outbound front. Extraction starts here.
    const cutting = verb !== 'extract' || !beam.cutContact || beam.t - beam.lastCut <= .14;
    if (beam.active && cutting && !beam.shaderShared.embed.value && !reduced && dt > 0 && (verb === 'extract' || beam.t >= 0.13)) {
      beam.sparkAcc += dt;
      if (beam.sparkAcc >= 0.06) {
        beam.sparkAcc %= 0.06;
        const workX = sxG - txG, workZ = szG - tzG;
        const chord = Math.hypot(workX, workZ);
        const outlet = beam.pointVelocity;
        const spin = target.angVel || 0;
        outlet.x = (target.vel?.x || 0) - spin * (tzG - destination.z);
        outlet.z = (target.vel?.z || 0) + spin * (txG - destination.x);
        if (chord > 0.001) vfx._ensurePowerFx()?.miningContact(txG, tzG, workX / chord, workZ / chord,
          verb, beam.serial + Math.floor(beam.t / 0.06), accessibility.flashOpacityScale, outlet,
          beam.shaderShared.end.value.y, beam.work, beam.t > .085 && !!beam.cutContact);
      }
    }
    beam.shaderShared.contactRadius.value = Math.max(3.6, Math.min(8, r * .65)) * (1 + .28 * beam.work);
    beam.shaderShared.targetRadius.value = r;
    beam.mesh.visible = beam.glow.visible = true;
    beam.mesh.material.opacity = verb === 'cut' ? .82 : .72;
    beam.glow.material.opacity = .14;
  }

export function updateWantedSearchRing(vfx) {
    const volume = readWantedSearchVolume(vfx.state,
      vfx._wantedVolume || (vfx._wantedVolume = {}));
    if (!vfx._wantedRing && vfx._scene) {
      // Shader ring on the same one mesh the hairline annulus used: the quiet
      // full circumference IS the search boundary and always draws; a brighter
      // scanning sweep and an fwidth rim ride on top of it. The band geometry is
      // coverage only — the shader's rim sits inside it, filter-width widened so
      // no tessellation edge can silhouette at any mesh scale.
      //
      // The rim's width is a WORLD constant (WANTED_RING_LINE_HALF_WU), never a
      // share of the radius: the heat radius runs 1,200-3,700 wu, and a
      // radius-share rim grew to 18-55 wu — a screen-spanning, opaque red wall
      // across the horizon instead of the painted boundary line the ring is for.
      const geo = new THREE.RingGeometry(0.98, 1.005, 64);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uCol: { value: new THREE.Color(0xff5c5c) },
          uOp: { value: 0 },
          uTime: { value: 0 },
          uRim: { value: wantedRingRimHalfWidth(1) },
        },
        vertexShader: `
          varying vec2 vP;
          void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
        `,
        fragmentShader: `
          uniform vec3 uCol; uniform float uOp; uniform float uTime;
          uniform float uRim;
          varying vec2 vP;
          void main() {
            float r = length(vP);
            vec2 n = vP / max(r, 1e-6);
            // Rim half-width in normalized radius units. The caller divides the
            // world half-width by the live search radius, so the drawn line keeps
            // its world weight from a 1,200 wu skirmish ring to a 3,700 wu one.
            // px rides fwidth so the line still resolves when it shrinks on
            // screen, but never past the coverage margin (band 0.98-1.005, rim
            // center 0.9925) — past the margin the geometry edge would become the
            // visible cutoff.
            float halfW = clamp(uRim, 0.00012, 0.0055);
            float px = min(fwidth(r) * 0.75 + 1e-7, halfW * 0.8);
            float rim = 1.0 - smoothstep(halfW - px, halfW + px, abs(r - 0.9925));
            // One brighter sweep: a soft angular window riding a rotating
            // direction (dot against the unit dir — no per-fragment atan).
            vec2 d = vec2(cos(uTime * 1.35), sin(uTime * 1.35));
            float arc = smoothstep(0.9724, 0.9956, dot(n, d));
            gl_FragColor = vec4(uCol, uOp * rim * (0.85 + 0.9 * arc));
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 4;
      vfx._scene.add(mesh);
      vfx._wantedRing = mesh;
    }
    const mesh = vfx._wantedRing;
    if (!mesh) return;
    if (!volume) {
      mesh.visible = false;
      return;
    }
    const local = vfx._toLocalXZ(volume.x, volume.z, vfx._spawnLocalXZ);
    mesh.position.set(local.x, 0.6, local.z);
    mesh.scale.set(volume.radius, 1, volume.radius);
    // The line's world weight is fixed; its normalized share shrinks as the zone grows.
    mesh.material.uniforms.uRim.value = wantedRingRimHalfWidth(volume.radius);
    // A ShaderMaterial ignores material.opacity — the volume alpha rides uOp.
    // The sweep clock uses the established sim-time pattern, written before the
    // ring re-shows so a reappearance never draws on a stale phase (the quartet
    // latch only holds while every overlay here is hidden — a live heatZone
    // keeps this reader running).
    mesh.material.uniforms.uTime.value = vfx._causeNow();
    mesh.material.uniforms.uOp.value = volume.opacity;
    mesh.visible = true;
  }

export function updateCustomsWeirLines(vfx) {
    const live = readCustomsWeir(vfx.state);
    const segments = live && live.segments ? live.segments : [];
    for (let i = 0; i < 2; i++) {
      const slot = `_weirEdge${i}`;
      const seg = segments[i];
      if (!seg) {
        if (vfx[slot] && vfx[slot].mesh) vfx[slot].mesh.visible = false;
        continue;
      }
      vfx._writeWorldSegment(slot, 0x7ec8ff, seg.x0, seg.z0, seg.x1, seg.z1, live.seen ? 0.62 : 0.28);
    }
  }

export function updateRouteRibbon(vfx) {
    const ribbon = routeRibbon(vfx.state);
    if (!ribbon || ribbon.active !== true) {
      if (vfx._routeRibbon) vfx._routeRibbon.mesh.visible = false;
    } else {
      const start = ribbon.points[0];
      const end = ribbon.points[1];
      vfx._writeWorldSegment(
        '_routeRibbon',
        0xc8a15a,
        start.x,
        start.z,
        end.x,
        end.z,
        (ROUTE_RIBBON_BRIGHTNESS / 6.5) * 0.4,
      );
    }
    // FB-137 — spoken set-piece travel lines ride as second-destination ribbons: distinct
    // teal, dimmer than the primary route, one slot per mission id, hidden the frame the
    // model stops returning them (transition settled or the run left the sector).
    const lines = setPieceRibbons(vfx.state) || [];
    const seen = vfx._setPieceRibbonSeen || (vfx._setPieceRibbonSeen = new Map());
    for (const key of seen.keys()) seen.set(key, false);
    for (const line of lines.slice(0, 3)) {
      const slot = `_setPieceLine_${String(line.missionId).replace(/\W/g, '_')}`;
      seen.set(slot, true);
      const a = line.points[0];
      const b = line.points[1];
      vfx._writeWorldSegment(slot, 0x5ac8a1, a.x, a.z, b.x, b.z,
        (line.brightness / 6.5) * 0.4);
    }
    for (const [slot, live] of seen) {
      if (!live && vfx[slot]) vfx[slot].mesh.visible = false;
    }
  }

export function updateHeldThrow(vfx, pv, state) {
    const seat = vfx._throwSeat;
    const dt = frameClock().wallDt;
    const inHand = !!state && throwInHand(state);
    if (vfx._powerPreviewPlan && !vfx._powerPreviewPlan.dotted) {
      vfx._powerPreviewPlan = null;
      vfx._cadencePowerPreview = 0;
    }
    if (!vfx._powerPreviewPlan) seat.fade = 0;
    if (inHand && vfx._consumeCadence('_cadencePowerPreview', dt, VFX_POWER_PREVIEW_HZ)) {
      const next = planHeldThrow(state);
      seat.stands = !!next;
      if (next) vfx._powerPreviewPlan = next;
      seat.reducedFlash = resolveVfxAccessibilityProfile(state.settings).flashOpacityScale < 1;
    }
    const plan = vfx._powerPreviewPlan;
    if (plan) seat.reach = seat.fade === 0 ? plan.length : plan.length + (seat.reach - plan.length) * Math.exp(-dt / HELD_THROW_EASE_S);
    const live = !!plan && inHand && seat.stands && readHeldThrow(state, plan, seat);
    seat.fade = Math.max(0, Math.min(1, seat.fade + (live ? dt : -dt) / HELD_THROW_FADE_S));
    if (!plan || (!live && seat.fade === 0)) {
      if (plan || pv.group.visible) {
        vfx._powerPreviewPlan = null;
        vfx._cadencePowerPreview = 0;
        pv.update(null);
      }
      return false;
    }
    const ball = vfx._ent(plan.targetId);
    if (ball) presentedAnchorXZ(ball, vfx._renderInterpolationAlpha(), seat, -1, state);
    if (live && plan.lightId != null) {
      // A real hit on it is brighter, so that one keeps the hull until it has faded.
      const now = worldNowFor(state);
      const shown = hullHitFlashBook.level(plan.lightId, now, seat.reducedFlash, plan.lightGeneration);
      if (shown <= hitFlashLevel(0, HELD_THROW_GLOW, seat.reducedFlash) + 0.01) {
        hullHitFlashBook.noteHit(plan.lightId, now, HELD_THROW_GLOW, plan.lightGeneration);
      }
    }
    return pv.update(plan, vfx._powerPreviewLocalize, state, seat);
  }

export function updateDockingCradle(vfx, dt) {
    const dc = vfx._dockingCradle;
    if (!dc) return false;
    const state = vfx.state;
    const readout = liveDockingReadout(state, dc);
    const proxy = dc.proxy;
    // Quiet settled flight: cradle still paid proxy scan + updateDockingCradle +
    // writeDockingCradleGeometry + a11y resolve every tick after fade-out. Latch
    // when fully faded; cheap phase/berth wake. Soft-GPU fps not claimed.
    if (vfx._dockingCradleQuietHidden) {
      if (!vfx._dockingCradleQuietMaybeAwake(readout)) return false;
      vfx._dockingCradleQuietHidden = false;
    }
    const wasPhase = dc.cradle.phase;
    const cradle = updateDockingCradleLib(dc.cradle, dt, readout, proxy);
    // The magnetic latch grabbing is a one-shot voice, not a loop — emit on the transition only.
    if (cradle.phase === 'capture' && wasPhase !== 'capture') {
      vfx._emitJuiceCue('presentation.dock.capture', {
        pos: { x: cradle.berthX, z: cradle.berthZ }, stationId: readout && readout.stationId,
      }, 0.5);
    }
    const accessibility = resolveVfxAccessibilityProfile(state && state.settings);
    const video = state && state.settings && state.settings.video;
    const reducedMotion = !!(video && video.motionReduce);
    if (!(cradle.visible01 > .004)) {
      hideCue(dc);
      if (!vfx._dockingCradleQuietMaybeAwake(readout)) vfx._dockingCradleQuietHidden = true;
      return false;
    }
    const releasing = cradle.phase === 'release';
    const dirty = cueChanged(vfx, dc, [readout?.stationId, readout?.proxyId, readout?.lockId,
      readout?.berthId, readout?.berth?.id, proxy?.entityId, proxy?.generation, proxy?.proxyId,
      cradle.berthX, cradle.berthZ, cradle.axisX, cradle.axisZ, cradle.radius, releasing],
    cradle.berthX, cradle.berthZ);
    if (dirty) {
      // Build at full visibility so the release arrows start with zero drift.
      writeDockingCradleGeometry(dc.scratch, { ...cradle, berthX: 0, berthZ: 0,
        visible01: 1, hot01: 0 }, { y: .35, reducedMotion: true, gain: 1 });
      const arrows = dc.scratch.indexCount - 24;
      dc.mesh.geometry.setDrawRange(arrows, 24);
      if (arrows) cuePart(dc, 0, arrows);
    }
    if (releasing) {
      const drift = (1 - cradle.visible01) * (cradle.radius * .5 + 3);
      dc.mesh.children[0].position.set(cradle.axisX * drift, 0, cradle.axisZ * drift);
    }
    // The cradle writer's pulse and hot tint apply equally to all four
    // diamond edges. The arrow pairs retain their authored staggered fade.
    const hot = cradle.hot01 * DOCKING_CRADLE_HOT_TINT;
    const level = cradle.phase === 'capture' ? .62 : cradle.phase === 'berthed' ? .95 : releasing ? .85 : .42;
    const pulse = !reducedMotion && (cradle.phase === 'capture' || cradle.hot01 > .05)
      ? .82 + .18 * Math.sin(cradle.pulseT * (7.2 + 5.5 * cradle.hot01)) : 1;
    const master = Math.max(level, .62 * cradle.hot01) * cradle.visible01 * accessibility.flashOpacityScale * pulse;
    const quads = dc.scratch.indexCount / 6;
    const colors = dc.scratch.colors;
    for (let q = 0; q < quads; q++) {
      const light = master * (q < quads - 4 ? 1 - (q >> 1) * .24 : 1.3);
      for (let i = q * 12; i < q * 12 + 12; i += 3) {
        colors[i] = (.30 + .68 * hot) * light;
        colors[i + 1] = (1 - .34 * hot) * light;
        colors[i + 2] = (.52 - .26 * hot) * light;
      }
    }
    publishCue(dc, quads * 4, dirty, cradle.visible01 * .36);
    return true;
  }

export function updateStormRead(vfx) {
    const state = vfx.state;
    const presence = vfx._stormPresence;
    let hasPresence = false;
    if (presence) {
      for (const k in presence) { hasPresence = true; break; }
    }
    if (!hasPresence) {
      vfx._stormStaticLastStep = null;
      return false;
    }
    const types = vfx._stormTypes;
    const player = vfx.helpers && vfx.helpers.player ? vfx.helpers.player() : vfx._ent(state.playerId);
    if (!player || player.alive === false || !player.pos || (player.flags && player.flags.docked)) {
      return false;
    }
    const accessibility = resolveVfxAccessibilityProfile(state && state.settings);
    const reduced = accessibility.id.includes('motion');
    const simTime = Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : 0;
    const entry = stormStaticTickPlan(
      simTime, types, presence,
      reduced ? STORM_STATIC_REDUCED_CADENCE_HZ : STORM_STATIC_CADENCE_HZ,
      vfx._stormStaticLastStep,
    );
    if (!entry) return true;
    vfx._stormStaticLastStep = entry.step;
    const plan = entry.plan;
    const r = Math.max(4, player.radius || 6);
    for (let k = 0; k < plan.count; k++) {
      const a = plan.angle + k * 2.4;
      const jitter = 0.85 + 0.3 * (((plan.seed >>> (k * 5 + 3)) % 16) / 16);
      vfx._c0.set(plan.colorHex); vfx._c1.set(plan.colorHex);
      vfx._spawnParticle(
        player.pos.x + Math.cos(a) * r * jitter, player.pos.z + Math.sin(a) * r * jitter,
        Math.cos(a) * plan.speed, Math.sin(a) * plan.speed,
        0.34, 1.15, 0.2, vfx._c0, vfx._c1, 1.6, 0.6, 0, a, 1.8,
      );
    }
    return true;
  }

export function updateStormZones(vfx) {
    const sz = vfx._stormZones;
    if (!sz) return false;
    const state = vfx.state;
    const hazards = state && state.world && state.world.activeSector
      && state.world.activeSector.hazards;
    if (!Array.isArray(hazards) || !hazards.length) {
      hideCue(sz);
      return false;
    }
    const player = vfx.helpers && vfx.helpers.player ? vfx.helpers.player() : vfx._ent(state.playerId);
    const focus = (state.camera && state.camera.focus) || (player && player.pos) || { x: 0, z: 0 };
    const accessibility = resolveVfxAccessibilityProfile(state && state.settings);
    const reducedMotion = accessibility.id.includes('motion');
    const simTime = Number.isFinite(worldNowFor(state)) ? worldNowFor(state) : 0;
    const plans = sz.zonePlans = resolveStormZonePlans(hazards, focus, simTime, sz.zonePlans, sz);
    if (!plans.length) { hideCue(sz); return false; }
    const fields = sz.nextKey || (sz.nextKey = []);
    fields.length = 0;
    for (const plan of plans) {
      fields.push(plan.type, plan.seed, plan.radius, plan.ring1Arcs, plan.ring2Arcs);
    }
    const oldKey = sz.key;
    const dirty = cueChanged(vfx, sz, fields, plans[0].cx, plans[0].cz);
    if (dirty) sz.nextKey = oldKey;
    if (dirty) {
      // Spin each ring and each tangent streak about its own zone centre.
      // All draws reference ranges of the same retained strip and material.
      writeStormZoneGeometry(sz.scratch, plans.map(p => ({ ...p, cx: 0, cz: 0, brightness: 1 })), 0);
      sz.mesh.geometry.setDrawRange(0, 0);
      let base = 0;
      sz.plans = plans.map(plan => {
        const start = base;
        const parts = [];
        function add(count, rate) {
          parts.push({ mesh: cuePart(sz, base * 6, count * 6), rate });
          base += count;
        }
        add(plan.ring1Arcs, STORM_RING1_RATE);
        add(plan.ring2Arcs, STORM_RING2_RATE);
        for (const mote of plan.motes) add(1, mote.rate);
        return { start, end: base, parts };
      });
      sz.tint = sz.scratch.colors.slice(0, base * 12);
    }
    const time = simTime * (reducedMotion ? STORM_REDUCED_CHURN_MUL : 1);
    let recolor = dirty;
    for (let i = 0; i < plans.length; i++) {
      const p = plans[i], group = sz.plans[i];
      if (group.cx !== p.cx || group.cz !== p.cz) {
        group.cx = p.cx;
        group.cz = p.cz;
        const center = vfx._toLocalXZ(p.cx, p.cz, vfx._spawnLocalXZ);
        for (const part of group.parts) {
          part.mesh.position.set(center.x - sz.mesh.position.x, 0, center.z - sz.mesh.position.z);
        }
      }
      for (const part of group.parts) part.mesh.rotation.y = -time * part.rate;
      if (group.brightness !== p.brightness) {
        scaleTint(sz, group.start * 12, group.end * 12, p.brightness);
        group.brightness = p.brightness;
        recolor = true;
      }
    }
    publishCue(sz, sz.scratch.indexCount / 6 * 4, dirty, Math.min(.62, .5 * accessibility.flashOpacityScale), recolor);
    return true;
  }

export function updateFreightLane(vfx) {
    const lane = vfx._freightLane;
    if (!lane) return false;
    const st = vfx._freightLaneState;
    const state = vfx.state;
    const now = Number.isFinite(state && worldNowFor(state)) ? worldNowFor(state) : 0;
    // Stale-truth guard: a missed clear can never leave a dead lane lit.
    if (st && st.litSince != null && now - st.litSince > 45) vfx._freightLaneState = null;
    const scratch = lane.scratch;
    if (!vfx._freightLaneState || (st.sectorId != null && st.sectorId !== state.world?.currentSectorId)) {
      vfx._freightLaneState = null;
      hideCue(lane);
      return false;
    }
    const active = vfx._freightLaneState;
    const reduced = !!(state && state.settings && state.settings.video && state.settings.video.motionReduce);
    const gain = resolveVfxAccessibilityProfile(state && state.settings).flashOpacityScale;
    const period = active.blinkHz > 0 ? 1 / active.blinkHz : 0.5;
    const u01 = st.litSince != null ? (((now - st.litSince) / period) % 1 + 1) % 1 : 0;
    // 2 Hz square-ish caution blink with a dark floor — a dead lamp reads as broken, not off.
    const bright = reduced ? 0.8 : (u01 < 0.5 ? 1.35 : 0.08);
    const cr = 1.0, cg = 0.62, cb = 0.14; // hauler amber
    const positions = scratch.positions, colors = scratch.colors;
    const dirty = cueChanged(vfx, lane, [active.laneId, active.x0, active.z0, active.x1, active.z1],
      active.x0, active.z0);
    if (dirty) {
      const dirX = active.x1 - active.x0, dirZ = active.z1 - active.z0;
      const len = Math.hypot(dirX, dirZ) || 1;
      const ax = dirX / len, az = dirZ / len;
      const px = -az, pz = ax;
      const margin = 40;
      const span = Math.max(0, len - margin * 2);
      const deckY = 0.35, halfLen = 12, halfW = 2.4;
      for (let k = 0; k < FREIGHT_LANE_DASHES; k++) {
        const f = margin + span * ((k + 0.5) / FREIGHT_LANE_DASHES);
        const cx = ax * f, cz = az * f;
        const hx = ax * halfLen, hz = az * halfLen;
        const ox = px * halfW, oz = pz * halfW;
        const o = k * 12;
        positions[o] = cx - hx - ox; positions[o + 1] = deckY; positions[o + 2] = cz - hz - oz;
        positions[o + 3] = cx + hx - ox; positions[o + 4] = deckY; positions[o + 5] = cz + hz - oz;
        positions[o + 6] = cx + hx + ox; positions[o + 7] = deckY; positions[o + 8] = cz + hz + oz;
        positions[o + 9] = cx - hx + ox; positions[o + 10] = deckY; positions[o + 11] = cz - hz + oz;
      }
      scratch.indexCount = FREIGHT_LANE_DASHES * 6;
      lane.mesh.geometry.setDrawRange(0, scratch.indexCount);
    }
    const opacity = Math.min(.9, gain * (bright > 1 ? 1 : .9));
    if (!dirty && lane.bright === bright) {
      lane.mesh.material.opacity = opacity;
      return true;
    }
    lane.bright = bright;
    for (let i = 0; i < FREIGHT_LANE_DASHES * 12; i += 3) {
      colors[i] = cr * bright;
      colors[i + 1] = cg * bright;
      colors[i + 2] = cb * bright;
    }
    publishCue(lane, FREIGHT_LANE_DASHES * 4, dirty, opacity);
    return true;
  }

export function updateBerthLights(vfx) {
    return vfx._syncStationBerthLights(frameClock(vfx.state).wallT);
  }

export function updateHaulRims(vfx) {
    return wearHaulRims(vfx.state, indexedTypeScan(vfx.state, 'wrecks'), vfx._haulRims ||= new Map(), vfx._haulThrownId);
  }

export function updateSalvageLamp(vfx, dt) {
    const sl = vfx._salvageLamp || (vfx._initSalvageLamp(), vfx._salvageLamp);
    if (!sl) return false;
    const state = vfx.state;
    const player = vfx.helpers && vfx.helpers.player ? vfx.helpers.player() : vfx._ent(state.playerId);
    const px = player?.pos?.x, pz = player?.pos?.z;
    if (!Number.isFinite(px) || !Number.isFinite(pz)) {
      if (sl.mesh.visible) { sl.mesh.visible = false; sl.mesh.geometry.setDrawRange(0, 0); }
      sl.idle = true;
      return false;
    }
    // Recheck an empty patch twice a second. Live welds ride their wrecks.
    vfx._salvageLampIdleCadence += Number.isFinite(dt) ? dt : 0;
    if (sl.idle && vfx._salvageLampIdleCadence < 0.5) return sl.mesh.visible;
    vfx._salvageLampIdleCadence = 0;
    const simTime = worldNowFor(state) || 0;
    const gain = resolveVfxAccessibilityProfile(state.settings).flashOpacityScale;
    const reduced = !!(state.settings && state.settings.video && state.settings.video.motionReduce)
      || (Number.isFinite(gain) && gain < 1);
    const scratch = sl.scratch;
    scratch.indexCount = 0;
    let live = 0;
    let baseQuads = 0;
    const range2 = SALVAGE_LAMP_MAX_RANGE_WU * SALVAGE_LAMP_MAX_RANGE_WU;
    const wrecks = indexedTypeScan(state, 'wrecks');
    for (let i = 0; i < wrecks.length && live < SALVAGE_LAMP_CAP; i++) {
      const e = wrecks[i];
      if (!e || e.alive === false || e.type !== 'wreck' || !e.pos) continue;
      if (!salvageLampLive(e.data && e.data.salvagePool) || vfx._isHauled(e)) continue;
      const dx = px - e.pos.x, dz = pz - e.pos.z;
      if (dx * dx + dz * dz > range2) continue;
      const root = state.render?.meshes?.get(e.id) || e.view?.root;
      const seams = salvageSeams(root);
      if (seams === false || (!seams && state.render?.meshes)) continue;
      const center = vfx._toLocalXZ(e.pos.x, e.pos.z, vfx._spawnLocalXZ);
      writeSalvageLampQuads(scratch, center.x, center.z,
        salvageLampHalfWidthWu(e.radius),
        salvageLampGlow01(e.id, simTime, reduced, e.data.unstableReactor) * gain, baseQuads, e.id, simTime, reduced, seams);
      baseQuads = scratch.indexCount / 6;
      live += 1;
    }
    sl.idle = live === 0;
    if (!(scratch.indexCount > 0)) {
      if (sl.mesh.visible) { sl.mesh.visible = false; sl.mesh.geometry.setDrawRange(0, 0); }
      return false;
    }
    sl.mesh.geometry.setDrawRange(0, scratch.indexCount);
    publishCue(sl, scratch.indexCount / 6 * 4, true, Math.min(0.62, 0.62 * Math.max(0.3, gain)));
    return true;
  }

export function updateGateEmergence(vfx) {
    const state = vfx.state;
    const simTime = worldNowFor(state) || 0;
    const aperture = vfx._gateAperture?.update(state, simTime) || false;
    const arm = vfx._gateEmergence;
    if (!arm) return aperture;
    const plan = gateEmergenceTickPlan(
      arm, simTime, vfx._gateEmergenceReduced === true, vfx._gateEmergenceLastStep,
    );
    if (!plan) {
      if (simTime - arm.t0 > arm.windowS) vfx._resetGateEmergence();
      return aperture;
    }
    vfx._gateEmergenceLastStep = plan.step;
    const throatR = Number.isFinite(arm.throatR) && arm.throatR > 0 ? arm.throatR : 70;
    vfx._c0.set(plan.hue); vfx._c1.set(plan.hue);
    const r0 = throatR * plan.radiusU;
    for (const a of plan.angles) {
      vfx._spawnParticle(
        plan.x + Math.cos(a) * r0, plan.z + Math.sin(a) * r0,
        Math.cos(a) * plan.radialSpeed, Math.sin(a) * plan.radialSpeed,
        plan.lifeS, 1.6, 0.3, vfx._c0, vfx._c1, 1.1, 0.6, 0, a, 2.0,
      );
    }
    return true;
  }

export function updateSeamMarkers(vfx, dt) {
    const sm = vfx._seamMarkers;
    if (!sm || sm.dynamicBufferOwner?.disposed) return false;
    const state = vfx.state;
    const player = vfx.helpers && vfx.helpers.player ? vfx.helpers.player() : vfx._ent(state.playerId);
    if (!player?.pos) {
      if (sm.quiet) {
        sm.quiet.version = null;
        sm.quiet.list = null;
      }
      if (!commitDynamicBufferOwner(sm.dynamicBufferOwner, 0) && sm.mesh.count) sm.mesh.count = 0;
      return false;
    }
    const simTime = worldNowFor(state) || 0;
    const drawWu = vfx._tableVfxDrawWu || tableVfxDrawWuFromState(state);
    // All candidates share this frame's global look-at. Reject distant bodies before
    // touching the retained entity map, model, or seam records.
    const { x: focusX, z: focusZ } = tableLookAtOrigin(state, player.pos, _tableLookAtScratch);
    const list = vfx._seamMarkerCandidates(state);
    const quiet = sm.quiet;
    // Only an empty view can sleep. Recheck drift periodically even if the camera
    // is parked. A rebuilt index, changing focus, mining pulse or rewind wakes now.
    if (quiet?.version != null && quiet.list === list && quiet.count === list.length
      && quiet.x === focusX && quiet.z === focusZ && quiet.drawWu === drawWu
      && quiet.pulseId === vfx._miningSeamPulseId && quiet.until === vfx._miningSeamPulseUntil
      && simTime >= quiet.time && simTime - quiet.time <= 0.35
      && quiet.version === entityMembershipVersion(state, VFX_SEAM_LANES)) return false;
    assertDynamicBufferOwnerWritable(sm.dynamicBufferOwner);
    const pulse = 0.82 + 0.18 * Math.sin(vfx._t * 4.2);
    const entities = typeof state.entities?.get === 'function' ? state.entities : null;
    const meshes = state.render?.meshes;
    const eye = state.render?.camera?.position;
    // Every cut shares the same translation. Read it once per pass, including
    // the first frame after a rebase, before reusing the scratch for each cut.
    const { x: shiftX, z: shiftZ } = vfx._toLocalXZ(0, 0, vfx._spawnLocalXZ);
    let colorsChanged = false, colorStart = -1;
    const matrices = sm.mesh.instanceMatrix.array;
    const seamColorArray = sm.mesh.instanceColor.array;
    const tint = sm.tint ??= {
      dim: mineralSeamTint(vfx._seamDim),
      hot: mineralSeamTint(vfx._seamHot, 0.82 * 1.15),
      lock: mineralSeamTint(vfx._seamLock, 0.82 * 1.15),
    };
    let n = 0;
    let nearby = false;
    for (let i = 0; i < list.length && n < sm.CAP; i++) {
      const e = list[i];
      if (!e || !e.alive || e.type !== 'asteroid') continue;
      if (!e.pos || !shouldDrawTableVfx(e.pos.x - focusX, e.pos.z - focusZ, drawWu)) continue;
      if (entities && e.id != null && entities.get(e.id) !== e) continue;
      const seams = e.data && e.data.seams;
      if (!seams || !seams.length) continue;
      // A hidden or streaming model can be admitted without an index change.
      nearby = true;
      const host = meshes?.get(e.id);
      if (meshes && (!host || host.visible === false || host.position?.y < -0.1)) continue;
      const scanned = (e.data.scanHighlightUntil || 0) > simTime;
      const seamLocked = e.id === vfx._miningSeamPulseId && simTime <= vfx._miningSeamPulseUntil;
      const cr = Math.cos(e.rot || 0), sr = Math.sin(e.rot || 0);
      const radius = e.radius || 8;
      const scale = (seamLocked ? 1.8 : scanned ? 1.5 : 0.9) * pulse * Math.min(2.2, 0.7 + radius * 0.05);
      // Scale carries the pulse. All cuts on this rock share the same tint.
      const { r, g, b } = seamLocked ? tint.lock : scanned ? tint.hot : tint.dim;
      for (let s = 0; s < seams.length && n < sm.CAP; s++) {
        const seam = seamWorldPoint(e, seams[s], vfx._spawnLocalXZ, cr, sr);
        const dx = seam.x - e.pos.x, dz = seam.z - e.pos.z;
        seam.x += shiftX;
        seam.z += shiftZ;
        writeMineralSeam(matrices, n * 16, eye, seam, dx, dz, radius, scale);
        const colorBase = n * 3;
        if (seamColorArray[colorBase] !== r || seamColorArray[colorBase + 1] !== g || seamColorArray[colorBase + 2] !== b) {
          seamColorArray[colorBase] = r;
          seamColorArray[colorBase + 1] = g;
          seamColorArray[colorBase + 2] = b;
          if (colorStart < 0) colorStart = n;
          colorsChanged = true;
        } else if (colorStart >= 0) {
          markDynamicBufferItems(sm.dynamicBufferOwner, INSTANCED_COLOR_BUFFER, colorStart, n - colorStart);
          colorStart = -1;
        }
        n++;
      }
    }
    if (sm.dynamicBufferOwner) {
      // A scan can light the whole field at once. Publish each changed run
      // together and leave the gaps between isolated mining locks untouched.
      if (colorStart >= 0) markDynamicBufferItems(sm.dynamicBufferOwner, INSTANCED_COLOR_BUFFER, colorStart, n - colorStart);
      if (n > 0) markDynamicBufferItems(sm.dynamicBufferOwner, INSTANCED_MATRIX_BUFFER, 0, n);
      commitDynamicBufferOwner(sm.dynamicBufferOwner, n);
    } else if (sm.mesh.count !== n || n > 0) {
      sm.mesh.count = n;
      if (n) sm.mesh.instanceMatrix.needsUpdate = true;
      if (colorsChanged) sm.mesh.instanceColor.needsUpdate = true;
    }
    if (quiet && !nearby) {
      quiet.version = entityMembershipVersion(state, VFX_SEAM_LANES);
      quiet.list = quiet.version == null ? null : list;
      quiet.count = list.length;
      quiet.x = focusX;
      quiet.z = focusZ;
      quiet.drawWu = drawWu;
      quiet.pulseId = vfx._miningSeamPulseId;
      quiet.until = vfx._miningSeamPulseUntil;
      quiet.time = simTime;
    } else if (quiet && quiet.version != null) {
      quiet.version = null;
      quiet.list = null;
    }
    return nearby;
  }

export function updateThrownBodyTails(vfx, dt) {
    const book = vfx._thrownTails || (vfx._thrownTails = createThrownBodyTails());
    const cam = vfx.state?.render?.camera?.position;
    const live = vfx.state?.mode === 'flight';
    if (!live || !vfx._scene) { clearThrownBodyTails(book); return false; }
    stepThrownBodyTails(vfx.state, book, dt, vfx._isReduced(), cam?.x || 0, cam?.z || 0);
    for (const row of book.live) {
      vfx._spawnThrownTail(
        (drawnBody(vfx.state, row.body.id, _trailDrawnBody) || row.body).pos || row.body.pos, row.plan);
    }
    for (const row of book.ended) {
      const pos = row.body.pos;
      vfx._impactParticleCone(pos.x, pos.z, 0, Math.PI * 2, 8, 22, 6, `tail:${row.body.id}`, 0.4);
      vfx._spawnSprite(SPR_PUFF, pos.x, 0.3, pos.z, 0.26, (row.body.radius || 6) * 0.8,
        (row.body.radius || 6) * 1.9, 0.3, 0, '#d8fbff', 0, 0);
      row.body = null;
    }
    return book.rows.size > 0;
  }

export function updateShipMarkers(vfx) {
    if (!vfx._scene || !vfx.state || vfx.state.mode !== 'flight') {
      if (vfx._shipMarkers) vfx._shipMarkers.mesh.visible = false;
      return;
    }
    if (!vfx._shipMarkers) {
      if (typeof vfx._scene.add !== 'function') return;
      vfx._shipMarkers = new ShipMarkers(vfx._scene);
    }
    const time = Number.isFinite(worldNowFor(vfx.state)) ? worldNowFor(vfx.state) : 0;
    if (!vfx._shipMarkerLocalize) vfx._shipMarkerLocalize = (x, z, out) => vfx._toLocalXZ(x, z, out);
    // Only the soft contact shadow is left (no ring or chevron, owner 2026-11-23): it reads neither
    // the nose heading nor the HUD attention, so neither is resolved here.
    vfx._shipMarkers.update(vfx.state, vfx._shipMarkerLocalize, time, vfx._isReduced());
  }

export function updateProBuildPresentations(vfx) {
    const state = vfx.state;
    if (!state || !vfx._scene) return;
    const localize = vfx._combatBeamLocalizer || ((x, z, out) => vfx._toLocalXZ(x, z, out));
    if (!vfx._switchback) {
      vfx._switchback = createSwitchbackView({ THREE, state, bus: vfx.bus,
        getDeck: getPromptDeck, toLocalXZ: localize });
    }
    vfx._switchback?.update();
    // GLASSWAKE: two folded front surfaces + two pooled line batches draw the
    // storm's instruments. Lazily built when the bounded view appears; keeps
    // updating on null so stale geometry clears through sector/game changes.
    const stormView = state.stormChaseView ?? null;
    if (!vfx._stormChaseFx && stormView) {
      vfx._stormChaseFx = createStormChasePresentation({
        THREE, scene: vfx._scene,
        toLocal: (x, z, out) => localize(x, z, out),
        document: globalThis.document, container: globalThis.document?.getElementById?.('ui-root'),
      });
    }
    if (vfx._stormChaseFx) vfx._stormChaseFx.update(stormView, state.settings);
    // KINETIC CATALYSTS: capture orbits, echo charges and load-bridge links render
    // as swept force surfaces on a dedicated bounded batch. Lazily built when the
    // bounded view appears; keeps updating on null so stale geometry clears.
    const catalystView = state.kineticCatalystsPublic || null;
    if (!vfx._kineticCatalystsFx && catalystView) {
      vfx._kineticCatalystsFx = createCatalystPresentationAdapter({
        surfaceBatch: new SweptSurfaceBatch(vfx._scene, { capacity: 80, name: 'SF_KineticCatalysts', fieldVolume: true }),
        toLocal: (x, z, out) => localize(x, z, out),
      });
    }
    if (vfx._kineticCatalystsFx) {
      vfx._kineticCatalystsFx.update(catalystView, {
        simTime: worldNowFor(state),
        reducedMotion: state.settings?.reducedMotion === true,
        reducedFlash: state.settings?.reducedFlash === true,
      });
    }
  }

export function updatePlanetSkim(vfx, dt) {
    const ps = vfx._planetSkim;
    const state = vfx.state;
    const p = state.planet;
    if (!ps || !p || !p.active) return false;
    const profile = resolveVfxAccessibilityProfile(state.settings);
    const reducedMotion = profile.id === 'reduced-motion' || profile.id === 'reduced-motion-and-flash';
    const reducedFlash = profile.flashOpacityScale < 1;
    if (!reducedMotion) ps.t += dt; // cosmetic scroll clock only — gameplay state never reads it

    // Band scroll on the planet entity's visual.
    const planetEntity = state.entities && state.entities.get ? state.entities.get(p.entityId) : null;
    const visual = planetEntity && planetEntity.mesh && planetEntity.mesh.userData
      ? planetEntity.mesh.userData.planetVisual : null;
    if (visual && Array.isArray(visual.timeMats)) {
      for (const mat of visual.timeMats) updateEnergyMaterial(mat, { time: ps.t });
    }

    // Sheath slots: player first, then tracked ships (bounded by the pool).
    let used = 0;
    let anyVisible = false;
    const assign = (e, rec) => {
      if (used >= ps.slots.length || !e || e.alive === false || !rec) return;
      const heat = rec.heat || 0;
      const stage = rec.stage;
      if (heat < 0.03 && !stage) return;
      const slot = ps.slots[used++];
      const hot = stage === 'commit' || stage === 'breakup' || stage === 'descent';
      const mesh = hot ? slot.plasma : slot.thin;
      const other = hot ? slot.thin : slot.plasma;
      other.visible = false;
      mesh.visible = true;
      anyVisible = true;
      const local = vfx._toLocalXZ(e.pos.x, e.pos.z, ps.localScratch);
      const rot = e.rot || 0;
      const cf = Math.cos(rot), sf = Math.sin(rot);
      const nose = (e.radius || 8) * 0.9;
      const k = Math.max(0.6, (e.radius || 8) / 10) * profile.flashSizeScale;
      mesh.position.set(local.x + cf * nose, 0, local.z + sf * nose);
      mesh.rotation.y = -rot;
      if (hot) {
        vfx._emitGasAblation(e, local, rot, heat);
        mesh.scale.set(3.6 * k, 2.0 * k, 2.0 * k);
        const boost = Math.min(reducedFlash ? 0.6 : 1, 0.35 + heat * 0.5);
        updateEnergyMaterial(mesh.userData.energyCore.material, { time: ps.t, boost, opacity: 0.62 * profile.flashOpacityScale });
        updateEnergyMaterial(mesh.userData.energyHalo.material, { time: ps.t, boost, opacity: 0.26 * profile.flashOpacityScale });
      } else {
        mesh.scale.set(3.2 * k, 1.6 * k, 1.6 * k);
        updateEnergyMaterial(mesh.material, {
          time: ps.t,
          boost: Math.min(reducedFlash ? 0.5 : 1, heat),
          opacity: 0.4 * Math.min(1, 0.35 + heat * 2) * profile.flashOpacityScale,
        });
      }
    };

    const player = state.entities.get(state.playerId);
    assign(player, p.player);
    const ships = p.ships || {};
    for (const id in ships) {
      if (used >= ps.slots.length) break;
      const e = state.entities.get(Number.isFinite(Number(id)) ? Number(id) : id);
      assign(e, ships[id]);
    }
    for (let i = used; i < ps.slots.length; i++) {
      ps.slots[i].thin.visible = false;
      ps.slots[i].plasma.visible = false;
    }
    return anyVisible || !!visual;
  }

export function updateEnvironmentMaterialVfx(vfx, dt) {
    if (!vfx._scene || vfx.state?.mode !== 'flight') return;
    const now = Number(worldNowFor(vfx.state)) || 0;
    if (Number.isFinite(vfx._environmentMaterialSampleAt)
      && now >= vfx._environmentMaterialSampleAt && now - vfx._environmentMaterialSampleAt < .12) return;
    vfx._environmentMaterialSampleAt = now;
    const bodies = vfx._environmentMaterialBodies || (vfx._environmentMaterialBodies = []);
    const rocks = vfx._environmentMaterialRocks || (vfx._environmentMaterialRocks = []);
    collectHeatedMaterialBodies(vfx.state, bodies, rocks);
    if (!bodies.length) return;
    const owner = vfx._ensureStatusMatterVfx();
    for (const body of bodies) owner?.touchMaterial(body, vfx.state);
  }

const VFX_SEAM_LANES = ['asteroids'];



const INSTANCED_MATRIX_BUFFER = 0;

const INSTANCED_COLOR_BUFFER = 1;

const TRANSIT_SWEEP_DUR = 0.55;

const TRANSIT_SWEEP_COUNT = 7;

const HELD_THROW_FADE_S = 0.12;

const HELD_THROW_EASE_S = 0.08;

const HELD_THROW_GLOW = 0.3;

export const MINING_BEAM_ATTACK_S = 0.07;



function cuePart(record, start, count) {
  const root = record.mesh;
  const geo = new THREE.BufferGeometry();
  geo.setIndex(root.geometry.index);
  geo.setAttribute('color', root.geometry.attributes.color);
  geo.setDrawRange(start, count);
  // Indexed quads use six indices for twelve position floats. Three's
  // default sphere would include every other range and the unused tail.
  geo.setAttribute('position', new THREE.BufferAttribute(record.scratch.positions.subarray(start * 2, (start + count) * 2), 3));
  geo.computeBoundingSphere();
  geo.setAttribute('position', root.geometry.attributes.position);
  const part = new THREE.Mesh(geo, root.material);
  part.renderOrder = root.renderOrder;
  root.add(part);
  return part;
}

const FREIGHT_LANE_DASHES = 11;

export function initPools(vfx) {
    const state = vfx.state;
    const scene = state.render && state.render.scene;
    if (!scene) { vfx._scene = null; return; } // render not up yet (e.g. unit test) — degrade to no-op
    vfx._scene = scene;
    // Pools (and the owners updaters gate on) are new: every registered updater re-checks once.
    vfx._wakeRegistry?.wakeAll();
    vfx._ensureOverflowJets();
    // Action answers (tether/boost/turn receipts) used to mint this batch lazily on the first
    // event, so its swept-surface/particle programs were never in the first-flight cook and the
    // first draw linked 12-15 programs inside bloomScene (241 ms / 485 ms Intel bricks,
    // freeze-hunt 2026-11-07). Mint it behind the loading shell; `_onActionVfx` keeps the lazy
    // fallback for non-boot harnesses.
    if (!vfx._actionVfx) {
      vfx._actionVfx = new ActionVfx(vfx._scene,
        vfx._combatBeamLocalizer || ((x, z, out) => vfx._toLocalXZ(x, z, out)));
    }


    vfx._initRibbonTrails();
    vfx._initMiningBeam();
    // The VFX kit draws once, hidden, as soon as the scene exists: its programs link and its
    // instanced buffers upload behind the menu / armory, never inside the first fight frame.
    if (vfx._ensurePowerFx()) vfx._powerFx.warm();
    if (vfx._scene && typeof vfx._scene.add === 'function' && !vfx._shipMarkers) { vfx._shipMarkers = new ShipMarkers(vfx._scene); vfx._shipMarkers.warm(); }
    vfx._initTetherCable();
    vfx._npcCableFx = new NpcCableFx(vfx._scene, vfx._combatBeamLocalizer, resolveMasslineAccessibilityPolicy);
    // No ring rides the Line's bodies (owner, 2026-11-23): the release annulus round the aimed or
    // held body and the cyan rim on the latched body are not built. The cable shows what is bound,
    // the release path and the 'RMB · THROW' tag show the throw, the verdict pill grades it.
    vfx._initMasslineSwingTrace();
    vfx._initPowerPreview();
    vfx._initTelekinesisVfx();
    vfx._initTargetReticle();
    vfx._initMasslineChainReadout();
    vfx._initMonofilamentBlade();
    vfx._initDockingCradle();
    vfx._initFreightLane();
    vfx._initStormZones();
    vfx._initApexFlare();
    vfx._gateAperture = new GateAperture(vfx._scene);
    vfx._initSeamMarkers();
    vfx._initCombatBeams();
    vfx._initArcadeStructural();
    vfx._initFieldGeometry();
    vfx._initWeaponPresenter();
    // ---- bounded transient pool: folded impulse sheets and baked 3D density ----
    // The admission API keeps its historical sprite names. No camera-facing flash/smoke
    // textures are generated here; the material owner shares one compact density film.
    vfx._glowTex = null;
    vfx._ringTex = null;
    vfx._trailStreakColor = new THREE.Color();

    // Engine jets/history keep their dedicated owners; discrete event effects use this pool.
    vfx._spriteBatches = createInstancedSpriteBuckets(
      scene, SPRITE_CAP, undefined, undefined, undefined, undefined, vfx._vfxTextures?.flipbookTextures, POP_CAP,
    );
    // Gas / smoke / dust: combustion aftermath, fracture dust, coolant venting and environmental
    // particulate, each playing its own offline-baked density film. It owns the MATTER only -
    // every trigger stays with the owner that already has it, and nothing under combat/gas/
    // subscribes to the bus, so one event cannot become two bursts.
    vfx._gas = createGasSystem(scene, {
      localize: (x, z, out) => vfx._toLocalXZ(x, z, out),
    });
    vfx._explosionRupture = new ExplosionRupture(scene, {
      localize: (x, z, out) => vfx._toLocalXZ(x, z, out),
    });
    vfx._gasAblationAt = new Map();
    vfx._initSpriteSlots();
    vfx._initLeanEffects(scene);
    vfx._syncParticleQuality();
    vfx._warmPops();

    // Tier-1 pool-capacity events: initial pool construction is the baseline "active capacity".
    const tier1Init = state.perfRuntime && state.perfRuntime.tier1;
    if (tier1Init && tier1Init.isEnabled()) {
      tier1Init.countVfxPoolGrowth('particle-pool-init', vfx._leanEffects.families.shard.capacity);
      tier1Init.countVfxPoolGrowth('sprite-pool-init', SPRITE_CAP);
      tier1Init.countVfxPoolGrowth('trail-streak-pool-init', vfx._leanEffects.families.streak.capacity);
    }
  }

export function initCombatBeams(vfx) {
    if (!vfx._scene || vfx._combatBeams) return;
    vfx._combatBeams = new PersistentCombatBeamPool(THREE, {
      maxBeams: ACTIVE_COMBAT_BEAM_CAPACITY,
      timeoutS: 0.14,
      scene: vfx._scene,
    });
    // Follow the displayed apertures between ticks. The firing tick owns the
    // slope, the point on a moving receiver and the decision to stop the ray.
    const beamPose = { x: 0, y: 0, z: 0, rot: 0, toX: 0, toY: 0, toZ: 0 };
    const targetPose = { x: 0, y: 0, z: 0, rot: 0 };
    vfx._beamOriginResolver = (entry) => {
      if (entry.thermalClass) {
        const owner = vfx._ent(entry.ownerId);
        if (!owner || owner.alive === false || (entry.sourceLife != null && owner.occupantGeneration !== entry.sourceLife)) return null;
        readPresentedPose(owner, vfx.state, beamPose);
        const yaw = beamPose.rot;
        const c = Math.cos(yaw), s = Math.sin(yaw);
        beamPose.x += c * entry.sourceLocalForward - s * entry.sourceLocalSide;
        beamPose.z += s * entry.sourceLocalForward + c * entry.sourceLocalSide;
        beamPose.y = Number.isFinite(entry.sourceLocalY) ? beamPose.y + entry.sourceLocalY : entry.y;
        beamPose.toX = entry.toX; beamPose.toY = entry.toY; beamPose.toZ = entry.toZ;
        const rise = entry.toY - entry.y;
        if (!entry.blocked) {
          const length = Math.hypot(entry.toX - entry.fromX, entry.toZ - entry.fromZ);
          beamPose.toX = beamPose.x + c * length; beamPose.toZ = beamPose.z + s * length;
          beamPose.toY = beamPose.y + rise;
        } else if (entry.contactId != null && Number.isFinite(entry.contactLocalX)) {
          const victim = vfx._ent(entry.contactId);
          if (victim && victim.alive !== false && (entry.contactLife == null || victim.occupantGeneration === entry.contactLife)) {
            readPresentedPose(victim, vfx.state, targetPose);
            const a = targetPose.rot;
            beamPose.toX = targetPose.x + Math.cos(a) * entry.contactLocalX - Math.sin(a) * entry.contactLocalZ;
            beamPose.toZ = targetPose.z + Math.sin(a) * entry.contactLocalX + Math.cos(a) * entry.contactLocalZ;
            if (Number.isFinite(entry.contactLocalY)) beamPose.toY = targetPose.y + entry.contactLocalY;
          }
        }
        // An interpolated victim seat may move laterally during a fast turn. Clip the
        // displayed ray by its longitudinal projection; never draw a gimballed twin.
        if (entry.blocked) {
          let along = (beamPose.toX - beamPose.x) * c + (beamPose.toZ - beamPose.z) * s;
          if (entry.spatial) {
            // Project onto the firing tick's slope, never a later pointer or pitch.
            const run = Math.hypot(entry.toX - entry.fromX, entry.toZ - entry.fromZ);
            const length2 = run * run + rise * rise;
            const scale = length2 > 0
              ? Math.max(0, (along * run + (beamPose.toY - beamPose.y) * rise) / length2) : 0;
            along = run * scale;
            beamPose.toY = beamPose.y + rise * scale;
          } else along = Math.max(0, along);
          beamPose.toX = beamPose.x + c * along;
          beamPose.toZ = beamPose.z + s * along;
        }
        return beamPose;
      }
      const helpers = vfx.helpers;
      if (!helpers || typeof helpers.socketWorldPose !== 'function') return null;
      if (entry.ownerGeneration != null && vfx.state.render?.meshes?.get(entry.ownerId)
          ?.userData?.presentationOccupantGeneration !== entry.ownerGeneration) return null;
      if (entry.weaponId === SAUCER_WEAPON_SLOTS[0]) {
        const disc = vfx._ent(entry.ownerId);
        if (!disc) return null;
        readPresentedPose(disc, vfx.state, beamPose);
        const y = beamPose.y;
        discEmitter(beamPose, disc.radius, entry.bearing, entry.slotIdx, beamPose);
        beamPose.y = y;
        return beamPose;
      }
      const fitted = entry.ownerId === vfx.state.playerId && Number.isInteger(entry.slotIdx)
        && fittedMuzzlePose(vfx.state, helpers, entry.ownerId, entry.slotIdx, entry.muzzleFraction, beamPose);
      if (entry.muzzleFraction < 1) return fitted || null;
      return fitted || helpers.socketWorldPose(entry.ownerId, WEAPON_SOCKET_NAME);
    };
    vfx._packetBeamProfile = (beam) => {
      const owner = weaponReceiptOwner(vfx.state, beam);
      if (owner) vfx._seatCut(beam);
      return vfx._muzzleProfile(beam, owner);
    };
    vfx._scene.add(vfx._combatBeams.group);
  }

export function initArcadeStructural(vfx) {
    if (!vfx._scene || vfx._arcadeStructural) return;
    vfx._arcadeStructural = new ArcadeStructuralFx(vfx._scene);
    // The gas and debris lanes are SUPPORTING layers of the impact recipe, not independent
    // subscribers. Binding them here is what makes one contact draw one burst instead of three.
    // Both are bound as RESOLVERS, not as objects: the renderer builds these subsystems in an
    // order no single lane controls, and binding the value would pin whatever happened to exist at
    // this moment -- usually null -- for the rest of the session. Both calls inside emitImpact are
    // guarded, so a layer that never arrives costs nothing.
    vfx._arcadeStructural.attachSupportingLayers({
      gas: () => vfx._suppressBreakupGas ? null : vfx._gas || null,
      debris: () => vfx._leanEffects?.fragments || null,
    });
    vfx._tetherWebFx = new TetherWebFx(vfx._scene, vfx._combatBeamLocalizer);
    // OVH-08: the Kick-gun rock cue chalk line mounts on the same scene/cursor feed as the
    // massline presentations — one preallocated line, hidden whenever no cue is honest.
    vfx._rockCue = new RockCuePresentation(vfx._scene);
    vfx._rewardFlight = new CombatRewardFlight(vfx._scene, vfx._combatBeamLocalizer,
      p => vfx.bus.emit('presentation:rewardLanded', p));
    vfx._bindArcadeContextLoss();
  }

export function initWeaponPresenter(vfx) {
    if (!vfx._scene || vfx._weaponPresenter) return;
    vfx._weaponPresenter = createWeaponVfxPresenter({
      projectileBodies: vfx._projectileBodies,
      state: vfx.state,
      scene: vfx._scene,
      helpers: vfx.helpers,
      toLocalXZ: vfx._weaponPresenterLocalizer,
    });
    const graph = vfx.state && vfx.state.render && vfx.state.render.renderGraph;
    if (graph) vfx._weaponPresenter.attachGraph(graph);
  }

export function emitKillFlash(vfx, pos, radius, input) {
    const r = Math.min(18, Math.max(2, radius * input.power));
    vfx._spawnSprite(SPR_FLASH, pos.x, (pos.y ?? input.y ?? 0) + .32, pos.z, 0.1,
      r * 0.42, r, 0.86, 0, input.ion ? '#74e9ff' : '#fff1cc', input.impulseX, input.impulseZ, 1, input.angle, 1,
      input.targetVelocity?.y || 0);
  }

export function emitGasAftermath(vfx, p, radius, capital) {
    if (!vfx._gas) return false;
    const pos = vfx._posFrom(p, null);
    if (!pos) return false;
    const severity = Math.max(0.35, Math.min(1, radius / 46));
    const bodies = capital ? 3 : (radius >= 16 ? 2 : 1);
    let emitted = false;
    for (let i = 0; i < bodies; i++) {
      // Deterministic spread off the victim id. A presentation seed must not read ambient
      // randomness, or the same death looks different on a replay of the same seed.
      const h = (((p && p.id != null ? (p.id | 0) : 0) * 2654435761) + i * 40503) >>> 0;
      const angle = ((h & 0xffff) / 0xffff) * Math.PI * 2;
      const spread = radius * 0.34 * (i / Math.max(1, bodies));
      emitted = vfx._gas.emitCombustion({
        x: pos.x + Math.cos(angle) * spread,
        y: 0.4,
        z: pos.z + Math.sin(angle) * spread,
        heading: angle,
        severity: severity * (1 - i * 0.16),
        scale: radius * (1.35 - i * 0.18),
        seed: ((h >>> 16) & 0xffff) / 0xffff,
        occluderX: pos.x,
        occluderY: 0,
        occluderZ: pos.z,
        occluderRadius: radius * 0.55,
      }) || emitted;
    }
    return emitted;
  }

export function emitCeresJobActionVfx(vfx) {
    // The validating controller retains the original pulse/cap rhythm. Its accepted
    // scalar slot is consumed by StationOperationVfx without another admission path.
    return 0;
  }

export function initMiningBeam(vfx) {
    if (!vfx._scene) return;
    const geo = createToolConduitGeometry();

    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#60d0ff'),
      transparent: true, opacity: 0.7,
      depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 10;
    mesh.visible = false;
    vfx._scene.add(mesh);

    // Core glow — a second, wider, dimmer beam layered underneath for bloom feel.
    const mat2 = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#60d0ff'),
      transparent: true, opacity: 0.25,
      depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      forceSinglePass: true,
    });
    const glow = new THREE.Mesh(geo, mat2);
    glow.frustumCulled = false;
    glow.renderOrder = 9;
    glow.visible = false;
    vfx._scene.add(glow);

    const shaderShared = {
      time: { value: 0 }, flow: { value: 1 }, power: { value: 0 }, motion: { value: 1 },
      verb: { value: 0 }, stop: { value: -1 }, seed: { value: 0 }, delivery: { value: -10 },
      contactRadius: { value: 5 }, targetRadius: { value: 6 }, embed: { value: 0 },
      start: { value: new THREE.Vector3() }, end: { value: new THREE.Vector3() },
      coreRadius: { value: 0.8 }, sheathRadius: { value: 2.5 },
    };
    installToolConduitShader(mat, shaderShared, 'core');
    installToolConduitShader(mat2, shaderShared, 'sheath');

    vfx._miningBeam = {
      mesh, glow, active: false, t: 0, attack: 0, release: 0, serial: 0, sparkAcc: 0,
      sourceAnchor: { x: 0, z: 0 }, targetAnchor: { x: 0, z: 0 },
      socketPoint: new THREE.Vector3(), sourceSocket: null, color: '#60d0ff', shaderShared,
      pointVelocity: { x: 0, z: 0 },
    };
  }

export function initTetherCable(vfx) {
    if (!vfx._scene) return;
    const core = createMasslineRopeSurface();
    const mesh = new THREE.Mesh(core.geometry, createMasslineRopeMaterial());
    mesh.name = mesh.material.name;
    mesh.frustumCulled = false;
    mesh.renderOrder = 10;
    mesh.visible = false;
    vfx._scene.add(mesh);
    // Binding 0 = position, 1 = aAlong, the order the surface commits in. Only the live prefix uploads.
    core.dynamicBufferOwner = registerDynamicBufferOwner(vfx._scene, {
      id: 'vfx-tether-core',
      mesh,
      attributes: [
        { name: 'position', attribute: core.geometry.attributes.position },
        { name: 'aAlong', attribute: core.geometry.attributes.aAlong },
      ],
    });

    vfx._tetherCable = {
      mesh, core,
      centerline: createMasslineCenterline(),
      overloadMix: 0,
      // Resident scratch so the frame path stays allocation-free.
      profile: resolveMasslineCableProfile({}),
      profileInput: { load: 0, taut: false, bowMagnitude: 0 },
      curveFrame: { ax: 0, az: 0, dx: 0, dz: 0, px: 0, pz: 0, segments: 1, slackBow: 0 },
      ropeFrame: { halfWidth: 0, load: 0, fray: 0, drift: 0, travel: 0 },
      wasActive: false,
      lastSourceId: null,
      lastTargetId: null,
      lastSourceGeneration: null,
      lastTargetGeneration: null,
      lastAttachmentId: null,
      lastRemote: false,
      lastEpoch: null,
      view: {},
      sourcePose: { misses: 3 },
      targetPose: { misses: 3 },
      endpointScratch: {
        ax: 0, az: 0, bx: 0, bz: 0,
        dirX: 1, dirZ: 0, chord: 0, targetRadius: 4,
      },
      fade: 0,            // 0..1 visibility envelope (release = fade out, latch = snap in)
      bowSide: 1,
      bow: 0,             // the arc as it hangs now, world units, signed
      bowSpeed: 0,
      nickAge: Infinity,  // seconds since the last nick of light left the hull
      warningBeat: 0,
      carried: 0,         // the load the rope has settled under; a jump above it sends a nick
      strainSmooth: 0,
      loadSmooth: 0,
      reelGlow: 0,
      windowGlow: 0,
      sparkAcc: 0,        // framerate-independent spark-shed accumulator
    };
    vfx._tetherColorCool = new THREE.Color(MASSLINE_CABLE_BLUE);
    vfx._tetherColorHot = new THREE.Color(MASSLINE_CABLE_AMBER);
    vfx._tetherColorWhite = new THREE.Color('#e6fdff');
  }

export function initMasslineReleaseArc(vfx) {
    if (!vfx._scene) return;
    const matter = new MasslineReleaseMatter(vfx._scene,
      (x, z, out) => vfx._toLocalXZ(x, z, out), 'SF_MasslineReceiverLoad');
    vfx._masslineReleaseArc = {
      mesh: matter.mesh,
      matter,
      plan: createMasslineReleaseArcPlan(),
      aimPose: { x: 0, y: 0, z: 0, rot: 0 },
      input: {
        active: false,
        releaseTarget: null,
        liveTarget: null,
        predictor: null,
        classification: null,
        releaseScore: 0,
        radiusPadding: 4,
        y: 1.5,
        reducedMotion: false,
        reducedFlash: false,
      },
      postTarget: {
        kind: 'entity', source: 'release-rated', targetId: null, rot: 0,
        pos: { x: NaN, y: NaN, z: NaN }, radius: 0,
      },
      fade: 0,
      ratingAge: Infinity,
      ratingLife: 0,
      ratingTargetId: null,
      ratingClassification: null,
      ratingScore: 0,
    };
  }

export function initMasslineSwingTrace(vfx) {
    if (!vfx._scene) return;
    const trace = createMasslineSwingTrace(MASSLINE_SWING_TRACE_CAPACITY);
    const scratch = createMasslineSwingTraceGeometry();
    vfx._masslineSwingTrace = {
      ...createCueStrip(vfx._scene, 'massline-swing-trace', scratch, 7, { gain: 1.25, staged: true }),
      trace, haul: createSwingHaul(), samplePos: { x: 0, y: 0, z: 0, rot: 0 },
      look: { nowS: 0, lifeS: 1, eye: null, reachRad: MASSLINE_SWING_TRACE_REACH_RAD, fade: 0, y: 1.35, width: 6, brightness: 0.3 },
    };
    vfx._swingTraceQuietIdle = false;
  }

export function initPowerPreview(vfx) {
    vfx._throwSeat = { x: 0, z: 0, cos: 1, sin: 0, level: 0, fade: 0, reach: 0, stands: false, reducedFlash: false };
    if (!vfx._scene) return;
    vfx._powerPreview = createPowerPreview({ THREE, scene: vfx._scene });
    vfx._powerPreviewLocalize = (x, z, out) => vfx._toLocalXZ(x, z, out);
  }

export function initTelekinesisVfx(vfx) {
    if (!vfx._scene) return;
    vfx._telekinesisVfx?.dispose();
    const raycast = vfx.helpers && typeof vfx.helpers.raycastToPlane === 'function'
      ? (ndc, out) => vfx.helpers.raycastToPlane(ndc, out) : null;
    vfx._verbPointer = { raycast, cursorRay: createPointerRay(raycast), pointerScreen: liveFlightPointer(vfx.state) };
    vfx._telekinesisVfx = createTelekinesisVfx({ THREE, scene: vfx._scene, ...vfx._verbPointer });
    vfx._telekinesisLocalize = (x, z, out) => vfx._toLocalXZ(x, z, out);
    vfx._telekinesisOpts = { reduced: false };
  }

export function initTargetReticle(vfx) {
    if (!vfx._scene) return;
    vfx._targetReticle?.dispose();
    vfx._targetReticle = createTargetReticle({
      scene: vfx._scene, ...vfx._verbPointer,
      // Lock-on audio twins (fh2-feel-frame-27): the reticle's sweep / bloom / retract
      // transitions ride the same audio:cue seam every other render-side cue uses.
      onLockCue: (phase) => {
        const recipe = lockCueRecipe(phase);
        if (!recipe || !vfx.bus) return;
        vfx.bus.emit('audio:cue', { id: recipe, gain: lockCueGain(phase) });
      },
    });
    // Debug handle for the live-page probe.
    try { globalThis.__sfReticle = vfx._targetReticle; } catch (_) { /* frozen global */ }
  }

export function initMasslineChainReadout(vfx) {
    if (!vfx._scene || vfx._masslineChainReadout) return;
    const record = createMasslineChainReadout();
    const scratch = createMasslineChainReadoutGeometry(record.capacity);
    vfx._masslineChainReadout = {
      ...createCueStrip(vfx._scene, 'massline-chain-readout', scratch, 7, { gain: 1, opacity: 0.85, staged: true }),
      record,
      plan: {
        visible: false, phase: 'idle', fade: 0, markerWu: 0, segWidthWu: 0, y: 0,
        nodeCount: 0, resolved: false, hasAftermath: false,
        wreckEntityId: null, aftermathX: NaN, aftermathY: NaN, aftermathZ: NaN,
      },
      wreckPos: { x: 0, y: 0, z: 0, rot: 0 },
    };
  }

export function initMonofilamentBlade(vfx) {
    if (!vfx._scene || vfx._monofilamentBlade) return;
    vfx._monofilamentBlade = createMonofilamentBlade(vfx._scene);
    vfx._monofilamentBlade.writeEndpoints = (source, target, remote, out, alpha) =>
      writeTetherVisualEndpoints(source, target, remote, out, alpha, vfx.state, vfx._monofilamentBlade);
  }

export function initDockingCradle(vfx) {
    if (!vfx._scene) return;
    vfx._dockingCradle = {
      ...createCueStrip(vfx._scene, 'docking-cradle', createDockingCradleGeometry(), 6),
      cradle: createDockingCradle(),
    };
    vfx._dockingCradleQuietHidden = false;
  }

export function initStormZones(vfx) {
    if (!vfx._scene) return;
    vfx._stormZones = createCueStrip(vfx._scene, 'storm-zones', createStormZoneGeometry(), 5);
    // Only the ranges carry visible geometry. Keep the empty buffer owner out of the draw list.
    vfx._stormZones.mesh.layers.disableAll();
  }

export function initFreightLane(vfx) {
    if (!vfx._scene) return;
    vfx._freightLane = createCueStrip(vfx._scene, 'freight-lane', createDockingCradleGeometry(FREIGHT_LANE_QUADS), 6);
  }

export function initBerthSplat(vfx) {
    if (!vfx._scene) return;
    vfx._berthSplat = createCueStrip(vfx._scene, 'berth-splat', createBerthSplatGeometry(), 5, {
      map: createBerthSplatTexture(),
    });
  }

export function initSalvageLamp(vfx) {
    if (!vfx._scene) return;
    vfx._salvageLamp = createCueStrip(vfx._scene, 'salvage-lamps', createSalvageLampGeometry(), 5, { opacity: 0.62 });
    vfx._salvageLamp.idle = false;
  }

export function initApexFlare(vfx) {
    if (!vfx._scene) return;
    vfx._apexFlare = new MasslineReleaseMatter(vfx._scene,
      (x, z, out) => vfx._toLocalXZ(x, z, out), 'SF_MasslineApexRelease');
  }

export function initSeamMarkers(vfx) {
    if (!vfx._scene) return;
    const { mesh, capacity: CAP } = createSeamMarkerPipelineMesh();
    const dynamicBufferOwner = registerDynamicBufferOwner(vfx._scene, {
      id: 'vfx-seam-markers',
      mesh,
      attributes: [
        { name: 'matrix', attribute: mesh.instanceMatrix },
        { name: 'color', attribute: mesh.instanceColor },
      ],
    });
    vfx._scene.add(mesh);
    vfx._seamMarkers = { mesh, CAP, dynamicBufferOwner, quiet: { version: null } };
    vfx._seamDim = new THREE.Color('#bf8444');     // amber — visible but quiet
    vfx._seamHot = new THREE.Color('#d7e6ff');     // scanner-lit — aim here
    vfx._seamLock = new THREE.Color('#39d0ff');    // active seam confirmation
    vfx._miningSeamPulseId = null;
    vfx._miningSeamPulseUntil = 0;
  }

export function emitGasAblation(vfx, entity, local, rot, heat) {
    if (!vfx._gas || !entity) return false;
    const simTime = vfx.state && Number.isFinite(worldNowFor(vfx.state))
      ? worldNowFor(vfx.state)
      : vfx._t;
    if (!vfx._gasAblationAt) vfx._gasAblationAt = new Map();
    const last = vfx._gasAblationAt.get(entity.id);
    if (last != null && simTime - last < 0.5) return false;
    vfx._gasAblationAt.set(entity.id, simTime);
    if (vfx._gasAblationAt.size > 12) {
      for (const [id, at] of vfx._gasAblationAt) {
        if (simTime - at > 4) vfx._gasAblationAt.delete(id);
      }
    }
    const radius = entity.radius || 8;
    const back = rot + Math.PI;
    return vfx._gas.emitAmbient({
      world: false,
      x: local.x + Math.cos(back) * radius * 1.6,
      y: 0.3,
      z: local.z + Math.sin(back) * radius * 1.6,
      heading: back,
      severity: Math.min(1, 0.35 + heat * 0.65),
      scale: radius * 2.8,
      lifeScale: 0.3,
      opacity: 0.85,
      seed: ((entity.id | 0) % 97) / 97,
    });
  }

export function initPlanetSkim(vfx) {
    if (!vfx._scene || vfx._planetSkim) return;
    const pts = [];
    const N = 14;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      pts.push(new THREE.Vector2(0.22 + Math.pow(t, 0.72) * 3.1, -4 * t)); // apex x=0 → skirt x=-4
    }
    const geo = new THREE.LatheGeometry(pts, 40);
    geo.rotateZ(-Math.PI / 2); // lathe axis +Y → +X (the plume shader's axis convention)
    const slots = [];
    for (let i = 0; i < 5; i++) {
      const thin = new THREE.Mesh(geo, createPlumeMaterial({
        name: `sf-planet-sheath-thin-${i}`, colorA: 0x39d0ff, colorB: 0x2a7fb8,
        intensity: 2.6, opacity: 0.4, core: 0.5, boost: 0.1, swirl: 0.35, fork: 0.3,
      }));
      const plasma = createPlumeVolume(geo, {
        name: `sf-planet-sheath-plasma-${i}`, colorA: 0xffb35c, colorB: 0xff5c5c,
        // Route-gated tune: 3.4/0.7 tripped the 2% white-out gate at the commit framing by 0.14%;
        // the amber->red ramp carries the read, the white-hot apex only needs a whisper.
        coreIntensity: 3.0, haloIntensity: 1.5, coreOpacity: 0.62, haloOpacity: 0.26,
        boost: 0.82, swirl: 0.5, fork: 0.6,
      });
      thin.visible = false;
      plasma.visible = false;
      thin.frustumCulled = false;
      plasma.traverse((o) => { o.frustumCulled = false; });
      vfx._scene.add(thin);
      vfx._scene.add(plasma);
      slots.push({ thin, plasma });
    }
    vfx._planetSkim = { geo, slots, t: 0, localScratch: { x: 0, z: 0 } };
  }

export function initRibbonTrails(vfx) {
    vfx._ribbonTrails = new Map();
    // The fleet wake batch is one mesh and one program for every NPC lane. Minted on the first
    // NPC thrust it linked that program inside the fight (the staged exemplar's copy had been
    // released with the exemplar). Minted with the scene, it is one of the VFX owner roots the
    // opening compiles and makes resident behind the veil, and its own material keeps the
    // program alive for the whole run.
    vfx._ensureRibbonBatch(false);
  }

const FREIGHT_LANE_QUADS = 16;

function createCueStrip(scene, name, scratch, order, { gain = 1.1, opacity = 0, staged = false, map = null } = {}) {
  const geometry = new THREE.BufferGeometry();
  const attribute = data => new THREE.BufferAttribute(staged ? new Float32Array(data.length) : data, 3)
    .setUsage(THREE.DynamicDrawUsage);
  const position = attribute(scratch.positions);
  const color = attribute(scratch.colors);
  geometry.setAttribute('position', position);
  geometry.setAttribute('color', color);
  if (map) geometry.setAttribute('uv', new THREE.BufferAttribute(scratch.uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(scratch.indices, 1));
  geometry.setDrawRange(0, 0);
  const material = new THREE.MeshBasicMaterial({
    color: new THREE.Color(gain, gain, gain), map, vertexColors: true,
    transparent: true, opacity, depthWrite: false, depthTest: true,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false,
  });
  if (map) material.addEventListener('dispose', () => map.dispose());
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'sf-' + name;
  mesh.frustumCulled = mesh.visible = false;
  mesh.renderOrder = order;
  scene.add(mesh);
  const dynamicBufferOwner = registerDynamicBufferOwner(scene, {
    id: 'vfx-' + name, mesh,
    attributes: [{ name: 'position', attribute: position }, { name: 'color', attribute: color }],
  });
  return { mesh, scratch, dynamicBufferOwner };
}

export function liveFlightPointer(state) {
  if (!state.render?.flightPointer) return undefined;
  return {
    get x() { return state.render?.flightPointer?.x; },
    get y() { return state.render?.flightPointer?.y; },
    get has() { return state.render?.flightPointer?.has === true; },
  };
}
