// Teague's tug. Machine-space +Z is the blade, yaw the assembly to ship +X.
import * as T from 'three';

const folder = './assets/opening/bus/';
const pivot = new T.Vector3(-3.02, 5.87, 2.51);

async function read(name, method) {
  const response = await fetch(folder + name);
  if (!response.ok) throw new Error('Cannot load Bus ' + name);
  return response[method]();
}

async function stock(level) {
  const [spans, bytes] = await Promise.all([read(level + '.json', 'json'), read(level + '.bin', 'arrayBuffer')]);
  const buffer = new T.InterleavedBuffer(new Float32Array(bytes), 8);
  function geometry(span) {
    // Fracture bodies need tight bounds and must outlive the hull's GPU buffers.
    const data = span ? new T.InterleavedBuffer(buffer.array.slice(span[0] * 8, (span[0] + span[1]) * 8), 8) : buffer;
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.InterleavedBufferAttribute(data, 3, 0));
    g.setAttribute('normal', new T.InterleavedBufferAttribute(data, 3, 3));
    g.setAttribute('uv', new T.InterleavedBufferAttribute(data, 2, 6));
    return g;
  }
  return { geometry, spans };
}

function select(g, spans, names) {
  const index = [];
  for (const name of names) {
    const [first, count] = spans[name];
    for (let i = 0; i < count; i++) index.push(first + i);
  }
  if (!g.index) g.setIndex(index);
  else {
    g.index.array.set(index);
    g.index.needsUpdate = true;
  }
  g.setDrawRange(0, index.length);
  return g;
}

// One index list per finish. Only rebuild on a fracture, never while flying.
export async function teague(steel) {
  const levels = await Promise.all(['near', 'mid', 'far'].map(stock));
  const root = new T.LOD();
  const bulb = new T.MeshBasicMaterial({ color: 0xffdf9a });
  const spot = new T.MeshBasicMaterial({ color: 0xffe5b2 });
  const missing = new Set();
  const finishes = { portBulb: bulb, starboardBulb: bulb, light: spot, search: steel, eyes: bulb };
  for (const [i, level] of levels.entries()) {
    const group = new T.Group();
    const head = new T.Group();
    head.position.copy(pivot);
    group.add(head);
    const batches = new Map();
    for (const key of Object.keys(level.spans)) {
      const batch = finishes[key] === bulb ? 'eyes' : finishes[key] ? key : 'hull';
      if (!batches.has(batch)) batches.set(batch, []);
      batches.get(batch).push(key);
    }
    level.head = head;
    level.draws = [];
    for (const [batch, names] of batches) {
      const g = select(level.geometry(), level.spans, names);
      const mesh = new T.Mesh(g, finishes[batch] || steel);
      if (batch === 'light' || batch === 'search') {
        mesh.position.copy(pivot).negate();
        head.add(mesh);
      } else group.add(mesh);
      level.draws.push({ names, mesh });
    }
    root.addLevel(group, [0, 60, 140][i]);
  }
  return {
    root,
    point(yaw, pitch, flash) {
      for (const level of levels) level.head.rotation.set(pitch, yaw, 0, 'YXZ');
      spot.color.setHex(0xffe5b2).multiplyScalar(flash ? 4 : .79);
    },
    detach(name) {
      const near = levels[0];
      if (!near.spans[name] || missing.has(name)) return null;
      missing.add(name);
      for (const level of levels) {
        for (const { names, mesh } of level.draws) {
          if (!names.includes(name)) continue;
          select(mesh.geometry, level.spans, names.filter(key => !missing.has(key)));
        }
      }
      const geometry = near.geometry(near.spans[name]);
      const piece = new T.Mesh(geometry, finishes[name] || steel);
      geometry.computeBoundingBox();
      geometry.boundingBox.getCenter(piece.position);
      geometry.center();
      if (name === 'search' || name === 'light') {
        piece.quaternion.copy(near.head.quaternion);
        piece.position.sub(pivot).applyQuaternion(piece.quaternion).add(pivot);
      }
      return piece;
    },
    dispose() {
      for (const level of levels) for (const { mesh } of level.draws) mesh.geometry.dispose();
      bulb.dispose();
      spot.dispose();
    },
  };
}
