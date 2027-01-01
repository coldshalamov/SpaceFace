import * as T from 'three';
import { rack } from './rack.js';
import { distantDrones } from './rackDrones.js';
import { at } from '../well/kit.js';

export async function outbound(scene, kit, site, drone, camera) {
  const room = at(scene, new T.Group());
  room.visible = false;
  const inside = await rack(room, kit, kit.people, camera, site);
  // Fixed directions in the sky beyond the lock. No simulation draws.
  const stars = new T.BufferGeometry(), xyz = [], light = [];
  for (let i = 1; i <= 3100; i++) {
    const x = (i * .754877666 % 1 - .5) * 920;
    const y = (i * .569840291 % 1 - .5) * 570 - 170;
    const flux = .14 + 2.8 * Math.pow(Math.abs(Math.sin(i * 94.17)), 70);
    xyz.push(x, y, -490);
    light.push(flux, flux * (.96 + .12 * Math.sin(i)), flux * (1 + .28 * Math.cos(i)));
  }
  stars.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  stars.setAttribute('color', new T.Float32BufferAttribute(light, 3));
  const skyfield = at(room, new T.Points(stars, new T.PointsMaterial({
    vertexColors: true, size: 1.2, sizeAttenuation: false, transparent: true, depthWrite: false,
  })));
  const sky = at(room, new T.HemisphereLight(0xffd6a1, 0xae4113, .38));
  const key = at(room, new T.DirectionalLight(0xffecd4), 0, 30, -90);
  const flash = at(room, new T.PointLight(0xffc780, 0, 38));
  drone.root.updateMatrixWorld(true);
  const fleet = drone.root.clone();
  fleet.updateMatrixWorld(true);
  fleet.traverse(m => { if (inside.lod[m.name]) m.geometry = inside.lod[m.name]; });
  const cans = distantDrones(fleet, 2).map(p => at(room, new T.InstancedMesh(p.geometry, p.material, 54)));
  const bounds = new T.Sphere(new T.Vector3(), 4), view = new T.Frustum(), vp = new T.Matrix4();
  const bulbs = at(room, new T.InstancedMesh(new T.SphereGeometry(.32, 8, 5), kit.white, 54));
  const pose = new T.Object3D(), gains = new Array(6);
  function draw(now) {
    room.visible = true;
    scene.fog = null;
    const h = site.hall;
    skyfield.visible = !!h.open;
    skyfield.position.copy(camera.position);
    skyfield.material.opacity = T.MathUtils.smoothstep(-camera.position.z, 1249, 1270);
    const lid = h.open ? .14 + .86 * T.MathUtils.smoothstep(now - h.open, 0, 1.6) : h.dent ? .14 : .046;
    const e = site.bursts.at(-1);
    if (e) flash.position.set(e.x, (e.y || 0) + 2, e.z + 2);
    flash.color.setHex(e?.make === 'bay' && now - e.at < .018 ? 0xf4f8ff : 0xffc780);
    flash.intensity = e ? 4600 * Math.exp(-22 * (now - e.at)) : 0;
    const lit = h.bays.filter(t => !t.failing).length / 54;
    sky.intensity = .08 + .46 * lit;
    key.intensity = .13 + lit * .52 + lid * 3;
    scene.environmentIntensity = .046 + .19 * lit + lid * .3;
    for (let i = 0; i < 6; i++) {
      let count = 0;
      for (let j = 0; j < 8; j++) if (!h.bays[i * 9 + j].failing) count++;
      gains[i] = count / 8;
    }
    const age = e ? now - e.at : 2;
    inside.root.position.y = Math.sin(age * 53) * Math.exp(-age * 12) * .24;
    inside.step(now, gains, innerHeight, lid);
    view.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let visible = 0;
    h.tins.forEach((tin, i) => {
      const s = Math.sign(tin.x);
      const a = tin.clear;
      pose.position.set(tin.x, -a * (i % 5 * 2), tin.z);
      bounds.center.copy(pose.position);
      if (!view.intersectsSphere(bounds)) return;
      pose.rotation.set(0, -Math.PI / 2 - s * a * 1.56, a * .24);
      pose.updateMatrix();
      for (const batch of cans) batch.setMatrixAt(visible, pose.matrix);
      pose.position.y += 1.4;
      pose.updateMatrix();
      bulbs.setMatrixAt(visible++, pose.matrix);
    });
    for (const batch of [...cans, bulbs]) {
      batch.count = visible;
      batch.frustumCulled = false;
      batch.instanceMatrix.needsUpdate = true;
    }
  }
  return Object.assign(draw, { dispose: inside.dispose });
}
