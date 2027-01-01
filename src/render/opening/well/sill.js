// Stand-in chain and sill with the Cabinet's finished running gear.
import * as T from 'three';
import { at } from './kit.js';
import { works } from './works.js';
import { STEEL } from '../../arenaSets/foundrySteelSheet.js';

export function sill(root, k, site) {
  const gate = at(root, new T.Group(), 0, 0, -151);
  const pose = new T.Object3D();
  const line = works(gate, { ...k, lamps: [] });
  line.slab(k.hatch, 0x867866, 0, -8, 5, 31, 2, 40);
  const shutter = at(gate, new T.Group(), 0, 0, -14);
  const bars = works(shutter, { ...k, lamps: [] });
  for (let i = -7; i <= 7; i++) bars.beam(0x948575, i*2, 3, 0, .48, 20, 1, 0, STEEL.rail);
  for (const y of [-6, 1, 6, 12]) bars.beam(0xad783a, 0, y, 0, 30, .84, 1.7);
  bars.finish();
  const gear = new Map();
  function fit(name, side, x, y, z, yaw, roll, size) {
    if (!gear.has(name)) gear.set(name, []);
    pose.position.set(side * x, y, z);
    pose.rotation.set(0, side * yaw, roll, 'YXZ');
    pose.scale.setScalar(size);
    pose.updateMatrix();
    gear.get(name).push({ matrix: pose.matrix.clone(), id: 'sill/' + side });
  }
  for (const side of [-1, 1]) {
    line.fitting('sill/' + side);
    for (let i = 0; i < 6; i++) {
      const z = 22 - 8 * i;
      fit('rail', side, 13, 1.8, z, -Math.PI / 2, 0, 1);
      fit('rack', side, 13, 1.8, z + 1.2, -Math.PI / 2, 0, 1);
      fit('hose', side, 12.8, -5, z, Math.PI / 2, 0, 2.5);
      fit('rail', side, 15, -5, z, -Math.PI / 2, 0, 1);
      if (i < 4) fit('rail', side, 14, i * 8 + 4, -13, 0, -side * Math.PI / 2, 1);
      line.beam(0x89715b, side * 13, 2, z, 2.6, 10, 1, 0, STEEL.column);
      line.beam(0x46372c, side * 7, -6.9, z, 2, .55, 7.95, 0, STEEL.rail);
      line.pipe(0xdec7a1, side * 7, -6.54, z, 8, .33, 0, Math.PI / 2);
      for (let j = 0; j < 3; j++) {
        line.beam(0xb4a087, side * (6.1 + j * .19), -6.59, z, .07, .1, 6 + Math.sin(i + j));
      }
    }
    line.beam(0x775939, side * 13, 11.5, -12, 4, 5.3, 2, 0, STEEL.cheek);
    line.lamp(side * 13, 12, -10.9, 3.4, 3, 0xff6619);
    line.lamp(side * 13, 10.3, -10.9, 3.4, .22);
  }
  line.finish();
  for (const [name, parts] of gear) {
    const { geometry, material } = k.carriers[name];
    const batch = at(gate, new T.InstancedMesh(geometry, material, parts.length));
    batch.userData.tareParts = parts;
    parts.forEach((part, i) => {
      part.slot = i;
      batch.setMatrixAt(i, part.matrix);
    });
  }
  // Fat oval links alternate through the narrow side. A travelling bend
  // moves down each chain, leaving its top fixed to the lintel.
  const link = new T.TorusGeometry(.46, .126, 4, 10).scale(1, 1.86, 1);
  const curtain = at(gate, new T.InstancedMesh(link, k.wall, 13 * 15));
  curtain.instanceMatrix.setUsage(T.DynamicDrawUsage);
  curtain.frustumCulled = false;
  const last = new Float32Array(13).fill(-10);
  return now => {
    const p = site.pilot.pos;
    gate.visible = p.z > -260;
    if (!gate.visible) return;
    shutter.visible = !!site.well?.southClosed && !site.out;
    curtain.count = 0;
    for (let i = 0; i < 13; i++) {
      const x = (i - 6) * 2.12;
      const side = x < 0 ? -1 : 1;
      if (site.well?.mounts.get('sill/' + side)?.at != null) continue;
      const d = Math.hypot(p.x - x, p.z + 163);
      const push = 1 - T.MathUtils.smoothstep(d, 3, 13);
      if (push > .6) last[i] = now;
      const age = now - last[i];
      pose.position.set(x, 15, -12);
      pose.scale.setScalar(1);
      for (let j = 0; j < 15; j++) {
        const swing = Math.exp(-2 * age) * Math.sin(8 * age - .17 * j);
        const angle = .68 * push + swing * .22;
        pose.rotation.set(angle, j % 2 ? 1.42 : .15, side * angle * .8, 'ZXY');
        pose.updateMatrix();
        curtain.setMatrixAt(curtain.count++, pose.matrix);
        pose.translateY(-1.35);
      }
    }
    curtain.instanceMatrix.needsUpdate = true;
  };
}
