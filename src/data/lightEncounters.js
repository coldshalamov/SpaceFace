// Authored crowds. An ordinary round sends its whole light count as fast as the arcs leave; one of these holds a
// set number of light ships around the pilot and moves the fight along as he kills them. Counts are bodies.
//
//   total   light ships the round must lose before it ends
//   hold    how many are meant to be out there at once: the round's receipt says for how long that was true
//   ships   the full ships it keeps from the round's own schedule, by enemy
//   beats   in order, each from the share of `total` already killed: `live` is how many to keep alive, `lanes`
//           the bearings they come in on (degrees, 0 east, 90 south), one arc to each in turn
//   reach   where an arc starts, wu from the pilot: past the edge of the picture

const kind = (enemyId, weight) => Object.freeze({ enemyId, role: 'mass', weight });
const beat = (from, live, ...lanes) => Object.freeze({ from, live, lanes: Object.freeze(lanes) });

export const LIGHT_ENCOUNTERS = Object.freeze({
  lagrange_crucible: Object.freeze({
    // No Small Change: "Small things die. Throw something big." The Gravity Core waits by the start, north of the
    // pilot, and the first crowd flies in over it. West is the star, so nothing ever comes from there: his way out.
    17: Object.freeze({
      id: 'the_knot', total: 420, hold: 100, reach: 660,
      ships: Object.freeze({ bruiser_brawler: 3, pd_screen_escort: 1 }),
      // No bomb darts: five of them blew up ninety of their own before he had fired a shot.
      roster: Object.freeze([kind('wasp_swarmer', 8), kind('choir_zealot', 3)]),
      arc: Object.freeze({ size: 24, gapTicks: 18, spreadRad: Math.PI / 7, depthWu: 200 }),
      beats: Object.freeze([
        beat(0, 124, 270, 90),      // the flood, from ahead and behind
        beat(0.35, 124, 0),         // the cut, across him from the open side
        beat(0.55, 36, 315),        // a breath: rope a wreck
        beat(0.65, 140, 270, 0, 90), // everything left, from all three
      ]),
    }),
  }),
});

export const lightEncounterFor = (arenaId, wave) => LIGHT_ENCOUNTERS[arenaId]?.[wave] || null;

/** The beat a round is in once `share` of its light ships are dead. */
export function lightBeatAt(recipe, share) {
  let now = recipe.beats[0];
  for (const b of recipe.beats) if (share >= b.from) now = b;
  return now;
}
