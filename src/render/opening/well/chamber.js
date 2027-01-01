import * as T from 'three';
import { mountSectorLights } from '../../sectorPaletteRig.js';
import { trackBay } from '../../../features/tare/wellLayout.js';
import { sill } from './sill.js';
import { fallingIron } from './fallingIron.js';
import { carriers } from './carriers.js';
import { at } from './kit.js';
import { works } from './works.js';
import { stone } from './galleries.js';

export { stone };

export function chamber(scene, k, site) {
  const burn = stone(scene, k, site);
  const door = at(scene, new T.Group(), 0, 0, -485);
  k.machine(door, 'wall', 0, 0, 0, 46, 24, 10);
  const teeth = works(door, k);
  for (let i = -5; i <= 5; i++) {
    teeth.fitting('gate/tooth/' + (i + 5));
    teeth.slab(k.yellow, 0xffffff, i * 4, 13, 0, 2.5, 1, 9, -.4);
  }
  teeth.fitting('gate/light');
  teeth.slab(k.white, 0xffffff, 0, 13, 5, 43, .7, .7);
  teeth.finish();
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
    const third = site.doors[2];
    if (third.broken) {
      door.visible = third.panel?.life > 0;
      if (door.visible) {
        door.position.copy(third.panel.pos);
        door.rotation.x = (now - third.at) * 3;
        door.rotation.y = third.panel.rot;
      }
    }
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
