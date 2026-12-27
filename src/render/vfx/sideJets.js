// The pilot's side jets: a held strafe burns a held jet.
//
// Sideways thrust used to be drawn by the corner puffs alone. They follow acceleration, so a strafe
// flashed for a third of a second and then flew on with every nozzle dark while the key was still
// down. This is the bow retro pair's own jet, mounted on the flank: it roars while the ship is being
// pushed, holds lower while the speed limit cancels the push, and the far side lights when the ship
// catches its own drift. Yaw keeps the puffs, which is what a nudge should look like.
import { PLAYER_RETRO_VOLUME_RECIPE } from '../thruster/recipes/plasmaStreamRecipe.js';
import { PlayerRetroJets, applyPlayerRetroVolume } from '../thruster/systems/playerRetroVolume.js';
import { BODY_SOCKET_ROLES } from '../thruster/bodySockets.js';
import { RCS_GEOMETRY } from '../rcsJets.js';
import { clamp, finite, positive } from '../../core/math.js';

const HELD = 0.62;          // drive while the key is down and the ship is already at strafe speed
const CARVE = 0.45;         // share shown for the side push of a banked turn, which nobody asked for by hand
const FLOOR = 0.1;          // below this it is trim, and the puffs have it
const LENGTH = 1.15;        // against the bow jet
const PORT = Object.freeze([BODY_SOCKET_ROLES.RCS_BOW_PORT, BODY_SOCKET_ROLES.RCS_STERN_PORT]);
const STARBOARD = Object.freeze([BODY_SOCKET_ROLES.RCS_BOW_STARBOARD, BODY_SOCKET_ROLES.RCS_STERN_STARBOARD]);
const REACH = Object.freeze([RCS_GEOMETRY.bowLong, -RCS_GEOMETRY.sternLong]);

/** Signed side-jet drive, positive when the hull is pushed to starboard. 0 leaves the flank dark. */
export function sideJetDemand(actuators, strafeScale, moveX) {
  if (!actuators) return 0;
  const push = clamp(finite(actuators.lateral) / positive(strafeScale, 18), -1.2, 1.2);
  const held = clamp(finite(moveX), -1, 1);
  if (Math.abs(held) < 0.1) {
    // Letting go: the assist brakes the drift with the other flank at full voice. A carve is quieter.
    const drift = push * (finite(actuators.assist?.lateral) * push > 0 ? 1 : CARVE);
    return Math.abs(drift) > FLOOR ? drift : 0;
  }
  return push * held > 0 ? Math.sign(held) * Math.max(Math.abs(push), HELD * Math.abs(held)) : held * HELD;
}

export function createSideJets(THREE, scene) {
  const jets = new PlayerRetroJets(THREE, { name: 'sf-side-jets', recipe: PLAYER_RETRO_VOLUME_RECIPE });
  jets.attach(scene);
  const seats = [{ role: '' }, { role: '' }];
  const params = { ...PLAYER_RETRO_VOLUME_RECIPE, drive: 0, boost: 0, turbulence: 0 };
  let flank = 0;

  /** `row` is the player's presented socket row, `local` its hull origin in scene space. */
  jets.stepSide = (player, row, actuators, strafeScale, moveX, profileId, local, camera, dt, a11y) => {
    if (!player?.pos) { jets.reset(); return; }
    const demand = sideJetDemand(actuators, strafeScale, moveX);
    // One flank burns at a time. A reversal starts the other one cold instead of teleporting the flame.
    if (demand !== 0 && Math.sign(demand) !== flank) {
      flank = Math.sign(demand);
      jets.spool = jets.bite = 0;
    }
    if (demand === 0 && !(jets.spool > 0)) { if (jets.group?.visible) jets.reset(); return; }
    jets.configure(profileId, player.radius);
    jets.visualScale *= LENGTH;
    const roles = flank > 0 ? PORT : STARBOARD;
    const rot = finite(player.rot), radius = positive(player.radius, 6);
    const fx = Math.cos(rot), fz = Math.sin(rot);
    for (let i = 0; i < 2; i++) {
      const seat = seats[i], pose = row?.controlPose(roles[i]);
      if (pose?.present) {
        // A corner socket points along its exhaust; this jet wants the push.
        seat.x = pose.x; seat.y = pose.y; seat.z = pose.z;
        seat.ax = -pose.ax; seat.ay = -pose.ay; seat.az = -pose.az;
      } else {
        const long = REACH[i] * radius, side = -flank * RCS_GEOMETRY.side * radius;
        seat.x = local.x + fx * long - fz * side;
        seat.y = 0;
        seat.z = local.z + fz * long + fx * side;
        seat.ax = -fz * flank; seat.ay = 0; seat.az = fx * flank;
      }
    }
    if (camera) jets.setCamera(camera);
    applyPlayerRetroVolume(jets, seats, Math.abs(demand), dt, a11y, params);
  };
  return jets;
}
