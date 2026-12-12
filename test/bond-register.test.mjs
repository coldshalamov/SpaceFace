import test from 'node:test';
import assert from 'node:assert/strict';
import { missionObjectiveOps } from '../src/systems/missionObjectiveOps.js';
import { missionSpawningOps } from '../src/systems/missionSpawningOps.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { combat, makeEnemySpawnSpec } from '../src/systems/combat.js';
import { missions } from '../src/systems/missions.js';
import { elroyLedgerNote } from '../src/story/campaign47a/elroyLedger.js';
import { registryContactReadout } from '../src/ui/sim/missionRecap.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { initCampaignSidecar } from '../src/story/campaign47a/campaignTransitions.js';

// Real Line input and kernel. Only the physics constraint and terminal payout are stubbed.
function fixture() {
  const state = createGameState({ seed: 31 });
  state.tick = 10; state.simTime = 10; state.mode = 'flight';
  state.world.currentSectorId = 'sector_charon_expanse'; state.ui.docked = false;
  state.entities = new Map(); state.entityList = []; state.playerId = 1;
  state.story.beatIndex = 2; initCampaignSidecar(state, 0);
  state.story.campaign47a.stepProgress['2'] = { completed: ['cinder_board', 'compost', 'nest'], updatedAtS: 0 };
  const player = { id: 1, occupantGeneration: 11, type: 'ship', alive: true, team: 'player', hull: 100, hullMax: 100, radius: 10, mass: 55, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {}, flags: {} };
  const spec = makeEnemySpawnSpec('wasp_swarmer', 1, { x: 50, z: 0 }, { factionId: 'faction_free', startedTick: 0 });
  const target = { ...spec, id: 2, occupantGeneration: 22, alive: true };
  target.data = { ...spec.data, storyTargetId: 'npc_elroy', storyTargetRole: 'register_mark' };
  const station = { type: 'station', alive: true, id: 33, pos: { x: 1800, z: 0 }, data: { stationId: 'station_expanse' } };
  const mission = { id: 'registry-test', status: 'active', storyTag: 'campaign47a:b2:elroy', type: 'bounty_hunt', destSectorId: 'sector_charon_expanse', destStationId: 'station_expanse', targetEntityIds: [2], storyTarget: { id: 'npc_elroy', role: 'register_mark', name: 'Elroy', label: 'UNKNOWN VESSEL' }, params: {}, objectiveTarget: 1 };
  state.entities.set(1, player); state.entities.set(2, target); state.entities.set(33, station);
  state.entityList = [player, target, station];
  state.missions.active = [mission]; state.player.targetId = 2;
  missionSpawningOps._stampMissionTargetIdentity.call({ state }, target, mission, 0);
  state.rockCore = { tier: 1, rating: 25 }; state.player.lineProgression = { classIndex: 1 };
  state.input = { tetherMode: 'nearest', aimWorld: { x: 50, z: 0 }, aimAngle: 0, aimIntentActive: true, autoFire: false, autoAim: null, pointerScreen: { x: 0, y: 0, active: true }, actions: { tetherFire: false, tetherCut: false, reelDelta: 0, massline: null } };
  const bus = createBus(), events = [];
  const helpers = { combatPhysics: { createAttachment: () => ({ id: 'bounded-constraint' }), cutAttachment: () => true, setAttachmentReel: ({ restLength }) => ({ restLength }) } };
  const kernel = getCombatKernel({ state, bus, helpers });
  const host = Object.assign({}, tetherGameplay);
  host.init({ state, bus, helpers, registry: { get: n => (n === 'actions' || n === 'combat') ? { kernel } : null } });
  const owner = Object.assign({ state, bus, _ensureCampaignSidecar() {}, _refreshTrackedMissionNav() {}, _sayStoryLine(text) { events.push({ say: text }); }, _completeMission(m) { m.status = 'completed'; events.push({ complete: m.params.investigationOutcome }); } }, missionObjectiveOps);
  owner._liveStation = missions._liveStation;
  bus.on('story:elroyResolved', p => events.push({ resolved: p.outcome }));
  bus.on('tether:reel', p => { events.push({ reel: p }); owner._onContract47aB2TetherReel(p); });
  bus.on('entity:killed', p => owner._onKill(p));
  function latch() {
    state.input.actions.tetherFire = true; host.update(1 / 60, state);
    state.input.actions.tetherFire = false; state.tick += 1; state.simTime += 1 / 60;
    const a = host._active && kernel.attachments.get(host._active.attachmentId);
    if (a) state.player.tether = { active: true, targetId: 2, attachmentId: a.id };
    return a;
  }
  function cut() {
    state.input.actions = { tetherFire: false, tetherCut: true, reelDelta: 0, massline: { cut: true } };
    host.update(1 / 60, state);
    state.input.actions = { tetherFire: false, tetherCut: false, reelDelta: 0, massline: null };
    state.tick += 18; state.simTime += 0.3; // clear the post-cut relatch cooldown
  }
  function berth() {
    player.pos.x = station.pos.x - 400;
    target.pos.x = player.pos.x + 50;
  }
  const h0 = { state, player, target, station, mission, bus, kernel, host, owner, events, latch, cut, berth };
  // Scan, real latch and a confirmed nearby reel (target 50 m away, reel to 49 m).
  h0.scannedAndReeled = () => {
    assert(owner._identifyContract47aB2({ targetId: 2 }));
    const a = latch(); assert(a);
    assert(kernel.attachments.reel(a.id, -1).ok);
    return a;
  };
  return h0;
}

const completions = h => h.events.filter(e => e.complete).length;

test('after scan and a confirmed nearby reel the writ stays active on cut, re-latches and delivers to Expanse Refinery on the line with no second reel', () => {
  const h = fixture();
  h.scannedAndReeled();
  assert.equal(h.mission.status, 'active', 'reel alone does not settle the writ');
  assert.equal(completions(h), 0);
  h.owner._tickRegistryTow(h.mission, 0);
  assert.equal(h.mission.status, 'active', 'no delivery while still at the worksite');

  h.cut();
  h.owner._tickRegistryTow(h.mission, 0);
  assert.equal(h.mission.status, 'active', 'cut without delivery keeps the writ active');
  assert.match(registryContactReadout(h.mission).objective, /reattach/i);
  assert.match(elroyLedgerNote(h.state.story), /UNVERIFIED/);
  assert.equal(completions(h), 0);

  const relatch = h.latch(); assert(relatch, 'real reattachment after the cut');
  assert.equal(h.mission.status, 'active');
  h.berth();
  h.owner._tickRegistryTow(h.mission, 0); // delivered on the reattached line; no reel at the berth
  assert.equal(h.mission.status, 'completed');
  assert.equal(h.mission.params.investigationOutcome, 'custody');
  assert.match(elroyLedgerNote(h.state.story), /CUSTODY FILED/);
  h.owner._onKill({ id: 2, killerId: 1 });
  assert.deepEqual(h.events.filter(e => e.resolved).map(e => e.resolved), ['custody']);
  assert.equal(completions(h), 1);
  assert(h.events.some(e => e.say && /Expanse Refinery/.test(e.say)), 'spoken line names Expanse Refinery');
});

test('a committed actual kill before delivery wins, and no later duplicate can alter the outcome', () => {
  const h = fixture();
  h.scannedAndReeled();
  assert.equal(h.mission.status, 'active');
  assert.equal(completions(h), 0);

  combat.kill.call({ ...combat, state: h.state, bus: h.bus, helpers: {} }, h.target, h.player.id);
  assert.equal(h.mission.status, 'completed');
  assert.equal(h.mission.params.investigationOutcome, 'force');
  assert.equal(completions(h), 1);

  h.berth(); // a later tow-delivery attempt at the refinery...
  h.owner._tickRegistryTow(h.mission, 0);
  h.owner._onKill({ id: 2, killerId: 1 }); // ...and a duplicate kill report...
  assert.equal(h.mission.status, 'completed');
  assert.equal(h.mission.params.investigationOutcome, 'force', 'duplicate cannot flip force to custody');
  assert.deepEqual(h.events.filter(e => e.resolved).map(e => e.resolved), ['force']);
  assert.match(elroyLedgerNote(h.state.story), /DECEASED/);
  assert.equal(completions(h), 1);
});
