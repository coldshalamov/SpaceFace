// Astra-authored membrane, organ and connective rootlet forms. The fauna
// builder owns their shared cache and each cyst's materials and motion.
import * as THREE from 'three';

const ROOTLET_COUNT = 5;
const SAC_MAX_X = 1;
const SAC_MAX_Y = 1.25;
const SAC_MAX_Z = 0.9749279022216797;

function smoothCoincidentNormals(geometry) {
  geometry.computeVertexNormals();
  const positions = geometry.attributes.position;
  const normals = geometry.attributes.normal;
  const groups = new Map();
  for (let i = 0; i < positions.count; i += 1) {
    const key = [positions.getX(i), positions.getY(i), positions.getZ(i)]
      .map(value => Math.round(value * 1e6)).join(',');
    let group = groups.get(key);
    if (!group) groups.set(key, group = { ids: [], sum: new THREE.Vector3() });
    group.ids.push(i);
    group.sum.add(new THREE.Vector3(normals.getX(i), normals.getY(i), normals.getZ(i)));
  }
  for (const { ids, sum } of groups.values()) {
    sum.normalize();
    for (const i of ids) normals.setXYZ(i, sum.x, sum.y, sum.z);
  }
  normals.needsUpdate = true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

// Clamp uniformly per axis about the origin so the 5 radial bosses stay
// coaxial with the fauna builder's rootlet azimuths a_k = k * 2π/5.
function clampOriginBounds(geometry, maxX, maxY, maxZ) {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const absX = Math.max(Math.abs(box.min.x), Math.abs(box.max.x));
  const absY = Math.max(Math.abs(box.min.y), Math.abs(box.max.y));
  const absZ = Math.max(Math.abs(box.min.z), Math.abs(box.max.z));
  const sx = absX > maxX ? maxX / absX : 1;
  const sy = absY > maxY ? maxY / absY : 1;
  const sz = absZ > maxZ ? maxZ / absZ : 1;
  if (sx < 1 || sy < 1 || sz < 1) {
    geometry.scale(sx, sy, sz);
  }
}

export function createLanternSacGeometry() {
  // 40 width segments = 8 per lobe so all 5 ridge crests, 5 valleys, and +X/+Z/-X/-Z lie on exact meridians;
  // 28 height segments smooth the grazing rear rib valley without crossing 4,200 total tris.
  const widthSegs = 40;
  const heightSegs = 28;
  const geometry = new THREE.SphereGeometry(1, widthSegs, heightSegs);
  const positions = geometry.attributes.position;
  const skin = new THREE.Uint8BufferAttribute(new Uint8Array(positions.count * 4), 4, true);
  geometry.setAttribute('color', skin);
  for (let i = 0; i < positions.count; i += 1) {
    const ix = i % (widthSegs + 1);
    const iy = Math.floor(i / (widthSegs + 1));
    const theta = (iy / heightSegs) * Math.PI;
    // Derive longitude from grid indices to guard poles and guarantee exact seam welding.
    const phiSphere = ((ix === widthSegs ? 0 : ix) / widthSegs) * Math.PI * 2;
    const az = Math.PI - phiSphere;
    const s = (iy === 0 || iy === heightSegs) ? 0 : Math.sin(theta);
    const c = iy === 0 ? 1 : (iy === heightSegs ? -1 : Math.cos(theta));

    // Tensioned lantern bell profile: taut domed crown curving cleanly down into the basal collar.
    const baseRadius = 0.785 + 0.055 * s - 0.025 * Math.max(0, -c);

    // Five sculpted longitudinal tendon ribs aligned to rootlet azimuths a_k = k * 2π/5,
    // softly rounded (power 1.65) with C1-smooth crown fade to eliminate grazing banding.
    const ribAngle = ROOTLET_COUNT * az;
    const ribCrest = (0.5 + 0.5 * Math.cos(ribAngle)) ** 1.65;
    // Dense tendons surround a thin window into the organ. Pigment and
    // transmission follow the same bosses as the relief, including at the seam.
    const vein = s * ribCrest;
    const cuff = Math.max(0, -c) ** 2;
    const pigment = .61 - .43 * vein - .29 * cuff;
    skin.setXYZW(i, pigment + .09 * vein, pigment, pigment * .95,
      Math.min(1, .38 + .59 * vein + .57 * cuff + .12 * s));
    const ribWave = ribCrest * 2 - 1;
    const crownT = Math.min(1, theta / 0.72);
    const crownFade = 0.36 + 0.64 * crownT * crownT * (3 - 2 * crownT);
    const ribEnv = (0.112 * (s ** 1.10) + 0.050 * s * Math.exp(-(((theta - 2.44) / 0.48) ** 2))) * crownFade;

    // Strong +Z anterior hood with paired brow cheeks, recessed lantern lens-window bay between
    // the forward ribs, and smooth dorsal (-Z) taper for crisp top-down bearing readability;
    // faded well above the collar so the basal rim stays balanced around all 5 rootlet anchors.
    const antDelta = Math.atan2(Math.sin(az - Math.PI * 0.5), Math.cos(az - Math.PI * 0.5));
    const rearDelta = Math.atan2(Math.sin(az + Math.PI * 0.5), Math.cos(az + Math.PI * 0.5));
    const anteriorHood = 0.115 * s * Math.exp(-((antDelta / 0.88) ** 2))
      * Math.exp(-(((theta - 1.28) / 0.62) ** 2));
    const browCheeks = 0.042 * s * Math.exp(-(((Math.abs(antDelta) - 0.92) / 0.34) ** 2))
      * Math.exp(-(((theta - 1.22) / 0.52) ** 2));
    const lensBay = -0.055 * s * Math.exp(-((antDelta / 0.42) ** 2))
      * Math.exp(-(((theta - 1.48) / 0.40) ** 2));
    const dorsalTaper = -0.175 * s * Math.exp(-((rearDelta / 0.98) ** 2))
      * Math.exp(-(((theta - 1.20) / 0.72) ** 2));

    // Continuous 5-scalloped basal collar at theta ~ 2.52 (y ~ -6.22..-6.56 in group space,
    // R ~ 2.90..3.85) aligned to the rib ends so the fleshy anchor lobes seat flush inside the rim.
    const collarEnv = s * Math.exp(-(((theta - 2.52) / 0.30) ** 2));
    const bossPeak = (0.5 + 0.5 * Math.cos(ribAngle)) ** 2;
    const collarRadial = 0.085 * collarEnv * bossPeak;
    const collarDrop = -0.175 * collarEnv * (0.45 + 0.55 * bossPeak);

    // Vault the underside floor to y = -0.92 (-6.44 in group space) so drift anchor buds rest
    // cleanly inside the scalloped rim with zero grazing speck while charge keeps core clearance.
    const bellyVault = 0.33 * (Math.max(0, -c) ** 3.0);
    const crownLean = 0.11 * s * (((1 + c) * 0.5) ** 1.3);

    const radius = baseRadius + ribEnv * ribWave + anteriorHood + browCheeks + lensBay + dorsalTaper + collarRadial;
    const xDir = -Math.cos(phiSphere) * s;
    const zDir = Math.sin(phiSphere) * s;
    positions.setXYZ(i, xDir * radius, c * SAC_MAX_Y + bellyVault + collarDrop, zDir * radius + crownLean);
  }
  clampOriginBounds(geometry, SAC_MAX_X, SAC_MAX_Y, SAC_MAX_Z);
  geometry.name = 'Astra_Lantern_LayeredSac_v7';
  return smoothCoincidentNormals(geometry);
}

export function createLanternCoreGeometry() {
  // 30 width segments = 6 per flute so all 5 reliefs align to exact meridians.
  const widthSegs = 30;
  const heightSegs = 16;
  const geometry = new THREE.SphereGeometry(1, widthSegs, heightSegs);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i += 1) {
    const ix = i % (widthSegs + 1);
    const iy = Math.floor(i / (widthSegs + 1));
    const theta = (iy / heightSegs) * Math.PI;
    // Pole longitude guard: derive azimuth from grid columns so pole and seam rings never collapse.
    const phiSphere = ((ix === widthSegs ? 0 : ix) / widthSegs) * Math.PI * 2;
    const az = Math.PI - phiSphere;
    const s = (iy === 0 || iy === heightSegs) ? 0 : Math.sin(theta);
    const c = iy === 0 ? 1 : (iy === heightSegs ? -1 : Math.cos(theta));
    const t = (c + 1) * 0.5; // 0 = rounded anchored underside, 1 = glowing upper dome

    // Directional pear/egg ampulla centerline: base sits centered over the 5 rootlet anchors while
    // upper mass leans forward (+Z) into the sac's recessed anterior lens-window bay.
    const y = -0.55 + 1.12 * t;
    const cz = 0.175 * (t ** 1.55);

    // Full lower cradle for rootlet seating, swelling smoothly into a plump forward lantern bulb.
    const rBase = 0.405 + 0.060 * Math.exp(-(((t - 0.58) / 0.30) ** 2));

    // Gentle 5-flute relief echoes the sac's ribs; bold +Z luminous bulge and pinched -Z dorsal
    // tail create unmistakable top-down facing without cranking emission.
    const flute = 1 + 0.042 * s * Math.cos(ROOTLET_COUNT * az);
    const antDelta = Math.atan2(Math.sin(az - Math.PI * 0.5), Math.cos(az - Math.PI * 0.5));
    const rearDelta = Math.atan2(Math.sin(az + Math.PI * 0.5), Math.cos(az + Math.PI * 0.5));
    const antCore = 0.22 * s * Math.exp(-((antDelta / 0.85) ** 2))
      * Math.exp(-(((t - 0.60) / 0.34) ** 2));
    const rearCore = -0.20 * s * Math.exp(-((rearDelta / 0.82) ** 2))
      * Math.exp(-(((t - 0.64) / 0.30) ** 2));
    const rx = rBase * s * 0.86 * flute * (1 + rearCore * 0.65);
    const rz = rBase * s * 1.05 * flute * (1 + antCore + rearCore);
    positions.setXYZ(i, -Math.cos(phiSphere) * rx, y, cz + Math.sin(phiSphere) * rz);
  }
  geometry.name = 'Astra_Lantern_InnerOrgan_v6';
  return smoothCoincidentNormals(geometry);
}

export function createLanternRootletGeometry() {
  const widthSegs = 12;
  const heightSegs = 9;
  const geometry = new THREE.SphereGeometry(1, widthSegs, heightSegs);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i += 1) {
    const ix = i % (widthSegs + 1);
    const iy = Math.floor(i / (widthSegs + 1));
    const theta = (iy / heightSegs) * Math.PI;
    const phiSphere = ((ix === widthSegs ? 0 : ix) / widthSegs) * Math.PI * 2;
    const az = Math.PI - phiSphere;
    const c = iy === 0 ? 1 : (iy === heightSegs ? -1 : Math.cos(theta));
    const t = (c + 1) * 0.5;
    const lin = 1 - iy / heightSegs;
    // Slight cosine bias spaces both rounded pole caps smoothly with zero degenerate triangles.
    const v = 0.55 * lin + 0.45 * t; // 0 = blunt rounded anchor bud (-1.98), 1 = core neck (+1.00)
    // Short 2.98-unit fleshy anchor lobe: eliminates acute /\ crossing, flee/charge spike stabs,
    // and grazing underside specks by terminating cleanly inside the vaulted scalloped rim (-6.33 vs -6.44).
    const y = -1.98 + 2.98 * v;

    // Broad flared attachment collar flush around y = 0 (v ~ 0.664), smoothly tethered waist
    // (v ~ 0.41, y ~ -0.76), and gently swelling rounded anchor bud (v ~ 0.19, y ~ -1.41).
    const neckBase = 0.265;
    const collarFlare = 0.180 * Math.exp(-(((v - 0.664) / 0.16) ** 2));
    const waistPinch = -0.025 * Math.exp(-(((v - 0.41) / 0.14) ** 2));
    const anchorBulb = 0.095 * Math.exp(-(((v - 0.19) / 0.13) ** 2));
    const topCap = v > 0.84 ? Math.sqrt(Math.max(0, 1 - (((v - 0.84) / 0.16) ** 2))) : 1;
    const tipCap = v < 0.16 ? Math.sqrt(Math.max(0, 1 - (((0.16 - v) / 0.16) ** 2))) : 1;
    const flute = 1 + 0.075 * Math.sin(Math.PI * v) * Math.cos(ROOTLET_COUNT * az);
    const radius = (iy === 0 || iy === heightSegs)
      ? 0
      : (neckBase + collarFlare + waistPinch + anchorBulb) * topCap * tipCap * flute;

    // Stay coaxial on (0, y, 0): because k=1/4 and k=2/3 differ only in rx sign, any local Z
    // offset moves one side inward toward Z=0 and cuts pair clearance.
    positions.setXYZ(i, -Math.cos(phiSphere) * radius, y, Math.sin(phiSphere) * radius);
  }
  geometry.name = 'Astra_Lantern_ConnectiveRootlet_v8';
  return smoothCoincidentNormals(geometry);
}
