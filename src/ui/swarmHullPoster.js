import { SWARM_OPENING_GUN_LINES } from '../data/rigShelves.js';
import { SHIP_BY_ID } from '../data/ships.js';
import { runtimeAssetUrl } from '../core/runtimeAssetUrl.js';
import { hullPosterUrl } from './hullPosters.js';

// One weapon is issued in Swarm. Adventure's Shiv carries a pair, so even
// its default Autocannon needs a different photograph here. The bake and
// both displays use this rule to share identical pictures.
export function swarmFitFile(hullId, gunId, view = 'hero') {
  const hull = SHIP_BY_ID.get(hullId);
  if (!hull || hullId === 'ship_saucer' || !Object.hasOwn(SWARM_OPENING_GUN_LINES, gunId)) return null;
  if (hull.stockGuns?.length === 1 && hull.stockGuns[0] === gunId) return null;
  return `rig/${hullId}.${gunId}${view === 'top' ? '.top' : ''}.webp`;
}

export function swarmHullPoster(hullId, gunId, view = 'hero') {
  const file = swarmFitFile(hullId, gunId, view);
  return file ? runtimeAssetUrl('assets/ui/renders/hulls/' + file, import.meta.url) : hullPosterUrl(hullId, view);
}
