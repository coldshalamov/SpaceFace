import * as THREE from 'three';
import { ROVER_SHAFT, ROVER_TRACK_PITCH } from '../../render/worksConveyor.js';

// The package stores a flat list of world-space parts. Restore the
// mechanical hierarchy while both zooms still share a single rest pose.
export function bindRoverMotion(group, boomPivot) {
  const pivot = (name, x, y, z) => {
    const p = new THREE.Group();
    p.name = name;
    p.position.set(x, y, z);
    group.add(p);
    return p;
  };
  const bit = pivot('worksRoverBitDriver', ...ROVER_SHAFT);
  const hopper = pivot('worksRoverHopperLidDriver', -.48, .58, 0);
  const shutter = pivot('worksRoverShutter', -.827, .58, 0);
  const restZ = boomPivot.position.z;
  const tracks = [];
  const bitMaterials = [];
  // Collect before reparenting. In the cooked model the steel and hazard
  // band form one boom mesh. Both names also work on unmerged previews.
  const meshes = [];
  group.traverse(node => { if (node.isMesh) meshes.push(node); });
  for (const mesh of meshes) {
    const name = mesh.name.replace(/^LOD[01]_/, '');
    if (name === 'Merged_Material_Bit_Boom') {
      bit.attach(mesh);
      if (mesh.material) bitMaterials.push(mesh.material);
    } else if (name === 'Merged_Material_Chevron_Boom' || name === 'Merged_Material_Steel_Boom') {
      boomPivot.attach(mesh);
    } else if (name === 'hopper_lid') {
      shutter.attach(mesh);
    } else if (name === 'track_L' || name === 'track_R') {
      tracks.push({ mesh, rest: mesh.position.x });
    }
  }
  boomPivot.attach(bit);
  hopper.attach(shutter);
  shutter.scale.x = .062;
  return {
    bit, bitMaterials, hopper,
    setArmAim(angle) {
      // Cross-slide the pivot to the far cheek for an upward bore.
      // A fixed offset left the cutter hidden behind the far tread.
      boomPivot.position.z = restZ * (1 - 2 * Math.max(0, Math.sin(angle)));
      boomPivot.rotation.y = angle;
    },
    setLid(closed) {
      // Roll up against the rear coaming. The ore destination stays at
      // the center of the bin, including while the cover is in motion.
      shutter.scale.x = .062 + .938 * closed;
    },
    setTrackPhase(distance) {
      const travel = distance - Math.floor(distance / ROVER_TRACK_PITCH) * ROVER_TRACK_PITCH;
      for (const { mesh, rest } of tracks) mesh.position.x = rest + travel;
    },
  };
}
