import * as T from 'three';
import { mountSectorLights } from '../../sectorPaletteRig.js';
import { at, block, drum } from './kit.js';
import { works } from './works.js';
import { stone } from './galleries.js';

export { stone };

export function chamber(scene, k, site) {
  const burn = stone(scene, k, site);
  const door = at(scene, new T.Group(), 0, 0, -485);
  k.machine(door, 'wall', 0, 0, 0, 46, 24, 10);
  for (let i = -5; i <= 5; i++) {
    block(door, k.yellow, i * 4, 13, 0, 2.5, 1, 9).rotation.y = -0.4;
  }
  block(door, k.white, 0, 13, 5, 43, 0.7, 0.7);
  for (const side of [-1, 1]) {
    drum(scene, k.dark, side * 60, 0, -467, 9, 13);
    drum(scene, k.iron, side * 60, 7, -467, 7, 3);
    block(scene, k.wall, side * 60, 9, -467 + side * 9, 4, 4, 17);
    block(scene, k.white, side * 60, 12, -467, 4, 1, 1);
  }
  const rail = at(scene, new T.Group(), 0, 0, -325);
  const track = works(rail, k);
  for (let i = 0; i < 80; i++) {
    const a = i * Math.PI / 40;
    track.origin(127 * Math.sin(a), 14, 127 * Math.cos(a), a);
    for (const z of [-3, 3]) track.pipe(0x938875, 0, 0, z, 10.5, 1.45);
    track.beam(0x6f665a, 0, -.8, 0, 1.3, 1.5, 9);
    if (i % 20 === 5) track.beam(0x948473, 0, -48, 0, 11, 96, 14);
  }
  track.finish();
  k.machine(rail, 'gantry', 94, 16, 67, 63, 9, 9).rotation.y = -0.38;
  const bars = new T.InstancedMesh(new T.BoxGeometry(3.8, 1, 1.4), k.iron, 112);
  at(scene, bars);
  const { key, rim, hemisphere } = mountSectorLights(scene, {
    fog: 0x1a100b, fogDensity: .00064, key: 0xffe4be, rim: 0xffbf76,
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
  const crowd = new T.InstancedMesh(new T.BoxGeometry(1.3, .52, .84), k.white, 180);
  const mat = new T.Matrix4();
  const lampsByHeight = [];
  for (let i = 0; i < 180; i++) {
    const file = Math.floor(i / 20);
    const a = (file - 4.5) * 0.34 + 1.57 + (i % 5 - 2) * 0.025;
    const inset = Math.floor(i % 20 / 5) * 4.5;
    lampsByHeight.push({ x: (174 - inset) * Math.cos(a), z: -325 + (147 - inset) * Math.sin(a) });
  }
  lampsByHeight.sort((a, b) => a.z - b.z).forEach(({ x, z }, i) => {
    crowd.setMatrixAt(i, mat.makeTranslation(x, 2, z));
  });
  at(scene, crowd);
  return now => {
    burn(site, now);
    const dark = site.out && now - site.out > 0.85 && now - site.out < 3.85;
    const gain = dark ? 0.045 : 1;
    key.intensity = 1.35 * gain;
    rim.intensity = .65 * gain;
    hemisphere.intensity = .51 * gain;
    scene.environmentIntensity = .23 * gain;
    crowd.count = site.out ? Math.round(180 * T.MathUtils.smoothstep(now - site.out, 3.85, 5.85))
      : Math.round(Math.max(0, 1 - now / 5) * 180);
    const third = site.doors[2];
    if (third.broken) {
      door.visible = third.panel?.life > 0;
      if (door.visible) {
        door.position.copy(third.panel.pos);
        door.rotation.x = (now - third.at) * 3;
        door.rotation.y = third.panel.rot;
      }
    }
    rail.rotation.z = site.tornAt ? Math.min(0.08, (now - site.tornAt) * 0.08) : 0;
    const t = site.tornAt ? now - site.tornAt - 30 : -1;
    for (let i = 0; i < 112; i++) {
      const u = T.MathUtils.smoothstep(t - i / 28, 0, 4);
      bars.setMatrixAt(i, mat.makeTranslation(143 + i % 8 * 4.3 - u * 43,
        -12 + 40 * Math.sin(Math.PI * u) - 63 * u, -330 + Math.floor(i / 8) * 2 - u * 54));
    }
    bars.instanceMatrix.needsUpdate = true;
    bars.frustumCulled = false;
  };
}
