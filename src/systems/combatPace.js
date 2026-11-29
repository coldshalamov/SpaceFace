import { COMBAT_PACE_MIN_SCALE, COMBAT_PACE_TIME_SOURCE } from '../core/timeEffects.js';
import { runLifetime } from './runSession.js';
import { isHostileToPlayer } from './scannerReadModel.js';

const TICKS_PER_SAMPLE = 6;
const ATTACK_SECONDS = 0.35;
const RELEASE_SECONDS = 0.6;
const CROWD_START = 4;
const CROWD_FULL = 12;
const ORDNANCE_WEIGHT = 0.125;
const ORDNANCE_LIMIT = 3;
const MAX_SHIP_ROWS = 256;
const MAX_PROJECTILE_ROWS = 512;

// In Foundry Round 12, waves were already firing with most hulls 320–640 WU away.
// Count that approach with a tapered edge so pace eases in as the encounter gathers.
// World-space measurements stay independent of the player's camera and viewport.
const HORIZONTAL_RADIUS_WU = 720;
const DEPTH_RADIUS_WU = 640;
const INNER_DISTANCE_SQUARED = 0.36;

function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

function proximity(pos, origin) {
  if (!pos) return 0;
  const x = (pos.x - origin.x) / HORIZONTAL_RADIUS_WU;
  const z = (pos.z - origin.z) / DEPTH_RADIUS_WU;
  const distanceSquared = x * x + z * z;
  if (!(distanceSquared < 1)) return 0;
  return Math.min(1, (1 - distanceSquared) / (1 - INNER_DISTANCE_SQUARED));
}

/** Sample combat pressure from the maintained simulation lanes, without allocating. */
export function sampleCombatPacePressure(state, player) {
  const index = state.entityIndex;
  if (!index?.__spacefaceEntityIndexV1 || index.ready !== true || !player?.pos) return 0;

  const ships = index.shipLike || index.ships;
  let crowd = 0;
  for (let i = 0, end = Math.min(ships?.length ?? 0, MAX_SHIP_ROWS); i < end; i++) {
    const ship = ships[i];
    // A hull can die or change type before it is swept out of the index.
    if (!ship || ship.alive === false || (ship.type !== 'ship' && ship.type !== 'drone')) continue;
    const weight = proximity(ship.pos, player.pos);
    if (weight > 0 && isHostileToPlayer(ship, player.team, state)) {
      crowd += weight;
      if (crowd >= CROWD_FULL) return 1;
    }
  }
  if (crowd <= CROWD_START) return 0;

  const projectiles = index.projectiles;
  let ordnance = 0;
  // The weapon lane is oldest-first and caps live projectiles at 420. Start with the
  // newest rows so pending removals ahead of that live cohort cannot consume the budget.
  for (let i = (projectiles?.length ?? 0) - 1, end = Math.max(0, i + 1 - MAX_PROJECTILE_ROWS); i >= end; i--) {
    const projectile = projectiles[i];
    if (!projectile || projectile.alive === false || projectile.type !== 'projectile'
      || projectile.collides === false || projectile.ttl <= 0) continue;
    ordnance += proximity(projectile.pos, player.pos) * ORDNANCE_WEIGHT;
    if (ordnance >= ORDNANCE_LIMIT) break;
  }
  const ordnanceGate = clamp01((crowd - CROWD_START) / ORDNANCE_LIMIT);
  return clamp01((crowd - CROWD_START + Math.min(ordnance, ORDNANCE_LIMIT) * ordnanceGate)
    / (CROWD_FULL - CROWD_START));
}

function hasEligibleFlight(state) {
  const run = state.run;
  if (state.mode !== 'flight' || state.settings?.gameplay?.adaptiveCombatPace !== true
    || state.ui?.docked === true || state.ui?.dockedStationId != null
    || state.jump?.state === 'CHARGING' || state.jump?.state === 'JUMPING') return false;
  return (run?.kind === 'adventure' && run.result == null)
    || (run?.kind === 'survival' && run.ruleset === 'swarm' && run.phase === 'active');
}

export function createCombatPaceController(timeEffects) {
  let player = null;
  let world = null;
  let sectorId = null;
  let enterSerial = null;
  let indexEpoch = null;
  let lifetime = null;
  let runKind = null;
  let wave = null;
  let ticksUntilSample = 0;
  let previousSampleWasDense = false;
  let targetSlowdown = 0;
  let slowdown = 0;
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
    previousSampleWasDense = false;
    targetSlowdown = 0;
    slowdown = 0;
    publish(1);
  }

  function update(dt, state) {
    const livePlayer = hasEligibleFlight(state) ? state.entities?.get(state.playerId) : null;
    if (!livePlayer?.pos || livePlayer.alive === false) {
      if (player !== null) reset();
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
      const pressure = sampleCombatPacePressure(state, player);
      targetSlowdown = previousSampleWasDense ? (1 - COMBAT_PACE_MIN_SCALE) * pressure : 0;
      previousSampleWasDense = pressure > 0;
      ticksUntilSample = TICKS_PER_SAMPLE;
    }
    ticksUntilSample--;

    if (slowdown !== targetSlowdown) {
      const timeConstant = targetSlowdown > slowdown ? ATTACK_SECONDS : RELEASE_SECONDS;
      slowdown += (targetSlowdown - slowdown) * (1 - Math.exp(-dt / timeConstant));
      if (targetSlowdown === 0 && slowdown < 0.005) slowdown = 0;
      publish(Math.round((1 - slowdown) * 100) / 100);
    }
  }

  return { update, reset };
}
