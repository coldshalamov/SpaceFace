import * as T from 'three';
import { cellFront, crossingGirder, rackSteel, releaseMatrix, suspension } from './rackParts.js';
import { hallBays } from '../../../features/tare/hallLayout.js';

// Keep the baked vertex streams. Each broken length draws just its own indices.
function cut(part, names, choose) {
  const { geometry, material } = part, pos = geometry.attributes.position;
  const indices = names.map(() => []);
  for (let i = 0; i < pos.count; i += 3) {
    const mean = f => (f(i) + f(i + 1) + f(i + 2)) / 3;
    const j = choose(mean(k => pos.getX(k)), mean(k => pos.getY(k)), mean(k => pos.getZ(k)));
    indices[j].push(i, i + 1, i + 2);
  }
  return Object.fromEntries(names.map((name, i) => {
    const g = new T.BufferGeometry();
    for (const [key, attr] of Object.entries(geometry.attributes)) g.setAttribute(key, attr);
    return [name, { geometry: g.setIndex(indices[i]), material }];
  }));
}

export async function fittings(root, camera, cells, site, underTubes, steel, welder) {
  const mill = await rackSteel(underTubes);
  const [parts, span, ...faces] = await Promise.all([suspension(mill), crossingGirder(mill),
    ...Array.from({ length: 6 }, (_, i) => cellFront(mill, i % 3, i >= 3))]);
  const batches = {}, pose = new T.Object3D(), local = new T.Matrix4();
  function batch(name, { geometry, material }, n = 160) {
    const m = batches[name] = new T.InstancedMesh(geometry, material, n);
    m.frustumCulled = false;
    root.add(m);
  }
  const bays = hallBays(!!site);
  faces.forEach((face, i) => batch('cell' + i, face, Math.ceil(cells.length / 3)));
  for (const [name, part] of Object.entries({ ...parts, ...span })) batch(name, part, 224);
  if (site) {
    const bridge = cut(span.crossing, ['length0', 'length1', 'length2', 'strap0', 'strap1', 'strap2'],
      (x, y) => (y > 1.7 ? 3 : 0) + (x < -10 ? 0 : x > 10 ? 2 : 1));
    const front = cut(faces[3], ['frame', 'door', 'grating', 'railFront', 'pipe', 'rock'],
      (x, y, z) => y < .1 ? 2 : z > 3 ? 3 : y > 4.8 && z > 1.4 ? 4 : x > 3 && x < 5 ? 1 : z < 0 ? 5 : 0);
    for (const [name, part] of Object.entries({ ...bridge, ...front })) batch(name, part);
    const bar = (name, x, y, z, material = steel) => {
      const w = welder();
      w.box(0, 0, 0, x, y, z);
      w.box(0, y * .42, 0, x * 1.04, y * .12, z * 1.2);
      batch(name, { geometry: w.done(), material });
    };
    bar('lintel', 21, 2, 3);
    bar('post', 2, 13, 3);
    bar('lamp', 1, .45, .6, new T.MeshBasicMaterial({ color: new T.Color(5, 3, 1) }));
    bar('tooth', 5, 2, 3);
    batch('glass', { geometry: new T.PlaneGeometry(5.5, 4.3),
      material: new T.MeshStandardMaterial({ color: 0xc1b9ab, metalness: .76, roughness: .18, side: T.DoubleSide }) });
  }
  const frustum = new T.Frustum(), bound = new T.Sphere(new T.Vector3(), 10);
  function put(name, x, y, z, yaw = 0, roll = 0, pitch = 0, offset) {
    const m = batches[name];
    if (!m || m.count >= m.instanceMatrix.count) return;
    pose.position.set(x, y, z);
    pose.rotation.set(pitch, yaw, roll, 'YXZ');
    pose.updateMatrix();
    if (offset) pose.matrix.multiply(offset);
    m.setMatrixAt(m.count++, pose.matrix);
  }
  function piece(p, pos = p, turn = p.turn + p.ay) {
    const bay = ['rail', 'rack', 'jawL', 'jawR', 'cage', 'hose'];
    const name = p.make === 'bay' ? bay[p.index] : p.name === 'rail' ? 'railFront'
      : p.name === 'length' ? 'length' + p.index : p.name;
    const part = batches[name];
    if (!part) return;
    const g = part.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const mid = g.boundingBox.getCenter(bound.center);
    put(name, pos.x, pos.y, pos.z, turn, p.az, p.ax, local.makeTranslation(-mid.x, -mid.y, -mid.z));
  }
  return (now, lives) => {
    const h = site?.hall, time = now - (h?.start || 0);
    for (const m of Object.values(batches)) m.count = 0;
    frustum.setFromProjectionMatrix(local.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    cells.forEach(([x, y, z, angle], i) => {
      const t = h?.fronts[i];
      bound.center.set(x, y + 3, z);
      const hidden = h && angle === Math.PI && Math.abs(x - camera.position.x) < 50 && camera.position.z > z - 5;
      if (!hidden && frustum.intersectsSphere(bound) && t?.at == null) {
        const near = camera.position.distanceToSquared(bound.center) < 625;
        put('cell' + (i % 3 + (near ? 0 : 3)), x, y, z, angle, t?.failing ? (time - t.failing) * .38 : 0);
      }
      if (h) {
        const step = t.at == null ? 0 : T.MathUtils.smoothstep(time - t.at, .6, 2.1) * 4;
        pose.position.set(x + Math.sin(angle) * step, y, z + Math.cos(angle) * step);
        pose.rotation.set(0, angle, 0);
        pose.scale.setScalar(hidden ? 0 : 1);
        pose.updateMatrix();
        lives.setMatrixAt(i, pose.matrix);
        pose.scale.setScalar(1);
      }
    });
    if (h) lives.instanceMatrix.needsUpdate = true;
    const release = h?.release ? (now - h.release) * 2 : 0;
    for (const [i, b] of bays.entries()) {
      const t = h?.bays[i];
      if (t?.at != null) continue;
      for (const name of Object.keys(parts)) {
        if (b.end && name === 'cage') continue;
        const moving = name === 'jawL' || name === 'jawR' || name === 'hose';
        put(name, b.x, 0, b.z, b.quarter * Math.PI / 2, t?.failing ? (time - t.failing) * 4 : 0, 0,
          moving ? releaseMatrix(local, name, release) : null);
      }
    }
    if (!h) {
      for (const x of [36, 60, 84]) for (const part of ['crossing', 'cabin']) put(part, x, 8.3, -1142, -Math.PI / 2);
    } else {
      for (const b of h.bridges) {
        if (b.at !== null) continue;
        const pivot = b.straps.find(s => !s.failing)?.x ?? 24;
        const a = b.failing ? Math.sign(pivot || 1) * (time - b.failing) ** 2 * .95 : 0;
        for (const [i, pin] of b.straps.entries()) {
          if (!pin.failing) put('strap' + i, 0, 8, b.z);
          put('length' + i, pivot * (1 - Math.cos(a)), 8 - pivot * Math.sin(a), b.z, 0, a);
        }
        put('cabin', 0, 8 - Math.abs(pivot * Math.sin(a)), b.z, 0, a);
      }
      if (h.mouth.at === null) {
        put('lintel', 0, 5, -1065);
        for (const side of [-1, 1]) {
          put('post', side * 9, 0, -1065);
          put('lamp', side * 8, 4, -1063);
        }
      }
      if (!h.open) for (let i = -4; i <= 4; i++) put('tooth', 0, 11 * i, -1244);
      for (const p of h.breakage.pieces) piece(p);
      for (const b of site.state.entities.values()) if (b.piece) piece(b.piece, b.pos, -b.rot);
    }
    for (const m of Object.values(batches)) {
      m.visible = !!m.count;
      if (m.count) m.instanceMatrix.needsUpdate = true;
    }
  };
}
