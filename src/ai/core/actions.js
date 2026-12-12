import { createSG03ActionPort } from '../sg03ActionPort.js';
import { NORMALIZED_THRUSTER_REQUEST_FLAG } from '../contracts.js';
import { adventureSenseSteeringOverride } from '../adventureSenses.js';
import { shapeNemesisManeuverRequest } from '../nemesisTactics.js';
import { namedFrameFor } from './worldView.js';

// The ordinary planner and a specialist taking over a hull must see the same
// pending actions and counter windows. SG03 still owns admission and execution.
const byState = new WeakMap();

export function coreActionPort(ctx) {
  const { state, bus } = ctx;
  let row = byState.get(state);
  if (!row || row.run !== state.meta || row.bus !== bus) {
    row = { run: state.meta, bus, port: createSG03ActionPort(ctx) };
    byState.set(state, row);
  }
  return row.port;
}

// Apply an informed counter before a sense order or the hull's steering limits.
// A specialist has already sampled this pilot before deciding on a maneuver.
export function adventureManeuverFor(request, state, actor, sensors, frame) {
  if (!actor) return request;
  if (actor.data?.nemesis) {
    const view = frame ?? namedFrameFor(sensors, actor.id, state.tick);
    request = shapeNemesisManeuverRequest(request, state, view);
  }
  return shapeAdventureSenseManeuverRequest(request, state, actor);
}

// A suspicious ship turns toward the disturbance with cold guns, a returning
// one heads for its post. Neither command may override an emergency brake.
export function shapeAdventureSenseManeuverRequest(request, state, actor) {
  if (!request || request.brake) return request;
  const entity = actor ?? state?.entities?.get?.(request.entityId);
  if (!entity?.pos) return request;
  const player = state.entities.get(state.playerId);
  if (!player) return request;
  const override = adventureSenseSteeringOverride(state, entity, player);
  if (!override) return request;
  const targetHeading = Math.atan2(override.goalZ - entity.pos.z, override.goalX - entity.pos.x);
  const forward = Math.max(0, Math.min(1, Number.isFinite(override.speedScale) ? override.speedScale : 1));
  const forceLocal = { ...request.forceLocal, forward };
  if (Object.isFrozen(request.forceLocal) || Object.isFrozen(request)) Object.freeze(forceLocal);
  const next = { ...request, targetHeading, forceLocal };
  if (override.holdFire === true) next.holdFire = true;
  if (typeof override.mode === 'string' && override.mode) next.senseMode = override.mode;
  if (request[NORMALIZED_THRUSTER_REQUEST_FLAG] === true) {
    Object.defineProperty(next, NORMALIZED_THRUSTER_REQUEST_FLAG, { value: true });
  }
  return Object.isFrozen(request) ? Object.freeze(next) : next;
}
