// The camera's look at each wall of the staged Foundry as something breaks it: the pilot and the hole in one
// picture, eased in and back out, while he goes on flying. .devshots/swarm-1230/frames 1 and 2 are the targets.
//
// It uses the camera's own queue of looks, which frames the pilot with the point it is given. The point's radius
// is what sets the distance: these two come to about 300, against 160 to 240 in a fight. A pilot with a target
// locked or something on his Rope keeps his own view, as with every look but a boss's.
import { FOUNDRY_WALLS } from '../data/foundryStages.js';

const DOOR = FOUNDRY_WALLS.find(wall => wall.id === 'west_freight');
/** Where to look, from the middle of the wall, and for how long. Both looks are along the rail. */
const LOOKS = {
  fuel_wall: { x: 10, z: DOOR.z - FOUNDRY_WALLS.find(wall => wall.id === 'fuel_wall').z, radius: 82, holdS: 1.3, returnS: 0.7 },
  // The door falls, the lamp flares, and the train is on the move before the view goes back to him.
  west_freight: { x: 45, z: 0, radius: 82, holdS: 2.6, returnS: 0.8 },
};
/** Farther off than this, he and the hole in one picture would make everything small. He keeps his own view. */
const NEAR_X = 380, NEAR_Z = 160;

/** The look for one `foundry:wall` message, or null: a wall that the stage itself takes away is no moment. */
export function foundryWallLook(p, pilot) {
  const look = p.to === 'open' && p.how !== 'stage' ? LOOKS[p.wallId] : null;
  if (!look || !pilot) return null;
  const x = p.pos.x + look.x, z = p.pos.z + look.z;
  if (!(Math.abs(pilot.x - x) <= NEAR_X && Math.abs(pilot.z - z) <= NEAR_Z)) return null;
  return { kind: 'foundryWall', subject: { pos: { x, z }, radius: look.radius }, priority: 2, holdS: look.holdS, returnS: look.returnS };
}
