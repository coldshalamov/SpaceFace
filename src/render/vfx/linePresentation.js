// Rope cable + Massline line presentation (FX-23-LINE): the tether cable, release
// arc, swing trace, latch rim and chain readout bodies in one factory, spread
// into the vfx object. Bodies are the former vfx.js / updates / handlers
// implementations verbatim (this. for the old vfx parameter); buffers stay on
// the host (this._tetherCable etc.), subscriptions stay in the shell's init,
// and _disposeLinePresentation runs once from destroy().
import * as THREE from 'three';
import { applyBolusCableProfile, bolusCableStyle } from '../bolusCable.js';
import { registerDynamicBufferOwner } from '../dynamicBufferRanges.js';
import { applyLineClassCableProfile, drawnWorldHeight, readLineVisualProfile, readRopeBuild } from '../lineVisualProfile.js';
import { createMasslineCenterline, writeMasslineCenterline } from '../masslineCableSurface.js';
import { CHAIN_READOUT_WINDOW_S, createMasslineChainReadout, createMasslineChainReadoutGeometry, masslineChainBindMarker, masslineChainBindWreckEntity, masslineChainNoteAftermath, masslineChainNoteContact, resetMasslineChainReadout, resolveMasslineChainReadoutPlan, writeMasslineChainReadoutGeometry } from '../masslineChainReadout.js';
import { MASSLINE_CABLE_AMBER, MASSLINE_CABLE_BLUE, resolveMasslineCableProfile, resolveMasslineOverloadMix, resolveMasslineWhipGlow, resolveTetherCableView, tetherEndpointIsStale } from '../masslinePresentation.js';
import { createMasslineReleaseArcPlan, resolveMasslineReleaseArcPlan } from '../masslineReleaseArc.js';
import { MasslineReleaseMatter } from './masslineReleaseMatter.js';
import { createMasslineRopeMaterial, createMasslineRopeSurface, writeMasslineRope } from '../masslineRope.js';
import { MASSLINE_SWING_TRACE_CAPACITY, MASSLINE_SWING_TRACE_REACH_RAD, createMasslineSwingTrace, createMasslineSwingTraceGeometry, createSwingHaul, followSwing, pushMasslineSwingSample, resetMasslineSwingTrace, swingOrbitSpeed, swingTraceLife, swingTraceWidth, writeMasslineSwingTraceGeometry } from '../masslineSwingTrace.js';
import { readPresentedPose } from '../presentedFrameRecord.js';
import { tableVfxDrawWuFromState } from '../tabletopPolicy.js';
import { pointerAsleep } from '../targetReticle.js';
import { EVENT_LIGHT_GAIN } from '../vfxColorLightDirector.js';
import { worldSizeForPixels } from '../weapons/index.js';
import { addShieldContact } from '../weapons/shieldContacts.js';
import { commitLineStrip, masslineReleaseFlashReduced, resolveMasslineAccessibilityPolicy, writeTetherVisualEndpoints } from './handlers/shared.js';
import { resolveLatchShieldBite, resolveLineShieldSustain } from './lineShieldBite.js';
import { representativeActorForId, structuralActorIsSuperseded } from '../representativeCombatActors.js';
import { presentFling } from './shipTrickVfx.js';
import { motionReducedFromSettings, resolveVfxAccessibilityProfile } from '../vfxAccessibility.js';
import { localizeCueStrip } from './updates/ropeUpdates.js';
import { createCueStrip } from './updates/worldUpdates.js';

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

export function createLinePresentationMethods({
  clearMasslineReleaseTarget, disposeVfxRoot, invokeVfxDisposer, releaseVfxDynamicBufferOwner,
}) {
  return {
    _onRopeLaunch(p) {
        if (!(p?.launchDv > 0) || !this._leanEffects) return;
        const trick = this._trickView('Fling');
        if (trick) return presentFling(this, trick, trick.ship, p.velocity?.x, p.velocity?.z, p.launchDv);
        const policy = resolveMasslineAccessibilityPolicy(this.state.settings);
        if (!policy.animateMotion) return;
        const ship = this._ent(this.state.playerId);
        const vx = p.velocity?.x, vz = p.velocity?.z;
        const speed = Math.hypot(vx, vz);
        if (!ship?.alive || !ship.pos || !Number.isFinite(speed) || speed <= 0) return;
        const stern = this._wakeTrailSocketWorldPose(ship);
        const back = (ship.radius || 4) * 0.85;
        const x = stern?.x ?? ship.pos.x - Math.cos(ship.rot || 0) * back;
        const z = stern?.z ?? ship.pos.z - Math.sin(ship.rot || 0) * back;
        const dx = vx / speed, dz = vz / speed;
        const length = Math.min(62, 18 + p.launchDv * 0.4);
        this._spawnProjectileTrailStreak(x - dx * length * 0.5, stern?.y ?? 0.4, z - dz * length * 0.5,
          p.razor ? 0.45 : 0.30, Math.max(2, back * 0.7), length, policy.opacityScale, '#cbfaff',
          dx * (speed + p.launchDv), dz * (speed + p.launchDv), dx, dz, 1);
      },

    _initTetherCable() {
        if (!this._scene) return;
        const core = createMasslineRopeSurface();
        const mesh = new THREE.Mesh(core.geometry, createMasslineRopeMaterial());
        mesh.name = mesh.material.name;
        mesh.frustumCulled = false;
        mesh.renderOrder = 10;
        mesh.visible = false;
        this._scene.add(mesh);
        // Binding 0 = position, 1 = aAlong, the order the surface commits in. Only the live prefix uploads.
        core.dynamicBufferOwner = registerDynamicBufferOwner(this._scene, {
          id: 'vfx-tether-core',
          mesh,
          attributes: [
            { name: 'position', attribute: core.geometry.attributes.position },
            { name: 'aAlong', attribute: core.geometry.attributes.aAlong },
          ],
        });

        this._tetherCable = {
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
        this._tetherColorCool = new THREE.Color(MASSLINE_CABLE_BLUE);
        this._tetherColorHot = new THREE.Color(MASSLINE_CABLE_AMBER);
        this._tetherColorWhite = new THREE.Color('#e6fdff');
      },

    _updateTetherCable(dt) {
        const cable = this._tetherCable;
        if (!cable) return;
        const committed = this.state.render?.combatLine;
        const playerTether = this.state.player && this.state.player.tether;
        const remoteTether = this.state.player && this.state.player.remoteMassline;
        // The shared resolver distinguishes a late first packet from an explicit cut.
        const view = resolveTetherCableView(playerTether, remoteTether, committed, cable.view);
        const { remote, committed: committedLine } = view;
        const tether = view.tether;
        const player = (this.helpers && this.helpers.player ? this.helpers.player() : this._ent(this.state.playerId))
          || (committedLine && !remote ? tether?.source : null);
        const source = committedLine ? committedLineEntity(this.state, tether.source)
          : remote ? this._ent(tether.sourceId) : player;
        const joint = !committedLine && tether?.active && this.state.combat?.attachments?.byId?.[tether.attachmentId];
        const active = !!(tether?.active && (committedLine || player?.alive) && source?.alive
          && (!joint || (joint.state === 'active' && joint.ownerId === source.id && joint.targetId === tether.targetId
            && (joint.ownerGeneration == null || joint.ownerGeneration === source.occupantGeneration))));
        const target = active ? (committedLine ? committedLineEntity(this.state, tether.target)
          : exactLineEntity(this, tether.targetId, joint?.targetGeneration ?? tether.targetGeneration)) : null;
        const live = !!(active && target?.alive);
        const sourceId = live ? source.id : null;
        const targetId = live ? target.id : null;
        const sourceGeneration = live ? source.occupantGeneration ?? null : null;
        const targetGeneration = live ? target.occupantGeneration ?? null : null;
        const attachmentId = live && tether.attachmentId != null ? tether.attachmentId : null;
        const epoch = tether?.worldEpoch ?? this.state.render?.admissionRunGeneration ?? null;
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
        const sourceEnt = live ? source : exactLineEntity(this, cable.lastSourceId, cable.lastSourceGeneration);
        const anchorEnt = live ? target : exactLineEntity(this, cable.lastTargetId, cable.lastTargetGeneration);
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
          ? bolusCableStyle(this.state) : null;

        // Keep the ribbon, swivel and hitch on the same presented poses across origin jumps.
        const endpoints = cable.endpointScratch;
        if (!writeTetherVisualEndpoints(sourceEnt, anchorEnt, cable.lastRemote, endpoints,
          this._renderInterpolationAlpha(), this.state, cable)) {
          cable.mesh.visible = false;
          return;
        }
        const axG = endpoints.ax;
        const azG = endpoints.az;
        const bxG = endpoints.bx;
        const bzG = endpoints.bz;
        const chord = endpoints.chord;
        const aLocal = this._toLocalXZ(axG, azG, this._spawnLocalXZ);
        const ax = aLocal.x, az = aLocal.z;
        const bLocal = this._toLocalXZ(bxG, bzG, this._entityLocalXZ);
        const bx = bLocal.x, bz = bLocal.z;
        const dx = bx - ax, dz = bz - az;
        const masslineA11y = resolveMasslineAccessibilityPolicy(this.state && this.state.settings);
        const px = -dz / chord, pz = dx / chord;   // chord perpendicular
        // Keep the last load colour through the release fade.
        if (live) {
          const attachment = this.state.combat?.attachments?.byId?.[attachmentId];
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
        if (live && !remote) this._lineHardware?.followLine(cable.sourcePose.rot, dx, dz, l);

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

        const lineVisual = readLineVisualProfile(this.state, this._lineVisualScratch ||= {});
        // That pixel floor is measured from the pilot's own tether. A bridle or a snare has none, so
        // measure it from the drawn ends, or the line thins to a one-pixel thread.
        const eyeAt = this.state.render?.camera?.position;
        if (eyeAt && !(lineVisual.worldPerPixel > 0)) {
          lineVisual.worldPerPixel = worldSizeForPixels(
            Math.hypot(eyeAt.x - (ax + bx) / 2, eyeAt.y - (endpoints.ay + endpoints.by) / 2, eyeAt.z - (az + bz) / 2), 1,
            this.state.render.camera.fov || 50, drawnWorldHeight(this.state.render));
        }
        const reelTarget = tether && tether.reeling ? Math.max(0, Math.min(1, tether.reelStrength || 0)) : 0;
        cable.reelGlow += (reelTarget - cable.reelGlow) * (1 - Math.exp(-(reelTarget > cable.reelGlow ? 11 : 6) * step));
        // A throw on solution brightens the line. Only the load can change its hue.
        const windowSol = this.state && this.state.massline2 && this.state.massline2.throw
          && this.state.massline2.throw.solution;
        const windowTarget = windowSol && windowSol.valid && windowSol.onSolution
          && !windowSol.decisionStale && !windowSol.degraded ? 1 : 0;
        cable.windowGlow += (windowTarget - cable.windowGlow)
          * (1 - Math.exp(-(windowTarget > cable.windowGlow ? 18 : 8) * step));

        // Reserve red for the enemy. At the limit a hot white wire shows
        // through the amber jacket, even if travelling light is disabled.
        this._ctmp.lerpColors(this._tetherColorCool, this._tetherColorHot, cable.overloadMix);
        const uniforms = cable.mesh.material.uniforms;
        uniforms.uRopeColor.value[0].copy(this._ctmp);
        uniforms.uRopeCore.value[0].copy(this._ctmp).lerp(this._tetherColorWhite, 0.5 + 0.3 * l + 0.12 * cable.overloadMix);
        // Let stored energy show before release, even when bloom spill is off.
        const stored = resolveMasslineWhipGlow(tether);
        uniforms.uRopeLight.value[0] = (0.62 + 0.16 * l + 0.2 * cable.windowGlow + 0.14 * cable.reelGlow
          + 0.2 * stored) * this._bloomRadianceScale() * masslineA11y.radianceScale;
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
        const overhead = 1 - (this.state.camera?.viewMix || 0);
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
        rope.plain = pointerAsleep(this.state);
        if (live) readRopeBuild(rope.plain || remote || bolusStyle ? null : this.state, phase, rope);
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
        writeMasslineRope(cable.core, cable.centerline, rope, this.state.render?.camera?.matrixWorld?.elements);
        if (live) {
          // Short leases on the existing scene light pool. Lift both lights
          // clear of the fittings so the adjacent hull plates catch the colour.
          const power = (36 + 74 * l) * masslineA11y.radianceScale / EVENT_LIGHT_GAIN;
          this._sustainEffect('rope-collar', ax, endpoints.ay + 5, az, this._ctmp, power, 15, 0.74, sourceId);
          this._sustainEffect('rope-hook', bx, endpoints.by + 5, bz, this._ctmp, power, 15, 0.74, targetId);
        }
        cable.mesh.visible = true;

        // Matter leaving the line is the plainest sign that it is at its limit, so it only comes off a
        // fraying one. Rate-accumulated, from the middle of the span. Spawn takes galactic-global XZ.
        if (fray > 0 && masslineA11y.pulseScale > 0) {
          cable.sparkAcc = Math.min(8, cable.sparkAcc + fray * 60 * (this._burst || 1) * dt);
          const shedCount = Math.floor(cable.sparkAcc);
          cable.sparkAcc -= shedCount;
          for (let k = 0; k < shedCount; k++) {
            const frac = 0.2 + Math.random() * 0.6;
            this._c0.set('#ffffff'); this._c1.copy(this._tetherColorHot);
            const side = Math.random() < 0.5 ? -1 : 1;
            const eject = (10 + Math.random() * 26) * (0.5 + fray * 0.5) * side;
            const line = cable.centerline, k = Math.round(line.segments * frac);
            this._spawnParticle(bxG + line.x[k] - bx, bzG + line.z[k] - bz, px * eject, pz * eject,
              0.2 + Math.random() * 0.35, 1.0 + fray * 0.8, 0.0, this._c0, this._c1, 2.2,
              line.ay + line.along[k] * line.dy, (frac - 0.5) * eject);
          }
        } else cable.sparkAcc = 0;
      },

    _tetherCableActive() {
      const cable = this._tetherCable;
      if (!cable) return false;
      if (cable.fade > 0.001) return true;
      const view = resolveTetherCableView(
        this.state.player && this.state.player.tether,
        this.state.player && this.state.player.remoteMassline,
        this.state.render?.combatLine,
        cable.view,
      );
      return !!(view.tether && view.tether.active);
    },

    _initMasslineReleaseArc() {
        if (!this._scene) return;
        const matter = new MasslineReleaseMatter(this._scene,
          (x, z, out) => this._toLocalXZ(x, z, out), 'SF_MasslineReceiverLoad');
        this._masslineReleaseArc = {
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
      },

    _resetMasslineReleaseArc() {
      this._resetMasslineReleaseToken();
      const arc = this._masslineReleaseArc;
      if (!arc) return;
      arc.fade = 0;
      arc.ratingAge = Infinity;
      arc.ratingLife = 0;
      arc.ratingTargetId = null;
      arc.ratingClassification = null;
      arc.ratingScore = 0;
      clearMasslineReleaseTarget(arc.postTarget);
      arc.matter.clear();
      // Pin the drained state on the mesh itself, not only inside the batch: a save/sector boundary
      // must never leave a visible echo behind. The draw path re-arms both fields on the next live
      // release — batch.end() sets visible = count > 0 and commitDynamicBufferOwner writes
      // mesh.count — so this cannot stick the arc hidden. geometry.drawRange is deliberately NOT
      // touched: nothing re-arms it, and a zero drawRange would silence this instanced surface
      // permanently.
      arc.mesh.visible = false;
      arc.mesh.count = 0;
    },

    _resetMasslineReleaseToken() {
      const token = this._masslineReleaseToken;
      if (!token) return;
      token.active = false;
      token.targetId = null;
      token.sourceId = null;
      token.tick = null;
    },

    _masslineReleaseArcActive() {
      const arc = this._masslineReleaseArc;
      if (!arc) return false;
      if (arc.fade > 0.001 || arc.ratingAge < arc.ratingLife) return true;
      const tether = this.state.player && this.state.player.tether;
      const throwState = this.state.massline2 && this.state.massline2.throw;
      return !!(tether && tether.active
        && throwState && throwState.armed
        && throwState.releaseTarget
        && throwState.solution && throwState.solution.valid === true);
    },

    _updateMasslineReleaseArc(dt) {
        const arc = this._masslineReleaseArc;
        if (!arc) return false;
        arc.ratingAge += dt;
        const state = this.state;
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
          input.liveTarget = liveId != null ? this._ent(liveId) : null;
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
        return arc.matter.receiver(plan, input.liveTarget, this._t, arc.fade);
      },

    _initMasslineSwingTrace() {
        if (!this._scene) return;
        const trace = createMasslineSwingTrace(MASSLINE_SWING_TRACE_CAPACITY);
        const scratch = createMasslineSwingTraceGeometry();
        this._masslineSwingTrace = {
          ...createCueStrip(this._scene, 'massline-swing-trace', scratch, 7, { gain: 1.25, staged: true }),
          trace, haul: createSwingHaul(), samplePos: { x: 0, y: 0, z: 0, rot: 0 },
          look: { nowS: 0, lifeS: 1, eye: null, reachRad: MASSLINE_SWING_TRACE_REACH_RAD, fade: 0, y: 1.35, width: 6, brightness: 0.3 },
        };
        this._swingTraceQuietIdle = false;
      },

    _updateMasslineLatchRim() {
        const state = this.state;
        const playerTether = state && state.player && state.player.tether;
        const remoteTether = state && state.player && state.player.remoteMassline;
        const remote = !!(remoteTether && remoteTether.active
          && remoteTether.sourceId != null && remoteTether.targetId != null);
        const tether = remote ? remoteTether : playerTether;
        const target = tether && tether.active && tether.targetId != null ? this._ent(tether.targetId) : null;
        const load = target ? (tether && Number.isFinite(tether.load) ? tether.load : 0) : 0;
        const whip = target ? resolveMasslineWhipGlow(tether) : 0;
        // Sustained strain bite (inf-line-shield-bite): a loaded line holding a shielded hull
        // re-asserts its contact on the shell's own wire, so the lattice visibly carries the load
        // between hull hits instead of the bite dying a quarter-second after the latch.
        const shieldUp = !!(target && Number.isFinite(target.shield) && target.shield > 0);
        if (shieldUp) {
          const source = remote ? this._ent(tether.sourceId) : (this.helpers && this.helpers.player ? this.helpers.player() : this._ent(state && state.playerId));
          if (source && source.pos) {
            const sustain = resolveLineShieldSustain(
              this._causeNow(), this._lineShieldBiteAt, load, whip, shieldUp, this._isReduced(),
              this._lineShieldSustainScratch || (this._lineShieldSustainScratch = {}),
            );
            if (sustain.bite) {
              const bite = resolveLatchShieldBite(target, source.pos.x, source.pos.z,
                this._lineShieldBiteScratch ||= {}, sustain.strength, source.pos.y);
              if (bite.live) {
                bite.refresh = sustain.refresh;
                addShieldContact(target.id, bite.dirX, bite.dirY, bite.dirZ, bite.strength, bite);
                this._lineShieldBiteAt = this._causeNow();
              }
            }
          }
        }
        return false;
      },

    _resetMasslineSwingTrace() {
      const st = this._masslineSwingTrace;
      if (!st) return;
      resetMasslineSwingTrace(st.trace);
      st.mesh.visible = false;
      st.mesh.material.opacity = 0;
      commitLineStrip(st, 0);
      this._swingTraceQuietIdle = false;
    },

    _swingTraceQuietMaybeAwake() {
      const player = this.state && this.state.player;
      if (!player) return false;
      const pt = player.tether;
      if (pt && pt.active && pt.targetId != null) return true;
      const rt = player.remoteMassline;
      if (rt && rt.active && rt.sourceId != null && rt.targetId != null) return true;
      return false;
    },

    _updateMasslineSwingTrace(dt) {
        const st = this._masslineSwingTrace;
        if (!st) return false;
        // Quiet settled flight: swing-trace still paid tether resolve + a11y +
        // writeMasslineSwingTraceGeometry every tick with no live latch and empty
        // fade/count. Latch after first empty publish; cheap tether.active wake.
        // Soft-GPU fps not claimed.
        if (this._swingTraceQuietIdle) {
          if (!this._swingTraceQuietMaybeAwake()) return false;
          this._swingTraceQuietIdle = false;
        }
        const trace = st.trace;
        const state = this.state;
        const playerTether = state && state.player && state.player.tether;
        const remoteTether = state && state.player && state.player.remoteMassline;
        const remote = !!(remoteTether && remoteTether.active
          && remoteTether.sourceId != null && remoteTether.targetId != null);
        const tether = remote ? remoteTether : playerTether;
        const live = !!(tether && tether.active && tether.targetId != null);
        const target = live ? this._ent(tether.targetId) : null;
        const source = live
          ? (remote ? this._ent(tether.sourceId) : (this.helpers && this.helpers.player
            ? this.helpers.player() : this._ent(state.playerId)))
          : null;

        if (live && target && target.alive !== false && source && target.pos && target.vel) {
          if (trace.targetId !== target.id || trace.generation !== target.occupantGeneration) {
            resetMasslineSwingTrace(trace);
            trace.targetId = target.id;
            trace.generation = target.occupantGeneration;
          }
          const pos = readPresentedPose(target, state, st.samplePos);
          followSwing(trace, dt, st.haul, target.id, swingOrbitSpeed(source, target));
          pushMasslineSwingSample(trace, pos.x, pos.z, this._t, trace.heat, trace.strength,
            target.vel.x, target.vel.z, pos.y, target.vel.y);
          st.look.width = swingTraceWidth(Number(target.radius) || 8, trace.heat);
          trace.fade = Math.min(1, trace.fade + dt * 8);
        } else {
          // Let go, and the arc runs on into the throw while it dissolves: the ribbon shows the release.
          trace.fade = Math.max(0, trace.fade - dt * 2);
          const flung = trace.fade > 0 && trace.count > 0 ? this._ent(trace.targetId) : null;
          if (flung && flung.alive !== false && flung.pos && flung.occupantGeneration === trace.generation) {
            const pos = readPresentedPose(flung, state, st.samplePos);
            pushMasslineSwingSample(trace, pos.x, pos.z, this._t, trace.heat, trace.strength,
              flung.vel?.x, flung.vel?.z, pos.y, flung.vel?.y);
          }
          if (trace.fade <= 0 && trace.count > 0) resetMasslineSwingTrace(trace);
        }

        const accessibility = resolveVfxAccessibilityProfile(state && state.settings);
        const { look } = st;
        // Longer with weight; speed lengthens it by itself, and half a turn is always the end of it.
        const calm = this._isReduced() ? 0.5 : 1;
        look.nowS = this._t;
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
          if (!(trace.fade > 0) && !(trace.count > 0) && !this._swingTraceQuietMaybeAwake()) {
            this._swingTraceQuietIdle = true;
          }
          return false;
        }
        this._swingTraceQuietIdle = false;
        localizeCueStrip(this, geometry);
        commitLineStrip(st, geometry.indexCount);
        st.mesh.material.opacity = Math.min(0.8, trace.fade * 0.8);
        st.mesh.visible = true;
        return true;
      },

    _initMasslineChainReadout() {
        if (!this._scene || this._masslineChainReadout) return;
        const record = createMasslineChainReadout();
        const scratch = createMasslineChainReadoutGeometry(record.capacity);
        this._masslineChainReadout = {
          ...createCueStrip(this._scene, 'massline-chain-readout', scratch, 7, { gain: 1, opacity: 0.85, staged: true }),
          record,
          plan: {
            visible: false, phase: 'idle', fade: 0, markerWu: 0, segWidthWu: 0, y: 0,
            nodeCount: 0, resolved: false, hasAftermath: false,
            wreckEntityId: null, aftermathX: NaN, aftermathY: NaN, aftermathZ: NaN,
          },
          wreckPos: { x: 0, y: 0, z: 0, rot: 0 },
        };
      },

    _resetMasslineChainReadout() {
      const chain = this._masslineChainReadout;
      if (!chain) return;
      resetMasslineChainReadout(chain.record);
      chain.mesh.visible = false;
      commitLineStrip(chain, 0);
    },

    _updateMasslineChainReadout(dt) {
        const chain = this._masslineChainReadout;
        if (!chain) return false;
        const record = chain.record;
        if (!record.active && !chain.mesh.visible) return false;

        const state = this.state;
        // The aftermath marker rides the resolved wreck entity — the usable body the
        // aftermath system bound to the kill — never a stale pin at a prior position.
        let wreckPos = null;
        if (record.wreckEntityId != null) {
          const wreck = this._ent(record.wreckEntityId);
          if (wreck?.alive !== false && wreck?.pos && masslineChainBindWreckEntity(record, wreck)) {
            wreckPos = readPresentedPose(wreck, state, chain.wreckPos);
          }
        }
        const drawWu = this._tableVfxDrawWu || tableVfxDrawWuFromState(state);
        // Zoom compensation sizes the glyph only — node origins stay on their captured
        // world points at every camera scale.
        const markerWu = Math.min(9, Math.max(1.4, drawWu * 0.011));
        const accessibility = resolveVfxAccessibilityProfile(state && state.settings);

        const plan = resolveMasslineChainReadoutPlan(record, {
          nowS: this._t,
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
        localizeCueStrip(this, geometry);
        commitLineStrip(chain, geometry.indexCount);
        chain.mesh.visible = true;
        return true;
      },

    _liveChainContact(record, generation) {
      const wake = this._apexFlare;
      if (!wake?.active || wake.chain !== record || record.phase !== 'flying'
        || record.nodeCount !== 1 || wake.targetId !== record.thrownId
        || this._t - record.lastEventS > CHAIN_READOUT_WINDOW_S
        || wake.releaseState !== this.state || this._t < wake.slot.born) return false;
      const body = this._ent(record.thrownId);
      return !!body && body === wake.body && body.id === wake.targetId && body.alive !== false
        && body.occupantGeneration === wake.generation
        && (generation == null || generation === wake.generation)
        && Number.isFinite(body.pos?.x) && Number.isFinite(body.pos?.z)
        && (!wake.carry || (body.carry === wake.carry && this.state.tick < wake.carry.expiresTick));
    },

    _onChainContactPayload(p, victimIdField) {
        const chain = this._masslineChainReadout;
        const record = chain && chain.record;
        if (!record || !record.active || record.phase === 'resolved' || !p) return false;
        if (record.thrownId == null || p.targetId !== record.thrownId
          || !this._liveChainContact(record, p.targetGeneration)) return false;
        const pos = p.pos;
        if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return false;
        // The accepted contact point anchors the node; the record's incoming approach
        // (unit vector, else normalized relative velocity) orients its tick.
        const approach = p.approach;
        let dirX = 0;
        let dirZ = 0;
        if (approach && Number.isFinite(approach.x) && Number.isFinite(approach.z)) {
          dirX = approach.x;
          dirZ = approach.z;
        } else {
          const vel = p.vel;
          const speed = vel && Math.hypot(Number(vel.x), Number(vel.z));
          if (speed > 1e-6) { dirX = vel.x / speed; dirZ = vel.z / speed; }
        }
        return masslineChainNoteContact(record, {
          victimId: p[victimIdField],
          x: pos.x, y: pos.y ?? this._apexFlare.body.pos.y, z: pos.z,
          dirX, dirZ,
          nowS: this._t,
        }) >= 0;
      },

    _onChainPhysicsImpact(p) {
        const chain = this._masslineChainReadout;
        const record = chain && chain.record;
        if (!record || !record.active || record.phase === 'resolved' || !p) return false;
        if (record.thrownId == null) return false;
        const pos = p.pos;
        if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return false;
        let victimId = null;
        if (p.aId === record.thrownId) victimId = p.bId;
        else if (p.bId === record.thrownId) victimId = p.aId;
        else return false;
        if (!this._liveChainContact(record, p.aId === record.thrownId ? p.aGeneration : p.bGeneration)) return false;
        const n = p.normal;
        return masslineChainNoteContact(record, {
          victimId,
          x: pos.x, y: pos.y ?? this._apexFlare.body.pos.y, z: pos.z, dirY: n?.y,
          dirX: n && Number.isFinite(n.x) ? n.x : 0,
          dirZ: n && Number.isFinite(n.z) ? n.z : 0,
          nowS: this._t,
        }) >= 0;
      },

    _onChainEntityKilled(p) {
        const chain = this._masslineChainReadout;
        const record = chain && chain.record;
        if (!record || !record.active || record.phase === 'resolved' || !p) return false;
        // The thrown body dying unresolved ends the ancestry without an aftermath node.
        if (p.id === record.thrownId) {
          record.phase = 'resolved';
          record.resolvedS = this._t;
          return true;
        }
        const pos = p.pos;
        if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return false;
        return masslineChainNoteAftermath(record, {
          victimId: p.id,
          x: pos.x, y: pos.y ?? this._ent(p.id)?.pos?.y, z: pos.z,
          nowS: this._t,
        });
      },

    _onChainWreckRecorded(marker) {
        const chain = this._masslineChainReadout;
        const record = chain && chain.record;
        if (!record || !marker) return false;
        return masslineChainBindMarker(record, marker.markerId, marker.victimId);
      },

    _onChainEntitySpawned(p) {
        const chain = this._masslineChainReadout;
        const record = chain && chain.record;
        if (!record || !record.active || record.aftermathMarkerId == null) return false;
        const entity = p && (p.entity || (p.id != null ? this._ent(p.id) : null));
        return masslineChainBindWreckEntity(record, entity);
      },

    _masslineAttachmentActive() {
      const player = this.state.entities && this.state.entities.get(this.state.playerId);
      if (!player || !player.alive) return false;
      const attachments = this.state.combat
        && this.state.combat.attachments
        && this.state.combat.attachments.byId;
      if (!attachments) return false;
      for (const key in attachments) {
        const a = attachments[key];
        if (!a || a.state !== 'active') continue;
        if (a.ownerId === player.id && this._tetherCable) continue;
        if (a.ownerId !== player.id && a.targetId !== player.id) continue;
        const otherId = a.ownerId === player.id ? a.targetId : a.ownerId;
        const other = this.state.entities.get(otherId);
        if (other && other.alive) return true;
      }
      return false;
    },

    _disposeLinePresentation(disposeState) {
      releaseVfxDynamicBufferOwner(this._tetherCable?.core?.dynamicBufferOwner);
      releaseVfxDynamicBufferOwner(this._masslineSwingTrace && this._masslineSwingTrace.dynamicBufferOwner);
      releaseVfxDynamicBufferOwner(this._masslineChainReadout && this._masslineChainReadout.dynamicBufferOwner);
      disposeVfxRoot(this._tetherCable?.mesh, disposeState);
      invokeVfxDisposer(this._masslineReleaseArc?.matter, 'Massline receiver load');
      disposeVfxRoot(this._masslineSwingTrace && this._masslineSwingTrace.mesh, disposeState);
      disposeVfxRoot(this._masslineChainReadout && this._masslineChainReadout.mesh, disposeState);
    },
  };
}
