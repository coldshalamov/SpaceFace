import { COMBAT_PACE_MIN_SCALE, COMBAT_PACE_TIME_SOURCE } from '../core/timeEffects.js';
import { ADAPTIVE_PACE_ACCESSIBILITY_KEY, ADAPTIVE_PACE_DEFAULT } from '../core/gameState.js';
import { runLifetime } from './runSession.js';
import { isHostileToPlayer } from '../core/scannerReadModel.js';

export const COMBAT_PACE_ENGAGEMENT_SECONDS = 2;
const TICKS_PER_SAMPLE = 6;
const ATTACK_SECONDS = 0.5;
const RELEASE_SECONDS = 0.8;
const HOSTILES_REQUIRED = 3;
const MAX_SHIP_ROWS = 256;

// In Foundry Round 12, waves were already firing with most hulls 320-640 WU away.
// The trigger keeps those world-space radii; pace is gated by the player's own
// engagement, never by a crowd merely being nearby.
const HORIZONTAL_RADIUS_WU = 720;
const DEPTH_RADIUS_WU = 640;

function insidePaceRadius(pos, origin) {
  if (!pos) return false;
  const x = (pos.x - origin.x) / HORIZONTAL_RADIUS_WU;
  const z = (pos.z - origin.z) / DEPTH_RADIUS_WU;
  return x * x + z * z < 1;
}

/** Count hostile hulls inside the authored adaptive-pace radius, without allocating. */
export function countCombatPaceHostiles(state, player) {
  const index = state.entityIndex;
  if (!index?.__spacefaceEntityIndexV1 || index.ready !== true || !player?.pos) return 0;

  const ships = index.shipLike || index.ships;
  let count = 0;
  for (let i = 0, end = Math.min(ships?.length ?? 0, MAX_SHIP_ROWS); i < end; i++) {
    const ship = ships[i];
    // A hull can die or change type before it is swept out of the index.
    if (!ship || ship.alive === false || (ship.type !== 'ship' && ship.type !== 'drone')) continue;
    if (insidePaceRadius(ship.pos, player.pos) && isHostileToPlayer(ship, player.team, state)) count++;
  }
  return count;
}

/**
 * The whole feature is compiled behind ADAPTIVE_PACE_DEFAULT. Once enabled for a build, the
 * player-facing accessibility preference defaults on and can be switched off explicitly.
 */
export function adaptiveCombatPaceEnabled(state, featureDefault = ADAPTIVE_PACE_DEFAULT) {
  return featureDefault === true
    && state?.settings?.accessibility?.[ADAPTIVE_PACE_ACCESSIBILITY_KEY] !== false;
}

function hasEligibleFlight(state, enabled = adaptiveCombatPaceEnabled) {
  const run = state.run;
  if (state.mode !== 'flight' || !enabled(state)
    || state.ui?.docked === true || state.ui?.dockedStationId != null
    || state.jump?.state === 'CHARGING' || state.jump?.state === 'JUMPING') return false;
  return (run?.kind === 'adventure' && run.result == null)
    || (run?.kind === 'survival' && run.ruleset === 'swarm' && run.phase === 'active');
}

export function createCombatPaceController(timeEffects, options = null) {
  const enabled = options && typeof options.enabled === 'function'
    ? options.enabled
    : adaptiveCombatPaceEnabled;
  let player = null;
  let world = null;
  let sectorId = null;
  let enterSerial = null;
  let indexEpoch = null;
  let lifetime = null;
  let runKind = null;
  let wave = null;
  let ticksUntilSample = 0;
  let hostileCount = 0;
  let engagementSeconds = 0;
  let targetSlowdown = 0;
  let slowdown = 0;
  let rampFromSlowdown = 0;
  let rampSeconds = 0;
  let publishedScale = 1;

  function publish(scale) {
    if (scale === publishedScale) return;
    publishedScale = scale;
    if (scale === 1) timeEffects.clear(COMBAT_PACE_TIME_SOURCE);
    else timeEffects.set(COMBAT_PACE_TIME_SOURCE, { scale });
  }

  function reset() {
    player = null;
    world = null;
    sectorId = null;
    enterSerial = null;
    indexEpoch = null;
    lifetime = null;
    runKind = null;
    wave = null;
    ticksUntilSample = 0;
    hostileCount = 0;
    engagementSeconds = 0;
    targetSlowdown = 0;
    slowdown = 0;
    rampFromSlowdown = 0;
    rampSeconds = 0;
    publish(1);
  }

  function noteEngagement() {
    engagementSeconds = COMBAT_PACE_ENGAGEMENT_SECONDS;
  }

  function update(dt, state) {
    const livePlayer = hasEligibleFlight(state, enabled) ? state.entities?.get(state.playerId) : null;
    if (!livePlayer?.pos || livePlayer.alive === false) {
      if (player !== null || publishedScale !== 1) reset();
      return;
    }
    const nextWorld = state.world;
    const nextSectorId = nextWorld?.currentSectorId;
    const nextEnterSerial = nextWorld?.enterSerial;
    const nextIndexEpoch = state.entityIndex?.laneEpoch;
    const nextLifetime = runLifetime(state.run) || state.run;
    const nextRunKind = state.run.kind;
    const nextWave = state.run.wave;
    if (player !== livePlayer || world !== nextWorld || sectorId !== nextSectorId
      || enterSerial !== nextEnterSerial || indexEpoch !== nextIndexEpoch
      || lifetime !== nextLifetime || runKind !== nextRunKind || wave !== nextWave) {
      reset();
      player = livePlayer;
      world = nextWorld;
      sectorId = nextSectorId;
      enterSerial = nextEnterSerial;
      indexEpoch = nextIndexEpoch;
      lifetime = nextLifetime;
      runKind = nextRunKind;
      wave = nextWave;
    }
    if (!(dt > 0)) return;

    if (ticksUntilSample === 0) {
      hostileCount = countCombatPaceHostiles(state, player);
      ticksUntilSample = TICKS_PER_SAMPLE;
    }
    ticksUntilSample--;

    engagementSeconds = Math.max(0, engagementSeconds - dt);
    const engaged = engagementSeconds > 0 && hostileCount >= HOSTILES_REQUIRED;
    const nextTargetSlowdown = engaged ? (1 - COMBAT_PACE_MIN_SCALE) : 0;
    if (nextTargetSlowdown !== targetSlowdown) {
      targetSlowdown = nextTargetSlowdown;
      rampFromSlowdown = slowdown;
      rampSeconds = 0;
    }

    if (slowdown !== targetSlowdown) {
      const duration = targetSlowdown > rampFromSlowdown ? ATTACK_SECONDS : RELEASE_SECONDS;
      rampSeconds = Math.min(duration, rampSeconds + dt);
      const t = duration > 0 ? rampSeconds / duration : 1;
      const eased = 0.5 - 0.5 * Math.cos(Math.PI * t);
      slowdown = t >= 1 ? targetSlowdown
        : rampFromSlowdown + (targetSlowdown - rampFromSlowdown) * eased;
      // Publish the smooth scalar exactly. Quantising it made projectile interpolation
      // micro-hold at every cent boundary; the fixed-step sim still receives unchanged dt.
      publish(1 - slowdown);
    }
  }

  return { update, reset, noteEngagement };
}
