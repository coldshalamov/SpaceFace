// Rope cable + Massline line presentation (FX-23-LINE): the tether cable, swing trace, latch rim and chain readout bodies in one factory, spread
// into the vfx object. Bodies are the former vfx.js / updates / handlers
// implementations verbatim (this. for the old vfx parameter); buffers stay on
// the host (this._tetherCable etc.), subscriptions stay in the shell's init,
// and _disposeLinePresentation runs once from destroy().
import * as THREE from 'three';
import { CRUCIBLE_RUPTURE, firePotClearance, firePotDamage, isFirePot } from '../../data/redBarrel.js';
import { applyBolusCableProfile, bolusCableStyle } from '../bolusCable.js';
import { registerDynamicBufferOwner } from '../dynamicBufferRanges.js';
import { applyLineClassCableProfile, drawnWorldHeight, readLineVisualProfile, readRopeBuild } from '../lineVisualProfile.js';
import { createMasslineCenterline, writeMasslineCenterline } from '../masslineCableSurface.js';
import { CHAIN_READOUT_WINDOW_S, createMasslineChainReadout, createMasslineChainReadoutGeometry, masslineChainBindMarker, masslineChainBindWreckEntity, masslineChainNoteAftermath, masslineChainNoteContact, resetMasslineChainReadout, resolveMasslineChainReadoutPlan, writeMasslineChainReadoutGeometry } from '../masslineChainReadout.js';
import { MASSLINE_CABLE_BLUE, MASSLINE_CABLE_RED, resolveMasslineCableProfile, resolveMasslineOverloadMix, resolveMasslineStress, resolveMasslineWhipGlow, resolveTetherCableView } from '../masslinePresentation.js';
import { createMasslineRopeMaterial, createMasslineRopeSurface, writeMasslineRope } from '../masslineRope.js';
import { MASSLINE_SWING_TRACE_CAPACITY, MASSLINE_SWING_TRACE_REACH_RAD, createMasslineSwingTrace, createMasslineSwingTraceGeometry, createSwingHaul, followSwing, pushMasslineSwingSample, resetMasslineSwingTrace, swingOrbitSpeed, swingTraceLife, swingTraceWidth, writeMasslineSwingTraceGeometry } from '../masslineSwingTrace.js';
import { readPresentedPose } from '../presentedFrameRecord.js';
import { tableVfxDrawWuFromState } from '../tabletopPolicy.js';
import { pointerAsleep } from '../targetReticle.js';
import { EVENT_LIGHT_GAIN } from '../vfxColorLightDirector.js';
import { worldSizeForPixels } from '../weapons/index.js';
import { addShieldContact } from '../weapons/shieldContacts.js';
import { commitLineStrip, offsetInHullSpace, resolveMasslineAccessibilityPolicy, writeTetherMouth, writeTetherVisualEndpoints } from './handlers/shared.js';
import { resolveLatchShieldBite, resolveLineShieldSustain } from './lineShieldBite.js';
import { lineIsFresh, linePull, lineSlack } from '../../runtime/combatLineFrames.js';
import { representativeActorForId, structuralActorIsSuperseded } from '../representativeCombatActors.js';
import { presentFling, presentSling } from './shipTrickVfx.js';
import { motionReducedFromSettings, resolveVfxAccessibilityProfile } from '../vfxAccessibility.js';
import { localizeCueStrip } from './updates/ropeUpdates.js';
import { createCueStrip } from './updates/worldUpdates.js';

const ROPE_NICK_S = 0.7;
// Drawing only. The catch is live, and let go, on the step F is pressed.
const ROPE_THROW_S = 0.1;    // the hook flies out to a body it already holds
const ROPE_HOME_S = 0.175;   // the cut tail is wound back in
const ROPE_WINCH_S = 0.21;   // the release flash still burns at the winch this long after a cut
const ROPE_RUN_SPANS = 14;
const ROPE_COLOR_TAU_S = 0.06;   // two of these in a row: a colour change is nine tenths done in .23 s

/** The far end has let go: wind in what is drawn. A bridle has no winch, and an undrawn line no tail. */
export function sendRopeHome(cable) {
  if (cable.lastRemote || !cable.mesh?.visible) return;
  cable.homeAge = 0;
  cable.homeOut = cable.out;
  Object.assign(cable.far, cable.tip);
}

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
  disposeVfxRoot, releaseVfxDynamicBufferOwner,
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

    /** Shift and F together: the ship and what it threw each burn away from where the line parted. */
    _onSling(p) {
        const view = p?.shipId === this.state.playerId ? this._trickView() : null;
        if (!view) return;
        const load = p.loadDv > 0 ? this._ent(p.targetId) : null;
        presentSling(this, view, p, load?.alive !== false && load?.pos ? load : null);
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
          running: createMasslineCenterline(),   // what is drawn while an end is in flight
          overloadMix: 0,     // how near it is to parting: frays, sheds and warns
          stress: 0,          // how red it is
          stressLead: 0,      // and is about to be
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
          lastEnter: null,
          view: {},
          sourcePose: { misses: 3 },
          targetPose: { misses: 3 },
          endpointScratch: {
            ax: 0, az: 0, bx: 0, bz: 0,
            dirX: 1, dirZ: 0, chord: 0, targetRadius: 4,
          },
          throwAge: Infinity, // seconds since the hook left the winch
          homeAge: Infinity,  // seconds since the far end let go
          awaitsCut: false,   // the line has gone, its receipt has not come yet
          tip: { x: 0, y: 0, z: 0 },  // the far end as last drawn, galactic
          far: { x: 0, y: 0, z: 0 },  // where a tail on its way home let go
          out: 0,             // rope off the winch drum, world units
          homeOut: 0,         // and how much of it a tail on its way home had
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
        this._tetherColorHot = new THREE.Color(MASSLINE_CABLE_RED);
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

        const wasLive = cable.wasActive;
        const masslineA11y = resolveMasslineAccessibilityPolicy(this.state && this.state.settings);
        if (live && (!wasLive || identityChanged)) {
          // A load that breaks leaves its wreck on the same Rope, which was thrown only once.
          const sameRope = wasLive && attachmentId != null && cable.lastAttachmentId === attachmentId
            && cable.lastEpoch === epoch && cable.lastRemote === remote;
          if (!sameRope) {
            const fresh = committedLine ? tether.fresh : lineIsFresh(this.state, joint);
            cable.throwAge = fresh && !remote && masslineA11y.animateMotion ? 0 : Infinity;
            cable.stress = cable.stressLead = 0;
            // Only a hook in flight runs line off the drum. A line restored from a save is already out.
            if (!remote) cable.out = cable.throwAge < ROPE_THROW_S ? 0 : tether.restLength || 0;
          }
          cable.homeAge = Infinity;
          cable.awaitsCut = false;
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
          cable.lastEnter = this.state.world?.enterSerial;
          cable.sourcePose.misses = cable.targetPose.misses = 3;
        }
        cable.wasActive = live;
        if (!live) {
          // The worker's committed cut can reach the picture before the receipt (partLine) does.
          if (wasLive) {
            cable.awaitsCut = true;
            sendRopeHome(cable);
          }
          this._bringRopeHome(cable, dt, masslineA11y);
          return;
        }
        const bolusStyle = !remote && target.data?.bolus?.role === 'uvula'
          ? bolusCableStyle(this.state) : null;

        // Keep the ribbon, swivel and hitch on the same presented poses across origin jumps.
        const endpoints = cable.endpointScratch;
        if (!writeTetherVisualEndpoints(source, target, remote, endpoints,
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
        const px = -dz / chord, pz = dx / chord;   // chord perpendicular
        const attachment = this.state.combat?.attachments?.byId?.[attachmentId];
        cable.overloadMix = resolveMasslineOverloadMix(tether, attachment, remote ? remoteTether : playerTether);
        const pull = committedLine ? tether.pull : linePull(source, joint, remote);
        // A line being paid out goes slack for a few steps at a time. Eased twice, that never flickers.
        const turn = 1 - Math.exp(-Math.max(0, dt || 0) / ROPE_COLOR_TAU_S);
        cable.stressLead += (resolveMasslineStress(pull, cable.overloadMix) - cable.stressLead) * turn;
        cable.stress += (cable.stressLead - cable.stress) * turn;

        const strain = Math.max(0, Math.min(1.5, tether.strain || 0));
        cable.strainSmooth += (strain - cable.strainSmooth) * Math.min(1, dt * 8);
        const loadRaw = Number.isFinite(tether.load)
          ? Math.max(0, Math.min(1, tether.load))
          : Math.min(1, strain);   // saves from before tether.load existed: degrade to the strain read
        cable.loadSmooth += (loadRaw - cable.loadSmooth) * Math.min(1, dt * 8);
        const l = Math.min(1, Math.max(cable.loadSmooth, cable.strainSmooth, cable.overloadMix));
        const phase = tether.phase;
        const taut = phase === 'loaded' || phase === 'overload' || cable.loadSmooth > 0.5;

        // Slack hangs in one arc: the depth a line with that much spare length takes between two ends.
        // The belly trails whichever way the two bodies are carrying it. No spare line, no arc.
        const slack = committedLine ? tether.slack : lineSlack(source, target, joint, tether.restLength);
        const endA = committedLine ? tether.source : source, endB = committedLine ? tether.target : target;
        const sideways = (((endA.vel?.x || 0) + (endB.vel?.x || 0)) * px
          + ((endA.vel?.z || 0) + (endB.vel?.z || 0)) * pz) / 2;
        if (Math.abs(sideways) > 4) cable.bowSide = sideways > 0 ? -1 : 1;
        const hang = (bolusStyle ? bolusStyle.sag
          : Math.min(chord * 0.16, 0.64 * Math.sqrt(slack * chord))) * cable.bowSide;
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
        if (l - cable.carried > 0.16 && cable.nickAge > ROPE_NICK_S) {
          cable.nickAge = 0;
          cable.carried = l;
        }
        const nickRun = cable.nickAge / ROPE_NICK_S;
        let nick = masslineA11y.animatePulse && nickRun < 1.15 ? 1 - Math.max(0, 1 - nickRun) ** 1.6 : -1;
        // The first pull runs out to the hook. Strain answers with an uneven
        // pair running back to the ship, accelerating as the line nears parting.
        // Use the existing highlight: never a second draw or a full-line flash.
        if (masslineA11y.animatePulse && cable.overloadMix > 0.35 && nickRun >= 1.29) {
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
        const reelTarget = tether.reeling ? Math.max(0, Math.min(1, tether.reelStrength || 0)) : 0;
        cable.reelGlow += (reelTarget - cable.reelGlow) * (1 - Math.exp(-(reelTarget > cable.reelGlow ? 11 : 6) * step));
        // A throw on solution brightens the line. Only the pull can change its hue.
        const windowSol = this.state && this.state.massline2 && this.state.massline2.throw
          && this.state.massline2.throw.solution;
        const windowTarget = windowSol && windowSol.valid && windowSol.onSolution
          && !windowSol.decisionStale && !windowSol.degraded ? 1 : 0;
        cable.windowGlow += (windowTarget - cable.windowGlow)
          * (1 - Math.exp(-(windowTarget > cable.windowGlow ? 18 : 8) * step));

        // Blue to red, jacket and heart alike: a white heart would wash a thin red line pink.
        // An enemy's line is barbed (masslineRope.js), so red is not what tells the two apart.
        this._ctmp.lerpColors(this._tetherColorCool, this._tetherColorHot, cable.stress);
        const uniforms = cable.mesh.material.uniforms;
        uniforms.uRopeColor.value[0].copy(this._ctmp);
        uniforms.uRopeCore.value[0].copy(this._ctmp).lerp(this._tetherColorWhite, (0.5 + 0.3 * l) * (1 - 0.85 * cable.stress));
        // Let stored energy show before release, even when bloom spill is off.
        const stored = resolveMasslineWhipGlow(tether);
        uniforms.uRopeLight.value[0] = (0.62 + 0.16 * l + 0.2 * cable.windowGlow + 0.14 * cable.reelGlow
          + 0.2 * stored) * this._bloomRadianceScale() * masslineA11y.radianceScale;
        uniforms.uRopeCover.value[0] = masslineA11y.opacityScale;
        uniforms.uRopePull.value[0] = l;
        uniforms.uRopeNick.value[0] = nick;
        // The committed endpoints and their flags come from the same tick.
        // A delayed structural mirror can still name the previous load.
        const heat = uniforms.uRopeHeat.value;
        if (!remote && (committedLine ? tether.crucible : isFirePot(target))) {
          const spare = committedLine ? firePotClearance(tether.source, tether.target) : firePotClearance(source, target);
          const split = spare < 0 ? 0 : Math.max(.045, spare / (spare + CRUCIBLE_RUPTURE.safeTow));
          const cracked = committedLine ? tether.cracked : firePotDamage(target) >= CRUCIBLE_RUPTURE.primeDamage;
          heat.set(split, cracked ? 1 : 0);
        } else heat.set(-1, 0);

        const profileInput = cable.profileInput;
        profileInput.load = l;
        profileInput.taut = taut;
        profileInput.bowMagnitude = Math.abs(cable.bow);
        const profile = resolveMasslineCableProfile(profileInput, cable.profile);
        applyBolusCableProfile(profile, bolusStyle);
        applyLineClassCableProfile(profile, lineVisual);

        const curve = cable.curveFrame;
        curve.ax = ax; curve.az = az;
        curve.ay = endpoints.ay; curve.by = endpoints.by;
        curve.dx = dx; curve.dz = dz;
        curve.px = px; curve.pz = pz;
        curve.segments = profile.segments;
        curve.slackBow = cable.bow;
        writeMasslineCenterline(cable.centerline, curve);
        uniforms.uRopeSpan.value[0] = Math.hypot(cable.centerline.length, cable.centerline.dy);
        cable.tip.x = bxG; cable.tip.y = endpoints.by; cable.tip.z = bzG;
        // The line and the grip on the load are whole from the first picture. Only the cord is still
        // paying out, loose behind the hook.
        let line = cable.centerline, out = 1;
        cable.throwAge += dt;
        if (cable.throwAge < ROPE_THROW_S) {
          out = Math.max(0.1, cable.throwAge / ROPE_THROW_S);
          Object.assign(cable.far, cable.tip);
          // The hook is the swarm's claw, and the cord is behind it all the way in. It dives first, so this
          // follows where it was drawn last, and both are home together.
          const claw = this._targetReticle?.swarm?.claw;
          if (!remote && claw?.on) {
            const left = 1 - out, { far } = cable;
            far.x += (claw.x + bxG - bx - far.x) * left; far.y += (claw.y - far.y) * left; far.z += (claw.z + bzG - bz - far.z) * left;
          }
          line = this._layRunningRope(cable, endpoints, cable.far, out, 0.07 * (1 - out));
        }
        const tipX = bx + cable.tip.x - bxG, tipZ = bz + cable.tip.z - bzG;
        if (!remote) {
          this._turnWinch(cable, (tether.restLength || 0) * out, masslineA11y);
          this._aimWinch(source, cable, bxG, endpoints.by, bzG, l);
        }

        const fray = Math.max(0, (cable.overloadMix - 0.35) / 0.65);
        const rope = cable.ropeFrame;
        rope.halfWidth = profile.coreHalfWidth;
        rope.load = l;
        rope.fray = fray;
        rope.plain = pointerAsleep(this.state);
        readRopeBuild(rope.plain || remote || bolusStyle ? null : this.state, phase, rope);
        if (masslineA11y.animateMotion) {
          rope.drift += step;
          // The shuttle takes up slack, then settles. Reeling still feeds the line.
          rope.travel += step * (.024 + .054 * (1 - l) + .12 * cable.reelGlow) * (rope.hummingbird ? 1.3 : 1);
        }
        // The first pull reaches the hook and sends a short mechanical reply.
        // No recurring pulse on a steady hold, and no extra draw or clock.
        rope.returnAt = masslineA11y.animateMotion && nickRun >= .85 && nickRun < 1.43
          ? 1 - (nickRun - .85) / .58 : -1;
        uniforms.uRopeFlow.value.set((rope.drift * 0.73 + rope.travel * 4) % 1,
          !rope.plain && masslineA11y.animatePulse ? Math.max(stored, cable.windowGlow, 0.55 * cable.reelGlow) : 0);
        writeMasslineRope(cable.core, line, rope, this.state.render?.camera?.matrixWorld?.elements);
        // Short leases on the existing scene light pool. Lift both lights
        // clear of the fittings so the adjacent hull plates catch the colour.
        const power = (36 + 74 * l) * masslineA11y.radianceScale / EVENT_LIGHT_GAIN;
        this._sustainEffect('rope-collar', ax, endpoints.ay + 5, az, this._ctmp, power, 15, 0.74, sourceId);
        this._sustainEffect('rope-hook', tipX, cable.tip.y + 5, tipZ, this._ctmp, power, 15, 0.74, targetId);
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

    /** The cord from the winch `reach` of the way to `far`, both galactic, bowed by `loose` of its length. */
    _layRunningRope(cable, ends, far, reach, loose) {
      const a = this._toLocalXZ(ends.ax, ends.az, this._spawnLocalXZ), frame = cable.curveFrame, tip = cable.tip;
      const dx = (far.x - ends.ax) * reach, dz = (far.z - ends.az) * reach, length = Math.hypot(dx, dz) || 1;
      tip.x = ends.ax + dx; tip.z = ends.az + dz;
      tip.y = ends.ay + (far.y - ends.ay) * reach;
      frame.ax = a.x; frame.ay = ends.ay; frame.az = a.z;
      frame.dx = dx; frame.by = tip.y; frame.dz = dz;
      frame.px = -dz / length; frame.pz = dx / length;
      frame.segments = ROPE_RUN_SPANS;
      frame.slackBow = length * loose * cable.bowSide;
      const line = writeMasslineCenterline(cable.running, frame);
      cable.mesh.material.uniforms.uRopeSpan.value[0] = Math.hypot(line.length, line.dy);
      return line;
    },

    /** Wind the cut tail in from where it was last drawn. The load may already be gone. */
    _bringRopeHome(cable, dt, masslineA11y) {
      cable.mesh.visible = false;
      if (!(cable.homeAge < ROPE_WINCH_S)) return;
      cable.homeAge += dt;
      const ship = exactLineEntity(this, cable.lastSourceId, cable.lastSourceGeneration);
      const ends = cable.endpointScratch;
      // Keep the winch end live for the release flash even while no tail is drawn.
      if (!ship || this.state.world?.enterSerial !== cable.lastEnter
        || !writeTetherMouth(ship, ends, this._renderInterpolationAlpha(), this.state, cable)) {
        cable.homeAge = Infinity;
        return;
      }
      const t = Math.min(1, cable.homeAge / ROPE_HOME_S), left = 1 - t ** 1.5;
      this._turnWinch(cable, cable.homeOut * left, masslineA11y);
      if (!left || !masslineA11y.animateMotion) return;
      // It leaves the hook slowly, whips over once, and is moving fastest as it goes in.
      const line = this._layRunningRope(cable, ends, cable.far, left, 0.16 * Math.sin(Math.PI * t));
      const uniforms = cable.mesh.material.uniforms, rope = cable.ropeFrame;
      uniforms.uRopeHeat.value.set(-1, 0);
      uniforms.uRopePull.value[0] = uniforms.uRopeFlow.value.y = 0;
      uniforms.uRopeNick.value[0] = rope.returnAt = -1;
      rope.load = rope.fray = 0;
      writeMasslineRope(cable.core, line, rope, this.state.render?.camera?.matrixWorld?.elements);
      cable.mesh.visible = true;
      this._aimWinch(ship, cable, cable.far.x, cable.far.y, cable.far.z, 0);
    },

    /** Turn the drum by the rope that has run off it, or been wound in, since the last picture. */
    _turnWinch(cable, out, masslineA11y) {
      const ran = out - cable.out;
      cable.out = out;
      if (ran && masslineA11y.animateMotion) this._lineHardware?.payLine(ran);
    },

    /** Turn the swivel to the catch, or to where the line let go, whatever the hull's bank and pitch. */
    _aimWinch(ship, cable, x, y, z, load) {
      if (!this._lineHardware) return;
      const pose = cable.sourcePose;
      const at = offsetInHullSpace(cable.aim ||= {}, ship, pose, x - pose.x, y - pose.y, z - pose.z);
      this._lineHardware.followLine(at.lx, at.lz, load);
    },

    _tetherCableActive() {
      const cable = this._tetherCable;
      if (!cable) return false;
      if (cable.wasActive || cable.homeAge < ROPE_WINCH_S) return true;
      const view = resolveTetherCableView(
        this.state.player && this.state.player.tether,
        this.state.player && this.state.player.remoteMassline,
        this.state.render?.combatLine,
        cable.view,
      );
      return !!(view.tether && view.tether.active);
    },

    _resetMasslineReleaseToken() {
      const token = this._masslineReleaseToken;
      if (!token) return;
      token.active = false;
      token.targetId = null;
      token.sourceId = null;
      token.tick = null;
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
      disposeVfxRoot(this._masslineSwingTrace && this._masslineSwingTrace.mesh, disposeState);
      disposeVfxRoot(this._masslineChainReadout && this._masslineChainReadout.mesh, disposeState);
    },
  };
}
