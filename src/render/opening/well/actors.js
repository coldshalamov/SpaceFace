import * as T from 'three';
import { at, block, drum, lit, mesh, ring, span } from './kit.js';

function shape(root, b, k) {
  if (b.kind === 'guard') {
    k.hull(root, b.index < 8 ? 'guard' : 'cutter');
    block(root, k.white, 4, 2, 0, 1, 1, 3);
    k.pool(root, 0xe4f6ff, 5, 3, 0, 13);
  } else if (b.kind === 'head') {
    k.hull(root, 'head');
    drum(root, k.dark, 0, 1, 0, 7.5, 4);
    ring(root, k.yellow, 0, 4, 0, 6, 1.6);
    for (let i = 0; i < 40; i++) {
      const jaw = at(root, new T.Group());
      jaw.rotation.y = i * Math.PI / 20;
      block(jaw, i % 4 ? k.wall : k.amber, 7.7, 4, 0, 2, 2, 0.82).rotation.y = 0.46;
    }
    drum(root, k.iron, 0, 4, 0, 4.6, 3, 8);
    drum(root, k.amber, 0, 6, 0, 1.8, 1);
    k.pool(root, 0xffac42, 0, 8, 0, 20, 0.6);
  } else if (b.kind === 'breaker') {
    k.hull(root, 'breaker');
    block(root, k.yellow, -5, 9, 0, 19, 4, 12);
    block(root, k.white, 4, 11, 0, 2, 1, 10);
  } else if (b.kind === 'fragment' && b.source === 'guard') {
    k.hull(root, b.half ? 'aft' : 'bow');
  } else if (b.kind === 'pod') {
    drum(root, k.white, 0, 0, 0, 0.8, 1.6);
    k.pool(root, 0xffffff, 0, 1, 0, 9);
  } else if (b.kind === 'stairs') {
    for (let i = -8; i <= 8; i++) block(root, k.iron, 0, i, i * 2, 14, 0.7, 1.8);
  } else if (b.kind === 'slag' || b.kind === 'fragment') {
    mesh(root, new T.DodecahedronGeometry(b.radius), k.wall);
  } else {
    const r = b.radius;
    drum(root, k.iron, 0, 0, 0, r, r, 10);
    ring(root, k.yellow, 0, r / 2, 0, r, 0.65);
    if (b.kind === 'pot') {
      drum(root, lit(0xffefb0), 0, 5, 0, 7, 1);
      k.pool(root, 0xff9934, 0, 6, 0, 40);
    }
    if (b.kind === 'cage') k.pool(root, 0x96dfff, 0, 5, 0, 15);
  }
}

function arm(scene, k, head, s) {
  const links = [];
  const sockets = [];
  for (let i = 0; i < 6; i++) {
    const link = at(scene, new T.Group(), 0, -3, 0);
    block(link, k.yellow, 0, 1, 0, 1, 5, 8);
    block(link, k.dark, 0, 4, 0, 0.84, 2, 4);
    block(link, k.iron, -0.4, 3, 0, 0.14, 3, 10);
    block(link, k.amber, -0.33, 5, 0, 0.08, 1, 6);
    links.push(link);
    const pin = at(scene, new T.Group());
    drum(pin, k.dark, 0, 0, 0, 5.8, 7, 10);
    drum(pin, k.iron, 0, 4, 0, 4, 2, 8);
    drum(pin, k.yellow, 0, 5, 0, 2.8, 1, 6);
    const flash = k.pool(pin, 0xffdfa6, 0, 7, 0, 28);
    sockets.push({ pin, flash });
  }
  const shoulder = s.breaker.pos;
  const shadow = block(scene, k.dark, 0, -81, 0, 1, 0.3, 14);
  return now => {
    const side = -head.side;
    const start = { x: shoulder.x + side * 21, z: shoulder.z + 9 };
    const end = head.fixed ? head.pos : { x: start.x + side * 43, z: start.z + 25 };
    const elbow = { x: start.x + side * 32, z: (start.z + end.z) / 2 + 24 };
    let prev = start;
    const age = now - s.fist.end;
    for (let i = 0; i < 6; i++) {
      const t = (i % 3 + 1) / 3;
      const a = i < 3 ? start : elbow, b = i < 3 ? elbow : end;
      const delay = age - (5 - i) * 0.065;
      const shake = head.index || !(delay > 0) ? 0 : 5 * Math.sin(35 * delay) * Math.exp(-6 * delay);
      const point = { x: a.x + (b.x - a.x) * t + shake, z: a.z + (b.z - a.z) * t };
      span(links[i], prev, point);
      const { pin, flash } = sockets[i];
      pin.position.set(prev.x, -1, prev.z);
      flash.visible = !head.index && delay > 0 && delay < 0.22;
      if (flash.visible) flash.material.opacity = 1 - delay / 0.22;
      prev = point;
    }
    span(shadow, start, end);
  };
}

export function actors(scene, k, s) {
  const views = new Map();
  const arms = s.heads.map(h => arm(scene, k, h, s));
  const cables = [];
  const wave = ring(scene, k.white, 0, 3, 0, 1, 0.006);
  const spark = new T.InstancedMesh(new T.BoxGeometry(0.5, 1, 2.2), k.amber, 768);
  spark.frustumCulled = false;
  at(scene, spark);
  const matrix = new T.Matrix4();
  const rope = lit(0x85dcff);
  const steel = lit(0xa1acb5);
  const oils = Array.from({ length: 4 }, () => block(scene, k.amber, 0, 6, 0, 1, 0.6, 0.42));
  let count;
  function cable(a, b, mat, width) {
    const m = cables[count++] ??= block(scene, mat, 0, 2, 0, 1, 0.6, 1);
    span(m, a, b);
    m.visible = true;
    m.material = mat;
    m.scale.z = width;
  }
  return now => {
    count = 0;
    for (const [b, root] of views) {
      if (!s.state.entities.has(b.id)) {
        scene.remove(root);
        views.delete(b);
      }
    }
    for (const b of s.state.entities.values()) {
      if (b === s.pilot) continue;
      if (!views.has(b)) {
        const root = at(scene, new T.Group());
        shape(root, b, k);
        views.set(b, root);
      }
      const root = views.get(b);
      root.visible = !b.sunk;
      root.position.copy(b.pos);
      root.rotation.y = -b.rot;
      if (b.kind === 'breaker' && s.fist.impulse) {
        const age = now - s.fist.end - 0.39;
        if (age > 0) root.rotation.x = 0.14 * Math.sin(32 * age) * Math.exp(-4 * age);
        if (b.fixed && s.heads[0].pulls) root.position.y += s.tornAt ? -6 : 4;
      }
      if (b.tied) {
        cable(b.pos, b.eye, steel, 0.9);
        cable(b.pos, s.pilot.pos, k.white, 0.6);
      }
    }
    for (const line of s.lines) {
      cable(s.pilot.pos, line.b.pos, line.pull ? k.white : rope, 1.1 + line.pull);
    }
    const wrist = s.heads[0];
    for (const [i, oil] of oils.entries()) {
      oil.visible = wrist.pulls === 2;
      if (!oil.visible) continue;
      const a = { x: wrist.pos.x + i * 1.6 - 2.4, z: wrist.pos.z };
      span(oil, a, { x: a.x + Math.sin(now * 8 + i) * 6, z: a.z - 11 - i * 2 });
    }
    if (s.returning) cable(s.pilot.pos, { x: 70, z: -300 }, rope, 2);
    for (let i = count; i < cables.length; i++) cables[i].visible = false;
    for (const update of arms) update(now);
    wave.visible = !!s.wave && now - s.wave.at < 0.6;
    if (wave.visible) {
      wave.position.set(s.wave.x, 4, s.wave.z);
      wave.scale.setScalar((now - s.wave.at) * 700);
    }
    let n = 0;
    for (const e of s.bursts) {
      const age = now - e.at;
      for (let i = 0; i < e.size * 5 && n < 768; i++) {
        const angle = i * 2.4;
        const d = (9 + (i * 17 % 49)) * age;
        matrix.makeRotationY(angle);
        matrix.setPosition(e.x + d * Math.sin(angle), 10 + age * (12 - age * 70), e.z + d * Math.cos(angle));
        spark.setMatrixAt(n++, matrix);
      }
    }
    spark.count = n;
    spark.instanceMatrix.needsUpdate = true;
  };
}
