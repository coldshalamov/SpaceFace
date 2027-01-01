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

// The temporary port pile is often just four pixels per case. Carry the
// webbing across the upper face, where it survives the overhead camera.
export function makeWorksFreightCase(edge) {
  const k = casting(edge);
  k.die(outline(0, 0, 1, 1, .13), 0, 1, .09, 0x926f43, 0xb8935f, 0x594634, .11);
  for (let i = 0; i < 4; i++) {
    k.rotate(i * Math.PI / 2);
    const strap = (y, z) => [[-.067, y, z], [.067, y, z]];
    const run = [strap(-.508, .04), strap(-.508, .93), strap(-.435, 1.018), strap(-.053, 1.018)];
    for (let j = 1; j < run.length; j++) {
      const [a, b] = run[j - 1], [c, d] = run[j];
      k.face([a, b, d, c], j === 2 ? 0xe4c599 : 0x382f29);
    }
  }
  k.rotate(0);
  k.paint(outline(0, 0, .24, .26, .042), 1.02, 0xe0ba77);
  return k.build();
}

// The press and the jack have different silhouettes even at site zoom.
// Bake the fixed iron into one casting. The reciprocating part still has
// its own origin and a clear 0.09-cell stroke along X.
export function makeWorksPressFrame(S) {
  const k = casting(S);
  for (const side of [-1, 1]) {
    const x = .302 * side;
    k.die(outline(x, -.011, .146, .697, .054), .14, .751, .023,
      0x754c32, 0xb17d51, 0x3e3028);
    k.paint(outline(x, -.069, .067, .34, .027), .752, 0x211d1a);
    k.paint(outline(x, -.069, .027, .245, .012), .753, 0x978477);
    k.paint(hex(x, -.292, .04), .753, 0xd6c29b);
  }
  // The crosshead is cut back at the corners to expose the tie rods.
  k.die(outline(0, .245, .79, .233, .092), .637, .842, .029, 0x584b40, 0x978b77, 0x302722);
  for (const side of [-1, 1]) {
    k.paint(hex(.289 * side, .245, .056), .843, 0x282321);
    k.paint(hex(.289 * side, .245, .031), .844, 0xbaa689);
  }
  k.paint(outline(0, .245, .334, .122, .028), .843, 0x201b18);
  for (let i = -1; i <= 1; i++) {
    const x = i * .082;
    k.paint([[x - .04, .206], [x + .007, .206], [x + .04, .284], [x - .007, .284]], .845, 0xdb963d);
  }
  k.die(outline(0, -.183, .469, .392, .089), .139, .301, .033, 0x524840, 0x948272, 0x2b2521);
  // A worn die pocket underneath the ram.
  k.paint(outline(0, -.212, .286, .193, .064), .303, 0xb39b76);
  k.paint(outline(0, -.212, .218, .129, .041), .304, 0x211e1b);
  return k.build();
}

export function makeWorksBraceFrame(S) {
  const k = casting(S);
  for (const side of [-1, 1]) {
    // The wide feet bite the rock. Two narrow ties keep the centre
    // open so the load piston can be seen working through the frame.
    k.rotate(side < 0 ? Math.PI : 0);
    k.die([[.172, -.226], [.288, -.391], [.394, -.391], [.394, .391],
      [.288, .391], [.172, .226]], .14, .682, .032, 0x544d41, 0x938775, 0x312d27);
    k.paint(outline(.321, 0, .054, .583, .023), .684, 0x25211e);
    k.paint(outline(.321, 0, .022, .467, .009), .685, 0xb29c76);
    k.die(outline(0, .169, .812, .096, .037), .631, .776, .025,
      0xa47033, 0xcd9a58, 0x554433, .075);
    for (const x of [-.321, .321]) k.paint(hex(x, .169, .034), .778, 0x302a22);
    k.die(outline(.22, 0, .098, .482, .041), .65, .805, .029,
      0x484440, 0x837968, 0x302a28);
    for (const y of [-.177, .177]) k.paint(hex(.22, y, .032), .807, 0xd1bd91);
  }
  return k.build();
}

// Ferrite shoes run in a row on either side of a captive launch sled.
// The two rails climb together, following the original upward pitch.
export function makeWorksDriverRails(S) {
  const k = casting(S);
  for (const side of [-1, 1]) {
    const y = .18 * side;
    k.die(outline(0, y, .784, .099, .037), -.082, .083, .021,
      0x9c9389, 0xccc1a8, 0x383432, .049);
    k.paint(outline(0, y, .707, .038, .012), .084, 0x322825);
    // A forward wedge ties the elevated rail to the bed.
    k.die(outline(.21, y, .19, .084, .022), -.263, -.072, .014,
      0x645b53, 0x847968, 0x463836);
    for (let i = 0; i < 4; i++) {
      const x = -.285 + i * .143;
      const z = .111, l = x - .048, r = x + .048, b = y - .072, t = y + .072;
      k.face([[l,b,-.077],[r,b,-.077],[r,b,z],[l,b,z]], 0x69341f);
      k.face([[r,t,-.077],[l,t,-.077],[l,t,z],[r,t,z]], 0x69341f);
      k.face([[l,b,z],[r,b,z],[r,t,z],[l,t,z]], 0xbb6e41);
      k.face([[l,t,-.077],[l,b,-.077],[l,b,z],[l,t,z]], 0x54301f);
      k.face([[r,b,-.077],[r,t,-.077],[r,t,z],[r,b,z]], 0x884a2b);
      k.face([[l,t,-.077],[r,t,-.077],[r,b,-.077],[l,b,-.077]], 0x382420);
      k.paint(outline(x, y, .031, .125, .011), .112, 0x391f17);
    }
  }
  return k.build();
}
