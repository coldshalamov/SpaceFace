import { telekinesis } from '../src/systems/telekinesis.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { contest } from './helpers/black-line-contest.mjs';
import { shift } from './helpers/furnace-shift.mjs';
import { createDockIntent } from '../src/core/dockIntent.js';
import { STORY_BEATS } from '../src/data/missions.js';
import { runSession } from '../src/systems/runSession.js';
import { normalizeAdventurePilot } from '../src/data/pilotAdventure.js';
import { telekinesisStrongMindRank, telekinesisLevelFor } from '../src/data/telekinesis.js';
import { furnaceCableSliver } from '../src/story/campaign47a/campaignReceipts.js';
import { spineRoadFrom } from '../src/story/campaign47a/storySpine.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { STORY_BRANCH_INTRO_TAG } from '../src/data/missions.js';
import { addCargo } from '../src/systems/cargo.js';
import { missions as missionsProto, CONTRACT_47A_SAMPLE_ID } from '../src/systems/missions.js';
import { story as storyProto } from '../src/systems/story.js';
import {
  BRANCH_CHAIN,
  CAMPAIGN_SCHEMA_VERSION,
  FAIL_RECOVERY_COOLDOWN_S,
  recoverEncounter,
} from '../src/story/campaign47a/index.js';
import { plantFirstPlayerGrowth, plantNestOutcome } from './story-campaign47a-fixtures.mjs';

const cloneSystem = (proto) => Object.assign({}, proto);

function harness(seed = 47) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.simTime = 100;
  state.playerId = 1;
  state.player.credits = 5000;
  state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 80, capMass: 200 };
  state.onboarding = { active: false, finished: true };
  if (state.settings?.gameplay) state.settings.gameplay.tutorialHints = false;
  state.entities.set(1, { id: 1, alive: true, type: 'ship', team: 0, pos: { x: 0, z: 0 }, data: {} });
  for (const id of ['faction_scn', 'faction_mts', 'faction_free', 'faction_dmc']) {
    state.factions[id] = state.factions[id] || { rep: 0, aggro: false };
  }
  const bus = createBus();
  const grants = [];
  const reps = [];
  const heatClears = [];
  bus.on('economy:grantCredits', (payload) => {
    grants.push(payload);
    state.player.credits += payload?.amount || 0;
  });
  bus.on('faction:repDelta', (payload) => {
    reps.push(payload);
    if (payload?.factionId) state.factions[payload.factionId].rep += payload.delta || 0;
  });
  bus.on('heat:clear', (payload) => { heatClears.push(payload); state.player.heat = 0; });
  const helpers = {
    mulberry32(seedValue) {
      let a = seedValue >>> 0;
      return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    },
    voice: { say: () => true },
  };
  const missions = cloneSystem(missionsProto);
  const story = cloneSystem(storyProto);
  const registry = { get: (name) => name === 'missions' ? missions : name === 'story' ? story : null };
  missions.init({ state, bus, helpers, registry });
  story.init({ state, bus, helpers, registry });
  missions.newGame();
  story._ensureState(true);
  return { state, bus, missions, story, grants, reps, heatClears };
}

function acceptStoryOffer(h, stationId, tag) {
  const board = h.missions.ensureBoard(stationId);
  const offer = board?.slots?.find((candidate) => candidate?.storyTag === tag);
  assert.ok(offer, `missing ${tag}`);
  assert.equal(h.missions.acceptMission(offer.id), true);
  const mission = h.state.missions.active.find((candidate) => candidate.storyTag === tag);
  assert.ok(mission, `active ${tag}`);
  return mission;
}

function completeMission(h, mission) {
  h.missions._completeMission(mission, h.state.missions.active.indexOf(mission));
}

function toB1(h) {
  // B0 is the ordered mine -> Skim -> dock script. This fixture drives the story FSM, not the
  // physical sample recovery, so secure the sample and emit the Skim receipt before docking.
  const b0 = (h.state.missions.active || []).find((m) => m && m.storyTag === 'campaign47a:b0:recovery');
  if (b0) {
    b0.params = b0.params || {};
    b0.params.sampleRecovered = true;
    b0.params.sampleRecoveredAt = h.state.simTime;
    assert.equal(addCargo(h.state, CONTRACT_47A_SAMPLE_ID, 1), 1);
    h.state.story.persistentCargo ??= [];
    if (!h.state.story.persistentCargo.includes(CONTRACT_47A_SAMPLE_ID)) {
      h.state.story.persistentCargo.push(CONTRACT_47A_SAMPLE_ID);
    }
    b0.objectiveProgress = 1;
  }
  h.bus.emit('mining:yield', { commodityId: 'cmdty_ore_iron', qty: 1 });
  h.bus.emit('story:skimResolved', { source: 'embodied-save-fixture' });
  h.bus.emit('dock:docked', { stationId: 'station_helios' });
  assert.equal(h.state.story.beatIndex, 1);
}

// W-BOOKS-0-2 (§34.7): the default route plays the ordered book lists — posted contracts
// alternating with world signals.
function toB3(h) {
  toB1(h);
  completeMission(h, acceptStoryOffer(h, 'station_helios', 'campaign47a:b1:alloy_run'));
  assert.equal(h.state.story.beatIndex, 1, 'the alloy run alone cannot close the book');
  h.bus.emit('kesslerPod:weighed', { variance: true, massT: 6 });
  completeMission(h, acceptStoryOffer(h, 'station_tethys', 'campaign47a:b1:infested'));
  assert.equal(h.state.story.beatIndex, 2);
  completeMission(h, acceptStoryOffer(h, 'station_tethys', 'campaign47a:b2:cinder'));
  // The reconcilers verify the owners' persisted receipts, so plant the real
  // first-growth row and terminal Nest outcome before emitting the live signals.
  h.bus.emit('understory:playerGrowth', plantFirstPlayerGrowth(h.state));
  h.bus.emit('encounter:resolved', plantNestOutcome(h.state));
  const writ = acceptStoryOffer(h, 'station_tethys', 'campaign47a:b2:elroy');
  assert.equal(writ.type, 'bounty_hunt', 'the register contract is the book’s last post');
  completeMission(h, writ);
  assert.equal(h.state.story.beatIndex, 3);
}

function postIntro(h, branch = 'traders') {
  const type = branch === 'patrol' ? 'patrol_clear' : branch === 'free' ? 'smuggling_run' : 'bulk_trade';
  const factionId = branch === 'patrol' ? 'faction_scn' : branch === 'free' ? 'faction_free' : 'faction_mts';
  const offer = {
    id: `save_intro_${branch}`, type, factionId, stationId: 'station_helios',
    destStationId: 'station_helios', destSectorId: 'sector_helios_prime', distance: 600,
    storyTag: STORY_BRANCH_INTRO_TAG, storyBranch: branch, title: `Intro ${branch}`,
    reward_cr: 100, collateral_cr: 0, riskTier: 0,
    params: type === 'patrol_clear' ? { clearCount: 1, fValue: 1, taskTime: 5 }
      : { cmdtyId: null, qty: 1, fValue: 1, taskTime: 5 },
  };
  const posted = h.missions.postAndAcceptAuthoredOffer(offer);
  assert.equal(posted.ok, true);
  // Live-route saves earn the branch by finishing the intro, not on accept.
  const intro = h.state.missions.active.find((m) => m.id === posted.missionId);
  assert.ok(intro);
  completeMission(h, intro);
}

function toB7(h) {
  toB3(h);
  // W-BOOKS-3-4: Book 3 is the yard list — berth, maw, Foreman — three posts in order.
  for (const tag of ['campaign47a:b3:berth', 'campaign47a:b3:maw', 'campaign47a:b3:foreman']) {
    completeMission(h, acceptStoryOffer(h, 'station_tethys', tag));
  }
  assert.equal(h.state.story.beatIndex, 4);
  postIntro(h, 'traders');
  // This save shape settles through the legacy door path (the writ's raw completion
  // stamped elroy_outcome_legacy), so the whole book closes at the intro — there is
  // no separate operation post on a legacy save.
  assert.equal(h.state.story.branch, 'traders');
  assert.equal(h.state.story.beatIndex, 5);
  for (let i = 0; i < BRANCH_CHAIN.traders.count; i++) {
    const mission = {
      id: `save_chain_${i}`, type: 'bulk_trade', status: 'active', factionId: 'faction_mts',
      title: `Chain ${i}`, reward_cr: 20, collateral_cr: 0, riskTier: 0, params: {},
      objectiveProgress: 0, objectiveTarget: 1, targetEntityIds: [], stationId: 'station_tethys',
      destStationId: 'station_ceres', destSectorId: 'sector_ceres_belt',
    };
    h.state.missions.active.push(mission);
    completeMission(h, mission);
  }
  assert.equal(h.state.story.beatIndex, 6);
  h.bus.emit('asset:deployed', { kind: 'outpost', id: 'save_outpost', defId: 'outpost_refinery' });
  assert.equal(h.state.story.beatIndex, 7);
}

function roundTrip(h) {
  const missionsBlob = structuredClone(h.missions.serialize());
  const storyBlob = structuredClone(h.story.serialize());
  const next = harness((h.state.meta.seed || 47) + 1000);
  next.state.simTime = h.state.simTime;
  next.missions.deserialize(missionsBlob);
  next.story.deserialize(storyBlob);
  return next;
}

function contractSnapshot(state) {
  const mission = state.missions.active.find((candidate) => candidate.storyTag?.startsWith('campaign47a:'));
  return mission ? {
    type: mission.type,
    storyTag: mission.storyTag,
    storyContractId: mission.storyContractId,
    campaign47aBeat: mission.campaign47aBeat,
    storyTarget: structuredClone(mission.storyTarget),
    targetEntityIds: mission.targetEntityIds.slice(),
  } : null;
}

test('B1 authored contract survives Continue with authority metadata', () => {
  const h = harness();
  toB1(h);
  acceptStoryOffer(h, 'station_helios', 'campaign47a:b1:alloy_run');
  const before = contractSnapshot(h.state);
  const next = roundTrip(h);
  assert.deepEqual(contractSnapshot(next.state), { ...before, targetEntityIds: [] });
  assert.equal(next.state.story.campaign47a.schemaVersion, CAMPAIGN_SCHEMA_VERSION);
});

test('B2 cinder-board contract survives Continue', () => {
  const h = harness();
  toB1(h);
  completeMission(h, acceptStoryOffer(h, 'station_helios', 'campaign47a:b1:alloy_run'));
  h.bus.emit('kesslerPod:weighed', { variance: true, massT: 6 });
  completeMission(h, acceptStoryOffer(h, 'station_tethys', 'campaign47a:b1:infested'));
  acceptStoryOffer(h, 'station_tethys', 'campaign47a:b2:cinder');
  const before = contractSnapshot(h.state);
  assert.equal(before.type, 'patrol_clear');
  assert.equal(before.storyTag, 'campaign47a:b2:cinder');
  const next = roundTrip(h);
  assert.deepEqual(contractSnapshot(next.state), { ...before, targetEntityIds: [] });
  assert.equal(next.state.story.beatIndex, 2);
});

test('failure receipt and deterministic recovery survive Continue without cursor skip', () => {
  const h = harness();
  toB1(h);
  completeMission(h, acceptStoryOffer(h, 'station_helios', 'campaign47a:b1:alloy_run'));
  h.bus.emit('kesslerPod:weighed', { variance: true, massT: 6 });
  completeMission(h, acceptStoryOffer(h, 'station_tethys', 'campaign47a:b1:infested'));
  const elroy = acceptStoryOffer(h, 'station_tethys', 'campaign47a:b2:cinder');
  h.missions._failMission(elroy, h.state.missions.active.indexOf(elroy), 'proof_failure');
  assert.equal(h.state.story.campaign47a.beatStatus, 'failed');
  const next = roundTrip(h);
  assert.equal(next.state.story.beatIndex, 2);
  assert.equal(next.state.story.campaign47a.beatStatus, 'failed');
  const tooSoon = recoverEncounter(next.state, next.state.simTime + FAIL_RECOVERY_COOLDOWN_S - 0.1);
  assert.equal(tooSoon.ok, false);
  const recovered = recoverEncounter(next.state, next.state.simTime + FAIL_RECOVERY_COOLDOWN_S + 0.1);
  assert.equal(recovered.ok, true);
  assert.equal(next.state.story.beatIndex, 2);
});

test('B7 pending ending survives Continue without applying a choice', () => {
  const h = harness();
  toB7(h);
  h.state.player.credits = 120_000;
  h.state.factions.faction_mts.rep = 60;
  h.missions._checkStoryGates();
  // Live offer gate: Deep Reach operation + Ashfall desk, not credits in Helios.
  h.state.story.flags.deep_reach_operation_complete = true;
  // _advanceStory(beat7) writes the ending-gate flag when the physical op completes.
  h.state.story.flags.endgame = true;
  h.state.world.currentSectorId = 'sector_ashfall_reach';
  h.bus.emit('dock:docked', { stationId: 'station_ashcache' });
  if (!h.state.story.endgameOffered) h.story._maybeOfferEndgame();
  assert.equal(h.state.story.flags.endgame, true);
  assert.equal(h.state.story.flags.deep_reach_operation_complete, true);
  assert.equal(h.state.story.flags.ashfall_visited, true);
  assert.equal(h.state.story.flags.deep_reach_ashfall_docked, true);
  assert.equal(h.state.story.endgameOffered, true);
  assert.equal(h.state.story.endgameChoice, null);
  const next = roundTrip(h);
  assert.equal(next.state.story.beatIndex, 7);
  assert.equal(next.state.story.flags.deep_reach_operation_complete, true);
  assert.equal(next.state.story.flags.ashfall_visited, true);
  assert.equal(next.state.story.flags.deep_reach_ashfall_docked, true);
  assert.equal(next.state.story.endgameOffered, true);
  assert.equal(next.state.story.endgameChoice, null);
});

test('Ending A confirmation and owner intents apply once after Continue', () => {
  const h = harness();
  toB7(h);
  h.state.story.flags.endgame = true;
  h.state.story.endgameOffered = true;
  h.state.player.heat = 0.4;
  const next = roundTrip(h);
  // This subsystem round-trip intentionally serializes only story + missions;
  // restore the live owner facts that the full save system carries separately.
  next.state.player.credits = 100_000;
  next.state.player.ownedShips = [{ defId: 'ship_bastion' }];
  next.state.player.heat = 0.4;
  next.state.factions.faction_mts.rep = 60;
  next.state.factions.faction_scn.rep = 60;
  // DECISION-MODEL: confirmation re-evaluates current facts after Continue — the shared
  // history gate, the encountered desk, and Ashfall presence are part of those facts.
  next.state.story.flags.deep_reach_operation_complete = true;
  next.state.story.flags.kurtz_desk_opened = true;
  next.state.world = next.state.world || {};
  next.state.world.currentSectorId = 'sector_ashfall_reach';
  next.bus.emit('ui:endgameChoose', { choice: 'A' });
  assert.equal(next.state.story.endgameChoice, null);
  assert.equal(next.state.story.endgamePending.choice, 'A');
  next.bus.emit('ui:endgameConfirm', { choice: 'A' });
  next.bus.emit('ui:endgameConfirm', { choice: 'A' });
  assert.equal(next.state.story.endgameChoice, 'A');
  assert.equal(next.heatClears.length, 1);
  assert.equal(next.reps.filter((row) => row.reason === 'endgame_clean_uniform').length, 2);
});

test('47-A says Kessler paid only when the ticket settles, not when a dock closes the beat', () => {
  const { owner, state, bus, player, escort, sample } = contest();
  const grants = [], lines = [];
  bus.on('economy:grantCredits', p => grants.push(p));
  bus.on('comms:popup', p => lines.push(p));
  player.rot = escort.rot = Math.PI;
  state.simTime = 24;
  owner.update(1 / 60, state);
  const dock = () => bus.emit('dock:docked', createDockIntent(state, { stationId: 'station_helios' }, player));
  const paid = () => lines.filter(p => p.id === 'b0_47a_payment');
  state.player.tether.active = false; // tug won, then the sample is left behind
  dock();
  assert.equal(grants.length, 0);
  assert.equal(paid().length, 0);
  state.player.tether = { active: true, targetId: sample.id };
  dock();
  assert.deepEqual(grants.map(g => g.amount), [STORY_BEATS[0].reward.credits]);
  assert.equal(paid().length, 1);
});

for (const lost of [false, true]) {
  test('47-A ' + (lost ? 'stolen report' : 'intact sample') + ' settles once through Continue', () => {
    const { owner, state, bus, player, escort, mission } = contest();
    const grants = [], lines = [];
    bus.on('economy:grantCredits', p => grants.push(p));
    bus.on('comms:popup', p => lines.push(p));
    player.rot = escort.rot = lost ? 0 : Math.PI;
    state.simTime = 24;
    owner.update(1 / 60, state);
    assert.equal(mission.params.blackLineTug.phase, lost ? 'lost' : 'won');
    const dock = () => bus.emit('dock:docked', createDockIntent(state, { stationId: 'station_helios' }, player));
    const tickets = () => owner.ensureBoard('station_helios').slots.filter(s => s?.source === 'blackLineRecovery');
    dock();
    assert.equal(tickets().length, Number(lost));
    owner.deserialize(structuredClone(owner.serialize()));
    dock();
    dock();
    assert.deepEqual(grants.filter(g => ['story:cold_start', 'mission:' + mission.id].includes(g.reason))
      .map(g => g.amount), [Math.round(STORY_BEATS[0].reward.credits * (lost ? 0.6 : 1))]);
    assert.match(lines.find(p => p.id === 'b0_47a_payment').text, lost ? /report only.*Ceres/ : /in full.*12.4/);
    assert.match(spineRoadFrom(state).cite, lost ? /report only.*Ceres/ : /sample docked/);
    assert.equal(tickets().length, Number(lost));
    if (lost) {
      assert.equal(owner.acceptMission(tickets()[0].id), true);
      owner.deserialize(structuredClone(owner.serialize()));
      dock();
      assert.equal(tickets().length, 0);
      assert.deepEqual(state.missions.active.filter(m => m.source === 'blackLineRecovery')
        .map(m => m.destStationId), ['station_ceres']);
    }
  });

  test('furnace ' + (lost ? 'strainer' : 'coupling') + ' fits one grip through Continue', t => {
    const h = shift(t);
    const { state, owner, bus } = h;
    const session = Object.assign(Object.create(runSession), { state, bus });
    const registry = owner.registry;
    owner.registry = { get: key => key === 'runSession' ? session : registry.get(key) };
    const grants = [];
    bus.on('economy:grantCredits', p => grants.push(p));
    assert.equal(telekinesisStrongMindRank(state), 0);
    for (let i = 0; i < 3; i++) {
      if (!lost || i > 0) h.move(i, 0);
      else {
        const entity = h.pod(i);
        entity.alive = false;
        bus.emit('entity:killed', { id: entity.id, entity, killerId: 'npc' });
      }
    }
    h.clearMites();
    assert.equal(h.mission.status, 'completed');
    const save = structuredClone({ missions: owner.serialize(), pilot: state.player.pilot });
    owner.deserialize(save.missions);
    state.player.pilot = normalizeAdventurePilot(save.pilot);
    for (let i = 0; i < 2; i++) bus.emit('dock:docked', { stationId: 'station_tethys' });
    acceptStoryOffer({ state, missions: owner }, 'station_tethys', 'campaign47a:b2:cinder');
    const sliver = furnaceCableSliver(state);
    assert.match(sliver, lost ? /strainer/ : /coupling/);
    assert.equal(h.lines.filter(p => p.text.includes(sliver) && p.text.includes('Strong Mind')).length, 1);
    assert.equal(telekinesisStrongMindRank(state), 1);
    assert.equal(telekinesisLevelFor(state), 2);
    const grip = Object.create(telekinesis);
    grip.init({ state, bus, helpers: owner.helpers, registry, timeEffects: createTimeEffects(state) });
    state.input.telekinesisEdges = [{ kind: 'right', pressed: true, ...h.player.pos }];
    grip.update(1 / 60, state);
    assert.equal(state.player.telekinesis.phase, 'aim');
    assert.deepEqual(grants.filter(p => p.reason === 'mission:' + h.mission.id).map(p => p.amount), [h.mission.reward_cr]);
  });
}
