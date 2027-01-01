// Input action IDs, not key codes. Rebinding the desktop cannot break the phone.
// The five powers' words are the arsenal's own sentences (src/data/arsenalWords.js), never retyped here.
import { staticVerbSentence } from '../../data/arsenalWords.js';
const action = (id, options) => Object.freeze({ id, ...options });
const power = (id, label, symbol, description, kind = 'pulse') => action(id, {
  label, symbol, description, kind, viaHeld: kind !== 'ui', aim: kind !== 'ui',
  latch: kind === 'toggle' ? id : null,
});
const pages = [
  // The five powers (owner 2026-10-22, src/systems/powerVerbs.js): one page, one job each.
  { name: 'Powers', powers: [
    power('pull', 'PULL', 'well', staticVerbSentence('pull')),
    power('shove', 'SHOVE', 'repel', staticVerbSentence('shove')),
    power('pin', 'PIN', 'seed', staticVerbSentence('pin')),
    power('bomb', 'BOMB', 'bomb', staticVerbSentence('bomb')),
    power('cycleBomb', 'NEXT BOMB', 'cycle', 'Select the next ordnance: the sticky charge, then your loaded bombs.'),
    power('rig', 'PLOW', 'cone', staticVerbSentence('rig')),
    // Same hold-to-toggle contract as the desktop latch: tap lashes the beam,
    // tap again bowls the clump straight ahead. It stays on the first page (gyre wave-63 reachability).
    power('gyreSnare', 'GYRE', 'gyre', 'Tap to gather loose rocks and wrecks into one growing ball, then tap once more to throw it.', 'toggle'),
  ] },
  { name: 'Gear', powers: [
    power('countermeasure', 'DECOY', 'decoy', 'Deploy the equipped countermeasure.'),
    power('cloak', 'CLOAK', 'cloak', staticVerbSentence('cloak')),
    power('deployBeacon', 'BEACON', 'beacon', 'Drop a claim beacon in open space.'),
    power('deployShieldPylon', 'PYLON', 'pylon', 'Place a shield pylon, then link a second: hostile ships and shots stop at the wall between them. Aim at a pylon to recall its pair. Needs a Pylon Projector.'),
    power('drill', 'ROVER', 'rover', 'Set the rover down on the rock beside you and mine inside it.', 'ui'),
  ] },
  { name: 'Flight', powers: [
    power('scanPulse', 'SCAN', 'scan', 'Pulse the scanner.'),
    power('cruise', 'CRUISE', 'cruise', 'Toggle cruise.'),
    power('travelBurn', 'TRAVEL', 'boost', 'Toggle the travel-drive latch.'),
    power('telekinesis', 'TELEKINESIS', 'time', 'Slow time and open a box at your reticle; press FIRE to throw everything in it along your aim. Press again to cancel.'),
    power('jettisonLot', 'JETTISON', 'jettison', 'Jettison a cargo lot. This changes your cargo.'),
    power('dock', 'DOCK', 'dock', 'Dock or activate the current station prompt.', 'ui'),
  ] },
  { name: 'Navigation', powers: [
    power('localmap', 'LOCAL MAP', 'map', 'Open the local map.', 'ui'),
    power('starmap', 'STAR MAP', 'star', 'Open the star map.', 'ui'),
    power('missionLog', 'MISSIONS', 'log', 'Open the mission log.', 'ui'),
    power('pause', 'PAUSE', 'pause', 'Open the pause menu.', 'ui'),
    power('help', 'TOUCH GUIDE', 'help', 'Pause and read the touch controls.', 'ui'),
    power('fullscreen', 'FULLSCREEN', 'full', 'Request fullscreen when supported. Optional.', 'ui'),
  ] },
];
export const POWER_PAGES = Object.freeze(pages.map(({ name, powers }) =>
  Object.freeze({ name, powers: Object.freeze(powers) })));
export const ALL_POWERS = Object.freeze(POWER_PAGES.flatMap(p => p.powers));

// The deck and both input hosts read these same definitions. Fire, mine and boost
// already have dedicated merge channels. Only viaHeld actions join the key queries.
export const TOUCH_ACTIONS = Object.freeze(Object.fromEntries([
  action('fire', { aim: true }),
  action('mine', { aim: true }),
  action('boost', { latch: 'boost' }),
  action('brake', { viaHeld: true, aim: true, latch: 'brake' }),
  action('reverse'),
  action('tether', { viaHeld: true, aim: true, latch: 'massline' }),
  action('reelIn', { viaHeld: true, aim: true, latch: 'reelIn', role: 'tether' }),
  action('reelOut', { viaHeld: true, aim: true, latch: 'reelOut', role: 'tether' }),
  ...ALL_POWERS,
].map(definition => [definition.id, definition])));
const paths = {
  gun: 'M5 9h13l3 3-3 3h-5l-2 6H7l1-7H5z M18 9V5 M21 8V5',
  pick: 'M4 20L15.5 8.5 M8 5a11 11 0 0 1 11 11',
  tether: 'M4 19l7-7 M8 8a5 5 0 1 1 8 8 M16 4l4 4 M2 16l6 6',
  charge: 'M8 6h8v13H8z M10 3h4 M11 10l3 2-3 3',
  blast: 'M12 2l2 6 6-3-3 6 5 3-7 1 1 7-5-5-6 4 2-7-5-3 7-1z',
  gyre: 'M4 4l7 7 M8 16a5 5 0 1 0 10 0 5 5 0 0 0-10 0 M11 11l2 2',
  bomb: 'M15 5l3-3 M17 2h4 M9 6h6v3 M18 15a6 6 0 1 1-12 0 6 6 0 0 1 12 0',
  cycle: 'M4 9a8 8 0 0 1 14-3l3 3 M21 3v6h-6 M20 15a8 8 0 0 1-14 3l-3-3 M3 21v-6h6',
  cloak: 'M3 12s4-7 9-7 9 7 9 7-4 7-9 7-9-7-9-7 M3 21L21 3',
  seed: 'M12 2l7 10-7 10-7-10z M12 7v10 M8 12h8',
  well: 'M20 12a8 8 0 1 1-8-8 6 6 0 1 1-6 6 4 4 0 1 1 4 4',
  repel: 'M12 8v8 M8 12h8 M2 12l4-4 M2 12l4 4 M22 12l-4-4 M22 12l-4 4',
  cone: 'M3 12l18-9v18z M11 8v8 M16 5v14',
  skim: 'M3 5l4 13h10l4-13 M6 13h12 M9 8h6 M9 21h6',
  pylon: 'M5 4v16 M19 4v16 M3 4h4 M3 20h4 M17 4h4 M17 20h4 M5 12h14',
  boost: 'M3 8l7 4-7 4 M10 8l7 4-7 4 M17 8l5 4-5 4',
  help: 'M8 8a4 4 0 1 1 7 3l-3 2v3 M12 20v1',
};
// The solid cuts survive the wheel's smaller scale and use the same
// currentColor as the bank's action labels, including the highlighted state.
const cuts = {
  decoy: 'M12 1 15 10 12 8 9 10ZM2 7 9 12 6 13 5 16ZM22 7 15 12 18 13 19 16ZM12 11 15 15 12 19 9 15ZM7 16 9 19 3 22ZM17 16 15 19 21 22ZM11 20H13V23H11Z',
  beacon: 'M12 4 16 8 12 12 8 8ZM5 2 7 4Q3 8 7 12L5 14Q-1 8 5 2ZM19 2 17 4Q21 8 17 12L19 14Q25 8 19 2ZM11 13H13L15 19H18L20 22H4L6 19H9Z',
  rover: 'M2 11H5L7 6H15L18 11H22V15H2ZM8 8 7 11H15L14 8ZM7 5V2H12V4H9V5ZM8 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0M15 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0M22 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  scan: 'M11 2V4A8 8 0 1 0 20 13H22A10 10 0 1 1 11 2ZM13 2Q21 3 22 11H14L11 14 10 11 13 9ZM11 6V8A4 4 0 1 0 16 13H18A6 6 0 1 1 11 6Z',
  cruise: 'M2 5 11 12 2 19 2 15 6 12 2 9ZM10 5 19 12 10 19 10 15 14 12 10 9ZM20 4H22V20H20Z',
  time: 'M2 3H9V5H4V10H2ZM15 3H22V10H20V5H15ZM2 14H4V19H9V21H2ZM22 14V21H15V19H20V14ZM6 10 12 7 18 10 12 13ZM6 12 11 15V18L6 15ZM18 12 13 15V18L18 15Z',
  jettison: 'M2 5H10V7H4V17H10V19H2ZM6 9H12V15H6ZM14 10H17V6L23 12 17 18V14H14Z',
  dock: 'M2 4H9V7H5V17H9V20H2ZM22 4V20H15V17H19V7H15V4ZM7 11H12V8L17 12 12 16V13H7Z',
  map: 'M2 6 8 3V19L2 22ZM10 3 14 5V21L10 19ZM16 5 22 2V18L16 21Z',
  star: 'M12 1 15 9 23 12 15 15 12 23 9 15 1 12 9 9ZM12 9 9 12 12 15 15 12ZM4 3H7V6H4ZM17 18H20V21H17Z',
  log: 'M3 3H7V21H3ZM9 3H21V17L17 21H9ZM11 7V9H19V7ZM11 11V13H18V11ZM11 15V17H15V15Z',
  full: 'M2 2H10V5H5V10H2ZM14 2H22V10H19V5H14ZM2 14H5V19H10V22H2ZM22 14V22H14V19H19V14ZM8 9H16V15H8Z',
  pause: 'M5 3H10V21H5ZM14 3H19V21H14Z',
};
export function icon(name) {
  if (Object.hasOwn(cuts, name)) {
    return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" fill-rule="evenodd" stroke="none" d="${cuts[name]}"/></svg>`;
  }
  return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${paths[name] || paths.help}"/></svg>`;
}
