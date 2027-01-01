import * as T from 'three';
import { at, block, drum, lit, mesh, paint } from '../well/kit.js';

function lettering(root, text, x, y, z, w, h, color = '#d9d7cb', bg) {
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

// Each cell carries its own hinge and old face. The words can change on the return trip.
export function flapBoard(root, k, x, z) {
  const board = at(root, new T.Group(), x, -3.4, z);
  block(board, k.iron, 0, -0.35, 0, 24.7, 0.64, 7.7);
  const c = document.createElement('canvas');
  c.width = 1536;
  c.height = 448;
  const g = c.getContext('2d');
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  const panel = mesh(board, new T.PlaneGeometry(24, 7), new T.MeshBasicMaterial({ map }));
  panel.rotation.x = -Math.PI / 2;
  const cells = [];
  let last = '', until = 0;
  return (rows, now) => {
    const next = rows.map(([key, value]) => key.padEnd(9) + String(value ?? '').padStart(5)).join('');
    if (next === last && now > until) return;
    if (next !== last) {
      for (let i = 0; i < next.length; i++) {
        if (last[i] !== next[i]) cells[i] = { from: last[i] || ' ', at: now + i % 14 * 0.009 };
      }
      last = next;
      until = now + 0.4;
    }
    g.fillStyle = '#070809';
    g.fillRect(0, 0, c.width, c.height);
    g.font = '900 115px monospace';
    g.textAlign = 'center';
    let moving = false;
    for (let i = 0; i < cells.length; i++) {
      const col = i % 14, x = 12 + (i >= 42 ? 768 : 0) + col * 53, y = 11 + Math.floor(i / 14) % 3 * 145;
      const t = T.MathUtils.clamp((now - cells[i].at) / 0.21, 0, 1);
      moving ||= t < 1;
      g.save();
      g.translate(x + 25, y + 68);
      g.scale(1, Math.abs(Math.cos(t * Math.PI)));
      g.fillStyle = col < 9 ? '#222423' : '#302e28';
      g.fillRect(-25, -68, 51, 136);
      g.fillStyle = col < 9 ? '#c9c4b7' : '#ffce86';
      g.fillText(t < 0.5 ? cells[i].from : next[i], 0, 40, 47);
      g.fillStyle = '#090905c0';
      g.fillRect(-26, -1, 52, 4);
      g.restore();
    }
    if (!moving) until = now;
    map.needsUpdate = true;
  };
}

export function weighhouse(root, k, site) {
  const board = flapBoard(root, k, 0, -1019);
  const dark = paint(0x252520);
  const bright = paint(0xb9bec2);
  const brass = paint(0xc39547);
  block(root, k.dark, 0, -5.4, -1035, 18, 4, 60);
  for (const sign of [-1, 1]) {
    block(root, k.iron, sign * 9.3, -2.4, -1035, 1.4, 3, 60);
    block(root, k.yellow, sign * 8.75, -0.75, -1035, 0.24, 0.24, 60);
    for (let j = 0; j < 12; j++) block(root, k.wall, sign * 11, -3, -1007 - j * 5, 3, 4, 4.7);
    block(root, k.amber, sign * 8.5, 0, -1035, 0.4, 0.3, 5);
    k.pool(root, 0xffa53a, sign * 8, 0.25, -1035, 14);
    k.machine(root, 'wall', sign * 29, -9, -1037, 30, 11, 35);
  }
  block(root, bright, 0, -1.97, -1035, 12, 1, 8);
  const hollow = paint(0x696d6c);
  block(root, hollow, -0.18, -1.43, -1035, 3.6, 0.05, 5.5);
  for (const sign of [-1, 1]) {
    block(root, k.white, sign * 1.8, -1.36, -1035, 0.14, 0.04, 5.6);
    block(root, k.white, 0, -1.36, -1035 + sign * 2.8, 3.74, 0.04, 0.14);
    for (let j = -2; j <= 2; j++) drum(root, dark, sign * 5.55, -1.42, -1035 + j * 1.6, 0.12, 0.06, 6);
  }
  const dents = at(root, new T.Group(), 0, -1.28, -1035);
  for (let i = 0; i < 9; i++) drum(dents, dark, 1.25 * Math.cos(i * 6.283 / 9), 0, 1.25 * Math.sin(i * 6.283 / 9), 0.18, 0.04);
  lettering(root, 'CERTIFIED TRUE. HALE.', 3.9, -1.38, -1032, 3.9, 0.54, '#3c3021', '#ae8640');
  lettering(root, 'STOP ON THE  APE', 0, -3.2, -1042, 14, 1.8, '#aaa38d');
  lettering(root, 'PAID IN FULL: 0', 0, -3.2, -1058, 16, 2.2, '#ecefea', '#1e3f73');
  const booth = at(root, new T.Group(), -17, 0, -1035);
  block(booth, k.iron, 0, -2, 0, 11, 5, 13);
  const window = lit(0xfbaa43);
  block(booth, window, 0, 0.6, 0, 9, 0.2, 8);
  const silhouette = at(booth, new T.Group(), 0, 0.8, 0);
  drum(silhouette, dark, 0, 0, -0.5, 0.96, 0.3);
  block(silhouette, dark, 0, 0, 1.6, 3.6, 0.4, 2.8);
  const pencil = block(silhouette, dark, 2.1, 0, 0.8, 0.19, 0.6, 2);
  block(booth, paint(0xad3421), -3, 1, 2.6, 1.45, 0.7, 1.15);
  for (let i = 0; i < 41; i++) block(booth, brass, i * 0.2 - 4, 0.64, 4.8, 0.12, 0.19, 0.35 + i * 0.023);
  k.pool(booth, 0xffa53a, 0, 1.8, 0, 24, 0.45);
  lettering(booth, 'DO NOT TAP ON THE GLASS', 0, 0.8, -5, 10, 1);
  const cage = at(root, new T.Group(), 16, 0, -1041);
  block(cage, k.dark, 0, -2, 0, 10, 3, 13);
  for (let i = -4; i <= 4; i++) block(cage, k.iron, i, 1, 0, 0.19, 0.4, 13);
  for (let i = -1; i <= 1; i++) block(cage, k.wall, 0, 1, i * 5, 10, 0.4, 0.3);
  lettering(root, 'RELEASES', 18, 1, -1027, 10, 2, '#ecefea', '#1e3f73');
  lettering(root, 'BACK SOON', 18, 1, -1024, 6, 1.3, '#251c17', '#c5ad80').rotation.z = -0.16;
  const figure = at(cage, new T.Group(), -2, 0, 0);
  drum(figure, brass, 0, 0, -1, 0.35, 0.3);
  block(figure, brass, 0, 0, 0, 0.21, 0.3, 1.6);
  block(figure, brass, 0, 0, -0.3, 1.6, 0.3, 0.18);
  for (const side of [-1, 1]) block(figure, brass, 0.27 * side, 0, 1, 0.2, 0.3, 1).rotation.y = side * 0.44;
  const bar = block(root, k.yellow, 0, 0, -1027, 18, 1, 0.85);
  const hammer = block(root, k.iron, -8, 2, -1037, 8, 1.4, 1.6);
  const shutter = block(root, k.iron, 0, 0, -1005, 46, 8, 5);
  const shade = k.pool(root, 0x000000, 0, -1.24, -1035, 10);
  shade.material.blending = T.NormalBlending;
  const fmt = value => value == null ? '' : value.toFixed(1);
  return now => {
    const s = site.scale;
    const count = s?.count ?? 613;
    board([['ROLL', 612], ['COUNT', count], count === 613 ? ['OVER', 1] : ['CORRECT', ''],
      ['GROSS', s ? fmt(s.gross) : '1.9'], ['TARE', s ? fmt(s.tare) : '1.9'], ['NET', s ? fmt(s.net) : '0.0']], now);
    figure.visible = !s?.figure;
    window.color.setHex(s?.lampOut ? 0x191612 : 0xfbaa43);
    silhouette.position.z = s?.bent && now - s.bent < 1 ? -0.6 : 0;
    pencil.rotation.y = -0.6 + Math.sin(now * 19) * 0.18;
    bar.position.x = -18 * (s?.bar || 0);
    shutter.position.y = site.doors[1].open ? -12 : 0;
    hammer.position.x = -10 + (s?.stamped != null ? 7 * Math.max(0, 1 - (now - s.stamped) * 2) : 0);
    dents.visible = !!s?.ghost;
    const p = site.pilot.pos;
    shade.position.set(p.x + 0.4, -1.24, p.z + 0.6);
    shade.scale.x = 0.63;
  };
}
