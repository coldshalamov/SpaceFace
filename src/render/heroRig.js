// DUST P3b — the hero at camera. The sector rig lights the world, but the player hull still
// read flat against the void at gameplay distance: on default flight captures the hull's dark
// side sat at the SAME luminance as the dead sky floor (min 11/255 both), so the silhouette
// had no edge to separate it from space. One real SpotLight rakes the hull's top faces from
// beyond the ship on the side away from the chase camera. The warm edge
// separates painted metal from blue space, so the hero reads at any zoom
// without lifting the world's authored darkness around it.
//
// Census note (2026-11-01 look-gate follow-up, "rim absent in some sectors"): investigated —
// there is NO per-sector light-budget gate on this rig. It mounts with the sector rig before
// shader warm-up, is never unmounted or hidden, and switches by intensity only, so the baked
// light census includes its slot in every sector (the precompile point-light budget only tops
// UP point-light stand-ins and never removes lights; Nocturne owns its own pool). The frames
// that read "no rim" were loading/dead frames (the rig requires state.mode === 'flight') plus
// plain under-calibration: at 1350 cd the rake delivered ~0.37 irradiance at the hull against
// sector keys of 2.4-3.4 — under perceptual threshold in the bright sectors. The fix is
// calibration, not gating: 2400 cd keeps ~0.66 at the hull center (under a quarter of even the
// brightest sector key, so worlds stay broody) while the edge clears threshold everywhere.
//
// Discipline copied from the headlight pool (src/render/headlights.js, owner 2026-10-20):
// light is a THREE light, never a posing mesh; the rig is mounted with the sector rig before
// shader warm-up and stays mounted for the renderer's lifetime; it switches by intensity,
// never by .visible or unmounting, because three bakes the light count into every program.
//
// PlasmaStreamSystem owns the matched discharge channels at idle and
// under power. The camera rake never draws a camera-facing engine proxy.

import * as THREE from 'three';
import { easeSectorTransition } from './sectorVisualTransition.js';
import { noteShadowCensusLightMutation } from './shadowAdmission.js';
import { evaluateShadeRegions, SHADE_REGION_UNIFORMS } from './nocturne/shadeRegions.js';

const HERO_RIM = Object.freeze({
  colorHex: 0xffb26b,   // warm amber edge: the dark starter hull reads against the cold void (Helios first look)
  intensity: 3400,      // 2400 was under threshold on the dark hull; ~0.9 irradiance at the hull center, still well under any sector key
  distance: 260,        // WU hard cutoff; the rake is a hull treatment, not a searchlight
  angle: 1.02,          // wide half-angle cone
  penumbra: 1.0,        // fully soft: a rake, never a disc
  decay: 2.0,           // physical inverse-square, shared by every local light
  offsetY: 34,          // above the hull, on the far side from the camera — low enough to rake
  offsetZ: 46,          // on the far side of the ship, along the camera bearing
  offsetX: 14,          // slight lateral bias so the rim is asymmetric, not a halo
  aimZ: -10,            // cone axis lands just past the hull toward the camera
  fadeSeconds: 0.4,     // fade with the presented hull, never pop
});

const _local = { x: 0, z: 0 };
const WIDE_RAKE_HEX = 0xfff0d4;

// The far pullback can leave only two pixels across a painted rail. Light the
// actual bevel more strongly while it is small, then get out of the way of
// the fitted paint, blistering and cockpit glass as the camera closes in.
// Use a fraction of the view, independent of the physical render resolution.
function wideViewWeight(camera, view, mix, radius, x, y, z) {
  if (!view || mix >= 1 || !(radius > 0) || !camera.isPerspectiveCamera) return 0;
  const depth = (view[12] - x) * view[8] + (view[13] - y) * view[9] + (view[14] - z) * view[10];
  if (!(depth > 0)) return 0;
  // The painted spine and rails do not grow with a freighter's collision envelope.
  const spine = Math.min(9, radius) * camera.projectionMatrix.elements[5] / depth;
  return (1 - mix) * (1 - THREE.MathUtils.smoothstep(spine, 0.049, 0.166));
}

export class HeroRig {
  constructor(scene, { look = HERO_RIM } = {}) {
    this.look = look;
    this.group = new THREE.Group();
    this.group.name = 'SF_HeroRig';
    this.light = new THREE.SpotLight(look.colorHex, 0, look.distance, look.angle, look.penumbra, look.decay);
    this.light.name = 'SF_HeroRim';
    this._nearColor = this.light.color.clone();
    this._wideColor = new THREE.Color(WIDE_RAKE_HEX);
    this._rake = null;
    this._exposure = look.intensity;
    this.light.castShadow = false;
    this.light.visible = true;
    this.group.add(this.light);
    this.group.add(this.light.target);
    this._level = 0;
    this._bearing = 0;
    this._hallPull = 0;
    this._samplePoint = new THREE.Vector3();
    this._shade = {};
    this._cast = { awayX: 0, awayZ: 0, strength: 0, shear: 0 };
    this.scene = null;
    if (scene) {
      scene.add(this.group);
      this.scene = scene;
      noteShadowCensusLightMutation();
    }
  }

  // The light colour is an output of the view blend. Retarget both inputs,
  // using the ice rim up close and the brighter stellar key in a pullback.
  // The dark ambient is the shadow colour and would bury the painted rails.
  setSectorRake(mood, lighting, seconds) {
    const ice = mood === 'cryo_graveyard' || mood === 'lagrange_core';
    const near = (ice && lighting?.rimColor != null) ? lighting.rimColor : this.look.colorHex;
    const wide = (ice && lighting?.keyColor != null) ? lighting.keyColor : WIDE_RAKE_HEX;
    if (seconds > 0) {
      if (this._rake?.near === near && this._rake.wide === wide) return;
      if (!this._rake && this._nearColor.getHex() === near && this._wideColor.getHex() === wide) return;
      this._rake = {
        near, wide, seconds, elapsed: 0,
        fromNear: this._nearColor.clone(), fromWide: this._wideColor.clone(),
        toNear: new THREE.Color(near), toWide: new THREE.Color(wide),
      };
    } else {
      this._rake = null;
      this._nearColor.setHex(near);
      this._wideColor.setHex(wide);
    }
  }

  /**
   * Pose and fade the rim for this frame. Same inputs as HeadlightPool.update: the membrane
   * converts galactic poses to frame-local XZ, and `meshes` (entity id -> presented root)
   * lets the rake ride the drawn, interpolated hull rather than the raw sim pose.
   */
  update(state, dt, membrane, meshes, hall = null) {
    if (!state || !membrane || typeof membrane.toLocal !== 'function') return;
    const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    const look = this.look;
    const rake = this._rake;
    if (rake) {
      rake.elapsed += step;
      const t = easeSectorTransition(rake.elapsed / rake.seconds);
      this._nearColor.lerpColors(rake.fromNear, rake.toNear, t);
      this._wideColor.lerpColors(rake.fromWide, rake.toWide, t);
      if (t === 1) this._rake = null;
    }
    const player = state.playerId != null && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    const lit = !!(player && player.alive !== false && player.pos
      && state.mode === 'flight');
    const entering = lit && this._level === 0;
    const rate = look.fadeSeconds > 0 ? step / look.fadeSeconds : 1;
    this._level = lit ? Math.min(1, this._level + rate) : Math.max(0, this._level - rate);
    if (this._level <= 0 && !entering) {
      this.light.intensity = 0;
      return;
    }
    if (!player || !player.pos) {
      // Keep the last pose while fading out after the player entity is removed.
      const eased = this._level * this._level * (3 - 2 * this._level);
      this.light.intensity = this._exposure * eased;
      return;
    }
    let x;
    let z;
    const root = meshes ? meshes.get(player.id) : null;
    if (root && root.parent && root.visible !== false) {
      x = root.position.x;
      z = root.position.z;
    } else {
      membrane.toLocal(player.pos, _local);
      x = _local.x;
      z = _local.z;
    }
    // The overhead composition has a fixed north. In chase, use the presented
    // camera's bearing, including its follow lag, to keep the key off the near
    // side of the hull even when the pilot turns back through the sun.
    const y = root?.parent && root.visible !== false ? (root.position.y || 0) : (player.pos.y || 0);
    const camera = state.render?.camera;
    const view = camera?.matrixWorld?.elements;
    const mix = state.camera?.viewMix || 0;
    // Unwrap the bearing during a blend. Multiplying atan2 by a fractional
    // camera mix otherwise flips the light across the hull at +/- pi.
    let yawKey = 0;
    if (view && mix > 0) {
      const yaw = Math.atan2(-view[8], -view[10]);
      this._bearing = mix === 1 ? yaw : yaw + Math.round((this._bearing - yaw) / (2 * Math.PI)) * 2 * Math.PI;
      yawKey = this._bearing * mix;
    } else this._bearing = 0;
    // Rake the painted side facing the same work lamp that lays the
    // shadow. Ease across cell boundaries; leave a rim in an unlit bay.
    let pull = 0;
    if (hall?.lightDirectionField && hall.root.visible) {
      const cast = this._cast;
      hall.lightDirectionField.sample(x - hall.root.position.x, z - hall.root.position.z, cast);
      const cross = cast.awayZ * Math.sin(yawKey) - cast.awayX * Math.cos(yawKey);
      pull = cross * Math.min(1, cast.strength * 2.4);
    }
    this._hallPull += (pull - this._hallPull) * (1 - Math.exp(-step * 12));
    yawKey += this._hallPull * 1.06;
    const dx = Math.sin(yawKey), dz = Math.cos(yawKey);
    this.light.position.set(x + look.offsetX * dz + look.offsetZ * dx, y + look.offsetY,
      z + look.offsetZ * dz - look.offsetX * dx);
    const wide = wideViewWeight(camera, view, mix, player.radius, x, y, z);
    // At the far end of a drop-in the whole hull can be under 40 pixels.
    // Seat its work light with that first picture. Close flight still fades in.
    if (entering) this._level = Math.max(this._level, .84 * wide);
    const aim = look.aimZ * (1 - .8 * wide);
    this.light.target.position.set(x + aim * dx, y, z + aim * dz);
    this.light.target.updateMatrixWorld();
    const eased = this._level * this._level * (3 - 2 * this._level);
    // Concentrate that extra light on the ship. A wider field of view
    // shouldn't brighten the next hull, cargo rack or wall along with it.
    this.light.angle = look.angle * (1 - 0.53 * wide);
    this.light.distance = look.distance * (1 - 0.5 * wide);
    this.light.color.lerpColors(this._nearColor, this._wideColor, wide);
    this._exposure = look.intensity * (1 + 4.1 * wide);
    // The camera rake is a local spot, so it otherwise bypasses the
    // skylight cut entirely. Keep a trace on the silhouette as the bow
    // passes under cover. The overhead identification light stays put.
    if (mix > 0 && SHADE_REGION_UNIFORMS.sfShadeEnabled.value) {
      const shade = evaluateShadeRegions(this._samplePoint.set(x, y, z), null, this._shade);
      this._exposure *= 1 - .76 * mix * shade.gain * (1 - shade.broadFloor);
    }
    this.light.intensity = this._exposure * eased;
  }

  /** Session/sector boundary: off at once, stays mounted. */
  clear() {
    this._level = 0;
    this._bearing = this._hallPull = 0;
    this.light.intensity = 0;
  }

  dispose({ disposeGpu = true } = {}) {
    const mounted = this.group.parent != null;
    this.clear();
    this.group.removeFromParent();
    if (disposeGpu) {
      this.light.dispose?.();
    }
    this.group.clear();
    if (mounted) noteShadowCensusLightMutation();
    this.scene = null;
  }
}
