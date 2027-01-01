import * as T from 'three';
import { walls } from '../../../features/tare/rock.js';
import { at, block, drum, lit, mesh, ring } from './kit.js';

export function stone(scene, kit, site) {
  const lamps = [];
  for (const room of site.rooms) {
    const shape = new T.Shape(room.outline.map(([x, y]) => new T.Vector2(x, y)));
    const deck = mesh(scene, new T.ShapeGeometry(shape), kit.deck, 0, room.floor, 0);
    deck.rotation.x = -Math.PI / 2;
  }
  for (const { x, z, dx, dz, id } of walls) {
    const length = Math.hypot(dx, dz);
    const bay = at(scene, new T.Group(), x + dx / 2, 0, z + dz / 2);
    bay.rotation.y = -Math.atan2(dz, dx);
    block(bay, kit.wall, 0, -39, 9, length + 3, 90, 18);
    block(bay, kit.iron, 0, 4, 4, length, 5, 8);
    block(bay, kit.dark, 0, 2, 18, length + 6, 6, 20);
    if (id !== 'well' && id !== 'siding' && id !== 'haulway') continue;
    const count = Math.ceil(length / 47);
    for (let j = 0; j < count; j++) {
      const u = ((j + 0.5) / count - 0.5) * length;
      kit.machine(bay, 'wall', u, -35, -0.6, length / count, 74, 5);
      block(bay, kit.iron, u, 6, 1, 10, 4, 5);
      const source = block(bay, kit.amber, u, 8.2, -1, 6, 0.6, 1.5);
      const pool = kit.pool(bay, 0xffa53a, u, 9, -4, 38, 0.95);
      lamps.push({ source, pool, z: bay.position.z });
    }
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      kit.machine(scene, 'rail', side * 10, -38, -537 - 104 * i, 104, 13, 8).rotation.y = Math.PI / 2;
    }
  }
  for (let j = -1; j <= 1; j++) kit.machine(scene, 'rail', j * 117, -23, -360, 117, 24, 36);
  return lamps;
}

function furnace(scene, k) {
  const pit = at(scene, new T.Group(), 70, -10, -300);
  drum(pit, k.dark, 0, -37, 0, 37, 72);
  for (let i = 0; i < 20; i++) {
    const yoke = at(pit, new T.Group());
    yoke.rotation.y = i * Math.PI / 10;
    block(yoke, k.iron, 35, -9, 0, 10, 18, 10);
    block(yoke, k.yellow, 34, 0, 0, 6, 1, 6);
    block(yoke, k.dark, 35, 0.7, 0, 3, 0.5, 4);
  }
  ring(pit, k.iron, 0, 1, 0, 31, 2);
  const fire = at(pit, new T.Group());
  const hot = lit(0xff6a1a);
  drum(fire, hot, 0, -2, 0, 30, 2);
  const melt = lit(0xffc347);
  for (let i = 0; i < 8; i++) {
    const arc = mesh(fire, new T.TorusGeometry(5 + i * 3, 0.4 + i / 6, 6, 48, 3.8),
      melt, 0, 0, 0);
    arc.rotation.set(-Math.PI / 2, 0, i * 2.4);
  }
  k.pool(fire, 0xffa029, 0, 2, 0, 82, 1.4);
  k.pool(fire, 0xff5a13, 0, 9, 0, 174, 0.66);
  const glow = at(pit, new T.PointLight(0xff6419, 1e5, 215), 0, 32, 0);
  return (s, now) => {
    const age = s.out ? now - s.out : 0;
    fire.rotation.y = now * 0.55;
    fire.visible = age < 1;
    const fade = Math.max(0, 1 - age);
    fire.scale.set(s.method === 'bury' ? fade : 1, 1, s.method === 'drain' ? fade : 1);
    fire.position.y = -age * 10;
    glow.intensity = fade * (100000 + 9000 * Math.sin(now * 7));
    if (s.method === 'boil') {
      glow.color.setHex(0xfff3d1);
      fire.scale.setScalar(1 + age * 3);
      glow.intensity *= 4;
    }
  };
}

export function chamber(scene, k, site, protectedLamps) {
  const lamps = stone(scene, k, site);
  const burn = furnace(scene, k);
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
  for (const r of [124, 130]) ring(rail, k.iron, 0, 14, 0, r, 0.9);
  for (let i = 0; i < 80; i++) {
    const link = at(rail, new T.Group());
    link.rotation.y = i * Math.PI / 40;
    block(link, k.iron, 127, 14, 0, 8, 1, 1);
    if (i % 20 === 5) k.machine(link, 'rib', 127, -34, 0, 15, 96, 11);
  }
  k.machine(rail, 'gantry', 94, 16, 67, 63, 9, 9).rotation.y = -0.38;
  const bars = new T.InstancedMesh(new T.BoxGeometry(3.8, 1, 1.4), k.iron, 112);
  at(scene, bars);
  const ambient = at(scene, new T.HemisphereLight(0xc2dbff, 0x443c30, 1.6));
  const flood = at(scene, new T.PointLight(0xaad7ff, 165000, 410), -82, 79, -379);
  const sky = at(scene, new T.DirectionalLight(0xfff4df, 1.8), 0.5, 1, 0.4);
  const crowd = new T.InstancedMesh(new T.SphereGeometry(0.67, 6, 4), k.blue, 180);
  const mat = new T.Matrix4();
  // Nine gallery mouths, a file of twenty in each. Draw on the ship's
  // pass so the creature can drain the iron but never a prisoner's lamp.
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
  at(protectedLamps, crowd);
  return now => {
    burn(site, now);
    const dark = site.out && now - site.out > 0.85 && now - site.out < 3.85;
    const gain = dark ? 0.045 : 1;
    ambient.intensity = 1.6 * gain;
    sky.intensity = 1.8 * gain;
    flood.intensity = 165000 * gain;
    crowd.count = site.out ? Math.round(180 * T.MathUtils.smoothstep(now - site.out, 3.85, 5.85))
      : Math.round(Math.max(0, 1 - now / 5) * 180);
    for (const { source, pool, z } of lamps) {
      source.visible = pool.visible = !dark;
      source.material = now > 5 + (485 + z) / 100 ? k.white : k.amber;
      pool.material.color.copy(source.material.color);
    }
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
  };
}
