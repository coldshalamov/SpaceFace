import * as THREE from 'three';
import { cloneMaterialPreservingShaderHooks } from '../materialClone.js';

// Shiv 27. Coordinates are thousandths of the unbanked Wasp envelope, +X forward.
// A single reusable sheet of hardware and enamel rides the hull. Never read back
// the package's vertex buffers — other Wasps can have uploaded and retired them.
const SOOT = 0x111a22, CARBON = 0x24313c, STEEL = 0x65737c, NICKEL = 0xb8b9ae;
const BONE = 0xf2e3bf, HONEY = 0xf5a22b, BURNT = 0xad581f, BLUE = 0x384462;
let hardware;

function shivHardware() {
  if (hardware) return hardware;
  const positions = [], colors = [], indices = [];
  const color = new THREE.Color();
  const rise = [0, 1, 0];
  function panel(a, b, c, d, tint, out = rise) {
    const base = positions.length / 3;
    const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
    const dx = d[0] - a[0], dy = d[1] - a[1], dz = d[2] - a[2];
    const front = (by * dz - bz * dy) * out[0] + (bz * dx - bx * dz) * out[1]
      + (bx * dy - by * dx) * out[2];
    color.setHex(tint);
    for (const p of front > 0 ? [a, b, c, d] : [d, c, b, a]) {
      positions.push(p[0] * .001, p[1] * .001, p[2] * .001);
      colors.push(color.r, color.g, color.b);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  // Surveyed nacelle profile. The top is flattened around the original luminous
  // rail. Stop every band just short of it and sweep the enamel back along the flank.
  const shell = [[.31,.987],[.48,.945],[.636,.877],[.765,.767],[.872,.635],
    [.949,.484],[.99,.284],[1,0],[.99,-.275],[.948,-.47],[.87,-.62]];
  function wrap(side, face, x, width, sweep, tint, from = 0, end = 10, lift = 1.7) {
    function at(i, back) {
      const [z, y] = shell[i];
      const u = x - sweep * (1 - y) - (back ? width : 0);
      const k = u > -239 ? (u + 239) / 287 : (-239 - u) / 294;
      const radius = 79.6 - k * (u > -239 ? 4.5 : 2.5);
      const height = 74.9 - k * (u > -239 ? 4.4 : 2.5);
      return [u, 1 + y * (height - 1 + lift), side * (342 + face * z * (radius + lift))];
    }
    for (let i = from; i < end; i++) {
      panel(at(i, 0), at(i + 1, 0), at(i + 1, 1), at(i, 1), tint, [0, 0, side * face]);
    }
  }

  for (const s of [1, -1]) {
    // The porcelain cuffs start immediately behind the guns, with a stripe
    // missing a short chip on each shoulder. The burnt narrow edge faces aft.
    for (const f of [1, -1]) {
      wrap(s, f, 128, 21, 72, CARBON);
      wrap(s, f, 107, 64, 72, BONE);
      wrap(s, f, 43, 13, 72, SOOT);
      wrap(s, f, 30, 18, 72, HONEY);
      wrap(s, f, -333, 13, 63, HONEY);
      wrap(s, f, -357, 28, 63, BONE);
      wrap(s, f, -385, 17, 63, CARBON);
      wrap(s, f, -590, 28, 31, BLUE, 1, 10);
      wrap(s, f, -618, 15, 31, BURNT, 1, 10);
      wrap(s, f, -633, 10, 31, NICKEL, 1, 10);
      wrap(s, f, 107, 14, 72, STEEL, f === s ? 2 : 5, f === s ? 3 : 6, 2.8);
    }
    // A row of raked cooling vanes in a dark outboard channel.
    wrap(s, 1, -71, 226, 46, SOOT, 4, 7);
    for (let k = 0; k < 6; k++) {
      const x = -87 - k * 35;
      wrap(s, 1, x, 14, 46, k < 2 ? BLUE : STEEL, 4, 7, 3.2);
      wrap(s, 1, x, 4, 46, k < 2 ? BURNT : NICKEL, 4, 7, 4.1);
    }

    // Two heat exchangers bridge the roots. Their louvres catch light from
    // behind in chase and leave the leading edge of the wing in player paint.
    const wing = (x, z, h) => [x, h, s * z];
    panel(wing(-125, 139, 17), wing(-199, 255, 17), wing(-513, 255, 17), wing(-547, 139, 17), CARBON);
    panel(wing(-167, 155, 18), wing(-219, 239, 18), wing(-481, 239, 18), wing(-502, 155, 18), SOOT);
    for (let i = 0; i < 6; i++) {
      if (s === 1 && i > 0 && i < 5) continue; // replaced by the shutter below
      const x = -202 - i * 46;
      panel(wing(x, 156, 18), wing(x - 29, 238, 18), wing(x - 54, 238, 29), wing(x - 25, 156, 29), STEEL);
      panel(wing(x - 25, 156, 29), wing(x - 54, 238, 29), wing(x - 57, 238, 28), wing(x - 28, 156, 28), NICKEL);
      panel(wing(x - 28, 156, 28), wing(x - 57, 238, 28), wing(x - 59, 238, 18), wing(x - 30, 156, 18), 0x495966);
    }
    panel(wing(-129, 143, 18), wing(-199, 253, 18), wing(-218, 253, 18), wing(-145, 143, 18), HONEY);
    panel(wing(-459, 428, 8), wing(-696, 611, 8), wing(-755, 611, 8), wing(-545, 428, 8), CARBON);
    panel(wing(-477, 428, 9), wing(-703, 611, 9), wing(-714, 611, 9), wing(-499, 428, 9), BONE);
    panel(wing(-510, 428, 9), wing(-722, 611, 9), wing(-733, 611, 9), wing(-527, 428, 9), HONEY);
    for (const f of [1, -1]) {
      const fin = (x, y) => [x, y, s * (350 + 7 * f)];
      const out = [0, 0, s * f];
      // Share edges at each colour break. Coplanar decals shimmer in side view.
      const finBand = (base, tip, nextTip, nextBase, tint) =>
        panel(fin(base, 83), fin(tip, 138), fin(nextTip, 138), fin(nextBase, 83), tint, out);
      finBand(-612, -704, -713, -642, CARBON);
      finBand(-642, -713, -736, -678, HONEY);
      finBand(-678, -736, -743, -688, CARBON);
      finBand(-688, -743, -753, -708, BONE);
      finBand(-708, -753, -777, -746, CARBON);
    }
  }

  // A replacement shutter on the starboard cooler. A thin bare
  // hinge underneath the chipped seven interrupts the factory pair.
  const lid = (x, z, lift = 0) => [x - .28 * (z - 156), 32 + lift, z];
  // Turn the edges down into the cooler bed so the lid has thickness in profile.
  for (const z of [155, 237]) {
    const x = z === 155 ? -224 : -222;
    const end = z === 155 ? -436 : -451;
    panel(lid(x, z), lid(end, z), lid(end, z, -14), lid(x, z, -14), CARBON, [0, 0, z - 196]);
  }
  panel(lid(-436, 155), lid(-451, 237), lid(-451, 237, -14), lid(-436, 155, -14), STEEL, [-1, 0, 0]);
  panel(lid(-224, 155), lid(-222, 237), lid(-451, 237), lid(-436, 155), BLUE);
  panel(lid(-424, 155, 1), lid(-424, 237, 1), lid(-454, 237, 1), lid(-445, 155, 1), SOOT);
  panel(lid(-422, 155, 2), lid(-422, 237, 2), lid(-427, 237, 2), lid(-427, 155, 2), NICKEL);
  panel(lid(-244, 160, 2), lid(-244, 232, 2), lid(-267, 232, 2), lid(-267, 160, 2), BONE);
  panel(lid(-267, 207, 2), lid(-267, 232, 2), lid(-399, 186, 2), lid(-399, 161, 2), BONE);
  panel(lid(-391, 156, 3), lid(-402, 213, 3), lid(-421, 209, 3), lid(-412, 156, 3), BURNT);
  for (const z of [164, 222]) {
    panel(lid(-427, z, 2), lid(-427, z + 9, 2), lid(-445, z + 9, 2), lid(-445, z, 2), STEEL);
  }

  // Cut numerals on the dorsal access plate. Leave the amber beacon behind
  // it exposed. Looking forward in chase reads the pair from port to starboard.
  const plate = (x, z, h) => [x, 91 - Math.max(0, x + 70) * .038 - z * z * .00105 + h, z];
  for (const s of [1, -1]) {
    panel(plate(94, 0, 2), plate(67, 60 * s, 2), plate(-77, 60 * s, 2), plate(-90, 0, 2), SOOT);
    panel(plate(94, 0, 4), plate(67, 60 * s, 4), plate(58, 60 * s, 4), plate(84, 0, 4), HONEY);
  }
  const slash = (x, z, a, b, c, d) => panel(plate(x, z, 4), plate(x, z + a, 4),
    plate(x - d, c, 4), plate(x - d, b, 4), BONE);
  slash(52, -43, 42, -45, -4, 15);
  slash(37, -19, 15, -22, -7, 29);
  slash(8, -50, 43, -52, -9, 15);
  slash(-7, -52, 15, -55, -40, 31);
  slash(-38, -55, 41, -57, -16, 15);
  slash(52, 10, 44, 8, 51, 15);
  slash(37, 35, 16, 1, 17, 90);

  hardware = new THREE.BufferGeometry();
  hardware.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  hardware.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  hardware.setIndex(indices);
  hardware.computeVertexNormals();
  hardware.userData.spacefaceSharedAsset = true;
  return hardware;
}

export function installShivFinish(hull, entity, ownedMaterials) {
  if (entity?.data?.defId !== 'ship_wasp' || !(entity.isPlayer || entity.data.showFittedGuns)) return;
  if (!hull || hull.getObjectByName('Shiv_27')) return;
  const body = hull.getObjectByName('LOD0_Hull');
  const base = body?.material;
  if (base?.userData?.forgeShip !== 'wasp' || !base.isMeshStandardMaterial) return;
  const steel = hull.getObjectByName('FittedGun_Hardware')?.material
    || hull.getObjectByName('Retro_Opaque_Port')?.material;
  if (!steel?.vertexColors) return;
  const coat = cloneMaterialPreservingShaderHooks(base);
  const data = coat.userData;
  data.spacefaceSharedAsset = false;
  data.spacefaceBatchKey = coat.uuid;
  if (data.spacefaceHullWear) data.spacefaceHullWear = { ...data.spacefaceHullWear, strength: .77 };
  coat.metalness = Math.max(.46, base.metalness);
  coat.roughness = Math.max(.27, base.roughness * .82);
  body.material = coat;
  ownedMaterials.push(coat);
  const plates = new THREE.Mesh(shivHardware(), steel);
  plates.name = 'Shiv_27';
  plates.userData.keepSeparate = true;
  plates.receiveShadow = body.receiveShadow;
  hull.add(plates);
}
