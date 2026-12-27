import { buildHawserGear } from './hawserGear.js';
import { hawserFinish } from './hawserFinish.js';

const hardware = new WeakMap();

// The tug carries all three visibility levels in a single GLB. Keep the
// original spin, payout, catch, idle dangle and damage bindings at every
// level. There is no second clock and no change to the line's socket.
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
}
