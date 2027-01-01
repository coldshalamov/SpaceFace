import * as T from 'three';
import { OVERHEAD_TILT_DEG } from '../../../data/cameraFraming.js';
import { SWARM_ZOOM } from '../../tabletopPolicy.js';
import { createFlightPlaneProjection } from '../../flightPlaneProjection.js';

const tilt = T.MathUtils.degToRad(OVERHEAD_TILT_DEG);

export function followDrawer(camera, site) {
  const project = createFlightPlaneProjection();
  const { pos, vel } = site.pilot;
  const focus = new T.Vector3(pos.x, 0, pos.z);
  let swing = 0;
  function follow(dt, now) {
    const intro = site.beat.id === 'well' ? 1 - T.MathUtils.smoothstep(now, .45, 2.45) : 0;
    const age = now - site.fist.end;
    const hit = site.fist.impulse && age < .45 ? Math.sin(age * Math.PI / .45) : 0;
    const swinging = site.fist.start && !site.fist.end || site.lines.some(l => l.b.kind === 'head');
    swing = T.MathUtils.damp(swing, swinging ? 1 : 0, 4, dt);
    // Same perspective as the Swarm chase, closer by the ratio of the
    // drawer's length to a fighter's. North here is -Z, toward the exit.
    const close = 64 * Math.min(1.4, Math.max(1, 1.55 / camera.aspect));
    const distance = T.MathUtils.lerp(T.MathUtils.lerp(close, SWARM_ZOOM.rest, swing), SWARM_ZOOM.open, intro) - 6 * hit;
    const gain = dt ? 1 - Math.exp(-16 * dt) : 1;
    const ahead = Math.min(12, Math.max(-12, vel.z * .12));
    focus.x += (pos.x + vel.x * .06 - focus.x) * gain;
    focus.z += (pos.z - distance * .095 + ahead - focus.z) * gain;
    const z = T.MathUtils.lerp(focus.z, -251, intro);
    camera.position.set(focus.x, distance * Math.sin(tilt), z + distance * Math.cos(tilt));
    camera.lookAt(focus.x, 0, z);
    camera.updateMatrixWorld();
    return distance;
  }
  follow(0, 0);
  return {
    follow,
    aim(x, y, width, height) {
      return project(camera, { x: 2 * x / width - 1, y: 1 - 2 * y / height });
    },
  };
}
