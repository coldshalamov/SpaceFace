// What the boot job's pictures of the powers are made of. No imports: the page's runner, the simulation worker and the
// question index all read it.

/** Where the page says that it has drawn a frame. */
export const FRAMES = 'sf-evidence-frames';

// [right, down] on the glass from the pilot, in world units, whose nose points right. A rock adds its radius and mass.
export const POWER_SETS = Object.freeze({
  pin: { foes: [[150, -55], [95, 70]], rocks: [[-120, -60, 12, 30]] },
  bomb: { foes: [[105, -80], [175, -45]], rocks: [[130, -35, 13, 30], [185, -90, 10, 20]] },
  telekinesis: { foes: [[95, -75], [150, -85]], rocks: [[120, -35, 12, 30], [175, -45, 10, 20], [-140, -40, 13, 40]] },
  plow: { foes: [[260, -50]], rocks: [[80, -14, 10, 20], [105, 18, 11, 24], [140, -6, 10, 18], [175, 22, 11, 24], [200, -22, 10, 20]] },
  shove: { foes: [[90, -40], [-70, -70], [-95, 40]], rocks: [[75, 55, 12, 30], [10, -85, 10, 20], [-30, 80, 12, 30]] },
  pull: { foes: [[50, -85], [205, -75], [120, 55]], rocks: [[65, 35, 12, 30], [140, -105, 11, 30], [215, -10, 10, 20]] },
  rope: { foes: [[100, 60]], rocks: [[130, -35, 15, 60], [-130, 50, 12, 30]] },

  // The moments that are filmed. `speed` is a share of full speed, along the nose. A foe may name its kind. `hot` leaves
  // the guns on. `crowd` adds the light ships the game plans for that round.
  sweep: { foes: [], rocks: [[-120, 70, 12, 30]], crates: [[120, -55]] },
  swing: { speed: 0.9, foes: [], rocks: [[300, 130, 13, 40]], crates: [[170, -60]] },
  burst: { foes: [[60, -20], [95, -60], [20, -85], [-60, -55], [-100, 10], [-45, 65], [30, 80], [110, 50], [75, 15, 'reaver_pirate']], rocks: [] },
  empty: { foes: [], rocks: [] },
  round9: { hot: true, crowd: 9, foes: [[170, -60], [-150, 70], [195, 20], [-60, -115], [60, -120], [-200, 0], [20, 125], [120, 120], [-120, 125],
    [140, 90, 'reaver_pirate'], [-170, -80, 'reaver_pirate']], rocks: [[60, 95, 12, 30]] },
});

export const POWER_SHOTS = Object.freeze([
  ...['rope', 'pull', 'shove', 'pin', 'bomb', 'telekinesis', 'plow'].flatMap(name => [1, 2, 3].map(i => `${name}-${i}`)),
  ...['overhead', 'chase'].flatMap(view => ['idle', 'sweep', 'lock', 'load'].map(what => `pointer-${what}-${view}`)),
]);

// The moments kept in motion, and the longest each may take to film. A strip of twelve pictures and a clip, both in colour and in grey.
export const FILMS = Object.freeze({
  rope: { seconds: 32, set: 'swing' }, 'rope-chase': { seconds: 32, set: 'swing' }, shove: { seconds: 40, set: 'burst' }, sweep: { seconds: 18, set: 'sweep' },
  round9: { seconds: 24, set: 'round9' }, 'shove-empty': { seconds: 16, set: 'empty' }, calm: { seconds: 16, set: 'burst' },
});
export const FILM_SHOTS = Object.freeze(Object.keys(FILMS).flatMap(name => ['strip', 'strip-grey', 'clip', 'clip-grey'].map(part => `film-${name}-${part}`)));
