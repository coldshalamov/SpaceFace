import * as T from 'three';
import { at } from './kit.js';

// Retire only the affected range in the static draw. Its replacement
// shares the Cabinet's torn castings with every other moving piece.
export function fallingIron(root, k, site) {
  const h = site.well, batches = new Map(), mounts = new Map();
  const pose = new T.Object3D(), zero = new T.Matrix4().makeScale(0, 0, 0);
  function bind(id, retire) {
    const t = h.mounts.get(id) ?? h.mounts.get(id.slice(0, id.lastIndexOf('/')));
    if (!t) return;
    if (!mounts.has(t)) mounts.set(t, []);
    mounts.get(t).push(retire);
  }
  root.traverse(m => {
    if (m.userData.tarePart) bind(m.userData.tarePart, () => { m.visible = false; });
    for (const part of m.userData.tareParts ?? []) {
      bind(part.id, () => {
        if (part.first != null) {
          const index = m.geometry.index;
          index.array.fill(0, part.first, part.first + part.count);
          index.addUpdateRange(part.first, part.count);
          index.needsUpdate = true;
        } else if (part.id.endsWith('/door')) part.gone = true;
        else {
          m.setMatrixAt(part.slot, zero);
          m.instanceMatrix.needsUpdate = true;
        }
      });
    }
  });
  const frustum = new T.Frustum(), vp = new T.Matrix4(), bounds = new T.Sphere();
  let cull = false;
  function place(name, p, yaw, pitch, roll, sx = 1, sy = 1, sz = 1) {
    const part = fittings[name] ?? k.fragments[name] ?? k.carriers[name];
    if (!part) return;
    if (cull) {
      if (!part.geometry.boundingSphere) part.geometry.computeBoundingSphere();
      const sphere = part.geometry.boundingSphere;
      bounds.center.copy(p);
      bounds.radius = (sphere.radius + sphere.center.length()) * Math.max(sx, sy, sz);
      if (!frustum.intersectsSphere(bounds)) return;
    }
    let m = batches.get(name);
    if (!m) {
      m = at(root, new T.InstancedMesh(part.geometry, part.material, 224));
      m.count = 0;
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(T.DynamicDrawUsage);
      batches.set(name, m);
    }
    if (m.count >= m.instanceMatrix.count) return;
    pose.position.set(p.x, p.y, p.z);
    pose.rotation.set(pitch, yaw, roll, 'YXZ');
    pose.scale.set(sx, sy, sz);
    pose.updateMatrix();
    m.setMatrixAt(m.count++, pose.matrix);
  }
  const fittings = {};
  const escaped = [];
  // The exposed face is the same quarried stone as the cut below. A
  // departing hand lamp sweeps across it and down the surviving ledge.
  if (k.rock) {
    fittings.cut = { geometry: new T.IcosahedronGeometry(1, 1), material: k.rock };
    fittings.lamp = { geometry: new T.SphereGeometry(.33, 7, 4), material: k.white };
  }
  const bay = ['rail', 'rack', 'jawL', 'jawR', 'cage', 'hose'];
  function piece(p, pos = p, yaw = p.turn + p.ay) {
    let name = p.name;
    if (p.make === 'bay') name = bay[p.index];
    else if (name === 'rock') name = p.index === 6 ? 'west' : 'east';
    else if (name === 'length') name += p.index;
    else if (name === 'post') name = 'length1';
    const leg = p.make === 'leg';
    place(name, pos, yaw, p.ax, p.az + (leg ? Math.PI / 2 : 0), leg ? .8 : 1, leg ? 2 : 1, leg ? 2 : 1);
  }
  const folding = new Set(), mid = new T.Vector3();
  let cursor = 0;
  return (now, camera) => {
    cull = !!camera;
    if (camera) frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const m of batches.values()) m.count = 0;
    while (cursor < h.yielding.length) {
      const t = h.yielding[cursor++];
      for (const hide of mounts.get(t) ?? []) hide();
      if (t.make === 'landing' || t.occupant) folding.add(t);
    }
    for (const t of folding) {
      if (t.at !== null) {
        if (t.occupant?.out) escaped.push(t);
        folding.delete(t);
        continue;
      }
      const age = Math.max(0, now - h.start - t.failing);
      const angle = Math.min(1.49, age * age * 4.6);
      const yaw = t.yaw;
      const half = t.occupant ? 6 : Math.max(t.hx, t.hz);
      const dx = half * (Math.cos(angle) - 1);
      mid.set(t.x + Math.cos(yaw) * dx, t.y - half * Math.sin(angle), t.z - Math.sin(yaw) * dx);
      place('grating', mid, yaw, 0, -angle, half / 6);
      mid.y += 1;
      place('rail', mid, yaw, 0, -angle, half / 6);
      if (t.occupant) {
        mid.set(t.x, t.y + 3, t.z);
        place('frame', mid, yaw, -.12 * age, 0);
        mid.y += 2.5;
        place('pipe', mid, yaw, age * 4, 0);
      }
    }
    for (const t of escaped) {
      const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
      const age = now - t.occupant.out;
      mid.set(t.x - s * 2, t.y + 3, t.z - c * 2);
      place('cut', mid, t.yaw, 0, .09 * Math.sin(t.id), 7.6, 4.4, 1.8);
      if (age > 4) continue;
      const step = T.MathUtils.smoothstep(age, .3, 3.7) * (t.id % 2 ? 9 : -9);
      mid.set(t.x + c * step + s, t.y + 1.7 + .18 * Math.sin(age * 9), t.z - s * step + c);
      place('lamp', mid, t.yaw, 0, 0);
    }
    for (const p of h.breakage.pieces) piece(p);
    let loose = 0, draws = 0, visible = 0;
    for (const b of site.state.entities.values()) if (b.piece) {
      loose++;
      piece(b.piece, b.pos, -b.rot);
    }
    for (const m of batches.values()) {
      m.visible = !!m.count;
      if (m.count) {
        draws++;
        visible += m.count;
        m.instanceMatrix.addUpdateRange(0, 16 * m.count);
        m.instanceMatrix.needsUpdate = true;
      }
    }
    const stats = site.state.render?.roomStats;
    if (stats) Object.assign(stats, { loose, falling: h.breakage.pieces.length, debrisDraws: draws, visibleParts: visible });
  };
}
