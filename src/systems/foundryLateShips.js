// The spare key of a staged Foundry door stage. When its ships are dead and its wall still stands, the level's
// keeper asks for more (foundry:lateShips, src/systems/foundryLevel.js). They join the round, so it stays open
// while one lives, and they pay nothing. If there is no room for them the keeper asks again.
//
//   foundry:lateArrived { stageId, serial, enemyId, ids, wave, t }

import { foundryStageCastFor } from '../data/foundryStageCast.js';
import { foundryLevelOf, foundryStageAt } from '../data/foundryStages.js';
import { swarmGateFor } from '../data/swarmMode.js';
import { waveOwnerId } from './survivalWave.js';
import { levelForWave, materializeWaveBatch } from './waveMaterialization.js';

/** Its own numbers in the round's seeded placement, clear of the schedule's, the stream's and a pack call's. */
const LATE_PACKAGE_INDEX = 96;

export function admitFoundryLateShips(ctx, request) {
  const { state, bus, helpers } = ctx;
  const { run } = state;
  const stage = foundryStageAt(foundryLevelOf(run), request.wave);
  if (stage?.id !== request.stageId || run.phase !== 'active' || run.wave !== request.wave) return [];
  const landed = [];
  for (const [index, ship] of foundryStageCastFor(stage.id).late.entries()) {
    const count = Math.min(ship.count, helpers.spawnLedger?.hullsFit() ?? ship.count);
    if (!(count > 0)) continue;
    const { spawnedIds } = materializeWaveBatch(ctx, {
      ownerId: waveOwnerId(run.wave),
      enemyId: ship.enemyId,
      level: levelForWave(run.wave),
      count,
      gateGroup: swarmGateFor(run.wave, request.serial),
      seed: run.seed,
      wave: run.wave,
      packageIndex: LATE_PACKAGE_INDEX + index,
      batchIndex: request.serial,
      swarm: true,
      arenaId: run.arenaId,
      weaponDamageMult: ship.weaponDamageMult,
      foundryShip: ship,
    });
    if (!spawnedIds.length) continue;
    helpers.spawnLedger?.chargeHulls(spawnedIds.length);
    landed.push(...spawnedIds);
    bus.emit('survivalWave:cohortJoined', { wave: run.wave, ids: spawnedIds });
    bus.emit('foundry:lateArrived', { stageId: stage.id, serial: request.serial, enemyId: ship.enemyId, ids: spawnedIds,
      wave: run.wave, t: state.simTime });
  }
  return landed;
}
