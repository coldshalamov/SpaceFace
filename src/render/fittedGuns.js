import * as THREE from 'three';
import { SHIP_BY_ID } from '../data/ships.js';
import { WEAPON_BY_ID } from '../data/weapons.js';
import { buildSlotList, fits, mountClassOf } from '../data/rigShelves.js';
import { modelTruthMountFractions } from '../data/modelTruth.js';
import { fittedGunSocketName, playerGunTip } from '../data/playerGunMounts.js';
import { gunFamilyOf } from '../data/gunFamilies.js';
import { buildGunModels } from './gunModels.js';
import { addSocket } from './ships/shipKit.js';
import {
  takeCachedStaticBatchGeometry, rememberStaticBatchGeometry,
  retainStaticBatchGeometryForObject, releaseStaticBatchGeometryTree,
} from './staticBatchGeometryCache.js';

const HEADINGS = { front: [1, 0], rear: [-1, 0], left: [0, -1], right: [0, 1], turret: [1, 0] };
const HARDWARE = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.42, roughness: 0.45 });
const CONTACTS = new THREE.MeshBasicMaterial({ vertexColors: true });
HARDWARE.userData.spacefaceSharedAsset = CONTACTS.userData.spacefaceSharedAsset = true;
HARDWARE.name = 'FittedGun_MachinedSteel';
CONTACTS.name = 'FittedGun_Lenses';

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

// Sizes in hull radii. The jacket goes over the original receiver and ends
// at its muzzle. The rear of the jacket climbs the deck slope where needed.
const SEATS = {
  ship_kestrel: [0.422, 0.04],
  ship_wasp: [0.476, 0.036],
  ship_mule: [0.522, 0.018],
  ship_hornet: [0.525, 0],
  ship_pelican: [0.395, 0.077],
  ship_drifter: [0.43, 0.078],
  ship_hawser: [0.4, 0.14],
  ship_ironback: [0.41, 0.103],
  ship_atlas: [0.41, 0.132],
  ship_saucer: [0.4, 0.084],
};

function seat(hull, slot, weapon, tip) {
  const family = gunModel(weapon);
  const turret = slot.facing === 'turret' || mountClassOf(weapon) === 'turret';
  const side = slot.facing === 'left' || slot.facing === 'right';
  const [span, climb] = SEATS[hull.id] || [0.4, 0.056];
  const size = weapon.size === 'S' ? 0.91 : weapon.size === 'L' ? 1.06 : 1;
  const wingtip = hull.id === 'ship_hornet' && slot.index < 2;
  const rim = hull.id === 'ship_saucer' && slot.index > 0;
  const base = side ? 0.266 : turret && !wingtip ? 0.314 : span;
  const length = base * (family === 'rail' ? 1.14 : family === 'launcher' ? 0.94 : 1) * size;
  const width = (side ? 0.321 : hull.slots.weapon.length > 2 && !wingtip ? 0.312 : 0.439) * size;
  return {
    defId: weapon.id, slotIndex: slot.index, family, size: weapon.size, turret,
    tip, forward: HEADINGS[slot.facing] || HEADINGS.front, length, width,
    lift: side || slot.facing === 'rear' ? 0.016 : slot.facing === 'turret' && !rim ? 0.022 : climb,
    inset: rim ? -Math.sign(tip[2]) * 0.139 : 0,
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

function gunBuffers(mounts, key) {
  const keys = [key + '/metal', key + '/lenses'];
  const cached = keys.map(takeCachedStaticBatchGeometry);
  if (cached.every(Boolean)) return cached;
  return buildGunModels(mounts).map((geometry, i) => rememberStaticBatchGeometry(keys[i], geometry));
}

// Fresh hull assembly and restored flight templates both pass here. The
// package is immutable. Keep the fit on its hull wrapper so a template can
// retain the two draws when the package subtree is replaced.
export function installFittedGuns(root, hull, entity) {
  const mounts = fittedGunMounts(entity);
  const key = 'fitted-guns/' + entity.data.defId + '/' + mounts.map(m => m.slotIndex + '=' + m.defId).join(',');
  const existing = hull.children.find(o => o.name === 'FittedGuns');
  root.userData.fittedGuns = mounts;
  if (existing?.userData.fit === key) return;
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
  for (const mount of mounts) {
    addSocket(group, fittedGunSocketName(mount.slotIndex), mount.tip, 'weapon', [mount.forward[0], 0, mount.forward[1]]);
  }
  const geometries = gunBuffers(mounts, key);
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
