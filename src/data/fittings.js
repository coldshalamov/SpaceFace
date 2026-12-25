import { MODULE_BY_ID } from './modules.js';
import { WEAPON_BY_ID } from './weapons.js';

// Fittings share one ID space. Keep weapons first for the loadout picker.
export const FITTING_BY_ID = new Map(WEAPON_BY_ID);
for (const [id, def] of MODULE_BY_ID) FITTING_BY_ID.set(id, def);

export function defById(id) {
  return FITTING_BY_ID.get(id) ?? null;
}
