// Sculpted organic folded-volume geometries for open-water fauna (batch 2).
// Pure deterministic BufferGeometry builders: closed folded manifolds, smooth seam-welded
// normals, continuous [0..1] UVs, and bounded triangle budgets. No runtime state or randomness.
import * as THREE from 'three';

function normVec(v) {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function crossVec(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function catmullRomStation(points, v, clampRadii = true) {
  const n = points.length;
  if (n === 2) return points[0].map((val, k) => val + (points[1][k] - val) * v);
  const scaled = Math.max(0, Math.min(n - 1, v * (n - 1)));
  const k = Math.min(n - 2, Math.floor(scaled));
  const t = scaled - k;
  const p0 = points[Math.max(0, k - 1)];
  const p1 = points[k];
  const p2 = points[k + 1];
  const p3 = points[Math.min(n - 1, k + 2)];
  const t2 = t * t;
  const t3 = t2 * t;
  const out = new Array(p1.length);
  for (let c = 0; c < p1.length; c++) {
    out[c] = 0.5 * (
      2 * p1[c]
      + (-p0[c] + p2[c]) * t
      + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2
      + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3
    );
  }
  if (clampRadii) {
    out[3] = Math.max(0.01, out[3]);
    out[4] = Math.max(0.01, out[4]);
  }
  return out;
}

/** Smooth coincident vertex normals across UV wrap seams and closed caps without flattening creases. */
export function finalizeOrganicGeometry(geometry, name) {
  geometry.computeVertexNormals();
  const pos = geometry.attributes.position;
  const norm = geometry.attributes.normal;
  const groups = new Map();
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
    let g = groups.get(key);
    if (!g) {
      g = { ids: [], sx: 0, sy: 0, sz: 0 };
      groups.set(key, g);
    }
    g.ids.push(i);
    g.sx += norm.getX(i);
    g.sy += norm.getY(i);
    g.sz += norm.getZ(i);
  }
  for (const g of groups.values()) {
    const len = Math.hypot(g.sx, g.sy, g.sz) || 1;
    const nx = g.sx / len;
    const ny = g.sy / len;
    const nz = g.sz / len;
    for (const id of g.ids) norm.setXYZ(id, nx, ny, nz);
  }
  norm.needsUpdate = true;
  if (name) geometry.name = name;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function makeBufferGeometry(positions, uvs, indices, name) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  return finalizeOrganicGeometry(g, name);
}

/** Merge multiple indexed BufferGeometries into one draw-call-efficient position/uv/index body.
 * Local to the fauna builders (it strips every other attribute); layout-tolerant by design, so it
 * is not the shared mergeCompatibleGeometries helper and does not touch THREE.mergeGeometries. */
export function mergeFaunaGeometries(geos, name) {
  const positions = [];
  const uvs = [];
  const indices = [];
  let offset = 0;
  for (const g of geos) {
    const p = g.attributes.position;
    const u = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      positions.push(p.getX(i), p.getY(i), p.getZ(i));
      uvs.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
    }
    if (g.index) {
      for (let i = 0; i < g.index.count; i++) indices.push(g.index.getX(i) + offset);
    } else {
      for (let i = 0; i < p.count; i++) indices.push(offset + i);
    }
    offset += p.count;
  }
  return makeBufferGeometry(positions, uvs, indices, name);
}

/** Closed, creased organic lobe swept along a 3D Catmull-Rom spine ([x, y, z, rx, ry]). */
export function createFoldedLobe(points, opts = {}) {
  const {
    name = 'FoldedLobe',
    folds = 5,
    depth = 0.14,
    twist = 0,
    rings = 16,
    sides = 12,
    startCap = 0.45,
    endCap = 0.45,
    dorsal = 1.0,
    ventral = 1.0,
    refUp = null,
  } = opts;
  const spine = [];
  for (let i = 0; i <= rings; i++) {
    const latitude = Math.PI * (0.08 + 0.84 * (i / rings));
    const v = 0.5 - 0.5 * Math.cos(latitude);
    spine.push({ latitude, v, station: catmullRomStation(points, v, true) });
  }
  const positions = [];
  const uvs = [];
  const indices = [];
  let prevN = null;
  let prevB = null;
  let firstT = null;
  let lastT = null;

  for (let i = 0; i <= rings; i++) {
    const { latitude, v, station } = spine[i];
    const pPrev = spine[Math.max(0, i - 1)].station;
    const pNext = spine[Math.min(rings, i + 1)].station;
    const tangent = normVec([pNext[0] - pPrev[0], pNext[1] - pPrev[1], pNext[2] - pPrev[2]]);
    if (i === 0) firstT = tangent;
    if (i === rings) lastT = tangent;

    let normal;
    if (!prevN) {
      const ref = refUp || (Math.abs(tangent[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1]);
      normal = normVec(crossVec(ref, tangent));
    } else {
      const dot = prevN[0] * tangent[0] + prevN[1] * tangent[1] + prevN[2] * tangent[2];
      const ortho = [prevN[0] - dot * tangent[0], prevN[1] - dot * tangent[1], prevN[2] - dot * tangent[2]];
      normal = Math.hypot(ortho[0], ortho[1], ortho[2]) > 1e-5
        ? normVec(ortho)
        : normVec(crossVec(prevB, tangent));
    }
    const binormal = normVec(crossVec(tangent, normal));
    prevN = normal;
    prevB = binormal;

    const cap = Math.min(1, Math.sin(latitude) / 0.52);
    const vCoord = 0.05 + 0.90 * (i / rings);
    for (let j = 0; j <= sides; j++) {
      const uCoord = j / sides;
      const angle = uCoord * Math.PI * 2;
      const ripple = 1 + depth * Math.cos(folds * angle + twist * v + 0.7 * Math.cos(latitude)) * Math.sin(latitude);
      const asym = Math.sin(angle) >= 0 ? dorsal : ventral;
      const rc = Math.cos(angle) * station[3] * cap * ripple;
      const rs = Math.sin(angle) * station[4] * cap * ripple * asym;
      positions.push(
        station[0] + normal[0] * rc + binormal[0] * rs,
        station[1] + normal[1] * rc + binormal[1] * rs,
        station[2] + normal[2] * rc + binormal[2] * rs,
      );
      uvs.push(uCoord, vCoord);
    }
  }

  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * (sides + 1) + j;
      const b = a + sides + 1;
      indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }

  const s0 = spine[0].station;
  const sN = spine[rings].station;
  const r0 = Math.min(s0[3], s0[4]) * startCap;
  const rN = Math.min(sN[3], sN[4]) * endCap;
  const startCapRing = positions.length / 3;
  for (let j = 0; j <= sides; j++) {
    positions.push(s0[0] - firstT[0] * r0, s0[1] - firstT[1] * r0, s0[2] - firstT[2] * r0);
    uvs.push(j / sides, 0);
  }
  const endCapRing = positions.length / 3;
  for (let j = 0; j <= sides; j++) {
    positions.push(sN[0] + lastT[0] * rN, sN[1] + lastT[1] * rN, sN[2] + lastT[2] * rN);
    uvs.push(j / sides, 1);
  }
  const lastRing = rings * (sides + 1);
  for (let j = 0; j < sides; j++) {
    indices.push(startCapRing + j, j + 1, j);
    indices.push(endCapRing + j, lastRing + j, lastRing + j + 1);
  }
  return makeBufferGeometry(positions, uvs, indices, name);
}

/** Closed asymmetric folded organic sac (no polar UV collapse). */
export function createFoldedSac(rx, ry, rz, opts = {}) {
  const {
    name = 'FoldedSac',
    folds = 5,
    depth = 0.14,
    rings = 10,
    sides = 14,
    asymFn = null,
  } = opts;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= rings; i++) {
    const v = i / rings;
    const lat = Math.PI * v;
    const sinLat = Math.sin(lat);
    const cosLat = Math.cos(lat);
    for (let j = 0; j <= sides; j++) {
      const u = j / sides;
      const phi = u * Math.PI * 2;
      const ripple = 1 + depth * Math.cos(folds * phi + 0.7 * cosLat) * sinLat;
      let px = rx * sinLat * Math.cos(phi) * ripple;
      let py = ry * cosLat;
      let pz = rz * sinLat * Math.sin(phi) * ripple;
      if (asymFn) {
        const out = asymFn(px, py, pz, v, phi);
        if (out) { px = out[0]; py = out[1]; pz = out[2]; }
      }
      positions.push(px, py, pz);
      uvs.push(u, v);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * (sides + 1) + j;
      const b = a + sides + 1;
      indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  return makeBufferGeometry(positions, uvs, indices, name);
}

/** Closed thick-walled revolved cupped vessel (inner floor -> wall -> lip -> outer wall -> base). */
export function createThickCuppedVessel(profile, opts = {}) {
  const {
    name = 'ThickCuppedVessel',
    sides = 28,
    modFn = null,
    tiltX = 0,
  } = opts;
  const m = profile.length - 1;
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= m; i++) {
    const v = i / m;
    const [rBase, yBase] = profile[i];
    for (let j = 0; j <= sides; j++) {
      const u = j / sides;
      const phi = u * Math.PI * 2;
      let r = rBase;
      let y = yBase;
      if (modFn) {
        const out = modFn(rBase, yBase, phi, v, i);
        if (out) { r = out[0]; y = out[1]; }
      }
      positions.push(r * Math.cos(phi), y, r * Math.sin(phi));
      uvs.push(u, v);
    }
  }
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * (sides + 1) + j;
      const b = a + sides + 1;
      indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  if (tiltX) {
    const c = Math.cos(tiltX);
    const s = Math.sin(tiltX);
    for (let i = 0; i < positions.length; i += 3) {
      const y = positions[i + 1];
      const z = positions[i + 2];
      positions[i + 1] = y * c - z * s;
      positions[i + 2] = y * s + z * c;
    }
  }
  return makeBufferGeometry(positions, uvs, indices, name);
}

/** Tapered double-sided undulating fin/membrane strip swept along a 3D spine ([x,y,z,nx,ny,nz]). */
export function createFinStrip(spinePts, spans = 4, rings = 24, name = 'FinStrip') {
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i <= rings; i++) {
    const v = i / rings;
    const st = catmullRomStation(spinePts, v, false);
    for (let j = 0; j <= spans; j++) {
      const s = j / spans;
      const wave = Math.sin(v * Math.PI * 6) * s * s * 0.25;
      positions.push(
        st[0] + st[3] * s,
        st[1] + st[4] * s + wave,
        st[2] + st[5] * s,
      );
      uvs.push(s, v);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < spans; j++) {
      const a = i * (spans + 1) + j;
      const b = a + spans + 1;
      indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  return makeBufferGeometry(positions, uvs, indices, name);
}

/** Closed watertight revolved vessel/cup with fanned pole caps (zero collapsed faces/UVs). */
function createClosedCuppedVessel(profile, opts = {}) {
  const {
    name = 'ClosedCuppedVessel',
    sides = 28,
    modFn = null,
    tiltX = 0,
  } = opts;
  const startIsPole = profile[0][0] <= 1e-4;
  const endIsPole = profile[profile.length - 1][0] <= 1e-4;
  const ringStart = startIsPole ? 1 : 0;
  const ringEnd = endIsPole ? profile.length - 2 : profile.length - 1;
  const m = profile.length - 1;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = ringStart; i <= ringEnd; i++) {
    const v = i / m;
    const [rBase, yBase] = profile[i];
    for (let j = 0; j <= sides; j++) {
      const u = j / sides;
      const phi = u * Math.PI * 2;
      let r = rBase;
      let y = yBase;
      if (modFn) {
        const out = modFn(rBase, yBase, phi, v, i);
        if (out) { r = out[0]; y = out[1]; }
      }
      positions.push(r * Math.cos(phi), y, r * Math.sin(phi));
      uvs.push(u, v);
    }
  }

  const ringCount = ringEnd - ringStart;
  for (let i = 0; i < ringCount; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * (sides + 1) + j;
      const b = a + sides + 1;
      indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }

  if (startIsPole) {
    const [r0, y0] = profile[0];
    const poleOffset = positions.length / 3;
    for (let j = 0; j < sides; j++) {
      const u = (j + 0.5) / sides;
      const phi = u * Math.PI * 2;
      let y = y0;
      if (modFn) {
        const out = modFn(r0, y0, phi, 0, 0);
        if (out) y = out[1];
      }
      positions.push(0, y, 0);
      uvs.push(u, 0);
    }
    for (let j = 0; j < sides; j++) {
      indices.push(poleOffset + j, j + 1, j);
    }
  }

  if (endIsPole) {
    const lastIdx = profile.length - 1;
    const [rN, yN] = profile[lastIdx];
    const poleOffset = positions.length / 3;
    const prevRing = ringCount * (sides + 1);
    for (let j = 0; j < sides; j++) {
      const u = (j + 0.5) / sides;
      const phi = u * Math.PI * 2;
      let y = yN;
      if (modFn) {
        const out = modFn(rN, yN, phi, 1, lastIdx);
        if (out) y = out[1];
      }
      positions.push(0, y, 0);
      uvs.push(u, 1);
    }
    for (let j = 0; j < sides; j++) {
      indices.push(prevRing + j, prevRing + j + 1, poleOffset + j);
    }
  }

  if (tiltX) {
    const c = Math.cos(tiltX);
    const s = Math.sin(tiltX);
    for (let i = 0; i < positions.length; i += 3) {
      const y = positions[i + 1];
      const z = positions[i + 2];
      positions[i + 1] = y * c - z * s;
      positions[i + 2] = y * s + z * c;
    }
  }
  return makeBufferGeometry(positions, uvs, indices, name);
}

/** Closed smooth folded sac using fanned poles (zero collapsed polar triangles). */
function createClosedSac(rx, ry, rz, opts = {}) {
  const {
    name = 'ClosedSac',
    folds = 5,
    depth = 0.14,
    rings = 10,
    sides = 14,
    asymFn = null,
  } = opts;
  const profile = [];
  for (let i = 0; i <= rings; i++) {
    const lat = Math.PI * (i / rings);
    const sinLat = i === 0 || i === rings ? 0 : Math.sin(lat);
    profile.push([sinLat, Math.cos(lat)]);
  }
  const g = createClosedCuppedVessel(profile, {
    name,
    sides,
    modFn: (r, y, phi, v) => {
      const ripple = r > 0 ? 1 + depth * Math.cos(folds * phi + 0.7 * y) * r : 1;
      return [r * ripple, y];
    },
  });
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i) * rx;
    const py = pos.getY(i) * ry;
    const pz = pos.getZ(i) * rz;
    if (asymFn) {
      const out = asymFn(px, py, pz, 0.5 - 0.5 * pos.getY(i), Math.atan2(pz, px));
      if (out) { pos.setXYZ(i, out[0], out[1], out[2]); continue; }
    }
    pos.setXYZ(i, px, py, pz);
  }
  pos.needsUpdate = true;
  return finalizeOrganicGeometry(g, name);
}

// ── 1. Pilgrim Spine (radius: 16, forward +Z, bounds ~23 x 5.8 x 16.5) ───────────────────────

export function createPilgrimVertebraGeometry() {
  // Lower waisted centrum spool — recessed dorsal floor leaves an open neural canal for ps_cord.
  const centrum = createFoldedLobe([
    [0, -0.75, -3.5, 1.38, 0.76],
    [0, -0.68, -1.6, 1.85, 0.82],
    [0, -0.72, 0.5, 1.62, 0.74],
    [0, -0.58, 2.7, 2.05, 0.88],
    [0, -0.35, 4.9, 1.62, 0.80],
    [0, -0.32, 6.8, 0.92, 0.52],
  ], { folds: 5, depth: 0.14, rings: 16, sides: 12, dorsal: 0.70, ventral: 1.05, refUp: [0, 1, 0] });

  // Forward articulating prow condyle wedge that locks into the ahead vertebra's posterior fork.
  const condyle = createFoldedLobe([
    [0, 0.05, 3.6, 1.15, 0.62],
    [0, 0.28, 5.7, 1.28, 0.68],
    [0, 0.18, 7.6, 0.86, 0.48],
    [0, 0.02, 8.8, 0.36, 0.24],
  ], { folds: 4, depth: 0.12, rings: 10, sides: 10, dorsal: 1.1, ventral: 0.7, refUp: [0, 1, 0] });

  const parts = [centrum, condyle];

  for (const side of [-1, 1]) {
    // Swept leading transverse wing process with crisp dorsal keel ridge.
    parts.push(createFoldedLobe([
      [side * 1.45, 0.0, 2.4, 1.35, 0.54],
      [side * 4.4, 0.55, 1.5, 1.72, 0.62],
      [side * 7.8, 0.35, -0.6, 1.48, 0.44],
      [side * 10.6, -0.25, -3.4, 0.82, 0.26],
      [side * 11.4, -0.55, -4.6, 0.32, 0.14],
    ], { folds: 4, depth: 0.13, rings: 14, sides: 10, dorsal: 1.25, ventral: 0.55, refUp: [0, 1, 0] }));

    // Raised dorsal wing rib bracing the transverse load path.
    parts.push(createFoldedLobe([
      [side * 1.85, 0.82, 1.6, 0.52, 0.40],
      [side * 5.2, 1.05, 0.1, 0.60, 0.42],
      [side * 8.6, 0.42, -2.4, 0.34, 0.24],
    ], { folds: 3, depth: 0.12, rings: 10, sides: 8, refUp: [0, 1, 0] }));

    // Secondary swept trailing rib-spur leaving a negative-space notch before the rear fork.
    parts.push(createFoldedLobe([
      [side * 2.0, -0.15, -0.4, 0.88, 0.42],
      [side * 4.9, 0.08, -2.2, 0.92, 0.36],
      [side * 7.4, -0.22, -4.5, 0.48, 0.22],
    ], { folds: 3, depth: 0.12, rings: 10, sides: 8, refUp: [0, 1, 0] }));

    // Flanking neural-arch cheek pillars framing the open dorsal saddle & ganglion seat.
    parts.push(createFoldedLobe([
      [side * 1.55, -0.25, 3.2, 0.68, 0.62],
      [side * 2.15, 1.15, 1.6, 0.72, 0.68],
      [side * 2.25, 1.38, -0.2, 0.74, 0.66],
      [side * 1.95, 0.82, -2.1, 0.64, 0.56],
    ], { folds: 4, depth: 0.12, rings: 12, sides: 10, refUp: [0, 1, 0] }));

    // Anterior keyhole collar flange framing the incoming cord socket.
    parts.push(createFoldedLobe([
      [side * 1.25, 0.55, 3.2, 0.48, 0.58],
      [side * 1.75, 1.25, 4.4, 0.56, 0.50],
      [side * 1.10, 1.35, 5.4, 0.42, 0.38],
    ], { folds: 3, depth: 0.10, rings: 8, sides: 8, refUp: [0, 1, 0] }));

    // Forked posterior interlocking zygapophysis prongs cradling the exiting nerve cord.
    parts.push(createFoldedLobe([
      [side * 1.45, 0.12, -1.6, 0.82, 0.58],
      [side * 2.55, 0.36, -3.5, 0.88, 0.54],
      [side * 2.45, 0.14, -5.4, 0.64, 0.38],
      [side * 1.65, -0.08, -6.7, 0.32, 0.22],
    ], { folds: 3, depth: 0.12, rings: 12, sides: 8, refUp: [0, 1, 0] }));
  }

  // Sculpted dorsal arch collar behind the ganglion — leaves central canal visibly open above.
  parts.push(createFoldedLobe([
    [-1.85, 0.95, -2.35, 0.42, 0.36],
    [-0.95, 1.62, -2.85, 0.46, 0.38],
    [0.0, 1.80, -3.05, 0.52, 0.42],
    [0.95, 1.62, -2.85, 0.46, 0.38],
    [1.85, 0.95, -2.35, 0.42, 0.36],
  ], { folds: 4, depth: 0.12, rings: 12, sides: 8, refUp: [0, 0, 1] }));

  return mergeFaunaGeometries(parts, 'Pilgrim_Vertebra_Body');
}

export function createPilgrimGanglionGeometry() {
  // Multi-lobed dorsal ganglion soma cradled inside the open bone arch + 4 root commissures.
  const soma = createFoldedLobe([
    [0, 1.25, -1.65, 0.62, 0.46],
    [0, 1.82, -0.45, 1.05, 0.72],
    [0, 1.98, 0.65, 1.22, 0.82],
    [0, 1.68, 1.85, 0.88, 0.60],
    [0, 1.15, 2.75, 0.46, 0.36],
  ], { folds: 5, depth: 0.14, rings: 14, sides: 12, refUp: [0, 1, 0] });

  const parts = [soma];
  for (const side of [-1, 1]) {
    parts.push(createFoldedLobe([
      [side * 0.55, 1.68, 0.95, 0.34, 0.28],
      [side * 1.42, 1.38, 1.35, 0.28, 0.24],
      [side * 1.95, 1.05, 1.55, 0.22, 0.20],
    ], { folds: 3, depth: 0.08, rings: 8, sides: 8, refUp: [0, 1, 0] }));
    parts.push(createFoldedLobe([
      [side * 0.52, 1.56, -0.55, 0.32, 0.26],
      [side * 1.38, 1.25, -0.85, 0.26, 0.22],
      [side * 1.88, 0.88, -1.15, 0.20, 0.18],
    ], { folds: 3, depth: 0.08, rings: 8, sides: 8, refUp: [0, 1, 0] }));
  }
  return mergeFaunaGeometries(parts, 'Pilgrim_Route_Ganglion');
}

export function createPilgrimCordGeometry() {
  // Mounted at (0, -0.22, -3.55) in faunaVisuals.js.
  // Primary braided nerve cord running unmistakably through the open neural canal and out the rear fork.
  const mainCord = createFoldedLobe([
    [0.0, 0.95, 6.2, 0.62, 0.50],
    [0.24, 1.02, 4.1, 0.72, 0.56],
    [-0.18, 0.86, 1.8, 0.78, 0.62],
    [0.0, 0.42, 0.0, 0.94, 0.74],
    [-0.78, 0.16, -1.9, 0.84, 0.68],
    [0.62, 0.04, -3.8, 0.72, 0.58],
    [-0.36, -0.06, -5.5, 0.52, 0.42],
    [0.10, -0.10, -6.8, 0.28, 0.24],
  ], { folds: 4, depth: 0.15, rings: 22, sides: 10, refUp: [0, 1, 0] });

  // Intertwined secondary companion nerve strand for unmistakably organic cord silhouette.
  const braid = createFoldedLobe([
    [0.42, 1.08, 4.9, 0.30, 0.26],
    [-0.34, 1.12, 2.7, 0.34, 0.28],
    [0.48, 0.64, 0.8, 0.38, 0.32],
    [-0.42, 0.46, -1.0, 0.38, 0.32],
    [0.36, 0.32, -2.8, 0.34, 0.28],
    [-0.58, 0.18, -4.6, 0.28, 0.24],
    [0.18, 0.02, -6.1, 0.20, 0.18],
  ], { folds: 3, depth: 0.12, rings: 18, sides: 8, refUp: [0, 1, 0] });

  // Segmented myelin-sheath collar nodes along the emergent tail cord.
  const collarA = createClosedSac(1.22, 0.96, 0.78, {
    folds: 6, depth: 0.14, rings: 8, sides: 12,
    asymFn: (x, y, z) => [x - 0.12, y + 0.34, z - 0.35],
  });
  const collarB = createClosedSac(1.02, 0.80, 0.66, {
    folds: 6, depth: 0.14, rings: 8, sides: 12,
    asymFn: (x, y, z) => [x + 0.28, y + 0.10, z - 3.25],
  });
  const endNode = createClosedSac(0.76, 0.58, 0.82, {
    folds: 5, depth: 0.14, rings: 8, sides: 10,
    asymFn: (x, y, z) => [x - 0.14, y - 0.06, z - 5.9],
  });

  return mergeFaunaGeometries([mainCord, braid, collarA, collarB, endNode], 'Pilgrim_Route_Cord');
}

// ── 2. Suture Mite (radius: 4, forward +Z, bounds ~11.6 x 2.2 x 9.6) ─────────────────────────

export function createSutureMiteBodyGeometry() {
  // Low broad shield-like cephalothorax tapering toward the forward mandible mounts.
  const thorax = createFoldedLobe([
    [0, -0.05, -0.15, 1.55, 0.68],
    [0, 0.14, 0.75, 2.28, 0.80],
    [0, 0.16, 1.68, 2.02, 0.72],
    [0, 0.02, 2.48, 1.32, 0.48],
  ], { folds: 5, depth: 0.10, rings: 12, sides: 14, dorsal: 1.05, ventral: 0.55, refUp: [0, 1, 0] });

  // Pinched pedicel waist clearly separating cephalothorax from segmented abdomen.
  const waist = createFoldedLobe([
    [0, -0.02, -0.68, 1.08, 0.54],
    [0, 0.02, -0.05, 1.16, 0.58],
  ], { folds: 4, depth: 0.10, rings: 6, sides: 10, refUp: [0, 1, 0] });

  // Three overlapping stepped low dorsal tergite armor plates forming the abdomen.
  const seg1 = createFoldedLobe([
    [0, 0.06, -1.55, 2.15, 0.76],
    [0, 0.18, -0.98, 2.02, 0.74],
    [0, 0.04, -0.52, 1.55, 0.60],
  ], { folds: 5, depth: 0.13, rings: 8, sides: 14, dorsal: 1.12, ventral: 0.52, refUp: [0, 1, 0] });

  const seg2 = createFoldedLobe([
    [0, 0.04, -2.42, 2.08, 0.74],
    [0, 0.14, -1.78, 2.28, 0.82],
    [0, 0.02, -1.25, 1.85, 0.66],
  ], { folds: 6, depth: 0.14, rings: 8, sides: 14, dorsal: 1.14, ventral: 0.50, refUp: [0, 1, 0] });

  // Squared-off rear turret segment that seats the flared spinneret cluster.
  const seg3 = createFoldedLobe([
    [0, 0.08, -3.12, 1.38, 0.62],
    [0, 0.16, -2.55, 1.82, 0.72],
    [0, 0.06, -2.02, 1.65, 0.66],
  ], { folds: 5, depth: 0.13, rings: 8, sides: 12, dorsal: 1.05, ventral: 0.56, refUp: [0, 1, 0] });

  const parts = [thorax, waist, seg1, seg2, seg3];

  // Paired armored brow cowls framing the recessed sensory eye socket at (0, 0.72, 2.05).
  for (const side of [-1, 1]) {
    parts.push(createFoldedLobe([
      [side * 1.48, 0.34, 1.42, 0.36, 0.28],
      [side * 1.12, 0.68, 1.92, 0.38, 0.30],
      [side * 0.76, 0.56, 2.38, 0.24, 0.20],
    ], { folds: 3, depth: 0.10, rings: 8, sides: 8, refUp: [0, 1, 0] }));
  }

  return mergeFaunaGeometries(parts, 'SutureMite_Carapace');
}

export function createSutureMiteLegsGeometry() {
  const legs = [];
  const specs = [
    // [rootZ, kneeX, kneeZ, tipX, tipZ] — low wide arachnid stance with clear knee bends.
    [1.15, 3.65, 2.15, 5.15, 3.05],
    [0.15, 4.25, -0.05, 5.85, -0.28],
    [-1.05, 3.75, -2.15, 5.25, -3.45],
  ];
  for (const side of [-1, 1]) {
    for (const [zRoot, kx, kz, tx, tz] of specs) {
      // Coxa -> femur up slightly to sharp raised knee joint.
      legs.push(createFoldedLobe([
        [side * 1.55, -0.05, zRoot, 0.38, 0.28],
        [side * ((1.55 + kx) * 0.5), 0.36, (zRoot + kz) * 0.5, 0.30, 0.24],
        [side * kx, 0.58, kz, 0.34, 0.28],
      ], { folds: 4, depth: 0.10, rings: 8, sides: 8, refUp: [0, 1, 0] }));
      // Knee -> sloping tibia -> hooked claw tarsus anchoring low.
      legs.push(createFoldedLobe([
        [side * kx, 0.58, kz, 0.30, 0.24],
        [side * ((kx + tx) * 0.52), 0.04, (kz + tz) * 0.5, 0.22, 0.18],
        [side * tx, -0.78, tz, 0.12, 0.10],
      ], { folds: 3, depth: 0.10, rings: 8, sides: 8, refUp: [0, 1, 0] }));
    }
  }
  return mergeFaunaGeometries(legs, 'SutureMite_Legs');
}

export function createSutureMiteMandiblesGeometry() {
  // Mounted at (0, 0.05, 1.8). Wide bowed opposed caliper pincers with inner serrated teeth.
  const pair = [];
  for (const side of [-1, 1]) {
    // Broad basal condyle anchored into the cheek socket.
    pair.push(createClosedSac(0.56, 0.42, 0.62, {
      folds: 4, depth: 0.12, rings: 7, sides: 10,
      asymFn: (x, y, z) => [x + side * 1.05, y + 0.04, z + 0.12],
    }));
    // Outer sweeping curved blade arcing out then sharply inward into opposed tip.
    pair.push(createFoldedLobe([
      [side * 1.08, 0.02, 0.05, 0.46, 0.30],
      [side * 2.02, 0.10, 1.05, 0.44, 0.28],
      [side * 1.98, 0.10, 2.08, 0.36, 0.24],
      [side * 1.18, 0.06, 2.92, 0.28, 0.18],
      [side * 0.32, 0.04, 3.24, 0.14, 0.10],
    ], { folds: 3, depth: 0.12, rings: 12, sides: 8, dorsal: 1.0, ventral: 0.72, refUp: [0, 1, 0] }));
    // Two inward-facing opposing serration teeth jutting into the caliper gap.
    pair.push(createFoldedLobe([
      [side * 1.68, 0.08, 1.38, 0.22, 0.16],
      [side * 1.02, 0.08, 1.52, 0.14, 0.10],
    ], { folds: 3, depth: 0.08, rings: 5, sides: 6, refUp: [0, 1, 0] }));
    pair.push(createFoldedLobe([
      [side * 1.46, 0.07, 2.38, 0.20, 0.14],
      [side * 0.78, 0.06, 2.34, 0.12, 0.09],
    ], { folds: 3, depth: 0.08, rings: 5, sides: 6, refUp: [0, 1, 0] }));
  }
  return mergeFaunaGeometries(pair, 'SutureMite_Mandibles');
}

export function createSutureMiteSpinneretsGeometry() {
  // Mounted at (0, 0.15, -1.9). Distinct flared 3-nozzle silk-loom turret + upturned guide palps.
  const parts = [];
  // Turret mounting collar sealing against the squared rear tergite.
  parts.push(createFoldedLobe([
    [0, 0.08, 0.15, 1.32, 0.56],
    [0, 0.14, -0.58, 1.48, 0.62],
    [0, 0.12, -1.05, 1.18, 0.52],
  ], { folds: 5, depth: 0.14, rings: 8, sides: 12, refUp: [0, 1, 0] }));

  // Central stout tapered extrusion nozzle extending straight aft.
  parts.push(createFoldedLobe([
    [0, 0.08, -0.72, 0.52, 0.44],
    [0, 0.12, -1.95, 0.40, 0.34],
    [0, 0.08, -2.72, 0.46, 0.38],
    [0, 0.06, -3.02, 0.24, 0.20],
  ], { folds: 5, depth: 0.12, rings: 10, sides: 10, refUp: [0, 1, 0] }));

  for (const side of [-1, 1]) {
    // Wide-flared lateral silk nozzles with bulbous spinneret lips.
    parts.push(createFoldedLobe([
      [side * 0.78, 0.08, -0.55, 0.46, 0.38],
      [side * 1.42, 0.14, -1.55, 0.34, 0.28],
      [side * 1.88, 0.08, -2.35, 0.40, 0.32],
      [side * 2.02, 0.06, -2.64, 0.22, 0.18],
    ], { folds: 4, depth: 0.12, rings: 10, sides: 8, refUp: [0, 1, 0] }));

    // Upturned dorsal silk-guide palps framing the nozzle fan.
    parts.push(createFoldedLobe([
      [side * 0.62, 0.42, -0.55, 0.24, 0.20],
      [side * 0.92, 0.88, -1.18, 0.20, 0.18],
      [side * 0.76, 1.05, -1.78, 0.12, 0.10],
    ], { folds: 3, depth: 0.10, rings: 8, sides: 8, refUp: [0, 1, 0] }));
  }

  return mergeFaunaGeometries(parts, 'SutureMite_Spinnerets');
}

export function createSutureMiteEyeGeometry() {
  // Low sleek compound visor cluster nestled inside the armored brow pocket.
  const main = createClosedSac(0.76, 0.30, 0.44, {
    folds: 4, depth: 0.08, rings: 8, sides: 12,
    asymFn: (x, y, z) => [x, y - 0.08, z + 0.08],
  });
  const parts = [main];
  for (const side of [-1, 1]) {
    parts.push(createClosedSac(0.28, 0.18, 0.24, {
      folds: 3, depth: 0.06, rings: 6, sides: 8,
      asymFn: (x, y, z) => [x + side * 0.66, y + 0.02, z - 0.08],
    }));
  }
  return mergeFaunaGeometries(parts, 'SutureMite_SensoryEye');
}

// ── 3. Stone Lung (radius: 46, rooted craggy vent + inset pleated throat) ───────────────────

const STONE_LUNG_TILT_X = -0.22;

export function createStoneLungMoundGeometry() {
  // Steep deep crater lip with angular terraced outer mineral strata (zero collapsed poles).
  const profile = [
    [0.0, -4.4],
    [4.6, -4.1],
    [6.4, -1.6],
    [7.8, 2.2],
    [9.4, 6.2],
    [10.2, 7.8],
    [12.4, 6.8],
    [12.0, 4.4],
    [15.6, 2.6],
    [15.2, 0.0],
    [19.2, -2.4],
    [21.4, -5.2],
    [14.2, -5.6],
    [0.0, -5.7],
  ];
  const mantle = createClosedCuppedVessel(profile, {
    name: 'StoneLung_RockMantle',
    sides: 36,
    modFn: (r, y, phi, v) => {
      if (r <= 1e-4) return [0, y];
      const strata = 1
        + 0.095 * Math.cos(7 * phi + 0.45 * v * Math.PI)
        + 0.065 * Math.sin(3 * phi + 1.0)
        + 0.048 * Math.cos(11 * phi - 0.6)
        + 0.028 * Math.sin(17 * phi + 1.3 * v);
      const ellip = Math.hypot(1.06 * Math.cos(phi), 0.78 * Math.sin(phi));
      const rimCrag = v > 0.28 && v < 0.52 ? 0.95 * Math.sin(7 * phi + 0.4) + 0.42 * Math.cos(13 * phi) : 0.35 * Math.sin(5 * phi);
      return [r * strata * ellip, y + rimCrag * Math.sin(v * Math.PI)];
    },
  });

  // 7 asymmetric asteroid-anchoring root buttresses descending steeply from the chimney to flat talons.
  const parts = [mantle];
  const rootAngles = [0.05, 0.92, 1.88, 2.74, 3.66, 4.55, 5.42];
  for (let i = 0; i < rootAngles.length; i++) {
    const a = rootAngles[i];
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const reach = i % 2 === 0 ? 1.08 : 0.92;
    const ex = 1.06 * ca;
    const ez = 0.78 * sa;
    const rFactor = Math.hypot(ex, ez);
    const nx = ca * 1.06 / rFactor;
    const nz = sa * 0.78 / rFactor;
    const tx = -nz;
    const tz = nx;
    const curve = (i % 3 - 1) * 1.65;
    parts.push(createFoldedLobe([
      [ex * 10.6, 4.2, ez * 10.6, 1.65, 1.95],
      [ex * 14.8 + tx * curve * 0.35, 1.4, ez * 14.8 + tz * curve * 0.35, 1.95, 2.05],
      [ex * 19.6 * reach + tx * curve * 0.75, -2.5, ez * 19.6 * reach + tz * curve * 0.75, 1.80, 1.45],
      [ex * 23.6 * reach + tx * curve, -4.7, ez * 23.6 * reach + tz * curve, 1.30, 0.78],
      [ex * 26.2 * reach + tx * curve * 1.15, -5.25, ez * 26.2 * reach + tz * curve * 1.15, 0.52, 0.34],
    ], { folds: 4, depth: 0.16, rings: 12, sides: 8, dorsal: 1.25, ventral: 0.45, refUp: [0, 1, 0] }));
  }

  const g = mergeFaunaGeometries(parts, 'StoneLung_RockMantle');
  g.rotateX(STONE_LUNG_TILT_X);
  return finalizeOrganicGeometry(g, 'StoneLung_RockMantle');
}

export function createStoneLungThroatGeometry() {
  // Deeply inset concentric pleated gill-sphincter collar sitting 2.6 WU below the outer stone rim.
  const profile = [
    [5.2, -3.1],
    [5.8, -0.4],
    [6.6, 2.2],
    [7.8, 4.6],
    [9.1, 4.9],
    [9.6, 3.0],
    [8.7, -0.2],
    [7.4, -3.2],
    [5.2, -3.1],
  ];
  const collar = createClosedCuppedVessel(profile, {
    name: 'StoneLung_GillThroat',
    sides: 32,
    modFn: (r, y, phi, v) => {
      const pleat = 1 + 0.14 * Math.cos(8 * phi);
      const ellip = Math.hypot(1.04 * Math.cos(phi), 0.76 * Math.sin(phi));
      return [r * pleat * ellip, y + 0.52 * Math.cos(8 * phi) * (v > 0.2 && v < 0.7 ? 1 : 0.3)];
    },
  });

  // 8 inward-arching radial filter septa/gills overhanging the dark throat pit.
  const parts = [collar];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.18;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const ex = 1.04 * ca;
    const ez = 0.76 * sa;
    parts.push(createFoldedLobe([
      [ex * 9.0, 4.55, ez * 9.0, 0.58, 0.72],
      [ex * 7.2, 3.15, ez * 7.2, 0.48, 0.85],
      [ex * 5.2, 1.55, ez * 5.2, 0.34, 0.62],
    ], { folds: 3, depth: 0.12, rings: 8, sides: 8, refUp: [ca, 0, sa] }));
  }

  const g = mergeFaunaGeometries(parts, 'StoneLung_GillThroat');
  g.rotateX(STONE_LUNG_TILT_X);
  return finalizeOrganicGeometry(g, 'StoneLung_GillThroat');
}

export function createStoneLungCoreGeometry() {
  // Multi-chambered pulsating alveolar spore bladder seated deep inside the gill shadow.
  const parts = [
    createClosedSac(3.8, 2.0, 3.0, {
      folds: 6, depth: 0.18, rings: 10, sides: 14,
      asymFn: (x, y, z) => [x, y - 0.55, z],
    }),
  ];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    const r = i % 2 === 0 ? 2.55 : 2.15;
    parts.push(createClosedSac(1.75, 1.55 + (i % 2) * 0.35, 1.48, {
      folds: 5, depth: 0.16, rings: 8, sides: 10,
      asymFn: (x, y, z) => [x + Math.cos(a) * r * 1.06, y + 0.25 + (i % 2) * 0.28, z + Math.sin(a) * r * 0.76],
    }));
  }
  const g = mergeFaunaGeometries(parts, 'StoneLung_SporeBladder');
  g.rotateX(STONE_LUNG_TILT_X);
  return finalizeOrganicGeometry(g, 'StoneLung_SporeBladder');
}

// ── 4. Spindle Mother (radius: 34, fluted spindle + calyx basket cradling sacs & juveniles) ──

export function createSpindleMotherBodyGeometry() {
  // Dramatic waisted helical spindle core tapering to needle root & crown neck.
  const spindle = createFoldedLobe([
    [0.0, -11.8, 0.0, 0.72, 0.68],
    [-0.3, -8.2, 0.2, 2.55, 2.40],
    [-0.35, -4.0, 0.25, 3.95, 3.65],
    [0.25, -0.4, -0.2, 2.95, 2.75],
    [-0.2, 2.6, 0.15, 2.60, 2.42],
    [0.1, 6.0, -0.1, 2.85, 2.68],
    [0.0, 8.8, 0.0, 1.35, 1.28],
  ], {
    folds: 6,
    depth: 0.22,
    twist: Math.PI * 1.6,
    rings: 24,
    sides: 16,
    startCap: 0.55,
    endCap: 0.55,
    refUp: [1, 0, 0],
  });

  const parts = [spindle];

  // Three curled basal stabilizer fronds anchoring the lower spindle taper.
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    parts.push(createFoldedLobe([
      [ca * 1.1, -9.2, sa * 1.1, 0.95, 0.42],
      [ca * 2.8, -10.8, sa * 2.8, 0.72, 0.30],
      [ca * 3.9, -12.1, sa * 3.9, 0.34, 0.18],
    ], { folds: 3, depth: 0.12, rings: 8, sides: 8, refUp: [ca, 0, sa] }));
  }

  return mergeFaunaGeometries(parts, 'SpindleMother_Spindle');
}

function spindlePodPositions() {
  const pods = [];
  // Two clear bold tiers (10 sculpted cupped calyxes instead of 15 tiny bumps).
  const tiers = [
    { y: -3.8, r: 4.55, count: 5, phase: 0.0, scale: 1.12 },
    { y: 2.6, r: 3.35, count: 5, phase: Math.PI / 5, scale: 0.88 },
  ];
  for (const tier of tiers) {
    for (let i = 0; i < tier.count; i++) {
      const a = (i / tier.count) * Math.PI * 2 + tier.phase;
      pods.push({ x: Math.cos(a) * tier.r, y: tier.y, z: Math.sin(a) * tier.r, a, r: tier.r, scale: tier.scale });
    }
  }
  return pods;
}

const SPINDLE_JUVENILE_SLOTS = [
  { a: 0.15, r: 8.6, y: 1.2 },
  { a: 1.40, r: 8.1, y: 2.6 },
  { a: 2.68, r: 8.8, y: 0.3 },
  { a: 3.92, r: 8.2, y: 2.1 },
  { a: 5.18, r: 8.7, y: 0.8 },
];

export function createSpindleMotherCalyxesGeometry() {
  const parts = [];

  // 1. Flared 3-petal cupped calyx cradles enveloping every spore sac.
  for (const p of spindlePodPositions()) {
    const ca = Math.cos(p.a);
    const sa = Math.sin(p.a);
    const tx = -sa;
    const tz = ca;
    const s = p.scale;
    // Lower cradling boat-petal sweeping underneath and up around the outer sac tip.
    parts.push(createFoldedLobe([
      [ca * (p.r * 0.56), p.y - 0.95 * s, sa * (p.r * 0.56), 1.35 * s, 0.36 * s],
      [ca * (p.r * 1.08), p.y - 0.62 * s, sa * (p.r * 1.08), 1.62 * s, 0.34 * s],
      [ca * (p.r * 1.48), p.y + 0.15 * s, sa * (p.r * 1.48), 1.12 * s, 0.24 * s],
      [ca * (p.r * 1.56), p.y + 0.88 * s, sa * (p.r * 1.56), 0.36 * s, 0.14 * s],
    ], { folds: 3, depth: 0.12, rings: 8, sides: 8, refUp: [0, 1, 0] }));
    // Flanking left/right side bract petals cupping each sac snugly.
    for (const side of [-1, 1]) {
      parts.push(createFoldedLobe([
        [ca * (p.r * 0.64) + tx * side * 0.52 * s, p.y - 0.25 * s, sa * (p.r * 0.64) + tz * side * 0.52 * s, 0.72 * s, 0.28 * s],
        [ca * (p.r * 1.12) + tx * side * 1.12 * s, p.y + 0.22 * s, sa * (p.r * 1.12) + tz * side * 1.12 * s, 0.84 * s, 0.26 * s],
        [ca * (p.r * 1.40) + tx * side * 0.76 * s, p.y + 0.98 * s, sa * (p.r * 1.40) + tz * side * 0.76 * s, 0.32 * s, 0.15 * s],
      ], { folds: 3, depth: 0.10, rings: 7, sides: 6, refUp: [ca, 0, sa] }));
    }
  }

  // 2. Five overarching maternal cradle-bough arms forming the outer calyx basket around juveniles.
  for (const j of SPINDLE_JUVENILE_SLOTS) {
    const ca = Math.cos(j.a);
    const sa = Math.sin(j.a);
    const tx = -sa;
    const tz = ca;
    // Main sweeping cradling rib-arm underneath & outboard of each juvenile.
    parts.push(createFoldedLobe([
      [ca * 2.5, -6.4, sa * 2.5, 1.38, 0.58],
      [ca * 6.4, -4.6, sa * 6.4, 1.72, 0.52],
      [ca * (j.r + 1.9), j.y - 1.6, sa * (j.r + 1.9), 1.48, 0.40],
      [ca * (j.r + 2.3), j.y + 2.2, sa * (j.r + 2.3), 1.02, 0.30],
      [ca * (j.r + 0.2), j.y + 5.1, sa * (j.r + 0.2), 0.38, 0.18],
    ], { folds: 4, depth: 0.12, rings: 14, sides: 8, refUp: [ca, 0, sa] }));
    // Shorter forked cradling cradle-lip hugging the underside of the juvenile nest.
    parts.push(createFoldedLobe([
      [ca * 6.4 + tx * 0.85, -4.0, sa * 6.4 + tz * 0.85, 0.76, 0.30],
      [ca * (j.r - 0.1) + tx * 1.45, j.y - 1.7, sa * (j.r - 0.1) + tz * 1.45, 0.72, 0.26],
      [ca * (j.r + 1.1) + tx * 0.95, j.y + 0.6, sa * (j.r + 1.1) + tz * 0.95, 0.34, 0.16],
    ], { folds: 3, depth: 0.10, rings: 8, sides: 6, refUp: [ca, 0, sa] }));
  }

  // 3. Apical 5-petal crown calyx collar cupping sm_crown around y=9.2.
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    parts.push(createFoldedLobe([
      [ca * 1.45, 7.2, sa * 1.45, 0.92, 0.32],
      [ca * 2.55, 8.9, sa * 2.55, 0.98, 0.26],
      [ca * 1.95, 10.9, sa * 1.95, 0.34, 0.16],
    ], { folds: 3, depth: 0.10, rings: 8, sides: 8, refUp: [ca, 0, sa] }));
  }

  return mergeFaunaGeometries(parts, 'SpindleMother_Calyxes');
}

export function createSpindleMotherSacsGeometry() {
  // Plump teardrop spore sacs nestled cleanly inside each 3-petal cupped calyx.
  const sacs = [];
  for (const p of spindlePodPositions()) {
    const ca = Math.cos(p.a);
    const sa = Math.sin(p.a);
    const s = p.scale;
    sacs.push(createFoldedLobe([
      [ca * (p.r * 0.72), p.y - 0.18 * s, sa * (p.r * 0.72), 0.78 * s, 0.72 * s],
      [ca * (p.r * 1.05), p.y + 0.18 * s, sa * (p.r * 1.05), 1.18 * s, 1.05 * s],
      [ca * (p.r * 1.32), p.y + 0.56 * s, sa * (p.r * 1.32), 0.96 * s, 0.86 * s],
      [ca * (p.r * 1.42), p.y + 0.92 * s, sa * (p.r * 1.42), 0.42 * s, 0.38 * s],
    ], { folds: 5, depth: 0.10, rings: 10, sides: 10, refUp: [0, 1, 0] }));
  }
  return mergeFaunaGeometries(sacs, 'SpindleMother_SporeSacs');
}

export function createSpindleMotherCrownGeometry() {
  // Segmented apical pistil-bud spire framed cleanly inside the 5-petal crown collar.
  const spire = createFoldedLobe([
    [0, 7.6, 0, 1.18, 1.10],
    [0, 9.2, 0, 1.62, 1.52],
    [0, 10.9, 0, 1.05, 0.98],
    [0, 12.1, 0, 0.34, 0.32],
  ], { folds: 5, depth: 0.16, twist: 0.9, rings: 12, sides: 12, refUp: [1, 0, 0] });
  const parts = [spire];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    parts.push(createFoldedLobe([
      [ca * 0.85, 8.2, sa * 0.85, 0.62, 0.36],
      [ca * 1.42, 9.6, sa * 1.42, 0.58, 0.30],
      [ca * 0.72, 11.1, sa * 0.72, 0.24, 0.16],
    ], { folds: 3, depth: 0.10, rings: 8, sides: 8, refUp: [ca, 0, sa] }));
  }
  return mergeFaunaGeometries(parts, 'SpindleMother_Crown');
}

export function createSpindleMotherJuvenilesGeometry() {
  // Five miniature tailed spindle-buds nestled closely inside the maternal calyx basket.
  const buds = [];
  for (const j of SPINDLE_JUVENILE_SLOTS) {
    const ca = Math.cos(j.a);
    const sa = Math.sin(j.a);
    const tx = -sa;
    const tz = ca;
    const cx = ca * j.r;
    const cy = j.y;
    const cz = sa * j.r;
    // Miniature fusiform spindle body pitched gracefully upright along the cradling arm.
    buds.push(createFoldedLobe([
      [cx - ca * 0.25, cy - 1.55, cz - sa * 0.25, 0.36, 0.34],
      [cx, cy - 0.15, cz, 0.98, 0.86],
      [cx + ca * 0.12, cy + 1.05, cz + sa * 0.12, 0.72, 0.64],
      [cx + ca * 0.08, cy + 1.85, cz + sa * 0.08, 0.26, 0.24],
    ], { folds: 5, depth: 0.16, twist: 0.7, rings: 10, sides: 10, refUp: [ca, 0, sa] }));
    // Paired tiny budding calyx fin-wings echoing the mother's silhouette.
    for (const side of [-1, 1]) {
      buds.push(createFoldedLobe([
        [cx + tx * side * 0.48, cy - 0.35, cz + tz * side * 0.48, 0.42, 0.18],
        [cx + tx * side * 1.12, cy + 0.15, cz + tz * side * 1.12, 0.46, 0.16],
        [cx + tx * side * 1.02, cy + 0.78, cz + tz * side * 1.02, 0.18, 0.10],
      ], { folds: 3, depth: 0.08, rings: 6, sides: 6, refUp: [0, 1, 0] }));
    }
    // Curling umbilical tether running down from the bud's base and rooting into the body of its
    // maternal cradle-lip (a third of the way up the lip, see createSpindleMotherCalyxesGeometry).
    const lipT = 0.35;
    const lipX = (ca * 6.4 + tx * 0.85) * (1 - lipT) + (ca * (j.r - 0.1) + tx * 1.45) * lipT;
    const lipZ = (sa * 6.4 + tz * 0.85) * (1 - lipT) + (sa * (j.r - 0.1) + tz * 1.45) * lipT;
    const lipY = -4.0 * (1 - lipT) + (j.y - 1.7) * lipT;
    const midY = cy - 2.3;
    buds.push(createFoldedLobe([
      [cx - ca * 0.28, cy - 1.35, cz - sa * 0.28, 0.24, 0.22],
      [cx - ca * 0.95 + tx * 0.18, midY, cz - sa * 0.95 + tz * 0.18, 0.18, 0.16],
      [(cx - ca * 0.95 + lipX) * 0.5 - ca * 0.35, (midY + lipY) * 0.5, (cz - sa * 0.95 + lipZ) * 0.5 - sa * 0.35, 0.13, 0.12],
      [lipX, lipY, lipZ, 0.17, 0.15],
    ], { folds: 3, depth: 0.10, rings: 7, sides: 6, refUp: [0, 1, 0] }));
  }
  return mergeFaunaGeometries(buds, 'SpindleMother_Juveniles');
}

// ── 5. Void Carrier (radius: 80, vessel-scale stratified ark with recessed galleries) ────────

export function createVoidCarrierHullGeometry() {
  // Three crisp flat-topped stepped decks with recessed shadow waist cores between them.
  function makeSweptSlab(profile, xScale, zScale, yOffset, zShift, bowCurve, sides = 32, name = 'Slab') {
    const g = createClosedCuppedVessel(profile, {
      name,
      sides,
      modFn: (r, y, phi, v) => {
        if (r <= 1e-4) return [0, y];
        const edge = 1 + 0.032 * Math.cos(6 * phi) * Math.sin(v * Math.PI);
        return [r * edge, y];
      },
    });
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i) * xScale;
      const py = pos.getY(i) + yOffset;
      const pz = pos.getZ(i) * zScale + zShift + bowCurve * px * px * 0.04;
      pos.setXYZ(i, px, py, pz);
    }
    pos.needsUpdate = true;
    return finalizeOrganicGeometry(g, name);
  }

  // Broad lower flying-wing pontoon deck (flat terrace + beveled hull belly).
  const lowerDeck = makeSweptSlab([
    [0.0, -1.2], [0.78, -1.25], [0.96, -1.55], [1.0, -2.5], [0.92, -3.55], [0.58, -4.35], [0.0, -4.55],
  ], 26.5, 12.6, 0.0, 0.0, -0.32, 36, 'VoidCarrier_LowerDeck');

  // Inset shadow waist A between lower & mid decks (deep horizontal overhang).
  const waistA = makeSweptSlab([
    [0.0, 0.55], [0.95, 0.50], [1.0, -0.45], [0.96, -1.35], [0.0, -1.40],
  ], 17.5, 7.8, 0.0, 0.8, -0.22, 28, 'VoidCarrier_WaistA');

  // Cantilevered stepped mid carrier deck.
  const midDeck = makeSweptSlab([
    [0.0, 2.75], [0.80, 2.72], [0.97, 2.40], [1.0, 1.35], [0.94, 0.55], [0.74, 0.35], [0.0, 0.35],
  ], 21.8, 10.2, 0.0, 1.3, -0.28, 32, 'VoidCarrier_MidDeck');

  // Inset shadow waist B between mid & crown decks.
  const waistB = makeSweptSlab([
    [0.0, 4.35], [0.94, 4.30], [1.0, 3.45], [0.95, 2.55], [0.0, 2.50],
  ], 10.6, 5.8, 0.0, 2.0, -0.14, 24, 'VoidCarrier_WaistB');

  // Sculpted dorsal crown platform hosting the relay beacon crest.
  const crownDeck = makeSweptSlab([
    [0.0, 6.25], [0.72, 6.22], [0.96, 5.80], [1.0, 4.80], [0.92, 4.10], [0.0, 4.05],
  ], 13.4, 7.4, 0.0, 2.4, -0.18, 28, 'VoidCarrier_CrownDeck');

  // Forward armored bow keel prow skids giving unmistakable vessel heading (+Z).
  const prow = createFoldedLobe([
    [0, -2.5, 8.2, 5.2, 1.85],
    [0, -2.2, 12.6, 4.4, 1.55],
    [0, -1.9, 15.8, 2.2, 1.05],
  ], { folds: 4, depth: 0.10, rings: 10, sides: 10, dorsal: 1.0, ventral: 0.72, refUp: [0, 1, 0] });

  return mergeFaunaGeometries([lowerDeck, waistA, midDeck, waistB, crownDeck, prow], 'VoidCarrier_StratifiedHull');
}

export function createVoidCarrierLayersGeometry() {
  const parts = [];
  for (const side of [-1, 1]) {
    // Swept armored rim strakes framing the lower deck leading edge and stern lip.
    parts.push(createFoldedLobe([
      [side * 3.8, -1.65, 11.4, 1.85, 0.88],
      [side * 12.5, -1.55, 8.6, 2.25, 0.96],
      [side * 22.8, -1.75, 1.8, 2.05, 0.88],
      [side * 26.2, -1.95, -5.2, 1.55, 0.68],
      [side * 18.8, -2.10, -11.2, 1.08, 0.48],
    ], { folds: 4, depth: 0.10, rings: 16, sides: 8, refUp: [0, 1, 0] }));

    // Mid-deck cantilevered rim bumper strake.
    parts.push(createFoldedLobe([
      [side * 3.2, 1.65, 10.6, 1.48, 0.74],
      [side * 11.4, 1.72, 7.6, 1.72, 0.82],
      [side * 19.6, 1.52, 1.6, 1.48, 0.70],
      [side * 20.6, 1.38, -5.2, 1.05, 0.52],
    ], { folds: 4, depth: 0.10, rings: 14, sides: 8, refUp: [0, 1, 0] }));

    // 5 heavy load-bearing diagonal buttress struts bridging lower deck -> mid deck across waist A.
    const lowerStruts = [
      [6.2, 8.8, 5.4, 8.4],
      [11.4, 7.2, 10.0, 6.8],
      [16.2, 4.4, 14.2, 4.0],
      [20.2, 0.6, 17.8, 0.4],
      [21.6, -3.8, 18.4, -3.6],
    ];
    for (const [x0, z0, x1, z1] of lowerStruts) {
      parts.push(createFoldedLobe([
        [side * x0, -1.45, z0, 1.12, 0.78],
        [side * ((x0 + x1) * 0.52), -0.35, (z0 + z1) * 0.5, 0.92, 0.64],
        [side * x1, 0.72, z1, 1.02, 0.70],
      ], { folds: 3, depth: 0.08, rings: 7, sides: 8, refUp: [0, 0, 1] }));
    }

    // 3 upper load-bearing buttress pillars bridging mid deck -> crown terrace across waist B.
    const upperStruts = [
      [5.0, 7.2, 4.4, 6.4],
      [9.4, 4.6, 8.2, 4.2],
      [11.8, 0.4, 10.0, 0.4],
    ];
    for (const [x0, z0, x1, z1] of upperStruts) {
      parts.push(createFoldedLobe([
        [side * x0, 2.55, z0, 0.96, 0.66],
        [side * ((x0 + x1) * 0.5), 3.45, (z0 + z1) * 0.5, 0.78, 0.56],
        [side * x1, 4.35, z1, 0.92, 0.62],
      ], { folds: 3, depth: 0.08, rings: 7, sides: 8, refUp: [0, 0, 1] }));
    }
  }

  // Structural relay cradle base collar seated firmly on the crown deck.
  parts.push(createFoldedLobe([
    [0, 6.18, -3.6, 3.1, 0.72],
    [0, 6.42, 2.2, 3.8, 0.85],
    [0, 6.22, 7.6, 2.6, 0.68],
  ], { folds: 4, depth: 0.10, rings: 10, sides: 10, dorsal: 1.0, ventral: 0.55, refUp: [0, 1, 0] }));

  return mergeFaunaGeometries(parts, 'VoidCarrier_CarrierLayers');
}

export function createVoidCarrierNodesGeometry() {
  // 10 brood-lantern nodes cleanly seated in the gallery bays between buttress struts, peeking slightly outboard.
  const pods = [];
  const slots = [
    [9.2, 10.2],
    [14.2, 7.6],
    [19.0, 3.8],
    [22.2, -1.0],
    [19.6, -6.2],
  ];
  for (const side of [-1, 1]) {
    for (const [x, z] of slots) {
      pods.push(createClosedSac(1.38, 1.05, 1.28, {
        folds: 5, depth: 0.12, rings: 8, sides: 10,
        asymFn: (px, py, pz) => [px + side * x, py + 0.15, pz + z],
      }));
    }
  }
  return mergeFaunaGeometries(pods, 'VoidCarrier_BroodNodes');
}

export function createVoidCarrierRelayGeometry() {
  // Crisp multi-fin longitudinal dorsal beacon crest seated in the crown cradle collar.
  const keel = createFoldedLobe([
    [0, 6.75, -3.4, 0.82, 0.74],
    [0, 7.25, 2.2, 1.15, 0.92],
    [0, 6.85, 7.2, 0.74, 0.62],
  ], { folds: 4, depth: 0.10, rings: 10, sides: 10, refUp: [0, 1, 0] });

  const parts = [keel];
  // Three stepped swept relay fins rising steeply along the spine.
  const fins = [
    { z0: 5.4, z1: 2.0, h: 10.6, w: 0.36, d: 1.55 },
    { z0: 2.2, z1: -0.9, h: 9.4, w: 0.32, d: 1.25 },
    { z0: -0.8, z1: -3.5, h: 8.3, w: 0.28, d: 0.98 },
  ];
  for (const f of fins) {
    parts.push(createFoldedLobe([
      [0, 6.85, f.z0, f.w, f.d],
      [0, (6.85 + f.h) * 0.54, (f.z0 + f.z1) * 0.48, f.w * 0.78, f.d * 0.78],
      [0, f.h, f.z1, f.w * 0.38, f.d * 0.32],
    ], { folds: 3, depth: 0.08, rings: 8, sides: 8, refUp: [1, 0, 0] }));
  }
  // Paired lateral signal winglet bars bracing the forward relay mast.
  for (const side of [-1, 1]) {
    parts.push(createFoldedLobe([
      [side * 0.6, 7.65, 3.2, 0.62, 0.26],
      [side * 3.6, 8.25, 2.2, 0.52, 0.20],
      [side * 5.8, 8.65, 0.9, 0.24, 0.12],
    ], { folds: 3, depth: 0.08, rings: 8, sides: 6, refUp: [0, 1, 0] }));
  }
  return mergeFaunaGeometries(parts, 'VoidCarrier_RelayCrest');
}

export function createVoidCarrierStreamersGeometry() {
  // 4 long multi-tiered tapered aft ribbons fanning wide behind the ark (articulated ch1).
  const streamers = [];
  for (const side of [-1, 1]) {
    // Outer sweeping wingtip streamer ribbon.
    streamers.push(createFoldedLobe([
      [side * 16.4, -1.75, -7.8, 1.55, 0.36],
      [side * 14.8, -2.05, -13.2, 1.32, 0.30],
      [side * 16.0, -2.35, -18.8, 0.92, 0.22],
      [side * 12.6, -2.65, -24.2, 0.38, 0.12],
    ], { folds: 3, depth: 0.12, rings: 14, sides: 8, refUp: [0, 1, 0] }));
    // Longer inner keel trailing streamer ribbon.
    streamers.push(createFoldedLobe([
      [side * 6.8, -2.15, -9.2, 1.28, 0.32],
      [side * 8.6, -2.35, -14.8, 1.04, 0.26],
      [side * 5.6, -2.55, -21.2, 0.72, 0.20],
      [side * 7.2, -2.85, -27.4, 0.28, 0.10],
    ], { folds: 3, depth: 0.12, rings: 16, sides: 8, refUp: [0, 1, 0] }));
  }
  return mergeFaunaGeometries(streamers, 'VoidCarrier_Streamers');
}

// ── 6. Wake Eel (radius: 11, long sleek serpentine spine + swept hydrofoil fins along +Z) ───

const EEL_SPINE = [
  [0.0, 0.16, 10.2, 0.96, 0.74],
  [0.95, 0.20, 7.6, 1.34, 0.98],
  [2.75, 0.16, 3.6, 1.36, 0.98],
  [0.35, 0.08, -1.2, 1.18, 0.88],
  [-2.95, 0.02, -6.4, 0.90, 0.70],
  [-1.25, -0.04, -11.4, 0.56, 0.44],
  [0.95, -0.06, -16.6, 0.22, 0.18],
];

export function createWakeEelBodyGeometry() {
  const body = createFoldedLobe(EEL_SPINE, {
    folds: 5,
    depth: 0.13,
    rings: 38,
    sides: 12,
    dorsal: 1.16,
    ventral: 0.78,
    refUp: [0, 1, 0],
  });
  // Forward-aligned split predatory viper jaws pointing cleanly along +Z.
  const upperJaw = createFoldedLobe([
    [0.0, 0.48, 8.2, 1.18, 0.48],
    [-0.12, 0.42, 10.6, 0.88, 0.36],
    [-0.24, 0.22, 12.6, 0.32, 0.18],
  ], { folds: 3, depth: 0.10, rings: 10, sides: 8, dorsal: 1.15, ventral: 0.65, refUp: [0, 1, 0] });
  const lowerJaw = createFoldedLobe([
    [0.0, -0.22, 8.1, 0.98, 0.38],
    [-0.10, -0.28, 10.4, 0.72, 0.28],
    [-0.22, -0.14, 12.1, 0.26, 0.14],
  ], { folds: 3, depth: 0.08, rings: 10, sides: 8, dorsal: 0.7, ventral: 1.05, refUp: [0, 1, 0] });

  // Swept lateral gill-cheek armor ridges giving a sleek predatory head flare.
  const parts = [body, upperJaw, lowerJaw];
  for (const side of [-1, 1]) {
    parts.push(createFoldedLobe([
      [side * 0.75, 0.18, 9.6, 0.42, 0.34],
      [side * 1.65, 0.22, 7.6, 0.56, 0.38],
      [side * 1.95, 0.16, 5.4, 0.30, 0.22],
    ], { folds: 3, depth: 0.10, rings: 8, sides: 8, refUp: [0, 1, 0] }));
  }
  return mergeFaunaGeometries(parts, 'WakeEel_Body');
}

export function createWakeEelFinsGeometry() {
  // Continuous knife-edged dorsal ribbon crest rising smoothly along the entire spine.
  const dorsalBlade = createFoldedLobe([
    [0.95, 1.08, 7.2, 0.11, 0.52],
    [2.75, 1.28, 3.6, 0.13, 0.88],
    [0.35, 1.18, -1.2, 0.13, 0.96],
    [-2.95, 0.96, -6.4, 0.12, 0.82],
    [-1.25, 0.68, -11.4, 0.10, 0.62],
    [0.95, 0.36, -16.6, 0.08, 0.34],
  ], { folds: 3, depth: 0.12, rings: 32, sides: 8, refUp: [0, 1, 0] });

  // Swept razor-thin hydrofoil pectoral wake-fins flaring back from the gill-shoulders.
  const parts = [dorsalBlade];
  for (const side of [-1, 1]) {
    parts.push(createFoldedLobe([
      [side * 1.15 + 0.95, 0.14, 7.2, 0.76, 0.11],
      [side * 2.85 + 1.65, 0.10, 4.4, 1.18, 0.10],
      [side * 3.85 + 1.95, 0.02, 0.8, 0.88, 0.09],
      [side * 2.95 + 0.65, -0.04, -2.6, 0.32, 0.08],
    ], { folds: 3, depth: 0.10, rings: 14, sides: 8, refUp: [0, 1, 0] }));
  }

  // Swept lateral rear wake membranes tapering into a flared lancet caudal tail fluke.
  const tailLeft = createFoldedLobe([
    [-2.55, 0.02, -5.8, 0.56, 0.09],
    [-2.45, -0.02, -10.8, 0.82, 0.09],
    [-0.15, -0.05, -15.6, 1.05, 0.09],
    [0.45, -0.07, -19.2, 0.28, 0.08],
  ], { folds: 3, depth: 0.10, rings: 16, sides: 8, refUp: [0, 1, 0] });
  const tailRight = createFoldedLobe([
    [-3.25, 0.02, -6.2, 0.48, 0.09],
    [-0.10, -0.02, -11.6, 0.78, 0.09],
    [1.85, -0.05, -16.0, 0.96, 0.09],
    [2.85, -0.07, -18.9, 0.24, 0.08],
  ], { folds: 3, depth: 0.10, rings: 16, sides: 8, refUp: [0, 1, 0] });
  parts.push(tailLeft, tailRight);

  return mergeFaunaGeometries(parts, 'WakeEel_WakeFins');
}

export function createWakeEelGlowGeometry() {
  // Paired narrow optic slits hugging the snout + 7 streamlined dorsal signal dashes along spine.
  const nodes = [];
  for (const side of [-1, 1]) {
    nodes.push(createFoldedLobe([
      [side * 0.72 - 0.06, 0.36, 9.2, 0.20, 0.12],
      [side * 0.52 - 0.16, 0.30, 10.9, 0.15, 0.10],
    ], { folds: 3, depth: 0.06, rings: 6, sides: 8, refUp: [0, 1, 0] }));
  }
  for (let i = 1; i < EEL_SPINE.length - 1; i++) {
    const [sx, sy, sz, rx] = EEL_SPINE[i];
    const s = 0.7 + (1 - i / EEL_SPINE.length) * 0.45;
    nodes.push(createFoldedLobe([
      [sx, sy + 1.15 * s, sz - 0.75 * s, 0.22 * s, 0.16 * s],
      [sx, sy + 1.32 * s, sz, 0.30 * Math.max(0.85, rx * 0.26), 0.22 * s],
      [sx, sy + 1.15 * s, sz + 0.75 * s, 0.20 * s, 0.15 * s],
    ], { folds: 3, depth: 0.08, rings: 7, sides: 8, refUp: [0, 1, 0] }));
  }
  return mergeFaunaGeometries(nodes, 'WakeEel_SignalChain');
}

// ── 7. Cold Bell (radius: 20, tilted ribbed bell cup + clapper suspended inside) ────────────

const BELL_TILT_X = 1.62;

function bellArchOffset(sa, y) {
  const heightBlend = Math.max(0, Math.min(1, (1.4 - y) / 6.8));
  return Math.pow(Math.max(0, -sa), 1.32) * 4.45 * heightBlend;
}

export function createColdBellShellGeometry() {
  // Classic waisted thick-walled bell cup; inner apex locked at pre-tilt (0, 2.6, 0) for cb_clapper.
  const profile = [
    [0.0, 5.2],
    [4.4, 4.7],
    [6.4, 3.6],
    [6.9, 2.2],
    [7.5, 0.4],
    [8.9, -1.6],
    [11.1, -3.5],
    [12.9, -4.6],
    [13.1, -5.3],
    [12.1, -5.8],
    [10.6, -4.7],
    [7.8, -2.1],
    [6.4, 0.2],
    [4.6, 1.8],
    [0.0, 2.6],
  ];
  return createClosedCuppedVessel(profile, {
    name: 'ColdBell_Shell',
    sides: 32,
    tiltX: BELL_TILT_X,
    modFn: (r, y, phi, v) => {
      if (r <= 1e-4) return [0, y];
      const poleBlend = Math.min(1, r / 3.0);
      const flute = 1 + 0.062 * Math.cos(8 * phi) * Math.sin(v * Math.PI);
      const ellip = Math.hypot(1.04 * Math.cos(phi), 0.86 * Math.sin(phi));
      const scallop = poleBlend * Math.cos(8 * phi) * 0.28 * (y < -2.2 ? 1 : 0.2);
      // Hooded dorsal acoustic viewing arch (pre-tilt -Z -> world +Y top-down) reveals the clapper inside.
      const dorsalArch = poleBlend * bellArchOffset(Math.sin(phi), y);
      return [r * flute * ellip, y + scallop + dorsalArch];
    },
  });
}

export function createColdBellRibsGeometry() {
  const parts = [];

  // Stepped apical suspension boss/crown cap anchoring the meridian ribs.
  const crownCap = createClosedCuppedVessel([
    [0.0, 6.45], [1.5, 6.18], [2.35, 5.48], [2.9, 4.78], [0.0, 4.65],
  ], {
    name: 'Cap', sides: 24,
    modFn: (r, y, phi) => [r * (1 + 0.075 * Math.cos(8 * phi)) * Math.hypot(1.04 * Math.cos(phi), 0.86 * Math.sin(phi)), y],
  });
  parts.push(crownCap);

  // Contoured collar bands + flared soundbow lip molding hugging the hooded shell profile.
  const makeBand = (yCenter, rIn, rOut, hHalf, fluteAmp = 0.055, followArch = false) => {
    const archBase = followArch ? yCenter : null;
    return createClosedCuppedVessel([
      [rIn, yCenter - hHalf], [rIn, yCenter + hHalf], [rOut, yCenter + hHalf * 0.72],
      [rOut, yCenter - hHalf * 0.72], [rIn, yCenter - hHalf],
    ], {
      name: 'Band', sides: 32,
      modFn: (r, y, phi) => [
        r * (1 + fluteAmp * Math.cos(8 * phi)) * Math.hypot(1.04 * Math.cos(phi), 0.86 * Math.sin(phi)),
        y + (archBase !== null ? bellArchOffset(Math.sin(phi), archBase) : 0),
      ],
    });
  };
  parts.push(makeBand(3.05, 6.2, 7.75, 0.38, 0.030, false));
  parts.push(makeBand(0.45, 6.85, 8.45, 0.40, 0.048, true));
  parts.push(makeBand(-5.10, 12.05, 13.75, 0.42, 0.060, true));

  // 8 proud structural meridian ribs seated cleanly on the outer fluted crests to the flared rim.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const ellip = Math.hypot(1.04 * ca, 0.86 * sa);
    // Under the dorsal hood the cup wall is squeezed thin, so ribs there sit proud on the outer
    // face (lifted, slightly slimmer through the wall) instead of punching into the bell ceiling.
    const seat = (y, liftK) => {
      const hood = Math.sqrt(bellArchOffset(sa, y) / 4.45);
      return { y: y + bellArchOffset(sa, y) + liftK * hood, t: 1 - 0.28 * hood };
    };
    const s3 = seat(0.40, 0.55);
    const s4 = seat(-3.35, 0.50);
    const s5 = seat(-5.05, 0.22);
    parts.push(createFoldedLobe([
      [ca * 1.8 * ellip, 5.25, sa * 1.8 * ellip, 0.48, 0.56],
      [ca * 6.57 * ellip, 3.65, sa * 6.57 * ellip, 0.56, 0.64],
      [ca * 7.86 * ellip, s3.y, sa * 7.86 * ellip, 0.54, 0.62 * s3.t],
      [ca * 11.77 * ellip, s4.y, sa * 11.77 * ellip, 0.60, 0.72 * s4.t],
      [ca * 13.88 * ellip, s5.y, sa * 13.88 * ellip, 0.50, 0.58 * s5.t],
    ], { folds: 3, depth: 0.10, rings: 12, sides: 8, refUp: [ca, 0, sa] }));
  }

  const g = mergeFaunaGeometries(parts, 'ColdBell_Ribs');
  g.rotateX(BELL_TILT_X);
  return finalizeOrganicGeometry(g, 'ColdBell_Ribs');
}

export function createColdBellClapperGeometry() {
  // Rooted at inner dome apex (pre-tilt 0,0,0 -> mounted at 0,-0.13,2.60) and suspended INSIDE the hooded cup.
  const mountCollar = createClosedSac(1.28, 0.62, 1.28, {
    folds: 6, depth: 0.10, rings: 7, sides: 12,
    asymFn: (x, y, z) => [x, y - 0.35, z],
  });
  const stem = createFoldedLobe([
    [0, 0.0, 0, 0.46, 0.46],
    [0, -2.3, 0, 0.34, 0.34],
    [0, -4.8, 0, 0.56, 0.56],
  ], { folds: 4, depth: 0.08, rings: 10, sides: 10, refUp: [1, 0, 0] });
  const stemBead = createClosedSac(0.92, 0.52, 0.92, {
    folds: 6, depth: 0.10, rings: 6, sides: 10,
    asymFn: (x, y, z) => [x, y - 2.45, z],
  });
  const strikerNeck = createClosedSac(1.18, 0.48, 1.18, {
    folds: 6, depth: 0.10, rings: 6, sides: 12,
    asymFn: (x, y, z) => [x, y - 4.45, z],
  });
  // Bold banded striker head reaching the flared soundbow mouth plane (world z = -1.40..-5.99 vs rim -6.31).
  const bulb = createClosedCuppedVessel([
    [0.0, -4.0],
    [1.15, -4.45],
    [2.32, -5.55],
    [2.68, -6.45],
    [2.62, -7.10],
    [2.05, -7.90],
    [1.02, -8.42],
    [0.0, -8.60],
  ], {
    name: 'Bulb', sides: 22,
    modFn: (r, y, phi, v) => {
      if (r <= 1e-4) return [0, y];
      const strikeRing = v > 0.36 && v < 0.65 ? 1.04 : 1.0;
      const lobe = 1 + 0.09 * Math.cos(6 * phi) * Math.sin(v * Math.PI);
      return [r * strikeRing * lobe, y];
    },
  });
  const g = mergeFaunaGeometries([mountCollar, stem, stemBead, strikerNeck, bulb], 'ColdBell_PiezoClapper');
  g.rotateX(BELL_TILT_X);
  return finalizeOrganicGeometry(g, 'ColdBell_PiezoClapper');
}

// ── 8. Furnace Maw (radius: 22, EXACT ~18.0 WU XZ radius + 9-child contract for Maw Worksite) ─

export function createFurnaceBowlGeometry() {
  // Deep steep sunken furnace crater with a deeply recessed flat floor so the molten throat glows continuously.
  const profile = [
    [0.0, -5.6],
    [4.4, -5.4],
    [6.8, -5.4],
    [8.4, -3.5],
    [10.4, 0.0],
    [11.9, 2.5],
    [12.6, 4.4],
    [14.2, 5.1],
    [15.6, 4.3],
    [14.8, 1.5],
    [16.6, -1.6],
    [15.4, -4.5],
    [9.2, -5.8],
    [0.0, -6.0],
  ];
  const bowl = createClosedCuppedVessel(profile, {
    name: 'FurnaceMaw_VentBowl',
    sides: 35, // multiple of 7 aligns vertices exactly to the 7 jaw hinges
    modFn: (r, y, phi, v) => {
      if (r <= 1e-4) return [0, y];
      const fin = 1 + 0.084 * Math.cos(7 * phi) * (v > 0.42 && v < 0.88 ? 1 : 0.22);
      return [r * fin, y + 0.42 * Math.cos(7 * phi) * (v > 0.28 && v < 0.65 ? 1 : 0)];
    },
  });

  // 7 outer armor buttress shoulders directly beneath jaw seats + 7 broad recessed hearth piers bracing the inner wall.
  const parts = [bowl];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    parts.push(createFoldedLobe([
      [ca * 13.6, 3.8, sa * 13.6, 2.05, 1.25],
      [ca * 14.9, 0.8, sa * 14.9, 2.25, 1.35],
      [ca * 15.6, -2.6, sa * 15.6, 1.85, 1.15],
      [ca * 14.4, -4.8, sa * 14.4, 1.15, 0.72],
    ], { folds: 4, depth: 0.10, rings: 8, sides: 8, refUp: [ca, 0, sa] }));

    // Broad low-relief hearth wall-pier seated flush into the steep throat slope beneath each jaw root.
    parts.push(createFoldedLobe([
      [ca * 12.1, 2.6, sa * 12.1, 1.95, 0.62],
      [ca * 10.6, -0.1, sa * 10.6, 1.65, 0.56],
      [ca * 8.7, -3.4, sa * 8.7, 1.05, 0.44],
    ], { folds: 4, depth: 0.08, rings: 8, sides: 10, refUp: [0, 1, 0] }));
  }
  return mergeFaunaGeometries(parts, 'FurnaceMaw_VentBowl');
}

export function createFurnaceThroatGeometry() {
  // Continuous blazing sunken pit framed by 7 deeply pleated outer lobes aligning between the dark inner bowl baffles.
  const profile = [
    [0.0, -1.9],
    [3.2, -1.6],
    [5.0, -0.5],
    [6.6, 0.55],
    [8.4, 0.45],
    [9.6, -1.8],
    [8.2, -4.0],
    [0.0, -4.2],
  ];
  return createClosedCuppedVessel(profile, {
    name: 'FurnaceMaw_Throat',
    sides: 28,
    modFn: (r, y, phi, v) => {
      if (r <= 1e-4) return [0, y];
      const t = Math.max(0, Math.min(1, (r - 2.2) / 3.8));
      const poolFade = t * t * (3 - 2 * t);
      const lobe = -Math.cos(7 * phi); // troughs align under dark baffle ribs, crests glow in the 7 open channels
      const gill = 1 + (0.16 * lobe + 0.05 * Math.sin(14 * phi)) * poolFade;
      return [r * gill, y + 0.78 * lobe * poolFade * (v > 0.12 && v < 0.78 ? 1 : 0)];
    },
  });
}

function buildBeveledMandible(stations, backCapZ, frontCapZ, name) {
  const sides = 16;
  const positions = [];
  const uvs = [];
  const indices = [];
  const m = stations.length - 1;

  // Cross-section runs CCW looking from +Z toward -Z so loft triangles (a,c,b)/(b,c,d) face strictly outward.
  for (let i = 0; i <= m; i++) {
    const st = stations[i];
    const v = i / m;
    const hw = st.halfW;
    const bw = st.botW;
    const k = st.keel;
    const yTop = st.yTop;
    const yBot = st.yBot;
    const yUp = yTop - st.chTop;
    const yLo = yBot + st.chBot;
    const zCtr = st.z;
    const zFwd = st.z + st.zArc * 0.12;
    const zMid = st.z + st.zArc * 0.45;
    const zCurve = st.z + st.zArc;
    const ring = [
      [hw, yUp, zCurve],
      [hw * 0.88, yTop - st.chTop * 0.30, zMid],
      [hw * 0.66, yTop - st.chTop * 0.06, zFwd],
      [hw * 0.38, yTop + k * 0.22, zFwd],
      [hw * 0.14, yTop + k * 0.85, zCtr],
      [0.0, yTop + k, zCtr],
      [-hw * 0.14, yTop + k * 0.85, zCtr],
      [-hw * 0.38, yTop + k * 0.22, zFwd],
      [-hw * 0.66, yTop - st.chTop * 0.06, zFwd],
      [-hw * 0.88, yTop - st.chTop * 0.30, zMid],
      [-hw, yUp, zCurve],
      [-bw, yLo, zCurve],
      [-bw * 0.76, yBot + st.chBot * 0.35, zMid],
      [0.0, yBot, zCtr],
      [bw * 0.76, yBot + st.chBot * 0.35, zMid],
      [bw, yLo, zCurve],
    ];
    for (let j = 0; j <= sides; j++) {
      const pt = ring[j % sides];
      positions.push(pt[0], pt[1], pt[2]);
      uvs.push(j / sides, v);
    }
  }

  for (let i = 0; i < m; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * (sides + 1) + j;
      const b = a + 1;
      const c = a + sides + 1;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  // Fanned convex start cap (+Z outward, deeply embedded in the outer rim wall).
  const s0 = stations[0];
  const startCenterY = (s0.yBot + s0.yTop) * 0.5;
  const startPole = positions.length / 3;
  for (let j = 0; j < sides; j++) {
    positions.push(0.0, startCenterY, s0.z + backCapZ);
    uvs.push((j + 0.5) / sides, 0);
  }
  for (let j = 0; j < sides; j++) {
    indices.push(startPole + j, j, j + 1);
  }

  // Fanned chiseled end cap (-Z outward, the beveled inner crushing anvil edge).
  const sN = stations[m];
  const endCenterY = (sN.yBot + sN.yTop) * 0.5 - 0.06;
  const lastRing = m * (sides + 1);
  const endPole = positions.length / 3;
  for (let j = 0; j < sides; j++) {
    positions.push(0.0, endCenterY, sN.z - frontCapZ);
    uvs.push((j + 0.5) / sides, 1);
  }
  for (let j = 0; j < sides; j++) {
    indices.push(endPole + j, lastRing + j + 1, lastRing + j);
  }

  return makeBufferGeometry(positions, uvs, indices, name);
}

export function createFurnaceJawGeometry() {
  // Mounted 7x at (cos(a)*12.6, 2.4, sin(a)*12.6), rotation.y = PI/2 - a (-Z inward, +Z outward).
  // One solid, heavy, deeply anchored beveled crusher mandible per slot — zero floating prongs or air gaps.
  const stations = [
    { z: 1.15, yBot: -4.00, yTop: 1.65, keel: 0.25, halfW: 2.35, botW: 2.05, chTop: 0.52, chBot: 0.45, zArc: -0.45 },
    { z: 0.65, yBot: -4.50, yTop: 2.40, keel: 0.38, halfW: 2.85, botW: 2.55, chTop: 0.60, chBot: 0.50, zArc: -0.38 },
    { z: -0.10, yBot: -4.60, yTop: 2.65, keel: 0.52, halfW: 3.05, botW: 2.85, chTop: 0.64, chBot: 0.54, zArc: -0.28 },
    { z: -0.95, yBot: -4.40, yTop: 2.78, keel: 0.58, halfW: 2.98, botW: 2.78, chTop: 0.64, chBot: 0.52, zArc: -0.18 },
    { z: -1.85, yBot: -3.95, yTop: 2.62, keel: 0.56, halfW: 2.78, botW: 2.52, chTop: 0.60, chBot: 0.48, zArc: -0.08 },
    { z: -2.75, yBot: -4.20, yTop: 2.30, keel: 0.50, halfW: 2.52, botW: 2.20, chTop: 0.56, chBot: 0.46, zArc: 0.00 },
    { z: -3.60, yBot: -4.90, yTop: 1.98, keel: 0.44, halfW: 2.18, botW: 1.88, chTop: 0.52, chBot: 0.44, zArc: 0.06 },
    { z: -4.35, yBot: -4.75, yTop: 1.65, keel: 0.36, halfW: 1.82, botW: 1.56, chTop: 0.48, chBot: 0.40, zArc: 0.10 },
    { z: -5.00, yBot: -3.55, yTop: 1.36, keel: 0.28, halfW: 1.44, botW: 1.22, chTop: 0.42, chBot: 0.36, zArc: 0.12 },
    { z: -5.50, yBot: -2.35, yTop: 1.04, keel: 0.18, halfW: 1.04, botW: 0.86, chTop: 0.38, chBot: 0.32, zArc: 0.10 },
    { z: -5.82, yBot: -1.55, yTop: 0.62, keel: 0.10, halfW: 0.68, botW: 0.54, chTop: 0.34, chBot: 0.30, zArc: 0.06 },
  ];
  return buildBeveledMandible(stations, 0.27, 0.16, 'FurnaceMaw_JawTooth');
}
