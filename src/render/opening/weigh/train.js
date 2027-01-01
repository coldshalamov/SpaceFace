import * as T from 'three';
import { railAt, WELL, TURN } from '../../../features/tare/ridein.js';
import { at } from '../well/kit.js';
import { punches } from './type.js';

function runningGear(car, index) {
  const near = at(car, new T.Group());
  const ink = punches(near, 48, 0xffe0a2);
  ink.stamp(String(718 + index), 0, -.68, 3.995, 2.12, .65, new T.Matrix4().makeRotationY(Math.PI / 2));
  ink.finish();
  if (!index) {
    const ivory = new T.MeshBasicMaterial({ color: 0xffce79 });
    const dark = new T.MeshBasicMaterial({ color: 0x231910 });
    at(near, new T.Mesh(new T.BoxGeometry(.04,.92,2.18), ivory), 3.053,4.18,8.63);
    at(near, new T.Mesh(new T.SphereGeometry(.31,10,7), dark), 3.1,4.16,8.72);
    at(near, new T.Mesh(new T.SphereGeometry(.51,10,7), dark), 3.1,3.61,8.61);
  }
  // A hot bearing on each trailing bogie competes for the same five pooled lights.
  const lamp = at(near, new T.PointLight(0xff973e, 0, 13), 5.6,-1.24,-6.55);
  const sparks = at(near, new T.InstancedMesh(new T.BoxGeometry(),
    new T.MeshBasicMaterial({ color: 0xffb13d }), 18));
  const ore = car.name === 'oreTub' && at(near, new T.InstancedMesh(new T.DodecahedronGeometry(.39),
    new T.MeshStandardMaterial({ color: 0x715340, roughness: .87 }), 14));
  sparks.frustumCulled = false;
  if (ore) ore.frustumCulled = false;
  const pose = new T.Object3D();
  return (s, distance) => {
    near.visible = distance < 52;
    if (!near.visible) return;
    const beat = Math.max(0, 1 - Math.abs((s + 6.55) % 10 - 5) * .43);
    lamp.intensity = 62 + 228 * beat;
    for (let i = 0; i < sparks.count; i++) {
      const t = (s / 11 + i * .38197) % 1;
      const axle = i % 2 ? -6.55 : -8.84;
      pose.position.set(3.26 + t*(1.5+Math.sin(i)), -2.41 + t*(1-t)*(3+2*Math.cos(i)), axle-t*8);
      pose.rotation.set(.41*(1-2*t), -.21, 0);
      const width = (.011+.052*beat)*(1-t);
      pose.scale.set(width, width, .21+.66*beat);
      pose.updateMatrix();
      sparks.setMatrixAt(i, pose.matrix);
    }
    sparks.instanceMatrix.needsUpdate = true;
    if (!ore) return;
    for (let i = 0; i < ore.count; i++) {
      const t = (s / 22 + i*.17) % 1;
      pose.position.set(2.1*Math.cos(i*3.6), 4.12 + t*(1-t)*(3.1+1.9*Math.sin(i)), i*1.3-8);
      pose.rotation.set(i, t*Math.PI*2, i*1.7);
      pose.scale.set(1,.81,1.36);
      pose.updateMatrix();
      ore.setMatrixAt(i, pose.matrix);
    }
    ore.instanceMatrix.needsUpdate = true;
  };
}

export function freight(road, fleet, site, engine, axis, cage) {
  const cars = Array.from({ length: 6 }, (_, i) => at(road, fleet.car(i)));
  // Rehearsal draws all three levels once. Automatic LOD selection would
  // hide the near and middle buffers before the first upload.
  for (const car of cars) car.autoUpdate = false;
  const cages = cars.filter(car => car.name === 'hookCar');
  for (const car of cages) at(car,new T.PointLight(0xffad54,182,12),2.65,3.21,0);
  const gear = cars.map(runningGear);
  const nose = at(cars[0], new T.PointLight(0xffe5b8, 105, 14), -2, 1.3, 13);
  at(cars[0], new T.Mesh(new T.CircleGeometry(.71, 24),
    new T.MeshBasicMaterial({ color: 0xfff2d6 })), -2, 1.3, 10.86);
  return (now, eyeZ) => {
    const ride = site.ride;
    if (!ride) {
      for (const car of cars) car.visible = false;
      engine.w = 0;
      return false;
    }
    if (now === 0 && !ride.wagons[0].s) {
      // Give the driver actual fragments from each car finish before the
      // first approach. Rehearsal forces visibility but cannot move a mesh
      // that was parked a kilometre beyond the camera's far plane.
      cars.forEach((car,i) => car.position.set((i-3)*8,0,eyeZ+32+i*4));
    }
    const head = ride.s;
    const front = railAt(head);
    const strength = T.MathUtils.smoothstep(now - ride.called, 0, 5);
    const yaw = Math.atan2(front.dx, -front.dy);
    const sn = Math.sin(yaw), cs = Math.cos(yaw);
    axis.set(sn,-.028,cs).normalize();
    engine.set(front.x - 2 * cs + 11 * sn, 1.3, -front.y + 11 * cs + 2 * sn + Math.min(0, head),
      strength * (1 - T.MathUtils.smoothstep(head, WELL, WELL + 140)));
    for (let i = 0; i < cars.length; i++) {
      const body = ride.wagons[i], s = body.s;
      const car = cars[i];
      car.visible = s != null && s >= 0 && s < TURN + 148;
      if (!car.visible) continue;
      car.position.set(body.pos.x, 0, body.pos.z);
      const distance = Math.hypot(car.position.x-site.pilot.pos.x, car.position.z-eyeZ);
      gear[i](s, distance);
      const level = distance < 31 ? 0 : distance < 67 ? 1 : 2;
      for (let k = 0; k < car.levels.length; k++) car.levels[k].object.visible = k === level;
      car.rotation.set(0, Math.PI/2 - body.rot, 0);
    }
    cages.forEach((car,i) => {
      const p = car.position;
      cage[i].set(p.x,3.21,p.z,car.visible ? 1 : 0);
    });
    nose.intensity = 105 + 11 * Math.sin(now * 22);
    return now >= ride.called && head < 220;
  };
}
