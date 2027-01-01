import * as T from 'three';
import { createFlightPlaneProjection } from '../../flightPlaneProjection.js';

export function followDrawer(camera, site) {
  const project = createFlightPlaneProjection();
  const { pos, vel } = site.pilot;
  const focus = new T.Vector3(pos.x, 0, pos.z);
  let swing = 0;
  function follow(dt, now) {
    if (site.hall?.title && camera.position.z < -1335) return camera.position.distanceTo(pos);
    if (site.hall) {
      // Cut on the frame filled by the daylight beyond the plate.
      if (site.hall.open && pos.z < -1287) {
        camera.position.set(pos.x + 17, -17, pos.z - 51);
        camera.lookAt(pos.x, 6, pos.z);
        camera.updateMatrixWorld();
        return camera.position.distanceTo(pos);
      }
      const sink = T.MathUtils.smoothstep(-pos.z, 1175, 1250);
      camera.position.set(pos.x * .91, 30 - sink * 9, pos.z + 42 - sink * 6);
      camera.lookAt(pos.x, 0, pos.z - 25 + sink * 10);
      camera.updateMatrixWorld();
      return camera.position.distanceTo(pos);
    }
    const intro = site.beat.id === 'well' ? 1 - T.MathUtils.smoothstep(now, .45, 2.45) : 0;
    const age = now - site.fist.end;
    const hit = site.fist.impulse && age < .45 ? Math.sin(age * Math.PI / .45) : 0;
    const swinging = site.fist.start && !site.fist.end || site.lines.some(l => l.b.kind === 'head');
    swing = T.MathUtils.damp(swing, swinging ? 1 : 0, 4, dt);
    // North stays fixed. Start just over the sill, then lift clear of
    // the throat with the drawer in the lower half of the frame.
    const tilt = T.MathUtils.degToRad(34 - 22 * intro);
    const distance = T.MathUtils.lerp(75, 130, swing) - 6 * hit;
    const gain = dt ? 1 - Math.exp(-16 * dt) : 1;
    const ahead = Math.min(12, Math.max(-12, vel.z * .12));
    focus.x += (pos.x + vel.x * .06 - focus.x) * gain;
    focus.z += (pos.z - distance * .22 + ahead - focus.z) * gain;
    const z = focus.z;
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
