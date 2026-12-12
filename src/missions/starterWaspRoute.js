import { STARTER_JOBS, starterRamSentence } from '../data/starterJobs.js';
import { occupantGenerationOf } from '../core/entity.js';
import { makeEnemySpawnSpec } from '../systems/enemySpawnSpec.js';
import { resolveClearSpawnPos } from '../systems/spawnClearance.js';

export function isBlindPass(m) {
  return m?.source === 'starterJob' && m.type === 'bounty_hunt' && m.params?.starterJobId === 'starter_wasp'
    && m.params.starterStep === 2 && m.params.starterEncounter === 'blind_pass';
}

// A real, law-protected merchant masks the runner. The merchant is never a bounty
// slot, and the runner keeps its regular collision body, vitals and kill receipt.
const passes = new WeakMap();
export function stageBlindPass(owner, m, mark, player) {
  if (m.params.blindPassFlown || passes.has(m) || !mark?.data?.ai || !player?.pos) return;
  const dx = player.pos.x - mark.pos.x, dz = player.pos.z - mark.pos.z;
  const distance = Math.hypot(dx, dz);
  if (distance < 150) return;
  const angle = Math.atan2(dz, dx);
  const spec = makeEnemySpawnSpec('mule_trader', 1, {
    x: mark.pos.x + 84 * dx / distance, z: mark.pos.z + 84 * dz / distance,
  }, { startedTick: owner.state.tick });
  spec.team = 2;
  spec.rot = angle;
  spec.data.trafficRole = 'hauler';
  spec.data.name = 'Wide Berth';
  spec.data.scanLabel = 'Wide Berth — civilian freight';
  spec.data.ai.passive = true;
  spec.data.ai.allowPassiveManeuver = false;
  spec.data.intent = { moveX: 0, moveZ: 0, aimAngle: angle, fire: false, boost: false };
  const requester = `mission:${m.id}`;
  const budget = owner.helpers.spawnBudget;
  if (budget?.request && !budget.request(1, requester)) return;
  let merchant;
  try {
    resolveClearSpawnPos(owner.state, spec);
    merchant = owner.helpers.spawnEntity(spec);
  } finally {
    if (!merchant) budget?.releaseSome?.(requester, 1);
  }
  if (!merchant) return;
  budget?.bindEntity?.(merchant.id, requester);
  mark.data.ai.passive = true;
  mark.data.ai.allowPassiveManeuver = false;
  passes.set(m, { mark, merchant, angle, markGen: occupantGenerationOf(mark),
    merchantGen: occupantGenerationOf(merchant), turnAt: null });
}

function stillBound(state, ship, generation) {
  return ship.alive && state.entities.get(ship.id) === ship && occupantGenerationOf(ship) === generation;
}

export function releaseBlindPass(owner, m) {
  const pass = passes.get(m);
  if (!pass) return;
  passes.delete(m);
  const { mark, merchant, markGen, merchantGen } = pass;
  if (stillBound(owner.state, merchant, merchantGen)) {
    merchant.data.ai.passive = false;
    delete merchant.data.ai.allowPassiveManeuver;
    owner.helpers.spawnBudget?.releaseEntity?.(merchant.id);
  }
  if (stillBound(owner.state, mark, markGen)) {
    mark.data.ai.passive = false;
    delete mark.data.ai.allowPassiveManeuver;
  }
}

export function steerBlindPass(owner, m, player) {
  const pass = passes.get(m);
  if (!pass) return;
  const { state } = owner;
  const { mark, merchant, markGen, merchantGen, angle } = pass;
  if (stillBound(state, mark, markGen) && stillBound(state, merchant, merchantGen)
    && merchant.hull === merchant.hullMax && mark.hull === mark.hullMax) {
    const range = Math.hypot(player.pos.x - merchant.pos.x, player.pos.z - merchant.pos.z);
    if (pass.turnAt == null) {
      if (range > 850) return;
      pass.turnAt = state.simTime;
      owner.bus.emit('comms:popup', { sender: merchant.data.name, category: 'personal', ttl: 5,
        text: 'Wide turn! Wire’s tucked under my stern. Come around or wait for a clean shot.' });
    }
    // Flight owns the heavy's actual turn, thrust and collision response. A pilot
    // cutting around the stern flushes the mark before the long lane opens.
    const intent = merchant.data.intent;
    intent.aimAngle = angle + Math.PI / 2;
    intent.moveZ = Math.cos(intent.aimAngle - merchant.rot) > 0.65 ? 0.65 : 0;
    if (range > 185 && state.simTime - pass.turnAt < 3.25) return;
  }
  m.params.blindPassFlown = true;
  releaseBlindPass(owner, m);
}

// Route readout for the starter writs.
// Keep the original exported name for the mission waypoint reader and older consumers.
// The ordinary bounty spawner, durable slots and kill receipt still own the job.
export function firstWaspRouteFocus(m, state) {
  const job = STARTER_JOBS.find(row => row.id === m?.params?.starterJobId && row.requiredModule === 'mod_ram_plate');
  if (!job) return null;
  const step = job.steps.find(row => row.step === m?.params?.starterStep);
  if (!step || m?.status !== 'active' || m.source !== 'starterJob' || m.type !== step.type
    || m.destSectorId !== 'sector_helios_prime' || m.destStationId !== 'station_helios'
    || m.params?.starterJobId !== job.id || m.params.starterStep !== step.step
    || m.params.requiredModule !== job.requiredModule || m.params.markName !== step.runnerName
    || m.storyTarget?.role !== 'board_writ' || m.storyTarget.name !== step.runnerName) return null;

  const base = { label: `${step.runnerName} — gate runner`, stationId: null,
    sectorId: m.destSectorId };
  if (state?.world?.currentSectorId !== m.destSectorId) {
    return { ...base, reason: `Return to Helios Prime to find ${step.runnerName}. ${starterRamSentence(m.params)}.` };
  }
  for (const id of m.targetEntityIds || []) {
    const e = state.entities?.get(id);
    const d = e?.data;
    // Continue's ordinary mission-target record keeps the exact durable slot, not
    // storyTargetId. The existing spawner re-dresses slot zero as the named mark.
    const namedMark = d?.storyTargetId != null
      ? !!m.storyTarget.id && d.storyTargetId === m.storyTarget.id
      : d?.missionId === m.id && d.missionTargetSlot === 0
        && d.identityKey === `mission:${m.id}:0` && !!d.worldRecordId;
    // IDs can be recycled. A stale id must never put a runner's name on another hull.
    if (!e || e.alive !== true || e.data?.missionTag !== m.id
      || !namedMark
      || !Number.isFinite(e.pos?.x) || !Number.isFinite(e.pos?.z)
      || [e.sectorId, e.homeSectorId, e.data.sectorId, e.data.homeSectorId]
        .some(sector => sector && sector !== m.destSectorId)) continue;
    return { ...base, targetEntityId: e.id, pos: { x: e.pos.x, z: e.pos.z },
      reason: starterRamSentence(m.params) };
  }
  return { ...base, reason: `No live ${step.runnerName} contact located. Keep this writ tracked; a missing contact is not a completed job.` };
}
