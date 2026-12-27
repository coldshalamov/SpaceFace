import * as THREE from 'three';
import { SITE_MACHINE_BY_ID } from '../data/sites.js';
import { getGeometry } from './visualResources.js';
import { cloneMaterialPreservingShaderHooks } from './materialClone.js';
import { worldTime } from './worldFrame.js';

// Looking down on the mould, clockwise from the pour lip (+X). The last
// coordinate is where the glassy skin gives way to the basalt foot. The
// metal has run down the lip and a second, much shorter stretch at the back.
const EDGE = [
  [1.03, -0.05, -0.055], [0.94, 0.33, 0.045], [0.73, 0.69, 0.135], [0.32, 0.94, 0.18],
  [-0.07, 0.99, 0.18], [-0.42, 0.89, 0.18], [-0.73, 0.65, 0.105], [-0.95, 0.30, 0.07],
  [-0.98, -0.06, 0.15], [-0.89, -0.46, 0.18], [-0.66, -0.76, 0.18], [-0.36, -0.95, 0.10],
  [0.05, -0.99, 0.165], [0.44, -0.89, 0.18], [0.77, -0.67, 0.18], [0.95, -0.34, 0.09],
];

// The top froze first. Three broad clinkers meet along a forked tear and
// leave a sliver caught in the outgoing stream. Heights are per broken edge.
const CRUST = [
  [[-0.98, -0.06, 0.26], [-0.89, -0.46, 0.29], [-0.66, -0.76, 0.275],
    [-0.46, -0.86, 0.29], [-0.48, -0.57, 0.32], [-0.33, -0.46, 0.315],
    [-0.39, -0.30, 0.33], [-0.25, 0.01, 0.29], [-0.62, 0.045, 0.30], [-0.81, 0.16, 0.265]],
  [[-0.36, -0.95, 0.26], [0.05, -0.99, 0.31], [0.44, -0.89, 0.325],
    [0.77, -0.67, 0.28], [0.95, -0.34, 0.26], [0.78, -0.22, 0.27],
    [0.57, -0.29, 0.295], [0.37, -0.25, 0.31], [0.15, -0.10, 0.34],
    [-0.16, -0.045, 0.335], [-0.31, -0.31, 0.30], [-0.25, -0.475, 0.31], [-0.41, -0.62, 0.285]],
  [[0.94, 0.33, 0.265], [0.73, 0.69, 0.295], [0.32, 0.94, 0.27],
    [-0.07, 0.99, 0.305], [-0.42, 0.89, 0.28], [-0.73, 0.65, 0.295], [-0.95, 0.30, 0.25],
    [-0.69, 0.18, 0.26], [-0.47, 0.15, 0.32], [-0.25, 0.20, 0.31], [-0.11, 0.09, 0.34],
    [0.12, 0.055, 0.30], [0.27, 0.105, 0.285], [0.52, 0.19, 0.28], [0.65, 0.145, 0.265]],
  [[0.34, -0.06, 0.254], [0.52, -0.12, 0.27], [0.79, -0.04, 0.244], [0.54, 0.015, 0.258]],
];

function casting(melt) {
  const positions = [], colors = [], indices = [];
  const color = new THREE.Color();
  function vertex(x, y, z, hex, gain = 1) {
    const index = positions.length / 3;
    positions.push(x, y, z);
    color.setHex(hex).multiplyScalar(gain);
    colors.push(color.r, color.g, color.b);
    return index;
  }
  function belt(lower, upper) {
    for (let i = 0; i < lower.length; i++) {
      const j = (i + 1) % lower.length;
      if (lower[i] !== upper[i]) indices.push(lower[i], upper[i], lower[j]);
      if (lower[j] !== upper[j]) indices.push(lower[j], upper[i], upper[j]);
    }
  }
  function cap(center, ring, down = false) {
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length;
      if (down) indices.push(center, ring[i], ring[j]);
      else indices.push(center, ring[j], ring[i]);
    }
  }

  if (melt) {
    const lip = EDGE.map(([x, z]) => vertex(x, 0.18, z, 0xe35b13));
    const drip = EDGE.map(([x, z, y], i) => y === 0.18 ? lip[i] : vertex(x, y, z, 0x772317));
    belt(drip, lip);
    const meniscus = EDGE.map(([x, z]) => vertex(x * 0.91, 0.21, z * 0.91, 0xff8318));
    belt(lip, meniscus);
    cap(vertex(0.45, 0.218, -0.03, 0xffd65b, 1.55), meniscus);
  } else {
    const foot = EDGE.map(([x, z]) => vertex(x * 0.78, -0.275, z * 0.78, 0x241e1c));
    cap(vertex(-0.1, -0.275, 0, 0x302b2b), foot, true);
    const belly = EDGE.map(([x, z]) => vertex(x * 0.92, -0.18, z * 0.92, 0x524842));
    belt(foot, belly);
    belt(belly, EDGE.map(([x, z, y]) => vertex(x, y, z, 0x241b19)));

    for (const slab of CRUST) {
      const contour = slab.map(([x, z]) => new THREE.Vector2(x, z));
      const center = new THREE.Vector2();
      for (const point of contour) center.add(point);
      center.multiplyScalar(1 / contour.length);
      const root = slab.map(([x, z]) => vertex(x, 0.18, z, 0x201512));
      const breakLine = slab.map(([x, z, y]) => vertex(x, y - 0.035, z, 0x6b5545));
      belt(root, breakLine);
      // Split the cap normals from the bevel to catch a thin light on the
      // torn rim, keeping a broad quiet face in the overhead view.
      for (const point of contour) point.lerp(center, 0.085);
      const edge = contour.map(({ x, y }, i) => vertex(x, slab[i][2], y, 0x867365));
      belt(breakLine, edge);
      const top = contour.map(({ x, y }, i) => {
        const height = slab[i][2];
        return vertex(x, height, y, 0x504b49, 0.65 + (height - 0.24) * 6);
      });
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, [])) indices.push(top[a], top[c], top[b]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

const poured = new THREE.Color(0xffecb7);

export function castYardSlag(e, crust, glass) {
  const radius = Math.max(3, Number(e.radius) || 5);
  const until = Number(e.data?.yardSlag?.hotUntil) || 0;
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    getGeometry('yardslag:crust', () => casting(false)),
    crust,
  );
  body.scale.setScalar(radius);
  body.castShadow = body.receiveShadow = true;
  const hot = until > worldTime();
  const ember = hot ? cloneMaterialPreservingShaderHooks(glass) : glass;
  const pool = new THREE.Mesh(getGeometry('yardslag:pour', () => casting(true)), ember);
  pool.scale.setScalar(radius);
  pool.receiveShadow = true;
  // Parked pours leave the apron with zero spin. Turn the casting inside
  // its round collider so neighbouring tears do not line up like a stencil.
  body.rotation.y = pool.rotation.y = ((Number(e.id) || 0) % 11) * (Math.PI * 8 / 11);
  group.add(body, pool);
  group.userData.kind = 'prop';
  group.userData.roomToy = 'yard_slag';
  if (hot) {
    // Use the absolute burn deadline. A held picture stops cooling, and
    // culling or a visual rebuild cannot restart the pour.
    group.userData.animated = true;
    const hotS = Math.max(1, Number(SITE_MACHINE_BY_ID.get('sm_refinery')?.slag?.hotS) || 30);
    function cool() {
      const left = Math.min(1, Math.max(0, (until - worldTime()) / hotS));
      const heat = left * left;
      ember.color.lerpColors(glass.color, poured, heat);
      ember.roughness = glass.roughness - 0.50 * heat;
      ember.emissiveIntensity = 1.22 * heat;
      if (left > 0) ember.emissive.setRGB(1, 0.035 + 0.11 * left, 0.003);
      else {
        ember.emissive.copy(glass.emissive);
        group.userData.animated = false;
        delete pool.onBeforeRender;
      }
    }
    pool.onBeforeRender = cool;
    cool();
  }
  return group;
}
