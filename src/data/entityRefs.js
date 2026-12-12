// Persistent references share one parser and label lookup with the dossier.
import { FACTION_BY_ID } from './factions.js';
import { COMMODITY_BY_ID } from './commodities.js';
import { STATION_BY_ID, SECTOR_BY_ID } from './sectors.js';
import { aceById } from './namedAces.js';
import { SHIPS } from './ships.js';
import { MODULES } from './modules.js';
import { WEAPONS } from './weapons.js';
import { BODY_MODULES } from './claimableBodies.js';

export const ENTITY_TYPES = Object.freeze([
  'faction', 'commodity', 'station', 'hull', 'module', 'captain', 'sector', 'contract',
]);

// ── indexes (built once; the data modules are frozen catalogues) ───────────────────────────────
export const SHIP_BY_ID = new Map(SHIPS.map((s) => [s.id, s]));
export const MODULE_BY_ID = new Map(MODULES.concat(WEAPONS, BODY_MODULES).map((m) => [m.id, m]));

/** `"faction:faction_scn"` -> `{ type, id }`, or null for anything malformed or off-vocabulary. */
export function parseEntityRef(ref) {
  if (typeof ref !== 'string') return null;
  const cut = ref.indexOf(':');
  if (cut < 1) return null;
  const type = ref.slice(0, cut);
  const id = ref.slice(cut + 1);
  if (!id || !ENTITY_TYPES.includes(type)) return null;
  return { type, id };
}

/** Display label without building a whole dossier (link text, watch-list rows, find results). */
export function entityLabel(ref) {
  const parsed = parseEntityRef(ref);
  if (!parsed) return null;
  const { type, id } = parsed;
  switch (type) {
    case 'faction': { const f = FACTION_BY_ID.get(id); return f ? f.name : null; }
    case 'commodity': { const c = COMMODITY_BY_ID.get(id); return c ? c.name : null; }
    case 'station': { const s = STATION_BY_ID.get(id); return s ? s.name : null; }
    case 'hull': { const s = SHIP_BY_ID.get(id); return s ? s.name : null; }
    case 'module': { const m = MODULE_BY_ID.get(id); return m ? m.name : null; }
    case 'sector': { const s = SECTOR_BY_ID.get(id); return s ? s.name : null; }
    case 'captain': { const a = aceById(id); return a ? a.name : null; }
    default: return null;
  }
}
