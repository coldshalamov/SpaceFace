// What the boot job's pictures of the powers are made of. No imports: the page's runner, the simulation worker and the
// question index all read it.

// [right, down] on the glass from the pilot, in world units, whose nose points right. A rock adds its radius and mass.
export const POWER_SETS = Object.freeze({
  pin: { foes: [[150, -55], [95, 70]], rocks: [[-120, -60, 12, 30]] },
  bomb: { foes: [[105, -80], [175, -45]], rocks: [[130, -35, 13, 30], [185, -90, 10, 20]] },
  telekinesis: { foes: [[95, -75], [150, -85]], rocks: [[120, -35, 12, 30], [175, -45, 10, 20], [-140, -40, 13, 40]] },
  plow: { foes: [[260, -50]], rocks: [[80, -14, 10, 20], [105, 18, 11, 24], [140, -6, 10, 18], [175, 22, 11, 24], [200, -22, 10, 20]] },
  shove: { foes: [[90, -40], [-70, -70], [-95, 40]], rocks: [[75, 55, 12, 30], [10, -85, 10, 20], [-30, 80, 12, 30]] },
  pull: { foes: [[50, -85], [205, -75], [120, 55]], rocks: [[65, 35, 12, 30], [140, -105, 11, 30], [215, -10, 10, 20]] },
  rope: { foes: [[100, 60]], rocks: [[130, -35, 15, 60], [-130, 50, 12, 30]] },
});

export const POWER_SHOTS = Object.freeze([
  ...['rope', 'pull', 'shove', 'pin', 'bomb', 'telekinesis', 'plow'].flatMap(name => [1, 2, 3].map(i => `${name}-${i}`)),
  ...['overhead', 'chase'].flatMap(view => ['idle', 'sweep', 'lock', 'load'].map(what => `pointer-${what}-${view}`)),
]);
