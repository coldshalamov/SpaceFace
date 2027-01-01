// What a sling and a kick leave behind them. A sling burns on the line the ship took out and on the line the load
// took out; a kick blows out of the jets that threw the ship. All are the main drive's own recorded wake
// (contrailTrail.js), so they are white where they were laid, cool into the drive's colour and stay where they were
// flown. Dead on time a sling is a long fat burn, late a thread. A kick is short and thick, a weak one hardly there.
import * as THREE from 'three';
import { ContrailTrail } from '../thruster/ribbon/contrailTrail.js';
import { readPresentedPose } from '../presentedFrameRecord.js';
import { clamp01 } from '../../core/math.js';
import { BODY_SOCKET_ROLES as JETS } from '../thruster/bodySockets.js';

const LIFE_S = 0.62;          // how long a laid piece of it glows
const STUB = 7;               // pieces of the jet that is already there on the first frame
const NO_SEAM = Object.freeze({ widthWU: 0 }); // nothing live in front of it to hand over from

class Burn {
  constructor(scene, fissures, life = LIFE_S, name = 'SF_SlingWake') {
    this.trail = new ContrailTrail(THREE, { trailSeconds: life, fissures });
    this.trail.mesh.name = name;
    this.trail.attach(scene);
    this.body = null;
    this.env = { emitting: true, emitFloor: 0, drive: 1, boost: 0, dash: 0, throatRadius: 2, spin: 0,
      jetHandoff: NO_SEAM, trailRadiance: 2, trailOpacity: 0.1, maxVisibleSpanWU: 0 };
    this.nozzle = { x: 0, y: 0, z: 0, aftX: -1, aftY: 0, aftZ: 0 };
    this.age = this.burnS = this.power = this.reach = this.throat = 0;
  }

  get live() { return !!this.body || this.trail.liveSampleCount() > 1; }

  start(body, core, edge) {
    this.trail.reset();
    this.body = body;
    this.life = body.occupantGeneration;
    this.fresh = true;
    this.age = 0;
    const u = this.trail.material.uniforms;
    u.uMidColor.value.set(core);
    u.uEdgeColor.value.set(edge).lerp(u.uMidColor.value, 0.35);
  }

  light(body, grade, dv, core, edge) {
    const onTime = grade > 0.95, size = clamp01(dv / 220);
    this.start(body, core, edge);
    this.ease = 0.5;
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
  }

  /** Each piece keeps the width it was laid with. The trail divides the drive back out of the throat to manage that. */
  push(heat) {
    this.env.drive = 0.35 + 0.65 * heat;
    this.env.boost = heat;
    this.env.throatRadius = this.throat * (0.72 + 0.28 * this.env.drive);
  }

  /** How hot the jet is from its far end (0) to the nozzle (1), on the frame it lights. */
  taper(u) { return u; }

  /** `local` is the drawn place of the body's tail end, `dx, dz` the way it is going. */
  step(dt, local, y, dx, dz) {
    const { env, nozzle, trail } = this, left = 1 - this.age / this.burnS;
    if (!local || !(left > 0)) {
      this.body = null;
      trail.update(dt, null, env);
      return;
    }
    // Hard on, then eased off (`ease`, the share of it that fades): the burn ends in a point and not in a cut.
    const heat = this.power * Math.min(1, left / this.ease);
    this.push(heat);
    env.dash = this.power > 0.9 ? heat : 0;
    nozzle.aftX = -dx; nozzle.aftZ = -dz; nozzle.y = y;
    if (this.fresh) {
      this.fresh = false;
      for (let i = STUB; i > 0; i--) {
        const back = this.reach * i / STUB, thin = this.taper(1 - i / (STUB + 1));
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

// The jets that can throw a ship, by where they sit on it. The main drive is the row's own wake.
const PORT = Object.freeze([JETS.RCS_BOW_PORT, JETS.RCS_STERN_PORT]);
const STARBOARD = Object.freeze([JETS.RCS_BOW_STARBOARD, JETS.RCS_STERN_STARBOARD]);
const NOSE = Object.freeze([JETS.RETRO_PORT, JETS.RETRO_STARBOARD]);

/** The kick's own burn. It leaves the mouth of the jet group that pushed hardest, straight away from the push. */
class Blast extends Burn {
  /** `heading` is the way the ship is thrown and `angle` the same off its nose. */
  blow(ship, heading, angle, power, core, edge, dim = 1) {
    const p = clamp01(power), side = Math.sin(angle), r = ship.radius || 10, { env } = this;
    this.start(ship, core, edge);
    this.jets = Math.abs(side) > 0.6 ? (side > 0 ? PORT : STARBOARD) : Math.cos(angle) < 0 ? NOSE : null;
    this.dx = Math.cos(heading);
    this.dz = Math.sin(heading);
    this.power = 0.3 + 0.7 * p;
    this.ease = 1;
    this.burnS = 0.05 + 0.08 * p;
    this.reach = r * (0.3 + 1.05 * p);
    this.throat = Math.max(1, Math.min(5.5, r * 0.34)) * (0.22 + 0.78 * p);
    env.trailRadiance = (0.9 + 2.3 * p) * dim;
    env.trailOpacity = 0.07 + 0.11 * p;
  }

  // Thick almost to its end: a jet that has just been slammed open, not a wake that has been flown.
  taper(u) { return Math.sqrt(u); }

  // Cut loose it cools from white to the drive's own colour at once, so what hangs in space is gas and not a bright rod.
  step(dt, local, y, dx, dz) {
    super.step(dt, local, y, dx, dz);
    if (!this.body) this.env.trailRadiance *= Math.exp(-9 * dt);
  }

  /** The drawn mouth of those jets, in the renderer's own frame. Without one, the edge of the hull on that side. */
  mouth(row, pose, r, toLocal, out) {
    if (row && !this.jets) {
      const { wake } = row;
      if (wake?.present) { out.x = wake.x; out.y = wake.y; out.z = wake.z; return out; }
    } else if (row) {
      const a = row.controlPose(this.jets[0]), b = row.controlPose(this.jets[1]);
      if (a?.present && b?.present) {
        out.x = (a.x + b.x) / 2; out.y = (a.y + b.y) / 2; out.z = (a.z + b.z) / 2;
        return out;
      }
    }
    toLocal(pose.x - this.dx * r * 0.6, pose.z - this.dz * r * 0.6, out);
    out.y = pose.y;
    return out;
  }
}

export class SlingWake {
  /** `rowOf` gives the presented sockets of a ship, for the jets a kick blows out of. */
  constructor(scene, toLocal, rowOf = null) {
    this.rowOf = rowOf;
    this.toLocal = toLocal;
    this.ship = new Burn(scene);
    this.load = new Burn(scene, this.ship.trail.material.uniforms.uFissures.value);
    this.kick = new Blast(scene, this.ship.trail.material.uniforms.uFissures.value, 0.34, 'SF_KickBlast');
    this.burns = [this.ship, this.load, this.kick];
    this.pose = { x: 0, y: 0, z: 0, rot: 0 };
    this.at = { x: 0, y: 0, z: 0 };
  }

  meshes() { return this.burns.map(burn => burn.trail.mesh); }
  get active() { return this.burns.some(burn => burn.live); }

  /** False while nothing is burning or cooling. */
  update(dt, state, camera) {
    let live = false;
    for (const burn of this.burns) {
      if (!burn.live) { burn.trail.mesh.visible = false; continue; }
      const body = burn.body, blast = burn === this.kick;
      const vx = blast ? burn.dx : body?.vel?.x || 0, vz = blast ? burn.dz : body?.vel?.z || 0, speed = Math.hypot(vx, vz);
      const gone = !body?.pos || body.alive === false || body.occupantGeneration !== burn.life || !(speed > (blast ? 0 : 1));
      let at = null, y = 0;
      if (!gone) {
        readPresentedPose(body, state, this.pose);
        const r = body.radius || 8;
        at = blast ? burn.mouth(this.rowOf?.(body), this.pose, r, this.toLocal, this.at)
          : this.toLocal(this.pose.x - vx / speed * r * 0.8, this.pose.z - vz / speed * r * 0.8, this.at);
        y = blast ? at.y : this.pose.y;
      }
      burn.trail.setCamera(camera);
      burn.step(dt, at, y, vx / speed, vz / speed);
      live ||= burn.live;
    }
    return live;
  }

  clear() { for (const burn of this.burns) { burn.body = null; burn.trail.reset(); } }
  reproject(dx, dz) { for (const burn of this.burns) burn.trail.reproject(dx, dz); }
  contextLossResources() { return this.burns.flatMap(burn => burn.trail.contextLossResources()); }
  dispose() {
    this.kick.trail.dispose();
    this.load.trail.dispose();
    this.ship.trail.dispose();
  }
}
