// Which hull draws a light body. The one table the simulation (lightKinds.js, column SKIN) and the page
// (lightSwarm.js) both read, so a number can never mean two different ships. Names are lightHulls' names.
// Numbers are stable: add at the end. 0 is "no skin given" and draws the first hull.
export const LIGHT_SKIN_NAMES = Object.freeze([
  null, 'wasp', 'choir', 'dart', 'reaver', 'corsair', 'jackal', 'lancer', 'ghost', 'tug', 'mine', 'piece0', 'piece1', 'piece2',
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
