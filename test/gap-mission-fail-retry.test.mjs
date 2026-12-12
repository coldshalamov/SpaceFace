import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { missions } from '../src/systems/missions.js';
import { economy } from '../src/systems/economy.js';
import { combat } from '../src/systems/combat.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { SECTORS } from '../src/data/sectors.js';
import { settleContractClauses } from '../src/data/contractClauses.js';
import { abandonSlotHtml } from '../src/ui/screens/missionLog.js';

function flight(t) {
  const sim = createSimulation({ seed: 22500, systems: [missions, economy, combat, tetherGameplay],
    helpers: { combatPhysics: { createAttachment: () => 1, cutAttachment: () => true } } });
  t.after(() => sim.dispose());
  const { state, bus, registry } = sim;
  const owner = registry.get('missions');
  const station = SECTORS.find(s => s.id === 'sector_helios_prime').stations.find(s => s.id === 'station_helios');
  state.mode = 'flight';
  state.player.credits = 20000;
  state.world.currentSectorId = 'sector_helios_prime';
  state.world.activeSector = { stations: [{ stationId: station.id, pos: { x: 80, z: 40 } }] };
  state.player.insurance.lastStationId = station.id;
  state.onboarding = { active: false, finished: true };
  const player = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, team: 0, pos: { x: 1500, z: 100 } }));
  state.playerId = player.id;
  const offer = owner._rollOffer('tow_recovery', { ...station, sectorId: state.world.currentSectorId },
    () => 0.25, 0, 0, { attachConditions: false });
  Object.assign(offer, { destStationId: station.id, destSectorId: state.world.currentSectorId, collateral_cr: 0 });
  state.missions.boards[station.id] = { slots: [offer] };
  assert.equal(owner.acceptMission(offer.id), true);
  const job = state.missions.active.find(m => m.type === 'tow_recovery');
  owner._ensureMissionTargets(job);
  const body = state.entities.get(job.targetEntityIds[0]);
  assert.equal(body.data.physicalRole, 'slag_core');
  owner.trackMission(job.id);
  const lines = [];
  bus.on('comms:popup', p => { if (p.id === 'tow_retry') lines.push(p.text); });
  const hook = () => {
    state.simTime += 2;
    ++state.tick;
    Object.assign(player.pos, { x: body.pos.x - 48, z: body.pos.z });
    state.input = { tetherMode: 'nearest', aimWorld: { ...body.pos }, aimAngle: 0, aimIntentActive: true,
      pointerScreen: { x: 0, y: 0, active: true }, actions: { tetherFire: true, tetherCut: false, reelDelta: 0, massline: null } };
    registry.get('tetherGameplay').update(1 / 60, state);
    state.input.actions.tetherFire = false;
    assert.equal(job.params.latchedTargetId, body.id);
    return registry.get('tetherGameplay')._active.attachmentId;
  };
  const drop = () => {
    const id = hook();
    assert.equal(registry.get('combat').kernel.attachments.breakAttachment(id, 'physics_break', player.id).ok, true);
    assert.equal(job.params.towRetry.phase, 'retryable');
  };
  return { sim, state, owner, job, body, player, bus, registry, lines, hook, drop };
}

test('broken tow holds position for 120 seconds and returns the same body, first retry free, later charge capped', t => {
  const { state, owner, job, body, bus, lines, drop } = flight(t);
  const quoted = job.reward_cr;
  const origin = { x: body.pos.x, z: body.pos.z };
  body.pos.x += 900;
  drop();
  assert.equal(job.reward_cr, quoted);
  assert.match(lines[0], /Line lost.*120 s.*Retry tow/);
  state.simTime += 119;
  owner.update(1 / 60, state);
  assert.equal(body.pos.x, origin.x + 900);
  state.simTime += 1;
  owner.update(1 / 60, state);
  assert.equal(body.pos.x, origin.x);
  assert.equal(body.pos.z, origin.z);
  assert.deepEqual(job.targetEntityIds, [body.id]);
  bus.emit('ui:trackMission', { missionId: job.id });
  assert.equal(job.params.towRetry.phase, 'running');
  drop();
  drop();
  const payout = Math.floor(quoted * 0.9);
  assert.equal(job.reward_cr, payout);
  const before = state.player.credits;
  bus.emit('ui:trackMission', { missionId: job.id });
  const dock = { x: 80, z: 40 };
  Object.assign(body.pos, dock);
  bus.emit('massline:throw', { payloadId: body.id, aimTargetId: null });
  assert.equal(job.status, 'completed');
  assert.equal(state.player.credits, before + settleContractClauses(job).rewardCr, 'clause bonuses apply to the discounted ticket');
});

test('berth recovery and Leave tow keep the ticket, Abandon still cancels permanently', t => {
  const { state, job, bus, registry, player, lines } = flight(t);
  const value = job.reward_cr;
  registry.get('combat').kill(player, 9);
  bus.emit('player:recoveryRequested', { source: 'after_action' });
  assert.ok(player.alive);
  assert.equal(job.status, 'active');
  assert.match(lines[0], /Ship lost/);
  assert.equal(job.reward_cr, value);
  bus.emit('ui:trackMission', { missionId: job.id });
  assert.match(abandonSlotHtml(job, job.title), /Leave tow.*Abandon/);
  bus.emit('ui:abandonMission', { missionId: job.id, keepTow: true });
  assert.equal(job.params.towRetry.phase, 'retryable');
  assert.equal(job.reward_cr, Math.floor(value * 0.9));
  assert.doesNotMatch(abandonSlotHtml(job, job.title), /Leave tow/);
  bus.emit('ui:abandonMission', { missionId: job.id });
  assert.equal(state.missions.active.includes(job), false);
  assert.equal(job.status, 'failed');
});
