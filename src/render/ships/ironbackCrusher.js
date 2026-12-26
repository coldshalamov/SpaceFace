import { buildCrusher } from './ironbackJaw.js';
import { charcoalShell, crusherFinish } from './ironbackFinish.js';

const sections = new WeakMap();
const installed = new WeakSet();

// The drop is the hull:trick receipt, never a guess based on speed or player
// input. All six irons and the lower comb share the same hydraulic stroke.
function attachAnchor(root, core, shoe) {
  const motion = root.userData.updateAuthoredMotion;
  const x = shoe.position.x, y = shoe.position.y;
  let load = 0, started = null;
  core.userData.dropIronbackAnchor = speed => {
    load = Math.min(1, .68 + speed / 440);
    started = null;
  };
  root.userData.updateAuthoredMotion = (live, now, a11y, state) => {
    motion?.(live, now, a11y, state);
    if (!load || !Number.isFinite(now)) return;
    started ??= now;
    const t = a11y?.reducedMotion ? 1 : now - started;
    const stroke = t < .05 ? .3 + 14 * t : t < .13 ? 1 - .12 * Math.sin((t - .05) * 39.27)
      : Math.max(0, 1 - (t - .13) / .31) ** 2;
    if (t < 0 || t >= .44) load = 0;
    shoe.position.x = x + .14 * stroke * load;
    shoe.position.y = y - .26 * stroke * load;
    shoe.updateMatrix();
  };
}

// The Forge exporter keeps the same leaf names across all three packages.
// Repurpose the static warning bands and picks, leaving the hopper, canopy,
// tools, paint, massline, navigation lamps and both exhausts on their owners.
export function fitIronbackCrusher(root, hull, entity) {
  if (entity?.data?.defId !== 'ship_ironback' || installed.has(root)) return;
  const core = hull.getObjectByName('MOTION_HULL_CORE');
  const level = /^IRONBACK_LOD([012])_ROOT$/.exec(core?.parent?.name);
  if (!level) return;
  const part = name => core.getObjectByName('LOD0_MOTION_HULL_CORE_' + name);
  const armor = part('Armor'), bands = part('Warning'), picks = part('BrushedMetal');
  if (armor?.material?.userData?.forgeShip !== 'ironback' || !bands?.geometry?.index
      || bands.userData.spacefaceInstanceProxy || picks?.userData.spacefaceInstanceProxy) return;
  const source = bands.geometry;
  if (!source.name.startsWith('Ironback_')) {
    let fitted = sections.get(source);
    if (!fitted) {
      fitted = buildCrusher(bands, picks, Number(level[1]));
      sections.set(source, fitted);
      source.addEventListener('dispose', function retire() {
        source.removeEventListener('dispose', retire);
        sections.delete(source);
        for (const g of fitted) g?.dispose();
      });
    }
    const finish = crusherFinish(armor.material);
    const shell = part('Hull');
    if (shell?.material?.userData?.forgeKey === 'paint' && !entity.data.appearance?.hullColor) {
      shell.material = charcoalShell(shell.material);
    }
    bands.geometry = fitted[0];
    bands.material = finish;
    if (picks && fitted[1]) {
      picks.geometry = fitted[1];
      picks.material = finish;
    }
  }
  if (picks) attachAnchor(root, core, picks);
  installed.add(root);
}
