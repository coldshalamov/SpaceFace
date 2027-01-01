// What a sling leaves behind it: one burn on the line the ship took out and one on the line the load took out.
// Both are the main drive's own recorded wake (contrailTrail.js), so they are white where they were laid,
// cool into the drive's colour and stay where they were flown. Dead on time it is a long fat burn, late a thread.
import * as THREE from 'three';
import { ContrailTrail } from '../thruster/ribbon/contrailTrail.js';
import { readPresentedPose } from '../presentedFrameRecord.js';
import { clamp01 } from '../../core/math.js';

const LIFE_S = 0.62;          // how long a laid piece of it glows
const STUB = 7;               // pieces of the jet that is already there on the first frame
const NO_SEAM = Object.freeze({ widthWU: 0 }); // nothing live in front of it to hand over from

class Burn {
  constructor(scene, fissures) {
    this.trail = new ContrailTrail(THREE, { trailSeconds: LIFE_S, fissures });
    this.trail.mesh.name = 'SF_SlingWake';
    this.trail.attach(scene);
    this.body = null;
    this.env = { emitting: true, emitFloor: 0, drive: 1, boost: 0, dash: 0, throatRadius: 2, spin: 0,
      jetHandoff: NO_SEAM, trailRadiance: 2, trailOpacity: 0.1, maxVisibleSpanWU: 0 };
    this.nozzle = { x: 0, y: 0, z: 0, aftX: -1, aftY: 0, aftZ: 0 };
    this.age = this.burnS = this.power = this.reach = this.throat = 0;
  }

  get live() { return !!this.body || this.trail.liveSampleCount() > 1; }

  light(body, grade, dv, core, edge) {
    const onTime = grade > 0.95, size = clamp01(dv / 220);
    this.trail.reset();
    this.body = body;
    this.life = body.occupantGeneration;
    this.fresh = true;
    this.age = 0;
    this.power = onTime ? 1 : 0.45 * grade;
    this.burnS = onTime ? 0.2 + 0.16 * size : 0.1;
    this.reach = (body.radius || 8) * (onTime ? 1.4 + 2.2 * size : 0.9);
    const env = this.env;
    // The main drive at full boost is 2.8 bright at 0.1: dead on time is half as strong again, late half of it.
    // A heavy load that hardly moved gets a thin one: as wide as the ship's it stood there like a leaf.
    this.throat = Math.max(1.1, Math.min(3, (body.radius || 8) * 0.2)) * (onTime ? 0.45 + 0.55 * size : 0.45);
    env.trailRadiance = onTime ? 3 : 1.5;
    env.trailOpacity = onTime ? 0.15 : 0.09;
    env.maxVisibleSpanWU = this.reach + dv * (onTime ? 0.9 : 0.3);
    const u = this.trail.material.uniforms;
    u.uMidColor.value.set(core);
    u.uEdgeColor.value.set(edge).lerp(u.uMidColor.value, 0.35);
  }

  /** Each piece keeps the width it was laid with. The trail divides the drive back out of the throat to manage that. */
  push(heat) {
    this.env.drive = 0.35 + 0.65 * heat;
    this.env.boost = heat;
    this.env.throatRadius = this.throat * (0.72 + 0.28 * this.env.drive);
  }

  /** `local` is the drawn place of the body's tail end, `dx, dz` the way it is going. */
  step(dt, local, y, dx, dz) {
    const { env, nozzle, trail } = this, left = 1 - this.age / this.burnS;
    if (!local || !(left > 0)) {
      this.body = null;
      trail.update(dt, null, env);
      return;
    }
    // Hard on, then eased off over the last half: the burn ends in a point and not in a cut.
    const heat = this.power * Math.min(1, left * 2);
    this.push(heat);
    env.dash = this.power > 0.9 ? heat : 0;
    nozzle.aftX = -dx; nozzle.aftZ = -dz; nozzle.y = y;
    if (this.fresh) {
      this.fresh = false;
      for (let i = STUB; i > 0; i--) {
        const back = this.reach * i / STUB, thin = 1 - i / (STUB + 1);
        nozzle.x = local.x - dx * back; nozzle.z = local.z - dz * back;
        this.push(heat * thin);
        trail.update(0, nozzle, env);
      }
      this.push(heat);
    }
    nozzle.x = local.x; nozzle.z = local.z;
    trail.update(dt, nozzle, env);
    this.age += dt;
  }
}

export class SlingWake {
  constructor(scene, toLocal) {
    this.toLocal = toLocal;
    this.ship = new Burn(scene);
    this.load = new Burn(scene, this.ship.trail.material.uniforms.uFissures.value);
    this.burns = [this.ship, this.load];
    this.pose = { x: 0, y: 0, z: 0, rot: 0 };
    this.at = { x: 0, z: 0 };
  }

  meshes() { return this.burns.map(burn => burn.trail.mesh); }
  get active() { return this.ship.live || this.load.live; }

  /** False while nothing is burning or cooling. */
  update(dt, state, camera) {
    let live = false;
    for (const burn of this.burns) {
      if (!burn.live) { burn.trail.mesh.visible = false; continue; }
      const body = burn.body, vx = body?.vel?.x || 0, vz = body?.vel?.z || 0, speed = Math.hypot(vx, vz);
      const gone = !body?.pos || body.alive === false || body.occupantGeneration !== burn.life || !(speed > 1);
      let at = null;
      if (!gone) {
        readPresentedPose(body, state, this.pose);
        const back = (body.radius || 8) * 0.8;
        at = this.toLocal(this.pose.x - vx / speed * back, this.pose.z - vz / speed * back, this.at);
      }
      burn.trail.setCamera(camera);
      burn.step(dt, at, this.pose.y, vx / speed, vz / speed);
      live ||= burn.live;
    }
    return live;
  }

  clear() { for (const burn of this.burns) { burn.body = null; burn.trail.reset(); } }
  reproject(dx, dz) { for (const burn of this.burns) burn.trail.reproject(dx, dz); }
  contextLossResources() { return this.burns.flatMap(burn => burn.trail.contextLossResources()); }
  dispose() {
    this.load.trail.dispose();
    this.ship.trail.dispose();
  }
}
