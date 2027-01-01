// What the walls of a wreck hold and the machines over it are coated with. Both wear the Foundry's machine sheet.
// The walls own the sheet. The machines are entities, come and go on their own, and borrow it while the walls stand.
import * as THREE from 'three';
import { SHARED_MATERIAL_ROLE, stampSharedMaterialRole } from './sharedMaterialRoles.js';
import { glowMaterial, standardMaterial } from './ships/shipKit.js';
import { holdLight, HOLDS, LIGHT_GAIN, LIGHT_ROWS } from './wreckHoldKit.js';

function lightMapOf(strip) {
  const map = new THREE.DataTexture(holdLight(strip), 2, LIGHT_ROWS);
  map.channel = 1;
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

/** One finish of a hold. Metal and stone differ in textures and numbers alone, so they share one shader. */
export function finish(strip, rough, metal, gain, relief) {
  const surface = stampSharedMaterialRole(standardMaterial(0xffffff, rough, metal, {
    vertexColors: true, lightMap: lightMapOf(strip),
  }), SHARED_MATERIAL_ROLE.STATION);
  // Keeps it lit until the real sheet has arrived, or without one.
  const neutral = new THREE.DataTexture(new Uint8Array([94, 94, 94, 255]), 1, 1);
  neutral.colorSpace = THREE.SRGBColorSpace;
  neutral.needsUpdate = true;
  surface.map = surface.bumpMap = neutral;
  surface.bumpScale = relief;
  surface.lightMapIntensity = LIGHT_GAIN;
  surface.color.setScalar(gain);
  const owner = new AbortController();
  /** Take a sheet when it comes. The field rock's belongs to its library and is only lent. */
  const wear = (coming, own) => coming.then(sheet => {
    if (!sheet) return;
    if (owner.signal.aborted) { if (own) sheet.dispose(); return; }
    surface.map = surface.bumpMap = sheet;
    surface.userData.lent = !own;
    neutral.dispose();
    return sheet;
  }, () => {});
  surface.addEventListener('dispose', () => {
    owner.abort();
    if (!surface.userData.lent) surface.map.dispose();
    surface.lightMap.dispose();
  });
  return { surface, wear, signal: owner.signal };
}

export const steelFinish = strip => finish(strip, .58, .3, 7, .8);

const DRY_PAINT = { roughness: .86, metalness: .1 };
const machines = new Map(), sheets = new Map();
let lamps = null;

/**
 * The steel of every machine over one hold: the walls' own shader, and their sheet as soon as that is there.
 * A hull is lacquered, and its sides carry the blue rim of the sky. A yard machine is dry paint without that rim. This is
 * what parts a crane from the wall behind it, and it keeps a bar a pixel wide from breaking up into bright dots.
 */
export function machineSurface(vaultId) {
  let worn = machines.get(vaultId);
  if (!worn) {
    const { surface } = steelFinish(new THREE.Color(HOLDS[vaultId].lamp));
    Object.assign(surface, DRY_PAINT);
    surface.userData.spacefaceSharedAsset = true;
    machines.set(vaultId, worn = { surface, bare: surface.map });
    dress(vaultId);
  }
  return worn.surface;
}

/** The walls' sheet has come. */
export function lendMachineSheet(vaultId, sheet) {
  if (!sheet) return;
  sheets.set(vaultId, sheet);
  dress(vaultId);
}

/** It is about to go with its walls. A newer one, from walls that were built since, stays on. */
export function reclaimMachineSheet(vaultId, sheet) {
  if (!sheet || sheets.get(vaultId) !== sheet) return;
  sheets.delete(vaultId);
  dress(vaultId);
}

function dress(vaultId) {
  const worn = machines.get(vaultId);
  if (worn) worn.surface.map = worn.surface.bumpMap = sheets.get(vaultId) ?? worn.bare;
}

/** The lenses. The same unlit shader as the passage's running lights. */
export function lampSurface() {
  if (!lamps) {
    lamps = glowMaterial(0xffffff, 1, {
      toneMapped: false, vertexColors: true, transparent: false, depthWrite: true,
      blending: THREE.NormalBlending, side: THREE.FrontSide,
    });
    lamps.userData.spacefaceSharedAsset = true;
  }
  return lamps;
}
