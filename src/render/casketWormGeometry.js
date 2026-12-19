// Astra-authored low, layered Casket Worm geometry. The fauna builder owns the
// shared geometry cache; these factories create one segment and one feeding head.
import * as THREE from 'three';

const RADIAL = 20;
const STRIDE = RADIAL + 1;

function sampleCrossSection(angle, ring) {
  const {
    width,
    height,
    offset = 0,
    armor = 0,
    flange = 0,
    ridge = 0,
  } = ring;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const cos2 = cos * cos;
  const d = 0.5 * (sin + 1);
  const dS = d * d * (3 - 2 * d);
  const invDS = 1 - dS;

  // Smooth C-infinity cross-section: wide low armored dome, lateral keel/flange,
  // chamfered dorsal ridge, and flattened ventral plate (no sin > 0 hard kink).
  const fb = (sin + 0.08) / 0.34;
  const flangeBias = Math.exp(-fb * fb);
  const xFactor = 1 + flange * cos2 * flangeBias + armor * 0.04 * cos2 * invDS;
  const bellyDrop = (0.13 + 0.13 * armor) * invDS * invDS;
  const dorsalLift = ridge * Math.exp(-(cos2 / 0.11)) * dS * dS;

  const x = cos * width * xFactor;
  const y = offset + height * (sin * (1 - bellyDrop) + dorsalLift);
  const z = ring.z + (ring.zOffset ? ring.zOffset(angle, cos, sin, dS) : 0);
  return [x, y, z];
}

function smoothSeam(normals, ringCount) {
  const aVec = new THREE.Vector3();
  const bVec = new THREE.Vector3();
  for (let r = 0; r < ringCount; r++) {
    const a = r * STRIDE;
    const b = a + RADIAL;
    aVec.fromBufferAttribute(normals, a);
    bVec.fromBufferAttribute(normals, b);
    aVec.add(bVec);
    const len = aVec.length();
    if (len > 1e-12) {
      aVec.divideScalar(len);
    } else {
      aVec.set(1, 0, 0);
    }
    normals.setXYZ(a, aVec.x, aVec.y, aVec.z);
    normals.setXYZ(b, aVec.x, aVec.y, aVec.z);
  }
}

function tissueLoft(rings, name, { backDome = 0, frontDome = 0 } = {}) {
  const ringCount = rings.length;
  const position = [];
  const uv = [];
  const index = [];

  for (let r = 0; r < ringCount; r++) {
    const ring = rings[r];
    for (let j = 0; j <= RADIAL; j++) {
      // Pin j === RADIAL to angle 0 for bit-exact seam closure.
      const angle = j === RADIAL ? 0 : (j / RADIAL) * Math.PI * 2;
      const [x, y, z] = sampleCrossSection(angle, ring);
      position.push(x, y, z);
      if (r < ringCount - 1 && j < RADIAL) {
        const a = r * STRIDE + j;
        const b = a + STRIDE;
        index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }

  // Parameterize v by cumulative 3D surface arc length across each ring span
  // so bevels, pleats, mandibles, and the mouth cavity keep uniform texel flow.
  const ringArc = [0];
  for (let r = 1; r < ringCount; r++) {
    let distSum = 0;
    for (let j = 0; j < RADIAL; j++) {
      const prev = ((r - 1) * STRIDE + j) * 3;
      const curr = (r * STRIDE + j) * 3;
      distSum += Math.hypot(
        position[curr] - position[prev],
        position[curr + 1] - position[prev + 1],
        position[curr + 2] - position[prev + 2],
      );
    }
    ringArc.push(ringArc[r - 1] + distSum / RADIAL);
  }
  const totalArc = Math.max(ringArc[ringCount - 1], 1e-6);

  for (let r = 0; r < ringCount; r++) {
    const v = ringArc[r] / totalArc;
    for (let j = 0; j <= RADIAL; j++) {
      uv.push(j / RADIAL, v);
    }
  }

  // Compute smooth normals on the open loft tube alone so cap triangles never
  // pollute the rim normals, then append dedicated flat-normal planar caps.
  const tube = new THREE.BufferGeometry();
  tube.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  tube.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  tube.setIndex(index);
  tube.computeVertexNormals();
  smoothSeam(tube.attributes.normal, ringCount);
  const normal = Array.from(tube.attributes.normal.array);

  const capSpecs = [
    [0, 0, 0, -1, true, backDome],
    [ringCount - 1, 0, 0, 1, false, frontDome],
  ];
  for (const [r, nx, ny, nz, back, dome] of capSpecs) {
    const ringStart = r * STRIDE;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let sumX = 0;
    let sumY = 0;
    let sumZ = 0;
    for (let j = 0; j < RADIAL; j++) {
      const p = (ringStart + j) * 3;
      const x = position[p];
      const y = position[p + 1];
      const z = position[p + 2];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      sumX += x;
      sumY += y;
      sumZ += z;
    }
    const spanX = Math.max(maxX - minX, 1e-6);
    const spanY = Math.max(maxY - minY, 1e-6);
    const cx = sumX / RADIAL;
    const cy = sumY / RADIAL;
    const cz = sumZ / RADIAL + (back ? -dome : dome);

    // Dedicated center and rim vertices (zero orphaned verts, exact flat normal
    // for hidden planar cuffs or smooth seam-matched rim normals for domed ends,
    // non-collapsed planar UVs spanning [0, 1] x [0, 1]).
    const useSmoothRim = dome !== 0;
    const center = position.length / 3;
    position.push(cx, cy, cz);
    normal.push(nx, ny, nz);
    uv.push((cx - minX) / spanX, (cy - minY) / spanY);

    const rimBase = center + 1;
    for (let j = 0; j < RADIAL; j++) {
      const p = (ringStart + j) * 3;
      const x = position[p];
      const y = position[p + 1];
      const z = position[p + 2];
      position.push(x, y, z);
      if (useSmoothRim) {
        normal.push(normal[p], normal[p + 1], normal[p + 2]);
      } else {
        normal.push(nx, ny, nz);
      }
      uv.push((x - minX) / spanX, (y - minY) / spanY);
    }
    for (let j = 0; j < RADIAL; j++) {
      const a = rimBase + j;
      const next = rimBase + ((j + 1) % RADIAL);
      index.push(center, back ? next : a, back ? a : next);
    }
  }

  tube.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  tube.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  tube.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  tube.setIndex(index);
  tube.name = name;
  tube.computeBoundingBox();
  tube.computeBoundingSphere();
  return tube;
}

function carapaceScallop(_angle, cos, sin, dS) {
  const cos2 = cos * cos;
  const dorsalChevron = -0.042 * Math.exp(-(cos2 / 0.12)) * dS * dS;
  const fb = (sin + 0.05) / 0.35;
  const sideTab = -0.032 * cos2 * Math.exp(-fb * fb);
  const fs = (cos2 - 0.38) / 0.25;
  const flankRecess = 0.016 * Math.exp(-fs * fs) * dS;
  return dorsalChevron + sideTab + flankRecess;
}

function mandibleSweep(amplitude) {
  return (_angle, cos) => {
    const cos2 = cos * cos;
    return amplitude * cos2 * (0.4 + 0.6 * cos2);
  };
}

export function createCasketSegmentGeometry() {
  return tissueLoft([
    // Smoothly rounded pygidium tail dome (-0.574 -> -0.415, apex -0.588 via backDome):
    // keeps armor/ridge/flange at 0 so the terminal tip tapers without a dorsal crease
    // or blunt disc cap while staying tucked inside seg[i+2] through the train.
    { z: -0.574, width: 0.062, height: 0.024, offset: 0.008, armor: 0, flange: 0, ridge: 0 },
    { z: -0.558, width: 0.145, height: 0.048, offset: 0.008, armor: 0, flange: 0, ridge: 0 },
    { z: -0.530, width: 0.252, height: 0.072, offset: 0.009, armor: 0, flange: 0, ridge: 0 },
    { z: -0.495, width: 0.352, height: 0.086, offset: 0.009, armor: 0, flange: 0, ridge: 0 },
    { z: -0.455, width: 0.422, height: 0.092, offset: 0.008, armor: 0, flange: 0, ridge: 0 },
    // Rear recessed corrugated telescoping skirt (-0.415 -> -0.232): sized inside every
    // adjacent carapace (including the 0.5 Y alternation and 0.6 X taper up to seg[4]->seg[5]
    // and 25 deg bends) so corrugations never puncture neighboring flanks or shoulders.
    { z: -0.415, width: 0.452, height: 0.092, offset: 0.006, armor: 0, flange: 0, ridge: 0 },
    { z: -0.378, width: 0.472, height: 0.098, offset: 0.006, armor: 0, flange: 0, ridge: 0 },
    { z: -0.348, width: 0.452, height: 0.090, offset: 0.006, armor: 0, flange: 0, ridge: 0 },
    { z: -0.318, width: 0.472, height: 0.098, offset: 0.006, armor: 0, flange: 0, ridge: 0 },
    { z: -0.288, width: 0.452, height: 0.090, offset: 0.006, armor: 0, flange: 0, ridge: 0 },
    { z: -0.258, width: 0.472, height: 0.098, offset: 0.006, armor: 0, flange: 0, ridge: 0 },
    { z: -0.232, width: 0.452, height: 0.092, offset: 0.006, armor: 0, flange: 0, ridge: 0 },
    // Proud beveled armored carapace plate (-0.165 -> +0.165) with scalloped trailing lip
    { z: -0.165, width: 0.655, height: 0.264, offset: 0, armor: 1, flange: 0.075, ridge: 0.085, zOffset: carapaceScallop },
    { z: -0.1, width: 0.665, height: 0.268, offset: 0, armor: 1, flange: 0.08, ridge: 0.085 },
    { z: 0.02, width: 0.65, height: 0.264, offset: 0, armor: 1, flange: 0.08, ridge: 0.075 },
    { z: 0.13, width: 0.622, height: 0.26, offset: 0, armor: 1, flange: 0.075, ridge: 0.07 },
    { z: 0.165, width: 0.565, height: 0.24, offset: 0, armor: 0.9, flange: 0.05, ridge: 0.05 },
    // Front recessed telescoping interstice collar (+0.205 -> +0.380): bridges forward past bend
    // bisector while keeping clean radial/vertical clearance inside the preceding carapace.
    { z: 0.205, width: 0.452, height: 0.092, offset: 0.006, armor: 0, flange: 0, ridge: 0 },
    { z: 0.248, width: 0.472, height: 0.098, offset: 0.006, armor: 0, flange: 0, ridge: 0 },
    { z: 0.292, width: 0.452, height: 0.090, offset: 0.006, armor: 0, flange: 0, ridge: 0 },
    { z: 0.338, width: 0.472, height: 0.098, offset: 0.006, armor: 0, flange: 0, ridge: 0 },
    { z: 0.380, width: 0.448, height: 0.090, offset: 0.006, armor: 0, flange: 0, ridge: 0 },
  ], 'Casket_Linked_Segment_PlanarCaps', { backDome: 0.014 });
}

export function createCasketHeadGeometry() {
  return tissueLoft([
    // Flared rear overhanging cuff (-0.56 -> -0.22): smoothly clears seg[0] (sx=8) and seg[1]
    // (sx=7.4, y=+0.2) across both straight and tight-curved inner bends without pinching.
    { z: -0.56, width: 0.695, height: 0.248, offset: 0, armor: 0.95, flange: 0.085, ridge: 0.095 },
    { z: -0.535, width: 0.72, height: 0.256, offset: 0.002, armor: 0.98, flange: 0.1, ridge: 0.108 },
    { z: -0.5, width: 0.73, height: 0.264, offset: 0.001, armor: 1, flange: 0.11, ridge: 0.115 },
    { z: -0.4, width: 0.732, height: 0.266, offset: 0, armor: 1, flange: 0.115, ridge: 0.12 },
    { z: -0.22, width: 0.734, height: 0.268, offset: 0, armor: 1, flange: 0.12, ridge: 0.12 },
    // Broadened armored head shield (-0.22 -> +0.42): flared cheeks & ridged brow crest
    { z: -0.06, width: 0.735, height: 0.268, offset: 0.002, armor: 1, flange: 0.13, ridge: 0.13 },
    { z: 0.12, width: 0.748, height: 0.266, offset: 0.002, armor: 1, flange: 0.145, ridge: 0.14 },
    { z: 0.3, width: 0.735, height: 0.256, offset: -0.002, armor: 1, flange: 0.13, ridge: 0.13 },
    { z: 0.42, width: 0.7, height: 0.238, offset: -0.008, armor: 1, flange: 0.11, ridge: 0.11, zOffset: mandibleSweep(0.08) },
    // Paired forward-swept lateral scoop mandibles / outer lips (+0.51 -> +0.86)
    { z: 0.51, width: 0.655, height: 0.205, offset: -0.014, armor: 0.9, flange: 0.1, ridge: 0.08, zOffset: mandibleSweep(0.21) },
    { z: 0.58, width: 0.585, height: 0.162, offset: -0.02, armor: 0.75, flange: 0.07, ridge: 0.04, zOffset: mandibleSweep(0.28) },
    // Deep concave feeding cavity curving down behind the lower mouth floor ridge (+0.54/+0.78 -> +0.12),
    // staying forward of seg[0]'s front collar (+0.08 in head local Z) with apex recessed to +0.108.
    { z: 0.54, width: 0.505, height: 0.118, offset: -0.02, armor: 0.45, flange: 0.03, ridge: 0, zOffset: mandibleSweep(0.24) },
    { z: 0.46, width: 0.39, height: 0.08, offset: -0.026, armor: 0.15, flange: 0, ridge: 0, zOffset: mandibleSweep(0.09) },
    { z: 0.34, width: 0.25, height: 0.046, offset: -0.052, armor: 0, flange: 0, ridge: 0, zOffset: mandibleSweep(0.03) },
    { z: 0.22, width: 0.115, height: 0.022, offset: -0.082, armor: 0, flange: 0, ridge: 0 },
    // Tiny recessed concave gullet cap (z = +0.12, apex +0.108 via frontDome): occluded below
    // the upper mouth roof & floor curve so zero flat pale sliver peeks into the cavity.
    { z: 0.12, width: 0.016, height: 0.006, offset: -0.112, armor: 0, flange: 0, ridge: 0 },
  ], 'Casket_Feeding_Scoop_Head_PlanarCaps', { frontDome: -0.012 });
}
