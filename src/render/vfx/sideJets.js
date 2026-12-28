// A sustained lateral command burns through the two pressure shoes on the opposite flank.
// Legacy previews without actuator provenance can still supply their own stick value.
import { PLAYER_RETRO_VOLUME_RECIPE } from '../thruster/recipes/plasmaStreamRecipe.js';
import { PlayerRetroJets, applyPlayerRetroVolume } from '../thruster/systems/playerRetroVolume.js';
import { BODY_SOCKET_ROLES } from '../thruster/bodySockets.js';
import { positive } from '../../core/math.js';
import { sideJetDemand } from '../../presentation/jetDemand.js';
export { sideJetDemand };

const LENGTH = 0.92;        // leave the main torch dominant in a turn
const PORT = Object.freeze([BODY_SOCKET_ROLES.RCS_BOW_PORT, BODY_SOCKET_ROLES.RCS_STERN_PORT]);
const STARBOARD = Object.freeze([BODY_SOCKET_ROLES.RCS_BOW_STARBOARD, BODY_SOCKET_ROLES.RCS_STERN_STARBOARD]);

export function createSideJets(THREE, scene) {
  const jets = new PlayerRetroJets(THREE, { name: 'sf-side-jets', recipe: PLAYER_RETRO_VOLUME_RECIPE });
  jets.attach(scene);
  const seats = [{ role: '' }, { role: '' }];
  const params = { ...PLAYER_RETRO_VOLUME_RECIPE, drive: 0, boost: 0, turbulence: 0 };
  let flank = 0;
  let owner = null, life;

  /** `row` is the player's presented socket row. */
  jets.stepSide = (player, row, actuators, strafeScale, moveX, profileId, camera, dt, a11y) => {
    if (owner !== player || life !== player?.occupantGeneration) {
      jets.reset(); owner = player; life = player?.occupantGeneration; flank = 0;
    }
    if (!player?.pos || !row || !actuators || actuators.disabled || player.flags?.docked) { jets.reset(); return; }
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
    for (let i = 0; i < 2; i++) {
      // A corner socket points along its exhaust; this jet wants the push.
      const seat = seats[i], pose = row.controlPose(roles[i]);
      if (!pose?.present) { jets.reset(); return; }
      seat.x = pose.x; seat.y = pose.y; seat.z = pose.z;
      // Only the estimated stern corner needs wing clearance. A measured
      // mouth already owns the full height and roll of its metal.
      if (i && !pose.mounted) row.liftOverDeck(seat, 0.2 * positive(player.radius, 6));
      seat.ax = -pose.ax; seat.ay = -pose.ay; seat.az = -pose.az;
    }
    if (camera) jets.setCamera(camera);
    applyPlayerRetroVolume(jets, seats, Math.abs(demand), dt, a11y, params);
    return demand ? roles : null;
  };
  return jets;
}
