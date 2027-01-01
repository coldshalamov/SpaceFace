import * as T from 'three';
import { createFlipbookGeometry, createFlipbookMaterial } from '../../combat/flipbookSprites.js';
import { centre } from './bore.js';

// One pool for the sweating main, leaking paste line and air displaced by the shutter.
export function vapour(root, smoke) {
  const g = new T.InstancedBufferGeometry().copy(createFlipbookGeometry());
  const cloud = new T.Mesh(g, createFlipbookMaterial('smoke', smoke));
  cloud.frustumCulled = false;
  const field = (name, n) => {
    const attr = new T.InstancedBufferAttribute(new Float32Array(64 * n), n);
    attr.setUsage(T.DynamicDrawUsage);
    g.setAttribute('aSprite' + name, attr);
    return attr;
  };
  const at = field('Position', 3), size = field('Scale', 2), roll = field('Roll', 1);
  const color = field('Color', 3), alpha = field('Opacity', 1), phase = field('Phase', 2);
  root.add(cloud);
  return (now, z, lift, engine, pilot) => {
    let i = 0;
    function puff(t, x, y, depth, w, red, green, blue, opacity) {
      if (i >= 64 || depth < z + 1 || depth > z + 88) return;
      at.setXYZ(i, x, y, depth);
      size.setXY(i, w, .76 * w);
      roll.setX(i, i * 2.14 + .64 * t);
      color.setXYZ(i, red, green, blue);
      alpha.setX(i, opacity * Math.sin(Math.PI * t));
      phase.setXY(i, t, i * .37);
      i++;
    }
    for (let j = 0; j < 12; j++) {
      const t = (now * .38 + j / 12) % 1;
      puff(t, -7.35 + 7.4 * t, 5.48 + 1.48 * t, -1049 + 1.3 * Math.sin(t * 4.7),
        1.3 + 4 * t, .65, .29, .11, .32);
      if (lift > 0 && lift < 10) {
        puff(t, 2.76 * j - 15, -1.45 + t * 3, -1006 - 4 * t, 4 + 5 * t, .85, .79, .62,
          .5 * Math.sin(Math.PI * lift / 10));
      }
    }
    for (let j = 0; j < 7; j++) {
      const depth = -985 + j * 70;
      for (let k = 0; k < 8; k++) {
        const t = (now * .57 + k / 8) % 1;
        puff(t, centre(depth) + 20.3 - t * 6.2, 7.62 - Math.sin(t * 2.7) * 2.5, depth + 2.3 * t,
          1 + t * 4.5, .76, .85, .79, .38);
      }
    }
    if (pilot && z < -485 && z > -1005) {
      const speed = Math.min(1,Math.hypot(pilot.vel.x,pilot.vel.z)/38);
      for (let k=0;k<8;k++) {
        const t=(now*1.7+k*.125)%1;
        puff(t,pilot.pos.x-pilot.vel.x*t*.17+Math.sin(k*13)*(1+t*3),
          -3.34+t*1.38,pilot.pos.z-pilot.vel.z*t*.17,1.7+3*t,.52,.37,.2,.31*speed);
      }
    }
    if (engine?.w > 0) {
      for (let j=0;j<12;j++) {
        const t=(now*.43+j*.173)%1;
        puff(t,centre(z)+13*Math.sin(j*11.7),14-t*t*13,z+26+j*4,
          .78+4*t,.84,.71,.54,engine.w*.48);
      }
      // Each joint sheds once as the pressure wave reaches it. Leave the
      // falling dust at that joint while the carriages go past underneath.
      for (let j = 0; j < 104; j++) {
        const depth = -1000 + j * 5;
        if (i >= 64 || depth < z - 24 || depth > z + 88) continue;
        const ore = j % 2 === 0;
        const t = (engine.z - depth + (ore ? -18 : 74)) / (ore ? 146 : 99);
        if (t <= 0 || t >= 1) continue;
        const x = centre(depth) + (ore ? -12 + t * 9 : -17 + 3 * Math.sin(j * 4.2));
        puff(t, x, ore ? -2 + 4 * t : 4 - 6 * t * t, depth + (ore ? 24 : 5) * t, ore ? 4 + 10 * t : 1.3 + t * 3,
          .92, .81, .61, engine.w * (ore ? .36 : .64));
      }
    }
    cloud.visible = i > 0;
    g.instanceCount = i;
    for (const attr of [at, size, roll, color, alpha, phase]) attr.needsUpdate = true;
  };
}
