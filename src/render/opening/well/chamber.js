import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mountSectorLights } from '../../sectorPaletteRig.js';
import { trackBay } from '../../../features/tare/wellLayout.js';
import { sill } from './sill.js';
import { fallingIron } from './fallingIron.js';
import { carriers } from './carriers.js';
import { at } from './kit.js';
import { works } from './works.js';
import { stone } from './galleries.js';

export { stone };

// The impact knocks out the retaining bar. Furnace pressure still holds
// the two armoured leaves shut until the fire goes out.
function pressureDoor(scene, k) {
  const frame = at(scene, new T.Group(), 0, 0, -484);
  const heat = new T.MeshBasicMaterial({ color: 0xff580d });
  const red = new T.MeshBasicMaterial();
  const beacon = at(frame, new T.Mesh(new T.SphereGeometry(.94, 10, 6), red), 0, 12, 3);
  const leaves = [-1,1].map(side => {
    const leaf = at(frame, new T.Group(), side*12, 0, 0);
    const plates = works(leaf, k);
    for (let j=0; j<7; j++) {
      const y = j*4-11;
      const nick = .39*Math.sin(j*13+side);
      plates.beam(j%3 ? 0x998977 : 0xb57a3e, side*.2, y, nick, 23.7, 3.75, 2);
      plates.beam(0x493c32, 0, y-1.51, nick+1, 23.4, .41, .44);
      plates.slab(heat, 0xffffff, 0, y-2, -.74, 24, .64, .33);
      for (const x of [-9,7]) plates.beam(0xceb998, x, y+.76, nick+1, .56, .56, .54);
    }
    plates.beam(0x766755, side*4, 1, 1.64, 2, 27, 1);
    plates.beam(0xc58f43, -side*6, 1, 1.6, 1.35, 26, 1);
    plates.slab(heat, 0xffffff, -side*11.86, 1, -.9, .6, 26, .42);
    plates.finish();
    return { leaf, side };
  });
  return (site, now) => {
    const age = site.out ? now-site.out : 0;
    frame.visible = age < .86;
    if (!frame.visible) return;
    const opening = T.MathUtils.smoothstep(age, 0, .8);
    heat.color.setRGB(2.6+.4*Math.sin(now*11), .31, .02).multiplyScalar(1-opening);
    red.color.setRGB(.45+5*Math.max(0,Math.sin(now*7))**4, .02, .005);
    beacon.visible = !site.out;
    for (const { leaf, side } of leaves) {
      leaf.position.x = side*(12+opening*30);
      leaf.position.y = -opening*opening*(side>0 ? 12 : 6);
      leaf.rotation.z = side*opening*.36;
    }
  };
}

function slagBuckets(scene,k,site) {
  const loads = [...site.state.entities.values()].filter(b => b.kind === 'slag');
  const profile = [[.02,-.82],[.79,-.82],[.86,-.76],[.94,-.26],[1,.27],
    [1.055,.28],[1.055,.4],[1,.44],[.94,.41],[.89,-.24]];
  const shell = new T.LatheGeometry(profile.map(p => new T.Vector2(...p)),24);
  const pos = shell.attributes.position;
  for (let i=0;i<pos.count;i++) {
    const a = Math.atan2(pos.getX(i),pos.getZ(i));
    const dent = .11*Math.max(0,Math.cos(a-.7))**28;
    pos.setY(i,pos.getY(i)-dent+.018*Math.cos(5*a));
    pos.setZ(i,pos.getZ(i)-dent);
  }
  shell.computeVertexNormals();
  const parts = [shell,new T.TorusGeometry(.92,.044,5,24).rotateX(Math.PI/2).translate(0,-.36,0)];
  for (const s of [-1,1]) {
    parts.push(new T.BoxGeometry(.23,.5,.42).translate(s,.03,0));
    parts.push(new T.TorusGeometry(.16,.067,5,12).translate(s,.32,0));
    parts.push(new T.CylinderGeometry(.12,.12,.34,10).rotateZ(Math.PI/2).translate(s*1.13,0,0));
  }
  const tubs=at(scene,new T.InstancedMesh(mergeGeometries(parts),k.iron,loads.length));
  const pose=new T.Object3D();
  tubs.frustumCulled=false;
  return () => {
    tubs.count=0;
    for (const b of loads) {
      if (b.sunk || !site.state.entities.has(b.id)) continue;
      pose.position.copy(b.pos);
      pose.scale.setScalar(b.radius);
      pose.rotation.y=-b.rot+b.id*.36;
      pose.updateMatrix();
      tubs.setMatrixAt(tubs.count++,pose.matrix);
    }
    tubs.instanceMatrix.needsUpdate=true;
  };
}

export function chamber(scene, k, site) {
  const buckets=slagBuckets(scene,k,site);
  const burn = stone(scene, k, site);
  const shutter = pressureDoor(scene,k);
  const handle = carriers(scene, k, site);
  const rail = at(scene, new T.Group(), 0, 0, -325);
  const track = works(rail, k);
  for (let i = 0; i < 80; i++) {
    const { x, z, yaw, leg } = trackBay(i);
    track.fitting('track/' + i);
    track.origin(x, 14, z + 325, yaw);
    for (const z of [-3, 3]) track.pipe(0x938875, 0, 0, z, 10.5, 1.45);
    track.beam(0x6f665a, 0, -.8, 0, 1.3, 1.5, 9);
    track.fitting('leg/' + i);
    if (leg) track.beam(0x948473, 0, -48, 0, 11, 96, 14);
  }
  track.finish();
  k.machine(rail, 'gantry', 94, 16, 67, 63, 9, 9).rotation.y = -0.38;
  const bars = new T.InstancedMesh(new T.BoxGeometry(3.8, 1, 1.4), k.iron, 112);
  at(scene, bars);
  const { key, rim, hemisphere } = mountSectorLights(scene, {
    fog: 0x0a0806, fogDensity: .00064, key: 0xfff8ec, rim: 0xffd5a4,
    ambient: 0x847a68, fill: 0x644129,
  });
  hemisphere.color.setHex(0xffeddb);
  hemisphere.groundColor.setHex(0x865334);
  key.position.set(-100, 240, -395);
  at(scene, key.target, 0, 0, -325);
  key.castShadow = true;
  Object.assign(key.shadow.camera, { left: -215, right: 215, top: 218, bottom: -218, near: 1, far: 600 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.normalBias = .4;
  const crowd = new T.InstancedMesh(new T.BoxGeometry(1.1, .45, .6), k.white, 24);
  crowd.frustumCulled = false;
  const mat = new T.Matrix4();
  at(scene, crowd);
  const entry = sill(scene, k, site);
  const fall = site.well && fallingIron(scene, k, site);
  let last = 0, lastBar = -2;
  return (now, camera) => {
    handle(now - last);
    last = now;
    if (fall) fall(now, camera);
    entry(now);
    buckets();
    burn(site, now, camera);
    const dark = site.out && now - site.out > 0.85 && now - site.out < 3.85;
    const gain = dark ? 0.045 : 1;
    key.intensity = .84 * gain;
    rim.intensity = .32 * gain;
    hemisphere.intensity = .22 * gain;
    const world = scene.isScene ? scene : scene.parent;
    world.fog = scene.fog;
    world.environmentIntensity = .115 * gain;
    const gathering = site.out ? T.MathUtils.smoothstep(now - site.out, 3.85, 5.85)
      : Math.max(0, 1 - now / 5);
    crowd.count = Math.round(24 * gathering);
    for (let i = 0; i < crowd.count; i++) {
      const a = .24 + (i % 9) * .335 + .07 * Math.sin(i * 5.85);
      const step = (5 + 11 * gathering) * (.5 + .5 * Math.sin(i * 14.2 + now * .71));
      mat.makeScale(.6 + .38 * Math.cos(i), 1, .8);
      mat.setPosition((174 - step) * Math.cos(a), 2, -325 + (147 - step) * Math.sin(a));
      crowd.setMatrixAt(i, mat);
    }
    crowd.instanceMatrix.needsUpdate = true;
    shutter(site,now);
    rail.rotation.z = site.well?.tilt ? -site.well.side * .19 * T.MathUtils.smoothstep(now - site.well.tilt, 0, 1.4)
      : site.tornAt ? Math.min(0.08, (now - site.tornAt) * 0.08) : 0;
    const t = site.tornAt ? now - site.tornAt - 30 : -1;
    if (t < 0 && lastBar < 0 && lastBar !== -2) return;
    lastBar = Math.max(-1, t);
    for (let i = 0; i < 112; i++) {
      const u = T.MathUtils.smoothstep(t - i / 28, 0, 4);
      bars.setMatrixAt(i, mat.makeTranslation(143 + i % 8 * 4.3 - u * 43,
        -12 + 40 * Math.sin(Math.PI * u) - 63 * u, -330 + Math.floor(i / 8) * 2 - u * 54));
    }
    bars.instanceMatrix.needsUpdate = true;
    bars.computeBoundingSphere();
  };
}
