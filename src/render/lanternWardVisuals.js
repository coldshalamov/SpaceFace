// Lantern Ward's authored civic machinery. Procedural source is intentional:
// these are the production bodies, not placeholders for a missing GLB. The
// canonical visual factory mounts them; its lifecycle owns their GPU resources.
// No light, particle loop, inventory, physics or simulation clock lives here.
import * as THREE from 'three';
import { mergeCompatibleGeometries } from './geometryMerge.js';
import { wardStamping, stampWardBatch, plate } from './lanternWardStamping.js';
import { computePlainFloat32Bounds } from './packageCpuDetach.js';
import {
  LANTERN_WARD_ID, LANTERN_WARD_ASSET_VERSION, LANTERN_WARD_BODY_CONTRACTS,
} from '../data/lanternWardLayout.js';
import { installIllustratedSurface } from './illustratedSurface.js';
import { PORT_FINISH } from './look.js';
import { stampSharedMaterialRole, SHARED_MATERIAL_ROLE } from './sharedMaterialRoles.js';
import { freezeStaticChildMatrices } from './staticChildMatrices.js';
import { attachWardDistance, wardSilhouette } from './lanternWardDistance.js';

const TAU = Math.PI * 2;
const clamp = n => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
const smooth = n => { n = clamp(n); return n * n * (3 - 2 * n); };
const PHASES = new Set(['waiting', 'approach', 'brace', 'connect', 'finish', 'retreat', 'damaged']);
const Y_AXIS = new THREE.Vector3(0, 1, 0);

export function isLanternWardBody(entity) {
  const d = entity?.data;
  return !!entity && entity.alive !== false && d?.lanternWardId === LANTERN_WARD_ID
    && Object.hasOwn(LANTERN_WARD_BODY_CONTRACTS, d.lanternWardRole)
    && typeof d.worldRecordId === 'string' && d.worldRecordId.length > 0;
}

/** All articulation derives from committed work progress; a frozen job freezes its pose. */
export function lanternWardVisualPose(data, out = {}) {
  const phase = PHASES.has(data?.lanternWardPhase) ? data.lanternWardPhase : 'waiting';
  const progress = smooth(clamp(data?.lanternWardProgress01));
  out.phase = phase;
  out.progress = progress;
  out.damage = clamp(data?.lanternWardDamage01);
  out.lit = data?.lanternWardLit === true && out.damage < 0.65;
  out.worker = data?.lanternWardWorkerPresent === true && phase !== 'damaged';
  out.clamp = clamp(data?.lanternWardClamp01);
  out.arm = phase === 'approach' ? progress * 0.4
    : phase === 'brace' ? 0.4 + progress * 0.6
      : phase === 'connect' || phase === 'finish' ? 1
        : phase === 'retreat' ? 1 - progress : 0;
  out.contact = phase === 'connect' || phase === 'finish';
  out.shutter = data?.lanternWardRepaired === true ? 1 : 0;
  return out;
}

function material(name, color, roughness, metalness, emission = 0) {
  const m = new THREE.MeshStandardMaterial({ color, roughness, metalness,
    emissive: emission ? color : 0x000000, emissiveIntensity: emission });
  // A lens reflects a little of the key even when powered. A full white
  // diffuse layer underneath the emission washed out the brass around it.
  if (emission) m.color.multiplyScalar(PORT_FINISH.lensReflectance);
  if (name === 'painted_hull' || name === 'reused_enamel') m.envMapIntensity = PORT_FINISH.environment;
  m.name = `LanternWard_${name}`;
  m.userData.spacefaceFinish = 'forge-v1';
  m.userData.spacefaceMaterialRole = emission ? 'signal' : name === 'machinery' ? 'mechanical' : 'hull';
  stampSharedMaterialRole(m, SHARED_MATERIAL_ROLE.STATION);
  installIllustratedSurface(m);
  return m;
}

// Private materials prevent one damaged receiver dimming a sibling lamp. Static
// fine hardware is merged by finish, so rivets do not each become a draw call.
function palette(whiteSide = false, quiet = false) {
  return {
    hull: material('painted_hull', whiteSide ? 0x8dabb7 : quiet ? 0x3e585c : 0x45676a, PORT_FINISH.roughness, 0.18),
    cream: material('reused_enamel', quiet ? 0x84938e : 0xc6bda4, PORT_FINISH.roughness, 0.12),
    ochre: material('safety_ochre', quiet ? 0x887758 : 0xbf8242, 0.62, 0.18),
    dark: material('machinery', 0x202c33, 0.6, 0.45),
    metal: material('bare_metal', quiet ? 0x6c7f83 : 0x8b9799, 0.5, 0.72),
    brass: material('family_brass', 0xe3bf76, 0.55, 0.38),
    warm: material('civic_lamp', 0xffc78a, 0.5, 0.08, PORT_FINISH.window),
    glass: material('frosted_globe', 0xbfc8b7, 0.34, 0.08),
    distant: Object.assign(material('distant_enamel', 0xffffff, PORT_FINISH.roughness, 0.2),
      { vertexColors: true, envMapIntensity: PORT_FINISH.environment }),
  };
}

function markGeometry(g, name) {
  g.name = `LanternWard_${name}`;
  if (!computePlainFloat32Bounds(g)) g.computeBoundingSphere();
  g.setAttribute('sfHullPosition', g.attributes.position.clone());
  return g;
}

// Grime collects under the stamped lips. Keep the upper enamel and chipped
// shoulders brighter, with a little warm oxidation in the sheltered faces.
function weatherEnamel(g) {
  const { position, normal } = g.attributes;
  const colors = new Uint8Array(position.count * 3);
  for (let i = 0; i < position.count; ++i) {
    const x = Math.round(position.getX(i) * 13), z = Math.round(position.getZ(i) * 13);
    const wear = (Math.imul(x, 1039) ^ Math.imul(z, 701)) & 31;
    const light = 155 + 53 * normal.getY(i) + wear;
    colors[i * 3] = light + 15;
    colors[i * 3 + 1] = light;
    colors[i * 3 + 2] = light - (wear < 6 ? 32 : 10);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3, true));
}

function batch(root, materials, prefix) {
  const { bins, take, die } = wardStamping();
  const transform = new THREE.Matrix4();
  const silhouette = wardSilhouette(prefix, materials);
  const position = new THREE.Vector3(), rotation = new THREE.Euler(), quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3(1, 1, 1);
  function add(g, finish, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, length, height, width) {
    position.set(x, y, z); rotation.set(rx, ry, rz); quaternion.setFromEuler(rotation);
    transform.compose(position, quaternion, scale);
    silhouette?.take(g, finish, transform, length, height, width);
    take(finish, g, transform);
  }
  return {
    add,
    box(finish, x, y, z, length, height, width, ry = 0, bevel = 0.16) {
      const g = die(`p/${length}/${height}/${width}/${bevel}`, () => plate(length, height, width, bevel));
      add(g, finish, x, y, z, 0, ry, 0, length, height, width);
    },
    cylinder(finish, x, y, z, radiusTop, radiusBottom, height, rz = 0, segments = 12) {
      const g = die(`c/${radiusTop}/${radiusBottom}/${height}/${segments}`,
        () => new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments));
      add(g, finish, x, y, z, 0, 0, rz);
    },
    ring(finish, x, y, z, radius, tube, rx = Math.PI / 2, ry = 0, arc = TAU) {
      const g = die(`t/${radius}/${tube}/${arc}`, () => {
        // The small pressed pipe straps have a square cross section. Stamp
        // half straps from the same die resolution as their full collars.
        if (radius < 0.6 && tube < 0.1) return new THREE.TorusGeometry(radius, tube, 4, Math.ceil(16 * arc / TAU), arc);
        return new THREE.TorusGeometry(radius, tube, 5, radius < 1 ? 16 : 24, arc);
      });
      add(g, finish, x, y, z, rx, ry, 0);
    },
    flush() {
      const far = silhouette?.finish();
      for (const [finish, parts] of bins) {
        const g = stampWardBatch(parts);
        if (finish === 'cream' || finish === 'hull') {
          weatherEnamel(g);
          materials[finish].vertexColors = true;
        }
        markGeometry(g, `${prefix}_${finish}`);
        const mesh = new THREE.Mesh(g, materials[finish]);
        mesh.name = `${prefix}_${finish}`;
        if (far && silhouette.replaces(finish)) mesh.userData.wardDetail = 'near';
        mesh.castShadow = mesh.receiveShadow = true;
        root.add(mesh);
      }
      if (far) {
        const name = prefix + '_Distant';
        const mesh = new THREE.Mesh(markGeometry(far, name), materials.distant);
        mesh.name = name;
        mesh.userData.wardDetail = 'far';
        mesh.visible = false;
        mesh.receiveShadow = true;
        root.add(mesh);
      }
      bins.clear();
    },
  };
}

function movingGroup(root, name, x, y, z) {
  const group = new THREE.Group(); group.name = name;
  group.position.set(x, y, z); group.userData.animated = true;
  root.add(group);
  return group;
}

function socket(root, name, coordinates) {
  const s = new THREE.Object3D(); s.name = `SOCKET_${name}`;
  s.position.fromArray(coordinates); s.userData.spacefaceSocket = true;
  root.add(s);
  return s;
}

function bolts(b, x, y, z, length, width, count = 4) {
  for (let i = 0; i < count; i++) for (const side of [-1, 1]) {
    b.cylinder('metal', x - length / 2 + i * length / (count - 1), y, z + side * width / 2, 0.13, 0.13, 0.1, 0, 6);
  }
}

// Right-angle steel gusset with sniped hypotenuse corners; right angle sits at
// (0,0), bottom leg extends along +X, back leg rises along +Y, centered in Z.
function gussetPlate(length, height, thickness, bevel = 0.025, flipY = false) {
  const r = Math.min(bevel, length * 0.12, height * 0.12, thickness * 0.24);
  const l = Math.max(0.04, length - 2 * r), h = Math.max(0.04, height - 2 * r);
  const tipL = Math.min(l * 0.2, 0.16), tipH = Math.min(h * 0.2, 0.16);
  const s = new THREE.Shape();
  s.moveTo(0, 0); s.lineTo(l, 0); s.lineTo(l, tipH); s.lineTo(tipL, h); s.lineTo(0, h); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, {
    depth: Math.max(0.02, thickness - 2 * r),
    bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelSegments: 1, steps: 1, curveSegments: 1,
  });
  g.translate(r, r, -(thickness - 2 * r) / 2);
  if (flipY) g.rotateX(Math.PI);
  return g;
}

function beveledGusset(b, finish, x, y, z, length, height, thickness, ry = 0, bevel = 0.025, flipY = false) {
  b.add(gussetPlate(length, height, thickness, bevel, flipY), finish, x, y, z, 0, ry, 0);
}

// Every lit civic surface sits inside a chamfered dark bezel with framed cheeks
// (and optional rear visor hood) so no emissive lens appears pasted on top.
function recessedLamp(b, x, yBottom, z, length, width, options = {}) {
  const {
    height = 0.28, ry = 0, wall = 0.14, lensHeight = 0.12,
    bezel = 'dark', lens = 'warm', rearHood = 0,
    cheekExtra = 0, cheekWidth = 0,
  } = options;
  const c = Math.cos(ry), s = Math.sin(ry);
  const place = (finish, lx, ly, lz, l, h, w, bev = 0.025) => {
    const wx = x + lx * c + lz * s;
    const wz = z - lx * s + lz * c;
    b.box(finish, wx, yBottom + ly, wz, l, h, w, ry, bev);
  };
  const baseH = Math.max(0.08, height - lensHeight);
  place(bezel, 0, baseH / 2, 0, length, baseH, width, Math.min(0.04, baseH * 0.2));
  const rimH = height - baseH + cheekExtra;
  const rimY = baseH + rimH / 2;
  const cW = cheekWidth > 0 ? cheekWidth : wall;
  const innerL = Math.max(0.1, length - 2 * cW);
  const innerW = Math.max(0.1, width - 2 * wall);
  for (const side of [-1, 1]) {
    place(bezel, side * (length / 2 - cW / 2), rimY, 0, cW, rimH, width, Math.min(0.025, cW * 0.2));
  }
  for (const side of [-1, 1]) {
    place(bezel, 0, baseH + (height - baseH) / 2, side * (width / 2 - wall / 2), innerL, height - baseH, wall, Math.min(0.02, wall * 0.2));
  }
  const lh = Math.max(0.04, lensHeight - 0.03);
  place(lens, 0, baseH + lh / 2, 0, Math.max(0.08, innerL - 0.02), lh, Math.max(0.08, innerW - 0.02), 0.015);
  if (rearHood > 0) {
    place(bezel, 0, height + rearHood / 2 - 0.02, -(width / 2 - wall * 0.6), length, rearHood, wall * 1.4, 0.02);
  }
}

// Cheek-plate clevis saddle grounding a tow eye or cap bail ring via real ears,
// base mounting pad, and cross-pin boss.
function clevisEye(b, x, y, z, radius, tube, options = {}) {
  const {
    axis = 'x', finish = 'metal', cheekFinish = 'dark',
    dir = 1, baseY = y - 0.28, saddleWidth = radius * 1.35, earLen = radius * 1.3,
  } = options;
  if (axis === 'x') {
    b.ring(finish, x, y, z, radius, tube, Math.PI / 2, 0);
    const padH = Math.max(0.12, y - tube * 0.55 - baseY);
    if (dir === 0) {
      b.box(cheekFinish, x, baseY + padH / 2, z, saddleWidth, padH, saddleWidth, 0, 0.05);
      for (const side of [-1, 1]) {
        b.box(cheekFinish, x, y + side * (tube * 0.85), z, radius * 1.6, 0.16, 0.55, 0, 0.03);
        b.cylinder('metal', x + side * radius * 0.62, baseY + padH + 0.04, z, 0.09, 0.09, 0.08, 0, 6);
      }
      b.cylinder(finish, x, y, z, 0.24, 0.24, tube * 2.5, 0, 8);
    } else {
      const rootX = x - dir * radius * 0.72;
      for (const side of [-1, 1]) {
        b.box(cheekFinish, rootX, y + side * (tube * 0.92), z, earLen, 0.2, saddleWidth, 0, 0.04);
      }
      b.box(cheekFinish, x - dir * (radius * 0.98), baseY + (y - baseY) / 2, z, radius * 0.9, Math.max(0.24, y - baseY + tube * 1.4), saddleWidth * 1.08, 0, 0.05);
      b.cylinder(finish, x - dir * radius * 0.78, y, z, 0.2, 0.2, tube * 2.9, 0, 8);
    }
  } else {
    // Vertical bail loop lying in XY plane seated onto baseY with twin side cheeks.
    b.ring(finish, x, y, z, radius, tube, 0, 0);
    const baseH = Math.max(0.12, (y - radius * 0.65) - baseY);
    b.box(cheekFinish, x, baseY + baseH / 2, z, radius * 2.1, baseH, tube * 3.1, 0, 0.04);
    for (const side of [-1, 1]) {
      b.box(cheekFinish, x + side * radius * 0.92, baseY + (y - baseY) * 0.52, z, 0.26, Math.max(0.32, y - baseY), tube * 2.5, 0, 0.04);
    }
    b.add(new THREE.CylinderGeometry(0.13, 0.13, tube * 3.6, 8), finish, x, y - radius * 0.78, z, Math.PI / 2, 0, 0);
  }
}

// Structural post with bolted square baseplate seated cleanly on yBottom.
function flangedPost(b, x, yBottom, z, width, height, depth = width, options = {}) {
  const {
    postFinish = 'dark', plateFinish = 'metal',
    platePad = 0.24, plateH = 0.14, collar = false,
  } = options;
  const pW = width + platePad * 2, pD = depth + platePad * 2;
  b.box(plateFinish, x, yBottom + plateH / 2, z, pW, plateH, pD, 0, Math.min(0.035, plateH * 0.25));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.cylinder('metal', x + sx * (pW / 2 - 0.1), yBottom + plateH + 0.035, z + sz * (pD / 2 - 0.1), 0.065, 0.065, 0.07, 0, 6);
  }
  const shaftH = Math.max(0.1, height - plateH);
  b.box(postFinish, x, yBottom + plateH + shaftH / 2, z, width, shaftH, depth, 0, Math.min(0.04, width * 0.14));
  if (collar) {
    b.box(plateFinish, x, yBottom + height - 0.08, z, width + 0.18, 0.14, depth + 0.18, 0, 0.025);
  }
}

// Grounded pipe saddle clamp with bolted foot and clamping arch strap; optionally
// adds a bolted mid-span flange collar.
function pipeSaddle(b, x, deckY, z, pipeY, pipeRadius, options = {}) {
  const { footFinish = 'dark', strapFinish = 'metal', flange = false } = options;
  const rise = Math.max(0.1, pipeY - pipeRadius * 0.22 - deckY);
  const footW = pipeRadius * 2.15;
  b.box(footFinish, x, deckY + 0.07, z, 0.56, 0.14, footW + 0.26, 0, 0.025);
  b.box(footFinish, x, deckY + 0.14 + (rise - 0.14) / 2, z, 0.38, Math.max(0.08, rise - 0.14), footW * 0.88, 0, 0.02);
  b.ring(strapFinish, x, pipeY, z, pipeRadius + 0.055, 0.065, 0, Math.PI / 2, Math.PI);
  for (const side of [-1, 1]) {
    b.cylinder('metal', x, deckY + 0.16, z + side * (footW / 2 + 0.02), 0.055, 0.055, 0.06, 0, 6);
  }
  if (flange) {
    b.ring(strapFinish, x, pipeY, z, pipeRadius + 0.11, 0.095, 0, Math.PI / 2);
  }
}

// The household's three hand-cut strokes are broad, raised hardware on exposed
// top faces. Keep the same proportions on the portable lamp and both seats;
// their identity must survive the ordinary camera and the coarse LOD.
function familyMark(root, materials, x, y, z, scale = 1) {
  const b = batch(root, materials, 'Family_Three_Brass_Strokes');
  for (let i = -1; i <= 1; i++) {
    b.box('brass', x + i * 1.4 * scale, y, z,
      0.9 * scale, 0.18 * scale, 2.8 * scale, -0.1, 0.04 * scale);
  }
  b.flush();
}

function receiverRim() {
  // A real annular plate with a broad top face and an open center. Its dark
  // recessed floor stays below the lamp foot; no cosmetic lamp fills the cup.
  const shape = new THREE.Shape(); shape.absarc(0, 0, 4.5, 0, TAU, false);
  const hole = new THREE.Path(); hole.absarc(0, 0, 3.4, 0, TAU, true);
  shape.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.42,
    bevelEnabled: true, bevelSize: 0.1, bevelThickness: 0.1, bevelSegments: 1,
    curveSegments: 16, steps: 1 });
  g.rotateX(-Math.PI / 2); g.translate(0, -0.21, 0);
  return g;
}

function cradle(root, materials) {
  const b = batch(root, materials, 'Cradle_Fixed');
  for (const side of [-1, 1]) {
    if (side < 0) {
      // A real open work face: the household lamp can leave the retained well
      // diagonally. No invisible rail remains across this painted opening.
      b.box('dark', -8.7, 0, -6.3, 9.4, 2.4, 4.8, 0, 0.28);
      b.box('hull', -8.6, 1.3, -6.3, 9.1, 0.55, 4.35, 0, 0.12);
      b.box('dark', 12.6, 0, -6.3, 1.6, 2.4, 4.8, 0, 0.16);
      b.box('cream', 12.6, 1.3, -6.3, 1.5, 0.55, 4.35, 0, 0.08);
      b.box('ochre', -4.3, 1.66, -6.3, 0.55, 0.18, 4.2, 0, 0.04);
      // Lower keel skirt & outer rubbing strake on the port rail.
      b.box('dark', -8.7, -1.32, -6.3, 9.0, 0.28, 4.3, 0, 0.08);
      b.box('metal', -8.7, -0.35, -8.76, 8.8, 0.34, 0.26, 0, 0.05);
      // Cantilevered bearing collar extending solidly from port rail (-4.0) to pivot (-2.4, 1.3, -4.5).
      b.box('dark', -3.65, 1.02, -4.55, 3.0, 0.78, 1.32, 0, 0.08);
      b.box('metal', -3.15, 1.18, -4.5, 2.35, 0.44, 1.08, 0, 0.05);
      b.cylinder('metal', -2.4, 1.3, -4.5, 0.88, 0.94, 0.62, 0, 12);
      b.cylinder('dark', -2.4, 1.64, -4.5, 0.62, 0.62, 0.12, 0, 10);
      beveledGusset(b, 'dark', -4.0, 0.65, -4.5, 1.25, 0.92, 0.28, 0);
      beveledGusset(b, 'metal', -4.0, 0.05, -4.5, 1.15, 0.65, 0.24, 0);
    } else {
      b.box('dark', -0.6, 0, 6.3, 25.6, 2.4, 4.8, 0, 0.28);
      b.box('hull', 0.9, 1.3, 6.3, 20.7, 0.55, 4.35, 0, 0.12);
      b.box('ochre', 6.3, 1.66, 6.3, 6.5, 0.18, 4.2, 0.035, 0.04);
      // Lower keel skirt, outer rubbing strake, and starboard bearing boss.
      b.box('dark', -0.6, -1.32, 6.3, 25.0, 0.28, 4.3, 0, 0.08);
      b.box('metal', -0.6, -0.35, 8.76, 24.4, 0.34, 0.26, 0, 0.05);
      b.cylinder('metal', -2.4, 1.3, 4.5, 0.88, 0.94, 0.62, 0, 12);
      b.cylinder('dark', -2.4, 1.64, 4.5, 0.62, 0.62, 0.12, 0, 10);
      beveledGusset(b, 'dark', -2.4, 0.65, 3.9, 0.9, 0.65, 0.26, -Math.PI / 2);
      for (const gx of [-6.0, 0.0, 6.0]) {
        beveledGusset(b, 'dark', gx, -0.85, 3.9, 0.95, 0.9, 0.28, -Math.PI / 2);
      }
    }
    // Former engine-bell lips with inner throat cones & 4 radial struts.
    b.ring('metal', -11.8, 0.3, side * 6.3, 2.0, 0.26, 0, Math.PI / 2);
    b.ring('dark', -12.32, 0.3, side * 6.3, 1.82, 0.15, 0, Math.PI / 2);
    b.cylinder('dark', -11.9, 0.3, side * 6.3, 1.6, 1.15, 1.7, Math.PI / 2);
    b.cylinder('metal', -12.22, 0.3, side * 6.3, 0.98, 1.48, 0.95, Math.PI / 2, 12);
    b.cylinder('dark', -11.68, 0.3, side * 6.3, 0.52, 0.72, 0.42, Math.PI / 2, 8);
    for (let s = 0; s < 4; s++) {
      const a = s * Math.PI / 2;
      const sy = 0.3 + Math.sin(a) * 1.38;
      const sz = side * 6.3 + Math.cos(a) * 1.38;
      b.add(plate(0.22, 0.22, 0.92, 0.03), 'metal', -12.05, sy, sz, -a, 0, 0);
    }
    // Side rail brackets grounded with underside knees.
    for (let i = 0; i < (side < 0 ? 1 : 4); i++) {
      const bx = -6.8 + i * 3.8;
      b.box('metal', bx, 1.8, side * 7.4, 0.34, 0.22, 1.45, 0, 0.03);
      beveledGusset(b, 'dark', bx, 1.25, side * 8.15, 0.52, 0.48, 0.22, side > 0 ? Math.PI / 2 : -Math.PI / 2);
    }
    // Marker lamps housed in chamfered dark bezels + low rear hoods.
    const mx = side < 0 ? 12.6 : 10.8;
    b.box('cream', mx, 1.7, side * 6.3, 1.15, 0.24, 3.2, 0, 0.06);
    recessedLamp(b, side < 0 ? 12.6 : 11.0, 1.82, side * 6.3, 0.96, 2.25,
      { height: 0.32, wall: 0.14, lensHeight: 0.16, rearHood: 0.08 });
  }
  b.box('hull', -10.8, -0.1, 0, 4.2, 2.2, 12.6, 0, 0.22);
  b.box('dark', -10.8, -1.32, 0, 3.8, 0.26, 12.0, 0, 0.08);
  b.box('metal', -8.4, -0.3, 0, 0.7, 1, 12.3);
  for (const bz of [-3.8, 0, 3.8]) {
    beveledGusset(b, 'dark', -8.05, -0.82, bz, 1.35, 1.0, 0.32, 0);
  }
  // Heavy flanged keel & cross-frame grounding the lamp seat cleanly to rails & bulkhead.
  b.box('dark', 1.1, -0.78, 0, 19.4, 0.54, 1.45, 0, 0.08);
  b.box('metal', 1.1, -0.45, 0, 19.4, 0.12, 1.9, 0, 0.03);
  b.box('metal', 1.1, -1.11, 0, 19.4, 0.12, 1.9, 0, 0.03);
  b.box('dark', 0, -0.78, 2.1, 1.35, 0.52, 4.4, 0, 0.06);
  b.box('metal', 0, -0.45, 2.1, 1.75, 0.12, 4.3, 0, 0.03);
  b.box('dark', -4.6, -0.78, -2.0, 1.1, 0.52, 4.2, 0, 0.06);
  b.box('metal', -4.6, -0.45, -2.0, 1.5, 0.12, 4.1, 0, 0.03);
  // Seat plate, grounded pedestal skirt, barrel, rings & 3 matching inward shoulder pads.
  b.box('dark', 0, -0.7, 0, 7, 0.65, 7);
  b.cylinder('dark', 0, -0.92, 0, 3.9, 4.2, 0.44, 0, 20);
  b.cylinder('metal', 0, -0.18, 0, 3.45, 3.62, 0.48, 0, 20);
  b.ring('metal', 0, 0.1, 0, 3.55, 0.34);
  b.ring('ochre', 0, 0.13, 0, 2.9, 0.12);
  for (let i = 0; i < 3; i++) {
    const a = i * TAU / 3;
    const cx = Math.cos(a), cz = Math.sin(a);
    b.box('cream', cx * 2.6, 0.24, cz * 2.6, 0.78, 0.46, 0.62, -a, 0.05);
    b.box('ochre', cx * 2.48, 0.48, cz * 2.48, 0.56, 0.14, 0.46, -a, 0.025);
    beveledGusset(b, 'dark', cx * 3.6, -0.44, cz * 3.6, 0.95, 0.48, 0.28, -a);
  }
  // Centerline tow eyes grounded in cheek-plate clevises matching tow_point / tow_rear.
  // Starboard bow strut embeds into the continuous south rail; port cheek arm bridges
  // straight from the ochre nose to the isolated north mouth block without entering the cut.
  b.box('metal', 11.7, 0.1, 2.9, 6.5, 0.9, 0.8, 0.69);
  b.box('dark', 12.6, 0.05, -2.75, 1.48, 1.12, 3.3, 0, 0.08);
  b.box('hull', 12.6, 0.68, -2.75, 1.44, 0.42, 3.1, 0, 0.06);
  b.box('metal', 12.6, 0.94, -2.8, 0.56, 0.14, 2.85, 0, 0.025);
  b.box('metal', 12.6, 0.4, -3.92, 1.66, 1.48, 0.28, 0, 0.04);
  b.box('metal', 12.6, 0.24, -1.62, 1.62, 1.22, 0.26, 0, 0.04);
  beveledGusset(b, 'metal', 12.6, 0.82, -4.15, 1.05, 0.46, 0.34, -Math.PI / 2);
  for (const sx of [-1, 1]) {
    b.box('metal', 12.6 + sx * 0.74, -0.32, -2.75, 0.16, 0.28, 3.05, 0, 0.03);
  }
  bolts(b, 12.6, 0.92, -2.75, 1.04, 1.35, 2);
  b.box('ochre', 12.6, 0.05, 0, 4.4, 1.2, 3.2);
  clevisEye(b, 14, 0.3, 0, 0.85, 0.3, { axis: 'x', dir: 1, baseY: -0.55, saddleWidth: 1.5, earLen: 1.25 });
  clevisEye(b, -13.2, 0.3, 0, 0.65, 0.25, { axis: 'x', dir: -1, baseY: -0.55, saddleWidth: 1.35, earLen: 1.05 });
  // Asymmetrical fused switch box seated on plinth with hooded status lamp & conduit
  // stub running directly to SOCKET_service_power (-3.2, 2.2, -3.4).
  b.box('dark', -7.7, 1.62, -4.9, 3.35, 0.18, 2.35, 0, 0.04);
  b.box('cream', -7.7, 2.28, -4.9, 3.1, 1.34, 2.1, 0, 0.12);
  b.box('dark', -7.7, 3.01, -4.9, 2.5, 0.12, 1.5, 0, 0.03);
  recessedLamp(b, -7.5, 3.06, -4.9, 0.88, 0.56, { height: 0.2, wall: 0.1, lensHeight: 0.1, rearHood: 0.06 });
  // Armored power conduit & cantilevered bracket seating SOCKET_service_power.
  b.cylinder('metal', -5.4, 2.2, -4.5, 0.14, 0.14, 2.1, Math.PI / 2, 8);
  b.box('dark', -4.2, 1.82, -4.5, 0.62, 0.92, 0.82, 0, 0.06);
  b.box('dark', -3.65, 2.18, -3.92, 1.05, 0.56, 1.55, 0.38, 0.06);
  b.box('dark', -3.42, 2.2, -3.4, 0.68, 0.72, 0.72, 0, 0.06);
  b.box('metal', -3.2, 2.2, -3.4, 0.22, 0.52, 0.52, 0, 0.04);
  beveledGusset(b, 'metal', -3.85, 1.48, -4.15, 0.72, 0.56, 0.22, -1.1);
  // Fixed pedestal column anchoring Cradle_Swivel_Brace (-6.6, 2.1, -2.8) to bulkhead.
  flangedPost(b, -6.6, 0.96, -2.8, 0.82, 0.86, 0.82, { platePad: 0.26, plateH: 0.16, collar: true });
  b.box('dark', -7.65, 1.02, -2.8, 1.8, 0.42, 0.72, 0, 0.05);
  beveledGusset(b, 'dark', -7.1, 0.98, -2.8, 0.95, 0.62, 0.24, Math.PI);
  // Grounded cable spool with base flange, vertical spindle, cheek cradle & top spider.
  b.box('dark', -9.3, 1.08, 2.6, 2.8, 0.22, 2.8, 0, 0.06);
  b.cylinder('metal', -9.3, 1.58, 2.6, 0.42, 0.46, 0.98, 0, 12);
  b.ring('dark', -9.3, 1.5, 2.6, 1.35, 0.32);
  b.ring('ochre', -9.3, 1.8, 2.6, 1.05, 0.2);
  b.cylinder('dark', -9.3, 2.08, 2.6, 0.62, 0.62, 0.14, 0, 10);
  b.box('metal', -9.3, 1.52, 2.6, 2.75, 0.18, 0.28, 0, 0.03);
  b.box('dark', 4.5, 1.86, 6.3, 6.5, 0.24, 3.9, 0, 0.08);
  // The fasteners share the rail's metal draw. Their spacing stays a scale
  // cue through a close pass without a separate popping LOD or extra mesh.
  bolts(b, -8.6, 1.66, -6.3, 6.4, 3.7, 4);
  bolts(b, 1.2, 1.66, 6.3, 17, 3.7, 7);
  b.flush();
  familyMark(root, materials, 4.5, 2.079, 6.3, 1.1);

  const jaws = [];
  for (const side of [-1, 1]) {
    const jaw = movingGroup(root, `Cradle_Retainer_${side < 0 ? 'Port' : 'Starboard'}`, -2.4, 1.3, side * 4.5);
    const j = batch(jaw, materials, 'Retainer');
    j.cylinder('metal', 0, 0, 0, 0.78, 0.78, 0.72);
    j.cylinder('dark', 0, 0.4, 0, 0.42, 0.42, 0.12, 0, 8);
    j.box('ochre', 2.7, 0.2, -side * 0.5, 5.6, 0.8, 1.05, side * 0.15);
    j.box('metal', 1.6, 0.64, -side * 0.28, 1.9, 0.12, 0.72, side * 0.15, 0.02);
    // Concave clamp shoe: backing cradle + angled inner grip wings cradling the lamp collar.
    j.box('dark', 4.82, 0.22, -side * 1.16, 1.28, 1.02, 0.76, side * 0.12, 0.05);
    j.box('dark', 4.18, 0.22, -side * 1.48, 0.72, 0.94, 0.42, -side * 0.54, 0.04);
    j.box('dark', 5.38, 0.22, -side * 1.42, 0.68, 0.94, 0.42, side * 0.46, 0.04);
    j.box('metal', 4.82, 0.74, -side * 1.16, 1.12, 0.1, 0.68, side * 0.12, 0.02);
    j.box('metal', 4.82, -0.3, -side * 1.16, 1.12, 0.1, 0.68, side * 0.12, 0.02);
    j.box('cream', 3.35, 0.65, -side * 0.58, 1.3, 0.12, 0.7);
    j.flush(); jaws.push({ jaw, side });
  }
  const arm = movingGroup(root, 'Cradle_Swivel_Brace', -6.6, 2.1, -2.8);
  const a = batch(arm, materials, 'Swivel_Brace');
  a.cylinder('metal', 0, 0, 0, 0.65, 0.8, 0.65);
  a.cylinder('dark', 0, 0.38, 0, 0.36, 0.36, 0.12, 0, 8);
  a.box('cream', 2.1, 0.48, 0, 4.4, 0.72, 0.9);
  a.box('dark', 1.9, 0.48, 0, 3.2, 0.26, 1.02, 0, 0.03);
  a.box('metal', 3.9, 0.15, 0, 1.4, 0.55, 0.55);
  a.box('dark', 4.7, 0.05, 0, 0.65, 1.1, 1.4);
  a.box('ochre', 4.98, 0.05, 0, 0.12, 0.82, 1.12, 0, 0.02); a.flush();
  return pose => {
    for (const { jaw, side } of jaws) jaw.rotation.y = -side * (0.62 * (1 - pose.clamp));
    arm.rotation.y = -0.75 + pose.arm * 0.75;
    arm.rotation.z = 0.24 * (1 - pose.arm) - pose.damage * 0.13;
  };
}

function serviceGlass(glass, powered, offColor, intensity) {
  glass.color.setHex(powered ? 0xffdda2 : offColor);
  if (powered) glass.color.multiplyScalar(PORT_FINISH.lensReflectance);
  glass.emissive.setHex(powered ? 0xffba65 : 0x000000);
  glass.emissiveIntensity = powered ? intensity : 0;
}

function turned(profile, segments, start = 0, arc = TAU) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments, start, arc);
}

function lamp(root, materials) {
  const b = batch(root, materials, 'Family_Lamp_Cage');
  b.cylinder('dark', 0, 0.25, 0, 2.25, 2.6, 0.9);
  b.cylinder('cream', 0, 1.05, 0, 2.7, 2.25, 0.7);
  b.ring('metal', 0, 1.45, 0, 3.05, 0.25);
  b.ring('ochre', 0, 1.8, 0, 2.25, 0.16);
  // Lower burner gallery / socket collar (y in [1.40, 2.34]) capturing Family_Globe across damage 0..1.
  b.cylinder('dark', 0, 1.61, 0, 2.18, 2.42, 0.42, 0, 20);
  b.cylinder('cream', 0, 1.96, 0, 1.72, 2.08, 0.32, 0, 20);
  b.cylinder('metal', 0, 2.18, 0, 1.38, 1.68, 0.24, 0, 20);
  b.cylinder('dark', 0, 2.28, 0, 1.24, 1.42, 0.14, 0, 18);
  b.ring('metal', 0, 2.22, 0, 1.42, 0.085);
  // Three radial bayonet key-lugs (r <= 3.35) matching cradle & receiver shoulder pads.
  for (let i = 0; i < 3; i++) {
    const a = i * TAU / 3;
    const cx = Math.cos(a), cz = Math.sin(a);
    b.box('dark', cx * 2.76, 0.62, cz * 2.76, 0.92, 0.56, 0.72, -a, 0.05);
    b.box('cream', cx * 2.9, 0.92, cz * 2.9, 0.68, 0.18, 0.54, -a, 0.03);
    b.box('ochre', cx * 2.86, 1.04, cz * 2.86, 0.46, 0.1, 0.36, -a, 0.02);
  }
  // Upper diffuser cap (y in [6.36, 6.82]) capturing the top of Family_Globe across damage 0..1.
  b.cylinder('dark', 0, 6.42, 0, 1.32, 1.18, 0.14, 0, 18);
  b.cylinder('metal', 0, 6.50, 0, 1.72, 1.28, 0.2, 0, 20);
  b.cylinder('cream', 0, 6.70, 0, 2.25, 1.72, 0.26, 0, 20);
  b.ring('metal', 0, 6.75, 0, 2.25, 0.18);
  b.cylinder('cream', 0, 7.03, 0, 2.65, 2.25, 0.46, 0, 20);
  b.cylinder('dark', 0, 7.31, 0, 2.55, 2.55, 0.14, 0, 20);
  // Cap bail eye grounded on twin cheek-lugs clear of the brass mark.
  clevisEye(b, 0, 7.9, -2.1, 0.52, 0.17, { axis: 'z', baseY: 7.22 });
  // Four cage posts with top/bottom gussets, collar rings, and thin mid-ring.
  b.ring('metal', 0, 4.35, 0, 2.15, 0.09);
  // Rolled shades catch the two shoulders even when the guard collapses.
  const shade = turned([[1.52, -.11], [1.86, -.052], [1.86, .018], [1.51, .14]], 16);
  for (const side of [-1, 1]) {
    b.add(shade, 'metal', 0, 4.35 + side * 1.33, 0, side < 0 ? Math.PI : 0);
  }
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2;
    const cx = Math.cos(a), cz = Math.sin(a);
    b.box('hull', cx * 2.15, 4.25, cz * 2.15, 0.35, 5.2, 0.35, -a, 0.07);
    b.box('metal', cx * 2.3, 2, cz * 2.3, 0.8, 0.38, 0.44, -a);
    b.box('metal', cx * 2.15, 4.35, cz * 2.15, 0.48, 0.32, 0.48, -a, 0.04);
    beveledGusset(b, 'dark', cx * 2.04, 1.62, cz * 2.04, 0.62, 0.64, 0.22, -a + Math.PI);
    beveledGusset(b, 'dark', cx * 2.06, 6.78, cz * 2.06, 0.56, 0.46, 0.22, -a + Math.PI, 0.025, true);
  }
  // Shrouded side service_power plug (x >= -3.36, strictly inside -3.4).
  b.box('dark', -2.74, 2.2, 0, 1.08, 0.88, 0.96, 0, 0.06);
  b.box('dark', -3.02, 2.66, 0, 0.62, 0.12, 0.94, 0, 0.02);
  for (const side of [-1, 1]) {
    b.box('dark', -3.06, 2.2, side * 0.42, 0.54, 0.84, 0.12, 0, 0.02);
  }
  beveledGusset(b, 'dark', -2.28, 1.38, 0, 0.72, 0.48, 0.46, Math.PI);
  b.box('metal', -3.2, 2.2, 0, 0.26, 0.56, 0.56, 0, 0.04);
  // Fixed hinge rib & knuckle anchoring Family_Lamp_Damaged_Guard at (0, 2.3, 2.3).
  b.box('dark', 0, 2.04, 2.12, 0.56, 0.62, 0.52, 0, 0.04);
  b.add(new THREE.CylinderGeometry(0.18, 0.18, 0.54, 10), 'metal', 0, 2.3, 2.3, Math.PI / 2, 0, 0);
  b.flush();
  familyMark(root, materials, 0, 7.47, 0.1);
  // Pressed beacon glass with doubled Fresnel shoulders, a waist beneath
  // the cage ring and socket necks seated even at the shortest damage pose.
  const glass = turned([[1.04, -1.85], [1.12, -1.58], [1.78, -1.17], [1.57, -1.11],
    [1.85, -.67], [1.67, -.6], [1.81, -.2], [1.72, 0], [1.81, .2],
    [1.67, .6], [1.85, .67], [1.57, 1.11], [1.78, 1.17], [1.12, 1.58], [1.04, 1.85]], 16);
  const globe = new THREE.Mesh(markGeometry(glass, 'Family_Globe'), materials.glass);
  globe.name = 'Family_Globe'; globe.position.y = 4.35; globe.scale.y = 1.2;
  globe.castShadow = globe.receiveShadow = true; globe.userData.animated = true; root.add(globe);
  const fracture = movingGroup(root, 'Family_Lamp_Damaged_Guard', 0, 2.3, 2.3);
  const crack = batch(fracture, materials, 'Damaged_Guard');
  crack.add(new THREE.CylinderGeometry(0.22, 0.22, 0.36, 10), 'dark', 0, 0, 0, Math.PI / 2, 0, 0);
  crack.box('dark', 0.4, 1.35, 0, 0.4, 2.7, 0.3, 0, 0.04);
  crack.box('metal', -0.4, 2.5, 0, 1.6, 0.3, 0.3, 0.4, 0.04); crack.flush();
  fracture.visible = false;
  return pose => {
    serviceGlass(materials.glass, pose.lit, pose.damage > 0.65 ? 0x536063 : 0xbfc8b7, 1.3);
    fracture.visible = pose.damage > 0.25;
    fracture.rotation.z = -pose.damage * 0.52;
    globe.scale.y = 1.2 - pose.damage * 0.08;
  };
}

function suitJoint() {
  return turned([[.001, -.114], [.12, -.066], [.12, -.025], [.096, .005],
    [.123, .03], [.105, .084], [.001, .114]], 7);
}

function serviceWorker(root, materials) {
  // 2.15 m suited technician, boots seated flush on the ochre pad (y=1.60 world
  // -> local -0.05). Shoulders follow torso rotation while tool tip stays exact.
  const worker = movingGroup(root, 'Ward_EVA_Technician', 6.4, 1.65, 2.3);
  const torso = movingGroup(worker, 'Worker_Torso', 0, 0.95, 0);
  const body = batch(torso, materials, 'Worker_Body');
  // Core torso, harness belt & shoulder pauldrons.
  body.box('ochre', 0, 0.25, 0, 0.64, 0.84, 0.46, 0, 0.1);
  body.box('dark', 0, 0.28, -0.24, 0.38, 0.42, 0.1, 0, 0.02);
  body.box('cream', 0, 0.35, -0.27, 0.22, 0.22, 0.05, 0, 0.015);
  for (const side of [-1, 1]) {
    body.box('dark', side * 0.34, 0.38, -0.04, 0.18, 0.28, 0.34, 0, 0.04);
  }
  // Life-support backpack with twin pressure cylinders & manifold cap (+Z rear face).
  body.box('cream', 0, 0.35, 0.34, 0.51, 0.67, 0.28, 0, 0.05);
  for (const side of [-1, 1]) {
    body.cylinder('metal', side * 0.16, 0.36, 0.49, 0.1, 0.1, 0.56, 0, 8);
    body.box('ochre', side * 0.16, 0.52, 0.38, 0.14, 0.08, 0.26, 0, 0.015);
  }
  body.cylinder('dark', 0, 0.7, 0.36, 0.14, 0.16, 0.12, 0, 8);
  // Neck collar, helmet, centered curved visor + strapped headlamp bezel facing -Z.
  body.cylinder('metal', 0, 0.78, 0, 0.24, 0.27, 0.14);
  body.add(turned([[.21, -.24], [.32, -.16], [.325, .12], [.27, .23], [.16, .305],
    [.001, .315]], 12), 'cream', 0, 1.03, -.04);
  // Wrap the face shield around the brow. Both ends dive into the shell.
  const visor = [[.28, -.155], [.36, -.115], [.385, .035], [.36, .128], [.28, .15]];
  const shield = turned(visor, 10, Math.PI - 1.05, 2.1);
  shield.scale(.82, 1, 1);
  body.add(shield, 'dark', 0, 1.02, -.052);
  body.add(turned([[.28, -.18], [.365, -.146], [.357, -.115], [.315, -.105]],
    10, Math.PI - 1.13, 2.26), 'metal', 0, 1.02, -.052);
  body.box('dark', 0, 1.24, -0.04, 0.58, 0.07, 0.56, 0, 0.02);
  body.box('dark', 0, 1.26, -0.27, 0.26, 0.15, 0.16, 0, 0.02);
  body.box('warm', 0, 1.26, -0.34, 0.18, 0.08, 0.04, 0, 0.01);
  // Shoulder ball joints sit where the arms leave the torso, so they ride its draw.
  const shoulder = suitJoint();
  for (const side of [-1, 1]) body.add(shoulder, 'dark', side * 0.34, 0.36, -0.05);
  body.flush();
  const legs = batch(worker, materials, 'Worker_Brace');
  // Pelvis / belt block with side pouches connecting torso to legs cleanly.
  legs.box('dark', 0, 0.92, 0.04, 0.68, 0.24, 0.44, 0, 0.05);
  legs.box('ochre', 0, 0.97, 0.04, 0.72, 0.1, 0.46, 0, 0.02);
  for (const side of [-1, 1]) {
    legs.box('dark', side * 0.38, 0.91, 0.05, 0.14, 0.2, 0.24, 0, 0.025);
    legs.box('dark', side * 0.23, 0.5, 0.11, 0.26, 0.84, 0.28, -side * 0.14, 0.05);
    // Knee & ankle collars.
    legs.cylinder('metal', side * 0.24, 0.5, 0.04, 0.155, 0.155, 0.11, 0, 8);
    legs.box('ochre', side * 0.24, 0.5, -0.09, 0.22, 0.18, 0.08, -side * 0.12, 0.02);
    legs.cylinder('metal', side * 0.26, 0.2, -0.02, 0.15, 0.15, 0.09, 0, 8);
    // Boots seated strictly down to local -0.05 (y=1.60 world on ochre pad).
    legs.box('cream', side * 0.26, 0.1, -0.08, 0.34, 0.18, 0.56, 0, 0.04);
    legs.box('dark', side * 0.26, -0.01, -0.08, 0.38, 0.08, 0.62, 0, 0.02);
  }
  legs.flush();
  const limbGeometry = markGeometry(turned([[.095, -.5], [.14, -.32], [.125, .21],
    [.096, .28], [.12, .32], [.1, .5]], 7), 'Worker_Arm');
  const jointGeometry = markGeometry(shoulder, 'Worker_Joint');
  const arms = [], joints = [];
  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Mesh(limbGeometry, i % 2 ? materials.dark : materials.ochre);
    arm.name = `Worker_Arm_${i}`; arm.castShadow = arm.receiveShadow = true;
    arm.userData.animated = true; worker.add(arm); arms.push(arm);
  }
  // Elbows and the free hand; the gripping hand's joint is part of the tool it holds.
  for (let i = 0; i < 3; i++) {
    const joint = new THREE.Mesh(jointGeometry, materials.metal);
    joint.name = `Worker_Joint_${i}`; joint.castShadow = joint.receiveShadow = true;
    joint.userData.animated = true; worker.add(joint); joints.push(joint);
  }
  // Coupler nozzle lathe profile: +Y becomes -X after rz=PI/2, matching tip offset -0.24.
  const nozzleProfile = [
    new THREE.Vector2(0.01, -0.22), new THREE.Vector2(0.10, -0.22),
    new THREE.Vector2(0.12, -0.08), new THREE.Vector2(0.16, -0.05),
    new THREE.Vector2(0.16, 0.05), new THREE.Vector2(0.11, 0.08),
    new THREE.Vector2(0.13, 0.16), new THREE.Vector2(0.085, 0.24),
    new THREE.Vector2(0.01, 0.24),
  ];
  const nozzle = new THREE.LatheGeometry(nozzleProfile, 10), grip = suitJoint();
  const toolGeometry = mergeCompatibleGeometries([nozzle, grip]);
  nozzle.dispose(); grip.dispose();
  if (!toolGeometry) throw new Error('Lantern Ward cannot merge Worker_Tool');
  const tool = new THREE.Mesh(markGeometry(toolGeometry, 'Worker_Tool'), materials.metal);
  tool.name = 'Worker_Connector_Tool'; tool.castShadow = tool.receiveShadow = true;
  tool.userData.animated = true; worker.add(tool);
  const tip = new THREE.Object3D(); tip.name = 'Worker_Actual_Tool_Contact'; tip.userData.spacefaceSocket = true;
  root.add(tip);
  // Finite umbilical emerging directly from the deck-mounted reel drum at (7.8, 2.2, 5.4),
  // terminating deep inside the backpack core so torso lean/twist never detaches it.
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(7.8, 2.55, 5.15), new THREE.Vector3(7.52, 2.26, 4.35),
    new THREE.Vector3(6.85, 2.46, 3.25), new THREE.Vector3(6.4, 2.94, 2.58),
  ]);
  const tether = new THREE.Mesh(markGeometry(new THREE.TubeGeometry(curve, 12, 0.045, 5, false), 'Worker_Umbilical'), materials.ochre);
  tether.name = 'Worker_Umbilical'; root.add(tether);
  const scratch = new THREE.Vector3(), midpoint = new THREE.Vector3();
  const shoulderL = new THREE.Vector3(), elbowL = new THREE.Vector3(), handL = new THREE.Vector3();
  const shoulderR = new THREE.Vector3(), elbowR = new THREE.Vector3(), handR = new THREE.Vector3();
  const service = new THREE.Vector3(-0.76, 1.25, -1.5);
  function connect(mesh, a, b) {
    scratch.subVectors(b, a); const length = scratch.length();
    mesh.position.copy(midpoint.addVectors(a, b).multiplyScalar(0.5));
    mesh.scale.set(1, length, 1); mesh.quaternion.setFromUnitVectors(Y_AXIS, scratch.normalize());
  }
  return pose => {
    worker.visible = tether.visible = tip.visible = pose.worker;
    if (!pose.worker) return;
    const reach = pose.arm;
    // Distinct readable stroke silhouette: upright/arms-down idle (waiting), turning low-ready
    // (approach), leaning forward with nozzle poised clear of socket (brace), and full two-hand
    // lunge locking the coupler flush onto service_power (connect/finish).
    const lunge = pose.contact ? 0.08 : 0;
    torso.rotation.set(0.06 - 0.36 * reach - lunge, -0.18 + 0.36 * reach, 0.1 * reach);
    shoulderL.set(-0.34, 0.36, -0.05).applyEuler(torso.rotation).add(torso.position);
    shoulderR.set(0.34, 0.36, -0.05).applyEuler(torso.rotation).add(torso.position);
    if (pose.contact) {
      handL.copy(service);
      handR.set(-0.52, 1.25, -1.5);
      elbowL.set(-0.62, 1.08 + 0.04 * pose.progress, -0.82);
      elbowR.set(-0.08, 1.12, -0.9);
    } else {
      handL.set(-0.62 + 0.16 * reach, 0.6 + 0.58 * reach, -0.02 - 1.12 * reach);
      handR.set(0.52 - 0.76 * reach, 0.6 + 0.54 * reach, 0.02 - 1.1 * reach);
      elbowL.set(-0.56 - 0.1 * reach, 0.96 + 0.02 * reach, 0.06 - 0.64 * reach);
      elbowR.set(0.56 - 0.46 * reach, 0.98 + 0.06 * reach, 0.08 - 0.76 * reach);
    }
    connect(arms[0], shoulderL, elbowL); connect(arms[1], elbowL, handL);
    connect(arms[2], shoulderR, elbowR); connect(arms[3], elbowR, handR);
    joints[0].position.copy(elbowL); joints[1].position.copy(elbowR); joints[2].position.copy(handR);
    // Nozzle stows vertical at waiting (rz=PI) and swings horizontal (-X) by brace/connect (PI/2).
    tool.position.copy(handL);
    tool.rotation.set(0, 0, Math.PI * (1 - 0.5 * reach));
    if (pose.contact) {
      tip.position.set(worker.position.x + handL.x - 0.24, worker.position.y + handL.y, worker.position.z + handL.z);
    } else {
      scratch.set(0, 0.24, 0).applyEuler(tool.rotation);
      tip.position.set(
        worker.position.x + handL.x + scratch.x,
        worker.position.y + handL.y + scratch.y,
        worker.position.z + handL.z + scratch.z,
      );
    }
  };
}

function receiver(root, materials, shutter = false) {
  const b = batch(root, materials, shutter ? 'Utility_Shutter_Fixed' : 'Family_Receiver_Fixed');
  const spineLen = shutter ? 22.4 : 23.2, spineW = shutter ? 5.8 : 5.6, spineZ = shutter ? -7.1 : -7.2;
  const spineRear = spineZ - spineW / 2;
  b.box('dark', 0, -0.15, spineZ, spineLen, 1.9, spineW, 0, 0.22);
  b.box('dark', 0, -1.2, spineZ, spineLen - 0.8, 0.24, spineW - 0.6, 0, 0.06);
  b.box('hull', 0, 0.94, -7.3, shutter ? 21.9 : 22.8, 0.4, 5.0, 0, 0.12);
  // Rear (-Z) spine stiffening ribs so the opposite side reads as engineered plate;
  // embedded through the 0.22 spine bevel while keeping z >= -10.19 inside contract -10.2.
  for (const rx of [-8.0, -4.0, 0, 4.0, 8.0]) {
    b.box('metal', rx, -0.15, spineRear + 0.01, 0.34, 1.68, 0.4, 0, 0.04);
  }
  b.box('cream', 9, 1.1, -0.3, 6.2, 2.2, 13.4, 0, 0.2);
  b.box('dark', 9, -0.12, -0.3, 5.8, 0.32, 13.0, 0, 0.08);
  b.box('dark', 9, 2.3, -3.7, 4.8, 0.24, 4.4, 0, 0.05);
  // Deck-mounted umbilical reel at (7.8, 2.2, 5.4) grounding Worker_Umbilical.
  b.box('dark', 7.8, 2.25, 5.4, 0.92, 0.12, 0.88, 0, 0.025);
  for (const side of [-1, 1]) {
    b.box('metal', 7.8 + side * 0.32, 2.48, 5.4, 0.1, 0.44, 0.62, 0, 0.02);
    b.cylinder('metal', 7.8 + side * 0.22, 2.55, 5.4, 0.36, 0.36, 0.06, Math.PI / 2, 14);
  }
  b.cylinder('dark', 7.8, 2.55, 5.4, 0.22, 0.22, 0.42, Math.PI / 2, 12);
  b.cylinder('ochre', 7.8, 2.55, 5.4, 0.28, 0.28, 0.32, Math.PI / 2, 12);
  // Ochre worker pad (top face strictly y=1.60 world so boots sit flush).
  b.box('ochre', 6.4, 0.8, 2.6, 4.1, 1.6, 4.2, 0, 0.12);
  b.box('dark', 6.4, -0.06, 2.6, 3.85, 0.18, 3.95, 0, 0.05);
  b.box('hull', 7.8, 3.1, -1.0, 3.2, 3.0, 3.3, 0, 0.14);
  b.box('dark', 7.8, 2.27, -1.0, 3.44, 0.16, 3.54, 0, 0.04);
  b.box('cream', 6.2, 3.05, -0.4, 0.5, 2.0, 2.0, 0, 0.08);
  b.box('metal', 9.46, 3.1, -1.0, 0.14, 1.9, 2.2, 0, 0.03);
  b.box('dark', 7.8, 3.1, -2.72, 2.4, 2.1, 0.16, 0, 0.03);
  // Cantilevered steel bracket bolted from cabinet (x=6.2) to service_power (5.4, 2.9, 0.8).
  b.box('dark', 6.18, 2.9, 0.48, 0.26, 1.05, 1.25, 0, 0.04);
  b.box('metal', 5.86, 2.9, 0.66, 0.72, 0.42, 0.56, -0.24, 0.04);
  beveledGusset(b, 'dark', 6.12, 2.24, 0.62, 0.66, 0.54, 0.24, Math.PI);
  b.box('dark', 5.55, 2.9, 0.8, 0.7, 0.85, 0.85, 0, 0.08);
  b.box('metal', 5.4, 2.9, 0.8, 0.25, 0.55, 0.55, 0, 0.05);
  // Louvers pulled cleanly inside cabinet X [6.2, 9.4] inside a recessed plenum frame.
  b.box('dark', 7.8, 4.65, -1.42, 2.86, 0.14, 1.92, 0, 0.03);
  for (let i = 0; i < 4; i++) b.box('metal', 7.8, 4.74, -2.02 + i * 0.4, 2.42, 0.08, 0.18, 0, 0.02);
  // Chamfered dark bezel recessing Receiver_Service_Status (7.8, 4.75, 0.0).
  b.box('dark', 7.8, 4.66, 0.0, 2.38, 0.18, 1.16, 0, 0.04);
  for (const side of [-1, 1]) {
    b.box('dark', 7.8 + side * 1.08, 4.82, 0.0, 0.22, 0.24, 1.14, 0, 0.03);
    b.box('dark', 7.8, 4.81, side * 0.48, 2.0, 0.22, 0.2, 0, 0.03);
  }
  b.box('dark', 7.8, 4.96, -0.46, 2.38, 0.12, 0.26, 0, 0.025);
  // Flanged hooded guardrail posts with baseplates and mid-rail bar.
  for (const x of [-9.7, 0, 10]) {
    flangedPost(b, x, 1.14, -9.0, 0.22, 2.52, 0.22, { postFinish: 'metal', plateFinish: 'dark', platePad: 0.2, plateH: 0.12 });
    b.box('dark', x, 3.62, -9.0, 0.68, 0.18, 0.56, 0, 0.03);
    b.box('ochre', x, 3.74, -9.0, 0.58, 0.22, 0.48, 0, 0.04);
  }
  b.box('metal', 0, 3.7, -9.0, 20, 0.16, 0.16, 0, 0.025);
  b.box('metal', 0, 2.45, -9.0, 19.7, 0.12, 0.12, 0, 0.02);
  if (!shutter) {
    // Heavy saddle cradle & radial gussets tying the cup cleanly to spine & east deck.
    b.cylinder('hull', 0, -0.05, 0, 4.5, 4.4, 0.85, 0, 24);
    b.cylinder('dark', 0, -0.58, 0, 4.55, 4.72, 0.36, 0, 24);
    b.cylinder('dark', 0, 0.38, 0, 3.3, 3.3, 0.12, 0, 24);
    b.add(receiverRim(), 'cream', 0, 0.58, 0);
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 6 + i * TAU / 6;
      beveledGusset(b, 'dark', Math.cos(a) * 4.42, -0.45, Math.sin(a) * 4.42, 0.82, 0.72, 0.28, -a);
    }
    // Stepped ochre rim dogs kept clear of +X and +Z flat cream annulus probes.
    for (let i = 0; i < 3; i++) {
      const a = (i * TAU / 3) + Math.PI;
      const cx = Math.cos(a), cz = Math.sin(a);
      b.box('dark', cx * 4.18, 0.68, cz * 4.18, 1.56, 0.44, 1.08, -a, 0.05);
      b.box('ochre', cx * 4.02, 0.94, cz * 4.02, 1.32, 0.44, 0.88, -a, 0.05);
      b.box('dark', cx * 3.55, 0.92, cz * 3.55, 0.42, 0.38, 0.62, -a, 0.03);
    }
    b.box('metal', 1.2, -0.2, -4.8, 1.1, 0.7, 4.8, -0.22);
    b.box('dark', -1.8, -0.22, -4.75, 1.15, 0.76, 4.6, 0.24, 0.08);
    b.box('dark', 4.6, -0.2, -0.4, 3.2, 0.84, 2.2, 0, 0.08);
    beveledGusset(b, 'metal', 5.9, -0.35, -0.4, 1.45, 0.78, 0.34, Math.PI);
    b.box('cream', -4.8, 1.24, -7.3, 7.8, 0.24, 4.8, 0, 0.06);
    b.box('dark', -4.8, 1.41, -7.3, 7.2, 0.12, 4.1, 0, 0.04);
  } else {
    // Hinge pillar & triple pintle brackets tying back spine (-4.8) to (-8.2, 1.0, -3.6).
    b.box('dark', -8.2, 2.75, -4.45, 1.28, 7.0, 0.95, 0, 0.1);
    b.box('metal', -8.2, 0.95, -4.65, 1.72, 0.32, 1.42, 0, 0.04);
    for (const py of [1.65, 3.7, 5.7]) {
      b.box('metal', -8.2, py, -3.95, 0.92, 0.48, 0.92, 0, 0.04);
    }
    b.cylinder('metal', -8.2, 3.7, -3.6, 0.2, 0.2, 4.6, 0, 10);
    beveledGusset(b, 'dark', -8.2, 1.14, -4.95, 1.55, 1.75, 0.34, Math.PI / 2);
    // East abutment seat clearing the ochre worker pad (z >= 0.5).
    b.box('dark', 8.2, 3.55, -3.6, 1.05, 4.9, 1.45, 0, 0.08);
    b.box('ochre', 7.64, 3.55, -3.6, 0.18, 4.2, 1.12, 0, 0.03);
    beveledGusset(b, 'metal', 8.65, 2.42, -3.6, 1.25, 1.65, 0.3, 0);
  }
  b.flush();
  if (!shutter) familyMark(root, materials, -4.8, 1.5825, -7.3, 1.25);
  const signal = new THREE.Mesh(markGeometry(plate(1.86, 0.24, 0.68, 0.05), 'Service_Status'), materials.glass);
  signal.name = 'Receiver_Service_Status'; signal.position.set(7.8, 4.75, 0.0); root.add(signal);
  const work = serviceWorker(root, materials);
  let leaf = null;
  if (shutter) {
    leaf = movingGroup(root, 'Repair_Shutter_Leaf', -8.2, 1.0, -3.6);
    const l = batch(leaf, materials, 'Repair_Shutter');
    l.box('hull', 8.0, 2.7, 0, 16.0, 5.4, 0.7, 0, 0.14);
    for (let i = 0; i < 5; i++) l.box('cream', 8, 0.7 + i * 0.95, 0.43, 15.2, 0.12, 0.16, 0, 0.02);
    l.box('ochre', 8, 2.7, 0.5, 2.2, 1.2, 0.12, 0, 0.025);
    // Hinge knuckles seated at x=0 and rear (-Z) stiffening ribs & diagonal gussets.
    for (const ky of [0.65, 2.7, 4.7]) {
      l.cylinder('dark', 0.02, ky, 0, 0.34, 0.34, 0.56, 0, 10);
    }
    l.box('dark', 8.0, 0.42, -0.44, 15.5, 0.34, 0.2, 0, 0.03);
    l.box('dark', 8.0, 4.98, -0.44, 15.5, 0.34, 0.2, 0, 0.03);
    for (const rx of [1.8, 4.9, 8.0, 11.1, 14.2]) {
      l.box('metal', rx, 2.7, -0.45, 0.36, 4.86, 0.22, 0, 0.03);
    }
    for (let i = 0; i < 4; i++) {
      const cx = 3.35 + i * 3.1;
      l.add(plate(3.9, 0.24, 0.16, 0.02), 'dark', cx, 2.7, -0.42, 0, 0, i % 2 ? 0.85 : -0.85);
    }
    l.box('ochre', 8.0, 2.7, -0.48, 2.1, 1.1, 0.12, 0, 0.025);
    l.flush();
  }
  return pose => {
    work(pose);
    serviceGlass(materials.glass, pose.lit || pose.shutter, 0x354047, 0.7);
    if (leaf) { leaf.rotation.z = pose.shutter ? 0 : -0.18; leaf.rotation.y = pose.shutter ? 0 : 0.12; }
  };
}

function obstruction(root, materials) {
  const b = batch(root, materials, 'Fallen_Mast');
  // Flanged box-girder core with longitudinal chords & diagonal truss webs.
  b.box('dark', 0, -0.2, 0, 56.8, 2.7, 4.4, 0, 0.28);
  b.box('cream', -1, 1.5, 0, 52.6, 0.48, 4.5, 0, 0.12);
  for (const side of [-1, 1]) {
    b.box('metal', 0, 1.24, side * 2.42, 54.4, 0.26, 0.42, 0, 0.04);
    b.box('metal', 0, -1.36, side * 2.42, 56.2, 0.28, 0.46, 0, 0.04);
    for (let i = 0; i < 8; i++) {
      const mx = -21 + i * 6;
      b.add(plate(5.6, 0.24, 0.18, 0.03), 'metal', mx, -0.04, side * 2.34, 0, 0, i % 2 ? 0.42 : -0.42);
    }
  }
  for (let i = 0; i < 9; i++) {
    const x = -24 + i * 6;
    b.box('metal', x, 1.88, 0, 0.48, 0.26, 5.36, 0, 0.05);
    b.box('metal', x, -1.46, 0, 0.56, 0.22, 5.4, 0, 0.04);
    for (const side of [-1, 1]) {
      b.box('dark', x, 0.22, side * 2.52, 0.56, 3.16, 0.36, 0, 0.04);
    }
    b.box('ochre', x + 1.4, 1.82, 0, 0.8, 0.1, 3.85, -0.45, 0.025);
  }
  // Bolted base-mount flange, gussets & sheared stub conduits at -24.8 (strictly inside [-29, 29]).
  b.box('hull', -24.8, 0.3, 0, 7.1, 3.6, 11.8, 0, 0.28);
  b.box('dark', -24.8, 2.28, 0, 4.7, 0.42, 9.6, 0, 0.08);
  bolts(b, -24.8, 2.52, 0, 3.6, 8.2, 4);
  for (const sz of [-1, 1]) {
    beveledGusset(b, 'dark', -21.25, 1.56, sz * 1.65, 2.05, 0.92, 0.36, 0);
    beveledGusset(b, 'metal', -21.25, 0.65, sz * 2.65, 1.95, 1.15, 0.32, 0);
  }
  for (const [cz, cy, len, tilt] of [[-3.4, 0.6, 0.85, 0.14], [-1.9, -0.3, 0.9, -0.18], [2.5, 0.35, 0.78, 0.1]]) {
    b.add(new THREE.CylinderGeometry(0.24, 0.26, len, 8), 'metal', -28.25, cy, cz, 0, tilt, Math.PI / 2);
  }
  // Hooded & caged beacon head at +24.5 mounted on stepped collar.
  b.box('dark', 24.5, 1.24, 0, 5.7, 0.32, 6.4, 0.12, 0.06);
  b.box('ochre', 24.5, 2.3, 0, 5.3, 2.2, 7.0, 0.12, 0.2);
  recessedLamp(b, 24.5, 3.4, 0, 4.5, 5.8,
    { height: 0.42, ry: 0.12, wall: 0.85, cheekWidth: 0.82, lensHeight: 0.16, rearHood: 0.12 });
  for (const off of [-1.6, 0, 1.6]) {
    const cx = 24.5 + off * Math.cos(0.12), cz = -off * Math.sin(0.12);
    b.box('metal', cx, 4.18, cz, 0.18, 0.14, 4.8, 0.12, 0.02);
    for (const s of [-1, 1]) {
      b.box('metal', cx + s * 2.32 * Math.sin(0.12), 3.92, cz + s * 2.32 * Math.cos(0.12), 0.18, 0.56, 0.18, 0.12, 0.02);
    }
  }
  // Grounded clevis saddles for both tow eyes.
  clevisEye(b, 0, 2.1, 0, 1.35, 0.28, { axis: 'x', dir: 0, baseY: 1.68, saddleWidth: 2.3 });
  clevisEye(b, -27.2, 2.32, 0, 0.9, 0.24, { axis: 'x', finish: 'ochre', dir: 1, baseY: 1.98, saddleWidth: 1.45, earLen: 1.15 });
  b.flush(); return () => {};
}

function serviceCheek(root, materials) {
  const b = batch(root, materials, 'Service_Cut_Cheek');
  b.box('dark', 0, -0.4, 0, 25, 3, 24, 0, 0.32);
  b.box('hull', 0, 1.3, 0, 24.3, 0.55, 23.3, 0, 0.15);
  // Recesses are manufacturing detail, not a falsely advertised ship aperture.
  b.box('cream', -8, 3.6, 0, 4.5, 5.0, 18, 0, 0.25);
  b.box('ochre', 8, 3.1, -1.6, 4.7, 4.0, 13.5, 0.12, 0.2);
  b.box('dark', -0.5, 2.5, -7.5, 10, 2.6, 4.1, 0, 0.18);
  // Vertical ribs on outer west face & rear dark block inspection hatch.
  for (const rz of [-6.0, -2.0, 2.0, 6.0]) {
    b.box('metal', -10.32, 3.5, rz, 0.22, 4.4, 0.38, 0, 0.04);
  }
  for (const rx of [-3.5, 0.5, 3.5]) {
    b.box('metal', rx, 2.55, -9.62, 0.34, 2.25, 0.22, 0, 0.03);
  }
  b.box('metal', -0.5, 3.85, -7.5, 3.4, 0.14, 2.2, 0, 0.03);
  // Seated bulkhead drum collar fitting inside the 4.5-wide cream wall (replaces floating r=3.4 ring).
  b.box('dark', -8, 6.22, 0, 4.18, 0.26, 4.6, 0, 0.06);
  b.cylinder('metal', -8, 6.62, 0, 1.78, 1.94, 0.62, 0, 20);
  b.ring('metal', -8, 6.9, 0, 1.82, 0.22);
  b.cylinder('dark', -8, 6.84, 0, 1.4, 1.4, 0.22, 0, 18);
  bolts(b, -8, 6.39, 0, 3.6, 4.0, 4);
  // Chamfered load-bearing buttresses bracing both walls onto the hull deck.
  for (const bz of [-6.5, -1.5, 4.5]) {
    beveledGusset(b, 'dark', -5.75, 1.56, bz, 1.45, 2.35, 0.42, 0);
    beveledGusset(b, 'dark', -10.25, 1.56, bz, 1.35, 2.15, 0.4, Math.PI);
  }
  for (const bz of [-5.8, -1.4, 2.8]) {
    const wx = 8 + (bz + 1.6) * Math.sin(0.12);
    beveledGusset(b, 'dark', wx - 2.3, 1.56, bz, 1.3, 1.95, 0.38, Math.PI + 0.12);
    beveledGusset(b, 'dark', wx + 2.3, 1.56, bz, 1.25, 1.85, 0.38, 0.12);
  }
  // Recessed cable bays & junction collar grounding SOCKET_service_line (0, 3.4, 0).
  b.box('dark', 0, 1.72, -1.4, 10.6, 0.32, 7.2, 0, 0.08);
  b.box('metal', -0.9, 1.96, -2.9, 0.44, 0.3, 5.4, 0, 0.04);
  b.box('metal', 0.9, 1.96, -2.9, 0.44, 0.3, 5.4, 0, 0.04);
  b.add(new THREE.CylinderGeometry(0.22, 0.22, 5.3, 10), 'metal', -0.65, 2.12, -2.9, Math.PI / 2, 0, 0);
  b.add(new THREE.CylinderGeometry(0.28, 0.28, 5.3, 10), 'dark', 0.65, 2.12, -2.9, Math.PI / 2, 0, 0);
  flangedPost(b, 0, 1.86, 0, 1.3, 1.35, 1.3, { platePad: 0.32, plateH: 0.16, collar: true });
  b.box('dark', 0, 3.4, 0, 1.65, 0.72, 1.65, 0, 0.08);
  b.add(new THREE.CylinderGeometry(0.2, 0.2, 12.0, 8), 'dark', 0, 2.38, 0, 0, 0, Math.PI / 2);
  // Front rail grounded on flanged stanchions with baseplates.
  b.box('metal', 0, 2.2, 9.7, 20, 0.55, 0.6);
  for (const sx of [-4.75, 0, 4.75]) {
    flangedPost(b, sx, 1.56, 9.7, 0.36, 0.52, 0.36, { platePad: 0.22, plateH: 0.12 });
  }
  for (const x of [-9.5, 9.5]) {
    b.box('metal', x, 1.66, 9.7, 1.45, 0.18, 1.45, 0, 0.04);
    b.box('cream', x, 4.8, 9.7, 0.65, 5.5, 0.65);
    b.box('metal', x, 4.8, 9.7, 0.86, 0.28, 0.86, 0, 0.04);
    beveledGusset(b, 'dark', x, 1.72, 9.38, 0.78, 0.82, 0.26, Math.PI / 2);
    // Shrouded top lamps strictly within y <= 8.58 (contract max.y = 8.6).
    b.box('dark', x, 7.68, 9.7, 1.84, 0.78, 1.44, 0, 0.1);
    recessedLamp(b, x, 8.07, 9.7, 1.68, 1.32,
      { height: 0.42, wall: 0.18, cheekWidth: 0.2, lensHeight: 0.16, cheekExtra: 0.06 });
  }
  for (let i = 0; i < 4; i++) b.box('ochre', -4.5 + i * 3, 1.65, 9, 1.2, 0.08, 3.5, -0.4, 0.02);
  b.flush(); return () => {};
}

function shoreSpine(root, materials, whiteSide) {
  const b = batch(root, materials, 'Shore_Service_Spine');
  b.box('dark', 0, -0.6, 0, 57, 2.7, 12, 0, 0.3);
  b.box('hull', 0, 0.98, 0, 56.5, 0.48, 11.4, 0, 0.15);
  for (let i = 0; i < 7; i++) {
    const x = -24 + i * 8;
    b.box('metal', x, 1.35, -2.9, 0.35, 0.28, 5.7, 0, 0.04);
    b.box('dark', x, 1.28, -5.2, 0.62, 0.22, 0.72, 0, 0.03);
    // Hatch side coamings & hinge knuckles preserving whiteSide vs dark contrast.
    const hatchRy = whiteSide ? 0 : (i % 2 ? 0.05 : -0.03);
    const hatchW = whiteSide ? 5.2 : 4.3;
    b.box('dark', x + 1.5, 1.29, 2.6, hatchW + 0.36, 0.14, 4.86, hatchRy, 0.035);
    // A replacement cover from the lamp crew carries their three strokes
    // in work paint. White Side still has a complete set of factory lids.
    const patched = !whiteSide && i === 2;
    b.box(patched ? 'dark' : 'cream', x + 1.5, 1.35, 2.6, hatchW, 0.18, 4.5, hatchRy, 0.04);
    if (patched) {
      for (let k = -1; k <= 1; k++) {
        b.box('ochre', x + 1.5 + k, 1.45, 2.6, 0.62, 0.06, 2.12, -0.13, 0);
      }
    }
    for (const hs of [-1, 1]) {
      b.box('metal', x + 1.5 + hs * (hatchW * 0.28), 1.37, 0.32, 0.42, 0.12, 0.24, hatchRy, 0.02);
    }
    b.box(patched ? 'metal' : 'dark', x + 1.5, 1.46, 4.35, 1.12, 0.1, 0.32, hatchRy, 0.015);
    // Ground both utility pipes at every bay with bolted pipe saddles.
    pipeSaddle(b, x, 1.22, -1.2, 1.65, 0.34);
    pipeSaddle(b, x, 1.22, -2.25, 1.65, 0.45);
    if (i < 6) {
      // Mid-span bolted flange collars (clear of (4, 0) hull raycast).
      pipeSaddle(b, x + 4, 1.22, -1.2, 1.65, 0.34, { flange: true });
      pipeSaddle(b, x + 4, 1.22, -2.25, 1.65, 0.45, { flange: true });
    }
    if (i % 2 === 0) {
      // Flanged post baseplate & open-top dark side-cheek bezels (y <= 4.17).
      flangedPost(b, x, 1.22, 4.9, 0.4, 2.24, 0.4, { platePad: 0.26, plateH: 0.14 });
      b.box('dark', x, 3.52, 4.9, 1.5, 0.24, 1.28, 0, 0.05);
      recessedLamp(b, x, 3.6, 4.9, 1.54, 1.28,
        { height: 0.44, wall: 0.22, cheekWidth: 0.3, lensHeight: 0.2, cheekExtra: 0.13 });
    }
  }
  b.box('ochre', 0, 1.25, -5.2, 55, 0.16, 0.48, 0, 0.025);
  // Paired utility lines, mismatched couplings & flanged mating bulkheads at +-28.
  b.cylinder('metal', 0, 1.65, -1.2, 0.34, 0.34, 56, Math.PI / 2);
  b.cylinder('dark', 0, 1.65, -2.25, 0.45, 0.45, 56, Math.PI / 2);
  for (const x of [-27.5, 27.5]) {
    b.ring('ochre', x, 1.65, -1.2, 0.55, 0.16, 0, Math.PI / 2);
    b.ring('metal', x, 1.65, -2.25, 0.64, 0.15, 0, Math.PI / 2);
    const ex = Math.sign(x) * 28.0;
    b.box('dark', ex, 0.72, -2.55, 0.55, 2.55, 5.5, 0, 0.08);
    b.box('metal', ex + Math.sign(x) * 0.28, 1.0, -1.72, 0.14, 1.6, 3.2, 0, 0.03);
  }
  b.flush(); return () => {};
}

/**
 * Integration: return this root directly from visualFactory before generic
 * type selection. Its existing pose/LOD/lifecycle membrane remains in charge.
 * No runtime-only clone is required; worker snapshots carry the data projection.
 */
export function buildLanternWardVisual(entity) {
  if (!isLanternWardBody(entity)) return null;
  const role = entity.data.lanternWardRole, contract = LANTERN_WARD_BODY_CONTRACTS[role];
  const root = new THREE.Group(); root.name = `LanternWard_${role}`;
  const materials = palette(entity.data.lanternWardWhiteSide === true, role === 'service_cheek');
  const applyPose = role === 'cradle' ? cradle(root, materials)
    : role === 'lamp' ? lamp(root, materials)
      : role === 'receiver' ? receiver(root, materials)
        : role === 'service_face' ? receiver(root, materials, true)
          : role === 'obstruction' ? obstruction(root, materials)
            : role === 'service_cheek' ? serviceCheek(root, materials)
              : shoreSpine(root, materials, entity.data.lanternWardWhiteSide === true);
  for (const [name, coordinates] of Object.entries(contract.sockets)) socket(root, name, coordinates);
  root.userData.kind = entity.type;
  root.userData.interactionKind = entity.type;
  // The factory producer owns opening recipe admission; Ward authorship is separate metadata.
  root.userData.generatedVisualProducer = 'visual-factory-procedural';
  root.userData.lanternWardVisualProducer = 'lantern-ward-authored-civic-v1';
  root.userData.assetId = contract.assetId;
  root.userData.lanternWardAssetId = contract.assetId;
  root.userData.lanternWardAssetVersion = LANTERN_WARD_ASSET_VERSION;
  root.userData.visualBounds = { center: contract.center.slice(), size: contract.size.slice() };
  root.userData.renderContract = {
    assetBoundary: 'Lantern Ward authored civic machinery v1', proceduralSource: true,
    source: 'src/render/lanternWardVisuals.js', collisionSource: 'src/data/lanternWardLayout.js',
    privateResources: true, payloadIsSeparate: true,
  };
  let disposed = false;
  const ownerId = entity.id, generation = entity.occupantGeneration, recordId = entity.data.worldRecordId;
  const pose = {};
  root.userData.updateRuntimeState = live => {
    root.visible = !disposed && isLanternWardBody(live) && live.id === ownerId
      && live.occupantGeneration === generation && live.data.worldRecordId === recordId
      && live.data.lanternWardRole === role;
    if (root.visible) applyPose(lanternWardVisualPose(live.data, pose));
  };
  const detachDistance = attachWardDistance(root, contract.radius);
  root.userData.detachAuthoredMotion = () => {
    detachDistance?.();
    disposed = true;
    root.visible = false;
  };
  // Diagnostic/manual teardown. Ordinary renderer teardown already disposes the
  // leaf sets; detaching motion never frees a material still being traversed.
  let resourcesDisposed = false;
  root.userData.disposeLanternWardVisual = () => {
    root.userData.detachAuthoredMotion();
    if (resourcesDisposed) return;
    resourcesDisposed = true;
    const geometries = new Set(), finishes = new Set();
    root.traverse(node => {
      if (node.geometry) geometries.add(node.geometry);
      if (node.material) for (const m of Array.isArray(node.material) ? node.material : [node.material]) finishes.add(m);
    });
    for (const g of geometries) g.dispose();
    for (const m of finishes) m.dispose();
    // Some roles use only a subset of the private finishes.
    for (const m of Object.values(materials)) if (!finishes.has(m)) m.dispose();
    root.removeFromParent();
  };
  root.userData.updateRuntimeState(entity);
  freezeStaticChildMatrices(root);
  return root;
}
