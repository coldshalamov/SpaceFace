import { buildHawserGear, DRUM_RADIUS } from './hawserGear.js';
import { hawserFinish } from './hawserFinish.js';
import { markLineDrum, turnLineDrum } from '../lineWinch.js';

const hardware = new WeakMap();

// The tug carries all three visibility levels in a single GLB. Keep the
// original payout, catch, idle dangle and damage bindings at every level.
// There is no second clock and no change to the line's socket.
export function fitHawserTrawl(root, hull, entity) {
  if (entity?.data?.defId !== 'ship_hawser' || !(entity.isPlayer || entity.data.showFittedGuns)) return;
  const frame = hull.getObjectByName('SF_NPCWORK_YARD_TUG_ROOT');
  const donor = frame?.getObjectByName('LOD0_Hull');
  if (donor?.material?.userData?.forgeShip !== 'yard_tug') return;
  const finish = hawserFinish(donor.material);
  function fit(mesh, build) {
    const source = mesh.geometry;
    if (source.name.startsWith('Hawser_')) return;
    let hardwarePart = hardware.get(source);
    if (!hardwarePart) {
      hardwarePart = build();
      hardware.set(source, hardwarePart);
      source.addEventListener('dispose', function retire() {
        source.removeEventListener('dispose', retire);
        hardware.delete(source);
        hardwarePart.dispose();
      });
    }
    mesh.geometry = hardwarePart;
    mesh.material = finish;
  }
  for (let i = 0; i < 3; i++) buildHawserGear(frame, i, fit);
  if (entity.isPlayer) windOnPilotRope(root, frame.getObjectByName('MOTION_YARD_TUG_WINCH'));
}

// The clips turn the drum by a fixed amount, which is all a working NPC tug has.
// The pilot's own drum follows his Rope instead. The hook and fairlead keep the clips.
function windOnPilotRope(root, drum) {
  if (!drum) return;
  markLineDrum(drum, DRUM_RADIUS, -1);
  const motion = root.userData.updateAuthoredMotion;
  if (motion) root.userData.updateAuthoredMotion = (...args) => {
    motion(...args);
    turnLineDrum(drum, 0);
  };
}
