import * as T from 'three';
import { railAt, WELL } from '../../../features/tare/ridein.js';
import { at } from '../well/kit.js';

export function freight(road, fleet, site, engine) {
  const cars = Array.from({ length: 6 }, (_, i) => at(road, fleet.car(i)));
  // Rehearsal draws all three levels once. Automatic LOD selection would
  // hide the near and middle buffers before the first upload.
  for (const car of cars) car.autoUpdate = false;
  const nose = at(cars[0], new T.PointLight(0xffe5b8, 800, 29), -2, 1.3, 13);
  at(cars[0], new T.Mesh(new T.CircleGeometry(.71, 24),
    new T.MeshBasicMaterial({ color: 0xfff2d6 })), -2, 1.3, 10.86);
  let start;
  return (now, eyeZ) => {
    // The standalone inbound preview currently opens the shutter without building the ride.
    // Keep the preview on the same line and relinquish it as soon as there are real wagons.
    if (site.beat.id === 'haulway-in') start ??= now;
    const preview = site.beat.id === 'haulway-in' ? (now - start - 6.2) * 50 : -300;
    const head = site.ride ? site.ride.s : preview;
    const front = railAt(head);
    const strength = site.ride ? T.MathUtils.smoothstep(now - site.ride.called, 0, 3)
      : T.MathUtils.smoothstep(head, -106, -26);
    const yaw = Math.atan2(front.dx, -front.dy);
    const sn = Math.sin(yaw), cs = Math.cos(yaw);
    engine.set(front.x - 2 * cs + 11 * sn, 1.3, -front.y + 11 * cs + 2 * sn + Math.min(0, head),
      strength * (1 - T.MathUtils.smoothstep(head, WELL, WELL + 140)));
    for (let i = 0; i < cars.length; i++) {
      const body = site.ride?.wagons[i];
      const s = site.ride ? body?.s : preview - 24 * i;
      const car = cars[i];
      car.visible = s != null && s >= 0 && s < WELL + 11;
      if (!car.visible) continue;
      const p = railAt(s);
      car.position.set(body?.pos.x ?? p.x, 0, body?.pos.z ?? -p.y);
      const distance = Math.hypot(car.position.x-site.pilot.pos.x, car.position.z-eyeZ);
      const level = distance < 31 ? 0 : distance < 67 ? 1 : 2;
      for (let k = 0; k < car.levels.length; k++) car.levels[k].object.visible = k === level;
      car.rotation.set(0, Math.atan2(p.dx, -p.dy), 0);
    }
    nose.intensity = 790 + 45 * Math.sin(now * 22);
    return site.ride ? now >= site.ride.called && site.ride.s < 220 : preview > -220 && preview < 220;
  };
}
