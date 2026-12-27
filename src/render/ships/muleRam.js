import * as THREE from 'three';
import { buildMuleRam, buildMuleRetro } from './muleRamGeometry.js';
import { mulePlateFinish } from './mulePlateFinish.js';

const sections = new WeakMap();
const retroSeats = new WeakMap();

function fitFlankNozzle(hull, side, finish) {
  const pivot = hull.getObjectByName('Retro_Thruster_' + side);
  const mesh = pivot?.getObjectByName('Retro_Opaque_' + side);
  const socket = pivot?.getObjectByName('SOCKET_Retro_' + side);
  if (!mesh?.geometry || !socket || mesh.userData.spacefaceInstanceProxy) return;
  const source = mesh.geometry;
  let seat = retroSeats.get(source);
  if (!seat) {
    seat = buildMuleRetro(socket, side);
    retroSeats.set(source, seat);
    source.addEventListener('dispose', function retire() {
      source.removeEventListener('dispose', retire);
      retroSeats.delete(source);
      seat.dispose();
    });
  }
  // This leaf no longer uses the generic bare-metal finish. Keep the Swarm
  // retro pool from replacing it and claiming the shared coach material.
  delete mesh.userData.retroOpaqueMaterialIndex;
  mesh.geometry = seat;
  mesh.material = finish;
}

// The player Mule's three static blade leaves share a moving pivot. Preserve
// the pivot, recoil clips, bumper damage hook and both navigation lamp owners.
// A single fixed coach on the tractor rides the core, never the travelling ram.
export function fitMuleRam(root, hull, entity) {
  if (entity?.data?.defId !== 'ship_mule') return;
  const blade = hull.getObjectByName('MOTION_MULE_BLADE');
  const core = blade?.parent;
  if (core?.name !== 'MOTION_HULL_CORE' || core.getObjectByName('Mule_RecoveryCoach')) return;
  const prefix = 'LOD0_MOTION_MULE_BLADE_';
  const lanes = ['Hull', 'BrushedMetal', 'Mechanical'].map(suffix => (
    blade.getObjectByName(prefix + suffix) || blade.getObjectByName(prefix + suffix + '_heat')
  ));
  if (lanes.some(m => !m?.geometry?.index || m.userData.spacefaceInstanceProxy)) return;
  const base = lanes[0].material;
  if (base?.userData?.forgeShip !== 'mule') return;
  const source = lanes[0].geometry;
  const drive = core.getObjectByName('LOD0_MOTION_HULL_CORE_HOOK_DRIVE_CORE_1');
  let fitted = sections.get(source);
  if (!fitted) {
    fitted = buildMuleRam(lanes, drive);
    sections.set(source, fitted);
    source.addEventListener('dispose', function retire() {
      source.removeEventListener('dispose', retire);
      sections.delete(source);
      for (const geometry of fitted) geometry.dispose();
    });
  }
  const finish = mulePlateFinish(base);
  for (let i = 0; i < lanes.length; i++) {
    lanes[i].geometry = fitted[i];
    lanes[i].material = finish;
  }
  if (drive && fitted[4]) drive.geometry = fitted[4];
  fitFlankNozzle(hull, 'Port', finish);
  fitFlankNozzle(hull, 'Starboard', finish);
  const coach = new THREE.Mesh(fitted[3], finish);
  coach.name = 'Mule_RecoveryCoach';
  coach.castShadow = lanes[0].castShadow;
  coach.receiveShadow = lanes[0].receiveShadow;
  core.add(coach);
}
