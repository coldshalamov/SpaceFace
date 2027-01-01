import { clampNumber, damp, finite, smoothstep } from '../math.js';
import { resolveCraftProportions } from '../craftProportions.js';
import { arenaFloorLawFor } from '../../data/arenaFloorLaw.js';
import { isPlayerSaucer } from '../../data/saucer.js';
import { activeRaceMission, activeSteerLock, resolveSteeringView } from '../../systems/racingSteer.js';
import { isRacingCorridorSession } from '../../world/racingCorridor.js';
import { returnBlocked } from './surfaceReturn.js';

// A contract can put the camera at the stern without changing its planar helm.
// Resolve the view being flown, never the yaw or blend of the camera following it.
export function isChaseFlight(state) {
  if (resolveSteeringView(state) !== 'racing' || activeSteerLock(state) || isRacingCorridorSession(state)) return false;
  const race = activeRaceMission(state);
  if (race && (!race.params?.sectionMission || ['grid', 'chase'].includes(race.params.phase))) return false;
  return !isPlayerSaucer(state.entities?.get?.(state.playerId));
}

// The return to overhead takes a moment once the ship clears a wreck.
// Keep real hull hits in 3D until the ship is back on the deck.
export function usesSpatialGunAim(state) {
  if (isChaseFlight(state)) return true;
  return state.run?.kind === 'adventure' && Math.abs(state.entities?.get?.(state.playerId)?.pos?.y) > 0.025
    && resolveSteeringView(state) === 'overhead' && !isRacingCorridorSession(state);
}

// Keep the belly clear of the non-colliding freight traffic below Helios.
// The upper lane has room for a longer climb and a dive back through the Line.
const OPEN_SKY = Object.freeze({ floorY: -72, ceilingY: 144 });

export function chaseBounds(state, entity) {
  const deck = arenaFloorLawFor(state?.run?.arenaId);
  let { floorY, ceilingY } = OPEN_SKY;
  if (deck) {
    // Match the Foundry keel collider. Leave a little daylight under the keel.
    const radius = entity.physicsBody?.radius || entity.radius || 14;
    const halfHeight = Math.max(6, (resolveCraftProportions(entity).height || 0.35) * radius);
    floorY = Math.min(0, deck.floorTopY + halfHeight + 1);
  }
  for (const box of state?.depthBoxes || []) {
    // A pit below the Line is not a roof over a ship crossing above it.
    const y = finite(entity.pos.y);
    if (!box?.at || Math.abs(entity.pos.x - box.at.x) > box.halfX
      || Math.abs(entity.pos.z - box.at.z) > box.halfZ || box.floorY > 0 || box.ceilingY < 0
      || y > box.ceilingY || y < box.floorY) continue;
    floorY = Math.max(floorY, box.floorY);
    ceilingY = Math.min(ceilingY, box.ceilingY);
  }
  return floorY === OPEN_SKY.floorY && ceilingY === OPEN_SKY.ceilingY ? OPEN_SKY : { floorY, ceilingY };
}

// In Adventure a level nose keeps the altitude the pilot chose. Within a few
// units of the shared plane it settles onto it, so an ordinary flight does not
// drift just above every other hull. Swarm still returns to its fighting deck.
const DECK_SETTLE = 3;

function neutralClimb(state, entity) {
  const y = finite(entity.pos.y);
  if ((state.run?.kind === 'adventure' && Math.abs(y) > DECK_SETTLE) || returnBlocked(state, entity)) return 0;
  return clampNumber(-y * 1.3, -54, 54);
}

// A menu or a manoeuvre can take the stick for a moment without ending the
// chase. Automatic flight, docking and a dead hull all belong on the plane.
function keepsAltitude(state, entity) {
  return state.run?.kind === 'adventure' && Math.abs(finite(entity.pos.y)) > DECK_SETTLE
    && entity.alive !== false && !entity.flags?.docked && !state.ui?.docked
    && !state.nav?.autopilot?.active && !state.input?.autopark && isChaseFlight(state);
}

// Only the physics owner integrates position. Positive Y climbs, positive bank
// lowers the right wing. This servo yields to contact impulses between ticks.
export function stepChaseFlight(entity, state, input, pitchIntent, dt, authority) {
  const y = finite(entity.pos.y);
  const { floorY, ceilingY } = chaseBounds(state, entity);
  const pitch = input.brake ? 0 : clampNumber(finite(pitchIntent), -1, 1) * authority;
  const turn = input.turn;
  const room = pitch > 0 ? ceilingY - y : y - floorY;
  const bank = damp(finite(entity.bank), turn * 0.98 * authority, turn ? 9 : 12, dt);
  entity.bank = Math.abs(bank) < 0.0005 ? 0 : bank;
  // Feed the stick through immediately while the wings catch up. The existing
  // drive kernel still limits yaw with the hull's own torque and turn authority.
  input.turn = turn * (0.65 + 0.35 * Math.max(0, Math.sign(turn) * bank / 0.98));
  // Roll off only the outward command. Ease back inside the limit even if
  // the stick stays pinned after a contact. Small deck clearances still
  // need the full stroke near the Line.
  const span = pitch > 0 ? ceilingY : -floorY;
  const cushion = Math.min(36, span * 0.7);
  // A limit on the Line itself has no stroke of its own, as in the Dione pit.
  // Ease over a short distance so a hull beneath it can still climb out.
  const edge = smoothstep(1 - room / (cushion || 12));
  const target = pitch * 0.54 * (1 - edge);
  entity.pitch = damp(finite(entity.pitch), target, pitch ? 10 : 13, dt);
  if (Math.abs(entity.pitch) < 0.0005) entity.pitch = 0;
  const heading = finite(entity.rot);
  const forward = finite(entity.vel.x) * Math.cos(heading) + finite(entity.vel.z) * Math.sin(heading);
  const climb = Math.sin(entity.pitch) * clampNumber(forward + 36, 36, 116);
  const push = Math.max(0, cushion * 0.08 - room) * 3;
  const desired = pitch ? climb - Math.sign(pitch) * push : neutralClimb(state, entity);
  entity.vel.y = clampNumber(damp(finite(entity.vel.y), desired, 13, dt),
    Math.min(0, floorY - y) * 7, Math.max(0, ceilingY - y) * 7);
  entity._chaseFlight = true;
  entity._chaseFloorY = floorY;
  entity._chaseCeilingY = ceilingY;

  // The first deliberate steering gesture lights cruise. A full stop disarms
  // it until the pilot flies again, even if still sliding after a brake tap.
  if (input.brake || (state.input?.autoFire && state.input.autoTargetVector?.active && !state.input.manualFlightInput)) {
    entity._chaseThrottle = 0;
    return;
  }
  if (pitch || turn || entity._chaseThrottle) {
    entity._chaseThrottle = damp(finite(entity._chaseThrottle), 0.68, 4, dt);
  }
  if (!input.throttle) input.throttle = finite(entity._chaseThrottle) * Math.cos(entity.pitch);
}

export function levelChaseFlight(entity, dt, state) {
  if (!entity._chaseFlight) return;
  entity._chaseThrottle = 0;
  entity.pitch = damp(finite(entity.pitch), 0, 12, dt);
  const y = finite(entity.pos.y);
  if (state && (returnBlocked(state, entity) || keepsAltitude(state, entity))) {
    entity.vel.y = damp(finite(entity.vel.y), 0, 20, dt);
    return;
  }
  // Bleed into the overhead return without reversing the whole climb in a
  // single tick. Keep the last approach monotonic at low simulation rates.
  const toward = -Math.sign(y);
  const speed = Math.max(0, toward * finite(entity.vel.y));
  const distance = Math.abs(y);
  entity.vel.y = toward * Math.min(distance * 8, damp(speed, Math.min(distance * 8, 108), 20, dt));
  if (Math.abs(y) < 0.025 && Math.abs(entity.pitch) < 0.001) {
    entity.vel.y = entity.pitch = 0;
    entity._chaseFlight = false;
  }
}
