// src/render/machineVisuals.js — Verge-Layer machine visuals (doc 07).
// Machine design language is the OPPOSITE of fungal organic noise: exact, spare, pale
// metal + nacre, controlled emissive seams, no wear, no dirt. Every shape is a clean
// platonic-ish primitive composition — geometry that tolerates a logo.
//
// Palette constants are deliberately shared between entity bodies and place props so a
// pylon and a prism read as the same civilization.

import * as THREE from 'three';
import { mergeCompatibleGeometries, prepareRigidPartIndices } from './geometryMerge.js';
import { machineKindById } from '../data/precursorMachines.js';
import { bindCreatureSkin } from './creatureSkinLibrary.js';
import { getSurveyorGeometries } from './surveyorGeometry.js';
import { attachSurveyorSurface } from './surveyorSurfaceLibrary.js';

const PALE_METAL = 0xb9c4bd;   // nacre-adjacent pale metal
const DARK_SEAM = 0x2a3430;    // recessed seam material
const COLD_LIGHT = 0xa8e8dc;   // controlled emissive — cold teal-white
const SHADOW_INNER = 0x1a2320;

function metalMat() {
  // Pale metal wears generated nacre plating (creatureSkinLibrary.js) once it has decoded: fine growth-line
  // layers and hairline seams instead of a bare grey primitive. The pale-metal colour still tints it.
  const material = new THREE.MeshStandardMaterial({
    color: PALE_METAL,
    roughness: 0.35, metalness: 0.85,
    emissive: 0x0c1210, emissiveIntensity: 0.1,
  });
  bindCreatureSkin(material, 'nacre', (skin) => {
    material.color.set(0xffffff).lerp(new THREE.Color(PALE_METAL), 0.5);
    material.map = skin.baseColor;
    material.normalMap = skin.normal;
    material.needsUpdate = true;
  });
  return material;
}
function seamMat() {
  return new THREE.MeshStandardMaterial({ color: DARK_SEAM, roughness: 0.8, metalness: 0.4 });
}
function lightMat(intensity = 1.6) {
  return new THREE.MeshStandardMaterial({
    color: SHADOW_INNER, roughness: 0.4, metalness: 0.3,
    emissive: COLD_LIGHT, emissiveIntensity: intensity,
  });
}

function geo(key, make) {
  const cache = (geo._cache ||= new Map());
  if (!cache.has(key)) {
    const g = make();
    g.userData = { ...(g.userData || {}), spacefaceSharedAsset: true };
    cache.set(key, g);
  }
  return cache.get(key);
}

// Two rigid links bolted to the existing mast. Merge the pins, counterweight,
// fork and captured freight into their parent links once, not one draw per part.
const yardLoaders = new WeakMap();

// ── Shared precision sculpting helpers (Verge aesthetic: clean bevels, exact seams) ──
function normalizePart(src) {
  if (!src.getAttribute('normal')) src.computeVertexNormals();
  const pos = src.getAttribute('position');
  if (!src.getAttribute('uv')) {
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i += 1) {
      uvs[i * 2] = pos.getX(i) * 0.5 + 0.5;
      uvs[i * 2 + 1] = pos.getZ(i) * 0.5 + 0.5;
    }
    src.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }
  for (const name of Object.keys(src.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') src.deleteAttribute(name);
  }
}

function mergeParts(parts) {
  const ready = prepareRigidPartIndices(parts.filter(Boolean));
  for (const part of ready) normalizePart(part);
  const merged = mergeCompatibleGeometries(ready);
  for (const g of ready) g.dispose();
  if (!merged) throw new Error('machineVisuals: mergeParts failed to merge geometries');
  return merged;
}

function placePart(g, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0) {
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  if (tx || ty || tz) g.translate(tx, ty, tz);
  return g;
}

function cylPart(rt, rb, h, segs = 12, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0, openEnded = false) {
  return placePart(new THREE.CylinderGeometry(rt, rb, h, segs, 1, openEnded), tx, ty, tz, rx, ry, rz);
}

function boxPart(w, h, d, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0) {
  return placePart(new THREE.BoxGeometry(w, h, d), tx, ty, tz, rx, ry, rz);
}

function torusPart(R, r, rs = 8, ts = 32, arc = Math.PI * 2, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0) {
  return placePart(new THREE.TorusGeometry(R, r, rs, ts, arc), tx, ty, tz, rx, ry, rz);
}

function octPart(r, sx = 1, sy = 1, sz = 1, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.OctahedronGeometry(r, 0);
  g.scale(sx, sy, sz);
  return placePart(g, tx, ty, tz, rx, ry, rz);
}

// Closed lathe shell from a CCW (r, y) profile (bottom-outer -> top-outer -> top-inner -> bottom-inner).
// Set facet=true to duplicate hard-edged normals for machined nacre chamfers.
function latheShell(profile, segs = 24, { facet = false, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0, phiStart = 0, phiLength = Math.PI * 2 } = {}) {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.0005, r), y));
  let g = new THREE.LatheGeometry(pts, segs, phiStart, phiLength);
  if (facet) {
    const ni = g.toNonIndexed();
    g.dispose();
    ni.computeVertexNormals();
    g = ni;
  }
  return placePart(g, tx, ty, tz, rx, ry, rz);
}

function extrudePlate(coords, depth, bevel = 0.015, { centerZ = true, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0 } = {}) {
  const shape = new THREE.Shape();
  coords.forEach(([x, y], i) => {
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    curveSegments: 1,
  });
  if (centerZ) g.translate(0, 0, -depth * 0.5);
  return placePart(g, tx, ty, tz, rx, ry, rz);
}

function addDetail(parent, key, make, mat, { name = '', borrow = false, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  const m = new THREE.Mesh(geo(key, make), mat);
  if (name) m.name = name;
  if (borrow) m.userData.borrowedGeometryMaterial = true;
  if (tx || ty || tz) m.position.set(tx, ty, tz);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  if (sx !== 1 || sy !== 1 || sz !== 1) m.scale.set(sx, sy, sz);
  parent.add(m);
  return m;
}

// ── Rigid assemblies ──
// Parts that ride one rigid frame and wear one finish are drawn as one mesh. Each builder
// lists them explicitly under one cache key per authored layout; a part authored under its
// own transform is baked by that exact pose (`inPose`), so a warmed build only looks up keys.
// A pose is { tx, ty, tz, rx, ry, rz, order, s | sx, sy, sz }, the same fields an Object3D holds.
const _posePosition = new THREE.Vector3();
const _poseQuaternion = new THREE.Quaternion();
const _poseScale = new THREE.Vector3();
const _poseEuler = new THREE.Euler();
const _poseMatrix = new THREE.Matrix4();
const _frameInverse = new THREE.Matrix4();

function poseMatrix(pose, out) {
  const s = pose.s ?? 1;
  _poseEuler.set(pose.rx || 0, pose.ry || 0, pose.rz || 0, pose.order || 'XYZ');
  return out.compose(
    _posePosition.set(pose.tx || 0, pose.ty || 0, pose.tz || 0),
    _poseQuaternion.setFromEuler(_poseEuler),
    _poseScale.set(pose.sx ?? s, pose.sy ?? s, pose.sz ?? s),
  );
}

function setPose(object, pose) {
  const s = pose.s ?? 1;
  object.position.set(pose.tx || 0, pose.ty || 0, pose.tz || 0);
  object.rotation.set(pose.rx || 0, pose.ry || 0, pose.rz || 0, pose.order || 'XYZ');
  object.scale.set(pose.sx ?? s, pose.sy ?? s, pose.sz ?? s);
  return object;
}

// Bake a part authored under `pose` into a frame. With `frame`, both poses are siblings under
// one parent and the part is re-expressed in the frame's space; without it, `pose` is already
// relative to the frame (used where the parent poses scale with a radius).
function inPose(g, pose, frame = null) {
  poseMatrix(pose, _poseMatrix);
  if (frame) _poseMatrix.premultiply(poseMatrix(frame, _frameInverse).invert());
  return g.applyMatrix4(_poseMatrix);
}

// One draw for a rigid frame and finish: a sibling at the frame's pose under the same parent.
function assemblyMesh(parent, key, make, mat, pose, { name = '', borrow = false } = {}) {
  const m = new THREE.Mesh(geo(key, make), mat);
  if (name) m.name = name;
  if (borrow) m.userData.borrowedGeometryMaterial = true;
  setPose(m, pose);
  parent.add(m);
  return m;
}

export function mountYardLoader(root, mast, kit, mount) {
  const shoulderScale = Math.min(1, Math.max(0.55, Math.hypot(mount.x, mount.z) / 10));
  const shoulder = new THREE.Mesh(geo('yard_shoulder', () => mergeParts([
    // Stepped chamfered slewing bearing turret with carved waist groove (centered on mast pin)
    latheShell([
      [0.01, -0.64], [1.24, -0.64], [1.28, -0.54], [1.18, -0.40],
      [0.98, -0.34], [0.98, -0.06], [1.14, 0.04], [1.14, 0.44],
      [0.98, 0.56], [0.92, 0.70], [0.01, 0.70],
    ], 12, { facet: true }),
    // Twin-chord beveled gusseted boom with diagonal truss ribs (x=0..5.45)
    extrudePlate([
      [0.35, -0.42], [5.15, -0.38], [5.15, -0.18], [0.35, -0.12],
    ], 1.12, 0.045),
    extrudePlate([
      [0.35, 0.10], [5.15, 0.12], [5.15, 0.30], [0.35, 0.38],
    ], 0.94, 0.04),
    // Central web spine and chamfered bulkhead stiffeners leaving clean truss light gaps
    boxPart(4.50, 0.24, 0.34, 2.75, -0.02, 0),
    extrudePlate([[-0.12, -0.40], [0.12, -0.40], [0.14, 0.36], [-0.14, 0.36]], 1.24, 0.025, { tx: 1.40 }),
    extrudePlate([[-0.12, -0.40], [0.12, -0.40], [0.14, 0.34], [-0.14, 0.34]], 1.24, 0.025, { tx: 2.85 }),
    extrudePlate([[-0.12, -0.39], [0.12, -0.39], [0.14, 0.32], [-0.14, 0.32]], 1.24, 0.025, { tx: 4.25 }),
    // Diagonal stiffening struts bridging the turret collar to the lower chord
    boxPart(0.18, 0.62, 0.18, 2.12, -0.01, -0.46, 0, 0, -0.78),
    boxPart(0.18, 0.62, 0.18, 2.12, -0.01, 0.46, 0, 0, -0.78),
    boxPart(0.18, 0.60, 0.18, 3.55, -0.02, -0.46, 0, 0, 0.78),
    boxPart(0.18, 0.60, 0.18, 3.55, -0.02, 0.46, 0, 0, 0.78),
    // Sloped chamfered counterweight armor pod aft with stepped top cap & bumper ribs
    extrudePlate([
      [-2.14, -0.42], [-1.86, -0.58], [-0.42, -0.58], [-0.42, 0.56],
      [-0.80, 0.72], [-1.72, 0.72], [-2.14, 0.40],
    ], 1.98, 0.06),
    extrudePlate([
      [-2.20, -0.36], [-1.96, -0.50], [-1.86, -0.50], [-1.86, 0.48], [-2.00, 0.50], [-2.20, 0.34],
    ], 2.14, 0.03),
    boxPart(0.24, 0.86, 0.24, -2.18, 0.0, -0.74),
    boxPart(0.24, 0.86, 0.24, -2.18, 0.0, 0.74),
    // Heavy chamfered wrist pin housing & retaining flanges seating elbow at x=5.45
    latheShell([
      [0.01, -0.68], [1.02, -0.68], [1.06, -0.56], [0.98, -0.44],
      [0.86, -0.40], [0.86, 0.40], [0.98, 0.44], [1.06, 0.56],
      [1.02, 0.68], [0.01, 0.68],
    ], 12, { facet: true, tx: 5.45 }),
  ])), kit.steel);
  // Two-tone brass turret cap, seam collar, wrist pin caps, and counterweight lugs (borrowed kit.brass)
  addDetail(shoulder, 'yard_shoulder_trim', () => mergeParts([
    latheShell([
      [0.01, 0.68], [0.68, 0.68], [0.60, 0.82], [0.01, 0.82],
    ], 12, { facet: true }),
    latheShell([
      [0.985, -0.26], [1.06, -0.26], [1.06, -0.14], [0.985, -0.14], [0.985, -0.26],
    ], 12, { facet: true }),
    latheShell([
      [0.01, 0.66], [0.58, 0.66], [0.50, 0.78], [0.01, 0.78],
    ], 12, { facet: true, tx: 5.45 }),
    latheShell([
      [0.01, -0.78], [0.50, -0.78], [0.58, -0.66], [0.01, -0.66],
    ], 12, { facet: true, tx: 5.45 }),
    // Counterweight side seam bars and top lifting bail lugs
    boxPart(0.18, 0.16, 2.22, -1.28, 0.10, 0),
    boxPart(0.32, 0.14, 0.18, -1.32, 0.80, -0.66),
    boxPart(0.32, 0.14, 0.18, -1.32, 0.80, 0.66),
    // Bulkhead pivot bolt bosses along both boom flanks
    cylPart(0.14, 0.14, 1.38, 6, 1.40, -0.02, 0, Math.PI / 2),
    cylPart(0.14, 0.14, 1.38, 6, 2.85, -0.02, 0, Math.PI / 2),
    cylPart(0.14, 0.14, 1.38, 6, 4.25, -0.02, 0, Math.PI / 2),
  ]), kit.brass, { borrow: true });

  const elbow = new THREE.Mesh(geo('yard_fork', () => mergeParts([
    // Chamfered brass wrist collar drum with stepped flanges & central seam waist at origin
    latheShell([
      [0.01, -0.82], [0.76, -0.82], [0.80, -0.70], [0.72, -0.60],
      [0.64, -0.56], [0.64, -0.10], [0.58, -0.06], [0.58, 0.06],
      [0.64, 0.10], [0.64, 0.56], [0.72, 0.60], [0.80, 0.70],
      [0.76, 0.82], [0.01, 0.82],
    ], 12, { facet: true }),
    // Gooseneck beveled forearm beam & knee gusset curving smoothly into the crosshead
    extrudePlate([
      [0.32, -0.08], [1.65, 0.24], [4.26, 0.24], [4.26, 0.58],
      [1.56, 0.62], [0.32, 0.42],
    ], 0.80, 0.045),
    extrudePlate([
      [0.50, 0.54], [3.86, 0.54], [3.70, 0.74], [0.76, 0.74],
    ], 0.34, 0.03),
    extrudePlate([[-0.12, 0.12], [0.12, 0.12], [0.12, 0.68], [-0.12, 0.68]], 1.00, 0.025, { tx: 2.25 }),
    extrudePlate([[-0.12, 0.12], [0.12, 0.12], [0.12, 0.68], [-0.12, 0.68]], 1.04, 0.025, { tx: 3.60 }),
    // Chamfered fork carriage crosshead yoke & beveled shoulder caps
    extrudePlate([
      [-1.36, -0.34], [1.36, -0.34], [1.44, -0.12], [1.44, 0.34],
      [1.24, 0.48], [-1.24, 0.48], [-1.44, 0.34], [-1.44, -0.12],
    ], 0.66, 0.04, { ry: Math.PI / 2, tx: 4.16, ty: 0.04 }),
    // Beveled L-hook clamping tines flanking the freight crate at z = ±1.24
    extrudePlate([
      [3.84, 0.12], [4.48, 0.12], [4.48, -1.24], [4.90, -1.36],
      [4.90, -1.62], [3.42, -1.62], [3.42, -1.36], [3.84, -1.24],
    ], 0.22, 0.035, { tz: -1.24 }),
    extrudePlate([
      [3.84, 0.12], [4.48, 0.12], [4.48, -1.24], [4.90, -1.36],
      [4.90, -1.62], [3.42, -1.62], [3.42, -1.36], [3.84, -1.24],
    ], 0.22, 0.035, { tz: 1.24 }),
    // Seated chamfered octagonal-corner freight crate centered at exact grip point (4.16, -0.96, 0)
    extrudePlate([
      [-0.96, -0.74], [0.96, -0.74], [1.14, -0.56], [1.14, 0.56],
      [0.96, 0.74], [-0.96, 0.74], [-1.14, 0.56], [-1.14, -0.56],
    ], 1.86, 0.05, { tx: 4.16, ty: -0.96 }),
    // Raised cargo end-frame ribs & retaining straps
    boxPart(2.44, 0.18, 2.02, 4.16, -1.56, 0),
    boxPart(2.44, 0.18, 2.02, 4.16, -0.36, 0),
    boxPart(0.22, 1.50, 2.06, 3.24, -0.96, 0),
    boxPart(0.22, 1.50, 2.06, 5.08, -0.96, 0),
  ])), kit.brass);
  // Two-tone steel wrist seam ring, joint pin caps, crosshead collar, tine pads & crate corner locks (borrowed kit.steel)
  addDetail(elbow, 'yard_fork_trim', () => mergeParts([
    latheShell([
      [0.585, -0.055], [0.69, -0.055], [0.69, 0.055], [0.585, 0.055], [0.585, -0.055],
    ], 12, { facet: true }),
    cylPart(0.32, 0.36, 0.14, 8, 0, 0.86, 0),
    cylPart(0.36, 0.32, 0.14, 8, 0, -0.86, 0),
    cylPart(0.13, 0.13, 1.12, 6, 2.25, 0.42, 0, Math.PI / 2),
    cylPart(0.13, 0.13, 1.16, 6, 3.60, 0.42, 0, Math.PI / 2),
    // Carriage crosshead cap & inner steel tine grip pads
    boxPart(0.84, 0.16, 1.24, 4.16, 0.56, 0),
    boxPart(0.56, 0.86, 0.11, 4.16, -0.96, -1.04),
    boxPart(0.56, 0.86, 0.11, 4.16, -0.96, 1.04),
    // Cargo crate center band, corner twist-lock caps & top lifting bail
    boxPart(0.20, 1.56, 2.12, 4.16, -0.96, 0),
    boxPart(0.54, 0.16, 0.86, 4.16, -0.15, 0),
  ]), kit.steel, { borrow: true });

  shoulder.name = 'Yard slewing pin';
  elbow.name = 'Yard transfer fork';
  shoulder.userData.borrowedGeometryMaterial = elbow.userData.borrowedGeometryMaterial = true;
  shoulder.position.y = 3.05;
  shoulder.scale.setScalar(shoulderScale);
  elbow.position.x = 5.45;
  shoulder.add(elbow);
  mast.add(shoulder);

  // Wrap the dark mast cylinder with a sculpted Verge port-kit pedestal housing (kit.steel + kit.brass)
  // sized directly from mast's local geometry bounding box so it never crushes pitch-black.
  const mastMesh = (mast?.isMesh && mast.geometry)
    ? mast
    : mast?.children?.find((c) => c !== shoulder && c.isMesh && c.geometry);
  let pMinY = -2.6;
  let pMaxY = 3.05 - 0.54 * shoulderScale;
  let pRad = 1.05;
  if (mastMesh?.geometry) {
    if (!mastMesh.geometry.boundingBox) mastMesh.geometry.computeBoundingBox();
    const bb = mastMesh.geometry.boundingBox;
    if (bb && Number.isFinite(bb.min.y) && Number.isFinite(bb.max.y)) {
      const mOffY = mastMesh === mast ? 0 : mastMesh.position.y;
      const mScaleY = mastMesh === mast ? 1 : Math.abs(mastMesh.scale.y || 1);
      const mScaleX = mastMesh === mast ? 1 : Math.abs(mastMesh.scale.x || 1);
      const mScaleZ = mastMesh === mast ? 1 : Math.abs(mastMesh.scale.z || 1);
      const parentScaleY = mastMesh === mast ? Math.abs(mast.scale?.y || 1) : 1;
      pMinY = bb.min.y * mScaleY + mOffY;
      const rawMaxY = bb.max.y * mScaleY + mOffY;
      const clampTop = (3.05 - 0.54 * shoulderScale) / parentScaleY;
      pMaxY = rawMaxY > clampTop && clampTop > pMinY + 0.3 ? clampTop : rawMaxY;
      const rx = Math.max(Math.abs(bb.min.x), Math.abs(bb.max.x)) * mScaleX;
      const rz = Math.max(Math.abs(bb.min.z), Math.abs(bb.max.z)) * mScaleZ;
      if (Number.isFinite(rx) && Number.isFinite(rz)) {
        pRad = Math.max(0.25, Math.max(rx, rz));
      }
    }
  }
  const pHeight = Math.max(0.5, pMaxY - pMinY);
  const pedestalSteel = new THREE.Mesh(geo('yard_pedestal_steel', () => {
    const parts = [
      // Unit-radius (r=1), unit-height (y=0..1) chamfered 12-sided flanged pedestal casing
      // Stays strictly >= 1.02 outside the mast core so zero z-fighting with dark cylinder walls
      latheShell([
        [1.02, 0.0], [1.40, 0.0], [1.40, 0.06], [1.30, 0.14],
        [1.14, 0.17], [1.14, 0.24], [1.06, 0.28], [1.06, 0.42],
        [1.02, 0.44], [1.02, 0.49], [1.08, 0.52], [1.08, 0.70],
        [1.02, 0.72], [1.02, 0.77], [1.10, 0.80], [1.16, 0.88],
        [1.26, 0.93], [1.26, 1.0], [1.02, 1.0], [1.02, 0.0],
      ], 12, { facet: true }),
    ];
    // Six radial stiffening buttresses running cleanly along the machined shaft
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      parts.push(boxPart(0.18, 0.72, 0.16, Math.cos(a) * 1.12, 0.50, Math.sin(a) * 1.12, 0, -a, 0));
    }
    return mergeParts(parts);
  }), kit.steel);
  pedestalSteel.name = 'Yard pedestal housing';
  pedestalSteel.userData.borrowedGeometryMaterial = true;
  pedestalSteel.position.y = pMinY;
  pedestalSteel.scale.set(pRad, pHeight, pRad);
  mast.add(pedestalSteel);

  const pedestalBrass = new THREE.Mesh(geo('yard_pedestal_brass', () => {
    const parts = [
      // Lower flange anchor collar, mid-height bearing ring & upper slewing-race band
      latheShell([
        [1.12, 0.08], [1.34, 0.08], [1.34, 0.13], [1.12, 0.13], [1.12, 0.08],
      ], 12, { facet: true }),
      latheShell([
        [1.03, 0.435], [1.18, 0.435], [1.18, 0.495], [1.03, 0.495], [1.03, 0.435],
      ], 12, { facet: true }),
      latheShell([
        [1.03, 0.715], [1.19, 0.715], [1.19, 0.775], [1.03, 0.775], [1.03, 0.715],
      ], 12, { facet: true }),
    ];
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      parts.push(boxPart(0.22, 0.07, 0.18, Math.cos(a) * 1.24, 0.105, Math.sin(a) * 1.24, 0, -a, 0));
    }
    return mergeParts(parts);
  }), kit.brass);
  pedestalBrass.name = 'Yard pedestal collars';
  pedestalBrass.userData.borrowedGeometryMaterial = true;
  pedestalBrass.position.y = pMinY;
  pedestalBrass.scale.set(pRad, pHeight, pRad);
  mast.add(pedestalBrass);

  const inward = new THREE.Vector3(-mount.x, 0, -mount.z)
    .applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()).invert());
  const base = Math.atan2(-inward.z, inward.x);
  const loader = { shoulder, elbow, base, moving: false };
  yardLoaders.set(root, loader);
  applyYardLoaderPose(loader, null);
}

export function releaseYardLoader(root) {
  yardLoaders.delete(root);
}

export function yardLoaderFor(root) {
  return yardLoaders.get(root);
}

export function applyYardLoaderPose(loader, pose) {
  loader.shoulder.rotation.y = loader.base + 0.93 + (pose?.yaw || 0) * 0.55;
  loader.elbow.rotation.y = -2.42 + (pose?.elbow || 0);
  loader.moving = !!pose;
}

// A working machine DEPLOYS its tool: the arm/spindle eases from stowed to working pose
// while `isWorking(live)` reads the sim's work flag true, then stows again (board 384).
// `apply(deploy, motionTime, liveEntity)` poses the parts; deploy is a smoothed 0..1.
function registerWorkMotion(entity, isWorking, apply) {
  let motionTime = 0;
  let deploy = 0;
  let lastAbsoluteTime = null;
  let initialized = false;
  return (arg1, arg2) => {
    let dt = 0.016;
    let live = null;
    if (typeof arg1 === 'number') {
      dt = Number.isFinite(arg1) ? arg1 : 0;
      live = arg2;
    } else if (arg1 && typeof arg1 === 'object') {
      live = arg1;
    } else if (typeof arg2 === 'number') {
      dt = Number.isFinite(arg2) ? arg2 : 0;
    }
    const current = (live && typeof live === 'object') ? live : (entity && typeof entity === 'object' ? entity : null);
    const working = isWorking(current);
    if (live && typeof arg2 === 'number' && Number.isFinite(arg2)) {
      // The renderer passes an absolute authored clock here, not a frame delta.
      // A newly admitted machine starts at its current state; later changes ease.
      if (!initialized) deploy = working ? 1 : 0;
      dt = lastAbsoluteTime == null ? 0 : Math.max(0, arg2 - lastAbsoluteTime);
      lastAbsoluteTime = arg2;
      motionTime = arg2;
    } else {
      lastAbsoluteTime = null;
      // Preserve the legacy (null, number) form: it uses that number as both
      // a delta and an absolute animation time.
      if (!live && typeof arg1 !== 'number' && Number.isFinite(arg2)) motionTime = arg2;
      else motionTime += Math.max(0, Math.min(1, dt));
    }
    const step = Math.max(0, Math.min(1, dt)) * 3.2;
    deploy += ((working ? 1 : 0) - deploy) * Math.min(1, step);
    initialized = true;
    apply(deploy, motionTime, current);
  };
}

// A slim articulated arm segment that can stow folded and extend while working.
function buildToolArm(parent, { pivot, stowRotX = 0.5, workRotX = -0.6, length = 16, tipScale = 5,
  tipIntensity = 2.0, armGeometry = null, tipGeometry = null, armMaterial = null } = {}) {
  const root = new THREE.Group();
  root.position.set(pivot.x || 0, pivot.y || 0, pivot.z || 0);
  if (pivot.rotY != null) root.rotation.y = pivot.rotY;
  const arm = new THREE.Mesh(armGeometry || geo('tool_arm_seg', () => {
    const s = new THREE.BoxGeometry(0.14, 0.1, 1.6);
    s.translate(0, 0, -0.8);
    return s;
  }), armMaterial || seamMat());
  arm.scale.setScalar(length / 1.6);
  const tipMat = lightMat(tipIntensity);
  const tip = new THREE.Mesh(tipGeometry || geo('tool_arm_tip', () => new THREE.OctahedronGeometry(0.16, 0)), tipMat);
  tip.position.z = -length;
  tip.scale.setScalar(tipScale);
  root.add(arm, tip);
  parent.add(root);
  return { root, tipMat, apply: (t) => { root.rotation.x = stowRotX + (workRotX - stowRotX) * t; } };
}

// A telescoping spindle that extends along -Y while working (drill/weld/read).
function buildToolSpindle(parent, { length = 18, y = 0, tipScale = 5, tipIntensity = 2.4, rodScale = 1 } = {}) {
  const rod = new THREE.Mesh(geo('tool_spindle', () => mergeParts([
    cylPart(0.085, 0.068, 0.42, 6, 0, -0.21, 0),
    cylPart(0.115, 0.115, 0.06, 6, 0, -0.42, 0),
    cylPart(0.062, 0.048, 0.42, 6, 0, -0.64, 0),
    cylPart(0.088, 0.082, 0.055, 6, 0, -0.84, 0),
    cylPart(0.046, 0.032, 0.14, 6, 0, -0.93, 0),
  ])), metalMat());
  rod.position.y = y;
  rod.scale.set(rodScale, 1, rodScale);
  const tipMat = lightMat(tipIntensity);
  const tip = new THREE.Mesh(geo('tool_spindle_tip', () => mergeParts([
    octPart(0.125, 0.9, 1.15, 0.9, 0, 0, 0),
    cylPart(0.105, 0.075, 0.07, 6, 0, 0.08, 0),
  ])), tipMat);
  tip.position.y = y;
  tip.scale.setScalar(tipScale);
  parent.add(rod, tip);
  return { tipMat, apply: (t) => {
    const len = Math.max(0.001, length * t);
    rod.scale.y = len;
    rod.visible = tip.visible = t > 0.02;
    tip.position.y = y - len;
  } };
}

// ── Machine entity bodies ────────────────────────────────────────────────────────────────

// Surveyor Prism: a slowly tumbling faceted instrument — pure procedure, no menace.
// Its scanner arm unfolds while the inspection sweep winds toward the ping (row 384).
function buildSurveyorPrism(entity = null) {
  const g = new THREE.Group();
  const geometry = getSurveyorGeometries(THREE);
  const instrumentMaterial = () => new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, roughness: 0.52, metalness: 0.55,
  });
  const body = new THREE.Mesh(geometry.body, instrumentMaterial());
  body.name = 'Surveyor_PrismBody';
  body.scale.setScalar(12);
  attachSurveyorSurface(body);
  g.add(body);
  // Tip position is visual-only; simulation scans resolve from the entity, not mesh endpoints.
  const scanArm = buildToolArm(g, { pivot: { y: 4 }, length: 6.65,
    armGeometry: geometry.arm, tipGeometry: geometry.tip, armMaterial: instrumentMaterial() });
  const arm = scanArm.root.children[0], tip = scanArm.root.children[1];
  arm.name = 'Surveyor_ScannerArm';
  tip.name = 'Surveyor_ScanOptic';
  attachSurveyorSurface(arm);
  scanArm.tipMat.emissive.setHex(0x78c7b3);
  g.name = 'SF_Machine_surveyor_prism';
  const scanPeriod = machineKindById('surveyor_prism')?.scanPeriodS || 14;
  g.userData.updateAuthoredMotion = registerWorkMotion(entity,
    (live) => {
      const machine = live?.data?.machine;
      if (typeof machine?.visualScanWinding === 'boolean') return machine.visualScanWinding;
      const sweep = machine?.sweepT;
      return typeof sweep === 'number' && sweep > scanPeriod * 0.55;
    },
    (t, time) => {
      scanArm.apply(t);
      scanArm.tipMat.emissiveIntensity = (1.2 + t * (1.2 + Math.sin(time * 9) * 0.4)) * 0.38;
      scanArm.root.rotation.y = time * 0.7;
    });
  return g;
}

// A ground annular objective around a recessed pupil. Both instruments point along
// local +Y. The black stop belongs to the existing unlit baffle draw.
function objective(radius, y) {
  return latheShell([
    [.36, -.34], [.94, -.34], [1, .18], [.91, .49], [.69, .72],
    [.44, .79], [.36, .69], [.36, -.34],
  ], 16).scale(radius, radius, radius).translate(0, y, 0);
}

// Custodian: a stepped, faceted radial maintenance shell with twin-chord articulated booms.
// While `machine.repairing` the four arms pitch down to the work face and the centre
// repair spindle telescopes out of the shell (row 384).
const CUST_SHELL = { s: 14 };
const CUST_EYE = { ty: 5.4, s: 10 };
function buildCustodian(entity = null) {
  const g = new THREE.Group();
  const shell = new THREE.Mesh(geo('cust_shell', () => {
    const parts = [
      // Faceted nacre saucer carapace with recessed equator groove and stepped dorsal deck
      latheShell([
        [0.01, -0.34], [0.42, -0.34], [0.50, -0.27], [1.14, -0.24],
        [1.46, -0.09], [1.46, -0.035], [1.34, -0.025], [1.34, 0.03],
        [1.49, 0.045], [1.44, 0.135], [1.08, 0.30], [0.98, 0.33],
        [0.86, 0.33], [0.68, 0.42], [0.36, 0.43], [0.32, 0.36],
        [0.01, 0.36],
      ], 16, { facet: true }),
      // Upper stepped chamfer ring framing the turret deck
      latheShell([
        [0.34, 0.40], [0.56, 0.40], [0.52, 0.47], [0.36, 0.47], [0.34, 0.40],
      ], 8, { facet: true }),
      // Ventral spindle exit gland collar
      latheShell([
        [0.14, -0.42], [0.36, -0.42], [0.42, -0.33], [0.14, -0.33], [0.14, -0.42],
      ], 8, { facet: true }),
    ];
    // Four flanged shoulder fairings seated right over the arm pivots, plus radial spine ribs
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const ry = -a;
      parts.push(
        boxPart(0.56, 0.24, 0.46, Math.cos(a) * 1.12, 0.02, Math.sin(a) * 1.12, 0, ry, 0),
        // Tilt radially outward along local Z before yawing by -a so all four dorsal ribs hug the bevel symmetrically.
        placePart(new THREE.BoxGeometry(0.62, 0.09, 0.14).rotateZ(-0.22), Math.cos(a) * 0.80, 0.365, Math.sin(a) * 0.80, 0, ry, 0),
      );
      // Four secondary cardinal escapement lugs tucked cleanly inside the saucer rim silhouette
      const b = (i / 4) * Math.PI * 2;
      parts.push(
        boxPart(0.20, 0.11, 0.24, Math.cos(b) * 1.24, 0.21, Math.sin(b) * 1.24, 0, -b, 0),
      );
    }
    return mergeParts(parts);
  }), metalMat());
  setPose(shell, CUST_SHELL);
  g.add(shell);

  // Recessed shadow collars, arm pivot wells, dorsal turret bezel, ventral gland liner and the
  // eye's cap: every static seam part rides the shell as one draw.
  const shellSeamMat = seamMat();
  addDetail(shell, 'cust_shell_seam', () => {
    const parts = [
      // Recessed equator shadow band seated inside the carved carapace channel
      latheShell([
        [1.33, -0.028], [1.41, -0.028], [1.41, 0.032], [1.33, 0.032], [1.33, -0.028],
      ], 16, { facet: true }),
      // Dorsal optical turret collar seating cust_eye
      latheShell([
        [0.20, 0.36], [0.33, 0.36], [0.30, 0.49], [0.22, 0.49], [0.20, 0.36],
      ], 12, { facet: true }),
      // Ventral spindle dark throat liner
      cylPart(0.15, 0.15, 0.11, 8, 0, -0.37, 0),
    ];
    // Four shoulder pivot wells wrapping the boom clevis seats
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      parts.push(cylPart(0.19, 0.22, 0.28, 8, Math.cos(a) * 0.90, -0.17, Math.sin(a) * 0.90));
    }
    parts.push(inPose(mergeParts([
      torusPart(0.205, 0.025, 6, 12, Math.PI * 2, 0, 0.05, 0, Math.PI / 2),
      cylPart(.077, .084, .12, 12, 0, .063, 0),
      ...[0, 1, 2, 3].map(i => boxPart(.095, .04, .028, .156, .12, 0).rotateY(i * Math.PI / 2)),
    ]), CUST_EYE, CUST_SHELL));
    return mergeParts(parts);
  }, shellSeamMat);

  // Restrained four-arc cold seam ticks tucked cleanly into the equator recess
  const shellLightMat = lightMat(0.65);
  addDetail(shell, 'cust_shell_light', () => mergeParts([
    torusPart(1.425, 0.011, 4, 10, Math.PI * 0.22, 0, 0.002, 0, Math.PI / 2, Math.PI * 0.04, 0),
    torusPart(1.425, 0.011, 4, 10, Math.PI * 0.22, 0, 0.002, 0, Math.PI / 2, Math.PI * 0.54, 0),
    torusPart(1.425, 0.011, 4, 10, Math.PI * 0.22, 0, 0.002, 0, Math.PI / 2, Math.PI * 1.04, 0),
    torusPart(1.425, 0.011, 4, 10, Math.PI * 0.22, 0, 0.002, 0, Math.PI / 2, Math.PI * 1.54, 0),
  ]), shellLightMat);

  // Each boom is one rigid frame: pushrod core, clevis, rails and pincers in one nacre draw.
  const arm = geo('cust_arm', () => mergeParts([
    // Pushrod core
    boxPart(0.036, 0.034, 2.4, 0, 0, -1.0),
    // Machined clevis shoulder drum and cheek flanges (pivot at origin)
    cylPart(0.22, 0.25, 0.28, 8),
    boxPart(0.11, 0.25, 0.42, -0.16, 0, -0.14),
    boxPart(0.11, 0.25, 0.42, 0.16, 0, -0.14),
    // Twin-chord articulated boom rails with stiffener cross-bulkheads (leaves clean light gap)
    boxPart(0.12, 0.085, 1.82, 0, 0.065, -1.04),
    boxPart(0.10, 0.065, 1.72, 0, -0.065, -0.98),
    boxPart(0.18, 0.19, 0.12, 0, 0, -0.62),
    boxPart(0.22, 0.20, 0.16, 0, 0, -1.12),
    boxPart(0.18, 0.17, 0.12, 0, 0, -1.52),
    // Broad wrist yoke and beveled split pincer tines cradling cust_tip at z=-2.1
    boxPart(0.54, 0.16, 0.18, 0, 0, -1.78),
    extrudePlate([[-0.06, -0.08], [0.06, -0.08], [0.04, 0.34], [-0.04, 0.40]], 0.13, 0.01, { rx: -Math.PI / 2, tx: -0.22, ty: 0, tz: -1.94 }),
    extrudePlate([[-0.06, -0.08], [0.06, -0.08], [0.04, 0.40], [-0.04, 0.34]], 0.13, 0.01, { rx: -Math.PI / 2, tx: 0.22, ty: 0, tz: -1.94 }),
  ]));
  // Identical arms use one nacre finish per machine. The first arm and first tip own
  // their materials; the other arms/tips borrow them during root teardown.
  const armMat = metalMat();
  const tipMat = lightMat(1.8);
  const arms = [];
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const m = new THREE.Mesh(arm, armMat);
    m.name = 'cust_arm';
    if (i > 0) m.userData.borrowedGeometryMaterial = true;
    m.position.set(Math.cos(a) * 12, -3, Math.sin(a) * 12);
    // Yaw around Y before local X pitch so all four arms aim radially outward
    // and deploy symmetrically downward without piercing the dome.
    m.rotation.order = 'YXZ';
    m.rotation.y = -a - Math.PI / 2;
    m.scale.setScalar(8);
    g.add(m);
    arms.push(m);
    const tip = new THREE.Mesh(geo('cust_tip', () => mergeParts([
      octPart(0.135, 1.0, 0.9, 1.25),
      cylPart(0.11, 0.09, 0.09, 6, 0, 0, 0.10, Math.PI / 2),
    ])), tipMat);
    tip.name = 'cust_tip';
    if (i > 0) tip.userData.borrowedGeometryMaterial = true;
    // Child of the arm: the tip rides the deploy pitch at the distal end of the arm.
    tip.position.set(0, 0, -2.1);
    tip.scale.setScalar(0.9);
    m.add(tip);
    // Dark seam hardware rides the same boom frame.
    addDetail(m, 'cust_arm_seam', () => mergeParts([
      cylPart(0.255, 0.255, 0.08, 8, 0, 0, 0),
      boxPart(0.245, 0.215, 0.12, 0, 0, -1.12),
      boxPart(0.06, 0.055, 1.48, 0, -0.005, -1.00),
      boxPart(0.56, 0.09, 0.20, 0, 0, -1.78),
    ]), shellSeamMat, { borrow: true });
  }
  const eyeMat = lightMat(0.55);
  const eye = new THREE.Mesh(geo('cust_eye', () => objective(.20, 0)), eyeMat);
  setPose(eye, CUST_EYE);
  g.add(eye);
  const spindle = buildToolSpindle(g, { length: 15, y: -4 });
  g.name = 'SF_Machine_custodian';

  g.userData.updateAuthoredMotion = registerWorkMotion(entity,
    (live) => Boolean(live?.data?.machine?.repairing),
    (deploy, motionTime) => {
      const pulse = Math.sin(motionTime * 6) * 0.5 + 0.5;
      const targetIntensity = 0.25 + deploy * (1.55 + pulse * 0.6);
      tipMat.emissiveIntensity = targetIntensity;
      eyeMat.emissiveIntensity = 0.55 + deploy * (1.4 + pulse * 0.5);
      shellLightMat.emissiveIntensity = 0.28 + deploy * (0.65 + pulse * 0.25);
      const armPitch = 0.25 - deploy * 0.68;
      for (let i = 0; i < arms.length; i += 1) arms[i].rotation.x = armPitch;
      spindle.apply(deploy);
      spindle.tipMat.emissiveIntensity = 0.4 + deploy * 2.0;
    });

  return g;
}

// Gate Auditor: a precision standing customs arch with buttressed pylons and recessed inner seam.
// While a hull sits inside its interrogate radius the audit bar sweeps the ring
// opening (`machine.interrogating`, written by the sim tick) (row 384).
// The ring, three pillars and the core's polar cage are one rigid stance: one nacre draw and
// one seam draw, authored in the ring's frame. Only the core light and audit bar stay apart.
const AUD_RING = { ty: 6, rx: Math.PI / 2, s: 18 };
const AUD_CORE = { ty: 6, s: 14 };
const AUD_PILLARS = [0, 1, 2].map((i) => {
  const a = (i / 3) * Math.PI * 2;
  // Local -X faces straight inward toward the gate axis.
  return { tx: Math.cos(a) * 18, ty: -10, tz: Math.sin(a) * 18, ry: -a, s: 12 };
});
function buildGateAuditor(entity = null) {
  const g = new THREE.Group();
  const frameMaterial = metalMat();
  const ring = assemblyMesh(g, 'aud_frame', () => {
    const parts = [
      // Chamfered architectural customs ring (lies in XY plane before ring.rotation.x = PI/2)
      latheShell([
        [0.91, -0.105], [1.09, -0.105], [1.14, -0.055], [1.14, 0.055],
        [1.09, 0.105], [0.91, 0.105], [0.87, 0.06], [0.87, 0.025],
        [0.91, 0.025], [0.91, -0.025], [0.87, -0.025], [0.87, -0.06],
        [0.91, -0.105],
      ], 36, { facet: true, rx: Math.PI / 2 }),
    ];
    // Three radial anchor bosses sitting directly above the pillar sockets, plus lower-slung suspension struts & hub cradle
    // Local +Z maps to world -Y after ring.rotation.x = +PI/2, leaving clear vertical space below the sweeping scanBar.
    for (let i = 0; i < 3; i += 1) {
      const a = (i / 3) * Math.PI * 2;
      parts.push(
        boxPart(0.24, 0.26, 0.29, Math.cos(a) * 1.0, Math.sin(a) * 1.0, 0, 0, 0, a),
        boxPart(0.69, 0.068, 0.056, Math.cos(a) * 0.555, Math.sin(a) * 0.555, 0.072, 0, 0, a),
        boxPart(0.14, 0.125, 0.068, Math.cos(a) * 0.85, Math.sin(a) * 0.85, 0.072, 0, 0, a),
        boxPart(0.10, 0.115, 0.068, Math.cos(a) * 0.23, Math.sin(a) * 0.23, 0.072, 0, 0, a),
      );
    }
    parts.push(latheShell([
      [0.145, -0.032], [0.215, -0.032], [0.228, 0], [0.215, 0.032],
      [0.145, 0.032], [0.138, 0], [0.145, -0.032],
    ], 12, { facet: true, rx: Math.PI / 2, tz: 0.072 }));
    // Twelve crisp escapement index ticks around the ring face
    for (let i = 0; i < 12; i += 1) {
      if (i % 4 === 0) continue;
      const a = (i / 12) * Math.PI * 2;
      parts.push(boxPart(0.05, 0.14, 0.23, Math.cos(a) * 1.0, Math.sin(a) * 1.0, 0, 0, 0, a + Math.PI / 2));
    }
    for (const pose of AUD_PILLARS) {
      parts.push(inPose(mergeParts([
        // Beveled hexagonal foot plinth flared outward (+X) for visual stance
        latheShell([
          [0.01, 0], [0.27, 0], [0.25, 0.11], [0.20, 0.17], [0.01, 0.17],
        ], 6, { facet: true, tx: 0.03 }),
        // Tapered buttressed shaft facing inward (-X) with machined shoulders
        extrudePlate([
          [-0.12, 0.15], [0.20, 0.15], [0.16, 1.18], [-0.11, 1.18],
        ], 0.24, 0.02, { tx: 0.0 }),
        // Side stiffening flange
        boxPart(0.34, 0.12, 0.30, 0.02, 0.68, 0),
        // Upper saddle bracket meeting the ring underside without piercing its top plane
        boxPart(0.38, 0.16, 0.34, 0.01, 1.24, 0),
      ]), pose, AUD_RING));
    }
    // Nacre polar caps + cage struts seat the interrogation core inside the arch
    parts.push(inPose(mergeParts([
      cylPart(0.08, 0.19, 0.09, 6, 0, 0.25, 0),
      cylPart(0.19, 0.08, 0.09, 6, 0, -0.25, 0),
      torusPart(0.23, 0.022, 6, 12, Math.PI * 2, 0, 0, 0, Math.PI / 2),
      ...[0, 1, 2].map((i) => {
        const a = (i / 3) * Math.PI * 2;
        return boxPart(0.032, 0.44, 0.045, Math.cos(a) * 0.20, 0, Math.sin(a) * 0.20, 0, -a, 0);
      }),
    ]), AUD_CORE, AUD_RING));
    return mergeParts(parts);
  }, frameMaterial, AUD_RING);
  const auditorSeamMat = seamMat();
  assemblyMesh(g, 'aud_frame_seam', () => mergeParts([
    // Dark inner interrogation bore lining inside the recessed slot
    latheShell([
      [0.872, -0.026], [0.918, -0.026], [0.918, 0.026], [0.872, 0.026], [0.872, -0.026],
    ], 36, { facet: true, rx: Math.PI / 2 }),
    // Three lower saddle collars matching pillar heads & dark spines along the suspension struts
    ...[0, 1, 2].flatMap((i) => {
      const a = (i / 3) * Math.PI * 2;
      return [
        boxPart(0.30, 0.22, 0.16, Math.cos(a) * 1.0, Math.sin(a) * 1.0, 0.10, 0, 0, a),
        boxPart(0.58, 0.032, 0.020, Math.cos(a) * 0.555, Math.sin(a) * 0.555, 0.038, 0, 0, a),
      ];
    }),
    latheShell([
      [0.218, -0.015], [0.236, -0.015], [0.236, 0.015], [0.218, 0.015], [0.218, -0.015],
    ], 12, { facet: true, rx: Math.PI / 2, tz: 0.044 }),
    // Pillar spines and saddles, and the core's dark cage band
    ...AUD_PILLARS.map((pose) => inPose(mergeParts([
      boxPart(0.06, 0.98, 0.12, -0.125, 0.66, 0),
      boxPart(0.16, 0.08, 0.28, 0.02, 0.16, 0),
      boxPart(0.30, 0.05, 0.36, 0.02, 1.15, 0),
    ]), pose, AUD_RING)),
    inPose(torusPart(0.255, 0.018, 6, 6, Math.PI * 2, 0, 0, 0, Math.PI / 2), AUD_CORE, AUD_RING),
  ]), auditorSeamMat, AUD_RING);
  const ringLightMat = lightMat(0.65);
  addDetail(ring, 'aud_ring_light', () => mergeParts([
    torusPart(0.875, 0.012, 4, 36),
    ...[0, 1, 2].map((i) => {
      const a = (i / 3) * Math.PI * 2;
      return boxPart(0.14, 0.014, 0.012, Math.cos(a) * 0.555, Math.sin(a) * 0.555, 0.026, 0, 0, a);
    }),
  ]), ringLightMat);

  const coreMat = lightMat(1.4);
  const core = new THREE.Mesh(geo('aud_core', () => octPart(0.24, 0.85, 1.18, 0.85)), coreMat);
  setPose(core, AUD_CORE);
  g.add(core);

  const scanMat = lightMat(0.0);
  // The audit bar is the last child.
  const scanBar = new THREE.Mesh(geo('aud_scanbar', () => new THREE.BoxGeometry(2, 0.04, 0.04)), scanMat);
  scanBar.position.y = 6;
  scanBar.scale.set(0.001, 10, 10);
  scanBar.visible = false;
  g.add(scanBar);
  g.name = 'SF_Machine_gate_auditor';
  g.userData.updateAuthoredMotion = registerWorkMotion(entity,
    (live) => Boolean(live?.data?.machine?.interrogating),
    (t, time) => {
      scanBar.visible = t > 0.02;
      // The bar grows to span the ring inner bore and sweeps around its centre.
      scanBar.scale.set(Math.max(0.001, 15.4 * t), 9, 9);
      scanBar.rotation.y = time * 1.9;
      scanMat.emissiveIntensity = t * (1.4 + Math.sin(time * 11) * 0.5);
      coreMat.emissiveIntensity = 1.15 + t * (1.1 + Math.sin(time * 7) * 0.3);
      ringLightMat.emissiveIntensity = 0.45 + t * 0.75;
    });
  return g;
}

// ── Phase 24 wave-B bodies (AE-232..AE-241) — same language: spare, pale, seam-lit. ──────

// Witness: a solemn double-walled observatory eye seated inside a dual-axis gimbal yoke. It does not chase.
// Nothing on it moves, so dome, iris and gimbal are one rigid body: one draw per finish, authored
// in the tilted dome's frame.
const WIT_DOME = { rx: Math.PI * 0.34, s: 16 };
const WIT_GIMBAL = { s: 16 };
function buildWitness() {
  const g = new THREE.Group();
  const shellMat = metalMat();
  const recessMat = seamMat();
  const eyeLightMat = lightMat(1.85);

  assemblyMesh(g, 'wit_shell', () => {
    const parts = [
      // Solid double-walled armored hemisphere shell opening along local +Y (no vanishing backfaces)
      latheShell([
        [0.01, -0.74], [0.22, -0.72], [0.46, -0.58], [0.68, -0.34],
        [0.76, -0.02], [0.80, 0.08], [0.76, 0.14], [0.64, 0.14],
        [0.60, 0.05], [0.56, -0.22], [0.38, -0.44], [0.01, -0.52],
      ], 20, { facet: true }),
      // Stepped octagonal aperture hood & rear armored cap
      cylPart(0.32, 0.44, 0.16, 8, 0, -0.74, 0),
    ];
    // Eight radial stiffening ribs running from the rear cap to the aperture flange
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      parts.push(
        boxPart(0.06, 0.62, 0.12, Math.cos(a) * 0.64, -0.26, Math.sin(a) * 0.64, 0, -a - Math.PI / 2, 0),
      );
    }
    // Lateral trunnion bearing bosses linking shell to the meridian gimbal
    parts.push(
      cylPart(0.14, 0.16, 0.24, 8, -0.82, 0, 0, 0, 0, Math.PI / 2),
      cylPart(0.14, 0.16, 0.24, 8, 0.82, 0, 0, 0, 0, Math.PI / 2),
    );
    // Subtle nacre seam accent collars around the gimbal's trunnion bearings
    parts.push(inPose(mergeParts([
      torusPart(1.03, 0.016, 4, 32, Math.PI * 2, 0, 0.048, 0, Math.PI / 2),
      torusPart(0.92, 0.015, 4, 32, Math.PI * 2, 0, 0, 0.042),
      cylPart(0.13, 0.13, 0.06, 8, -1.08, 0, 0, 0, 0, Math.PI / 2),
      cylPart(0.13, 0.13, 0.06, 8, 1.08, 0, 0, 0, 0, Math.PI / 2),
    ]), WIT_GIMBAL, WIT_DOME));
    return mergeParts(parts);
  }, shellMat, WIT_DOME);

  assemblyMesh(g, 'wit_recess', () => {
    const parts = [
      // Deep recessed dark optical liner & concentric shutter baffle rings
      latheShell([
        [0.54, -0.20], [0.59, -0.20], [0.62, 0.13], [0.58, 0.13], [0.54, -0.20],
      ], 18, { facet: true }),
      torusPart(0.46, 0.04, 6, 18, Math.PI * 2, 0, 0.02, 0, Math.PI / 2),
      torusPart(0.32, 0.035, 6, 16, Math.PI * 2, 0, -0.10, 0, Math.PI / 2),
      // Six notched iris shutter vanes
      ...[0, 1, 2, 3, 4, 5].map((i) => {
        const a = (i / 6) * Math.PI * 2;
        return boxPart(0.22, 0.04, 0.06, Math.cos(a) * 0.34, -0.06, Math.sin(a) * 0.34, 0, -a + 0.35, 0);
      }),
      // Iris reticle (the iris shares the dome's pose)
      torusPart(0.245, 0.022, 6, 12, Math.PI * 2, 0, -0.12, 0, Math.PI / 2),
      cylPart(.074, .08, .12, 12, 0, -.082, 0),
      boxPart(0.028, 0.02, 0.12, 0, -0.01, -0.18),
      boxPart(0.028, 0.02, 0.12, 0, -0.01, 0.18),
    ];
    // Dual-axis precision gimbal yoke with bearing trunnions, counterweights and cardinal ticks
    const gimbal = [
      // Horizontal azimuthal ring (reads strongly in top-down view)
      latheShell([
        [0.98, -0.045], [1.08, -0.045], [1.11, 0], [1.08, 0.045], [0.98, 0.045], [0.95, 0], [0.98, -0.045],
      ], 32, { facet: true }),
      // Vertical meridian cradle ring seated at the shell trunnions
      latheShell([
        [0.88, -0.04], [0.96, -0.04], [0.98, 0], [0.96, 0.04], [0.88, 0.04], [0.86, 0], [0.88, -0.04],
      ], 32, { facet: true, rx: Math.PI / 2 }),
      // Bearing trunnion housings linking horizontal & vertical rings
      cylPart(0.11, 0.11, 0.24, 8, -0.96, 0, 0, 0, 0, Math.PI / 2),
      cylPart(0.11, 0.11, 0.24, 8, 0.96, 0, 0, 0, 0, Math.PI / 2),
      // Rear counterweight block opposing the aperture
      boxPart(0.42, 0.12, 0.16, 0, 0, -1.04),
    ];
    // 12 cardinal & escapement index ticks around the azimuthal ring
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      const len = i % 3 === 0 ? 0.14 : 0.07;
      gimbal.push(boxPart(len, 0.10, 0.035, Math.cos(a) * (1.09 + len * 0.3), 0, Math.sin(a) * (1.09 + len * 0.3), 0, -a, 0));
    }
    parts.push(inPose(mergeParts(gimbal), WIT_GIMBAL, WIT_DOME));
    return mergeParts(parts);
  }, recessMat, WIT_DOME);

  // Seated iris lens core inside the dome cavity and the gimbal's cold bearing arcs
  assemblyMesh(g, 'wit_light', () => mergeParts([
    cylPart(0.20, 0.24, 0.18, 12, 0, -0.22, 0),
    objective(.19, -.14),
    inPose(mergeParts([
      torusPart(0.97, 0.009, 4, 12, Math.PI * 0.36, 0, 0, 0, Math.PI / 2, Math.PI * 0.32, 0),
      torusPart(0.97, 0.009, 4, 12, Math.PI * 0.36, 0, 0, 0, Math.PI / 2, Math.PI * 1.32, 0),
    ]), WIT_GIMBAL, WIT_DOME),
  ]), eyeLightMat, WIT_DOME);
  g.name = 'SF_Machine_witness';
  return g;
}

// Shepherd: a faceted corridor rail hull with a stepped fan of pale beveled field vanes.
// Nothing on it moves: hull and vanes are one rigid body, one draw per finish in the hull's frame.
const SHP_HULL = { s: 10 };
const SHP_VANES = [
  { tz: -10.5, sx: 7.4, sy: 10, sz: 8.6 },
  { tz: 0, sx: 10.6, sy: 10, sz: 10.2 },
  { tz: 10.5, sx: 8.4, sy: 10, sz: 8.4 },
];
function buildShepherd() {
  const g = new THREE.Group();
  const hullMat = metalMat();
  const baffleMat = seamMat();
  const edgeLightMat = lightMat(1.2);
  const hull = assemblyMesh(g, 'shp_body', () => mergeParts([
    // Tapered 8-sided chamfered corridor fuselage oriented along +Z (forward emitter nose)
    latheShell([
      [0.01, -1.78], [0.14, -1.74], [0.22, -1.50], [0.26, -0.82],
      [0.32, -0.35], [0.34, 0.45], [0.30, 1.15], [0.24, 1.48],
      [0.20, 1.62], [0.14, 1.62], [0.10, 1.48], [0.01, 1.48],
    ], 8, { facet: true, rx: Math.PI / 2 }),
    // Dorsal beveled spine keel & slender ventral keel
    extrudePlate([[-1.45, -0.02], [1.28, -0.02], [1.08, 0.24], [-1.18, 0.16]], 0.12, 0.015, { ry: -Math.PI / 2, ty: 0.26 }),
    boxPart(0.10, 0.14, 2.2, 0, -0.26, -0.1),
    // Twin forward field-projector prongs framing shp_tip at z=1.8
    extrudePlate([[1.22, -0.12], [1.82, -0.05], [1.82, 0.05], [1.22, 0.12]], 0.07, 0.01, { ry: -Math.PI / 2, tx: -0.22 }),
    extrudePlate([[1.22, -0.12], [1.82, -0.05], [1.82, 0.05], [1.22, 0.12]], 0.07, 0.01, { ry: -Math.PI / 2, tx: 0.22 }),
    // Aft stabilizer collar
    boxPart(0.62, 0.10, 0.34, 0, 0, -1.48),
    // Vane-root fairing shoulders along the mid-spine
    boxPart(0.76, 0.18, 0.44, 0, 0, -1.05),
    boxPart(0.84, 0.20, 0.50, 0, 0, 0),
    boxPart(0.76, 0.18, 0.44, 0, 0, 1.05),
    // Swept beveled airfoil corridor vanes with notched emitter wingtips
    ...SHP_VANES.map((pose) => inPose(extrudePlate([
      [-1.42, -0.22], [-1.32, 0.18], [-0.36, 0.36], [0.36, 0.36],
      [1.32, 0.18], [1.42, -0.22], [1.08, -0.14], [0.36, -0.32],
      [-0.36, -0.32], [-1.08, -0.14],
    ], 0.055, 0.014, { rx: Math.PI / 2 }), pose, SHP_HULL)),
  ]), hullMat, SHP_HULL);
  addDetail(hull, 'shp_body_seam', () => mergeParts([
    // Recessed nose collar throat & aft thruster ring
    cylPart(0.21, 0.23, 0.14, 8, 0, 0, 1.50, Math.PI / 2),
    cylPart(0.17, 0.21, 0.16, 8, 0, 0, -1.68, Math.PI / 2),
    // Dorsal seam strip bed
    boxPart(0.05, 0.04, 2.38, 0, 0.49, -0.08),
    // Dark recessed vane emitter spar channels + leading/trailing stiffening ribs
    ...SHP_VANES.map((pose) => inPose(mergeParts([
      boxPart(2.26, 0.095, 0.09, 0, 0, -0.18),
      boxPart(0.10, 0.11, 0.60, -0.82, 0, 0),
      boxPart(0.10, 0.11, 0.60, 0.82, 0, 0),
    ]), pose, SHP_HULL)),
  ]), baffleMat);
  addDetail(hull, 'shp_body_light', () => mergeParts([
    boxPart(0.028, 0.02, 2.15, 0, 0.515, -0.08),
    // Whisper-thin cold corridor-edge seam ticks at the vane wingtips
    ...SHP_VANES.map((pose) => inPose(mergeParts([
      boxPart(0.42, 0.028, 0.032, -1.16, 0.046, -0.18),
      boxPart(0.42, 0.028, 0.032, 1.16, 0.046, -0.18),
    ]), pose, SHP_HULL)),
  ]), edgeLightMat);
  const fieldTip = new THREE.Mesh(geo('shp_tip', () => mergeParts([
    octPart(0.18, 0.8, 0.72, 1.65),
    cylPart(0.12, 0.15, 0.12, 6, 0, 0, -0.16, Math.PI / 2),
  ])), lightMat(2.0));
  fieldTip.position.z = 18;
  fieldTip.scale.setScalar(10);
  g.add(fieldTip);
  g.name = 'SF_Machine_shepherd';
  return g;
}

function buildCappedHalfTorusGeometry(radius, tube, radialSegments, tubularSegments) {
  const geom = new THREE.TorusGeometry(radius, tube, radialSegments, tubularSegments, Math.PI);
  const pos = geom.getAttribute('position');
  const norm = geom.getAttribute('normal');
  const uv = geom.getAttribute('uv');
  const idx = geom.getIndex();
  const positions = Array.from(pos.array);
  const normals = Array.from(norm.array);
  const uvs = Array.from(uv.array);
  const indices = Array.from(idx.array);
  let nextVertex = pos.count;

  // Both ends of an arc=Math.PI torus sit on y=0 and face -Y outward.
  for (const end of [{ u: 0, flip: false }, { u: Math.PI, flip: true }]) {
    const centerIndex = nextVertex++;
    positions.push(radius * Math.cos(end.u), radius * Math.sin(end.u), 0);
    normals.push(0, -1, 0);
    uvs.push(0.5, 0.5);
    const ringStart = nextVertex;
    for (let j = 0; j <= radialSegments; j += 1) {
      const v = (j / radialSegments) * Math.PI * 2;
      const cosV = Math.cos(v);
      const sinV = Math.sin(v);
      positions.push((radius + tube * cosV) * Math.cos(end.u), (radius + tube * cosV) * Math.sin(end.u), tube * sinV);
      normals.push(0, -1, 0);
      uvs.push(0.5 + 0.5 * cosV, 0.5 + 0.5 * sinV);
      nextVertex += 1;
    }
    for (let j = 0; j < radialSegments; j += 1) {
      const a = ringStart + j;
      const b = ringStart + j + 1;
      if (end.flip) indices.push(centerIndex, b, a);
      else indices.push(centerIndex, a, b);
    }
  }

  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  return geom;
}

// Mason: a heavy industrial assembly cradle — ribbed half-arch gantries on a flanged cross-axle.
// While `machine.working` the weld spindle thrusts forward through the cradle and
// the gantry arms flex open (row 384).
function buildMason(entity = null) {
  const g = new THREE.Group();
  const arm = geo('msn_arm', () => {
    const parts = [
      buildCappedHalfTorusGeometry(1.0, 0.095, 6, 24),
      // Heavy trunnion bearing drums locking both arch ends to the cross-axle
      cylPart(0.16, 0.16, 0.24, 8, -1.0, 0, 0, 0, 0, Math.PI / 2),
      cylPart(0.16, 0.16, 0.24, 8, 1.0, 0, 0, 0, 0, Math.PI / 2),
      // Top apex crane boss
      boxPart(0.28, 0.16, 0.22, 0, 1.08, 0),
    ];
    // Five radial stiffening gusset ribs around the outer arch spine
    for (let i = 1; i <= 5; i += 1) {
      const u = (i / 6) * Math.PI;
      parts.push(boxPart(0.13, 0.14, 0.21, Math.cos(u) * 1.07, Math.sin(u) * 1.07, 0, 0, 0, u - Math.PI / 2));
    }
    return mergeParts(parts);
  });
  const gantry = [];
  const gantryMaterial = metalMat();
  const hubMat = seamMat();
  const archLightMat = lightMat(0.55);
  for (let i = 0; i < 2; i += 1) {
    const a = new THREE.Mesh(arm, gantryMaterial);
    if (i > 0) a.userData.borrowedGeometryMaterial = true;
    a.scale.setScalar(14);
    a.rotation.z = i === 0 ? 0 : Math.PI;
    a.position.x = i === 0 ? -2 : 2;
    addDetail(a, 'msn_arm_seam', () => mergeParts([
      torusPart(0.91, 0.025, 4, 24, Math.PI),
      cylPart(0.175, 0.175, 0.08, 8, -1.0, 0, 0, 0, 0, Math.PI / 2),
      cylPart(0.175, 0.175, 0.08, 8, 1.0, 0, 0, 0, 0, Math.PI / 2),
    ]), hubMat, { borrow: i > 0 });
    addDetail(a, 'msn_arm_light', () => torusPart(0.895, 0.011, 4, 10, Math.PI * 0.26, 0, 0, 0, 0, 0, Math.PI * 0.37), archLightMat, { borrow: i > 0 });
    g.add(a);
    gantry.push(a);
  }
  const axle = new THREE.Mesh(geo('msn_axle', () => mergeParts([
    cylPart(0.055, 0.055, 2.38, 8, 0, 0, 0, 0, 0, Math.PI / 2),
    cylPart(0.095, 0.095, 0.10, 8, -0.96, 0, 0, 0, 0, Math.PI / 2),
    cylPart(0.095, 0.095, 0.10, 8, 0.96, 0, 0, 0, 0, Math.PI / 2),
    cylPart(0.105, 0.105, 0.08, 8, -0.22, 0, 0, 0, 0, Math.PI / 2),
    cylPart(0.105, 0.105, 0.08, 8, 0.22, 0, 0, 0, 0, Math.PI / 2),
    cylPart(0.085, 0.065, 0.08, 8, -1.20, 0, 0, 0, 0, Math.PI / 2),
    cylPart(0.065, 0.085, 0.08, 8, 1.20, 0, 0, 0, 0, Math.PI / 2),
  ])), gantryMaterial);
  axle.name = 'msn_axle';
  axle.userData.borrowedGeometryMaterial = true;
  axle.scale.setScalar(14);
  g.add(axle);

  const hub = new THREE.Mesh(geo('msn_hub', () => mergeParts([
    boxPart(0.28, 0.19, 0.20),
    boxPart(0.36, 0.06, 0.26, 0, 0.10, 0),
    boxPart(0.36, 0.06, 0.26, 0, -0.10, 0),
    cylPart(0.09, 0.11, 0.12, 6, 0, 0, -0.13, Math.PI / 2),
  ])), hubMat);
  hub.name = 'msn_hub';
  hub.userData.borrowedGeometryMaterial = true;
  hub.scale.setScalar(14);
  g.add(hub);

  const boom = new THREE.Mesh(geo('msn_boom', () => mergeParts([
    boxPart(0.09, 0.08, 1.0, 0, 0, -0.5),
    boxPart(0.14, 0.11, 0.08, 0, 0, -0.88),
  ])), hubMat);
  boom.name = 'msn_boom';
  boom.userData.borrowedGeometryMaterial = true;
  boom.scale.set(14, 14, 0.001);
  boom.visible = false;
  g.add(boom);

  const weldMat = lightMat(2.8);
  const weld = new THREE.Mesh(geo('msn_weld', () => mergeParts([
    octPart(0.115, 0.95, 0.95, 1.25),
    cylPart(0.09, 0.11, 0.09, 6, 0, 0, 0.08, Math.PI / 2),
  ])), weldMat);
  weld.name = 'msn_weld';
  weld.scale.setScalar(14);
  addDetail(weld, 'msn_weld_shroud', () => mergeParts([
    cylPart(0.13, 0.16, 0.10, 6, 0, 0, 0.08, Math.PI / 2),
    boxPart(0.04, 0.14, 0.18, -0.11, 0, -0.02),
    boxPart(0.04, 0.14, 0.18, 0.11, 0, -0.02),
  ]), hubMat, { borrow: true });
  g.add(weld);
  const spindle = buildToolSpindle(g, { length: 20, y: 0, tipScale: 6, rodScale: 8 });
  g.name = 'SF_Machine_mason';

  g.userData.updateAuthoredMotion = registerWorkMotion(entity,
    (live) => Boolean(live?.data?.machine?.working),
    (deploy, motionTime) => {
      const targetIntensity = 0.25 + deploy * (2.55 + (Math.sin(motionTime * 8) * 0.5 + 0.5) * 0.8);
      weldMat.emissiveIntensity = targetIntensity;
      if (weld.material) weld.material.emissiveIntensity = targetIntensity;
      archLightMat.emissiveIntensity = 0.3 + deploy * 0.85;
      // Hinge both half-arches on the X cross-axle so they flex open symmetrically without self-intersecting.
      gantry[0].rotation.x = deploy * 0.32;
      gantry[1].rotation.x = -deploy * 0.32;
      spindle.apply(deploy);
      spindle.tipMat.emissiveIntensity = 0.4 + deploy * 2.4;
      boom.visible = deploy > 0.02;
      boom.scale.z = Math.max(0.001, 14 * deploy);
      weld.position.z = deploy * -14;
    });

  return g;
}

// Executor: the revocation enforcer — a pale-nacre chiseled dart with dark shadow recesses and a strut-mounted cold ring aft.
// While `machine.awakened` the purge lance levels out from beneath the nose (row 384).
// Dart, aft halo and eye hold still: their nacre and recess parts are one draw each in the dart's frame.
const EXE_DART = { s: 9 };
const EXE_AFT = { tz: -12, s: 9 };
const EXE_EYE = { ty: 2.75, tz: 8.6, s: 9 };
function buildExecutor(entity = null) {
  const g = new THREE.Group();
  const hullMat = metalMat();
  const recessMat = seamMat();
  const hullLightMat = lightMat(1.05);
  const dart = assemblyMesh(g, 'exe_body', () => mergeParts([
    // Nose-heavy faceted 4-sided revocation hull pointing along +Z with stepped collar waist
    latheShell([
      [0.01, -1.42], [0.22, -1.36], [0.36, -1.05], [0.44, -0.68],
      [0.39, -0.62], [0.39, -0.48], [0.47, -0.40], [0.46, 0.48],
      [0.39, 0.56], [0.41, 0.66], [0.31, 1.15], [0.06, 1.56], [0.01, 1.56],
    ], 4, { facet: true, rx: Math.PI / 2, rz: Math.PI / 4 }),
    // Swept armored dorsal keel blade & twin symmetric delta flank strakes
    extrudePlate([[-1.12, -0.06], [0.42, -0.06], [0.16, 0.30], [-0.95, 0.16]], 0.085, 0.015, { ry: -Math.PI / 2, tx: 0, ty: 0.24 }),
    extrudePlate([[-0.22, 0.18], [-0.22, -0.92], [-0.88, -0.78], [-0.52, -0.10]], 0.07, 0.014, { rx: Math.PI / 2, tx: 0, ty: 0, tz: 0 }),
    extrudePlate([[0.22, 0.18], [0.52, -0.10], [0.88, -0.78], [0.22, -0.92]], 0.07, 0.014, { rx: Math.PI / 2, tx: 0, ty: 0, tz: 0 }),
    // Forward purge cheek jaws framing the targeting eye & pivot
    boxPart(0.14, 0.24, 0.72, -0.24, -0.08, 0.92),
    boxPart(0.14, 0.24, 0.72, 0.24, -0.08, 0.92),
    // Stepped pale-nacre aft thrust collar bezel
    latheShell([
      [0.28, -1.42], [0.38, -1.42], [0.41, -1.32], [0.38, -1.16], [0.28, -1.16], [0.28, -1.42],
    ], 8, { facet: true, rx: Math.PI / 2 }),
    // Four radial pale-nacre pylons physically anchoring the aft revocation ring to the fuselage
    boxPart(0.09, 0.38, 0.17, 0, 0.36, -1.32),
    boxPart(0.09, 0.38, 0.17, 0, -0.36, -1.32),
    boxPart(0.38, 0.09, 0.17, -0.36, 0, -1.32),
    boxPart(0.38, 0.09, 0.17, 0.36, 0, -1.32),
    // Pale-nacre armored revocation collar shroud & cardinal bosses keep the halo crisp against space
    inPose(mergeParts([
      latheShell([
        [0.585, -0.075], [0.665, -0.075], [0.70, -0.025], [0.70, 0.025],
        [0.665, 0.075], [0.585, 0.075], [0.585, -0.075],
      ], 24, { facet: true, rx: Math.PI / 2 }),
      ...[0, 1, 2, 3].map((i) => {
        const a = (i / 4) * Math.PI * 2;
        return boxPart(0.16, 0.10, 0.21, Math.cos(a) * 0.65, Math.sin(a) * 0.65, 0, 0, 0, a);
      }),
    ]), EXE_AFT, EXE_DART),
  ]), hullMat, EXE_DART);
  // Dark shadow recesses, stepped collar slots, flank vent grooves, pivot well, halo groove and eye visor
  addDetail(dart, 'exe_body_recess', () => mergeParts([
    // Stepped mid-aft and forward collar shadow bands seated in the carved waist grooves
    latheShell([
      [0.37, -0.63], [0.43, -0.63], [0.43, -0.47], [0.37, -0.47], [0.37, -0.63],
    ], 4, { facet: true, rx: Math.PI / 2, rz: Math.PI / 4 }),
    latheShell([
      [0.37, 0.55], [0.41, 0.55], [0.41, 0.65], [0.37, 0.65], [0.37, 0.55],
    ], 4, { facet: true, rx: Math.PI / 2, rz: Math.PI / 4 }),
    // Recessed flank strake seam slots & dorsal keel groove
    boxPart(0.055, 0.085, 0.92, -0.34, 0.02, -0.32),
    boxPart(0.055, 0.085, 0.92, 0.34, 0.02, -0.32),
    boxPart(0.05, 0.045, 1.18, 0, 0.45, -0.32),
    // Forward purge pivot well & inner cheek jaw liners
    boxPart(0.32, 0.16, 0.34, 0, -0.10, 0.88),
    cylPart(0.24, 0.28, 0.12, 8, 0, 0, -1.38, Math.PI / 2),
    // Thin dark shadow liner tucked strictly inside the revocation halo groove
    inPose(latheShell([
      [0.562, -0.056], [0.590, -0.056], [0.590, 0.056], [0.562, 0.056], [0.562, -0.056],
    ], 24, { facet: true, rx: Math.PI / 2 }), EXE_AFT, EXE_DART),
    // Targeting eye visor
    inPose(mergeParts([
      boxPart(0.40, 0.07, 0.20, 0, -0.065, -0.02),
      boxPart(0.055, 0.14, 0.18, -0.175, -0.005, -0.02),
      boxPart(0.055, 0.14, 0.18, 0.175, -0.005, -0.02),
      boxPart(0.38, 0.045, 0.08, 0, 0.075, -0.09),
    ]), EXE_EYE, EXE_DART),
  ]), recessMat);
  // Restrained cold seam accent along the dorsal keel ridge
  addDetail(dart, 'exe_hull_light', () => mergeParts([
    boxPart(0.024, 0.024, 0.96, 0, 0.49, -0.30),
    boxPart(0.028, 0.022, 0.54, -0.365, 0.02, -0.32),
    boxPart(0.028, 0.022, 0.54, 0.365, 0.02, -0.32),
  ]), hullLightMat);

  const aftLightMat = lightMat(1.2);
  const aft = new THREE.Mesh(geo('exe_aft', () => latheShell([
    [0.50, -0.045], [0.58, -0.045], [0.58, 0.045], [0.50, 0.045], [0.50, -0.045],
  ], 24, { facet: true, rx: Math.PI / 2 })), aftLightMat);
  setPose(aft, EXE_AFT);
  g.add(aft);

  const eye = new THREE.Mesh(geo('exe_eye', () => octPart(0.125, 1.35, 0.65, 1.0)), lightMat(2.2));
  setPose(eye, EXE_EYE);
  g.add(eye);

  const purge = buildToolArm(g, {
    pivot: { y: -3.85, z: 6.0, rotY: Math.PI }, stowRotX: Math.PI, workRotX: 0, length: 15, tipScale: 4.5, tipIntensity: 2.6,
    armGeometry: geo('exe_purge_arm', () => mergeParts([
      boxPart(0.095, 0.14, 1.6, 0, 0, -0.8),
      boxPart(0.20, 0.055, 1.25, 0, 0.05, -0.86),
      cylPart(0.15, 0.15, 0.18, 8, 0, 0, 0, 0, 0, Math.PI / 2),
      cylPart(0.12, 0.12, 0.10, 6, 0, 0, -1.52, Math.PI / 2),
    ])),
    tipGeometry: geo('exe_purge_tip', () => mergeParts([
      octPart(0.15, 0.75, 0.85, 1.7),
      cylPart(0.10, 0.13, 0.10, 6, 0, 0, 0.16, Math.PI / 2),
    ])),
    armMaterial: hullMat,
  });
  purge.apply(0);
  purge.root.children[0].userData.borrowedGeometryMaterial = true;
  addDetail(purge.root.children[0], 'exe_purge_seam', () => mergeParts([
    cylPart(0.16, 0.16, 0.06, 8, 0, 0, 0, 0, 0, Math.PI / 2),
    boxPart(0.05, 0.15, 1.12, 0, -0.01, -0.86),
  ]), recessMat, { borrow: true });
  g.name = 'SF_Machine_executor';
  g.userData.updateAuthoredMotion = registerWorkMotion(entity,
    (live) => Boolean(live?.data?.machine?.awakened),
    (t, time) => {
      purge.apply(t);
      purge.tipMat.emissiveIntensity = 0.4 + t * (2.4 + Math.sin(time * 14) * 0.6);
      aftLightMat.emissiveIntensity = 0.9 + t * 0.85;
      hullLightMat.emissiveIntensity = 0.55 + t * 0.65;
    });
  return g;
}

// Courier: a sleek faceted mail shuttle sliver with twin recessed protocol-token bays.
function buildCourier() {
  const g = new THREE.Group();
  const hullMat = metalMat();
  const recessMat = seamMat();
  const bayLightMat = lightMat(1.2);
  const body = new THREE.Mesh(geo('cou_body', () => mergeParts([
    // Chiseled shuttle fuselage elongated along Z with forward nose & wide aft shoulders
    latheShell([
      [0.01, -1.60], [0.22, -1.48], [0.46, -0.85], [0.56, -0.15],
      [0.42, 0.65], [0.20, 1.32], [0.02, 1.72], [0.01, 1.72],
    ], 6, { facet: true, rx: Math.PI / 2 }),
    // Dorsal spine keel & twin symmetric swept aft stabilizer winglets
    extrudePlate([[-1.28, -0.02], [1.05, -0.02], [0.45, 0.24], [-1.05, 0.22]], 0.10, 0.014, { ry: -Math.PI / 2, ty: 0.22 }),
    extrudePlate([[-0.30, -0.68], [-0.22, -1.24], [-0.84, -1.36], [-0.72, -1.04]], 0.05, 0.01, { rx: Math.PI / 2 }),
    extrudePlate([[0.30, -0.68], [0.72, -1.04], [0.84, -1.36], [0.22, -1.24]], 0.05, 0.01, { rx: Math.PI / 2 }),
    // Flank mail-bay retaining rails
    boxPart(0.10, 0.16, 1.05, -0.50, 0, -0.25),
    boxPart(0.10, 0.16, 1.05, 0.50, 0, -0.25),
    // Aft nozzle bell flaring open around the wake: a blunt, wide stern that cannot read as a nose
    cylPart(0.27, 0.39, 0.24, 6, 0, 0, -1.53, Math.PI / 2),
  ])), hullMat);
  body.scale.setScalar(10);
  addDetail(body, 'cou_bay_seam', () => mergeParts([
    // Recessed protocol-token cradle liners on both flanks + locking strap bars
    boxPart(0.08, 0.20, 0.88, -0.46, 0, -0.25),
    boxPart(0.08, 0.20, 0.88, 0.46, 0, -0.25),
    boxPart(0.14, 0.24, 0.08, -0.48, 0, -0.25),
    boxPart(0.14, 0.24, 0.08, 0.48, 0, -0.25),
    // Nose transponder collar & dark aft nozzle throat ringing the exhaust glow
    cylPart(0.14, 0.19, 0.10, 6, 0, 0, 1.38, Math.PI / 2),
    cylPart(0.25, 0.31, 0.08, 6, 0, 0, -1.63, Math.PI / 2),
  ]), recessMat);
  addDetail(body, 'cou_bay_light', () => mergeParts([
    boxPart(0.025, 0.06, 0.72, -0.515, 0.02, -0.25),
    boxPart(0.025, 0.06, 0.72, 0.515, 0.02, -0.25),
  ]), bayLightMat);
  g.add(body);

  // Exhaust: a glowing nozzle face plus a short blunt plume column (flat end, no point), so the only
  // sharp tip on the courier is its nose. Local -Y is aft after rotation.x = +PI/2.
  const wake = new THREE.Mesh(geo('cou_wake', () => mergeParts([
    cylPart(0.20, 0.12, 0.40, 6, 0, -0.27, 0),
    cylPart(0.24, 0.21, 0.12, 6, 0, -0.02, 0),
  ])), lightMat(1.55));
  wake.rotation.x = Math.PI / 2;
  wake.position.z = -16.2;
  wake.scale.setScalar(10);
  g.add(wake);
  g.name = 'SF_Machine_courier';
  return g;
}

// Conservator: a low squat armored containment canister with a solid fluted intake skirt.
// Canister, skirt and beacon hold still: one draw per finish, each at the canister's frame.
const CON_CAN = { s: 16 };
const CON_SKIRT = { ty: -10, s: 16 };
const CON_LAMP = { ty: 10.6, s: 16 };
function buildConservator() {
  const g = new THREE.Group();
  const canMat = metalMat();
  const skirtMat = seamMat();
  const lampMat = lightMat(1.4);
  assemblyMesh(g, 'con_body', () => {
    const parts = [
      // Ribbed octagonal containment drum with heavy top press-collar (max.x <= 0.90, width > 1.5)
      latheShell([
        [0.01, -0.45], [0.64, -0.45], [0.66, -0.34], [0.58, -0.28],
        [0.58, 0.24], [0.76, 0.34], [0.78, 0.52], [0.72, 0.57],
        [0.36, 0.59], [0.24, 0.64], [0.01, 0.64],
      ], 8, { facet: true }),
      // Four radial buttressed clamp lugs locking the sample chamber (max x = 0.89 < 0.95)
      boxPart(0.22, 0.98, 0.46, -0.78, 0.04, 0),
      boxPart(0.22, 0.98, 0.46, 0.78, 0.04, 0),
      boxPart(0.46, 0.98, 0.22, 0, 0.04, -0.78),
      boxPart(0.46, 0.98, 0.22, 0, 0.04, 0.78),
      // Pale skirt trim collar
      inPose(latheShell([
        [0.52, -0.27], [0.66, -0.27], [0.67, -0.22], [0.52, -0.22], [0.52, -0.27],
      ], 10, { facet: true }), CON_SKIRT, CON_CAN),
    ];
    return mergeParts(parts);
  }, canMat, CON_CAN);
  assemblyMesh(g, 'con_body_seam', () => {
    const skirt = [
      // Solid double-walled fluted vacuum intake skirt (no vanishing single-sided backface)
      latheShell([
        [0.54, -0.25], [0.64, -0.25], [0.92, 0.22], [0.92, 0.28],
        [0.82, 0.28], [0.56, -0.18], [0.54, -0.25],
      ], 10, { facet: true }),
    ];
    for (let i = 0; i < 10; i += 1) {
      const a = (i / 10) * Math.PI * 2;
      skirt.push(boxPart(0.06, 0.50, 0.14, Math.cos(a) * 0.78, 0.02, Math.sin(a) * 0.78, 0, -a - Math.PI / 2, 0.48));
    }
    return mergeParts([
      // Recessed sample-bay waist groove, top press-collar lock seam & lamp socket
      latheShell([
        [0.57, -0.06], [0.62, -0.06], [0.62, 0.06], [0.57, 0.06], [0.57, -0.06],
      ], 8, { facet: true }),
      latheShell([
        [0.72, 0.40], [0.80, 0.40], [0.80, 0.46], [0.72, 0.46], [0.72, 0.40],
      ], 8, { facet: true }),
      cylPart(0.20, 0.24, 0.09, 8, 0, 0.62, 0),
      inPose(mergeParts(skirt), CON_SKIRT, CON_CAN),
      // Beacon cage
      inPose(mergeParts([
        cylPart(0.145, 0.145, 0.035, 8, 0, 0.14, 0),
        ...[0, 1, 2, 3].map((i) => {
          const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
          return boxPart(0.026, 0.20, 0.026, Math.cos(a) * 0.135, 0.04, Math.sin(a) * 0.135, 0, -a, 0);
        }),
      ]), CON_LAMP, CON_CAN),
    ]);
  }, skirtMat, CON_CAN);
  // Four restrained cold locked-seal ticks around the top press collar, and the caged status
  // beacon optic seated cleanly atop it
  assemblyMesh(g, 'con_body_light', () => mergeParts([
    torusPart(0.805, 0.011, 4, 8, Math.PI * 0.22, 0, 0.43, 0, Math.PI / 2, Math.PI * 0.14, 0),
    torusPart(0.805, 0.011, 4, 8, Math.PI * 0.22, 0, 0.43, 0, Math.PI / 2, Math.PI * 0.64, 0),
    torusPart(0.805, 0.011, 4, 8, Math.PI * 0.22, 0, 0.43, 0, Math.PI / 2, Math.PI * 1.14, 0),
    torusPart(0.805, 0.011, 4, 8, Math.PI * 0.22, 0, 0.43, 0, Math.PI / 2, Math.PI * 1.64, 0),
    inPose(mergeParts([
      cylPart(0.11, 0.13, 0.16, 8),
      octPart(0.11, 0.9, 0.85, 0.9, 0, 0.08, 0),
    ]), CON_LAMP, CON_CAN),
  ]), lampMat, CON_CAN);

  g.name = 'SF_Machine_conservator';
  return g;
}

// Measure: a fixed precision vernier instrument — a double-ended plumb needle suspended between graduated rings.
// Nothing on it moves: both rings, the needle and its frame are one draw per finish in the needle's frame.
const MEA_NEEDLE = { s: 12 };
const MEA_RAILS = [{ tz: -8, s: 12 }, { tz: 8, s: 12 }];
function buildMeasure() {
  const g = new THREE.Group();
  const railMaterial = metalMat();
  const recessMat = seamMat();
  const needleLightMat = lightMat(1.8);
  const rail = () => {
    const parts = [
      // Chamfered architectural vernier ring (lies in XY plane)
      latheShell([
        [0.84, -0.055], [0.96, -0.055], [0.99, -0.02], [0.99, 0.02],
        [0.96, 0.055], [0.84, 0.055], [0.82, 0.02], [0.82, -0.02], [0.84, -0.055],
      ], 32, { facet: true, rx: Math.PI / 2 }),
      // Lateral suspension saddles and dorsal/ventral cross-brace bosses
      boxPart(0.16, 0.18, 0.16, -0.96, 0, 0),
      boxPart(0.16, 0.18, 0.16, 0.96, 0, 0),
      boxPart(0.14, 0.16, 0.14, 0, 0.94, 0),
      boxPart(0.14, 0.16, 0.14, 0, -0.94, 0),
    ];
    // Twelve radial escapement tick blocks around the ring circumference
    for (let i = 0; i < 12; i += 1) {
      if (i % 3 === 0) continue;
      const a = (i / 12) * Math.PI * 2;
      parts.push(boxPart(0.09, 0.04, 0.13, Math.cos(a) * 0.95, Math.sin(a) * 0.95, 0, 0, 0, a));
    }
    return mergeParts(parts);
  };
  assemblyMesh(g, 'mea_body', () => mergeParts([
    ...MEA_RAILS.map((pose) => inPose(rail(), pose, MEA_NEEDLE)),
    // Central gimbal collar + twin slender tie-rods linking the two vernier rings physically
    cylPart(0.14, 0.14, 0.16, 8, 0, 0, 0, Math.PI / 2),
    boxPart(0.04, 0.04, 1.34, 0, 0.88, 0),
    boxPart(0.04, 0.04, 1.34, 0, -0.88, 0),
    boxPart(0.04, 1.76, 0.04, 0, 0, -0.66),
    boxPart(0.04, 1.76, 0.04, 0, 0, 0.66),
    cylPart(0.075, 0.075, 0.12, 8, 0, 0, -0.66, Math.PI / 2),
    cylPart(0.075, 0.075, 0.12, 8, 0, 0, 0.66, Math.PI / 2),
  ]), railMaterial, MEA_NEEDLE);
  assemblyMesh(g, 'mea_body_seam', () => mergeParts(MEA_RAILS.map((pose) => inPose(latheShell([
    [0.818, -0.022], [0.845, -0.022], [0.845, 0.022], [0.818, 0.022], [0.818, -0.022],
  ], 32, { facet: true, rx: Math.PI / 2 }), pose, MEA_NEEDLE))), recessMat, MEA_NEEDLE);
  assemblyMesh(g, 'mea_body_light', () => mergeParts([
    // Tapered double-ended precision plumb needle spanning both ring planes
    cylPart(0.015, 0.055, 0.96, 6, 0, 0, 0.48, Math.PI / 2),
    cylPart(0.055, 0.015, 0.96, 6, 0, 0, -0.48, Math.PI / 2),
    octPart(0.095, 1.0, 1.0, 1.3),
    // Cold index arcs on both rings
    ...MEA_RAILS.map((pose) => inPose(mergeParts([
      torusPart(0.816, 0.009, 4, 12, Math.PI * 0.35, 0, 0, 0, 0, 0, Math.PI * 0.32),
      torusPart(0.816, 0.009, 4, 12, Math.PI * 0.35, 0, 0, 0, 0, 0, Math.PI * 1.32),
    ]), pose, MEA_NEEDLE)),
  ]), needleLightMat, MEA_NEEDLE);
  g.name = 'SF_Machine_measure';
  return g;
}

// Boundary Walker: a razor-keeled asymmetric patrol wedge bolted to an offset fence-emitter rail.
const BW_WEDGE = { s: 10 };
const BW_EDGE = { tx: 4, s: 10 };
function buildBoundaryWalker() {
  const g = new THREE.Group();
  const hullMat = metalMat();
  const recessMat = seamMat();
  const wedge = new THREE.Mesh(geo('bw_wedge', () => mergeParts([
    // Sleek faceted asymmetric blade hull oriented along +Z (narrow prow forward)
    latheShell([
      [0.01, -1.42], [0.46, -1.36], [0.54, -0.75], [0.40, 0.35],
      [0.18, 1.25], [0.06, 1.48], [0.01, 1.48],
    ], 4, { facet: true, rx: Math.PI / 2, rz: Math.PI / 4 }),
    // Tall swept dorsal sensor fin & narrow ventral rudder
    extrudePlate([[-1.24, -0.02], [0.75, -0.02], [-0.45, 0.56], [-1.18, 0.44]], 0.07, 0.012, { ry: -Math.PI / 2, ty: 0.14 }),
    extrudePlate([[-1.18, -0.02], [0.22, -0.02], [-0.85, 0.30], [-1.14, 0.24]], 0.06, 0.01, { rx: Math.PI, ry: -Math.PI / 2, ty: -0.14 }),
    // Three raised bridge ribs physically bolting the offset fence rail at x = +0.4 without burying its outer face
    boxPart(0.25, 0.13, 0.16, 0.27, 0.025, -0.92),
    boxPart(0.29, 0.13, 0.16, 0.25, 0.025, 0),
    boxPart(0.35, 0.12, 0.14, 0.22, 0.02, 0.92),
    // Flanged top gusset plates catching overhead light from the beveled hull straight out to the rail clamps
    boxPart(0.24, 0.035, 0.19, 0.275, 0.075, -0.92),
    boxPart(0.28, 0.035, 0.19, 0.255, 0.075, 0),
    boxPart(0.34, 0.035, 0.17, 0.225, 0.07, 0.92),
  ])), hullMat);
  setPose(wedge, BW_WEDGE);
  // Hull seams and the fence rail's dark clamp shroud ride the wedge as one draw
  addDetail(wedge, 'bw_body_seam', () => mergeParts([
    boxPart(0.085, 0.12, 1.55, 0, 0.24, -0.25),
    boxPart(0.09, 0.15, 0.18, 0.39, 0.025, -0.92),
    boxPart(0.09, 0.15, 0.18, 0.39, 0.025, 0),
    boxPart(0.09, 0.14, 0.16, 0.39, 0.02, 0.92),
    cylPart(0.24, 0.28, 0.10, 4, 0, 0, -1.40, Math.PI / 2, Math.PI / 4),
    inPose(mergeParts([
      boxPart(0.07, 0.09, 0.32, 0, 0, -0.92),
      boxPart(0.07, 0.09, 0.32, 0, 0, 0),
      boxPart(0.07, 0.09, 0.32, 0, 0, 0.92),
      boxPart(0.06, 0.03, 2.40, -0.025, 0.04, 0),
    ]), BW_EDGE, BW_WEDGE),
  ]), recessMat);
  g.add(wedge);

  const edge = new THREE.Mesh(geo('bw_edge', () => mergeParts([
    boxPart(0.045, 0.045, 2.58),
    boxPart(0.025, 0.12, 0.22, 0, 0, -0.92),
    boxPart(0.025, 0.12, 0.22, 0, 0, 0),
    boxPart(0.025, 0.12, 0.22, 0, 0, 0.92),
  ])), lightMat(1.6));
  setPose(edge, BW_EDGE);
  g.add(edge);
  g.name = 'SF_Machine_boundary_walker';
  return g;
}

// Appeals Clerk: a standing architectural lectern-drone with recessed docket drawers and a framed glass slat.
const AC_DESK = { s: 12 };
const AC_SLAT = { ty: 6, tz: 7, rx: -0.5, s: 12 };
function buildAppealsClerk() {
  const g = new THREE.Group();
  const deskMat = metalMat();
  const trimMat = seamMat();
  const desk = new THREE.Mesh(geo('ac_desk', () => mergeParts([
    // Stepped hexagonal plinth base, tapered column, drawer waist & flared angled desk hood with recessed top rim
    latheShell([
      [0.01, -0.72], [0.68, -0.72], [0.64, -0.58], [0.54, -0.52],
      [0.48, -0.10], [0.43, -0.04], [0.43, 0.04], [0.48, 0.09],
      [0.42, 0.48], [0.52, 0.56], [0.52, 0.69], [0.46, 0.72],
      [0.36, 0.72], [0.34, 0.66], [0.01, 0.66],
    ], 6, { facet: true }),
    // Twin side winglet dividers framing the angled glass reading slate
    boxPart(0.09, 0.52, 0.34, -0.34, 0.48, 0.34, -0.45),
    boxPart(0.09, 0.52, 0.34, 0.34, 0.48, 0.34, -0.45),
    // Angled lectern shelf backing ac_slat
    boxPart(0.68, 0.08, 0.32, 0, 0.14, 0.42, -0.5),
  ])), deskMat);
  setPose(desk, AC_DESK);
  addDetail(desk, 'ac_body_trim', () => mergeParts([
    // Recessed document-drawer waist seam & plinth shadow reveal
    latheShell([
      [0.428, -0.042], [0.485, -0.042], [0.485, 0.042], [0.428, 0.042], [0.428, -0.042],
    ], 6, { facet: true }),
    latheShell([
      [0.54, -0.56], [0.61, -0.56], [0.61, -0.51], [0.54, -0.51], [0.54, -0.56],
    ], 6, { facet: true }),
    // Matte chamfered inset plate seated in the top coping well to kill specular whiteout
    latheShell([
      [0.01, 0.665], [0.35, 0.665], [0.33, 0.698], [0.22, 0.698],
      [0.20, 0.682], [0.01, 0.682],
    ], 6, { facet: true }),
    boxPart(0.46, 0.032, 0.04, 0, 0.696, 0),
    boxPart(0.04, 0.032, 0.46, 0, 0.696, 0),
    // Twin filing-slot recesses along the sides
    boxPart(0.04, 0.05, 0.36, -0.44, 0.24, 0),
    boxPart(0.04, 0.05, 0.36, 0.44, 0.24, 0),
    // Angled cradle bracket uniting desk hood and slate back
    boxPart(0.54, 0.72, 0.07, 0, 0.50, 0.53, -0.5),
    // Dark beveled lectern bezel, header bar, and ruled docket line dividers on the slate
    inPose(mergeParts([
      boxPart(0.54, 0.07, 0.06, 0, 0.34, 0.01),
      boxPart(0.54, 0.07, 0.06, 0, -0.34, 0.01),
      boxPart(0.06, 0.72, 0.06, -0.25, 0, 0.01),
      boxPart(0.06, 0.72, 0.06, 0.25, 0, 0.01),
      // Subtle ruled docket lines across the glowing glass face
      boxPart(0.36, 0.018, 0.042, 0, 0.16, 0.008),
      boxPart(0.36, 0.018, 0.042, 0, 0.02, 0.008),
      boxPart(0.28, 0.018, 0.042, -0.04, -0.12, 0.008),
    ]), AC_SLAT, AC_DESK),
  ]), trimMat);
  g.add(desk);

  const slat = new THREE.Mesh(geo('ac_slat', () => new THREE.BoxGeometry(0.46, 0.66, 0.032)), lightMat(1.05));
  setPose(slat, AC_SLAT);
  g.add(slat);
  g.name = 'SF_Machine_appeals_clerk';
  return g;
}

// Debris Sorter: a slow industrial loader rake — wide ribbed scoop with cut-out on a collector spine.
// While it has a claimed workpiece (`machine.collectId`) the mouth opens and the
// collector spine extends toward the staged body (row 384).
function buildDebrisSorter(entity = null) {
  const g = new THREE.Group();
  const bodyMat = metalMat();
  const recessMat = seamMat();
  // The mouth is one rigid frame: rear collector cowl and sculpted scoop plates in one nacre draw.
  const mouth = new THREE.Mesh(geo('ds_mouth_body', () => mergeParts([
    // Rear collector cowl
    new THREE.CylinderGeometry(1.0, 1.0, 0.44, 12, 1, false, Math.PI * 0.5, Math.PI)
      .scale(0.92, 1.0, 0.19).translate(0, -0.08, -0.23),
    // Broad loader scoop (w=2.04 > 2*d=1.56), cut-out through center so ram stays visible
    boxPart(1.88, 0.50, 0.22, 0, -0.08, -0.26),
    // Beveled pale-nacre dorsal bridge cap & forward-sloped brow uniting both outer cheeks cleanly
    extrudePlate([[-0.11, -0.05], [0.16, -0.05], [0.16, 0.035], [0.02, 0.10], [-0.11, 0.10]], 1.66, 0.02, { ry: -Math.PI / 2, tx: 0, ty: 0.15, tz: -0.25 }),
    // Beveled outer cheek plates + diagonal gusset stiffeners
    extrudePlate([[-0.35, -0.32], [0.35, -0.32], [0.38, 0.24], [-0.18, 0.34], [-0.35, 0.26]], 0.18, 0.02, { ry: -Math.PI / 2, tx: -0.90, ty: 0.04, tz: 0.02 }),
    extrudePlate([[-0.35, -0.32], [0.35, -0.32], [0.38, 0.24], [-0.18, 0.34], [-0.35, 0.26]], 0.18, 0.02, { ry: -Math.PI / 2, tx: 0.90, ty: 0.04, tz: 0.02 }),
    // Lower beveled scraper tines flanking the open ram channel with broad sloped pale upper caps
    boxPart(0.18, 0.16, 0.72, -0.44, -0.25, 0.03),
    boxPart(0.18, 0.16, 0.72, 0.44, -0.25, 0.03),
    extrudePlate([[-0.35, -0.14], [0.33, -0.14], [0.33, 0.04], [0.06, 0.18], [-0.35, 0.22]], 0.19, 0.02, { ry: -Math.PI / 2, tx: -0.44, ty: -0.06, tz: 0.02 }),
    extrudePlate([[-0.35, -0.14], [0.33, -0.14], [0.33, 0.04], [0.06, 0.18], [-0.35, 0.22]], 0.19, 0.02, { ry: -Math.PI / 2, tx: 0.44, ty: -0.06, tz: 0.02 }),
    // Rear shoulder backing collars
    boxPart(0.32, 0.36, 0.16, -0.62, 0.02, -0.30),
    boxPart(0.32, 0.36, 0.16, 0.62, 0.02, -0.30),
  ])), bodyMat);
  mouth.name = 'ds_mouth';
  mouth.scale.setScalar(14);
  addDetail(mouth, 'ds_mouth_seam', () => mergeParts([
    // Recessed channel slot framed cleanly by pale-nacre crossbar lips above and below
    boxPart(1.48, 0.22, 0.08, 0, -0.11, -0.16),
    boxPart(0.06, 0.07, 0.62, -0.44, -0.31, 0.02),
    boxPart(0.06, 0.07, 0.62, 0.44, -0.31, 0.02),
    boxPart(0.24, 0.18, 0.18, -0.90, 0.08, -0.30),
    boxPart(0.24, 0.18, 0.18, 0.90, 0.08, -0.30),
  ]), recessMat);
  const eyeMat = lightMat(1.5);
  addDetail(mouth, 'ds_mouth_light', () => mergeParts([
    boxPart(0.03, 0.18, 0.05, -0.90, 0.10, 0.38),
    boxPart(0.03, 0.18, 0.05, 0.90, 0.10, 0.38),
    boxPart(0.08, 0.025, 0.04, -0.44, -0.04, 0.37),
    boxPart(0.08, 0.025, 0.04, 0.44, -0.04, 0.37),
  ]), eyeMat, { borrow: true });
  g.add(mouth);

  // Keep raw BoxGeometry(0.4, 0.4, 2.2) translated (0,0,-1.0) for test contracts.
  const spine = new THREE.Mesh(geo('ds_spine', () => {
    const s = new THREE.BoxGeometry(0.4, 0.4, 2.2);
    s.translate(0, 0, -1.0);
    return s;
  }), bodyMat);
  spine.userData.borrowedGeometryMaterial = true;
  spine.scale.setScalar(14);
  addDetail(spine, 'ds_spine_collar', () => mergeParts([
    boxPart(0.54, 0.48, 0.18, 0, 0, -0.36),
    boxPart(0.52, 0.48, 0.18, 0, 0, -1.05),
    boxPart(0.56, 0.52, 0.24, 0, 0, -1.96),
    boxPart(0.14, 0.14, 1.92, 0, 0.24, -1.02),
  ]), recessMat, { borrow: true });
  g.add(spine);

  const eye = new THREE.Mesh(geo('ds_eye', () => octPart(0.11, 1.2, 0.85, 1.0)), eyeMat);
  eye.position.y = 6;
  eye.scale.setScalar(14);
  addDetail(eye, 'ds_eye_hood', () => mergeParts([
    boxPart(0.28, 0.08, 0.24, 0, 0.11, -0.02),
    cylPart(0.15, 0.18, 0.08, 6, 0, -0.08, 0),
  ]), recessMat, { borrow: true });
  g.add(eye);

  g.name = 'SF_Machine_debris_sorter';
  g.userData.updateAuthoredMotion = registerWorkMotion(entity,
    (live) => typeof live?.data?.machine?.visualCollecting === 'boolean'
      ? live.data.machine.visualCollecting : live?.data?.machine?.collectId != null,
    (t, time) => {
      spine.scale.z = 14 * (1 + t * 0.8);
      mouth.scale.x = mouth.scale.y = 14 * (1 + t * 0.25);
      mouth.position.z = t * 6;
      eyeMat.emissiveIntensity = 1.5 + t * (1.0 + Math.sin(time * 10) * 0.4);
    });
  return g;
}

// Sleeping Jury: three bevel-flanged sealed verdict capsules bound by a lifting session seal.
// While `machine.awake` the seal lifts off the pods and glows like an open session
// (row 384).
function buildSleepingJury(entity = null) {
  const g = new THREE.Group();
  const pod = geo('sj_pod', () => {
    const parts = [
      // Faceted domed verdict capsule with base ring, equatorial sealing flange & crown recess
      latheShell([
        [0.01, -0.34], [0.34, -0.34], [0.46, -0.22], [0.54, -0.06],
        [0.54, 0.05], [0.46, 0.06], [0.46, 0.11], [0.52, 0.13],
        [0.44, 0.28], [0.24, 0.36], [0.16, 0.36], [0.12, 0.30], [0.01, 0.30],
      ], 12, { facet: true }),
    ];
    for (let j = 0; j < 3; j += 1) {
      const a = (j / 3) * Math.PI * 2;
      // Beveled radial mounting brackets bridging each pod dome out over the halo ring line
      parts.push(
        boxPart(0.20, 0.20, 0.13, Math.cos(a) * 0.46, 0.08, Math.sin(a) * 0.46, 0, -a, 0),
        boxPart(0.18, 0.12, 0.11, Math.cos(a) * 0.41, 0.20, Math.sin(a) * 0.41, 0, -a, 0),
      );
    }
    return mergeParts(parts);
  });
  const pods = [];
  const podMaterial = metalMat();
  const podSeamMat = seamMat();
  const sealMat = lightMat(0.5);
  for (let i = 0; i < 3; i += 1) {
    const a = (i / 3) * Math.PI * 2;
    const p = new THREE.Mesh(pod, podMaterial);
    if (i > 0) p.userData.borrowedGeometryMaterial = true;
    p.position.set(Math.cos(a) * 10, 0, Math.sin(a) * 10);
    p.scale.setScalar(12);
    addDetail(p, 'sj_pod_seam', () => mergeParts([
      latheShell([
        [0.455, 0.06], [0.535, 0.06], [0.535, 0.115], [0.455, 0.115], [0.455, 0.06],
      ], 12, { facet: true }),
      latheShell([
        [0.12, 0.305], [0.20, 0.305], [0.20, 0.365], [0.12, 0.365], [0.12, 0.305],
      ], 12, { facet: true }),
    ]), podSeamMat, { borrow: i > 0 });
    addDetail(p, 'sj_pod_light', () => torusPart(0.11, 0.015, 4, 12, Math.PI * 2, 0, 0.325, 0, Math.PI / 2), sealMat, { borrow: true });
    g.add(p);
    pods.push(p);
  }
  // Keep raw TorusGeometry(1.3, 0.05, 6, 36) for test contracts.
  const seal = new THREE.Mesh(geo('sj_seal', () => new THREE.TorusGeometry(1.3, 0.05, 6, 36)), sealMat);
  seal.rotation.x = Math.PI / 2;
  seal.scale.setScalar(12);
  // Lock-rod i drops into pod i's crown socket. Pods roll +/-0.35 rad about world Z when awake,
  // which swings each crown 1.36 world units along X; each rod is pre-offset by that swing so at
  // full session it plunges into the centre of its crown recess, and whenever it is visible above
  // the dome (t > ~0.66) it stays inside the recess rim. Seal-local (x, y) == world (x, z) / 12.
  const lockRodAt = (i) => {
    const b = (i / 3) * Math.PI * 2;
    const swing = (i % 2 ? -1 : 1) * (1.36 / 12);
    return [Math.cos(b) * (10 / 12) + swing, Math.sin(b) * (10 / 12)];
  };
  // Ring-to-rod clasp arm: a straight beam from the ring yoke to the rod head.
  const clampArm = (i, w, h, d, z) => {
    const b = (i / 3) * Math.PI * 2;
    const [rx, ry] = lockRodAt(i);
    const sx = Math.cos(b) * 1.30;
    const sy = Math.sin(b) * 1.30;
    const len = Math.hypot(sx - rx, sy - ry);
    const ux = (rx - sx) / len;
    const uy = (ry - sy) / len;
    // Runs from just outboard of the ring to just past the rod head.
    const a0 = -0.04;
    const a1 = len + w;
    const cx = sx + ux * (a0 + a1) / 2;
    const cy = sy + uy * (a0 + a1) / 2;
    return boxPart(a1 - a0, h, d, cx, cy, z, 0, 0, Math.atan2(uy, ux));
  };
  // Three ring-hugging dark grip saddles, bridge trim ribs, and guide-rod bushing collars
  addDetail(seal, 'sj_seal_yokes', () => mergeParts(
    [0, 1, 2].flatMap((i) => {
      const a = (i / 3) * Math.PI * 2;
      return [
        boxPart(0.18, 0.15, 0.15, Math.cos(a) * 1.30, Math.sin(a) * 1.30, 0, 0, 0, a),
        boxPart(0.22, 0.06, 0.125, Math.cos(a) * 1.20, Math.sin(a) * 1.20, 0, 0, 0, a),
        // Positive local Z maps to world -Y after seal.rotation.x = +PI/2. Bushing collar under the arm head.
        cylPart(0.072, 0.072, 0.07, 8, lockRodAt(i)[0], lockRodAt(i)[1], 0.045, Math.PI / 2),
      ];
    }),
  ), podSeamMat, { borrow: true });
  // Pale-nacre radial mounting arms, dorsal saddle caps, mid-span clasps, and telescoping guide rods seated into every pod
  addDetail(seal, 'sj_seal_clasps', () => mergeParts(
    [0, 1, 2].flatMap((i) => {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 3;
      const b = (i / 3) * Math.PI * 2;
      return [
        boxPart(0.14, 0.09, 0.13, Math.cos(a) * 1.30, Math.sin(a) * 1.30, 0, 0, 0, a),
        clampArm(i, 0.07, 0.13, 0.11, -0.03),
        boxPart(0.15, 0.11, 0.04, Math.cos(b) * 1.30, Math.sin(b) * 1.30, -0.095, 0, 0, b),
        // Lock rod spans local z=0..+0.34 (world down): hidden inside the pod and flush with its base
        // at rest, plunged into the crown socket when awake. Slimmer tip (+Z end) leads into the socket.
        cylPart(0.042, 0.050, 0.34, 8, lockRodAt(i)[0], lockRodAt(i)[1], 0.17, Math.PI / 2),
      ];
    }),
  ), podMaterial, { borrow: true });
  g.add(seal);
  g.name = 'SF_Machine_sleeping_jury';
  g.userData.updateAuthoredMotion = registerWorkMotion(entity,
    (live) => Boolean(live?.data?.machine?.awake),
    (t, time) => {
      seal.position.y = t * 6;
      sealMat.emissiveIntensity = 0.5 + t * (1.6 + Math.sin(time * 5) * 0.4);
      for (let i = 0; i < pods.length; i += 1) {
        pods[i].rotation.z = t * 0.35 * (i % 2 ? 1 : -1);
      }
    });
  return g;
}

const MACHINE_BUILDERS = {
  surveyor_prism: buildSurveyorPrism,
  custodian: buildCustodian,
  auditor: buildGateAuditor,
  witness: buildWitness,
  shepherd: buildShepherd,
  mason: buildMason,
  executor: buildExecutor,
  courier: buildCourier,
  conservator: buildConservator,
  measure: buildMeasure,
  boundary_walker: buildBoundaryWalker,
  appeals_clerk: buildAppealsClerk,
  debris_sorter: buildDebrisSorter,
  sleeping_jury: buildSleepingJury,
};

export function buildMachineMesh(entityOrKind) {
  const kindId = typeof entityOrKind === 'string'
    ? entityOrKind
    : (entityOrKind?.data?.machine?.kind || entityOrKind?.kind || entityOrKind?.machineKind);
  const kind = machineKindById(kindId);
  if (!kind) return null;
  const builder = MACHINE_BUILDERS[kind.id];
  const root = builder ? builder(typeof entityOrKind === 'object' ? entityOrKind : null) : null;
  if (root) {
    root.userData.kind = 'machine';
    root.userData.machineKind = kind.id;
  }
  return root;
}

// ── Machine place props (placeId 'machine_*') ─────────────────────────────────────────────
// Structures never glow warm — emissive is a controlled cold seam, never a bloom source.

// Prop parts scale with the radius together, so a sibling is baked by its radius-free pose
// relative to the part it rides (`inPose(g, relativePose)`).
// Spine relay nodes sit at x = i * 0.9r, scale 0.35r, over the 0.4r segment frame.
const MP_SPINE_NODES = [-1, 0, 1].map((i) => ({ tx: (i * 0.9) / 0.4, s: 0.35 / 0.4 }));
// Husk core sits unturned inside the C-frame, which turns 0.75 PI.
const MP_HUSK_CORE = { rz: -Math.PI * 0.75 };
// Vault seam ring lies flush at y = 0.005r over the r frame.
const MP_VAULT_SEAM = { ty: 0.005, rx: Math.PI / 2 };
// Gate clamps sit on the rim at scale 0.3r over the r ring frame.
const MP_GATE_MARKERS = [0, 1, 2, 3].map((i) => {
  const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
  return { tx: Math.cos(a), ty: Math.sin(a), rz: a + Math.PI / 2, s: 0.3 };
});
// Dock jaw sits at z = 1.05r, turned PI, over the 0.4r boom frame.
const MP_DOCK_JAW = { tz: 1.05 / 0.4, ry: Math.PI };
// Foundry cradle hangs unturned under the arch, which turns PI/2 (both at 0.45r).
const MP_GANTRY_CRADLE = { ry: -Math.PI / 2 };
export function buildMachineProp(placeId, radius = 20) {
  const id = String(placeId || '').replace(/^machine_/, '');
  const g = new THREE.Group();
  g.name = `SF_MachineProp_${id}`;
  const r = Math.max(8, radius || 20);

  switch (id) {
    case 'pylon': {
      // AE-100 quarantine pylon: stepped hex obelisk, buttresses, emitter collar & prong-seated crystal cap.
      const bodyMat = metalMat();
      const recessMat = seamMat();
      const body = new THREE.Mesh(geo('mp_pylon', () => {
        const parts = [
          // Stepped hexagonal base plinth + tapered obelisk shaft with carved waist recess
          latheShell([
            [0.01, 0], [1.02, 0], [0.96, 0.24], [0.74, 0.42],
            [0.64, 0.56], [0.56, 2.55], [0.50, 2.66], [0.50, 2.78],
            [0.54, 2.86], [0.42, 4.46], [0.36, 4.62], [0.46, 4.74],
            [0.44, 5.10], [0.34, 5.42], [0.22, 5.56], [0.01, 5.56],
          ], 6, { facet: true }),
        ];
        for (let i = 0; i < 3; i += 1) {
          const a = (i / 3) * Math.PI * 2;
          const ry = -a;
          // Three tapered base fin buttresses
          parts.push(
            extrudePlate([[0.32, 0.02], [1.06, 0.02], [0.68, 1.35], [0.32, 1.85]], 0.16, 0.02, { ry, tx: 0, ty: 0, tz: 0 }),
            // Three radial struts mounting the emitter collar at y=4.8
            boxPart(0.56, 0.10, 0.12, Math.cos(a) * 0.52, 4.80, Math.sin(a) * 0.52, 0, ry, 0),
            // Three slender crown prongs cradling the crystal cap at y=6.0
            extrudePlate([[0.18, 5.20], [0.34, 5.20], [0.26, 6.18], [0.16, 6.08]], 0.08, 0.012, { ry }),
          );
        }
        return mergeParts(parts);
      }), bodyMat);
      body.scale.setScalar(r * 0.5);
      addDetail(body, 'mp_pylon_recess', () => mergeParts([
        latheShell([
          [0.495, 2.64], [0.55, 2.64], [0.55, 2.79], [0.495, 2.79], [0.495, 2.64],
        ], 6, { facet: true }),
        latheShell([
          [0.64, 0.38], [0.78, 0.38], [0.78, 0.52], [0.64, 0.52], [0.64, 0.38],
        ], 6, { facet: true }),
        ...[0, 1, 2].map((i) => {
          const a = (i / 3) * Math.PI * 2 + Math.PI / 3;
          return boxPart(0.08, 3.6, 0.10, Math.cos(a) * 0.48, 2.6, Math.sin(a) * 0.48, 0, -a, 0);
        }),
        // Emitter collar shroud and bosses
        inPose(mergeParts([
          latheShell([
            [0.77, -0.095], [0.86, -0.095], [0.88, -0.03], [0.88, 0.03],
            [0.86, 0.095], [0.77, 0.095], [0.77, -0.095],
          ], 12, { facet: true }),
          ...[0, 1, 2].map((i) => {
            const a = (i / 3) * Math.PI * 2;
            return boxPart(0.18, 0.24, 0.18, Math.cos(a) * 0.80, 0, Math.sin(a) * 0.80, 0, -a, 0);
          }),
        ]), { ty: 2.4 / 0.5 }),
      ]), recessMat);
      g.add(body);

      const collar = new THREE.Mesh(geo('mp_collar', () => latheShell([
        [0.66, -0.055], [0.78, -0.055], [0.80, 0], [0.78, 0.055], [0.66, 0.055], [0.66, -0.055],
      ], 24, { facet: true })), lightMat(1.25));
      collar.position.y = r * 2.4;
      collar.scale.setScalar(r * 0.5);
      g.add(collar);

      const cap = new THREE.Mesh(geo('mp_cap', () => octPart(0.24, 0.85, 1.55, 0.85)), lightMat(1.0));
      cap.position.y = r * 3.0;
      cap.scale.setScalar(r * 0.5);
      g.add(cap);
      break;
    }
    case 'monolith': {
      // AE-101 survey monolith: precision chamfered slab on a grounded base shoe with recessed cold seam trough.
      const bodyMat = metalMat();
      const recessMat = seamMat();
      const slab = new THREE.Mesh(geo('mp_slab', () => mergeParts([
        // Grounded stepped base shoe seated beneath the slab (reaches local y = -2.66 -> world y = 0)
        boxPart(0.96, 0.26, 2.18, 0, -2.53, 0),
        boxPart(0.76, 0.34, 1.92, 0, -2.24, 0),
        // Main beveled slab blade with chamfered sloped crown
        extrudePlate([
          [-0.84, -2.10], [0.84, -2.10], [0.84, 1.88], [0.56, 2.16], [-0.56, 2.16], [-0.84, 1.88],
        ], 0.44, 0.04, { ry: -Math.PI / 2 }),
        // Side horizontal datum index ribs
        boxPart(0.58, 0.10, 1.72, 0, -0.9, 0),
        boxPart(0.58, 0.10, 1.72, 0, 0.35, 0),
        boxPart(0.58, 0.10, 1.72, 0, 1.35, 0),
      ])), bodyMat);
      slab.position.y = r * 1.6;
      slab.scale.setScalar(r * 0.6);
      addDetail(slab, 'mp_slab_recess', () => mergeParts([
        // Recessed vertical +Z trough framing the glowing reading seam
        boxPart(0.60, 4.02, 0.08, 0, 0.02, 0.81),
        // Rear spine recess strip + base shadow reveal
        boxPart(0.58, 3.80, 0.08, 0, 0.0, -0.82),
        boxPart(0.84, 0.08, 2.02, 0, -2.38, 0),
        // Datum ticks across the reading seam (seam sits 0.51r forward over a 0.6r frame)
        inPose(mergeParts([
          boxPart(0.62, 0.06, 0.08, 0, -0.9, 0),
          boxPart(0.62, 0.06, 0.08, 0, 0.35, 0),
          boxPart(0.62, 0.06, 0.08, 0, 1.35, 0),
        ]), { tz: 0.51 / 0.6 }),
      ]), recessMat);
      g.add(slab);

      const seam = new THREE.Mesh(geo('mp_seam', () => boxPart(0.56, 3.84, 0.045)), lightMat(0.85));
      seam.position.set(0, r * 1.6, r * 0.51);
      seam.scale.setScalar(r * 0.6);
      g.add(seam);
      break;
    }
    case 'spine': {
      // AE-102 null corridor spine: flanged hexagonal truss physically uniting all 3 seated relay nodes.
      const bodyMat = metalMat();
      const recessMat = seamMat();
      const seg = new THREE.Mesh(geo('mp_seg', () => mergeParts([
        // Core spine tube spanning end-to-end (x=-2.25..+2.25 -> world ±0.9r!)
        cylPart(0.18, 0.18, 4.5, 6, 0, 0, 0, 0, 0, Math.PI / 2),
        // Longitudinal truss rails leaving crisp open structural voids
        boxPart(4.36, 0.08, 0.12, 0, 0.30, 0),
        boxPart(4.36, 0.08, 0.12, 0, -0.30, 0),
        boxPart(4.36, 0.12, 0.08, 0, 0, 0.30),
        boxPart(4.36, 0.12, 0.08, 0, 0, -0.30),
        // Flanged hex bulkhead housings at x = -2.25, -1.12, 0, +1.12, +2.25
        cylPart(0.42, 0.42, 0.36, 6, -2.25, 0, 0, 0, 0, Math.PI / 2),
        cylPart(0.36, 0.36, 0.18, 6, -1.12, 0, 0, 0, 0, Math.PI / 2),
        cylPart(0.46, 0.46, 0.42, 6, 0, 0, 0, 0, 0, Math.PI / 2),
        cylPart(0.36, 0.36, 0.18, 6, 1.12, 0, 0, 0, 0, Math.PI / 2),
        cylPart(0.42, 0.42, 0.36, 6, 2.25, 0, 0, 0, 0, Math.PI / 2),
      ])), bodyMat);
      seg.scale.setScalar(r * 0.4);
      addDetail(seg, 'mp_seg_recess', () => mergeParts([
        cylPart(0.34, 0.34, 0.46, 6, -2.25, 0, 0, 0, 0, Math.PI / 2),
        cylPart(0.38, 0.38, 0.52, 6, 0, 0, 0, 0, 0, Math.PI / 2),
        cylPart(0.34, 0.34, 0.46, 6, 2.25, 0, 0, 0, 0, Math.PI / 2),
        // Node collars
        ...MP_SPINE_NODES.map((pose) => inPose(mergeParts([
          torusPart(0.27, 0.04, 6, 6, Math.PI * 2, 0, 0, 0, 0, Math.PI / 2),
          cylPart(0.14, 0.22, 0.09, 6, 0, 0.26, 0),
          cylPart(0.22, 0.14, 0.09, 6, 0, -0.26, 0),
        ]), pose)),
      ]), recessMat);
      addDetail(seg, 'mp_seg_nodes', () => mergeParts(
        MP_SPINE_NODES.map((pose) => inPose(octPart(0.28, 1.15, 0.95, 0.95), pose)),
      ), lightMat(0.75));
      g.add(seg);
      break;
    }
    case 'plate': {
      // AE-103 gate underlayer plate: stepped octagonal precision slab with radial ribs & dual recessed conduits.
      const bodyMat = metalMat();
      const recessMat = seamMat();
      const plate = new THREE.Mesh(geo('mp_plate', () => {
        const parts = [
          // Symmetric double-sided beveled octagonal slab (flat faces along ±Z after rx = PI/2)
          latheShell([
            [0.01, -0.14], [0.46, -0.14], [0.56, -0.09], [0.66, -0.09],
            [0.66, -0.055], [0.74, -0.055], [0.74, -0.09], [1.08, -0.09],
            [1.24, -0.04], [1.24, 0.04], [1.08, 0.09], [0.74, 0.09],
            [0.74, 0.055], [0.66, 0.055], [0.66, 0.09], [0.56, 0.09],
            [0.46, 0.14], [0.01, 0.14],
          ], 8, { facet: true, rx: Math.PI / 2 }),
        ];
        // Eight radial structural stiffening ribs on both faces + concentric inner datum boss ring
        for (let i = 0; i < 8; i += 1) {
          const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
          parts.push(boxPart(0.46, 0.09, 0.21, Math.cos(a) * 0.96, Math.sin(a) * 0.96, 0, 0, 0, a));
        }
        parts.push(latheShell([
          [0.34, -0.155], [0.45, -0.155], [0.46, -0.12], [0.46, 0.12],
          [0.45, 0.155], [0.34, 0.155], [0.34, -0.155],
        ], 8, { facet: true, rx: Math.PI / 2 }));
        return mergeParts(parts);
      }), bodyMat);
      plate.scale.setScalar(r);
      addDetail(plate, 'mp_plate_seam', () => mergeParts([
        // Thin recessed groove liners tucked flush beneath the pale outer & hub faces
        latheShell([
          [0.665, -0.082], [0.735, -0.082], [0.735, 0.082], [0.665, 0.082], [0.665, -0.082],
        ], 16, { facet: true, rx: Math.PI / 2 }),
        latheShell([
          [0.25, -0.132], [0.31, -0.132], [0.31, 0.132], [0.25, 0.132], [0.25, -0.132],
        ], 8, { facet: true, rx: Math.PI / 2 }),
      ]), recessMat);
      g.add(plate);

      const etch = new THREE.Mesh(geo('mp_etch', () => mergeParts([
        torusPart(0.70, 0.022, 6, 32, Math.PI * 2, 0, 0, 0.088),
        torusPart(0.70, 0.022, 6, 32, Math.PI * 2, 0, 0, -0.088),
      ])), lightMat(0.78));
      etch.scale.setScalar(r);
      g.add(etch);
      break;
    }
    case 'husk': {
      // AE-104 ossuary husk: dormant pale-nacre C-frame storage cradle with dark broken interior ribs & clamped core.
      const bodyMat = metalMat();
      const recessMat = seamMat();
      const frame = new THREE.Mesh(geo('mp_husk', () => {
        const parts = [
          latheShell([
            [0.69, -0.13], [0.89, -0.13], [0.95, -0.05], [0.95, 0.05],
            [0.89, 0.13], [0.69, 0.13], [0.66, 0], [0.69, -0.13],
          ], 18, { facet: true, rx: Math.PI / 2, phiLength: Math.PI * 1.5 }),
          // Heavy beveled end-stop clamps at both open tips of the C-frame (phi=0 at -Y, phi=1.5π at -X)
          boxPart(0.28, 0.18, 0.32, 0, -0.80, 0),
          boxPart(0.18, 0.28, 0.32, -0.80, 0, 0),
          // Three radial docking struts securing the dormant core inside
          boxPart(0.56, 0.075, 0.11, 0.44, 0, 0),
          boxPart(0.075, 0.56, 0.11, 0, 0.44, 0),
          boxPart(0.58, 0.075, 0.11, 0.30, 0.30, 0, 0, 0, Math.PI / 4),
        ];
        // Stepped pale-nacre outer casing rib collars keeping the broken C-ring crisp against dark space
        for (let i = 1; i <= 5; i += 1) {
          const phi = (i / 6) * Math.PI * 1.5;
          parts.push(boxPart(0.12, 0.14, 0.30, Math.sin(phi) * 0.90, -Math.cos(phi) * 0.90, 0, 0, 0, phi));
        }
        // Clamped dormant core
        parts.push(inPose(mergeParts([
          octPart(0.24, 1.0, 1.0, 1.15),
          cylPart(0.18, 0.18, 0.12, 6, 0, 0, 0, Math.PI / 2),
        ]), MP_HUSK_CORE));
        return mergeParts(parts);
      }), bodyMat);
      frame.scale.setScalar(r * 0.5);
      frame.rotation.z = Math.PI * 0.75;
      // Dark broken interior spine ribs and notched break-face caps recessed strictly inside the nacre C-ring
      addDetail(frame, 'mp_husk_recess', () => {
        const parts = [
          latheShell([
            [0.655, -0.055], [0.71, -0.055], [0.71, 0.055], [0.655, 0.055], [0.655, -0.055],
          ], 18, { facet: true, rx: Math.PI / 2, phiLength: Math.PI * 1.5 }),
          boxPart(0.22, 0.08, 0.26, 0, -0.71, 0),
          boxPart(0.08, 0.22, 0.26, -0.71, 0, 0),
        ];
        for (let i = 1; i <= 5; i += 1) {
          const phi = (i / 6) * Math.PI * 1.5;
          parts.push(boxPart(0.08, 0.10, 0.29, Math.sin(phi) * 0.72, -Math.cos(phi) * 0.72, 0, 0, 0, phi));
        }
        // Core seam band
        parts.push(inPose(torusPart(0.235, 0.025, 6, 6, Math.PI * 2, 0, 0, 0, Math.PI / 2), MP_HUSK_CORE));
        return mergeParts(parts);
      }, recessMat);
      g.add(frame);
      break;
    }
    case 'vault': {
      // AE-105 black vault: readable gunmetal sealed containment dome with pale-nacre radial hatch deck & flush cold hairline seam.
      const vaultMat = new THREE.MeshStandardMaterial({
        color: 0x3b4846, roughness: 0.62, metalness: 0.48,
      });
      const bodyMat = metalMat();
      const face = new THREE.Mesh(geo('mp_face', () => mergeParts([
        // Solid double-sided low armored containment dome with flat recessed crown hatch
        latheShell([
          [0.01, -0.24], [0.58, -0.24], [0.94, -0.11], [1.02, -0.02],
          [1.02, 0.04], [0.94, 0.13], [0.64, 0.24], [0.44, 0.25],
          [0.36, 0.20], [0.01, 0.20],
        ], 20, { facet: true }),
        // Concentric top blast-hatch cap base
        cylPart(0.32, 0.36, 0.07, 8, 0, 0.23, 0),
      ])), vaultMat);
      face.scale.setScalar(r);
      // Heavy pale-nacre perimeter locking bezel, 8 clamp bolts, radial containment hatch sectors & stepped crown plate
      addDetail(face, 'mp_vault_bezel', () => {
        const parts = [
          latheShell([
            [0.95, -0.08], [1.06, -0.08], [1.10, -0.03], [1.10, 0.04],
            [1.06, 0.09], [0.95, 0.09], [0.95, 0.03], [1.03, 0.03],
            [1.03, -0.02], [0.95, -0.02], [0.95, -0.08],
          ], 24, { facet: true }),
          // Stepped octagonal pale-nacre crown hatch plate (leaves crisp dark lock moat at r=0.38..0.45)
          latheShell([
            [0.01, 0.225], [0.38, 0.225], [0.38, 0.252], [0.35, 0.282],
            [0.28, 0.282], [0.24, 0.268], [0.01, 0.268],
          ], 8, { facet: true }),
          // Cardinal lock bars seating the crown hatch
          boxPart(0.68, 0.036, 0.06, 0, 0.268, 0),
          boxPart(0.06, 0.036, 0.68, 0, 0.268, 0),
        ];
        for (let i = 0; i < 8; i += 1) {
          const a = (i / 8) * Math.PI * 2;
          parts.push(boxPart(0.16, 0.20, 0.12, Math.cos(a) * 0.99, 0.01, Math.sin(a) * 0.99, 0, -a, 0));
          // Eight radial pale-nacre inner & outer hatch sectors separated by crisp gunmetal seam grooves
          const b = a + Math.PI / 8;
          const innerPlate = extrudePlate([
            [-0.085, -0.135], [0.085, -0.205], [0.085, 0.205], [-0.085, 0.135],
          ], 0.04, 0.01, { rx: Math.PI / 2 });
          parts.push(placePart(innerPlate, Math.cos(b) * 0.545, 0.258, Math.sin(b) * 0.545, 0, -b, 0));
          const outerPlate = extrudePlate([
            [-0.115, -0.21], [0.115, -0.285], [0.115, 0.285], [-0.115, 0.21],
          ], 0.045, 0.01, { rx: Math.PI / 2, rz: -0.35 });
          parts.push(placePart(outerPlate, Math.cos(b) * 0.77, 0.205, Math.sin(b) * 0.77, 0, -b, 0));
        }
        return mergeParts(parts);
      }, bodyMat);
      g.add(face);

      // Cold hairlines: the seam ring lies FLUSH horizontally inside the perimeter locking groove,
      // and the inner ring traces the crown hatch moat.
      const seamRing = new THREE.Mesh(geo('mp_vault_light', () => mergeParts([
        inPose(new THREE.TorusGeometry(1.035, 0.018, 6, 48), MP_VAULT_SEAM),
        torusPart(0.415, 0.012, 4, 32, Math.PI * 2, 0, 0.252, 0, Math.PI / 2),
      ])), lightMat(0.65));
      seamRing.scale.setScalar(r);
      g.add(seamRing);
      break;
    }
    case 'gate_ring': {
      // AE-108 revoked gate: intact architectural transit ring, inert — seam light is OFF.
      const bodyMat = metalMat();
      const markerMaterial = seamMat(); // deliberately unlit
      const ring = new THREE.Mesh(geo('mp_gate', () => {
        const parts = [
          // Machined chamfered transit ring matching Gate Auditor's civilizational cross-section
          latheShell([
            [0.91, -0.095], [1.08, -0.095], [1.13, -0.045], [1.13, 0.045],
            [1.08, 0.095], [0.91, 0.095], [0.87, 0.05], [0.87, 0.022],
            [0.91, 0.022], [0.91, -0.022], [0.87, -0.022], [0.87, -0.05],
            [0.91, -0.095],
          ], 36, { facet: true, rx: Math.PI / 2 }),
        ];
        // Four diagonal anchor bosses & twelve escapement index ticks
        for (let i = 0; i < 4; i += 1) {
          const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
          parts.push(boxPart(0.24, 0.24, 0.26, Math.cos(a) * 1.0, Math.sin(a) * 1.0, 0, 0, 0, a));
        }
        for (let i = 0; i < 12; i += 1) {
          const a = (i / 12) * Math.PI * 2;
          parts.push(boxPart(0.05, 0.14, 0.22, Math.cos(a) * 1.0, Math.sin(a) * 1.0, 0, 0, 0, a + Math.PI / 2));
        }
        return mergeParts(parts);
      }), bodyMat);
      ring.scale.setScalar(r);
      addDetail(ring, 'mp_gate_markers', () => mergeParts([
        latheShell([
          [0.872, -0.024], [0.918, -0.024], [0.918, 0.024], [0.872, 0.024], [0.872, -0.024],
        ], 36, { facet: true, rx: Math.PI / 2 }),
        // Chamfered revocation clamp pylons gripping the ring rim and pointing inward
        ...MP_GATE_MARKERS.map((pose) => inPose(mergeParts([
          boxPart(0.32, 0.26, 0.56),
          extrudePlate([[-0.12, 0.12], [0.12, 0.12], [0.05, 0.56], [-0.05, 0.56]], 0.18, 0.015),
        ]), pose)),
      ]), markerMaterial);
      g.add(ring);
      break;
    }
    case 'marker': {
      // AE-243 star marker: tapered four-facet datum needle on a tripod plinth + sector reference plane ring.
      const bodyMat = metalMat();
      const recessMat = seamMat();
      const needle = new THREE.Mesh(geo('mp_needle', () => {
        const parts = [
          // Tapered four-facet datum spire + mid-shaft collar ring
          latheShell([
            [0.01, 0], [0.22, 0], [0.18, 0.36], [0.12, 1.35],
            [0.16, 1.48], [0.10, 1.56], [0.06, 3.15], [0.015, 3.92], [0.01, 3.92],
          ], 4, { facet: true, ry: Math.PI / 4 }),
        ];
        // Tripod anchor plinth spurs
        for (let i = 0; i < 3; i += 1) {
          const a = (i / 3) * Math.PI * 2;
          parts.push(extrudePlate([[0.06, 0.0], [0.64, 0.0], [0.22, 0.52], [0.06, 0.72]], 0.10, 0.014, { ry: -a }));
        }
        return mergeParts(parts);
      }), bodyMat);
      // The boundary grows to the field radius; the reference needle stays human-scale.
      needle.scale.setScalar(Math.min(r, 26) * 0.5);
      addDetail(needle, 'mp_needle_seam', () => mergeParts([
        cylPart(0.18, 0.18, 0.12, 4, 0, 1.48, 0, 0, Math.PI / 4),
        cylPart(0.28, 0.34, 0.12, 6, 0, 0.14, 0),
      ]), recessMat);
      // Graduated signal bands identify the datum at a distance. Keep all
      // graduations on the needle so the physical velocity boundary stays exact.
      addDetail(needle, 'mp_needle_light', () => mergeParts([
        octPart(.065, .9, 1.8, .9, 0, 3.98, 0),
        cylPart(.187, .187, .055, 4, 0, 1.48, 0, 0, Math.PI / 4, 0, true),
        ...[0, 1, 2].map(i => {
          const radius = .105 - i * .009;
          return cylPart(radius, radius + .004, i === 0 ? .15 : .065, 4, 0, 1.88 + i * .34, 0, 0, Math.PI / 4, 0, true);
        }),
      ]), lightMat(1.15));
      g.add(needle);

      const ref = new THREE.Mesh(geo('mp_ref', () => new THREE.TorusGeometry(1, 0.004, 6, 96)), lightMat(1.1));
      ref.rotation.x = Math.PI / 2;
      ref.scale.setScalar(r);
      g.add(ref);
      break;
    }
    case 'dock_arm': {
      // AE-244 quiet dock arm: turreted box-truss berth boom with seated horizontal jaw clamp & beacon pin.
      const bodyMat = metalMat();
      const recessMat = seamMat();
      const arm = new THREE.Mesh(geo('mp_dock', () => mergeParts([
        // Stepped base turret plinth at origin
        latheShell([
          [0.01, -0.34], [0.56, -0.34], [0.52, -0.14], [0.42, 0.04],
          [0.36, 0.38], [0.24, 0.52], [0.01, 0.52],
        ], 8, { facet: true }),
        // Twin-rail truss berth boom spanning z=0.2..2.38
        boxPart(0.30, 0.12, 2.28, 0, 0.12, 1.24),
        boxPart(0.26, 0.12, 2.18, 0, -0.12, 1.20),
        boxPart(0.34, 0.30, 0.18, 0, 0, 0.85),
        boxPart(0.34, 0.30, 0.18, 0, 0, 1.55),
        // Forward wrist knuckle block uniting cleanly with the jaw at z=2.625 (=1.05r / 0.4r)
        boxPart(0.42, 0.34, 0.44, 0, 0, 2.22),
        // Pale nacre guide pads inside the open berth jaws
        inPose(mergeParts([
          boxPart(0.14, 0.24, 0.32, -0.42, 0, -0.12),
          boxPart(0.14, 0.24, 0.32, 0.42, 0, -0.12),
        ]), MP_DOCK_JAW),
      ])), bodyMat);
      arm.scale.setScalar(r * 0.4);
      addDetail(arm, 'mp_darm_recess', () => mergeParts([
        cylPart(0.43, 0.46, 0.10, 8, 0, -0.06, 0),
        boxPart(0.14, 0.14, 1.98, 0, 0, 1.22),
        cylPart(0.20, 0.22, 0.10, 8, 0, 0.54, 0),
        // Horizontal open berth clamp mounted directly onto the boom wrist knuckle (opens forward +Z)
        inPose(mergeParts([
          latheShell([
            [0.44, -0.10], [0.58, -0.10], [0.60, 0], [0.58, 0.10], [0.44, 0.10], [0.44, -0.10],
          ], 14, { facet: true, phiStart: -Math.PI / 2, phiLength: Math.PI }),
          boxPart(0.24, 0.28, 0.28, -0.46, 0, 0),
          boxPart(0.24, 0.28, 0.28, 0.46, 0, 0),
        ]), MP_DOCK_JAW),
      ]), recessMat);
      g.add(arm);

      const pin = new THREE.Mesh(geo('mp_pin', () => mergeParts([
        cylPart(0.10, 0.13, 0.16, 8),
        octPart(0.10, 0.9, 0.85, 0.9, 0, 0.10, 0),
      ])), lightMat(0.75));
      pin.position.y = r * 0.25;
      pin.scale.setScalar(r * 0.4);
      g.add(pin);
      break;
    }
    case 'gantry': {
      // AE-246 empty foundry: heavy ribbed arch, twin footing shoes, precision axis & suspended cradle yoke.
      const bodyMat = metalMat();
      const recessMat = seamMat();
      const arch = new THREE.Mesh(geo('mp_gantry', () => {
        const parts = [
          // Reinforced half-arch frame rising cleanly in XY (rotated ry = PI/2 -> lies in YZ)
          buildCappedHalfTorusGeometry(1.0, 0.095, 6, 28),
          // Twin chamfered footing shoes anchored right around z=±1.0 (axis ends!)
          boxPart(0.32, 0.26, 0.34, -1.0, 0, 0),
          boxPart(0.32, 0.26, 0.34, 1.0, 0, 0),
          // Apex hoist lug
          boxPart(0.28, 0.18, 0.24, 0, 1.08, 0),
        ];
        // Five radial stiffening gusset ribs around the outer arch spine
        for (let i = 1; i <= 5; i += 1) {
          const u = (i / 6) * Math.PI;
          parts.push(boxPart(0.12, 0.15, 0.22, Math.cos(u) * 1.07, Math.sin(u) * 1.07, 0, 0, 0, u - Math.PI / 2));
        }
        // Pale cradle yoke cheeks
        parts.push(inPose(mergeParts([
          boxPart(0.08, 0.16, 0.24, -0.22, 0, 0),
          boxPart(0.08, 0.16, 0.24, 0.22, 0, 0),
        ]), MP_GANTRY_CRADLE));
        return mergeParts(parts);
      }), bodyMat);
      arch.rotation.y = Math.PI / 2;
      arch.scale.setScalar(r * 0.45);
      addDetail(arch, 'mp_gantry_recess', () => mergeParts([
        torusPart(0.91, 0.025, 4, 24, Math.PI),
        cylPart(0.14, 0.14, 0.36, 8, -1.0, 0, 0, 0, 0, Math.PI / 2),
        cylPart(0.14, 0.14, 0.36, 8, 1.0, 0, 0, 0, 0, Math.PI / 2),
        // Suspended cradle yoke
        inPose(mergeParts([
          latheShell([
            [0.12, -0.09], [0.22, -0.09], [0.24, 0], [0.22, 0.09], [0.12, 0.09], [0.12, -0.09],
          ], 6, { facet: true, rx: Math.PI / 2 }),
          boxPart(0.32, 0.08, 0.18, 0, 0.22, 0),
          boxPart(0.32, 0.08, 0.18, 0, -0.22, 0),
        ]), MP_GANTRY_CRADLE),
      ]), recessMat);
      g.add(arch);

      const axis = new THREE.Mesh(geo('mp_gaxis', () => mergeParts([
        cylPart(0.038, 0.038, 2.28, 6, 0, 0, 0, Math.PI / 2),
        cylPart(0.075, 0.075, 0.09, 6, 0, 0, -1.0, Math.PI / 2),
        cylPart(0.075, 0.075, 0.09, 6, 0, 0, 1.0, Math.PI / 2),
      ])), lightMat(0.85));
      axis.scale.setScalar(r * 0.45);
      g.add(axis);
      break;
    }
    default: {
      const stub = new THREE.Mesh(geo('mp_stub', () => mergeParts([
        boxPart(0.76, 0.20, 0.76, 0, -0.70, 0),
        extrudePlate([[-0.28, -0.60], [0.28, -0.60], [0.24, 0.78], [0, 0.90], [-0.24, 0.78]], 0.48, 0.03),
      ])), metalMat());
      stub.position.y = r * 0.6;
      stub.scale.setScalar(r * 0.5);
      addDetail(stub, 'mp_stub_seam', () => boxPart(0.58, 0.08, 0.58, 0, 0, 0), seamMat());
      g.add(stub);
      break;
    }
  }
  g.userData.kind = 'machineProp';
  g.userData.machinePropId = id;
  return g;
}
