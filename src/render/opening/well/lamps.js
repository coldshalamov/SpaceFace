import * as T from 'three';
import { at } from './kit.js';
import { deckY } from './deck.js';

export function lightsAndContacts(root, k) {
  const lamp = at(root, new T.PointLight(0xffbb64, 0, 54));
  const plane = new T.PlaneGeometry().rotateX(-Math.PI / 2);
  const shade = at(root, new T.InstancedMesh(plane,
    new T.MeshBasicMaterial({ color: 0x0d0806, map: k.map, transparent: true, depthWrite: false }), 128));
  const pool = at(root, new T.InstancedMesh(plane,
    new T.MeshBasicMaterial({ color: 0xffd395, map: k.map, transparent: true, depthWrite: false,
      opacity: .56, blending: T.AdditiveBlending }), 10));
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
        float dust = .75 + .25 * sin(143. * v.y + 12. * sin(6.283 * v.x));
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
  const batches = [shade, pool, shafts];
  for (const batch of batches) batch.frustumCulled = false;
  function shadow(p, r) {
    if (shade.count >= 128) return;
    shade.setMatrixAt(shade.count++, matrix.makeScale(r * 6, 1, r * 4.8)
      .setPosition(p.x + 3, deckY + .28, p.z + 3));
  }
  function search(b, time) {
    const i = shafts.count;
    if (i >= 10) return;
    const a = b.rot + .29 * Math.sin(time * 1.3 + b.index);
    pose.position.set(b.pos.x + 5 * Math.cos(b.rot), 2, b.pos.z + 5 * Math.sin(b.rot));
    ray.set(46 * Math.cos(a), deckY - 2, 46 * Math.sin(a));
    const end = pose.position.clone().add(ray);
    pose.scale.set(12, ray.length(), 12);
    pose.quaternion.setFromUnitVectors(axis, ray.normalize());
    pose.updateMatrix();
    shafts.setMatrixAt(shafts.count++, pose.matrix);
    pool.setMatrixAt(pool.count++, matrix.makeScale(38, 1, 38).setPosition(end.x, deckY + .55, end.z));
    if (i < spots.length) {
      spots[i].position.copy(pose.position);
      spots[i].target.position.copy(end);
      spots[i].intensity = 9200;
    }
  }
  return {
    shadow, search,
    begin(site) {
      for (const batch of batches) batch.count = 0;
      for (const spot of spots) spot.intensity = 0;
      lamp.position.set(site.pot.pos.x, 9, site.pot.pos.z);
      lamp.intensity = site.out || site.pot.sunk ? 0 : 1100;
    },
    finish() {
      for (const batch of batches) {
        batch.visible = batch.count > 0;
        batch.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
