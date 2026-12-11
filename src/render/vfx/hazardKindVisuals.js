// The totem kinds whose picture is its own module, keyed by kind id (src/data/hazardTotems.js).
// hazardArcVfx.js asks here first for any body tagged data.hazardTotem; a kind this table does not
// name is drawn there. One row per kind: a builder the visual factory calls, and its per-frame tick.
// Each module keeps its own drawing resources and listens to the hazard owner's events itself.
import { HAZARD_TOTEM_TAG } from '../../data/hazardTotems.js';
import { buildRadiationSourceVisual, updateRadiationVisuals } from './hazardRadiationVfx.js';
import { buildShieldBellVisual, updateShieldBellVisuals } from './hazardShieldBellVfx.js';

const BUILDERS = Object.freeze({ radiation: buildRadiationSourceVisual, shield_bell: buildShieldBellVisual });
const UPDATERS = Object.freeze([updateRadiationVisuals, updateShieldBellVisuals]);

/** The visual for a kind that owns its module, or null when hazardArcVfx.js draws that kind itself. */
export function buildHazardKindVisual(entity) {
  const build = BUILDERS[entity.data[HAZARD_TOTEM_TAG]];
  return build ? build(entity) : null;
}

/** Once per drawn frame: every kind module's tick. Cheap when none of their bodies exist. */
export function updateHazardKindVisuals(host, simNow, dt, a11y) {
  if (!host || !host.scene) return;
  for (const update of UPDATERS) update(host, simNow, dt, a11y);
}
