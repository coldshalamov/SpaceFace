import * as T from 'three';
import { at } from './kit.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// The hands are the pivot. The prisoner's weight settles below the grab bar.
export function survivor(linked = false) {
  const parts = [];
  function limb(a, b, radius, color) {
    const from = new T.Vector3(...a), to = new T.Vector3(...b);
    const g = new T.CylinderGeometry(radius*.85, radius, from.distanceTo(to), 6);
    const axis = to.clone().sub(from).normalize();
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0), axis));
    g.translate(...from.lerp(to,.5).toArray());
    const rgb = new T.Color(color);
    const attr = new T.BufferAttribute(new Float32Array(g.attributes.position.count*3), 3);
    for (let i=0; i<attr.count; i++) attr.setXYZ(i, rgb.r, rgb.g, rgb.b);
    g.setAttribute('color', attr);
    parts.push(g);
  }
  const coat = 0xd09152, boot = 0x483529, skin = 0xe0b690;
  limb([0,-.43,-.32], [0,.43,-.17], .38, coat);
  limb([0,.42,-.16], [0,.94,.04], .235, skin);
  for (const side of [-1,1]) {
    limb([side*.27,.32,-.15], [side*.58,-.15,-.23], .14, coat);
    limb([side*.58,-.15,-.23], linked ? [side*.94,0,0] : [side*.44,.07,.08], .105, skin);
    limb([side*.19,-.39,-.32], [side*.26,-.94,side*.26], .17, boot);
    limb([side*.26,-.94,side*.26], [side*.27,-1.54,side*.24-.3], .135, boot);
  }
  return { geometry: mergeGeometries(parts), material: new T.MeshStandardMaterial({ vertexColors:true }) };
}

// Spent ladle covers hung behind the first rank of drawers.
function hangingLid(close) {
  const sides = close ? 18 : 10;
  const parts = [
    new T.CylinderGeometry(3.6, 3.8, .52, sides).rotateX(Math.PI/2),
    new T.TorusGeometry(3.55, .27, close ? 5 : 3, sides).translate(0, 0, .27),
    new T.BoxGeometry(6.4, .55, .46).translate(0, .45, .43),
  ];
  for (const side of [-1, 1]) {
    if (!close) {
      parts.push(new T.BoxGeometry(.28, 4.3, .24).rotateZ(side*.48).translate(side*1.91, 2.7, .58));
      continue;
    }
    parts.push(new T.TorusGeometry(.45, .18, 4, 9).translate(side*2.76, 1, .62));
    for (let i = 0; i < 5; i++) parts.push(new T.TorusGeometry(.27, .11, 4, 7)
      .scale(1, 1.7, 1).rotateY(i%2*1.4).rotateZ(side*.48)
      .translate(side*(2.55-i*.33), 1.49+i*.62, .62));
  }
  if (close) for (let i = 0; i < 8; i++) {
    const a = .73+i*.15;
    parts.push(new T.SphereGeometry(.39, 5, 3).scale(1, .84+Math.sin(i)*.4, 1)
      .translate(3.4*Math.cos(a), -3.4*Math.sin(a), .43));
  }
  return mergeGeometries(parts);
}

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
  if (k.rock) {
    fittings.survivor = survivor();
    fittings.grip = { geometry: new T.CylinderGeometry(.12, .12, 6, 6).rotateZ(Math.PI/2), material: k.iron ?? k.rock };
    fittings.cut = { geometry: hangingLid(true), material: k.iron ?? k.rock };
    fittings.distant = { geometry: hangingLid(false), material: k.iron ?? k.rock };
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
      // Alternate a falling end with a vertical hinge. Swing the latter
      // about the jamb into the room along the landing's local +Z.
      const outward = t.id % 3 === 1;
      const reach = outward ? half * Math.sin(angle) : 0;
      const turn = outward ? yaw - angle : yaw;
      const roll = outward ? 0 : -angle;
      mid.set(t.x + Math.cos(yaw)*dx + Math.sin(yaw)*reach, t.y + half*Math.sin(roll),
        t.z - Math.sin(yaw)*dx + Math.cos(yaw)*reach);
      place('grating', mid, turn, 0, roll, half / 6);
      mid.y += 1;
      place('rail', mid, turn, 0, roll, half / 6);
      if (t.occupant) {
        if (!outward) mid.set(t.x, t.y + 1, t.z);
        mid.y += 2;
        place('frame', mid, turn, -.12 * age, 0);
        mid.y += 2.5;
        place('pipe', mid, yaw, age * 4, 0);
      }
    }
    for (const t of escaped) {
      const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
      const age = now - t.occupant.out;
      mid.set(t.x - s * 2, t.y + 3, t.z - c * 2);
      const close = !camera || camera.position.distanceToSquared(mid) < 55 ** 2;
      place(close ? 'cut' : 'distant', mid, t.yaw, 0, .09 * Math.sin(t.id), 1.12, 1, 1);
      const lip = 3 + (t.deck ? (t.deck.x-t.x)*s + (t.deck.z-t.z)*c : 0);
      const step = T.MathUtils.smoothstep(age, .08, 1.16);
      const side = t.id % 2 ? 1 : -1;
      const offset = side * 3.6;
      mid.set(t.x + c*offset + s*lip, t.y + 1.35, t.z - s*offset + c*lip);
      place('grip', mid, t.yaw, 0, 0);
      mid.x -= s*lip*(1-step);
      mid.z -= c*lip*(1-step);
      mid.y += .32 * Math.sin(step*Math.PI);
      const swing = Math.sin(age*5) * Math.exp(-age*.82);
      place('survivor', mid, t.yaw, .52*swing, 0);
      mid.x += c*.72;
      mid.z -= s*.72;
      place('lamp', mid, t.yaw, 0, 0, .52, .52, .52);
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
