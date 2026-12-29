// Which hull draws a light body. The one table the simulation (lightKinds.js, column SKIN) and the page
// (lightSwarm.js) both read, so a number can never mean two different ships. Names are lightHulls' names.
// Numbers are stable: add at the end. 0 is "no skin given" and draws the first hull.
import { BROOD_FAMILIES } from './broodKinds.js';
import { SWARM_BROOD_STRAINS } from './swarmBroodLate.js';
import { ENEMY_BY_ID } from './enemies.js';

export const LIGHT_SKIN_NAMES = Object.freeze([
  null, 'wasp', 'choir', 'dart', 'reaver', 'corsair', 'jackal', 'lancer', 'ghost', 'tug', 'mine', 'piece0', 'piece1', 'piece2',
  // The Brood, in broodKinds' order: the families, the strains, then the Tendril's link.
  ...BROOD_FAMILIES.map((def) => `brood:${def.id}`),
  ...SWARM_BROOD_STRAINS.map((strain) => `brood:${strain.familyId}:${strain.id}`),
  'brood:tendril',
]);

export const LIGHT_SKIN = Object.freeze(Object.fromEntries(
  LIGHT_SKIN_NAMES.map((name, at) => [name, at]).filter(([name]) => name),
));

/** Enemy id (data/enemies.js) to skin number. */
export const LIGHT_SKIN_BY_ENEMY = Object.freeze({
  wasp_swarmer: LIGHT_SKIN.wasp,
  choir_zealot: LIGHT_SKIN.choir,
  detonator_dart: LIGHT_SKIN.dart,
  reaver_pirate: LIGHT_SKIN.reaver,
  corsair_raider: LIGHT_SKIN.corsair,
  mine_layer_jackal: LIGHT_SKIN.jackal,
  lancer_sniper: LIGHT_SKIN.lancer,
  quiet_ghost: LIGHT_SKIN.ghost,
  load_tug: LIGHT_SKIN.tug,
});

/** What a pilot is told a body wearing this skin is. `brood` bodies are no ships: the Rope never takes them. */
export function lightSkinFacts(skin) {
  const name = LIGHT_SKIN_NAMES[skin] || '';
  if (name.startsWith('brood:')) {
    const [, familyId, strainId] = name.split(':');
    const strain = strainId ? SWARM_BROOD_STRAINS.find((s) => s.familyId === familyId && s.id === strainId) : null;
    const family = BROOD_FAMILIES.find((f) => f.id === familyId);
    return { brood: true, enemyId: null, name: strain?.name || family?.name || 'Tendril', factionId: null, mass: family?.mass || 1 };
  }
  const enemyId = Object.keys(LIGHT_SKIN_BY_ENEMY).find((id) => LIGHT_SKIN_BY_ENEMY[id] === skin) || null;
  const def = enemyId ? ENEMY_BY_ID.get(enemyId) : null;
  return { brood: false, enemyId, name: def?.name || 'Swarm ship', factionId: def?.factionId || null, mass: def?.mass || 12 };
}
