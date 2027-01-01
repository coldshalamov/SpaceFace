import * as T from 'three';
import { at, block, lit, mesh, paint, ring } from '../well/kit.js';

export function lettering(root, text, x, y, z, w, h, color = '#d9d7cb', bg) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(96 * w / h);
  c.height = 96;
  const g = c.getContext('2d');
  if (bg) {
    g.fillStyle = bg;
    g.fillRect(0, 0, c.width, 96);
  }
  g.fillStyle = color;
  g.textAlign = 'center';
  g.font = '900 83px monospace';
  g.fillText(text, c.width / 2, 76, c.width - 6);
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  const label = mesh(root, new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map, transparent: true }), x, y, z);
  label.rotation.x = -Math.PI / 2;
  return label;
}

function lockers(scene, k) {
  // 216 drawers on each long wall and 90 on each short wall. Three disused courses below.
  const banks = [[0, -1245, 0, 18, 12], [0, -1065, Math.PI, 18, 12],
    [120, -1155, -Math.PI / 2, 10, 9], [-120, -1155, Math.PI / 2, 10, 9]];
  const shells = at(scene, new T.InstancedMesh(new T.BoxGeometry(8.6, 4.8, 3.3), k.iron, 780));
  const holes = at(scene, new T.InstancedMesh(new T.BoxGeometry(5.7, 3.2, 3.6), paint(0x090c10), 780));
  const stars = at(scene, new T.InstancedMesh(new T.SphereGeometry(0.41, 6, 4), lit(0x83c7e7), 612));
  const pose = new T.Object3D();
  let i = 0, n = 0;
  for (const [x, z, angle, cols, rows] of banks) {
    for (let j = 0; j < rows + 3; j++) for (let col = 0; col < cols; col++) {
      const u = (col - (cols - 1) / 2) * (cols === 18 ? 12.5 : 16);
      pose.rotation.y = angle;
      pose.position.set(x + u * Math.cos(angle), -5 - j * 5.25, z - u * Math.sin(angle));
      pose.translateZ(2);
      pose.updateMatrix();
      shells.setMatrixAt(i, pose.matrix);
      pose.translateZ(0.48);
      pose.updateMatrix();
      holes.setMatrixAt(i++, pose.matrix);
      if (j >= rows || (z === -1245 && j < 3)) continue;
      pose.translateZ(2);
      pose.updateMatrix();
      stars.setColorAt(n, new T.Color().setScalar(0.12 + (i * 37 % 17) / 27));
      stars.setMatrixAt(n++, pose.matrix);
    }
  }
  stars.count = n;
}

export function shaft(root, k, site) {
  lockers(root, k);
  const cold = paint(0x46544e), off = lit(0x211a11);
  const rows = [];
  for (let i = 0; i < 6; i++) {
    const z = -1163.35 + i * 7;
    const row = at(root, new T.Group(), 77, -3, z);
    block(row, k.iron, 0, 0, 0, 79, 0.9, 0.75);
    const strip = lit(0xffa53a);
    for (let j = 0; j < 9; j++) {
      block(row, j === 8 ? off : strip, j * 8 - 28.35, 0.5, 0, 1.45, 0.14, 0.2);
    }
    const pool = k.pool(row, 0xff922c, -1, 0.7, 0, 100);
    pool.scale.y = 0.17;
    rows.push({ row, strip, pool });
  }
  for (let i = 0; i < 4; i++) {
    const x = 41 + i * 24;
    block(root, k.dark, x, -7, -1193, 2.2, 4, 146);
    block(root, k.iron, x, -4.8, -1193, 0.57, 0.38, 146);
  }
  const slot = at(root, new T.Group(), 119, 0, -1125);
  block(slot, k.iron, 1, 0, 0, 5.1, 1, 6.4);
  block(slot, lit(0x050809), 1, 0.6, 0, 4.4, 0.2, 5.6);
  lettering(slot, '613', 0, 0.83, -1.9, 2.3, 1, '#958777').rotation.z = 0.09;
  ring(slot, k.wall, -0.45, 0.9, 1.5, 0.4, 0.08);
  ring(slot, k.yellow, 0.6, 0.8, 1.3, 0.34, 0.044);
  lettering(slot, 'CARRY', 0.65, 0.91, 1.8, 1.8, 0.53, '#24201e', '#948065').rotation.z = -0.13;
  const leaves = [];
  for (const sign of [-1, 1]) {
    const leaf = at(root, new T.Group(), sign * 40, 0, -1290);
    block(leaf, cold, 0, -1, 0, 80, 14, 90);
    for (let i = -4; i <= 4; i++) {
      block(leaf, k.iron, 0, 6.3, i * 10, 80, 1, 9.3);
      block(leaf, k.yellow, sign * -39, 7, i * 10, 2, 0.7, 7);
    }
    leaves.push({ sign, leaf });
    k.machine(root, 'wall', sign * 27, -7, -1065, 35, 22, 9);
    block(root, k.amber, sign * 9.6, 4.3, -1065, 1, 0.5, 7);
    k.pool(root, 0xffa53a, sign * 9, 5, -1066, 24);
  }
  const crack = at(root, new T.Group(), 0, -2, -1248);
  block(crack, lit(0x203241), 0, 0, -38, 24, 1, 90);
  for (let i = 0; i < 43; i++) block(crack, k.white, i * 37.1 % 22 - 11, 1, -i * i % 72, 0.32, 0.1, 0.32);
  block(crack, k.white, 0, 1, 3, 24, 1, 1);
  const spill = k.pool(crack, 0xcce9ff, 0, 1.8, 4, 116);
  spill.scale.y = 0.61;
  lettering(root, 'NEAREST RING 19 DAY', 0, -15, -1231, 51, 4, '#9c9a8c');
  // The light lands on the bottom, passing behind the gallery.
  const daylight = k.pool(root, 0xd6ebff, 0, -83, -1210, 320);
  daylight.scale.x = 0.28;
  const guard = at(root, new T.Group(), -69, 1, -1214);
  k.hull(guard, 'guard');
  block(guard, k.white, 6, 3, 0, 1.2, 0.4, 1.2);
  const arch = at(root, new T.Group(), 19, 4.3, -1067);
  for (let i = 1; i <= 3; i++) {
    for (let j = 0; j < i; j++) block(arch, k.white, j * 2, 0, i * 2, 1, 0.12, 1.5);
    block(arch, k.white, i - 1, 0, 2 * i, 2 * i - 1, 0.1, 0.14);
    if (i < 3) lettering(arch, '✓', 7, 0.1, i * 2, 2, 2);
  }
  block(arch, lit(0xb12e1e), 2, 0.25, 6, 7, 0.1, 0.52).rotation.y = 0.28;
  lettering(root, 'THIS SHIFT    THIS YEAR    NEVER', -21, 4.4, -1065, 19, 1.3);
  const bet = ring(root, k.wall, -27, 4.8, -1067, 0.51, 0.14);
  for (let j = 0; j < 15; j++) ring(root, k.iron, -14 + Math.sin(j), 4.5 + j * 0.13, -1067 + Math.cos(j), 0.6, 0.13);
  return now => {
    const c = site.cabinet;
    if (!c) return;
    bet.visible = c.washer;
    guard.rotation.y = -0.7 - Math.min(18, now) * 0.005;
    crack.visible = c.lid > 0;
    spill.material.opacity = c.lid * 2;
    daylight.material.opacity = c.lid * 1.28;
    for (const { sign, leaf } of leaves) leaf.position.x = sign * (40 + 12 * c.lid);
    rows.forEach(({ row, strip, pool }, i) => {
      const t = c.phase === 'lamps' ? now - c.at - i * 0.15 : 2;
      const f = t < 0.05 ? 0.4 : t < 0.11 ? 0.03 : 1;
      row.visible = t >= 0;
      strip.color.setHex(0xffa53a).multiplyScalar(f);
      pool.material.opacity = f * (0.65 + 0.1 * Math.sin(i * 21));
    });
  };
}
