import * as THREE from 'three';

const geometry = new Map();
// Non-solid fauna hover over the real mineral ribs. This presentation datum
// clears their Y4.6 crests even at the disturbed membrane's lowest stroke.
const ADULT_HOVER_Y = 8.6;
const JUVENILE_HOVER_Y = 6.2;
const MAX_SPAN = 16.2;
const RIB_COUNT = 5;
const RIB_SLOTS = RIB_COUNT + 1;

function cached(key, make) {
  if (!geometry.has(key)) {
    const g = make(); g.userData.spacefaceSharedAsset = true; geometry.set(key, g);
  }
  return geometry.get(key);
}

// Graceful radial sweep curves the 5 pectoral ribs and scalloped veil bays outward toward the tip.
function wingRibPhase(u, v) {
  return u - 0.11 * Math.sin(u * Math.PI) * Math.pow(Math.max(0, v), 1.35);
}

// Invert wingRibPhase(u, v) = phi so curved wing grid lines, cartilage ribs, and scallop cusps coincide exactly.
function invertWingRibPhase(phi, v) {
  const p = Math.max(0, Math.min(1, phi));
  if (p === 0 || p === 1 || v <= 0) return p;
  const k = 0.11 * Math.pow(Math.max(0, v), 1.35);
  let u = p;
  for (let iter = 0; iter < 6; iter++) {
    u = Math.max(0, Math.min(1, p + k * Math.sin(u * Math.PI)));
  }
  return u;
}

function ribSpanAtChord(ribIndex, v) {
  return invertWingRibPhase((ribIndex + 1) / RIB_SLOTS, v);
}

// Wing layout parameterized spanwise u (0 = root tucked inside body flank, 1 = falcate tip)
// and chordwise v (0 = taut weight-bearing leading edge, 1 = flexible scalloped trailing veil).
function wingPlanform(u, vForScallop = 1) {
  const zMag = 0.42 + (MAX_SPAN - 0.42) * Math.pow(u, 0.94);
  const xLE = 11.4 * Math.cos(u * Math.PI * 0.52) - 4.7 * Math.pow(u, 1.85) - 0.25 * Math.sin(u * Math.PI);
  const xTEBase = -9.6 * (1 - u) + (-5.42) * u
    - Math.pow(Math.sin(u * Math.PI), 1.15) * (0.8 + 2.8 * Math.sin(u * Math.PI * 0.72));
  const chordBase = Math.max(0.0, xLE - xTEBase);
  // Softly rounded scalloped trailing veil anchored on the curved rib tips (gentle lobes, lush bays).
  const uTE = wingRibPhase(u, 1);
  const teWave = Math.abs(Math.sin(uTE * Math.PI * RIB_SLOTS));
  const teBay = Math.pow(teWave, 1.25);
  const bayDepth = Math.min(1.42, chordBase * 0.145) * Math.sin(u * Math.PI) * teBay;
  const xTE = xTEBase + bayDepth;
  const chord = Math.max(0.0, xLE - xTE);
  // Local curved ridge phase along the wing surface so ribs fan organically from shoulder to cusp.
  const uLocal = wingRibPhase(u, vForScallop);
  const bay = Math.pow(Math.abs(Math.sin(uLocal * Math.PI * RIB_SLOTS)), 1.15);
  const ribMask = Math.pow(Math.abs(Math.cos(uLocal * Math.PI * RIB_SLOTS)), 6)
    * Math.min(1, Math.sin(u * Math.PI) * 2.2);
  return { zMag, xLE, xTE, chord, bay, ribMask };
}

// Evaluates a point on the closed airfoil wing (face = +1 dorsal, -1 ventral).
// Thick muscular leading-edge spar tapers chordwise to a thin, rippling scalloped trailing veil.
function wingSurfacePoint(u, v, side, face, target) {
  const { zMag, xLE, chord, bay, ribMask } = wingPlanform(u, v);
  const x = xLE - chord * v;
  // Airfoil cross-section: plump rounded leading spar (peak ~v=0.24) tapering to crisp veil edge.
  const airfoil = Math.sqrt(Math.max(0, v)) * Math.pow(Math.max(0, 1 - v), 1.45) * 2.15;
  const spanThick = 0.96 * Math.pow(Math.max(0, 1 - u * 0.92), 0.82) * (1 - 0.65 * Math.pow(u, 6));
  // Subtle dorsal muscle bias so the leading shoulder swells cleanly upward.
  const faceBias = face > 0 ? 1.06 : 0.92;
  const tipPinch = 1 - Math.pow(u, 10);
  // Pin rib relief and bay hollow to exact zero at both leading (v=0) and trailing (v=1) edges
  // so dorsal and ventral shells seal watertight with zero slits at rib crossings.
  const chordEdgeFade = Math.pow(Math.max(0, 4 * v * (1 - v)), 0.55);
  const ribRelief = ribMask * (0.042 + 0.072 * Math.pow(v, 0.55) * (1 - 0.42 * v)) * tipPinch * chordEdgeFade;
  const bayHollow = -bay * 0.052 * Math.pow(v, 0.85) * Math.sin(u * Math.PI) * tipPinch * chordEdgeFade;
  const halfT = (airfoil * spanThick * faceBias + ribRelief + bayHollow) * (1 - 0.0001);
  const thickness = (v <= 0 || v >= 1) ? 0 : Math.max(0.0, halfT);
  // Buoyant crescent arch + restrained trailing-edge wave; keeps lowest disturbed stroke well above Y4.6.
  const archY = 0.36 * Math.sin(u * Math.PI * 0.72) + 0.14 * u;
  const uWave = wingRibPhase(u, v);
  const trailingWave = (Math.sin(u * Math.PI * 2.2 - 0.5) * 0.34
    + Math.sin(uWave * Math.PI * RIB_SLOTS - Math.PI * 0.5) * 0.11)
    * Math.pow(v, 1.8) * Math.sin(u * Math.PI);
  const y = archY + trailingWave + (face >= 0 ? thickness : -thickness);
  return target.set(x, y, side * zMag);
}

function membrane(side) {
  return cached(`nursery-ray-wing:${side}`, () => {
    const uSegs = 36; // Smooth falcate leading sweep and silky rounded scallop bays.
    const vSegs = 9;
    const positions = [], uvs = [], indices = [];
    const point = new THREE.Vector3();
    // Build a closed airfoil profile with a split sharp trailing edge (phi = PI duplicated)
    // so dorsal and ventral normals stay crisp right to the scalloped edge with zero dark seam.
    const ringCount = vSegs * 2 + 2; // 0..vSegs dorsal (LE->TE), vSegs+1..2*vSegs+1 ventral (TE->LE)
    for (let i = 0; i <= uSegs; i++) {
      // Sample spanwise along curved rib-phase phi so every rib ridge and scallop cusp
      // lands directly on a mesh grid line (uSegs=36 -> exact multiples of 1/RIB_SLOTS).
      const phi = i / uSegs;
      for (let j = 0; j < ringCount; j++) {
        let v, face, uvV;
        if (j <= vSegs) {
          const theta = (j / vSegs) * Math.PI;
          v = 0.5 * (1 - Math.cos(theta));
          face = 1;
          uvV = 0.5 * (1 - j / vSegs); // 0.5 at LE -> 0.0 at dorsal TE
        } else {
          const k = j - (vSegs + 1);
          const theta = Math.PI + (k / vSegs) * Math.PI;
          v = 0.5 * (1 - Math.cos(theta));
          face = -1;
          uvV = 0.5 + 0.5 * (k / vSegs); // 0.5 at ventral TE -> 1.0 at LE
        }
        const u = invertWingRibPhase(phi, v);
        // Trailing-edge and leading-edge faces meet identically in position with zero slit.
        wingSurfacePoint(u, v, side, face, point);
        positions.push(point.x, point.y, point.z);
        uvs.push(u, uvV);
      }
    }
    const pushTri = (a, b, c) => {
      if (side > 0) indices.push(a, c, b);
      else indices.push(a, b, c);
    };
    for (let i = 0; i < uSegs; i++) {
      const rowA = i * ringCount;
      const rowB = (i + 1) * ringCount;
      // Dorsal strip (0 .. vSegs)
      for (let j = 0; j < vSegs; j++) {
        const a = rowA + j, b = rowB + j;
        pushTri(a, b, a + 1);
        pushTri(a + 1, b, b + 1);
      }
      // Ventral strip (vSegs+1 .. ringCount-2 -> ringCount-1), continuous UVs 0.5 -> 1.0 with zero degenerate wrap.
      for (let j = vSegs + 1; j < ringCount - 1; j++) {
        const a = rowA + j, b = rowB + j;
        pushTri(a, b, a + 1);
        pushTri(a + 1, b, b + 1);
      }
    }
    // Cap root seam (u = 0) outward toward body center so the shell is watertight.
    const rootCenterIdx = positions.length / 3;
    const rootCenter = wingSurfacePoint(0, 0.25, side, 1, new THREE.Vector3());
    rootCenter.y = 0.0;
    positions.push(rootCenter.x, rootCenter.y, rootCenter.z);
    uvs.push(0, 0.5);
    for (let j = 0; j < vSegs; j++) {
      if (side > 0) indices.push(rootCenterIdx, j + 1, j);
      else indices.push(rootCenterIdx, j, j + 1);
    }
    for (let j = vSegs + 1; j < ringCount - 1; j++) {
      if (side > 0) indices.push(rootCenterIdx, j + 1, j);
      else indices.push(rootCenterIdx, j, j + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  });
}

// Smooth piecewise Hermite interpolation over [x, halfW, dorsalY, ventralY, lobeFwd] profile knots.
const BODY_KNOTS = [
  // [x,       halfW, dorsalH, ventralH, lobeFwd]
  [13.40,    0.04,  0.12,    0.10,     0.00],  // tucked rostral apex cleft
  [13.05,    1.45,  0.46,    0.34,     1.15],  // sweeping paired cephalic lobes (+x -> 14.2)
  [11.65,    2.18,  0.74,    0.54,     0.85],  // broad electroreceptive brow & lobe base
  [9.20,     2.02,  0.96,    0.72,     0.15],  // anterior neck/shoulder collar
  [4.80,     1.98,  1.06,    0.80,     0.00],  // muscular pectoral core
  [-1.20,    1.62,  0.90,    0.70,     0.00],  // mid-dorsal spine taper
  [-6.80,    1.04,  0.66,    0.50,     0.00],  // pelvic hip cradling trailing wing root
  [-10.20,   0.52,  0.46,    0.36,     0.00],  // caudal peduncle entry
  [-13.50,   0.32,  0.31,    0.26,     0.00],  // proximal whip tail
  [-17.80,   0.16,  0.17,    0.15,     0.00],  // mid flexible whip
  [-21.20,   0.075, 0.085,   0.075,    0.00],  // distal whip
  [-23.48,   0.020, 0.024,   0.020,    0.00],  // tail apex (strictly inside 23.51 planar radius)
];

function sampleBodyKnot(xQuery) {
  const n = BODY_KNOTS.length;
  if (xQuery >= BODY_KNOTS[0][0]) return BODY_KNOTS[0];
  if (xQuery <= BODY_KNOTS[n - 1][0]) return BODY_KNOTS[n - 1];
  for (let i = 0; i < n - 1; i++) {
    const a = BODY_KNOTS[i], b = BODY_KNOTS[i + 1];
    if (xQuery <= a[0] && xQuery >= b[0]) {
      const t = (a[0] - xQuery) / (a[0] - b[0]);
      const s = t * t * (3 - 2 * t);
      return [
        xQuery,
        a[1] + (b[1] - a[1]) * s,
        a[2] + (b[2] - a[2]) * s,
        a[3] + (b[3] - a[3]) * s,
        a[4] + (b[4] - a[4]) * s,
      ];
    }
  }
  return BODY_KNOTS[n - 1];
}

// Unified continuous lofted body: paired cephalic lobes, sculpted brow & dorsal keel,
// broad shoulder flanks absorbing the wing roots, and sinuous whip tail ending at x = -23.48.
function bodyGeometry() {
  return cached('nursery-ray-keel', () => {
    const axialXs = [
      13.40, 13.20, 13.05, 12.80, 12.20, 11.40, 10.20, 8.60, 6.80, 4.80, 2.60,
      0.40, -1.80, -4.00, -6.00, -7.80, -9.40, -10.80, -12.20, -13.80,
      -15.60, -17.40, -19.20, -20.80, -22.20, -23.48,
    ];
    const sides = 16;
    const positions = [], uvs = [], indices = [];
    for (let i = 0; i < axialXs.length; i++) {
      const [xBase, halfW, dorsalH, ventralH, lobeFwd] = sampleBodyKnot(axialXs[i]);
      const u = i / (axialXs.length - 1);
      // Graceful dorsal lift along the whip tail so it reads buoyant from 3/4 and side views.
      const tailT = Math.max(0, Math.min(1, (-9.8 - xBase) / 13.68));
      const spineY = 0.08 * Math.sin(Math.max(0, (xBase + 8) / 20) * Math.PI)
        + 0.42 * Math.sin(tailT * Math.PI) * (1 - 0.15 * tailT);
      // Shallow dorsal crest between shoulders tapering along the peduncle.
      const keelWeight = Math.max(0, Math.min(1, (11.5 - xBase) / 5.0))
        * Math.max(0, Math.min(1, (xBase + 16.5) / 10.0));
      for (let j = 0; j <= sides; j++) {
        const theta = (j / sides) * Math.PI * 2;
        const cz = Math.cos(theta);
        const sy = Math.sin(theta);
        // Sculpted paired cephalic horns forward-projecting at lateral edges (|cz| near 1).
        const lateral = Math.pow(Math.abs(cz), 1.7);
        const x = xBase + lobeFwd * lateral * (0.65 + 0.35 * Math.max(0, sy * 0.4 + 0.6));
        // Slight flattening on the ventral belly + crisp dorsal vertebral ridge.
        const dorsalRidge = sy > 0 ? Math.pow(sy, 5) * 0.22 * keelWeight : 0;
        const cheekPinch = (xBase > 8.5 && xBase < 12.6)
          ? -0.08 * Math.pow(Math.abs(cz), 2) * (1 - Math.abs(sy))
          : 0;
        const yOff = sy >= 0
          ? sy * dorsalH + dorsalRidge
          : sy * ventralH * (0.94 + 0.06 * Math.abs(cz));
        const z = cz * (halfW + cheekPinch);
        positions.push(x, spineY + yOff, z);
        uvs.push(u, j / sides);
      }
    }
    const stride = sides + 1;
    for (let i = 0; i < axialXs.length - 1; i++) {
      for (let j = 0; j < sides; j++) {
        const a = i * stride + j;
        const b = a + stride;
        // Outward CCW winding: T_t = -X, T_theta(top) = -Z -> T_theta x T_t = +Y.
        indices.push(a, a + 1, b);
        indices.push(a + 1, b + 1, b);
      }
    }
    // Seal rostral apex (+X outward) and tail tip (-X outward), aligned with ring spineY.
    const noseSpineY = 0.08 * Math.sin(((13.40 + 8) / 20) * Math.PI);
    const noseIdx = positions.length / 3;
    positions.push(13.40, noseSpineY, 0);
    uvs.push(0, 0.5);
    for (let j = 0; j < sides; j++) indices.push(noseIdx, j + 1, j);
    const tailBase = (axialXs.length - 1) * stride;
    const tipIdx = positions.length / 3;
    positions.push(-23.48, 0.0, 0);
    uvs.push(1, 0.5);
    for (let j = 0; j < sides; j++) indices.push(tipIdx, tailBase + j, tailBase + j + 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  });
}

// Tapered dorsal cartilage fin ray fanning gracefully along the curved airfoil crest.
function taperedRibGeometry(side, ribIndex) {
  return cached(`nursery-ray-rib:${side}:${ribIndex}`, () => {
    const lengthSegs = 14;
    const radSides = 5;
    const vStart = 0.05, vEnd = 0.992;
    const points = [];
    for (let i = 0; i <= lengthSegs; i++) {
      const t = i / lengthSegs;
      const v = vStart + (vEnd - vStart) * t;
      const u = ribSpanAtChord(ribIndex, v);
      const p = wingSurfacePoint(u, v, side, 1, new THREE.Vector3());
      points.push({ p, t });
    }
    const positions = [], uvs = [], indices = [];
    const tangent = new THREE.Vector3(), sideVec = new THREE.Vector3(), upVec = new THREE.Vector3();
    let startCapCenter = null, endCapCenter = null;
    for (let i = 0; i <= lengthSegs; i++) {
      const { p, t } = points[i];
      const prev = points[Math.max(0, i - 1)].p;
      const next = points[Math.min(lengthSegs, i + 1)].p;
      tangent.subVectors(next, prev).normalize();
      upVec.set(0, 1, 0);
      sideVec.crossVectors(tangent, upVec).normalize();
      upVec.crossVectors(sideVec, tangent).normalize();
      const radius = 0.125 * Math.pow(1 - t, 0.88) + 0.010;
      // Slightly embedded into the dorsal ridge so the curved stay sits flush with zero gaps.
      const centerY = p.y - radius * 0.24;
      if (i === 0) startCapCenter = [p.x - tangent.x * radius * 0.65, centerY - tangent.y * radius * 0.65, p.z - tangent.z * radius * 0.65];
      if (i === lengthSegs) endCapCenter = [p.x + tangent.x * radius * 1.4, centerY + tangent.y * radius * 1.4, p.z + tangent.z * radius * 1.4];
      for (let j = 0; j <= radSides; j++) {
        const ang = (j / radSides) * Math.PI * 2;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const rx = radius * 1.15;
        const ry = radius * 0.78;
        positions.push(
          p.x + sideVec.x * ca * rx + upVec.x * sa * ry,
          centerY + sideVec.y * ca * rx + upVec.y * sa * ry,
          p.z + sideVec.z * ca * rx + upVec.z * sa * ry,
        );
        uvs.push(t, j / radSides);
      }
    }
    const stride = radSides + 1;
    for (let i = 0; i < lengthSegs; i++) {
      for (let j = 0; j < radSides; j++) {
        const a = i * stride + j, b = a + stride;
        indices.push(a, b, a + 1);
        indices.push(a + 1, b, b + 1);
      }
    }
    // Rounded tapered caps sealing both root (i=0) and cusp tip (i=lengthSegs) outward.
    const startCenterIdx = positions.length / 3;
    positions.push(startCapCenter[0], startCapCenter[1], startCapCenter[2]);
    uvs.push(0, 0.5);
    for (let j = 0; j < radSides; j++) indices.push(startCenterIdx, j, j + 1);
    const endBase = lengthSegs * stride;
    const endCenterIdx = positions.length / 3;
    positions.push(endCapCenter[0], endCapCenter[1], endCapCenter[2]);
    uvs.push(1, 0.5);
    for (let j = 0; j < radSides; j++) indices.push(endCenterIdx, endBase + j + 1, endBase + j);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  });
}

// Low dorsal finlet blade seated along the adult caudal peduncle.
function caudalCrestGeometry() {
  return cached('nursery-ray-tail', () => {
    const xs = [-8.2, -9.8, -11.6, -13.6, -15.6];
    const hs = [0.06, 0.34, 0.42, 0.24, 0.04];
    const ws = [0.07, 0.09, 0.075, 0.045, 0.015];
    const positions = [], uvs = [], indices = [];
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i];
      const tailT = Math.max(0, Math.min(1, (-9.8 - x) / 13.68));
      const baseY = 0.42 * Math.sin(tailT * Math.PI) * (1 - 0.15 * tailT) + sampleBodyKnot(x)[2] * 0.72;
      const topY = baseY + hs[i];
      const hw = ws[i];
      // Cross-section ring: left base, crest apex, right base (closed wedge).
      positions.push(x, baseY, hw, x, topY, 0, x, baseY, -hw);
      uvs.push(i / (xs.length - 1), 0, i / (xs.length - 1), 0.5, i / (xs.length - 1), 1);
    }
    for (let i = 0; i < xs.length - 1; i++) {
      const a = i * 3, b = a + 3;
      // +Z flank (outward +Y/+Z)
      indices.push(a, a + 1, b, a + 1, b + 1, b);
      // -Z flank (outward +Y/-Z)
      indices.push(a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
      // bottom closure (outward -Y)
      indices.push(a + 2, a, b + 2, a, b, b + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  });
}

function rayMaterials(colors, makeTissue, includeSeams = true) {
  const tissue = makeTissue(colors.tissue);
  tissue.side = THREE.FrontSide;
  tissue.normalScale.multiplyScalar(.55);
  // Darker warm-slate cartilage tone so the body unifies organically with the membrane instead of reading as a pale stick.
  const boneHex = new THREE.Color(colors.tissue)
    .lerp(new THREE.Color(colors.filament), 0.20)
    .multiplyScalar(0.56)
    .getHex();
  const bone = makeTissue(boneHex);
  if (!includeSeams) return { tissue, bone, seams: null };
  const seams = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colors.tissue).lerp(new THREE.Color(colors.filament), .18).multiplyScalar(.66),
    roughness: .56, metalness: .03,
  });
  return { tissue, bone, seams };
}

function addRay(root, mats, hoverY = ADULT_HOVER_Y) {
  const wings = [];
  let seamMatOwned = false;
  for (const side of [-1, 1]) {
    const hinge = new THREE.Group();
    hinge.name = side < 0 ? 'Ray_Port_Membrane' : 'Ray_Starboard_Membrane';
    hinge.position.y = hoverY;
    const wingMesh = new THREE.Mesh(membrane(side), mats.tissue);
    if (side > 0) wingMesh.userData.borrowedGeometryMaterial = true;
    hinge.add(wingMesh);
    root.add(hinge);
    wings.push(hinge);
    // Tapered anatomical cartilage fin rays seated into the wing's dorsal ridge crests.
    for (let i = 0; i < RIB_COUNT; i++) {
      const rib = new THREE.Mesh(taperedRibGeometry(side, i), mats.seams);
      if (seamMatOwned) rib.userData.borrowedGeometryMaterial = true;
      seamMatOwned = true;
      hinge.add(rib);
    }
  }
  const keel = new THREE.Mesh(bodyGeometry(), mats.bone);
  keel.position.y = hoverY;
  root.add(keel);
  const crest = new THREE.Mesh(caudalCrestGeometry(), mats.seams);
  crest.position.y = hoverY;
  crest.userData.borrowedGeometryMaterial = true;
  root.add(crest);
  return wings;
}

export function buildOpenVeilRay(colors, makeTissue) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const mats = rayMaterials(colors, makeTissue, true);
  const wings = addRay(body, mats, 0);
  root.add(body);
  root.name = 'SF_Fauna_veil_ray';
  root.userData.rayWings = wings;
  return root;
}

export function buildNurseryRay(entity, colors, makeTissue) {
  const root = new THREE.Group(), mats = rayMaterials(colors, makeTissue, true);
  const wings = addRay(root, mats), original = entity, life = entity.occupantGeneration;
  root.name = 'SF_VeilRay_Nursery_Adult'; root.userData.kind = 'fauna';
  root.userData.updateAuthoredMotion = (current, now, a11y, state) => {
    const alive = current === original && current.occupantGeneration === life && current.alive !== false
      && (!state || state.entities.get(current.id) === current);
    const mode = alive ? current.data?.ecology?.nurseryMode : null;
    const calm = a11y?.reducedMotion === true || !alive;
    const phase = current.data?.ecology?.phase || 0;
    const amplitude = calm ? 0 : mode === 'DISTURBED' ? .18 : mode === 'RECOVERING' ? .09 : .05;
    const angle = Math.sin(now * (mode === 'DISTURBED' ? 4 : 1.2) + phase) * amplitude;
    wings[0].rotation.x = angle; wings[1].rotation.x = -angle;
  };
  return root;
}

export function buildNurseryFlock(entity, colors, makeTissue) {
  const root = new THREE.Group(), mats = rayMaterials(colors, makeTissue, false);
  // Eight juveniles share one body (head + keel + whip tail) and two sculpted closed airfoil wings
  // across exact three instance batches — zero extra draws.
  const portBatch = new THREE.InstancedMesh(membrane(-1), mats.tissue, 8);
  const starBatch = new THREE.InstancedMesh(membrane(1), mats.tissue, 8);
  starBatch.userData.borrowedGeometryMaterial = true;
  const bodyBatch = new THREE.InstancedMesh(bodyGeometry(), mats.bone, 8);
  const batches = [portBatch, starBatch, bodyBatch];
  batches.forEach(m => { m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; root.add(m); });
  const matrix = new THREE.Matrix4(), quaternion = new THREE.Quaternion(), pos = new THREE.Vector3(), scale = new THREE.Vector3(.27, .27, .27);
  const axis = new THREE.Vector3(1, 0, 0), original = entity, life = entity.occupantGeneration;
  let spread = 8, previousTime = 0;
  root.name = 'SF_VeilRay_Nursery_Juvenile_Flock'; root.userData.kind = 'fauna';
  root.userData.updateAuthoredMotion = (current, now, a11y, state) => {
    const live = current === original && current.occupantGeneration === life && current.alive !== false
      && (!state || state.entities.get(current.id) === current);
    const count = live ? Math.max(0, Math.min(8, Math.trunc(current.data?.ecology?.visibleMembers ?? 8))) : 0;
    const scatter = current.data?.ecology?.nurseryMode === 'DISTURBED';
    const quiet = a11y?.reducedMotion === true;
    const dt = Math.max(0, Math.min(.25, now - previousTime)); previousTime = now;
    const targetSpread = scatter ? 26 : 8;
    spread = quiet ? targetSpread : spread + (targetSpread - spread) * (1 - Math.exp(-dt * 3));
    for (let j = 0; j < 3; j++) {
      batches[j].count = count;
      for (let i = 0; i < count; i++) {
        const angle = i * 2.399963 + (quiet ? 0 : now * .08), r = spread + (i % 3) * 4;
        pos.set(Math.cos(angle) * r, JUVENILE_HOVER_Y + (i % 2) * .5, Math.sin(angle) * r);
        quaternion.setFromAxisAngle(axis, j === 2 || quiet ? 0 : Math.sin(now * 1.5 + i) * .07 * (j ? -1 : 1));
        matrix.compose(pos, quaternion, scale); batches[j].setMatrixAt(i, matrix);
      }
      batches[j].instanceMatrix.needsUpdate = true;
    }
  };
  root.userData.updateAuthoredMotion(entity, 0, {}, null);
  return root;
}

// Deterministic hash in [0, 1) for sedimentary strata breakage.
function ribRand(seed) {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function buildNurseryMineralRib(entity) {
  const root = new THREE.Group();
  root.name = 'SF_VeilRay_Fractured_Mineral_Rib';
  root.userData.kind = 'prop';
  const index = entity.data.veilNurseryRib % 7;
  const rock = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .94, metalness: .02 });
  root.add(new THREE.Mesh(cached(`nursery-mineral-fracture:${index}`, () => {
    // Naturally fractured sedimentary mineral rib: continuous asymmetric 16-point strata profile
    // with sloped talus plinth, recessed dark shale undercuts, overhanging ironstone shelves,
    // diagonal bedding dip, fault offsets, and oblique feathering ends (zero boxy masonry bricks).
    // Every vertex is strictly clamped to [-11..11, -3.5..4.6, -3..3].
    const positions = [], colors = [];
    const clampX = v => Math.max(-11, Math.min(11, v));
    const clampY = v => Math.max(-3.5, Math.min(4.6, v));
    const clampZ = v => Math.max(-3, Math.min(3, v));
    const tmpColor = new THREE.Color();
    const emitTri = (a, b, c, hex, shade = 1) => {
      positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      tmpColor.setHex(hex).multiplyScalar(shade);
      for (let k = 0; k < 3; k++) colors.push(tmpColor.r, tmpColor.g, tmpColor.b);
    };
    const emitQuad = (a, b, c, d, hex, shade = 1) => {
      emitTri(a, b, c, hex, shade);
      emitTri(a, c, d, hex, shade);
    };

    // Irregular cross-section stations along X; ends feather obliquely down into substrate.
    const baseXs = [-11.0, -9.2, -7.1, -4.8, -2.5, -0.2, 2.2, 4.6, 7.0, 9.1, 11.0];
    const dipSlope = (ribRand(index * 41 + 3) - 0.5) * 0.065; // geological tilt along rib spine
    const faultX1 = -3.8 + (ribRand(index * 41 + 5) - 0.5) * 2.2;
    const faultX2 = 3.4 + (ribRand(index * 41 + 7) - 0.5) * 2.2;
    const profileTemplate = [
      // Ordered around YZ: bottom-left -> UP -Z face -> ACROSS +Y crown -> DOWN +Z face -> ACROSS -Y base.
      // Muted sedimentary olive-slate bands so ledges read through relief and scene light rather than painted stripes.
      // [y, zSign*zMag, xRetreatAtEnd, bandColorHex, shade]
      [-3.50, -2.72, 0.00, 0x2f3b35, 0.86], // 0: grounded -Z talus toe
      [-1.95, -2.42, 0.24, 0x3b4840, 0.92], // 1: lower talus shoulder
      [-1.55, -1.78, 0.86, 0x323f3a, 0.83], // 2: lower recessed shale seam bottom
      [-0.78, -1.86, 0.94, 0x38453f, 0.86], // 3: lower recessed shale seam top
      [-0.32, -2.62, 0.34, 0x4c584c, 0.95], // 4: bold overhanging mid shelf soffit
      [1.22,  -2.46, 0.56, 0x566153, 1.00], // 5: mid shelf shoulder
      [1.64,  -1.74, 1.18, 0x37443e, 0.85], // 6: upper recessed cleavage groove bottom
      [2.28,  -1.82, 1.24, 0x3e4b44, 0.88], // 7: upper cleavage groove top
      [2.72,  -2.16, 0.92, 0x5b6555, 1.01], // 8: cap-rock overhang (-Z)
      [3.88,  -1.38, 1.48, 0x656c5a, 1.04], // 9: beveled crown lip (-Z)
      [4.28,   0.12, 1.78, 0x6a705d, 1.06], // 10: craggy ridge crest (slightly asymmetric)
      [3.76,   1.46, 1.42, 0x636a58, 1.03], // 11: beveled crown lip (+Z)
      [2.58,   2.22, 0.88, 0x596252, 0.99], // 12: cap-rock overhang (+Z)
      [2.16,   1.76, 1.16, 0x3a4740, 0.86], // 13: upper groove (+Z)
      [1.38,   2.66, 0.48, 0x586254, 1.01], // 14: bold mid shelf shoulder (+Z)
      [-0.45,  2.76, 0.30, 0x4d594d, 0.96], // 15: mid shelf soffit (+Z)
      [-1.02,  1.88, 0.90, 0x33403a, 0.84], // 16: lower shale notch (+Z)
      [-1.82,  2.54, 0.22, 0x3d4a42, 0.93], // 17: lower talus shoulder (+Z)
      [-3.50,  2.80, 0.00, 0x2d3933, 0.84], // 18: grounded +Z talus toe
    ];
    const sideCount = profileTemplate.length;
    const rings = [];
    for (let i = 0; i < baseXs.length; i++) {
      const isEnd = i === 0 || i === baseXs.length - 1;
      const xStation = isEnd ? baseXs[i] : baseXs[i] + (ribRand(index * 71 + i * 13) - 0.5) * 0.72;
      const endT = Math.abs(xStation) / 11; // 0 center, 1 tip
      const endSign = xStation < 0 ? -1 : 1;
      const endTaperZ = 1 - 0.34 * Math.pow(endT, 2.4);
      // Natural fault meander & bedding step across two diagonal fracture lines.
      const faultShift = (xStation > faultX1 ? 0.24 : -0.18) + (xStation > faultX2 ? -0.22 : 0.16);
      const centerZ = Math.sin(xStation * 0.19 + index * 1.1) * 0.38 + faultShift * 0.45;
      const faultDrop = (Math.abs(xStation - faultX1) < 1.25 ? -0.34 : 0)
        + (Math.abs(xStation - faultX2) < 1.25 ? -0.26 : 0);
      const stationCrown = -Math.pow(endT, 2.1) * 1.28 + faultDrop + xStation * dipSlope;
      const ring = [];
      for (let j = 0; j < sideCount; j++) {
        const [py, pz, retreat] = profileTemplate[j];
        const vSeed = index * 313 + i * 47 + j * 11;
        const heightNorm = (py + 3.5) / 8.1;
        // Oblique diagonal cleavage shear keeps rock planes angled rather than orthogonal.
        const diagCleavage = (ribRand(vSeed + 1) - 0.5) * (isEnd ? 0.28 : 0.56);
        const endRetreat = endSign * retreat * Math.pow(endT, 1.55) * 1.85;
        const x = clampX(xStation - endRetreat + (isEnd ? 0 : diagCleavage * 0.65));
        const yJitter = (j === 0 || j === sideCount - 1) ? 0 : (ribRand(vSeed + 2) - 0.5) * 0.34;
        const dipOffset = heightNorm > 0.15 ? stationCrown * (0.4 + 0.6 * heightNorm) : 0;
        const y = clampY(py + dipOffset + yJitter + (j === 10 ? (ribRand(vSeed + 3) - 0.5) * 0.48 : 0));
        const zShelfJitter = (ribRand(vSeed + 4) - 0.5) * 0.42;
        const z = clampZ(centerZ + pz * endTaperZ * (0.90 + ribRand(vSeed + 5) * 0.16) + zShelfJitter);
        ring.push([x, y, z]);
      }
      rings.push(ring);
    }

    // Flat-shaded faceted quads around the continuous fractured spine (outward CCW winding).
    for (let i = 0; i < rings.length - 1; i++) {
      for (let j = 0; j < sideCount; j++) {
        const nextJ = (j + 1) % sideCount;
        const qSeed = index * 509 + i * 31 + j * 7;
        const jitter = 0.93 + ribRand(qSeed) * 0.14;
        // Bottom closure quad spans from last vertex (+Z toe) back to first (-Z toe).
        const isBottom = j === sideCount - 1;
        const hex = isBottom ? 0x27322d : profileTemplate[j][3];
        const shade = (isBottom ? 0.78 : profileTemplate[j][4]) * jitter;
        emitQuad(rings[i][j], rings[i][nextJ], rings[i + 1][nextJ], rings[i + 1][j], hex, shade);
      }
    }

    // Two-tier fractured bedding end caps: outer shelf vertices step into a jagged inner break ring
    // before closing to a staggered nose, avoiding flat sawed-off end faces while respecting bounds.
    const capRing = (ring, outwardSign) => {
      let cx = 0, cy = 0, cz = 0;
      for (let j = 0; j < sideCount; j++) {
        cx += ring[j][0]; cy += ring[j][1]; cz += ring[j][2];
      }
      cx /= sideCount; cy /= sideCount; cz /= sideCount;
      const midRing = [];
      for (let j = 0; j < sideCount; j++) {
        const sSeed = index * 701 + j * 17 + (outwardSign < 0 ? 3 : 29);
        const isRecessed = j === 2 || j === 3 || j === 6 || j === 7 || j === 13 || j === 16;
        const pull = 0.44 + ribRand(sSeed) * 0.22;
        const jut = isRecessed
          ? -0.22 - ribRand(sSeed + 1) * 0.24
          : 0.42 + ribRand(sSeed + 1) * 0.48;
        midRing.push([
          clampX(ring[j][0] + outwardSign * jut),
          clampY(ring[j][1] + (cy - ring[j][1]) * pull * 0.55 + (ribRand(sSeed + 2) - 0.5) * 0.22),
          clampZ(ring[j][2] + (cz - ring[j][2]) * pull + (ribRand(sSeed + 3) - 0.5) * 0.18),
        ]);
      }
      const center = [
        clampX(cx + outwardSign * (0.68 + ribRand(index * 733 + outwardSign * 11) * 0.34)),
        clampY(cy - 0.32 + (ribRand(index * 739 + outwardSign * 13) - 0.5) * 0.36),
        clampZ(cz + (ribRand(index * 743 + outwardSign * 19) - 0.5) * 0.28),
      ];
      for (let j = 0; j < sideCount; j++) {
        const nextJ = (j + 1) % sideCount;
        const isBottom = j === sideCount - 1;
        const hex = isBottom ? 0x2a3530 : profileTemplate[j][3];
        const outerShade = (isBottom ? 0.78 : profileTemplate[j][4]) * (0.90 + ribRand(index * 751 + j * 13 + outwardSign * 7) * 0.14);
        const innerShade = (isBottom ? 0.76 : profileTemplate[j][4]) * (0.86 + ribRand(index * 757 + j * 19 + outwardSign * 5) * 0.16);
        if (outwardSign < 0) {
          emitQuad(ring[nextJ], ring[j], midRing[j], midRing[nextJ], hex, outerShade);
          emitTri(center, midRing[nextJ], midRing[j], hex, innerShade);
        } else {
          emitQuad(ring[j], ring[nextJ], midRing[nextJ], midRing[j], hex, outerShade);
          emitTri(center, midRing[j], midRing[nextJ], hex, innerShade);
        }
      }
    };
    capRing(rings[0], -1);
    capRing(rings[rings.length - 1], 1);

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.computeVertexNormals();
    return g;
  }), rock));
  return root;
}
