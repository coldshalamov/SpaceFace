// Cut faces point along +Z on the Works board. Bake the finish into each
// rigid part once, so markings and fasteners do not become extra draw calls.
import * as THREE from 'three';

function outline(x, y, w, h, cut = Math.min(w, h) * 0.18) {
  const l = x - w / 2, r = x + w / 2, b = y - h / 2, t = y + h / 2;
  return [[l + cut, b], [r - cut, b], [r, b + cut], [r, t - cut],
    [r - cut, t], [l + cut, t], [l, t - cut], [l, b + cut]];
}

function hex(x, y, r) {
  return Array.from({ length: 6 }, (_, i) => {
    const a = i * Math.PI / 3;
    return [x + r * Math.cos(a), y + r * Math.sin(a)];
  });
}

function casting(scale) {
  const xyz = [], rgb = [], indices = [];
  const color = new THREE.Color();
  let cos = 1, sin = 0;
  function rotate(a) { cos = Math.cos(a); sin = Math.sin(a); }
  function face(points, tint) {
    const start = xyz.length / 3;
    color.setHex(tint);
    for (const [x, y, z] of points) {
      xyz.push((x * cos - y * sin) * scale, (x * sin + y * cos) * scale, z * scale);
      rgb.push(color.r, color.g, color.b);
    }
    for (let i = 2; i < points.length; i++) indices.push(start, start + i - 1, start + i);
  }
  function paint(points, z, tint) { face(points.map(([x, y]) => [x, y, z]), tint); }
  function die(points, base, top, bevel, finish, rim, wall, inset = 0.12) {
    let x0 = 0, y0 = 0;
    for (const [x, y] of points) { x0 += x; y0 += y; }
    x0 /= points.length;
    y0 /= points.length;
    const cap = points.map(([x, y]) => [x + (x0 - x) * inset, y + (y0 - y) * inset, top]);
    const waist = points.map(([x, y]) => [x, y, top - bevel]);
    const foot = points.map(([x, y]) => [x, y, base]);
    face(cap, finish);
    for (let i = 0; i < points.length; i++) {
      const j = (i + 1) % points.length;
      face([foot[i], foot[j], waist[j], waist[i]], wall);
      face([waist[i], waist[j], cap[j], cap[i]], rim);
    }
    face(foot.reverse(), wall);
  }
  function build() {
    if (!indices.length) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }
  return { rotate, face, paint, die, build };
}

export function makeWorksFooting(S) {
  const k = casting(S);
  k.die(outline(0, 0, 0.94, 0.94, 0.11), 0, 0.14, 0.032, 0x55493b, 0x90816c, 0x282420, 0.055);
  k.paint(outline(0, 0, 0.76, 0.76, 0.13), 0.142, 0x27221d);
  for (let i = 0; i < 4; i++) {
    k.rotate(i * Math.PI / 2);
    k.paint(hex(0.36, 0.36, 0.069), 0.143, 0x1e1b19);
    k.die(hex(0.36, 0.36, 0.046), 0.144, 0.183, 0.012, 0x9d9584, 0xd0c4ac, 0x544b40);
    k.paint(hex(0.36, 0.36, 0.02), 0.185, 0x342e26);
    // A recessed rail, interrupted safety enamel and bare metal at the lip.
    k.paint(outline(0, -0.413, 0.55, 0.046), 0.143, 0x241e19);
    for (const x of [-0.23, -0.154, -0.078]) {
      k.paint([[x, -0.432], [x + 0.041, -0.432], [x + 0.065, -0.394], [x + 0.024, -0.394]],
        0.145, 0xd09040);
    }
    k.paint([[0.047, -0.427], [0.243, -0.427], [0.222, -0.412], [0.032, -0.412]], 0.145, 0x8a7b67);
  }
  return k.build();
}

// The same bearings, jaws and contact tint serve cardinal and diagonal
// neighbours. The rod spans the true radial distance to the worked face.
export function makeWorksClamps(cells, gasOnly, S, armTint) {
  const k = casting(S);
  for (const cell of cells) {
    if (cell.kind === 'empty' || (gasOnly && cell.kind !== 'gas')) continue;
    const { dx, dy } = cell;
    const reach = Math.hypot(dx, dy) * 0.52;
    k.rotate(Math.atan2(dy, dx));
    k.die(outline((0.1 + reach) * 0.5, 0, reach - 0.1, 0.073), 0.302, 0.38, 0.012,
      0xb9a789, 0xd4cbb7, 0x5b5142, 0.048);
    k.die(outline(reach - 0.155, 0, 0.16, 0.117), 0.283, 0.41, 0.018,
      0x4d4540, 0x827464, 0x2c2521);
    k.die(outline(reach, 0, 0.128, 0.206, 0.033), 0.24, 0.44, 0.022, armTint(cell), 0xb8ad99, 0x483e35);
    k.paint(hex(reach, 0, 0.034), 0.443, 0x302c25);
    k.paint(hex(reach, 0, 0.021), 0.445, 0xc1b7a6);
  }
  return k.build();
}

// Only the housing moves with the machine's original pivot. Worn arrises
// and the inspection slots stay in its local space.
export function pressedHousing(w, h, d, material) {
  const k = casting(1), top = d / 2;
  const horizontal = w >= h;
  if (!horizontal) k.rotate(Math.PI / 2);
  const a = Math.max(w, h), b = Math.min(w, h);
  k.die(outline(0, 0, a, b), -top, top, Math.min(d * 0.24, b * 0.17),
    material.color.getHex(), 0xa39782, 0x413a33, 0.105);
  for (let i = 0; i < 3; i++) {
    const x = -a * 0.34 + b * 0.105 * i, y = b * 0.22;
    k.paint([[x, -y], [x + b * 0.053, -y], [x + b * 0.12, y], [x + b * 0.067, y]],
      top + d * 0.012, 0x191917);
  }
  material.color.setHex(0xffffff);
  material.vertexColors = true;
  return new THREE.Mesh(k.build(), material);
}

// Swept blades run into a captive spindle. The hub, pin and all six vanes
// rotate as one draw around the existing motor pivot.
export function makeWorksImpeller(S, chilled) {
  const k = casting(S);
  for (let i = 0; i < 6; i++) {
    k.rotate(i * Math.PI / 3);
    k.die([[0.046, -0.027], [0.195, -0.063], [0.239, -0.026], [0.226, 0.025], [0.068, 0.047]],
      -0.028, 0.031, 0.012, chilled ? 0x87b5bc : 0x918675, 0xd6d1ba, 0x424345);
  }
  k.die(hex(0, 0, 0.087), -0.034, 0.06, 0.016, 0xa87942, 0xe4bc7c, 0x70513b);
  k.paint(hex(0, 0, 0.041), 0.062, 0x322e27);
  return k.build();
}

// Broken interlocking plates, with a milky cleavage edge above a deep
// mineral heel. Opaque depth testing resolves overlapping facets per pixel.
export function makeFrostPlates(variant) {
  const k = casting(1);
  const silhouette = [[-0.31, -0.09], [-0.15, -0.16], [0.19, -0.11], [0.33, 0.018],
    [0.14, 0.136], [-0.17, 0.102]];
  for (let i = 0; i < 3; i++) {
    const a = (variant ? -0.54 : 0.3) + i * 1.72;
    k.rotate(a);
    const c = Math.cos(i * 0.7 + 0.25), s = Math.sin(i * 0.7 + 0.25);
    const tilt = (x, y, z) => [x + i * 0.061, y * c - z * s - 0.07, z * c + y * s + 0.075 + i * 0.052];
    const lower = silhouette.map(([x, y]) => tilt(x, y, -0.073));
    const edge = silhouette.map(([x, y]) => tilt(x, y, 0));
    const top = silhouette.map(([x, y]) => tilt(x * 0.89, y * 0.82, 0.025));
    k.face(top, [0xc1dbe2, 0xf3feff, 0x99c1d1][i]);
    for (let j = 0; j < 6; j++) {
      const n = (j + 1) % 6;
      k.face([lower[j], lower[n], edge[n], edge[j]], 0x608da3);
      k.face([edge[j], edge[n], top[n], top[j]], 0xf6ffff);
    }
    k.face(lower.reverse(), 0x89b0c2);
  }
  return k.build();
}

// A machined annulus with a turned inner lip. The factory version cuts
// teeth in the silhouette itself, avoiding a separate mesh per tooth.
export function worksCollar(S, radius, stock, material, toothed = false) {
  const k = casting(S);
  const n = toothed ? 24 : 16;
  const finish = material.color.getHex();
  function profile(i) {
    const angle = (i % n) * 2 * Math.PI / n;
    const at = (r, z) => [r * Math.cos(angle), r * Math.sin(angle), z];
    const outer = radius + stock * (toothed && (i % 4 < 2) ? 1.7 : 0.82);
    return [at(outer, -stock), at(outer, stock * 0.44), at(outer - stock * 0.26, stock),
      at(radius - stock * 0.62, stock), at(radius - stock, stock * 0.44), at(radius - stock, -stock)];
  }
  let left = profile(0);
  for (let i = 0; i < n; i++) {
    const right = profile(i + 1);
    const paint = [0x4b4136, 0xafa38d, i % 4 === 0 ? 0xce9146 : finish, 0xd3b582, 0x514838, 0x2b2724];
    for (let j = 0; j < left.length; j++) {
      const next = (j + 1) % left.length;
      k.face([left[j], right[j], right[next], left[next]], paint[j]);
    }
    left = right;
  }
  material.color.setHex(0xffffff);
  material.vertexColors = true;
  return new THREE.Mesh(k.build(), material);
}

// A fluted guard on a solid post brings the lamp up to the working face.
// The glass itself still owns the live colour, intensity and site-zoom scale.
export function pilotSocket(S, height, material) {
  const k = casting(S);
  const base = 0.14, top = height / S;
  k.die(hex(0, 0, 0.067), base, top - 0.06, 0.018, 0x453a2a, 0x938069, 0x605545);
  k.die(outline(0, 0, 0.176, 0.165, 0.045), top - 0.065, top + 0.005,
    0.025, 0x2a2520, 0xc0a781, 0x443629);
  material.vertexColors = true;
  return new THREE.Mesh(k.build(), material);
}

export function pilotLens(radius) {
  const profile = [[1, -0.28], [1, 0.12], [0.81, 0.48], [0.61, 0.54], [0.55, 0.45], [0, 0.51]];
  return new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(radius * x, radius * y)), 10)
    .rotateX(Math.PI / 2);
}
