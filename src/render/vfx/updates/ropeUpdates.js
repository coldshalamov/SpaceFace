// Per-frame rope update passes, moved out of vfx.js (STRUCT-SPLIT-VFX-UPDATES).
// Verbatim; vfx.js keeps one-line delegates so per-frame order is unchanged.

import { FieldForcePresentation } from '../../forceLanguage/fieldForcePresentation.js';
import { GyreSnarePresentation } from '../../forceLanguage/gyreSnarePresentation.js';
import { representativeActorForId, structuralActorIsSuperseded } from '../../representativeCombatActors.js';
import { updateMonofilamentBlade as updateMonofilamentBladeLib } from '../monofilamentBlade.js';
import { powerHeld, powerPreviewPlan } from '../../../data/powerPreview.js';
import { applyBolusCableProfile, bolusCableStyle } from '../../bolusCable.js';
import { applyLineClassCableProfile, drawnWorldHeight, readLineVisualProfile, readRopeBuild } from '../../lineVisualProfile.js';
import { writeMasslineCenterline } from '../../masslineCableSurface.js';
import { masslineChainBindWreckEntity, resolveMasslineChainReadoutPlan, writeMasslineChainReadoutGeometry } from '../../masslineChainReadout.js';
import { resolveMasslineCableProfile, resolveMasslineOverloadMix, resolveMasslineWhipGlow, resolveTetherCableView, tetherEndpointIsStale } from '../../masslinePresentation.js';
import { writeMasslineRope } from '../../masslineRope.js';
import { MASSLINE_SWING_TRACE_REACH_RAD, followSwing, pushMasslineSwingSample, resetMasslineSwingTrace, swingOrbitSpeed, swingTraceLife, swingTraceWidth, writeMasslineSwingTraceGeometry } from '../../masslineSwingTrace.js';
import { pointerAsleep } from '../../targetReticle.js';
import { EVENT_LIGHT_GAIN } from '../../vfxColorLightDirector.js';
import { worldSizeForPixels } from '../../weapons/index.js';
import { addShieldContact } from '../../weapons/shieldContacts.js';
import { frameClock, worldNowFor } from '../../worldFrame.js';
import { LOOT_MAGNET_MAX_TRAILED, SPR_FLASH, VFX_POWER_PREVIEW_HZ, collisionVisualEntity, commitLineStrip, lootTrailColorFor, masslineReleaseFlashReduced, releaseKillHold, resolveMasslineAccessibilityPolicy, writeTetherVisualEndpoints } from '../handlers/shared.js';
import { resolveLatchShieldBite, resolveLineShieldSustain } from '../lineShieldBite.js';
import { entityIndexLaneVersion, indexedTypeScan } from '../../../world/livingWorldViews.js';

import { updateEnergyMaterial } from '../../energy/energyMaterials.js';


import { resolveMasslineReleaseArcPlan } from '../../masslineReleaseArc.js';
import { readPresentedPose } from '../../presentedFrameRecord.js';
import { tableVfxDrawWuFromState } from '../../tabletopPolicy.js';
import { motionReducedFromSettings, resolveVfxAccessibilityProfile } from '../../vfxAccessibility.js';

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

export function updateMasslineReleaseArc(vfx, dt) {
    const arc = vfx._masslineReleaseArc;
    if (!arc) return false;
    arc.ratingAge += dt;
    const state = vfx.state;
    const tether = state.player && state.player.tether;
    const throwState = state.massline2 && state.massline2.throw;
    const postActive = arc.ratingAge < arc.ratingLife;
    const preActive = !postActive && !!(tether && tether.active
      && throwState && throwState.armed
      && throwState.releaseTarget
      && throwState.solution && throwState.solution.valid === true);
    const input = arc.input;
    input.active = postActive || preActive;
    input.reducedMotion = motionReducedFromSettings(state && state.settings);
    input.reducedFlash = masslineReleaseFlashReduced(state && state.settings);
    input.classification = postActive ? arc.ratingClassification : null;
    input.releaseScore = postActive ? arc.ratingScore : 0;
    input.predictor = preActive ? throwState.solution : null;

    if (postActive) {
      input.releaseTarget = arc.postTarget;
      input.liveTarget = null; // identity, size, aim and altitude were stamped on the cut
    } else if (preActive) {
      input.releaseTarget = throwState.releaseTarget;
      // The annulus rides the per-tick resolved holder — the seeded targetId names a slot that
      // can recycle mid-swing; only an unstamped bind still trusts its seed id.
      const liveId = throwState.aimTargetId != null
        ? throwState.aimTargetId
        : (throwState.releaseTarget && !throwState.releaseTarget.stable
          ? throwState.releaseTarget.targetId : null);
      input.liveTarget = liveId != null ? vfx._ent(liveId) : null;
    } else {
      input.releaseTarget = null;
      input.liveTarget = null;
    }

    input.center = preActive && input.liveTarget?.alive !== false && input.liveTarget?.pos
      ? readPresentedPose(input.liveTarget, state, arc.aimPose) : null;
    const plan = resolveMasslineReleaseArcPlan(arc.plan, input);
    arc.fade = plan.visible
      ? Math.min(1, arc.fade + dt * 10)
      : Math.max(0, arc.fade - dt * 8);
    return arc.matter.receiver(plan, input.liveTarget, vfx._t, arc.fade);
  }

export function updateMasslineLatchRim(vfx) {
    const state = vfx.state;
    const playerTether = state && state.player && state.player.tether;
    const remoteTether = state && state.player && state.player.remoteMassline;
    const remote = !!(remoteTether && remoteTether.active
      && remoteTether.sourceId != null && remoteTether.targetId != null);
    const tether = remote ? remoteTether : playerTether;
    const target = tether && tether.active && tether.targetId != null ? vfx._ent(tether.targetId) : null;
    const load = target ? (tether && Number.isFinite(tether.load) ? tether.load : 0) : 0;
    const whip = target ? resolveMasslineWhipGlow(tether) : 0;
    // Sustained strain bite (inf-line-shield-bite): a loaded line holding a shielded hull
    // re-asserts its contact on the shell's own wire, so the lattice visibly carries the load
    // between hull hits instead of the bite dying a quarter-second after the latch.
    const shieldUp = !!(target && Number.isFinite(target.shield) && target.shield > 0);
    if (shieldUp) {
      const source = remote ? vfx._ent(tether.sourceId) : (vfx.helpers && vfx.helpers.player ? vfx.helpers.player() : vfx._ent(state && state.playerId));
      if (source && source.pos) {
        const sustain = resolveLineShieldSustain(
          vfx._causeNow(), vfx._lineShieldBiteAt, load, whip, shieldUp, vfx._isReduced(),
          vfx._lineShieldSustainScratch || (vfx._lineShieldSustainScratch = {}),
        );
        if (sustain.bite) {
          const bite = resolveLatchShieldBite(target, source.pos.x, source.pos.z,
            vfx._lineShieldBiteScratch ||= {}, sustain.strength, source.pos.y);
          if (bite.live) {
            bite.refresh = sustain.refresh;
            addShieldContact(target.id, bite.dirX, bite.dirY, bite.dirZ, bite.strength, bite);
            vfx._lineShieldBiteAt = vfx._causeNow();
          }
        }
      }
    }
    return false;
  }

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
    if (vfx._targetReticle) vfx._targetReticle.update(vfx.state, vfx._telekinesisLocalize, opts);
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

export function updateMasslineSwingTrace(vfx, dt) {
    const st = vfx._masslineSwingTrace;
    if (!st) return false;
    // Quiet settled flight: swing-trace still paid tether resolve + a11y +
    // writeMasslineSwingTraceGeometry every tick with no live latch and empty
    // fade/count. Latch after first empty publish; cheap tether.active wake.
    // Soft-GPU fps not claimed.
    if (vfx._swingTraceQuietIdle) {
      if (!vfx._swingTraceQuietMaybeAwake()) return false;
      vfx._swingTraceQuietIdle = false;
    }
    const trace = st.trace;
    const state = vfx.state;
    const playerTether = state && state.player && state.player.tether;
    const remoteTether = state && state.player && state.player.remoteMassline;
    const remote = !!(remoteTether && remoteTether.active
      && remoteTether.sourceId != null && remoteTether.targetId != null);
    const tether = remote ? remoteTether : playerTether;
    const live = !!(tether && tether.active && tether.targetId != null);
    const target = live ? vfx._ent(tether.targetId) : null;
    const source = live
      ? (remote ? vfx._ent(tether.sourceId) : (vfx.helpers && vfx.helpers.player
        ? vfx.helpers.player() : vfx._ent(state.playerId)))
      : null;

    if (live && target && target.alive !== false && source && target.pos && target.vel) {
      if (trace.targetId !== target.id || trace.generation !== target.occupantGeneration) {
        resetMasslineSwingTrace(trace);
        trace.targetId = target.id;
        trace.generation = target.occupantGeneration;
      }
      const pos = readPresentedPose(target, state, st.samplePos);
      followSwing(trace, dt, st.haul, target.id, swingOrbitSpeed(source, target));
      pushMasslineSwingSample(trace, pos.x, pos.z, vfx._t, trace.heat, trace.strength,
        target.vel.x, target.vel.z, pos.y, target.vel.y);
      st.look.width = swingTraceWidth(Number(target.radius) || 8, trace.heat);
      trace.fade = Math.min(1, trace.fade + dt * 8);
    } else {
      // Let go, and the arc runs on into the throw while it dissolves: the ribbon shows the release.
      trace.fade = Math.max(0, trace.fade - dt * 2);
      const flung = trace.fade > 0 && trace.count > 0 ? vfx._ent(trace.targetId) : null;
      if (flung && flung.alive !== false && flung.pos && flung.occupantGeneration === trace.generation) {
        const pos = readPresentedPose(flung, state, st.samplePos);
        pushMasslineSwingSample(trace, pos.x, pos.z, vfx._t, trace.heat, trace.strength,
          flung.vel?.x, flung.vel?.z, pos.y, flung.vel?.y);
      }
      if (trace.fade <= 0 && trace.count > 0) resetMasslineSwingTrace(trace);
    }

    const accessibility = resolveVfxAccessibilityProfile(state && state.settings);
    const { look } = st;
    // Longer with weight; speed lengthens it by itself, and half a turn is always the end of it.
    const calm = vfx._isReduced() ? 0.5 : 1;
    look.nowS = vfx._t;
    look.eye = state?.render?.camera?.matrixWorld?.elements;
    look.lifeS = swingTraceLife(trace.heat, trace.strength) * calm;
    look.reachRad = MASSLINE_SWING_TRACE_REACH_RAD * calm;
    look.fade = trace.fade * accessibility.flashOpacityScale;
    const geometry = writeMasslineSwingTraceGeometry(st.scratch, trace, look);
    if (!(geometry.indexCount > 0)) {
      st.mesh.visible = false;
      st.mesh.material.opacity = 0;
      commitLineStrip(st, 0);
      // Fully idle empty (no fade, no samples, no live tether) → quiet latch.
      if (!(trace.fade > 0) && !(trace.count > 0) && !vfx._swingTraceQuietMaybeAwake()) {
        vfx._swingTraceQuietIdle = true;
      }
      return false;
    }
    vfx._swingTraceQuietIdle = false;
    localizeCueStrip(vfx, geometry);
    commitLineStrip(st, geometry.indexCount);
    st.mesh.material.opacity = Math.min(0.8, trace.fade * 0.8);
    st.mesh.visible = true;
    return true;
  }

export function updateMasslineChainReadout(vfx, dt) {
    const chain = vfx._masslineChainReadout;
    if (!chain) return false;
    const record = chain.record;
    if (!record.active && !chain.mesh.visible) return false;

    const state = vfx.state;
    // The aftermath marker rides the resolved wreck entity — the usable body the
    // aftermath system bound to the kill — never a stale pin at a prior position.
    let wreckPos = null;
    if (record.wreckEntityId != null) {
      const wreck = vfx._ent(record.wreckEntityId);
      if (wreck?.alive !== false && wreck?.pos && masslineChainBindWreckEntity(record, wreck)) {
        wreckPos = readPresentedPose(wreck, state, chain.wreckPos);
      }
    }
    const drawWu = vfx._tableVfxDrawWu || tableVfxDrawWuFromState(state);
    // Zoom compensation sizes the glyph only — node origins stay on their captured
    // world points at every camera scale.
    const markerWu = Math.min(9, Math.max(1.4, drawWu * 0.011));
    const accessibility = resolveVfxAccessibilityProfile(state && state.settings);

    const plan = resolveMasslineChainReadoutPlan(record, {
      nowS: vfx._t,
      selectedId: state && state.player ? state.player.targetId : null,
      wreckPos,
      markerWu,
      y: 1.32,
      fadeScale: accessibility.flashOpacityScale,
    }, chain.plan);
    const geometry = writeMasslineChainReadoutGeometry(chain.scratch, record, plan);
    if (!(geometry.indexCount > 0)) {
      chain.mesh.visible = false;
      commitLineStrip(chain, 0);
      return false;
    }
    localizeCueStrip(vfx, geometry);
    commitLineStrip(chain, geometry.indexCount);
    chain.mesh.visible = true;
    return true;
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

export function updateTetherCable(vfx, dt) {
    const cable = vfx._tetherCable;
    if (!cable) return;
    const committed = vfx.state.render?.combatLine;
    const playerTether = vfx.state.player && vfx.state.player.tether;
    const remoteTether = vfx.state.player && vfx.state.player.remoteMassline;
    // The shared resolver distinguishes a late first packet from an explicit cut.
    const view = resolveTetherCableView(playerTether, remoteTether, committed, cable.view);
    const { remote, committed: committedLine } = view;
    const tether = view.tether;
    const player = (vfx.helpers && vfx.helpers.player ? vfx.helpers.player() : vfx._ent(vfx.state.playerId))
      || (committedLine && !remote ? tether?.source : null);
    const source = committedLine ? committedLineEntity(vfx.state, tether.source)
      : remote ? vfx._ent(tether.sourceId) : player;
    const joint = !committedLine && tether?.active && vfx.state.combat?.attachments?.byId?.[tether.attachmentId];
    const active = !!(tether?.active && (committedLine || player?.alive) && source?.alive
      && (!joint || (joint.state === 'active' && joint.ownerId === source.id && joint.targetId === tether.targetId
        && (joint.ownerGeneration == null || joint.ownerGeneration === source.occupantGeneration))));
    const target = active ? (committedLine ? committedLineEntity(vfx.state, tether.target)
      : exactLineEntity(vfx, tether.targetId, joint?.targetGeneration ?? tether.targetGeneration)) : null;
    const live = !!(active && target?.alive);
    const sourceId = live ? source.id : null;
    const targetId = live ? target.id : null;
    const sourceGeneration = live ? source.occupantGeneration ?? null : null;
    const targetGeneration = live ? target.occupantGeneration ?? null : null;
    const attachmentId = live && tether.attachmentId != null ? tether.attachmentId : null;
    const epoch = tether?.worldEpoch ?? vfx.state.render?.admissionRunGeneration ?? null;
    const identityChanged = live && (cable.lastSourceId !== sourceId
      || cable.lastTargetId !== targetId
      || cable.lastSourceGeneration !== sourceGeneration
      || cable.lastTargetGeneration !== targetGeneration
      || cable.lastAttachmentId !== attachmentId
      || cable.lastEpoch !== epoch
      || cable.lastRemote !== remote);

    if (live && (!cable.wasActive || identityChanged)) {
      cable.fade = 1;
      cable.loadSmooth = cable.strainSmooth = cable.reelGlow = cable.windowGlow = 0;
      cable.carried = cable.bow = cable.bowSpeed = 0;
      cable.nickAge = Infinity;
      cable.warningBeat = 0;
      cable.lastSourceId = sourceId;
      cable.lastTargetId = targetId;
      cable.lastSourceGeneration = sourceGeneration;
      cable.lastTargetGeneration = targetGeneration;
      cable.lastAttachmentId = attachmentId;
      cable.lastRemote = remote;
      cable.lastEpoch = epoch;
      cable.sourcePose.misses = cable.targetPose.misses = 3;
    }
    cable.wasActive = live;
    // A break or a release ends the drawn line at once (partLine) and hands its two ends to the
    // release matter. This fade only covers a line that stops without either receipt.
    cable.fade = live ? 1 : Math.max(0, cable.fade - dt * TETHER_RELEASE_FADE_RATE);
    if (cable.fade <= 0 || (!live && !player)) {
      if (cable.mesh.visible) cable.mesh.visible = false;
      return;
    }
    const sourceEnt = live ? source : exactLineEntity(vfx, cable.lastSourceId, cable.lastSourceGeneration);
    const anchorEnt = live ? target : exactLineEntity(vfx, cable.lastTargetId, cable.lastTargetGeneration);
    if (!sourceEnt || !anchorEnt) {
      cable.mesh.visible = false;
      return;
    }
    // The generation guard is for the RELEASE fade: the remembered endpoints must not bind a new
    // body that reused the id after the line ended. A live committed line's packet endpoints are
    // this frame's truth — checking them against the previous line's generation hid a freshly
    // latched line until the stale stamp happened to match, which is exactly the "the Line draws
    // nothing while it is held" report. Live wins; the guard still protects the fade.
    if (tetherEndpointIsStale({
      live,
      sourceGeneration: sourceEnt.occupantGeneration,
      targetGeneration: anchorEnt.occupantGeneration,
      lastSourceGeneration: cable.lastSourceGeneration,
      lastTargetGeneration: cable.lastTargetGeneration,
    })) {
      cable.mesh.visible = false;
      return;
    }
    const bolusStyle = live && !remote && anchorEnt.data?.bolus?.role === 'uvula'
      ? bolusCableStyle(vfx.state) : null;

    // Keep the ribbon, swivel and hitch on the same presented poses across origin jumps.
    const endpoints = cable.endpointScratch;
    if (!writeTetherVisualEndpoints(sourceEnt, anchorEnt, cable.lastRemote, endpoints,
      vfx._renderInterpolationAlpha(), vfx.state, cable)) {
      cable.mesh.visible = false;
      return;
    }
    const axG = endpoints.ax;
    const azG = endpoints.az;
    const bxG = endpoints.bx;
    const bzG = endpoints.bz;
    const chord = endpoints.chord;
    const aLocal = vfx._toLocalXZ(axG, azG, vfx._spawnLocalXZ);
    const ax = aLocal.x, az = aLocal.z;
    const bLocal = vfx._toLocalXZ(bxG, bzG, vfx._entityLocalXZ);
    const bx = bLocal.x, bz = bLocal.z;
    const dx = bx - ax, dz = bz - az;
    const masslineA11y = resolveMasslineAccessibilityPolicy(vfx.state && vfx.state.settings);
    const px = -dz / chord, pz = dx / chord;   // chord perpendicular
    // Keep the last load colour through the release fade.
    if (live) {
      const attachment = vfx.state.combat?.attachments?.byId?.[attachmentId];
      cable.overloadMix = resolveMasslineOverloadMix(tether, attachment, remote ? remoteTether : playerTether);
    }

    const strain = Math.max(0, Math.min(1.5, (tether && tether.strain) || 0));
    cable.strainSmooth += (strain - cable.strainSmooth) * Math.min(1, dt * 8);
    const loadRaw = tether && Number.isFinite(tether.load)
      ? Math.max(0, Math.min(1, tether.load))
      : Math.min(1, strain);   // saves from before tether.load existed: degrade to the strain read
    cable.loadSmooth += (loadRaw - cable.loadSmooth) * Math.min(1, dt * 8);
    const l = Math.min(1, Math.max(cable.loadSmooth, cable.strainSmooth, cable.overloadMix));
    const phase = tether && tether.phase;
    const taut = phase === 'loaded' || phase === 'overload' || cable.loadSmooth > 0.5;
    if (live && !remote) vfx._lineHardware?.followLine(cable.sourcePose.rot, dx, dz, l);

    // Slack hangs in one arc: the depth a line with that much spare length takes between two ends.
    // It leans against the swing. A working line has no arc at all.
    const slack = Math.max(0, ((tether && tether.restLength) || 0) - chord);
    const tangential = sourceEnt.vel ? (sourceEnt.vel.x * px + sourceEnt.vel.z * pz) : 0;
    if (Math.abs(tangential) > 4) cable.bowSide = tangential > 0 ? -1 : 1;
    const hang = (bolusStyle ? bolusStyle.sag
      : taut ? 0 : Math.min(chord * 0.16, 0.64 * Math.sqrt(slack * chord)) * (1 - l)) * cable.bowSide;
    const step = Math.min(0.05, Math.max(0, dt || 0));
    if (masslineA11y.animateMotion) {
      // It falls slack lazily. Load snaps it straight and it settles once, never waves.
      const stiffness = taut ? 34 : 7;
      for (let i = 0; i < 3; i++) {
        cable.bowSpeed += ((hang - cable.bow) * stiffness * stiffness
          - cable.bowSpeed * stiffness * (taut ? 1.2 : 1.7)) * step / 3;
        cable.bow += cable.bowSpeed * step / 3;
      }
    } else {
      cable.bow += (hang - cable.bow) * (1 - Math.exp(-12 * step));
      cable.bowSpeed = 0;
    }

    // Load arriving sends one nick of light down to the catch: the first pull, the swing coming on,
    // or another wreck sticking to the haul. A slack catch has none to send.
    cable.nickAge += step;
    cable.carried += (l - cable.carried) * (1 - Math.exp(-(l < cable.carried ? 8 : 2.2) * step));
    if (live && l - cable.carried > 0.16 && cable.nickAge > ROPE_NICK_S) {
      cable.nickAge = 0;
      cable.carried = l;
    }
    const nickRun = cable.nickAge / ROPE_NICK_S;
    let nick = masslineA11y.animatePulse && live && nickRun < 1.15 ? 1 - Math.max(0, 1 - nickRun) ** 1.6 : -1;
    // The first pull runs out to the hook. Strain answers with an uneven
    // pair running back to the ship, accelerating as the line nears parting.
    // Use the existing highlight: never a second draw or a full-line flash.
    if (masslineA11y.animatePulse && live && cable.overloadMix > 0.35 && nickRun >= 1.29) {
      const beat = cable.warningBeat;
      if (beat < 0.39) nick = 1 - beat / 0.39;
      else if (beat >= 0.48 && beat < 0.75) nick = 1 - (beat - 0.48) / 0.27;
      cable.warningBeat = (beat + step * (0.72 + 0.46 * cable.overloadMix)) % 1.21;
    } else cable.warningBeat = 0;

    const lineVisual = readLineVisualProfile(vfx.state, vfx._lineVisualScratch ||= {});
    // That pixel floor is measured from the pilot's own tether. A bridle or a snare has none, so
    // measure it from the drawn ends, or the line thins to a one-pixel thread.
    const eyeAt = vfx.state.render?.camera?.position;
    if (eyeAt && !(lineVisual.worldPerPixel > 0)) {
      lineVisual.worldPerPixel = worldSizeForPixels(
        Math.hypot(eyeAt.x - (ax + bx) / 2, eyeAt.y - (endpoints.ay + endpoints.by) / 2, eyeAt.z - (az + bz) / 2), 1,
        vfx.state.render.camera.fov || 50, drawnWorldHeight(vfx.state.render));
    }
    const reelTarget = tether && tether.reeling ? Math.max(0, Math.min(1, tether.reelStrength || 0)) : 0;
    cable.reelGlow += (reelTarget - cable.reelGlow) * (1 - Math.exp(-(reelTarget > cable.reelGlow ? 11 : 6) * step));
    // A throw on solution brightens the line. Only the load can change its hue.
    const windowSol = vfx.state && vfx.state.massline2 && vfx.state.massline2.throw
      && vfx.state.massline2.throw.solution;
    const windowTarget = windowSol && windowSol.valid && windowSol.onSolution
      && !windowSol.decisionStale && !windowSol.degraded ? 1 : 0;
    cable.windowGlow += (windowTarget - cable.windowGlow)
      * (1 - Math.exp(-(windowTarget > cable.windowGlow ? 18 : 8) * step));

    // Reserve red for the enemy. At the limit a hot white wire shows
    // through the amber jacket, even if travelling light is disabled.
    vfx._ctmp.lerpColors(vfx._tetherColorCool, vfx._tetherColorHot, cable.overloadMix);
    const uniforms = cable.mesh.material.uniforms;
    uniforms.uRopeColor.value[0].copy(vfx._ctmp);
    uniforms.uRopeCore.value[0].copy(vfx._ctmp).lerp(vfx._tetherColorWhite, 0.5 + 0.3 * l + 0.12 * cable.overloadMix);
    // Let stored energy show before release, even when bloom spill is off.
    const stored = resolveMasslineWhipGlow(tether);
    uniforms.uRopeLight.value[0] = (0.62 + 0.16 * l + 0.2 * cable.windowGlow + 0.14 * cable.reelGlow
      + 0.2 * stored) * vfx._bloomRadianceScale() * masslineA11y.radianceScale;
    uniforms.uRopeCover.value[0] = cable.fade * masslineA11y.opacityScale;
    uniforms.uRopePull.value[0] = l;
    uniforms.uRopeNick.value[0] = nick;

    const profileInput = cable.profileInput;
    profileInput.load = l;
    profileInput.taut = taut;
    profileInput.bowMagnitude = Math.abs(cable.bow);
    const profile = resolveMasslineCableProfile(profileInput, cable.profile);
    applyBolusCableProfile(profile, bolusStyle);
    applyLineClassCableProfile(profile, lineVisual);

    const curve = cable.curveFrame;
    // Overhead hides the cut end below the keel. As the camera comes astern
    // return it to the pitched fairlead so the lead cannot float below a climb.
    const overhead = 1 - (vfx.state.camera?.viewMix || 0);
    const tuck = ROPE_KEEL_TUCK * overhead;
    const tuckX = (cable.sourcePose.x - axG) * tuck, tuckZ = (cable.sourcePose.z - azG) * tuck;
    curve.ax = ax + tuckX; curve.az = az + tuckZ;
    curve.ay = endpoints.ay + overhead * Math.min(0, cable.sourcePose.y + ROPE_KEEL_Y - endpoints.ay);
    curve.by = endpoints.by;
    curve.dx = dx - tuckX; curve.dz = dz - tuckZ;
    curve.px = px; curve.pz = pz;
    curve.segments = profile.segments;
    curve.slackBow = cable.bow;
    writeMasslineCenterline(cable.centerline, curve);
    uniforms.uRopeSpan.value[0] = Math.hypot(cable.centerline.length, cable.centerline.dy);

    const fray = Math.max(0, (cable.overloadMix - 0.35) / 0.65);
    const rope = cable.ropeFrame;
    rope.halfWidth = profile.coreHalfWidth;
    rope.load = l;
    rope.fray = fray;
    rope.plain = pointerAsleep(vfx.state);
    if (live) readRopeBuild(rope.plain || remote || bolusStyle ? null : vfx.state, phase, rope);
    if (masslineA11y.animateMotion) {
      rope.drift += step;
      // The shuttle takes up slack, then settles. Reeling still feeds the line.
      rope.travel += step * (.024 + .054 * (1 - l) + .12 * cable.reelGlow) * (rope.hummingbird ? 1.3 : 1);
    }
    // The first pull reaches the hook and sends a short mechanical reply.
    // No recurring pulse on a steady hold, and no extra draw or clock.
    rope.returnAt = live && masslineA11y.animateMotion && nickRun >= .85 && nickRun < 1.43
      ? 1 - (nickRun - .85) / .58 : -1;
    uniforms.uRopeFlow.value.set((rope.drift * 0.73 + rope.travel * 4) % 1,
      live && !rope.plain && masslineA11y.animatePulse ? Math.max(stored, cable.windowGlow, 0.55 * cable.reelGlow) : 0);
    writeMasslineRope(cable.core, cable.centerline, rope, vfx.state.render?.camera?.matrixWorld?.elements);
    if (live) {
      // Short leases on the existing scene light pool. Lift both lights
      // clear of the fittings so the adjacent hull plates catch the colour.
      const power = (36 + 74 * l) * masslineA11y.radianceScale / EVENT_LIGHT_GAIN;
      vfx._sustainEffect('rope-collar', ax, endpoints.ay + 5, az, vfx._ctmp, power, 15, 0.74, sourceId);
      vfx._sustainEffect('rope-hook', bx, endpoints.by + 5, bz, vfx._ctmp, power, 15, 0.74, targetId);
    }
    cable.mesh.visible = true;

    // Matter leaving the line is the plainest sign that it is at its limit, so it only comes off a
    // fraying one. Rate-accumulated, from the middle of the span. Spawn takes galactic-global XZ.
    if (fray > 0 && masslineA11y.pulseScale > 0) {
      cable.sparkAcc = Math.min(8, cable.sparkAcc + fray * 60 * (vfx._burst || 1) * dt);
      const shedCount = Math.floor(cable.sparkAcc);
      cable.sparkAcc -= shedCount;
      for (let k = 0; k < shedCount; k++) {
        const frac = 0.2 + Math.random() * 0.6;
        vfx._c0.set('#ffffff'); vfx._c1.copy(vfx._tetherColorHot);
        const side = Math.random() < 0.5 ? -1 : 1;
        const eject = (10 + Math.random() * 26) * (0.5 + fray * 0.5) * side;
        const line = cable.centerline, k = Math.round(line.segments * frac);
        vfx._spawnParticle(bxG + line.x[k] - bx, bzG + line.z[k] - bz, px * eject, pz * eject,
          0.2 + Math.random() * 0.35, 1.0 + fray * 0.8, 0.0, vfx._c0, vfx._c1, 2.2,
          line.ay + line.along[k] * line.dy, (frac - 0.5) * eject);
      }
    } else cable.sparkAcc = 0;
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

const ROPE_KEEL_TUCK = 0.5;

const ROPE_KEEL_Y = -6;

const ROPE_NICK_S = 0.7;

const TETHER_RELEASE_FADE_RATE = 3.5;

function committedLineEntity(state, endpoint) {
  const actor = representativeActorForId(state, endpoint.id);
  if (!actor) return endpoint;
  return actor.worldEpoch === endpoint.worldEpoch && actor.occupantGeneration === endpoint.occupantGeneration
    ? actor : null;
}

function exactLineEntity(owner, id, generation) {
  const actor = representativeActorForId(owner.state, id);
  const entity = actor || owner._ent(id);
  if (!entity || entity.alive === false || (generation != null && entity.occupantGeneration !== generation)) return null;
  return actor || !structuralActorIsSuperseded(owner.state, entity) ? entity : null;
}

function localizeCueStrip(host, { positions, indexCount }) {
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
