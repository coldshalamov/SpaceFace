import * as T from 'three';
import { rack } from './rack.js';
import { distantDrones } from './rackDrones.js';
import { at } from '../well/kit.js';
import { HELIOS_ORBIT } from '../../deepFieldDesign.js';
import { people as workersInSuits } from '../people.js';

function rescue(room, people, camera) {
  // Keep the line's original clip frame. The suit origin is 14 cm forward of it.
  const loop = new T.TorusGeometry(.045,.011,4,8).translate(0,-.36,-.3);
  const crew = at(room, new T.InstancedMesh(loop, new T.MeshStandardMaterial({
    color: 0xb89358, metalness: .72, roughness: .46,
  }), 8));
  crew.name = 'linked-workers';
  crew.frustumCulled = false;
  const suit = new T.Matrix4(), carrier = new T.Matrix4();
  const offset = new T.Matrix4().makeTranslation(0,-.36,-.16);
  const rider = new T.Matrix4().makeTranslation(0,.146,-.378);
  const actions = ['drift', 'carry', 'rider', 'line', 'line', 'drift', 'lamp', 'drift'];
  room.add(people.root);
  const pose = new T.Object3D(), centre = new T.Vector3(), belt = new T.Vector3(), previous = new T.Vector3();
  const points = new T.BufferAttribute(new Float32Array(6 * 8 * 2 * 3), 3);
  const lines = at(room, new T.LineSegments(new T.BufferGeometry(), new T.LineBasicMaterial({ color: 0x957c51 })));
  lines.name = 'belt-lines';
  lines.geometry.setAttribute('position', points);
  lines.frustumCulled = false;
  const offsets = [[-2,-1,1], [0,.2,0], [0,.84,.64], [2.1,-1.6,-1],
    [-2.7,.4,1.7], [-1,-1.6,0], [1,.5,-.6], [3,1.4,-2.2]];
  return (h, now) => {
    crew.count = 0;
    lines.geometry.setDrawRange(0, 0);
    people.begin(camera, true);
    if (!h.outside) return people.finish();
    let n = 0, count = 0;
    for (let row = 0; row < 2; row++) {
      const t = now - h.outside - .7 - 1.5 * row;
      if (t < 0) continue;
      const side = row ? -1 : 1;
      const travel = 1 - Math.exp(-t * .18);
      centre.set(side * (9 + travel * 9), 2 + 8 * row - travel * 6, -1242 - travel * (110 - row * 41));
      for (let i = 0; i < 4 && count < h.freed; i++) {
        const id = count++, swing = t * .56 - i * .74 + row;
        pose.position.fromArray(offsets[id]).applyAxisAngle(T.Object3D.DEFAULT_UP, .24*t).add(centre);
        pose.rotation.set(.43 * Math.sin(swing), Math.PI + .64 * Math.sin(swing), side * .28 + .7 * Math.cos(swing), 'YXZ');

        if (id === 6) pose.rotation.y = Math.PI + .8 * T.MathUtils.smoothstep(t, 3, 5);
        pose.updateMatrix();
        if (id === 1) carrier.copy(pose.matrix);
        if (id === 2) pose.matrix.multiplyMatrices(carrier,rider);
        belt.set(0,-.36,-.3).applyMatrix4(pose.matrix);
        if (i) for (let j = 0; j < 8; j++) for (let end = 0; end <= 1; end++) {
          const f = (j + end) / 8;
          const p = pose.position.lerpVectors(previous, belt, f);
          points.setXYZ(n++, p.x, p.y - .58*Math.sin(Math.PI*f), p.z);
        }
        previous.copy(belt);
        crew.setMatrixAt(crew.count++, pose.matrix);
        people.put(id, suit.multiplyMatrices(pose.matrix,offset), actions[id], t);
      }
    }
    people.finish();
    crew.instanceMatrix.needsUpdate = true;
    lines.geometry.setDrawRange(0, n);
    points.needsUpdate = true;
  };
}

export async function outbound(scene, kit, site, drone, camera, stock = drone) {
  const room = at(scene, new T.Group());
  room.visible = false;
  const inside = await rack(room, kit, kit.people, camera, site);
  const family = kit.breachPeople ?? await workersInSuits(null);
  const workers = rescue(room, family, camera);
  const space = await new T.TextureLoader().loadAsync('./assets/background/deep-sky/sky-helios-sundered-orbit.png');
  space.colorSpace = T.SRGBColorSpace;
  space.repeat.y = HELIOS_ORBIT.originalHeight / HELIOS_ORBIT.height;
  space.offset.y = 1 - space.repeat.y;
  const background = scene.background;
  // Fixed directions in the sky beyond the lock. No simulation draws.
  const stars = new T.BufferGeometry(), xyz = [], light = [];
  for (let i = 1; i <= 3100; i++) {
    const x = (i * .754877666 % 1 - .5) * 920;
    const y = (i * .569840291 % 1 - .5) * 570;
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
  const haze = new T.FogExp2(0x715342, .0023);
  stock.root.updateMatrixWorld(true);
  const fleet = stock.root.clone();
  fleet.updateMatrixWorld(true);
  fleet.traverse(m => { if (inside.lod[m.name]) m.geometry = inside.lod[m.name]; });
  const cans = distantDrones(fleet, 2).map(p => at(room, new T.InstancedMesh(p.geometry, p.material, 54)));
  const bounds = new T.Sphere(new T.Vector3(), 4), view = new T.Frustum(), vp = new T.Matrix4();
  const bulbs = at(room, new T.InstancedMesh(new T.SphereGeometry(.32, 8, 5), kit.white, 54));
  const pose = new T.Object3D(), gains = new Array(6);
  function draw(now) {
    room.visible = true;
    const h = site.hall;
    workers(h, now);
    const outside = h.outside;
    if (outside) {
      const coast = T.MathUtils.clamp((now - outside) / 1.45, 0, 1);
      drone.root.rotation.z = -5.1 * (1 - coast) ** 2;
      drone.root.rotation.x = .53 * (1 - coast) - 1.87 * coast;
      key.position.set(-85, 42, -22);
    }
    scene.background = outside ? space : background;
    haze.density = h.open ? 0 : .0023;
    scene.fog = haze;
    skyfield.visible = !!h.open;
    skyfield.position.copy(camera.position);
    skyfield.quaternion.copy(camera.quaternion);
    skyfield.material.opacity = T.MathUtils.smoothstep(-camera.position.z, 1249, 1270);
    const lid = h.open ? .14 + .86 * T.MathUtils.smoothstep(now - h.open, 0, 1.6) : h.dent ? .14 : .046;
    const e = site.bursts.at(-1);
    if (e) flash.position.set(e.x, (e.y || 0) + 2, e.z + 2);
    flash.color.setHex(e?.make && now - e.at < .1 ? 0xf3f7ff : 0xffc780);
    // During the fold a succession of sockets tears within metres of the eye.
    const energy = e?.make === 'front' ? 1150 : 8600;
    flash.intensity = e ? energy * Math.exp(-16 * (now - e.at)) : 0;
    if (outside) {
      flash.position.set(-5, 0, -1219);
      flash.color.setHex(0xff6a28);
      flash.intensity = 8200 + 1800 * Math.sin(now * 22);
    }
    const lit = h.bays.filter(t => !t.failing).length / 54;
    sky.intensity = .58 + .21 * lit;
    key.intensity = outside ? 1.55 : .73 + lit * .25 + lid * 3;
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
      if (tin.safe === false) return;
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
  return Object.assign(draw, { room, space, cans, haze, dispose() {
    if (scene.background === space) scene.background = background;
    family.dispose();
    space.dispose();
    return inside.dispose();
  } });
}
