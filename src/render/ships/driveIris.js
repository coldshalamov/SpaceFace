import * as THREE from 'three';
import { protectSharedGpuResource } from '../residencyManager.js';

// Forge nozzle() seats the disc 45% of the way in, at 62% of the
// nominal bore. X, height and half-spacing are in the released metre
// frame. Use the same centre at every tier, even on a ten-sided LOD2.
const dart = [[-7.075, .05, 0, .92]];
const lode = [[-10.225, .3, 1.2, .88], [-8.76, .75, 3.5, .62]];
const rig = [[-8.115, .1, .8525, .62 * 1.55 / 1.3]];
const wasp = [[-10.295, 0, 4.3, .7], [-9.24, .05, 0, .5]];
const hornet = [[-4.8175, .04, .5, .38]];
const banks = {
  ashline_dart: dart, ashline_dart_choir: dart,
  ashline_lode: lode, ashline_lode_vael: lode,
  ashline_rig: rig, ashline_rig_hook: rig, ashline_rig_quiet: rig,
  ashline_rig_corsair_blade: [[-8.115, .1, .715, .62]],
  ashline_choir_bell: [[-5.5375, .02, 0, .75]],
  wasp, wasp_quiet_ghost: wasp,
  hornet, hornet_scn_interdictor: hornet, hornet_scn_customs_cutter: hornet,
  yard_tug: [[-12.365, 0, 2.22, .92], [-10.895, .25, 0, .5]],
  swarm_anchor: [[-7.4825, .1, 0, .9]],
  swarm_warden: [[-7.3375, .1, 0, .95]],
  swarm_picket: [[-5.24, .2, .65, .38]],
  swarm_jackal: [[-7.1275, .1, 2.8, .62]],
};

const SIZE = 64, RADIUS = 29;
let sheet;

// One linear HDR multiplier in the existing emissive slot. The core
// borrows the light lost in the annular shadow and between refractory
// tiles. At distance the last mip returns the drive's own colour and gain.
function makeSheet() {
  const pixels = new Uint16Array(SIZE * SIZE * 4);
  const half = THREE.DataUtils.toHalfFloat;
  pixels.fill(half(1));
  function stamp(x, y, value) {
    const i = (SIZE / 2 + x + (SIZE / 2 + y) * SIZE) * 4;
    pixels[i] = pixels[i + 1] = pixels[i + 2] = value;
  }
  for (let y = 0; y < SIZE / 2; y++) for (let x = 0; x < SIZE / 2; x++) {
    const r = Math.sqrt((x + .5) ** 2 + (y + .5) ** 2) / RADIUS;
    if (r > 1) continue;
    // Twelve swept cooling shoes. The trailing bevel picks up the
    // light of the injectors through a narrow slot in each shoe.
    const u = (Math.atan2(y + .5, x + .5) * 6 / Math.PI + 1 - .39 * r) % 1;
    let gain;
    if (r < .43) gain = .86 + 4.7 * (1 - (r / .43) ** 2) ** 2;
    else if (r < .49) gain = .065;
    else if (r < .55) gain = 1.9;
    else if (r < .84) {
      gain = u < .10 ? .026 : u < .2 ? 1.35 : .24 + .46 * (1 - u);
      if (u > .33 && u < .76 && r > .61 && r < .78) gain = 1.9;
    } else if (r < .90) gain = .085;
    else gain = u < .10 ? .38 : 1.52 - 6 * (r - .90);
    // Inverse mean over the 2,644 covered texels, before half packing.
    const value = half(gain * .8786);
    stamp(x, y, value);
    stamp(-1-y, x, value);
    stamp(-1-x, -1-y, value);
    stamp(y, -1-x, value);
  }
  const texture = new THREE.DataTexture(pixels, SIZE, SIZE, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.name = 'Forge_drive_iris';
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return protectSharedGpuResource(texture);
}

const mapped = new WeakSet();

// Do the UV work on decode, including the bare donor decode that refills
// detached buffers after context loss. No new vertex stream or draw.
export function registerDriveIris(loader, metadata) {
  if (!metadata?.runtime?.primitives ||
      !/^sf\.render\.(?:ashline-|swarm-|wasp(?:-|$)|hornet-|yard-tug$)/.test(metadata.assetId)) return;
  loader.register(() => ({
    name: 'ForgeDriveIris',
    afterRoot({ scene }) {
      for (const row of metadata.runtime.primitives) {
        if (row.tags?.drive !== 'core') continue;
        const mesh = scene.getObjectByName(row.name);
        const material = mesh?.material, seats = banks[material?.userData?.forgeShip];
        if (!seats || material.userData.forgeKey !== 'glow_drive' || material.emissiveMap
            || material.map || material.normalMap || material.roughnessMap || material.metalnessMap || material.aoMap) continue;
        const { position, uv } = mesh.geometry.attributes;
        const m = row.matrix;
        if (!position || !uv || !m || m[1] || m[2] || m[4] || m[6] || m[8] || m[9]) continue;
        for (let i = 0; i < position.count; i++) {
          const x = position.getX(i) * m[0] + m[12];
          // The Ashline heat seams and Hornet strip share this material.
          // Collapse their UVs to a white corner with zero derivatives.
          uv.setXY(i, 0, 0);
          for (let j = 0; j < seats.length; j++) {
            const seat = seats[j];
            if (Math.abs(x - seat[0]) > .005) continue;
            const z = position.getZ(i) * m[10] + m[14];
            const scale = RADIUS / (SIZE * seat[3] * .62);
            uv.setXY(i, .5 + (z - Math.sign(z) * seat[2]) * scale,
              .5 + (position.getY(i) * m[5] + m[13] - seat[1]) * scale);
            break;
          }
        }
        mapped.add(material);
      }
    },
  }));
}

// Bind after the package has collected its immutable KTX2 images. The
// common sheet stays resident and never shifts a package's donor ordinals.
export function bindDriveIris(material) {
  if (mapped.has(material)) material.emissiveMap = sheet ??= makeSheet();
}
