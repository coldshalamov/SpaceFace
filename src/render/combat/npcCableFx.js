import * as THREE from 'three';
import { bodyDrawn } from '../entityMeshVisibility.js';
import { presentedAlpha, readPresentedLinePose } from '../presentedFrameRecord.js';
import { projectHullSocket } from '../instanceLayer/poseOffsets.js';
import { globalShipMicroMotion } from '../shipMicroMotion.js';
import { MASSLINE_CABLE_BLUE, MASSLINE_CABLE_RED, resolveMasslineCableProfile, resolveMasslineScreenWidthScale } from '../masslinePresentation.js';
import { createMasslineCenterline, writeMasslineCenterline } from '../masslineCableSurface.js';
import {
  ROPE_LINES, addRope, beginRopes, createMasslineRopeMaterial, createRopeFleetSurface, endRopes,
} from '../masslineRope.js';
import { drawnWorldHeight } from '../lineVisualProfile.js';
import { worldSizeForPixels } from '../weapons/pixelFloor.js';
import { LINE_ENVELOPE } from '../../core/constraints/masslineController.js';
import { ROPE_OF, ropeOwner } from '../../systems/scannerReadModel.js';
import { worldNowFor } from '../worldFrame.js';

const ROPE_Y = 1.5;
/** The pilot's own line stays the stoutest on the glass. */
const WIDTH = 0.8;

/** What each owner's line is made of. An enemy's burns brightest, and is barbed;
 *  working traffic stays quiet. */
const LOOKS = Object.freeze({
  // Only a tape shows the pilot's own line here.
  [ROPE_OF.PILOT]: Object.freeze({ edge: new THREE.Color(MASSLINE_CABLE_BLUE), heart: new THREE.Color('#e6fdff'), light: 0.66 }),
  [ROPE_OF.FRIEND]: Object.freeze({ edge: new THREE.Color('#38ff9c'), heart: new THREE.Color('#e4fff0'), light: 0.5 }),
  [ROPE_OF.WORKER]: Object.freeze({ edge: new THREE.Color('#e0a13c'), heart: new THREE.Color('#fff0cf'), light: 0.7 }),
  [ROPE_OF.ENEMY]: Object.freeze({ edge: new THREE.Color('#ff5a1e'), heart: new THREE.Color('#ffc2a8'), light: 0.95 }),
});

/** Every line but the pilot's own: other ships' tows and braces, a raider's line on you, and the
 *  named working winches (lantern-ward work, the Ceres anchor winch, the yard capstan, a power skid's feed). Lines the
 *  pilot owns or controls are drawn by vfx.js::_updateTetherCable; dead links never draw. */
export function npcCableAdmits(link, playerId) {
  if (!link || link.state !== 'active' || link.ownerId === playerId || link.controllerId === playerId) return false;
  return link.defId === 'tether_standard' || link.defId === 'attachment_massline'
    || (link.defId === 'attachment_transport_clamp'
      && (link.controlMode === 'lantern_ward_attended_work' || link.controlMode === 'ceres_anchor_winch'))
    || (link.defId === 'attachment_furnace_capstan' && link.controlMode === 'furnace_capstan')
    || (link.defId === 'attachment_twin_bridle' && link.controlMode === 'industrial-power');
}

// Course preparation precedes the fleet pass. Only a visible, claimed rival
// strand replaces its generic line. Replays and overflow still use the fleet.
const rivalPools = new WeakMap();
export function registerRivalCablePool(scene, root, ropes) {
  rivalPools.set(scene, { root, ropes });
  return () => {
    if (rivalPools.get(scene)?.root === root) rivalPools.delete(scene);
  };
}

function rivalDrawn(pool, link) {
  if (!pool?.root.visible || link.of != null) return false;
  for (let i = 0; i < pool.ropes.length; i++) {
    const row = pool.ropes[i];
    if (row.link === link && row.core.visible) return true;
  }
  return false;
}

const socket = new THREE.Vector3();
export function readNpcCableEndpoint(entity, pose, anchor, live, state, alpha, mountY) {
  // Shared scratch cannot bridge a missing display row with another tow's last pose.
  pose.misses = 3;
  readPresentedLinePose(entity, alpha, state, pose);
  if (!anchor) {
    pose.y += mountY;
    return;
  }
  // A replay can reuse a live hull's id. Its tape owns the entire pose.
  const motion = live ? globalShipMicroMotion.peekRecord(entity.id) : null;
  const local = motion && motion.generation === entity.occupantGeneration && (motion.mountHull || motion.fragmentPose)
    ? motion.localPose : null;
  projectHullSocket(socket, anchor.x, anchor.z, pose.rot,
    entity.presentation?.tumble || entity, local, anchor.y ?? mountY);
  pose.x += socket.x;
  pose.y += socket.y;
  pose.z += socket.z;
}

/** Everyone else's Ropes: the nearest ROPE_LINES of them in one draw. All buffers are resident. */
export class NpcCableFx {
  constructor(scene, toLocalXZ, accessibilityPolicy) {
    this.localize = toLocalXZ;
    this.accessibilityPolicy = accessibilityPolicy;
    this.surface = createRopeFleetSurface();
    this.mesh = new THREE.Mesh(this.surface.geometry, createMasslineRopeMaterial());
    this.mesh.name = 'SF_NpcMasslineCables';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
    this.mesh.visible = false;
    this.centerline = createMasslineCenterline();
    /** The links drawn this frame, nearest first. */
    this.lines = new Array(ROPE_LINES).fill(null);
    this.count = 0;
    this.distances = new Float64Array(ROPE_LINES);
    this.frustum = new THREE.Frustum();
    this.viewProjection = new THREE.Matrix4();
    this.eye = new THREE.Matrix4();
    this.eyeAt = new THREE.Vector3();
    this.bounds = new THREE.Sphere();
    this.a = { x: 0, y: 0, z: 0, rot: 0, misses: 3 };
    this.b = { x: 0, y: 0, z: 0, rot: 0, misses: 3 };
    this.stress = new THREE.Color(MASSLINE_CABLE_RED);
    this.profileInput = { load: 0, bowMagnitude: 0 };
    this.profile = {};
    this.view = { worldPerPixel: 0 };
    this.curve = { ax: 0, ay: ROPE_Y, az: 0, by: ROPE_Y, dx: 0, dz: 0, px: 0, pz: 0, segments: 1, slackBow: 0 };
    this.rope = { of: ROPE_OF.WORKER, halfWidth: 0, load: 0, fray: 0, drift: 0, travel: 0 };
    if (scene && typeof scene.add === 'function') scene.add(this.mesh);
  }

  // Rotate both sockets at the same presented moment as the hull, then rebase once for the GPU.
  _endpoints(state, link, alpha) {
    const owner = state.entities.get(link.ownerId), target = state.entities.get(link.targetId);
    if (!owner?.alive || !target?.alive || !owner.pos || !target.pos) return false;
    readNpcCableEndpoint(owner, this.a, link.sourceAnchorLocal, link.of == null, state, alpha, ROPE_Y);
    readNpcCableEndpoint(target, this.b, link.targetAnchorLocal, link.of == null, state, alpha, ROPE_Y);
    const ay = this.a.y, by = this.b.y;
    this.localize(this.a.x, this.a.z, this.a);
    this.localize(this.b.x, this.b.z, this.b);
    this.a.y = ay;
    this.b.y = by;
    return Number.isFinite(this.a.x) && Number.isFinite(this.a.z)
      && Number.isFinite(this.b.x) && Number.isFinite(this.b.z)
      && Number.isFinite(this.a.y) && Number.isFinite(this.b.y)
      && Math.hypot(this.b.x - this.a.x, this.b.y - this.a.y, this.b.z - this.a.z) > 1e-6;
  }

  update(state) {
    let count = 0;
    const attachments = state.combat?.attachments?.byId;
    const rivals = rivalPools.get(this.mesh.parent);
    const camera = state.render?.camera;
    const hasCamera = !!(camera?.projectionMatrix && camera?.matrixWorldInverse);
    const alpha = presentedAlpha(state);
    const eye = this.eyeAt.set(0, 0, 0);
    let placed = false;
    for (const id in attachments) {
      const link = attachments[id];
      if (!npcCableAdmits(link, state.playerId) || rivalDrawn(rivals, link)) continue;
      if (hasCamera && !placed) {
        placed = true;
        // Work in the mesh's own frame: a replay stage is scaled and moved.
        this.mesh.updateWorldMatrix(true, false);
        this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(this.mesh.matrixWorld);
        this.frustum.setFromProjectionMatrix(this.viewProjection);
        this.mesh.worldToLocal(eye.setFromMatrixPosition(camera.matrixWorld));
      }
      // Flight has already submitted its bodies. A line off a tape (it says whose it was) has none.
      if (hasCamera && link.of == null && !bodyDrawn(link.ownerId) && !bodyDrawn(link.targetId)) continue;
      if (!this._endpoints(state, link, alpha)) continue;
      if (hasCamera) {
        const span = Math.hypot(this.b.x - this.a.x, this.b.y - this.a.y, this.b.z - this.a.z);
        this.bounds.center.set((this.a.x + this.b.x) * 0.5, (this.a.y + this.b.y) * 0.5, (this.a.z + this.b.z) * 0.5);
        // Enclose the whole span plus its deepest arc and its thorns.
        this.bounds.radius = span * 0.66 + 4;
        if (!this.frustum.intersectsSphere(this.bounds)) continue;
      }
      const dx = (this.a.x + this.b.x) * 0.5 - eye.x;
      const dz = (this.a.z + this.b.z) * 0.5 - eye.z;
      // A line on the pilot is never the one left out.
      const distance = link.targetId === state.playerId ? -1 : dx * dx + dz * dz;
      let slot = count;
      while (slot > 0 && distance < this.distances[slot - 1]) slot--;
      if (slot >= ROPE_LINES) continue;
      for (let i = Math.min(count, ROPE_LINES - 1); i > slot; i--) {
        this.lines[i] = this.lines[i - 1];
        this.distances[i] = this.distances[i - 1];
      }
      this.lines[slot] = link;
      this.distances[slot] = distance;
      count = Math.min(ROPE_LINES, count + 1);
    }
    for (let i = count; i < this.count; i++) this.lines[i] = null;
    this.count = count;
    this.mesh.visible = count > 0;
    if (count === 0) return;
    const accessibility = this.accessibilityPolicy(state.settings);
    beginRopes(this.surface, hasCamera ? this.eye.setPosition(eye).elements : null);
    for (let i = 0; i < count; i++) this._lay(i, this.lines[i], state, alpha, accessibility, hasCamera);
    endRopes(this.surface);
  }

  _lay(index, link, state, alpha, accessibility, hasCamera) {
    this._endpoints(state, link, alpha);
    const dx = this.b.x - this.a.x, dz = this.b.z - this.a.z;
    // The winch measures slack in XZ even when the displayed span climbs.
    const chord = Math.hypot(dx, dz);
    const telemetry = link.masslineTelemetry;
    const ceiling = link.tetherPolicy?.break?.maxTension;
    const fraction = Number.isFinite(telemetry?.tensionFraction) ? telemetry.tensionFraction
      : ceiling > 0 ? link.lastTension / ceiling : 0;
    const load = Math.max(0, Math.min(1, Number.isFinite(link.load) ? link.load : fraction || 0));
    // Slack hangs in the arc a line with that much to spare takes; half a load pulls it straight.
    const slack = Math.max(0, Number.isFinite(telemetry?.slack) ? telemetry.slack : (link.restLength || 0) - chord);
    const bow = Math.min(chord * 0.16, 0.64 * Math.sqrt(slack * chord)) * Math.max(0, 1 - load * 2);
    // The line's one load envelope (attachments.js publishes loadRatio against the rating the break
    // uses) is what frays it, exactly as it does the pilot's.
    const worn = Math.max(0, Math.min(1, ((Number(link.loadRatio) || 0) - LINE_ENVELOPE.warnRatio)
      / (1 - LINE_ENVELOPE.warnRatio)));

    const input = this.profileInput;
    input.load = load; input.bowMagnitude = bow;
    const profile = resolveMasslineCableProfile(input, this.profile);
    if (hasCamera) {
      const eye = this.eyeAt;
      this.view.worldPerPixel = worldSizeForPixels(
        Math.hypot(eye.x - (this.a.x + this.b.x) / 2, eye.y - (this.a.y + this.b.y) / 2, eye.z - (this.a.z + this.b.z) / 2), 1,
        state.render.camera.fov || 50, drawnWorldHeight(state.render));
    } else this.view.worldPerPixel = 0;

    const curve = this.curve;
    curve.ax = this.a.x; curve.az = this.a.z; curve.dx = dx; curve.dz = dz;
    curve.ay = this.a.y; curve.by = this.b.y;
    curve.px = chord ? -dz / chord : 0; curve.pz = chord ? dx / chord : 1; curve.segments = profile.segments;
    curve.slackBow = bow;
    writeMasslineCenterline(this.centerline, curve);

    const of = link.of ?? ropeOwner(link, state), look = LOOKS[of];
    const rope = this.rope;
    rope.of = of;
    rope.halfWidth = profile.coreHalfWidth * resolveMasslineScreenWidthScale(profile, this.view) * WIDTH;
    rope.load = load;
    rope.fray = Math.max(0, (worn - 0.35) / 0.65);
    rope.drift = accessibility.animateMotion ? worldNowFor(state) || 0 : 0;
    addRope(this.centerline, rope, index);

    const u = this.mesh.material.uniforms;
    // An enemy's line keeps its colour to the end; the others warm to red as they near their limit.
    u.uRopeColor.value[index].copy(look.edge).lerp(this.stress, of === ROPE_OF.ENEMY ? 0 : worn);
    u.uRopeCore.value[index].copy(look.heart).lerp(this.stress, worn * 0.5);
    u.uRopeLight.value[index] = (look.light + 0.2 * load) * accessibility.radianceScale;
    u.uRopeCover.value[index] = accessibility.opacityScale;
    u.uRopePull.value[index] = load;
    u.uRopeSpan.value[index] = Math.hypot(this.centerline.length, this.centerline.dy);
    u.uRopeOf.value[index] = of;
  }

  dispose({ disposeGpu = true } = {}) {
    this.mesh.removeFromParent();
    if (disposeGpu) {
      this.mesh.geometry.dispose();
      this.mesh.material.dispose();
    }
    this.lines.fill(null);
    this.count = 0;
  }
}
