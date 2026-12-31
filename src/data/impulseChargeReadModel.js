// Read-only impulse-charge rules shared by the simulation owner and presentation.
// Keep planning and fitting projections here so preview consumers do not load the tick system.
import { entityIndexLane } from '../core/entityIndexRead.js';
import { compareBombEntityIds } from '../combat/bombDynamics.js';
import { indexedTypeScan } from '../world/livingWorldViews.js';
import { IMPULSE_CHARGES } from './impulseCharges.js';
import { MODULE_BY_ID } from './modules.js';
import { isPlayerSaucer } from './saucer.js';
import { powerPressPoint } from './powerVerbBindings.js';
import { emergentPicture } from './emergentPrimitives.js';
import { isSwarmRun } from '../core/runState.js';
import { floorBodyHalfExtents } from '../core/physics/bodyShape.js';
import { arenaFloorLawFor, FLOOR_CARRY_DECK_GAP, FLOOR_CARRY_RATE, isFloorLawBody } from './arenaFloorLaw.js';

// A Swarm draft supplies new charges. Adventure pilots can refill a fitted
// rack at Shipworks or buy loose impulse charges even without a fitted rack.
export function emptyOrdnanceHint(state) {
  if (isSwarmRun(state?.run)) return 'No charges — more next round';
  const cells = state?.bombs?.rack?.cells;
  return Array.isArray(cells) && cells.some(cell => cell?.id)
    ? 'Bomb rack empty — rearm at Shipworks'
    : 'No impulse charges — buy at a market';
}

export function arsenalTimeS(state) {
  if (Number.isFinite(state?.simTime)) return state.simTime;
  const tick = Number(state?.tick);
  return Number.isFinite(tick) ? tick / 60 : 0;
}

// — armed explosives (what a second Bomb press will set off; R17) ───────────────────────────────

/**
 * Count the explosives a Bomb press will detonate, by the owners' own predicates:
 * armed sticky impulse charges (impulseCharges `_handleDetonate`), armed drift bombs
 * (bombs `commandDetonate`: phase 'drift', not retired, past its arming time) and planted
 * sticky-detonator charges (emergentPrimitives `detonateStickies`).
 */
export function armedOrdnanceCounts(state, nowS = arsenalTimeS(state), command = null, bay = null) {
  const owner = state && state.playerId;
  let charges = 0;
  for (const e of indexedTypeScan(state, 'charges')) {
    if (e && e.alive && e.type === 'charge' && e.data && e.data.ownerId === owner && e.data.armed) {
      charges++;
      command?.charges.push(e);
    }
  }
  const bombs = countArmedBombs(state, nowS, command, bay);
  let plants = 0;
  const stickies = emergentPicture(state)?.stickies;
  if (Array.isArray(stickies)) for (const s of stickies) if (s && s.armed && s.ownerId === owner) {
    plants++;
    command?.plants.add(s);
  }
  return { charges, bombs, plants, total: charges + bombs + plants };
}

// The bay also reports world capacity and lingering fields. Its drift indicator
// includes a retired bomb until it leaves play, even though a press cannot detonate it.
export function countArmedBombs(state, nowS, command = null, bay = null) {
  const owner = state?.playerId;
  let bombs = 0, worldCount = 0, deployed = 0, fields = 0, armedCount = 0;
  const source = entityIndexLane(state, 'bombs') || state?.entityList || [];
  for (const e of source) {
    if (!e?.alive || e.type !== 'bomb') continue;
    worldCount++;
    const data = e.data;
    if (data?.ownerId !== owner) continue;
    deployed++;
    if (data?.phase === 'field') fields++;
    if (data?.phase !== 'drift' || !(nowS >= data.armedAt)) continue;
    armedCount++;
    if (data.retired) continue;
    bombs++;
    command?.bombs.push(e);
  }
  if (bay) {
    bay.deployed = deployed;
    bay.armedCount = armedCount;
    bay.fields = fields;
    bay.worldCount = worldCount;
  }
  return bombs;
}

// Only a Bomb edge snapshots membership. All three owners read this same step's
// selection before dispatching effects so listeners cannot grow it during a blast.
const commands = new WeakMap();
export function bombCommand(state) {
  const actions = state.input?.actions;
  if (!actions?.chargeDetonate) return null;
  const last = commands.get(state);
  if (last?.actions === actions && last.tick === state.tick) return last;
  const command = { actions, tick: state.tick, bombs: [], charges: [], plants: new Set() };
  armedOrdnanceCounts(state, arsenalTimeS(state), command);
  command.bombs.sort(compareBombEntityIds);
  command.charges.sort(compareBombEntityIds);
  commands.set(state, command);
  return command;
}

const CHARGE_BY_ID = new Map(Object.entries(IMPULSE_CHARGES));

export const BOMB_PROPULSION_DIALS = Object.freeze({
  standoffRadii: 2.25,
  minStandoff: 13,
  // Preserve the authored 2.25R placement on small ships, but cap the clear gap behind a hull.
  maxSurfaceGapRadiusFrac: 0.5,
  relativeDropSpeed: 0,
  selfImpulseMult: 4.5,
  referenceSelfImpulseMin: 2200,
});

function chargeDef(id) {
  return CHARGE_BY_ID.get(id) || CHARGE_BY_ID.get('charge_standard');
}

export function activePlayerFittings(state) {
  const player = state && state.player;
  const activeShipIndex = Number.isInteger(player && player.activeShipIndex) && player.activeShipIndex >= 0
    ? player.activeShipIndex : 0;
  const owned = player && Array.isArray(player.ownedShips) ? player.ownedShips[activeShipIndex] : null;
  if (owned && Array.isArray(owned.fittings)) return owned.fittings;
  const playerEntity = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null;
  return Array.isArray(playerEntity?.data?.fittings) ? playerEntity.data.fittings : [];
}

function aimDir(player, state, aw) {
  if (aw) {
    const dx = aw.x - player.pos.x, dz = aw.z - player.pos.z;
    const len = Math.hypot(dx, dz);
    if (len > 1e-4) return Math.atan2(dz, dx);
  }
  const input = state.input;
  return (input && input.aimAngle != null) ? input.aimAngle : (player.rot || 0);
}

// An echo repeats the bearing, from the firing hull's new position and velocity.
export function chargeLaunchPose(player, { cf, sf, rise, spawnDistance, throwSpeed, trap }) {
  const pos = { x: player.pos.x + cf * spawnDistance, z: player.pos.z + sf * spawnDistance };
  const vel = { x: trap ? 0 : cf * throwSpeed + player.vel.x, z: trap ? 0 : sf * throwSpeed + player.vel.z };
  if (rise != null || player.pos.y || player.vel.y) {
    pos.y = (player.pos.y || 0) + (rise || 0) * spawnDistance;
    vel.y = trap ? 0 : (rise || 0) * throwSpeed + (player.vel.y || 0);
  }
  return { pos, vel };
}

export function repulsionTrapFitted(state) {
  return activePlayerFittings(state).some((id) => MODULE_BY_ID.get(id)?.mods?.repulsionTrap);
}

/** Maximum simultaneously deployed charges for the active player fit. */
export function resolveImpulseChargeCapacity(state) {
  const base = Math.max(1, Math.floor(Number(chargeDef('charge_standard').maxActive) || 1));
  const fittings = activePlayerFittings(state);
  let capacity = base;
  for (const id of fittings) {
    const declared = Number(MODULE_BY_ID.get(id)?.mods?.impulseChargeCapacity);
    if (Number.isFinite(declared)) capacity = Math.max(capacity, Math.floor(declared));
  }
  return capacity;
}

/** True only for a researched, fitted vector rack; the original charge rack/system stays live. */
export function bombPropulsionAvailable(state) {
  const player = state && state.player;
  const fittings = activePlayerFittings(state);
  const researched = new Set(player && player.researchedNodes || []);
  return fittings.some((id) => {
    const def = MODULE_BY_ID.get(id);
    return !!(def && def.mods && def.mods.bombPropulsion
      && (!def.requiresTech || researched.has(def.requiresTech)));
  });
}

// A plate can ride only this particular taut line. A new grip, even on
// the same body, cannot pick up a plate that has already left the cable.
export function chargeCableEnd(state, pilot, ride) {
  const line = state.player?.tether;
  if (!line?.active || line.attachmentId == null || state.input?.actions?.tetherCut
    || (line.phase !== 'capture' && line.phase !== 'loaded' && line.phase !== 'overload')
    || !pilot?.alive || pilot.id !== state.playerId || !isSwarmRun(state.run)) return null;
  const link = state.combat?.attachments?.byId?.[line.attachmentId];
  if (link?.state !== 'active' || link.ownerId !== pilot.id || link.targetId !== line.targetId
    || link.ownerGeneration == null || link.ownerGeneration !== pilot.occupantGeneration
    || link.targetGeneration == null) return null;
  if (ride && (ride.attachmentId !== line.attachmentId || ride.latchedTick !== line.latchedTick
    || ride.targetId !== line.targetId || ride.targetGeneration !== link.targetGeneration
    || ride.ownerGeneration !== link.ownerGeneration)) return null;
  const end = state.entities.get(link.targetId);
  return end?.alive && end.pos && end.vel && end.occupantGeneration === link.targetGeneration ? end : null;
}

// Lead only a selected floor body under the sampled point. A lock alone must
// never bend an unrelated throw.
function floorThrowTarget(state, aim) {
  if (!aim) return null;
  const law = arenaFloorLawFor(state.run?.arenaId);
  if (!law) return null;
  const line = state.player?.tether;
  const id = state.player?.targetId ?? (line?.active ? line.targetId : null);
  const host = id == null ? null : state.entities?.get(id);
  if (!isFloorLawBody(host) || host.alive === false || host._haul || host.data?.craneHeld) return null;
  const towed = line?.active && line.targetId === id;
  if (!towed && host.type !== 'wreck' && host.type !== 'asteroid' && host.type !== 'prop') return null;
  const carried = towed || host.data?.orbitHeld === true;
  const y = host.pos.y || 0, vy = host.vel?.y || 0;
  if (!carried && (vy >= 0 || state.tick - host._levelTick <= 1)) return null;
  if (Math.hypot(aim.x - host.pos.x, (aim.y ?? 0) - y, aim.z - host.pos.z) > host.radius) return null;
  const rest = law.floorTopY + floorBodyHalfExtents(host, host.physicsBody?.radius > 0 ? host.physicsBody : host).hy;
  const hover = carried ? Math.max(law.hoverY, rest + FLOOR_CARRY_DECK_GAP) : null;
  return { id, y, vy, rest, hover, gravity: law.gravity };
}

/** Unobstructed height estimate for the aimed load, shared with the plate preview. */
export function chargeTargetHeight(target, t) {
  const { y, vy, hover, gravity, rest } = target;
  if (hover == null) return Math.max(rest, y + vy * t - 0.5 * gravity * t * t);
  const offset = y - hover;
  return hover + (offset + (vy + FLOOR_CARRY_RATE * offset) * t) * Math.exp(-FLOOR_CARRY_RATE * t);
}

/** The exact deployment pose shared by the charge command and its held-key preview. */
export function chargeThrowPlan(state, player) {
  const actions = state.input && state.input.actions;
  // On the Saucer, down translates across the screen. Only an actual brake
  // command should switch its aimed throw to a trap or aft drop.
  const braking = !!(actions?.brake || state.input.brake
    || (Number(state.input.moveZ) < -0.5 && !isPlayerSaucer(player)));
  const trap = braking && repulsionTrapFitted(state);
  const chargeId = trap ? 'charge_repulsion_trap' : 'charge_standard';
  const def = chargeDef(chargeId);
  const aftDrop = bombPropulsionAvailable(state) && braking;
  const heading = Math.hypot(player.vel.x, player.vel.z) > 12
    ? Math.atan2(player.vel.z, player.vel.x) : (player.rot || 0);
  const pointer = state.input?.aimWorld;
  const pressed = powerPressPoint(state, 'bomb');
  const point = pressed ?? pointer;
  const end = !trap && !aftDrop && point && (pressed || state.input.aimIntentActive)
    ? chargeCableEnd(state, player) : null;
  const onLoad = end && Math.hypot(point.x - end.pos.x, (point.y ?? 0) - (end.pos.y || 0),
    point.z - end.pos.z) <= end.radius;
  const aim = onLoad ? end.pos : point;
  const floorTarget = !trap && !aftDrop && !onLoad ? floorThrowTarget(state, aim) : null;
  const noseR = player.radius || 6;
  const dir = trap ? heading + Math.PI : aftDrop ? (player.rot || 0) + Math.PI : aimDir(player, state, aim);
  let cf = Math.cos(dir), sf = Math.sin(dir), rise;
  if (floorTarget || player._chaseFlight || player.pos.y || player.vel.y || player.pitch || aim?.y) {
    // A sampled edge has priority. Never borrow height from a different live
    // pointer position. Wake drops stay level even while pitching the nose.
    rise = 0;
    if (!trap && !aftDrop) {
      let aimY = aim?.y ?? (aim && aim.x === pointer?.x && aim.z === pointer?.z ? pointer?.y : undefined);
      const run = aim ? Math.hypot(aim.x - player.pos.x, aim.z - player.pos.z) : 0;
      if (onLoad) aimY = end.pos.y || 0;
      if (floorTarget) {
        const t = Math.max(0, (Math.hypot(run, floorTarget.y - (player.pos.y || 0)) - noseR) / def.throwSpeed);
        aimY = chargeTargetHeight(floorTarget, t) - (player.vel.y || 0) * t;
      }
      const dy = Number.isFinite(aimY) ? aimY - (player.pos.y || 0) : 0;
      const pitch = Number.isFinite(aimY) && (run > 1e-4 || dy)
        ? Math.atan2(dy, run) : player.pitch || 0;
      const level = Math.cos(pitch);
      cf *= level;
      sf *= level;
      rise = Math.sin(pitch);
    }
  }
  const spawnDistance = trap ? noseR + 22 : aftDrop
    ? Math.max(
      BOMB_PROPULSION_DIALS.minStandoff,
      noseR + Math.min(
        noseR * (BOMB_PROPULSION_DIALS.standoffRadii - 1),
        def.radius * BOMB_PROPULSION_DIALS.maxSurfaceGapRadiusFrac,
      ),
    )
    : noseR;
  const throwSpeed = aftDrop ? BOMB_PROPULSION_DIALS.relativeDropSpeed : def.throwSpeed;
  const plan = { braking, trap, chargeId, def, aftDrop, dir, cf, sf, spawnDistance, throwSpeed };
  if (rise != null) plan.rise = rise;
  if (floorTarget) plan.floorTarget = floorTarget;
  Object.assign(plan, chargeLaunchPose(player, plan));
  if (onLoad) {
    const { attachmentId, latchedTick } = state.player.tether;
    const span = Math.hypot(end.pos.x - player.pos.x, (end.pos.y || 0) - (player.pos.y || 0), end.pos.z - player.pos.z);
    const fraction = Math.min(1, noseR / (span || 1));
    plan.cable = { attachmentId, latchedTick, ownerGeneration: player.occupantGeneration,
      targetId: end.id, targetGeneration: end.occupantGeneration, fraction, span };
    plan.vel.x += fraction * (end.vel.x - player.vel.x);
    plan.vel.z += fraction * (end.vel.z - player.vel.z);
    if (end.vel.y || player.vel.y) plan.vel.y = (plan.vel.y || 0) + fraction * ((end.vel.y || 0) - (player.vel.y || 0));
  }
  return plan;
}
