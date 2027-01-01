import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { brokenSteel, drawer613, gateLeaf, cellFront, crossingGirder, rackSteel, releaseMatrix, suspension } from './rackParts.js';
import { drawerSockets, fallingSpan, hallBays } from '../../../features/tare/hallLayout.js';
import { CARRY, place } from '../../../features/tare/cabinet.js';
import { hallLod, crackedGlass } from './hallLod.js';
import { machineSet } from './machines.js';

export async function fittings(root, camera, cells, site, underTubes) {
  const mill = await rackSteel(underTubes, !!site);
  const cans = !site && machineSet(root.parent);
  const stock = await hallLod(!site);
  if (cans) await cans.fitBerths(mill, undefined, camera);
  const [parts, span, ...faces] = await Promise.all([suspension(mill), crossingGirder(mill),
    ...Array.from({ length: 6 }, (_, i) => cellFront(mill, i % 3, i >= 3))]);
  const lod = site && stock;
  const batches = {}, pose = new T.Object3D(), local = new T.Matrix4();
  const morning = [];
  if (!site) {
    for (const [assembly, key, other] of [[parts, 'rail', 'rack'], [span, 'crossing', 'cabin']]) {
      const geometry = mergeGeometries([assembly[key].geometry, assembly[other].geometry]);
      assembly[key] = { ...assembly[key], geometry };
      delete assembly[other];
      morning.push(geometry);
    }
    for (const [key, geometry] of Object.entries(stock)) {
      morning.push(geometry);
      if (key !== 'gate' && key !== 'drawerFar') batch(key, { geometry, material: mill.distant }, 54);
    }
  }

  function batch(name, { geometry, material }, n = 160) {
    const m = batches[name] = new T.InstancedMesh(geometry, material, n);
    m.name = name;
    m.frustumCulled = false;
    root.add(m);
  }
  const bays = hallBays(!!site), drawers = drawerSockets();
  const carry = place(CARRY);
  const [near, far, leaf] = await Promise.all([drawer613(mill), drawer613(mill, true), site ? gateLeaf(mill) : { geometry: stock.gate, material: mill.distant }]);
  if (!site) {
    batch('drawerBack', { geometry: stock.drawerFar, material: mill.distant }, 192);
    for (const face of faces.slice(3)) face.material = mill.distant;
  }
  batch('drawer', near, 192);
  batch('drawerFar', far, 192);
  faces.forEach((face, i) => batch('cell' + i, face, Math.ceil(cells.length / 3)));
  for (const [name, part] of Object.entries({ ...parts, ...span })) batch(name, part, 224);
  if (site) {
    const [bridge, front, shards, drawer, tube, door, ...ripped] = await Promise.all(
      ['crossing', 'cell', 'shards', 'drawer', 'tube', 'gate', ...Object.keys(parts)].map(name => brokenSteel(mill, name)));
    const scrap = await brokenSteel(mill, 'scrap');
    for (const [name, part] of Object.entries(scrap)) lod[name === 'rail' ? 'railFront' : name] = part.geometry;
    // Unbroken lengths used for bars and lamps have no torn socket.
    for (const key of ['pipe', 'door', 'grating']) {
      const { geometry, stockCount } = scrap[key];
      const stock = new T.BufferGeometry();
      const buffer = new T.InterleavedBuffer(geometry.attributes.position.data.array.subarray(0, stockCount * 8), 8);
      for (const [attr, a] of Object.entries(geometry.attributes)) {
        stock.setAttribute(attr, new T.InterleavedBufferAttribute(buffer, a.itemSize, a.offset));
      }
      lod['stock-' + key] = stock;
    }
    batch('rebar', { geometry: lod['stock-pipe'], material: leaf.material }, 240);
    Object.keys(parts).forEach((name, i) => batch('free' + name, ripped[i].whole));
    for (const [name, part] of Object.entries({ ...bridge, ...front })) {
      const id = name === 'rail' ? 'railFront' : name;
      batch(id, part);
      batches[id].userData.pivot = part.pivot;
    }
    for (const [name, part] of Object.entries(drawer)) batch('drawer' + name, part);
    batch('glass', crackedGlass(shards.whole.geometry));
    for (const [name, geometry] of Object.entries(lod)) {
      if (name.startsWith('LOD2_') || name.startsWith('stock-')) continue;
      batch('far-' + name, { geometry, material: leaf.material }, name === 'cellFar0' ? cells.length : 220);
    }
    for (const side of ['west', 'east']) batches['far-' + side].userData.pivot = scrap[side].pivot;
    // A gate knee is also the lock casting. The jambs use the same truss stock as the roof.
    function stock(name, part, x, y, z, turn = 0, material = part.material) {
      const geometry = part.geometry.clone().rotateZ(turn).center();
      geometry.computeBoundingBox();
      const size = geometry.boundingBox.getSize(new T.Vector3());
      geometry.scale(x / size.x, y / size.y, z / size.z);
      batch(name, { geometry, material });
    }
    stock('lintel', bridge.length1, 21, 3.4, 3);
    stock('post', bridge.length0, 2, 13, 3, Math.PI / 2);
    stock('tooth', door.knee0, 5, 2, 3);
    const sodium = new T.MeshBasicMaterial({ color: new T.Color(7, 3.6, 1.4) });
    stock('lamp', tube.whole, 1.5, .35, .35, 0, sodium);
    stock('hot', tube.whole, 14, .16, .24, 0, sodium);
    stock('seam', tube.whole, 5, .095, .1, 0, new T.MeshBasicMaterial({ color: new T.Color(16, 11, 6) }));
  }
  const frustum = new T.Frustum(), bound = new T.Sphere(new T.Vector3(), 10);
  function put(name, x, y, z, yaw = 0, roll = 0, pitch = 0, offset, full = false) {
    const range = lod && camera.position.distanceToSquared(bound.center.set(x, y, z));
    if (lod && !name.startsWith('cell')) {
      const cheap = name.startsWith('free') ? name.slice(4) : name;
      if (!full && range > 22 ** 2 && lod[cheap]) {
        if (name.startsWith('free')) {
          const g = lod[cheap];
          if (!g.boundingBox) g.computeBoundingBox();
          const mid = g.boundingBox.getCenter(bound.center);
          offset = local.makeTranslation(-mid.x, -mid.y, -mid.z);
        }
        name = 'far-' + cheap;
      }
    }
    const m = batches[name];
    if (!m || m.count >= m.instanceMatrix.count) return;
    pose.position.set(x, y, z);
    pose.rotation.set(pitch, yaw, roll, 'YXZ');
    pose.updateMatrix();
    if (offset) pose.matrix.multiply(offset);
    m.setMatrixAt(m.count++, pose.matrix);
  }
  const closest = [];
  const rod = new T.Object3D();
  function reinforcement(name, side) {
    const pivot = batches[name].userData.pivot;
    const bars = batches.rebar;
    for (let i = 0; i < 4 && bars.count < bars.instanceMatrix.count; i++) {
      rod.position.set(side * (2.48 + .23 * Math.sin(i * 4)) - pivot.x, .48 + i * 1.18 - pivot.y, -.46 - pivot.z);
      rod.rotation.set(0, .11 * Math.cos(i), .18 * Math.sin(i + side));
      rod.scale.set(.14, .26, .26);
      rod.updateMatrix();
      bars.setMatrixAt(bars.count++, local.multiplyMatrices(pose.matrix, rod.matrix));
    }
  }
  function piece(p, pos = p, turn = p.turn + p.ay) {
    const bay = ['rail', 'rack', 'jawL', 'jawR', 'cage', 'hose'];
    let name = p.make === 'drawer' ? 'drawer' + p.name : p.make === 'bay' ? 'free' + bay[p.index] : p.name === 'rail' ? 'railFront'
      : p.name === 'rock' ? (p.index === 6 ? 'west' : 'east') : p.name === 'strap' ? 'strap1'
      : p.name === 'length' ? 'length' + p.index : p.name;
    const part = batches[name];
    if (!part) return;
    bound.center.copy(pos);
    bound.radius = p.name === 'length' ? 17 : 8;
    if (!frustum.intersectsSphere(bound)) return;
    if (name === 'glass') {
      if (p.age > 1.1) return;
      const age = part.geometry.attributes.age;
      age.setX(part.count, p.age);
      age.needsUpdate = true;
    }
    const full = closest.some(q => q.piece === p);
    if (p.make === 'front' && name !== 'glass' && !full) name = 'far-' + name;
    if (p.size) pose.scale.set(p.size, 1.55, 1.45);
    if (part.userData.pivot || name === 'glass' || p.make === 'bay' || p.make === 'drawer') {
      put(name, pos.x, pos.y, pos.z, turn, p.az, p.ax, null, full);
      if (p.make === 'front' && p.name === 'rock' && camera.position.distanceToSquared(pos) < 70 ** 2) {
        reinforcement(name, p.index === 6 ? -1 : 1);
      }
      pose.scale.setScalar(1);
      return;
    }
    const g = part.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const mid = g.boundingBox.getCenter(bound.center);
    put(name, pos.x, pos.y, pos.z, turn, p.az, p.ax, local.makeTranslation(-mid.x, -mid.y, -mid.z));
  }
  function attached(name, x, y, z, angle, roll = 0, pitch = 0) {
    const v = batches[name].userData.pivot;
    put(name, x, y, z, angle, roll, pitch, local.makeTranslation(v.x, v.y, v.z));
  }
  function boundAt(b) {
    bound.center.set(b.x, 4, b.z);
    return bound;
  }
  // Keep a casting through a slow camera drift either side of a cut.
  const tiers = new Map();
  function level(key, distance) {
    const previous = tiers.get(key);
    const tier = distance < (previous === '' ? 33 : 30) ? '' :
      distance < (previous === 'mid' ? 64 : 60) ? 'mid' : 'far';
    tiers.set(key, tier);
    return tier;
  }
  function draw(now, lives) {
    const h = site?.hall, time = now - (h?.start || 0);
    const outside = h?.outside;
    for (const m of Object.values(batches)) m.count = 0;
    frustum.setFromProjectionMatrix(local.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    bound.radius = 10;
    if (!outside) cells.forEach(([sx, sy, sz, angle], i) => {
      const t = h?.fronts[i];
      const x = t?.x ?? sx, y = t?.y ?? sy, z = t?.z ?? sz, lean = t?.lean || 0;
      bound.center.set(x, y + 3, z);
      const hidden = h && angle === Math.PI && Math.abs(x - camera.position.x) < 50 && camera.position.z > z - 5;
      if (!hidden && frustum.intersectsSphere(bound) && t?.at == null) {
        const d2 = camera.position.distanceToSquared(bound.center);
        const level = h && d2 > 120 ** 2 ? 'far-cellFar0' : 'cell' + (i % 3 + (d2 < 625 ? 0 : 3));
        if (!t?.failing && lean < .35) put(level, x, y, z, angle, 0, lean);
        else {
          const a = t.failing ? Math.max(0, time - t.failing - .07) ** 2 * 5 : 0;
          for (const name of ['west', 'east', 'frame', 'pipe']) attached(name, x, y, z, angle, 0, lean);
          const swing = lean * (.9 + .45 * Math.sin(time * 5 + i));
          const v = batches.door.userData.pivot;
          local.makeRotationY(-swing).setPosition(5.6, 0, 0);
          local.multiply(pose.matrix.makeTranslation(v.x - 5.6, v.y, v.z));
          put('door', x, y, z, angle, 0, lean, local);
          if (lean) put('lamp', x + 3 * Math.sin(lean), y + 3 * Math.cos(lean), z, angle, swing);
          for (const name of ['grating', 'railFront']) {
            const dx = 6 * (Math.cos(a) - 1);
            attached(name, x + dx * Math.cos(angle), y - 6 * Math.sin(a), z - dx * Math.sin(angle), angle, -a, lean);
          }
        }
      }
      if (h) {
        const step = !t.failing ? 0 : t.at == null ? -.8 * T.MathUtils.smoothstep(time - t.failing, 0, .4)
          : -.8 + T.MathUtils.smoothstep(time - t.at, .6, 2.1) * 5;
        pose.position.set(sx + Math.sin(angle) * step, sy, sz + Math.cos(angle) * step);
        pose.rotation.set(0, angle, 0);
        pose.scale.setScalar(hidden ? 0 : 1);
        pose.updateMatrix();
        lives.setMatrixAt(i, pose.matrix);
        pose.scale.setScalar(1);
      }
    });
    if (h && !outside) lives.instanceMatrix.needsUpdate = true;
    if (!outside) drawers.forEach(({ x, y, z }, i) => {
      if (h?.drawers[i].at != null) return;
      bound.center.set(x, y, z);
      // Only the unnumbered berth has a rope, a wire pilot and a working counter.
      if (!frustum.intersectsSphere(bound)) return;
      const back = !h && camera.position.distanceToSquared(bound.center) > 30 ** 2;
      put(y === 0 && z === -carry.y ? 'drawer' : back ? 'drawerBack' : 'drawerFar', x, y, z);
    });
    const release = h?.release ? (now - h.release) * 2 : cans ? cans.release(now) : 0;
    for (const [i, b] of bays.entries()) {
      const t = h?.bays[i];
      if (t?.at != null) continue;
      if (!frustum.intersectsSphere(boundAt(b))) continue;
      const prefix = h ? '' : level(b, camera.position.distanceTo(bound.center));
      for (const name of Object.keys(parts)) {
        if (b.end && name === 'cage') continue;
        const moving = name === 'jawL' || name === 'jawR' || name === 'hose';
        put(prefix + name, b.x, 0, b.z, b.quarter * Math.PI / 2, t?.failing ? (time - t.failing) * 4 : 0, 0,
          moving ? releaseMatrix(local, name, release, i) : null);
      }
    }
    if (!h) {
      for (const x of [36, 60, 84]) {
        const eye = camera.position;
        const distance = Math.hypot(x - eye.x, Math.max(0, Math.abs(eye.z + 1142) - 31));
        put(level(x, distance) + 'crossing', x, 8.3, -1142, -Math.PI / 2);
      }
    } else {
      for (let i = site.bursts.length - 1; i >= 0; i--) {
        const e = site.bursts[i], age = now - e.at;
        if (age > .09) break;
        if (!e.make) continue;
        pose.scale.set(1 + age * 8, 1 - age * 10, 1);
        put('seam', e.x, e.make === 'bay' ? 4.5 : e.y, e.z, e.make === 'bay' ? Math.PI / 2 : 0, e.x * .012);
        pose.scale.setScalar(1);
      }
      for (const b of h.roof) {
        if (b.at !== null) continue;
        for (let i = -1; i <= 1; i++) {
          const { x, y, angle: a, q } = fallingSpan(b, time, i);
          pose.scale.set(b.size, 1.55, 1.45);
          put('length' + (i + 1), x, y, b.z, 0, a);
          put('hot', x, y - 1.9, b.z + 1.9, 0, a);
          pose.scale.set(.7, .56, .7);
          put('strap1', x, y - 10, b.z, 0, q * Math.sin(i + 16 * q));
          pose.scale.setScalar(1);
        }
      }
      for (const b of h.bridges) {
        if (b.at !== null) continue;
        const pivot = b.pivot ?? 0, a = b.angle ?? 0;
        const x = pivot * (1 - Math.cos(a)), y = 8 - pivot * Math.sin(a);
        for (const [i, pin] of b.straps.entries()) {
          if (!pin.failing) attached('strap' + i, 0, 8, b.z, 0);
          attached('length' + i, x, y, b.z, 0, a);
        }
        attached('ladder', x, y, b.z, 0, a);
        put('cabin', x, y, b.z, 0, a);
      }
      if (h.mouth.at === null) {
        put('lintel', 0, 5, -1065);
        for (const side of [-1, 1]) {
          put('post', side * 9, 0, -1065);
          put('lamp', side * 8, 4, -1063);
        }
      }
      for (const t of h.teeth) if (t.at === null) put('tooth', t.x, t.y, t.z);
      closest.length = 0;
      function consider(piece, position) {
        if (piece.make !== 'front' || piece.name === 'glass') return;
        bound.center.copy(position);
        bound.radius = 8;
        if (!frustum.intersectsSphere(bound)) return;
        const d2 = camera.position.distanceToSquared(position);
        closest.push({ piece, d2 });
      }
      for (const p of h.breakage.pieces) consider(p, p);
      for (const b of site.state.entities.values()) if (b.piece) consider(b.piece, b.pos);
      closest.sort((a, b) => a.d2 - b.d2);
      if (closest.length > 12) closest.length = 12;
      for (const p of h.breakage.pieces) piece(p);
      for (const b of site.state.entities.values()) if (b.piece) piece(b.piece, b.pos, -b.rot);
    }
    for (const m of Object.values(batches)) {
      m.visible = !!m.count;
      if (m.count) m.instanceMatrix.needsUpdate = true;
    }
  }
  return { draw, leaf, lod, dispose() {
    for (const geometry of morning) geometry.dispose();
    return mill.dispose();
  } };
}
