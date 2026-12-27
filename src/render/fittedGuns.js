import * as THREE from 'three';
import { collectAttackModifiers } from '../combat/adventureAttackReaders.js';
import { adventureFittedRank } from '../data/pilotAdventure.js';
import { activePilotRecord } from '../data/pilotRecord.js';
import { SWARM_RANK_KNOCK_ID } from '../data/swarmRanks.js';
import { SHIP_BY_ID } from '../data/ships.js';
import { WEAPON_BY_ID } from '../data/weapons.js';
import { buildSlotList, fits, mountClassOf } from '../data/rigShelves.js';
import { modelTruthMountFractions } from '../data/modelTruth.js';
import { fittedGunSocketName, playerGunTip } from '../data/playerGunMounts.js';
import { gunFamilyOf } from '../data/gunFamilies.js';
import { buildGunModels } from './gunModels.js';
import { pilotPylonFit } from './ships/pilotPylons.js';
import { addSocket } from './ships/shipKit.js';
import {
  takeCachedStaticBatchGeometry, rememberStaticBatchGeometry,
  retainStaticBatchGeometryForObject, releaseStaticBatchGeometryTree,
  holdStaticBatchGeometry, releaseStaticBatchGeometryForObject,
} from './staticBatchGeometryCache.js';

const HEADINGS = { front: [1, 0], rear: [-1, 0], left: [0, -1], right: [0, 1], turret: [1, 0] };
const HARDWARE = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.42, roughness: 0.45 });
const CONTACTS = new THREE.MeshBasicMaterial({ vertexColors: true });
HARDWARE.userData.spacefaceSharedAsset = CONTACTS.userData.spacefaceSharedAsset = true;
HARDWARE.name = 'FittedGun_MachinedSteel';
CONTACTS.name = 'FittedGun_Lenses';
export { HARDWARE as gunSteelMaterial, CONTACTS as gunLensMaterial };

function gunModel(def) {
  const id = def.baseId || def.id;
  if (id.includes('flak')) return 'flak';
  if (id.includes('autocannon') || id.includes('bank_stream')) return 'rotary';
  if (id.includes('torpedo')) return 'torpedo';
  if (id.includes('flamethrower') || id.includes('incinerator')) return 'flame';
  if (id.includes('plasma') || id.includes('thermal')) return 'plasma';
  if (mountClassOf(def) === 'launcher') return 'launcher';
  switch (gunFamilyOf(id)) {
    case 'pew': return 'pulse';
    case 'burn': return 'beam';
    case 'needle': return 'rail';
    case 'thump': return 'concussion';
    case 'boom': return 'launcher';
    default: return 'projector';
  }
}

// The release meshes have very different deck lines even on ships with
// matching slots. Stations are in hull radii and follow weapon-slot order.
// Deck and heel locate the bearing on the airframe, not on the gun: a short
// replacement must still land on the same structure as the stock barrel.
function bed(length, width, lift, deck, heel) {
  return { length, width, lift, deck, heel };
}
const hornetRail = bed(0.371, 0.251, 0.041, 0.016);
const rangerRail = bed(0.399, 0.226, 0.008, 0.017, 0.544);
const bastionSide = bed(0.19, 0.17, -0.014, 0.046, 0.233);
const wardenSide = bed(0.196, 0.17, -0.031, 0.066, 0.231);
const colossusSide = bed(0.189, 0.146, 0.007, 0.048, 0.236);
const colossusBow = bed(0.244, 0.18, 0.003, 0.063);
const leviathanSide = bed(0.154, 0.137, -0.024, 0.014, 0.188);
const leviathanBow = bed(0.265, 0.151, -0.007, 0.074);
const saucerRim = bed(0.238, 0.203, 0.06, 0.022);
const SEATS = {
  ship_kestrel: [bed(0.422, 0.439, 0.04)],
  ship_wasp: [bed(0.476, 0.439, 0.036)],
  ship_mule: [bed(0.522, 0.439, 0.018)],
  ship_pelican: [bed(0.371, 0.256, 0.009, -0.034, 0.386)],
  ship_hornet: [hornetRail, hornetRail, bed(0.236, 0.216, 0.003, 0.106)],
  ship_drifter: [bed(0.22, 0.226, 0.025, 0.046), bed(0.199, 0.211, 0.028, 0.097, 0.294)],
  ship_hawser: [bed(0.212, 0.214, 0.01, 0.064)],
  ship_ironback: [bed(0.256, 0.229, 0.096, 0.031, 0.267)],
  ship_atlas: [bed(0.214, 0.214, -0.006, 0.112), bed(0.18, 0.168, 0.004, 0.103)],
  ship_ranger: [rangerRail, rangerRail, bed(0.238, 0.172, 0.008, 0.119, 0.264)],
  ship_bastion: [bed(0.231, 0.195, -0.008, 0.053), bed(0.301, 0.19, -0.039, 0.021, 0.418),
    bastionSide, bastionSide],
  ship_warden: [bed(0.221, 0.187, 0.034, 0.128), bed(0.292, 0.184, -0.032, 0.048, 0.304),
    wardenSide, wardenSide],
  ship_colossus: [bed(0.266, 0.174, 0.054, 0.126), colossusBow, colossusBow, colossusSide, colossusSide],
  ship_leviathan: [bed(0.264, 0.164, -0.029, 0.073), leviathanBow, leviathanBow,
    leviathanSide, leviathanSide, leviathanSide, leviathanSide],
  ship_saucer: [bed(0.238, 0.211, 0.093, 0.021), saucerRim, saucerRim],
};

function seat(hull, slot, weapon, tip) {
  const family = gunModel(weapon);
  const turret = slot.facing === 'turret' || mountClassOf(weapon) === 'turret';
  const stations = SEATS[hull.id];
  const { length, width, lift, deck, heel } = stations?.[slot.index] ?? stations?.[0] ?? bed(0.3, 0.275, 0.045);
  const size = weapon.size === 'S' ? 0.91 : weapon.size === 'L' ? 1.06 : 1;
  const span = family === 'rail' ? 1.14 : family === 'launcher' ? 0.94 : 1;
  const rim = hull.id === 'ship_saucer' && slot.index > 0;
  return {
    defId: weapon.id, slotIndex: slot.index, family, size: weapon.size, turret,
    tip, forward: HEADINGS[slot.facing] || HEADINGS.front, lift, deck, heel,
    length: length * span * size, width: width * size,
    inset: rim ? -Math.sign(tip[2]) * 0.078 : 0,
  };
}

export function fittedGunMounts(entity) {
  const data = entity?.data;
  const hull = SHIP_BY_ID.get(data?.defId);
  if (!hull || !(entity.isPlayer || data.showFittedGuns)) return [];
  const sockets = modelTruthMountFractions(hull.id, 'SOCKET_Weapon_');
  const mounts = [];
  for (const slot of buildSlotList(hull)) {
    if (slot.type !== 'weapon') continue;
    const index = slot.index;
    // Runtime lists are compact: an empty slot 0 must never move a gun on
    // slot 1 to the opposite wing. The refit canvas can carry fittings only.
    const runtime = data.weapons?.find((w, i) => w && (w.slotIndex ?? i) === index);
    const fitted = data.fittings?.[index];
    const id = data.showFittedGuns && data.fittings ? fitted : runtime?.defId || fitted;
    const weapon = WEAPON_BY_ID.get(id);
    if (!weapon || weapon.intrinsicHull || id === 'wpn_hull_accretion' || !fits(slot, weapon)) continue;
    const tip = playerGunTip(hull.id, index) || sockets[index]?.pos;
    if (tip) mounts.push(seat(hull, slot, weapon, tip));
  }
  return mounts;
}

function gunBuffers(mounts, key, hullId, fit) {
  const keys = [key + '/metal', key + '/lenses'];
  const cached = keys.map(takeCachedStaticBatchGeometry);
  if (cached.every(Boolean)) return cached;
  return buildGunModels(mounts, hullId, fit).map((geometry, i) => rememberStaticBatchGeometry(keys[i], geometry));
}

// Equipment can carry its own traits (Mirrorjaw, for example). Resolve
// those and permanent Adventure rewards exactly where a new fit is admitted.
// Knockback is an impulse skill, outside the attack modifier stack.
const knockPin = pilotPylonFit(null, [SWARM_RANK_KNOCK_ID]);
function installedPins(entity, nodes, state) {
  let fit = pilotPylonFit(entity.data?.fittings, nodes);
  const traits = collectAttackModifiers(state, entity);
  if (traits.length) fit |= pilotPylonFit(traits.map(row => row[0]));
  if (adventureFittedRank(activePilotRecord(state), SWARM_RANK_KNOCK_ID)) fit |= knockPin;
  return fit;
}

// A card changes two buffers on one player. Leave the published socket
// objects, material programs, weapon cycles and all other pilots alone.
// Ephemeral combinations should not displace any of the cached shipyard fits.
export function updateFlightGunKit(group, mounts, live, nodes, state) {
  const fit = installedPins(live, nodes, state);
  if (fit === group.userData.pylonFit) return;
  const hullId = live.data?.defId;
  const geometry = buildGunModels(mounts, hullId, fit);
  for (let i = 0; i < geometry.length; ++i) {
    const draw = group.getObjectByName(i ? 'FittedGun_Lenses' : 'FittedGun_Hardware');
    const release = holdStaticBatchGeometry(geometry[i]);
    releaseStaticBatchGeometryForObject(draw);
    draw.geometry = geometry[i];
    retainStaticBatchGeometryForObject(draw);
    release();
  }
  group.userData.pylonFit = fit;
}

// Fresh hull assembly and restored flight templates both pass here. The
// package is immutable. Keep the fit on its hull wrapper so a template can
// retain the two draws when the package subtree is replaced.
export function installFittedGuns(root, hull, entity) {
  const mounts = fittedGunMounts(entity);
  const fit = installedPins(entity);
  const key = 'fitted-guns/' + entity.data.defId + '/' + fit + '/' + mounts.map(m => m.slotIndex + '=' + m.defId).join(',');
  const existing = hull.children.find(o => o.name === 'FittedGuns');
  root.userData.fittedGuns = mounts;
  if (existing?.userData.fit === key && existing.userData.pylonFit === fit) return;
  // A preview can refit in place. Its last weapon pose (including a
  // previously empty socket) must not survive the replacement.
  for (let node = root; node; node = node.parent) node.userData.__socketCache?.clear();
  if (existing) {
    releaseStaticBatchGeometryTree(existing);
    existing.removeFromParent();
  }
  if (!mounts.length) return;
  const group = new THREE.Group();
  group.name = 'FittedGuns';
  group.userData.fit = key;
  group.userData.pylonFit = fit;
  for (const mount of mounts) {
    addSocket(group, fittedGunSocketName(mount.slotIndex), mount.tip, 'weapon', [mount.forward[0], 0, mount.forward[1]]);
  }
  const geometries = gunBuffers(mounts, key, entity.data.defId, fit);
  for (let i = 0; i < geometries.length; i++) {
    const mesh = new THREE.Mesh(geometries[i], i ? CONTACTS : HARDWARE);
    mesh.name = i ? 'FittedGun_Lenses' : 'FittedGun_Hardware';
    mesh.userData.keepSeparate = true;
    mesh.receiveShadow = i === 0;
    mesh.matrixAutoUpdate = false;
    retainStaticBatchGeometryForObject(mesh);
    group.add(mesh);
  }
  hull.add(group);
}
