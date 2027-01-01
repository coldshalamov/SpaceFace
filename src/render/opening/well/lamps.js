import * as T from 'three';
import { at } from './kit.js';
import { deckY } from './deck.js';

export function lightsAndContacts(root, k) {
  const lamp = at(root, new T.PointLight(0xffbb64, 0, 32));
  const plane = new T.PlaneGeometry().rotateX(-Math.PI / 2);
  const shade = at(root, new T.InstancedMesh(plane,
    new T.MeshBasicMaterial({ color: 0x0d0806, map: k.map, transparent: true, depthWrite: false }), 128));
  const cone = new T.ConeGeometry(1, 1, 16, 1, true).translate(0, -.5, 0);
  const shafts = at(root, new T.InstancedMesh(cone, new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    vertexShader: `varying vec2 v;
      void main(){
        v = uv;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `varying vec2 v;
      void main(){
        float dust = .82 + .18 * fract(sin(dot(floor(gl_FragCoord.xy), vec2(17.7, 91.1))) * 43758.);
        gl_FragColor = vec4(1.,.81,.53, dust * (.035+.32*pow(v.y,4.)) * smoothstep(0.,.3,v.y));
      }`,
  }), 10));
  const spots = Array.from({ length: 2 }, () => {
    const spot = at(root, new T.SpotLight(0xffe5b9, 0, 97, .23, .57));
    at(root, spot.target);
    return spot;
  });
  const pose = new T.Object3D(), axis = new T.Vector3(0, -1, 0), ray = new T.Vector3();
  const matrix = new T.Matrix4();
  const batches = [shade, shafts];
  for (const batch of batches) batch.frustumCulled = false;
  function shadow(p, r) {
    if (shade.count >= 128) return;
    const angle = Math.atan2(p.z + 300, p.x - 70);
    matrix.makeRotationY(-angle).scale(ray.set(r * 7, 1, r * 4.8));
    shade.setMatrixAt(shade.count++, matrix.setPosition(p.x + r * Math.cos(angle),
      deckY + .28, p.z + r * Math.sin(angle)));
  }
  function search(b, time) {
    const i = shafts.count;
    if (i >= spots.length) return;
    const a = b.rot + .29 * Math.sin(time * 1.3 + b.index);
    pose.position.set(b.pos.x + 5 * Math.cos(b.rot), 2, b.pos.z + 5 * Math.sin(b.rot));
    ray.set(46 * Math.cos(a), deckY - 2, 46 * Math.sin(a));
    const end = pose.position.clone().add(ray);
    pose.scale.set(12, ray.length(), 12);
    pose.quaternion.setFromUnitVectors(axis, ray.normalize());
    pose.updateMatrix();
    shafts.setMatrixAt(shafts.count++, pose.matrix);
    spots[i].position.copy(pose.position);
    spots[i].target.position.copy(end);
    spots[i].intensity = 5700;
  }
  return {
    shadow, search, spots,
    cab(point, pilot) {
      if (point.distanceToSquared(pilot) > 34 ** 2) return;
      lamp.position.copy(point);
      lamp.distance = 13;
      lamp.intensity = 68;
    },
    begin(site, now) {
      lamp.distance = 32;
      for (const batch of batches) batch.count = 0;
      for (const spot of spots) spot.intensity = 0;
      const source = site.hall ? site.pilot : site.pot;
      const sill = !site.hall && site.pilot.pos.z > -191;
      if (sill) lamp.position.set(5, 2, -165);
      else lamp.position.set(source.pos.x, 9, source.pos.z);
      lamp.intensity = site.hall ? 460 : site.out || site.pot.sunk ? 0 : sill ? 1320 + 120 * Math.sin(now * 2.35) : 630;
    },
    finish() {
      for (const batch of batches) {
        batch.visible = batch.count > 0;
        batch.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
