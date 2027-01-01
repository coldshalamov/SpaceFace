import * as T from 'three';
import { rack } from './rack.js';
import { distantDrones } from './rackDrones.js';
import { at } from '../well/kit.js';
import { HELIOS_ORBIT } from '../../deepFieldDesign.js';

export async function outbound(scene, kit, site, drone, camera) {
  const room = at(scene, new T.Group());
  room.visible = false;
  const inside = await rack(room, kit, kit.people, camera, site);
  const space = await new T.TextureLoader().loadAsync('./assets/background/deep-sky/sky-helios-sundered-orbit.png');
  space.colorSpace = T.SRGBColorSpace;
  space.repeat.y = HELIOS_ORBIT.originalHeight / HELIOS_ORBIT.height;
  space.offset.y = 1 - space.repeat.y;
  const background = scene.background;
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
  const fire = at(room, new T.PointLight(0xff6a28, 0, 95));
  const alarm = at(room, new T.PointLight(0xff3413, 0, 100));
  const haze = new T.FogExp2(0x715342, .0023);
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
    const h = site.hall;
    const outside = h.open && camera.position.z < -1335;
    scene.background = outside ? space : background;
    scene.fog = h.open ? null : haze;
    skyfield.visible = !!h.open;
    skyfield.position.copy(camera.position);
    skyfield.quaternion.copy(camera.quaternion);
    skyfield.material.opacity = T.MathUtils.smoothstep(-camera.position.z, 1249, 1270);
    const lid = h.open ? .14 + .86 * T.MathUtils.smoothstep(now - h.open, 0, 1.6) : h.dent ? .14 : .046;
    const e = site.bursts.at(-1);
    if (e) flash.position.set(e.x, (e.y || 0) + 2, e.z + 2);
    flash.color.setHex(e?.make && now - e.at < .1 ? 0xd7eeff : 0xffc780);
    flash.intensity = e ? 8600 * Math.exp(-16 * (now - e.at)) : 0;
    const vent = h.vents.at(-1);
    if (vent) fire.position.set(vent.x * .85, vent.y + 4, vent.z + 8);
    fire.intensity = vent ? (16000 + 3900 * Math.sin(now * 27)) * Math.exp((vent.at - now) * .4) : 0;
    alarm.position.set(90 * Math.sin(now * 2.4), 12, site.pilot.pos.z - 32);
    alarm.intensity = h.release && !h.open ? 18500 : 0;
    if (outside) {
      fire.position.set(0, 2, -1263);
      fire.intensity = 32000 + 9400 * Math.sin(now * 22);
    }
    const lit = h.bays.filter(t => !t.failing).length / 54;
    sky.intensity = .58 + .21 * lit;
    key.intensity = .73 + lit * .25 + lid * 3;
    scene.environmentIntensity = .24 + .08 * lit + lid * .3;
    for (let i = 0; i < 6; i++) {
      let count = 0;
      for (let j = 0; j < 8; j++) if (!h.bays[i * 9 + j].failing) count++;
      gains[i] = count / 8;
    }
    const age = e ? now - e.at : 2;
    inside.root.position.y = Math.sin(age * 53) * Math.exp(-age * 12) * .24;
    const kick = now - (h.glance || h.braced || -10);
    inside.root.position.y += .3 * Math.sin(38 * kick) * Math.exp(-10 * kick);
    inside.step(now, gains, innerHeight, lid);
    view.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let visible = 0;
    h.tins.forEach((tin, i) => {
      const s = Math.sign(tin.x);
      const a = tin.clear;
      pose.position.set(tin.x, (tin.lift || 0) - a * (i % 5 * 2), tin.z);
      bounds.center.copy(pose.position);
      if (!view.intersectsSphere(bounds)) return;
      pose.rotation.set(0, -Math.PI / 2 - s * a * 1.56, a * .24 + (tin.spin || 0));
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
  return Object.assign(draw, { dispose() {
    if (scene.background === space) scene.background = background;
    space.dispose();
    return inside.dispose();
  } });
}
