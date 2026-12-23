// CRU-018 — the run ends with an explanation, and the same seed can be run again.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import { combat } from '../src/systems/combat.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { createScreenManager } from '../src/ui/screenManager.js';
import { deathLineFor } from '../src/ui/survivalHud.js';
import { installDom } from './helpers/mini-dom.mjs';
import {
  deathSentence,
  outcomeSentence,
  survivalResults,
  RESULTS_DEATH_DELAY_S,
} from '../src/systems/survivalResults.js';
import {
  CRUCIBLE_ARENA_ID,
  clearCrucibleSetup,
  crucibleHullSetupFor,
  crucibleLaunchConfig,
  crucibleSetupFor,
  crucibleStarterIdForSetup,
  lastCrucibleSetup,
  normalizeSeed,
  requestCrucibleRun,
  buildSwarmAgainRequest,
} from '../src/ui/crucibleLaunch.js';
import {
  BEARING_WORDS,
  bearingWord,
  breachPhrase,
  buildLead,
  buildSteps,
  comboLead,
  crucibleScreen,
  crucibleResultsScreen,
  damageBreakdown,
  deathDialSpec,
  featDiagram,
  killChainRows,
  lastSecondsLead,
  resultRows,
  resultSectionOrder,
  resultStamp,
  resultTitle,
  runOverFeatTrackerFor,
  sectionTitle,
  vitalsFigures,
  weaponDisplayName,
} from '../src/ui/screens/crucible.js';
import { CRUCIBLE_RESULTS_LAYOUT_CSS, injectRunOverLayouts, RUN_OVER_CSS } from '../src/ui/orrery/crucibleResultsLayouts.js';
import { ORRERY_SCREEN_CSS } from '../src/ui/orrery/screenLayouts.js';
import { injectOrreryStationIndustry } from '../src/ui/orrery/station-industryLayouts.js';
import { injectOrreryStationFactions } from '../src/ui/orrery/station-factionsLayouts.js';
import { injectOrreryStationFlat } from '../src/ui/orrery/stationFlatLayouts.js';
import { marketTradeHtml } from '../src/ui/views/marketPresentation.js';
import { industryFrameHtml } from '../src/ui/views/stationFrames.js';
import { injectOrreryStationTabs } from '../src/ui/orrery/stationTabsLayouts.js';
import { injectCruciblePreparation } from '../src/ui/orrery/cruciblePreparationLayouts.js';
import { governTree } from '../src/ui/orrery/typeGovernor.js';
import { createCabinetEntryBand } from '../src/ui/swarmCabinet.js';
import { fakeDom as cabinetDom } from './helpers/fake-dom.mjs';
import { DECKPLATE_TOKENS_CSS } from '../src/ui/deckplate/tokens.js';
import { renderResultsSheet, resultsSheetModel } from '../src/ui/screens/resultsSheet.js';
import { comboSummary } from '../src/systems/stuntCombo.js';
import { swarmArcadeSeedFor } from '../src/data/swarmLadder.js';
import { RUN_OVER_VERDICTS } from '../src/data/runOverVerdicts.js';
import {
  ghostHash,
  loadCrucibleMeta,
  resetCrucibleMetaForTests,
  saveCrucibleMeta,
  settleCrucibleRun,
  useCrucibleMetaClock,
  useCrucibleMetaStorage,
} from '../src/systems/survivalRecords.js';
import { PRODUCTION_UPDATE_ORDER } from '../src/runtime/authoritativeSystemManifest.js';
import {
  clearKillcamTape,
  isKillcamTape,
  killcamRecorder,
  killcamStageRequestFor,
  takeKillcamTape,
} from '../src/sim/killcamTape.js';

// Membership, not one line: a fixture may die inside 45 s and get the brief list, so any
// verdict in any list is the right answer when a fixture's exact pick is not the point.
const ANY_VERDICT = new Set(Object.values(RUN_OVER_VERDICTS).flat());

const SEED = 7;

function boot(seed = SEED) {
  const state = createGameState(seed);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) {
      emitted.push({ event, payload });
      raw.emit(event, payload);
    },
  };
  const player = { id: 1, alive: true, pos: { x: 0, z: 0 }, type: 'ship' };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  state.nextEntityId = 2;
  const ctx = { state, bus, helpers: {} };
  runSession.init(ctx);
  survivalResults.init(ctx);
  return { state, bus, emitted, ctx, player };
}

/** A Swarm death holds its plate for the world clock: advance it past the delay and tick the owner. */
function flushDeathPlate(h) {
  h.state.simTime += RESULTS_DEATH_DELAY_S + 0.1;
  survivalResults.update(1 / 60, h.state);
}

function named(emitted, event) {
  return emitted.filter((entry) => entry.event === event);
}

function beginActive(harness, ruleset = 'scored') {
  harness.bus.emit('run:beginRequested', { kind: 'survival', ruleset, seed: SEED, arenaId: CRUCIBLE_ARENA_ID });
  let from = 'loadout';
  for (const next of ['arena_intro', 'wave_intro', 'active']) {
    harness.bus.emit('run:transitionRequested', { expectedPhase: from, nextPhase: next, reason: 't', tick: 0 });
    from = next;
  }
}

function cohortKill(harness) {
  const id = harness.state.nextEntityId++;
  const entity = { id, alive: true, type: 'ship', team: 1, pos: { x: 5, z: 5 }, data: { level: 1, runCohort: 'survival' } };
  harness.state.entities.set(id, entity);
  entity.alive = false;
  harness.bus.emit('entity:killed', { id, killerId: 1, type: 'ship', pos: { x: 5, z: 5 } });
}

const DEFEAT_RECEIPT = Object.freeze({
  attacker: 'Reaver Corsair',
  faction: 'Crimson Reach',
  weapon: 'Heavy Autocannon M',
  direction: 'behind',
  dominantLayer: 'hull',
  cause: 'Destroyed by Reaver Corsair',
  fatalSummary: 'Autocannon burst through the hull',
  vitalsPct: { shield: 0, armor: 0, hull: 0 },
});

test('the death sentence names who, from where, with what, and through which layer', () => {
  const line = deathSentence(DEFEAT_RECEIPT, { wave: 6 });
  assert.match(line, /Reaver Corsair/);
  assert.match(line, /wave 6/);
  assert.match(line, /behind/);
  assert.match(line, /Heavy Autocannon M/);
  assert.match(line, /through the hull/);
  assert.equal(deathSentence(null), 'The run ended.');
});

test('the death sentence speaks bearings the way a pilot does, never in enum capitals', () => {
  // Owner, 2026-09-22 demo pass: the results headline read "killed you on wave 6 from AFT".
  const at = (direction) => deathSentence({ ...DEFEAT_RECEIPT, direction }, { wave: 6 });
  assert.match(at('AFT'), /killed you on wave 6 from astern with its/);
  assert.match(at('FRONT'), /killed you on wave 6 head-on with its/);
  assert.match(at('STARBOARD'), /from starboard/);
  assert.match(at('CONTACT'), /at point-blank range/);
  assert.equal(at('UNKNOWN'), 'Reaver Corsair killed you on wave 6 with its Heavy Autocannon M, through the hull.');
  for (const dir of ['AFT', 'FRONT', 'PORT', 'STARBOARD', 'CONTACT', 'UNKNOWN']) {
    assert.doesNotMatch(at(dir), /\b(AFT|FRONT|PORT|STARBOARD|CONTACT|UNKNOWN)\b/);
  }
});

test('a run that was not a death still explains itself', () => {
  assert.match(outcomeSentence('victory', { wave: 10 }), /All 10 waves cleared/);
  assert.match(outcomeSentence('aborted', { wave: 4 }), /left the arena/);
  assert.match(outcomeSentence('defeat', { wave: 3 }), /ended on wave 3/);
});

test('the player dying ends the run and publishes a causal summary', () => {
  const harness = boot();
  beginActive(harness);
  harness.state.run.wave = 4;
  // This played-round fixture must latch the same first-act admission as real flight input.
  noteSwarmPilotAction(harness.state);
  cohortKill(harness);
  cohortKill(harness);
  harness.bus.emit('run:awardRequested', { credits: 40, xp: 260, score: 900 });
  harness.bus.emit('combat:damage', { targetId: 1, attackerId: 9, applied: 22, type: 'kinetic', weaponId: 'wpn_autocannon_m' });
  harness.bus.emit('player:death', { ...DEFEAT_RECEIPT, recoverable: true });

  assert.equal(harness.state.run.phase, 'ended');
  assert.equal(harness.state.run.result.outcome, 'defeat');

  const ready = named(harness.emitted, 'run:resultsReady');
  assert.equal(ready.length, 1);
  const result = ready[0].payload;
  assert.equal(result.outcome, 'defeat');
  assert.equal(result.kills, 2);
  assert.equal(result.wave, 4);
  assert.equal(result.credits, 40);
  assert.equal(result.score, 900);
  assert.equal(result.seed, SEED);
  assert.equal(result.defeat.attacker, 'Reaver Corsair');
  assert.equal(result.damageTrail.length, 1);
  assert.equal(result.damageTrail[0].weaponId, 'wpn_autocannon_m');
  assert.match(result.headline, /Reaver Corsair killed you on wave 4/);
});

test('a real scarred-hull defeat produces a bounded results wakeup for the worker UI', () => {
  const h = boot();
  beginActive(h);
  h.player.vel = { x: 0, z: 0 };
  h.player.data = { defId: 'ship_kestrel', fittings: [], livingHull: {
    schema: 'spaceface.livingHull.v1', scars: [{ id: 'weapon:1:bow', cause: 'weapon',
      surface: 'weapon', band: 'hard', facing: 'bow', atT: 1, tick: 1 }],
  } };
  h.state.world.currentSectorId = 'sector_helios_prime';
  h.state.player.ownedShips = [{ ...h.player.data }];
  combat.init(h.ctx);
  combat.kill(h.player, null, {});
  assert.equal(h.state.run.phase, 'ended');
  const result = survivalResults.lastResult();
  assert.equal(result.outcome, 'defeat');
  assert.ok(result.wreck.livingHull.scars.length);
  assert.equal(projectBridgeEvent('unadapted-results', result).dropped, true,
    'the real deep wreck reproduces the generic bridge rejection');
  const projected = projectBridgeEvent('run:resultsReady', named(h.emitted, 'run:resultsReady')[0].payload);
  assert.equal(projected.dropped, false);
  assert.equal(projected.flat.outcome, 'defeat');
  assert.equal(projected.flat.stopReason, 'player_death');
  assert.equal(projected.flat.seed, result.seed);
  assert.equal('wreck' in projected.flat, false);
  assert.ok(result.wreck.livingHull.scars.length, 'full result remains available to the UI snapshot');
});

test('a fatal arena collision reaches results as impact damage', () => {
  const h = boot();
  beginActive(h);
  h.state.run.wave = 1;
  h.player.vel = { x: 0, z: 0 };
  combat.init(h.ctx);
  combat.kill(h.player, null, { context: 'collision_terrain' });

  const [{ payload: result }] = named(h.emitted, 'run:resultsReady');
  assert.equal(result.defeat.source.kind, 'environment');
  const rows = new Map(killChainRows(result.defeat, result.death));
  assert.equal(rows.get('Damage cause'), 'arena impact');
  assert.equal(rows.has('Its weapon'), false);
  assert.match(deathDialSpec(result).caption.detail, /^arena impact/);
});

test('brood kill receipts count into the run total and the wave that earned them', () => {
  // Brood are not entities — their deaths arrive only as swarm:broodKills batches, and the
  // results plate's KILLS figure must include them beside "112 BEST KILL CHAIN".
  const harness = boot();
  beginActive(harness);
  harness.state.run.wave = 1;
  harness.bus.emit('run:waveStarted', { wave: 1, tick: 0 });
  cohortKill(harness);
  harness.bus.emit('swarm:broodKills', { count: 5, cause: 'direct', pos: { x: 1, z: 1 }, credits: 10, score: 50, wave: 1 });
  harness.bus.emit('run:waveCleared', { wave: 1 });
  harness.bus.emit('player:death', { ...DEFEAT_RECEIPT });
  const result = named(harness.emitted, 'run:resultsReady')[0].payload;
  assert.equal(result.kills, 6, 'one ship kill plus the five-body brood receipt');
  const heavy = (result.moments || []).find((m) => m && /heavy lifting/.test(m.text));
  assert.ok(heavy && /6 kills/.test(heavy.text), `wave stats carry the brood kills: ${JSON.stringify(result.moments)}`);
});

test('terrain and collision brood deaths file as improvised kills in the rematch ledger', () => {
  const harness = boot();
  beginActive(harness);
  harness.state.run.wave = 1;
  harness.bus.emit('run:waveStarted', { wave: 1, tick: 0 });
  harness.bus.emit('swarm:broodKills', { count: 3, cause: 'terrain', pos: null, wave: 1 });
  harness.bus.emit('swarm:broodKills', { count: 2, cause: 'collision', pos: null, wave: 1 });
  harness.bus.emit('swarm:broodKills', { count: 4, cause: 'explosive', pos: null, wave: 1 });
  harness.bus.emit('player:death', { ...DEFEAT_RECEIPT });
  // The player reads the plate, backs out, and relaunches — the run tears down to inactive
  // before the next begin is legal (the same seam swarm-rematch.test.mjs uses).
  harness.bus.emit('run:transitionRequested', { expectedPhase: 'ended', nextPhase: 'inactive', reason: 'return_to_menu', tick: 0 });
  beginActive(harness);
  harness.state.run.wave = 1;
  harness.bus.emit('run:waveStarted', { wave: 1, tick: 0 });
  harness.bus.emit('player:death', { ...DEFEAT_RECEIPT });
  const result = survivalResults.lastResult();
  assert.ok(result && result.rematch && result.rematch.prior, 'the second attempt cites the first');
  assert.equal(result.rematch.prior.improvised, 5, 'the room killed five brood for the player');
  assert.equal(result.rematch.prior.kills, 9, 'all nine brood deaths counted');
});

test('brood kill receipts outside a live run, or with no bodies, count nothing', () => {
  const harness = boot();
  harness.bus.emit('swarm:broodKills', { count: 9, cause: 'direct', pos: null, wave: 1 });
  beginActive(harness);
  harness.bus.emit('swarm:broodKills', { count: 0, cause: 'direct', pos: null, wave: 1 });
  harness.bus.emit('swarm:broodKills', { cause: 'terrain' });
  harness.bus.emit('player:death', { ...DEFEAT_RECEIPT });
  const result = named(harness.emitted, 'run:resultsReady')[0].payload;
  assert.equal(result.kills, 0, 'receipts without a live run — or without bodies — are ignored');
});

test('victory publishes results even though it emits no run:ended', () => {
  const harness = boot();
  beginActive(harness);
  harness.state.run.wave = 10;
  harness.bus.emit('run:transitionRequested', { expectedPhase: 'active', nextPhase: 'cleanup', reason: 'wave_clear', tick: 1 });
  harness.bus.emit('run:transitionRequested', { expectedPhase: 'cleanup', nextPhase: 'victory', reason: 'act_complete', tick: 2 });
  assert.equal(harness.state.run.phase, 'victory');
  const ready = named(harness.emitted, 'run:resultsReady');
  assert.equal(ready.length, 1);
  assert.equal(ready[0].payload.outcome, 'victory');
  assert.match(ready[0].payload.headline, /waves cleared/);
});

test('a wave the arena cannot build ends the run instead of stranding the player in it', () => {
  // survivalRun emits run:wavePlanFailed and then stops: it does not retry and it does not end the
  // run. With nobody listening, the player sat in an empty arena in wave_intro forever.
  const harness = boot();
  harness.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'scored', seed: SEED, arenaId: CRUCIBLE_ARENA_ID });
  harness.bus.emit('run:transitionRequested', { expectedPhase: 'loadout', nextPhase: 'arena_intro', reason: 't', tick: 0 });
  harness.bus.emit('run:transitionRequested', { expectedPhase: 'arena_intro', nextPhase: 'wave_intro', reason: 't', tick: 0 });
  assert.equal(harness.state.run.phase, 'wave_intro');

  harness.bus.emit('run:wavePlanFailed', { wave: 4, error: 'invalid_input', issues: [] });

  assert.equal(harness.state.run.phase, 'ended', 'the run ends rather than hanging');
  assert.equal(harness.state.run.result.reason, 'wave_plan_failed');
  const ready = named(harness.emitted, 'run:resultsReady');
  assert.equal(ready.length, 1);
  assert.match(ready[0].payload.headline, /could not build wave 4/);
});

test('the damage trail is bounded and only records hits on the player', () => {
  const harness = boot();
  beginActive(harness);
  for (let i = 0; i < 25; i++) {
    harness.bus.emit('combat:damage', { targetId: 1, attackerId: 9, applied: i, type: 'kinetic' });
  }
  harness.bus.emit('combat:damage', { targetId: 55, attackerId: 1, applied: 999, type: 'kinetic' });
  harness.bus.emit('player:death', { ...DEFEAT_RECEIPT });
  const result = named(harness.emitted, 'run:resultsReady')[0].payload;
  assert.equal(result.damageTrail.length, 8);
  assert.ok(result.damageTrail.every((entry) => entry.amount !== 999), 'the player\'s own hits are not in the trail');
});

test('the debrief preserves the cause of a heavy arena impact before a later weapon defeat', () => {
  const harness = boot();
  beginActive(harness);
  harness.bus.emit('combat:damage', {
    targetId: 1, attackerId: 9, applied: 181.714, type: 'kinetic',
    origin: { kind: 'arena_slam', id: 'foundry_plate_1' },
  });
  harness.bus.emit('combat:damage', {
    targetId: 1, attackerId: 9, applied: 22, type: 'thermal', weaponId: 'wpn_pulse_laser_m',
  });
  harness.bus.emit('player:death', { ...DEFEAT_RECEIPT });
  const result = named(harness.emitted, 'run:resultsReady')[0].payload;
  assert.match(result.moments.map(moment => moment.text).join(' '), /182 damage from arena impact/);
  assert.deepEqual(damageBreakdown(result.damageTrail).rows.map(row => row.weapon),
    ['arena impact', 'Pulse Laser M']);
});

// FOUNDRY-HALL-1: the closed hall's wall line replaced the twelve-plate rim; a wall death names the wall.
test('the Foundry wall death report uses the hit, while a gun kill names the hull that fired', () => {
  const h = boot(4242);
  beginActive(h, 'swarm');
  h.state.run.wave = 3;
  h.state.tick = 4263;
  h.state.simTime = 71.033333;
  Object.assign(h.player, {
    pos: { x: -828.6651, z: -2445.7800 }, vel: { x: 147.7378, z: 52.9053 },
    rot: 0.3682329, radius: 12,
  });
  const wasp = {
    id: 716, alive: true, type: 'ship', data: { defId: 'ship_wasp' },
    pos: { x: -963.7298, z: -2576.6118 }, vel: { x: 95.8936, z: 17.7109 },
  };
  h.state.entities.set(wasp.id, wasp);
  const tell = { attackerId: wasp.id, kind: 'burst', simTime: 70.9 };
  h.bus.emit('ai:telegraph', { ...tell, entityId: wasp.id, targetId: h.player.id });
  combat.init(h.ctx);
  combat.kill(h.player, wasp.id, {
    origin: { kind: 'arena_slam', id: 'foundry_wall_north_2' },
    packet: {
      hit: { pos: { x: -834.4586, z: -2435.0308 } },
      source: { kind: 'arena_slam', hullId: 'foundry_wall_north_2' },
    },
  });
  flushDeathPlate(h);

  const receipt = named(h.emitted, 'player:death')[0].payload;
  const result = named(h.emitted, 'run:resultsReady')[0].payload;
  assert.equal(receipt.killerId, wasp.id);
  assert.equal(result.headline, 'A collision with the Foundry wall destroyed your ship on round 3.');
  assert.match(result.death.counterplay, /room to brake/);
  assert.equal(result.death.closingHullsPerS, null);
  assert.doesNotMatch(result.death.causeText, /closing|Shiv/);
  assert.equal(result.death.telegraphName, null);
  assert.doesNotMatch(deathLineFor(receipt, tell, h.state.simTime), /missed|Shiv/);
  const rows = new Map(killChainRows(result.defeat, result.death));
  assert.equal(rows.get('Killed by'), 'Foundry wall');
  assert.equal(rows.get('Damage cause'), 'arena impact');
  assert.equal(rows.get('It came from'), 'To starboard');
  assert.equal(rows.has('Its weapon'), false);
  // Run Over (04_SWARM.md §8) names the killer and says the bearing in plain words.
  const { lines } = mountResults(result);
  assert.ok(lines.includes('Foundry wall'));
  assert.ok(lines.some(line => line.includes('from the right')));

  // A slam into one of the level's machines names the machinery, not a wall.
  const machine = boot(4242);
  beginActive(machine, 'swarm');
  machine.state.run.wave = 3;
  combat.init(machine.ctx);
  combat.kill(machine.player, null, {
    origin: { kind: 'arena_slam', id: 'foundry_obstacle_12' },
    packet: { hit: { pos: { x: 0, z: 0 } }, source: { kind: 'arena_slam', hullId: 'foundry_obstacle_12' } },
  });
  const machineReceipt = named(machine.emitted, 'player:death')[0].payload;
  assert.equal(machineReceipt.source.label, 'Foundry machinery');

  const gun = boot(4242);
  beginActive(gun, 'swarm');
  gun.state.entities.set(wasp.id, wasp);
  gun.state.simTime = h.state.simTime;
  combat.init(gun.ctx);
  combat.kill(gun.player, wasp.id, {
    weaponId: 'wpn_pulse_laser_s', origin: { kind: 'weapon', id: 'wpn_pulse_laser_s' },
  });
  flushDeathPlate(gun);
  const gunReceipt = named(gun.emitted, 'player:death')[0].payload;
  const gunResult = named(gun.emitted, 'run:resultsReady')[0].payload;
  const gunRows = new Map(killChainRows(gunResult.defeat, gunResult.death));
  assert.equal(gunRows.get('Killed by'), 'Shiv');
  assert.equal(gunRows.get('Its weapon'), 'Pulse Laser S');
  assert.match(deathLineFor(gunReceipt, tell, gun.state.simTime), /missed Burst/);
});

test('survivalResults is inert outside a live survival run, and New Game forgets the last one', () => {
  const harness = boot();
  harness.bus.emit('player:death', { ...DEFEAT_RECEIPT });
  harness.bus.emit('combat:damage', { targetId: 1, attackerId: 9, applied: 5, type: 'kinetic' });
  assert.equal(named(harness.emitted, 'run:endRequested').length, 0, 'no run to end');
  assert.equal(named(harness.emitted, 'run:resultsReady').length, 0, 'no results to publish');

  // A finished result survives for the results surface to read, and is cleared by a fresh game.
  beginActive(harness);
  harness.bus.emit('player:death', { ...DEFEAT_RECEIPT });
  assert.ok(survivalResults.lastResult(), 'the ended run has a readable result');
  survivalResults.newGame();
  assert.equal(survivalResults.lastResult(), null);
});

test('the results grid states outcome, depth, kills, score, run purse, level and seed', () => {
  const rows = resultRows({
    outcome: 'defeat', deepestWave: 6, wave: 6, kills: 31, score: 1240,
    credits: 88, level: 4, xp: 640, seed: 4242,
  });
  const map = new Map(rows);
  assert.equal(map.get('Outcome'), 'Lost');
  assert.equal(map.get('Reached'), 'Wave 6 of 30');
  assert.equal(map.get('Kills'), '31');
  // One Swarm money word (director 2026-11-20): what is left in the run, in Scrap.
  assert.equal(map.get('Scrap left'), '88 Scrap');
  assert.equal(map.get('Seed'), '4242');
  assert.equal(new Map(resultRows({ outcome: 'victory', deepestWave: 10 })).get('Outcome'), 'Survived');
  assert.deepEqual(resultRows(null), []);
  // A swarm run has no last wave, so it gets no denominator. The arc has thirty — the plate used
  // to print "of 10" for both, telling a player who died on wave 7 of thirty they were nearly done.
  assert.equal(
    new Map(resultRows({ outcome: 'defeat', ruleset: 'swarm', deepestWave: 17 })).get('Reached'),
    'Wave 17',
  );
});

test('the Crucible launch config is an ordinary New Game config carrying a validated setup', () => {
  clearCrucibleSetup();
  const setup = crucibleSetupFor({ starterId: 'kinetic_baseline', seed: 4242 });
  assert.equal(setup.ok, true);
  assert.equal(setup.value.arenaId, CRUCIBLE_ARENA_ID);
  assert.equal(setup.value.seed, 4242);

  const config = crucibleLaunchConfig(setup.value);
  assert.equal(config.survivalSetup.seed, 4242);
  assert.equal(config.shipId, setup.value.hullId);
  assert.equal(config.seed, 4242);
  assert.equal(config.sectorId, 'sector_helios_prime');
  // Survival never carries an enemy package into the launch — the wave owner decides what spawns.
  assert.equal(config.combatLabSetup, undefined);
  assert.equal(config.spawnEnemies, undefined);
});

test('restart replays the seed the run BEGAN with, through the real New Game request', () => {
  clearCrucibleSetup();
  assert.equal(lastCrucibleSetup(), null);
  const emitted = [];
  const bus = { emit(event, payload) { emitted.push({ event, payload }); }, on() {}, off() {}, once() {} };
  const setup = crucibleSetupFor({ starterId: 'energy_baseline', seed: 99 });
  requestCrucibleRun(bus, setup.value);

  // The launch went through the ordinary New Game request, not a Crucible-only bootstrap.
  assert.equal(emitted.filter((e) => e.event === 'game:new').length, 1);

  const remembered = lastCrucibleSetup();
  assert.equal(remembered.seed, 99);
  assert.equal(remembered.hullId, setup.value.hullId);
  // Mutating the returned copy must not corrupt what a later restart replays.
  remembered.seed = 1;
  assert.equal(lastCrucibleSetup().seed, 99);

  requestCrucibleRun(bus, lastCrucibleSetup());
  assert.equal(emitted.filter((e) => e.event === 'game:new').length, 2);
  assert.equal(lastCrucibleSetup().seed, 99, 'the same seed is replayed');
});

test('seeds are validated into the range the wave planner accepts without silent clamping', () => {
  assert.equal(normalizeSeed(0), 0);
  assert.equal(normalizeSeed(-5), -5);
  assert.equal(normalizeSeed('4242'), 4242);
  assert.ok(Number.isNaN(normalizeSeed(NaN)));
  assert.equal(normalizeSeed(0xffffffff + 100), 0xffffffff + 100);

  // Setup returns an error for invalid seeds and never silently clamps to 1
  assert.equal(crucibleSetupFor({ seed: 0 }).ok, false);
  assert.equal(crucibleSetupFor({ seed: -5 }).ok, false);
  assert.equal(crucibleSetupFor({ seed: NaN }).ok, false);
  assert.equal(crucibleSetupFor({ seed: 'bad' }).ok, false);
  assert.equal(crucibleSetupFor({ seed: 0xffffffff + 100 }).ok, false);
  assert.equal(crucibleSetupFor({ seed: 4242 }).ok, true);
  assert.equal(crucibleSetupFor({ seed: '4242' }).ok, true);
  assert.equal(crucibleSetupFor({ seed: 4242 }).value.seed, 4242);

  // No partial run creation on invalid seed
  const emitted = [];
  const bus = { emit: (ev, payload) => emitted.push({ ev, payload }) };
  assert.equal(requestCrucibleRun(bus, crucibleSetupFor({ seed: 0 })), false);
  assert.equal(emitted.length, 0);
});

test('survivalResults ticks only to hold a Swarm death plate: 0.6 s of world time after the death, never inside the fan-out', () => {
  assert.equal(PRODUCTION_UPDATE_ORDER.includes('survivalResults'), true);
  const h = boot();
  beginActive(h, 'swarm');
  h.state.simTime = 50;
  h.bus.emit('player:death', { ...DEFEAT_RECEIPT });
  assert.equal(named(h.emitted, 'run:resultsReady').length, 0, 'nothing opens inside the death fan-out');
  assert.ok(survivalResults.lastResult(), 'the record is already settled and readable');
  h.state.simTime = 50.5;
  survivalResults.update(1 / 60, h.state);
  assert.equal(named(h.emitted, 'run:resultsReady').length, 0, 'the explosion is still playing at 0.5 s');
  h.state.simTime = 50.65;
  survivalResults.update(1 / 60, h.state);
  assert.equal(named(h.emitted, 'run:resultsReady').length, 1, 'the plate opens at 0.6 s on the world clock');
  survivalResults.update(1 / 60, h.state);
  assert.equal(named(h.emitted, 'run:resultsReady').length, 1, 'once');
  // A run left before the plate was due opens no plate over the next screen but still announces its result once.
  const left = boot();
  beginActive(left, 'swarm');
  left.state.simTime = 10;
  left.bus.emit('player:death', { ...DEFEAT_RECEIPT });
  left.state.run = { kind: 'adventure', phase: 'inactive' };
  left.state.simTime = 20;
  survivalResults.update(1 / 60, left.state);
  assert.equal(named(left.emitted, 'run:resultsReady').length, 1, 'leaving inside the hold still tells the achievement, ghost and teaching listeners');
});

/* ================================================================================================
 * The flight record. PQ-133 review question 7: a player must be able to explain every link of a
 * kill from what is on screen. These pin the wording, and then prove the plate renders without
 * throwing on every shape survivalResults can publish — including the empty ones, where a screen
 * that throws leaves a dead player staring at nothing.
 * ============================================================================================= */

test('the bearing is a phrase a person says, and an unrecognised one is never guessed at', () => {
  assert.equal(bearingWord('AFT'), 'Astern');
  assert.equal(bearingWord('FRONT'), 'Off the bow');
  assert.equal(bearingWord('PORT'), 'To port');
  assert.equal(bearingWord('STARBOARD'), 'To starboard');
  assert.equal(bearingWord('CONTACT'), 'Point blank');
  // impactDirection publishes uppercase; casing must not decide whether the player gets a word.
  assert.equal(bearingWord('aft'), 'Astern');
  // 'UNKNOWN' is a live receipt value, and the grammar forbids inventing an explanatory phrase.
  assert.equal(bearingWord('UNKNOWN'), 'Bearing unknown');
  assert.equal(bearingWord(null), 'Bearing unknown');
  assert.equal(bearingWord('behind'), 'Bearing unknown');
  // Every bearing the receipt can carry has a word: no live value falls through to the fallback.
  for (const key of Object.keys(BEARING_WORDS)) assert.notEqual(bearingWord(key), 'Bearing unknown');
});

test('the breach names the layer the killing damage went through', () => {
  assert.equal(breachPhrase('hull'), 'Through the hull');
  assert.equal(breachPhrase('armor'), 'Through the armor');
  assert.equal(breachPhrase('shield'), 'Through the shield');
  assert.equal(breachPhrase(null), 'Breach point unknown');
});

test('a weapon id becomes the name in the catalog, and an unknown one still reads as words', () => {
  assert.equal(weaponDisplayName('wpn_autocannon_m'), 'Heavy Autocannon M');
  assert.equal(weaponDisplayName('wpn_railgun_m'), 'Railgun M');
  // Not in the catalog: humanised, never printed raw as wpn_snake_case.
  assert.equal(weaponDisplayName('wpn_scrap_thrower_l'), 'Scrap Thrower L');
  // The trail records weaponId: null constantly — collision, environment, anything unattributed.
  // W2-3 (04_SWARM.md §8): never print "Unidentified fire" on screen.
  assert.equal(weaponDisplayName(null), 'Direct fire');
  assert.equal(weaponDisplayName(''), 'Direct fire');
});

test('the damage trail aggregates by weapon, heaviest first, and rounds once at display', () => {
  const { hits, total, rows } = damageBreakdown([
    { weaponId: 'wpn_autocannon_m', amount: 18.4 },
    { weaponId: 'wpn_pulse_laser_m', amount: 12.2 },
    { weaponId: 'wpn_autocannon_m', amount: 18.4 },
    { weaponId: null, amount: 7.1 },
    { weaponId: 'wpn_autocannon_m', amount: 17.9 },
  ]);
  assert.equal(hits, 5);
  assert.equal(total, 74); // 54.7 + 12.2 + 7.1 = 74.0
  assert.equal(rows.length, 3);
  // A hit with no weapon names what it did (04_SWARM.md §8: never "unknown"); untyped reads Impact.
  assert.deepEqual(rows.map((r) => r.weapon), ['Heavy Autocannon M', 'Pulse Laser M', 'Impact']);
  assert.equal(rows[0].hits, 3);
  assert.equal(rows[0].amount, 55); // 54.7 rounds once, at the end, not per hit
  assert.ok(rows[0].share > rows[1].share, 'the share drives the bar and follows the damage');
  // Eight rows of raw hits become three lines a player can read.
  assert.ok(rows.length < hits);
});

test('the damage aggregate survives an empty, junk, or unattributed trail', () => {
  assert.deepEqual(damageBreakdown([]), { hits: 0, total: 0, rows: [] });
  assert.deepEqual(damageBreakdown(null), { hits: 0, total: 0, rows: [] });
  assert.deepEqual(damageBreakdown(undefined), { hits: 0, total: 0, rows: [] });
  const junk = damageBreakdown([null, { amount: NaN }, { weaponId: 'wpn_railgun_m', amount: -5 }]);
  assert.equal(junk.hits, 2, 'a malformed entry is skipped, a real one with no figure is not');
  assert.equal(junk.total, 0);
  assert.ok(junk.rows.every((row) => Number.isFinite(row.amount)), 'never NaN damage on the plate');
});

test('the last-seconds sentence keeps a word beside every figure', () => {
  assert.equal(lastSecondsLead([]), 'Nothing landed on you in the last seconds of the run.');
  assert.equal(
    lastSecondsLead([{ weaponId: 'wpn_autocannon_m', amount: 22 }]),
    'The last hit took 22 damage off you.',
  );
  assert.equal(
    lastSecondsLead([{ amount: 10.5 }, { amount: 11.5 }, { amount: 12 }]),
    'The last 3 hits took 34 damage off you.',
  );
});

test('the build is the sequence of verbs, wave-stamped, in the order they were drafted', () => {
  const picks = [
    { verb: 'Volume', defId: 'wpn_autocannon_m', wave: 2 },
    { verb: 'Pierce', defId: 'wpn_railgun_m', wave: 4 },
    { verb: 'Screen', defId: 'wpn_flak_turret_s', wave: 7 },
  ];
  assert.deepEqual(buildSteps(picks).map((s) => s.text), ['Wave 2 Volume', 'Wave 4 Pierce', 'Wave 7 Screen']);
  assert.equal(buildLead(picks), '3 drafts changed what your guns do:');
  assert.equal(buildLead([picks[0]]), '1 draft changed what your guns do:');
});

test('a draft pick with no verb still names itself, and an empty draft says so plainly', () => {
  // survivalResults maps run.modifiers with `(entry && entry.verb) || null`, so a null verb ships.
  const steps = buildSteps([
    { verb: null, defId: 'wpn_railgun_m', wave: 3 },
    { verb: null, defId: null, wave: 5 },
    null,
  ]);
  assert.deepEqual(steps.map((s) => s.text), ['Wave 3 Railgun M'], 'nameless picks are dropped, not blank');
  assert.equal(steps[0].wave, 3);
  // A pick with no wave still renders as the verb alone rather than "Wave null".
  assert.deepEqual(buildSteps([{ verb: 'Burn' }]).map((s) => s.text), ['Burn']);

  assert.deepEqual(buildSteps([]), []);
  assert.deepEqual(buildSteps(null), []);
  assert.equal(buildLead([]), 'You flew the loadout you launched with.');
  assert.equal(buildLead(null), 'You flew the loadout you launched with.');
});

test('the kill chain names who, with what, from where, and through which layer', () => {
  const rows = new Map(killChainRows({
    attacker: 'Reaver Corsair', faction: 'Crimson Reach', weapon: 'Heavy Autocannon M',
    direction: 'AFT', dominantLayer: 'hull',
  }));
  assert.equal(rows.get('Killed by'), 'Reaver Corsair — Crimson Reach');
  assert.equal(rows.get('Its weapon'), 'Heavy Autocannon M');
  assert.equal(rows.get('It came from'), 'Astern');
  assert.equal(rows.get('It got in'), 'Through the hull');

  // A receipt missing every optional field still produces four complete rows, never a blank value
  // or "Unidentified attacker" (W2-3, 04_SWARM.md §8).
  const bare = new Map(killChainRows({}));
  assert.equal(bare.get('Killed by'), 'Enemy fire');
  assert.equal(bare.get('Its weapon'), 'Its own hull — a ram or a blast', 'the death screen always names what killed you');
  assert.equal(bare.size, 4);
  assert.equal(new Map(killChainRows({ attacker: 'Wreck' })).get('Killed by'), 'Wreck');

  // A victory, an abandoned run, and a defeat with no receipt all publish defeat: null.
  assert.deepEqual(killChainRows(null), []);
  assert.deepEqual(killChainRows(undefined), []);
});

test('the vitals say what was left of the ship, and never print a NaN percentage', () => {
  assert.deepEqual(vitalsFigures({ vitalsPct: { shield: 0, armor: 12, hull: 3 } }), [
    { word: 'Shield', text: '0%' },
    { word: 'Armor', text: '12%' },
    { word: 'Hull', text: '3%' },
  ]);
  // A vital the receipt did not measure is dropped rather than rendered as "Hull NaN%".
  assert.deepEqual(vitalsFigures({ vitalsPct: { shield: 41 } }), [{ word: 'Shield', text: '41%' }]);
  assert.deepEqual(vitalsFigures({ vitalsPct: { shield: NaN, armor: null, hull: undefined } }), []);
  assert.deepEqual(vitalsFigures({ vitalsPct: null }), []);
  assert.deepEqual(vitalsFigures(null), []);
});

test('a clear and a death are not the same plate with a different word', () => {
  const victory = { outcome: 'victory' };
  const defeat = { outcome: 'defeat', defeat: { attacker: 'Reaver Corsair' } };
  const aborted = { outcome: 'aborted' };

  assert.equal(resultTitle(victory), 'Arena cleared');
  assert.equal(resultTitle(defeat), 'Run over');
  assert.equal(resultTitle(null), 'Run over');
  // Plain words, design/overhaul/08_INTERFACE.md §5: the mode is Swarm, never its old name.
  assert.equal(resultStamp(victory), 'SWARM / ARENA CLEARED');
  assert.equal(resultStamp(defeat), 'SWARM / FLIGHT RECORD');

  // 'aborted' is published BOTH when the player leaves and when the arena fails to build a wave,
  // and nothing published tells them apart. So the title stays neutral: "Run Abandoned" over the
  // headline "The arena could not build wave 4" would be the biggest text on the screen calling
  // the player a quitter for someone else's data regression.
  assert.equal(resultTitle(aborted), 'Run ended');
  assert.equal(resultStamp(aborted), 'SWARM / FLIGHT RECORD');
  assert.equal(resultTitle(aborted).includes('Abandon'), false);

  // A clear leads with the build that got you there and carries no kill chain at all; a death
  // leads with what killed you and ends on the build that failed to stop it.
  assert.deepEqual(resultSectionOrder(victory), ['build', 'last_seconds', 'ledger']);
  assert.deepEqual(resultSectionOrder(defeat), ['kill_chain', 'last_seconds', 'ledger', 'build']);
  assert.equal(resultSectionOrder(victory).includes('kill_chain'), false);
  assert.notEqual(resultSectionOrder(victory)[0], resultSectionOrder(defeat)[0]);

  // `run:ended` defaults its outcome to 'defeat' whether or not a receipt exists, so the branch is
  // on the outcome — a defeat with no receipt must not fall through to the victory plate.
  assert.deepEqual(resultSectionOrder({ outcome: 'defeat', defeat: null }), ['last_seconds', 'ledger', 'build']);
  assert.equal(resultTitle({ outcome: 'defeat', defeat: null }), 'Run over');
  assert.deepEqual(resultSectionOrder(aborted), ['ledger', 'build', 'last_seconds']);
  assert.deepEqual(resultSectionOrder(null), []);

  // The damage band means something different after a clear than after a death.
  assert.equal(sectionTitle('last_seconds', 'defeat'), 'The last seconds');
  assert.equal(sectionTitle('last_seconds', 'victory'), 'What you weathered');
  assert.equal(sectionTitle('kill_chain', 'defeat'), 'How it ended');
  assert.equal(sectionTitle('ledger', 'victory'), 'Run ledger');
  assert.equal(sectionTitle('build', 'victory'), 'What you built');
  assert.equal(sectionTitle('nope', 'victory'), '');
});

/* --- the plate itself, mounted against a document stub --------------------------------------- */

function fakeDom() {
  const make = (tagName) => {
    const node = {
      tagName,
      id: '',
      className: '',
      textContent: '',
      innerHTML: '',
      children: [],
      parentNode: null,
      style: {},
      dataset: {},
      attributes: {},
      listeners: {},
      appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
      setAttribute(name, value) { this.attributes[name] = String(value); },
      addEventListener(name, fn) { (this.listeners[name] = this.listeners[name] || []).push(fn); },
      removeEventListener(name, fn) {
        const list = this.listeners[name];
        if (!list) return;
        this.listeners[name] = list.filter((entry) => entry !== fn);
      },
      click() {
        for (const fn of this.listeners.click || []) fn({ type: 'click', target: this });
      },
      focus() {},
    };
    node.classList = {
      add(...names) { node.className = [...node.className.split(/\s+/), ...names].filter(Boolean).join(' '); },
      remove(...names) { node.className = node.className.split(/\s+/).filter(name => !names.includes(name)).join(' '); },
      contains(name) { return node.className.split(/\s+/).includes(name); },
    };
    return node;
  };
  const head = make('head');
  head.id = 'head';
  const roots = [head];
  const listeners = {};
  return {
    head,
    listeners,
    createElement: make,
    addEventListener(name, fn) { (listeners[name] = listeners[name] || []).push(fn); },
    removeEventListener(name, fn) {
      if (!listeners[name]) return;
      listeners[name] = listeners[name].filter((entry) => entry !== fn);
    },
    getElementById(id) {
      const visit = (node) => {
        if (node.id === id) return node;
        for (const child of node.children) { const found = visit(child); if (found) return found; }
        return null;
      };
      for (const root of roots) { const found = visit(root); if (found) return found; }
      return null;
    },
    _make: make,
  };
}

/** Every string the plate puts on screen, in reading order. */
function textLines(node, out = []) {
  if (node.children.length) {
    for (const child of node.children) textLines(child, out);
  } else if (node.textContent) {
    out.push(node.textContent);
  }
  return out;
}

function findButtons(node, out = []) {
  if (node.tagName === 'button') out.push(node);
  for (const child of node.children) findButtons(child, out);
  return out;
}

/** Mount the results plate against the stub and hand back what a player would read. */
function mountResults(result) {
  const previousDocument = globalThis.document;
  const doc = fakeDom();
  globalThis.document = doc;
  const emitted = [];
  const bus = { emit(event, payload) { emitted.push({ event, payload }); }, on() {}, off() {}, once() {} };
  const registry = { get: (name) => (name === 'survivalResults' ? { lastResult: () => result } : null) };
  const root = doc._make('div');
  try {
    crucibleResultsScreen.mount(root, { bus, registry });
  } finally {
    globalThis.document = previousDocument;
  }
  return { root, emitted, lines: textLines(root), buttons: findButtons(root), stamp: root.dataset.stamp };
}

const WAVE_6_DEATH = Object.freeze({
  outcome: 'defeat', seed: 4242, arenaId: CRUCIBLE_ARENA_ID, wave: 6, deepestWave: 6,
  wavesCleared: 5, kills: 31, score: 1240, credits: 88, xp: 640, level: 4,
  picks: [
    { verb: 'Volume', defId: 'wpn_autocannon_m', wave: 2 },
    { verb: 'Pierce', defId: 'wpn_railgun_m', wave: 4 },
    { verb: 'Screen', defId: 'wpn_flak_turret_s', wave: 6 },
  ],
  headline: 'Reaver Corsair killed you on wave 6 from AFT with its Heavy Autocannon M, through the hull.',
  defeat: {
    attacker: 'Reaver Corsair', faction: 'Crimson Reach', weapon: 'Heavy Autocannon M',
    direction: 'AFT', dominantLayer: 'hull', cause: 'Reaver Corsair · Crimson Reach · hull breach',
    fatalSummary: 'Final hit from Reaver Corsair · aft hull breach.',
    vitalsPct: { shield: 0, armor: 0, hull: 0 },
  },
  damageTrail: [
    { attackerId: 9, weaponId: 'wpn_autocannon_m', amount: 18.4, type: 'kinetic' },
    { attackerId: 11, weaponId: 'wpn_pulse_laser_m', amount: 12.2, type: 'energy' },
    { attackerId: 9, weaponId: 'wpn_autocannon_m', amount: 18.4, type: 'kinetic' },
    { attackerId: null, weaponId: null, amount: 7.1, type: 'collision' },
    { attackerId: 9, weaponId: 'wpn_autocannon_m', amount: 17.9, type: 'kinetic' },
  ],
});

test('a Gauntlet debrief never names the Swarm hangar wallet', () => {
  const result = { ...WAVE_6_DEATH, ruleset: 'scored', bankedBounty: 44, hangarBounty: 120 };
  const deposit = '44 cr added to the Swarm hangar.';
  assert.ok(!mountResults(result).lines.some(line => line.includes('added to the Swarm hangar')));
  assert.ok(!mountResults({ ...result, bankedBounty: NaN }).lines.some(line => line.includes('added to the Swarm hangar')));
  const practice = mountResults({ ...result, recordRules: { mode: 'practice' } });
  assert.ok(practice.lines.includes('Practice run. It didn’t count.'), 'one plain practice note, no clerk words');
  assert.ok(!practice.lines.includes(deposit));
});

test('the first Swarm results describe the free gun as starting equipment', () => {
  const h = boot();
  try {
    beginActive(h, 'swarm');
    h.state.run.telemetry.zeroScrapOpening = true;
    const defId = 'wpn_autocannon_s';
    h.state.player.ownedShips = [{ defId: 'ship_hornet', fittings: [defId],
      fittedInstances: [{ defId, instanceId: 'starter-1' }] }];
    h.state.run.modifiers.push({ defId, offerId: 'sidearm', instanceId: 'starter-1', wave: 1, startingEquipment: true });
    h.bus.emit('run:waveStarted', { wave: 1 });
    h.bus.emit('player:death', DEFEAT_RECEIPT);

    const result = survivalResults.lastResult();
    assert.equal(result.openingEquipment?.gun?.defId, defId);
    // Rewritten to Run Over (04_SWARM.md §8): the build is one line — hull, free starting gun,
    // the Pilot Tree branches. The between-round armory's draft ledger is retired (§2).
    const { lines } = mountResults(result);
    assert.ok(lines.includes('Your build'));
    // The hull and its fit, said once: the starting gun's bare draft name never rides ahead of it
    // (it read 'Autocannon S · Hornet + Autocannon S').
    assert.equal(lines[lines.indexOf('Your build') + 1], 'Hornet + Autocannon S', lines.join('\n'));
    assert.ok(!lines.some((line) => /\bhits?:/i.test(line)), 'the hits the pilot took are not listed under the build');
    assert.doesNotMatch(lines.join('\n'), /draft changed|Every shot arrived|Build code W1|W1:Autocannon S/);
  } finally { survivalResults.destroy(); runSession.destroy(); }
});

test('a wave-6 death plate explains every link of the kill', () => {
  const { lines, stamp } = mountResults(WAVE_6_DEATH);
  const text = lines.join('\n');

  assert.equal(stamp, 'SWARM / FLIGHT RECORD');
  assert.equal(lines[0], 'Run over');
  assert.equal(lines[1], WAVE_6_DEATH.headline, 'the owner\'s sentence is reproduced verbatim');

  // The chain leads, and every link of it is on the plate as its own labelled fact.
  assert.equal(lines[2], 'How it ended');
  for (const phrase of [
    'Killed by', 'Reaver Corsair — Crimson Reach',
    'Its weapon', 'Heavy Autocannon M',
    'It came from', 'Astern',
    'It got in', 'Through the hull',
    'What was left of you when it landed:', 'Shield', '0%', 'Armor', 'Hull',
  ]) assert.ok(lines.includes(phrase), `the plate states "${phrase}"`);

  // The eight-row trail is three readable lines, heaviest first, with a word beside every figure.
  assert.ok(text.includes('The last seconds'));
  assert.ok(text.includes('The last 5 hits took 74 damage off you.'));
  assert.ok(text.includes('Heavy Autocannon M'));
  assert.ok(text.includes('3 hits'));
  assert.ok(text.includes('55 damage'));
  assert.ok(text.includes('Collision'), 'a weaponless hit names what it did, never "unidentified"');
  assert.ok(text.includes('1 hit\n'), 'a single hit is not pluralised');

  // The ledger and the build both survive.
  assert.ok(text.includes('Run ledger'));
  assert.ok(text.includes('Wave 6 of 30'));
  assert.ok(text.includes('What you built'));
  assert.ok(text.includes('3 drafts changed what your guns do:'));
  assert.ok(text.includes('Volume') && text.includes('Pierce') && text.includes('Screen'));

  // No raw id and no snake_case ever reaches the glass.
  assert.equal(/wpn_|_m\b|undefined|NaN|null/.test(text), false, text);
});

test('a victory plate leads with the build and carries no kill chain', () => {
  const { lines, stamp } = mountResults({
    outcome: 'victory', seed: 7, wave: 10, deepestWave: 10, wavesCleared: 10,
    kills: 74, score: 4100, credits: 260, xp: 1800, level: 7,
    picks: [{ verb: 'Throw', defId: 'wpn_concussion_cannon_m', wave: 3 }],
    headline: 'All 10 waves cleared. The arena is empty.',
    defeat: null,
    damageTrail: [{ attackerId: 4, weaponId: 'wpn_railgun_m', amount: 41, type: 'kinetic' }],
  });
  const text = lines.join('\n');

  assert.equal(stamp, 'SWARM / ARENA CLEARED');
  assert.equal(lines[0], 'Arena cleared');
  assert.equal(lines[1], 'All 10 waves cleared. The arena is empty.');
  assert.equal(lines[2], 'What you built', 'the clear leads with the build that got you there');

  assert.equal(text.includes('How it ended'), false, 'a victory has no kill chain');
  assert.equal(text.includes('Killed by'), false);
  assert.equal(text.includes('The last seconds'), false);
  assert.ok(text.includes('What you weathered'), 'the damage band is reframed after a clear');
  assert.ok(text.includes('The last hit took 41 damage off you.'));
  assert.ok(text.includes('Railgun M'));
  assert.ok(text.includes('1 draft changed what your guns do:'));
  assert.ok(text.includes('Wave 10 of 30'));
  assert.equal(/undefined|NaN/.test(text), false, text);
});

test('the plate renders rather than throwing on every empty shape the owner can publish', () => {
  // 1. No result at all — nothing ever finished, or the owner was re-inited.
  const none = mountResults(null);
  assert.equal(none.lines[0], 'Run over');
  assert.ok(none.lines.includes('The run ended.'));
  assert.ok(none.lines.includes('No flight record was kept for that run.'));
  assert.deepEqual(none.buttons.filter((button) => !button.textContent.startsWith('Copy '))
    .map((button) => button.textContent),
  ['Play again', 'Change ship', 'Main menu'], 'every way out is still offered');

  // 2. A defeat with no receipt: run:ended defaults its outcome to 'defeat' regardless.
  const noReceipt = mountResults({
    outcome: 'defeat', wave: 3, deepestWave: 3, headline: 'The run ended on wave 3.',
    defeat: null, picks: [], damageTrail: [],
  });
  const noReceiptText = noReceipt.lines.join('\n');
  assert.equal(noReceipt.lines[0], 'Run over', 'it is still a loss, not a clear');
  assert.equal(noReceiptText.includes('How it ended'), false);
  assert.ok(noReceiptText.includes('The last seconds'));

  // 3. Empty picks.
  assert.ok(noReceiptText.includes('You flew the loadout you launched with.'));

  // 4. Empty damage trail.
  assert.ok(noReceiptText.includes('Nothing landed on you in the last seconds of the run.'));

  // 5. An aborted run, and a result stripped of every optional field. The wave-plan failure is the
  // reason survivalResults exists, so the plate must not contradict the sentence it prints.
  const aborted = mountResults({
    outcome: 'aborted',
    headline: 'The arena could not build wave 4. The run was stopped.',
  });
  assert.equal(aborted.lines[0], 'Run ended');
  assert.ok(aborted.lines.includes('The arena could not build wave 4. The run was stopped.'));
  const bare = mountResults({ outcome: 'defeat' });
  assert.equal(bare.lines[0], 'Run over');
  assert.ok(bare.lines.includes('The run ended.'), 'a missing headline still says something');
  for (const plate of [none, noReceipt, aborted, bare]) {
    assert.equal(/undefined|NaN|\[object/.test(plate.lines.join('\n')), false, plate.lines.join('\n'));
  }
});

test('mounting results is inert and departure returns through the title', () => {
  const { emitted, buttons } = mountResults(WAVE_6_DEATH);
  assert.equal(emitted.length, 0, 'mounting the plate emits nothing at all');
  assert.deepEqual(
    buttons.filter((button) => !button.textContent.startsWith('Copy ')).map((b) => b.textContent),
    ['Play again', 'Change ship', 'Main menu'],
  );

  clearCrucibleSetup();
  const fire = (plate, label) => {
    const button = plate.buttons.find((candidate) => candidate.textContent === label);
    assert.ok(button, `missing action: ${label}`);
    button.listeners.click.forEach((fn) => fn());
  };

  const again = mountResults(WAVE_6_DEATH);
  fire(again, 'Play again');
  assert.deepEqual(again.emitted.slice(-2), [
    { event: 'ui:pushScreen', payload: { id: 'mainMenu' } },
    { event: 'ui:pushScreen', payload: { id: 'crucible' } },
  ]);

  const fresh = mountResults(WAVE_6_DEATH);
  fire(fresh, 'Change ship');
  assert.deepEqual(fresh.emitted, again.emitted);

  const menu = mountResults(WAVE_6_DEATH);
  fire(menu, 'Main menu');
  assert.deepEqual(menu.emitted.map((e) => e.event), [
    'game:over:dismissed', 'game:exitToMenu', 'ui:closeAll', 'ui:pushScreen',
  ]);
  assert.deepEqual(menu.emitted[3].payload, { id: 'mainMenu' });
});

test('Back from the Swarm hangar after a fatal hit returns to the title', () => {
  const h = boot();
  h.state.mode = 'flight';
  h.player.vel = { x: 0, z: 0 };
  beginActive(h, 'swarm');
  combat.init(h.ctx);

  const { document, restore } = installDom();
  document.addEventListener = (...args) => document.body.addEventListener(...args);
  document.removeEventListener = (...args) => document.body.removeEventListener(...args);
  const createElement = document.createElement.bind(document);
  document.createElement = tag => {
    const node = createElement(tag);
    node.prepend = child => node.insertBefore(child, node.firstChild);
    node.removeChild = child => {
      const index = node.childNodes.indexOf(child);
      if (index >= 0) node.childNodes.splice(index, 1);
      child.parentNode = null;
      return child;
    };
    node.replaceChild = (child, previous) => {
      previous.replaceWith(child);
      return previous;
    };
    return node;
  };
  const screens = document.createElement('div');
  screens.id = 'screens';
  document.body.appendChild(screens);
  const ctx = { ...h.ctx, registry: { get: name => name === 'survivalResults' ? survivalResults : null } };
  const manager = createScreenManager(ctx);
  try {
    manager.register(crucibleResultsScreen);
    manager.register(crucibleScreen);
    manager.register({ id: 'mainMenu' });
    h.bus.on('run:resultsReady', () => manager.pushScreen('crucibleResults'));
    h.bus.on('game:exitToMenu', () => {
      const previousMode = h.state.mode;
      h.state.mode = 'menu';
      h.bus.emit('mode:changed', { mode: 'menu', previousMode });
    });
    h.bus.on('ui:closeAll', () => manager.closeAll());
    h.bus.on('ui:pushScreen', ({ id }) => manager.pushScreen(id));
    h.bus.on('ui:replaceScreen', ({ id }) => manager.replaceScreen(id));
    h.bus.on('ui:popScreen', () => manager.popScreen());

    combat.kill(h.player, null, { context: 'collision_terrain' });
    assert.ok(!manager.top(), 'the explosion plays first: no plate inside the death fan-out');
    flushDeathPlate(h);
    assert.equal(manager.top(), 'crucibleResults');
    assert.equal(h.state.run.phase, 'ended');
    assert.equal(h.player.alive, false);
    const click = (screen, label, accessibleName) => {
      const surface = screens.children.find(node => node.dataset.screen === screen);
      const button = [...surface.querySelectorAll('button')]
        .find(node => node.textContent.trim() === label);
      assert.ok(button, `${screen} offers ${label}`);
      if (accessibleName) assert.equal(button.getAttribute('aria-label'), accessibleName);
      button.click();
    };
    // Change ship opens Swarm one step after Play again.
    click('crucibleResults', 'Change ship');
    assert.equal(manager.top(), 'crucible');
    click('crucible', 'Back', 'Back');
    assert.equal(manager.top(), 'mainMenu');
    assert.equal(h.state.mode, 'menu');
    assert.equal(h.state.run.phase, 'inactive');
    assert.equal(h.player.alive, false);
  } finally {
    manager.destroy();
    restore();
  }
});

test('Play again after a fatal hit launches a fresh run on the chosen Swarm hull', () => {
  const h = boot();
  const setup = crucibleHullSetupFor({ hullId: 'ship_hornet', seed: SEED, swarmStake: 'exhibition' });
  assert.equal(setup.ok, true);
  assert.equal(requestCrucibleRun(h.bus, setup.value, 'swarm'), true);
  try {
    h.state.mode = 'flight';
    h.player.vel = { x: 0, z: 0 };
    h.player.data = { defId: 'ship_hornet', fittings: ['wpn_pulse_laser_s'] };
    beginActive(h, 'swarm');
    h.state.run.wave = 1;
    combat.init(h.ctx);
    combat.kill(h.player, null, { context: 'collision_terrain' });

    const result = survivalResults.lastResult();
    assert.equal(result.stopReason, 'player_death');
    const plate = mountResults(result);
    assert.equal(findByClass(plate.root, 'sf-runover__summary').length, 0);
    assert.deepEqual(findByClass(plate.root, 'sf-runover__impact-kicker').map(el => el.textContent), ['Fatal blow']);
    // One debrief retry control only: the primary Play again is a fresh fight.
    const retry = plate.buttons.find(button => button.dataset.action === 'again');
    assert.ok(retry);
    assert.equal(plate.buttons.some(button => button.dataset.action === 'same'), false,
      'there is no second same-seed/fresh-seed fork');
    assert.equal(retry.attributes['aria-label'], 'Play again');
    for (const fn of retry.listeners.click) {
      fn();
      fn();
    }
    const requests = named(plate.emitted, 'game:new');
    assert.equal(requests.length, 1);
    assert.equal(requests[0].payload.crucibleLaunch, true);
    const launch = requests[0].payload.crucibleSetup;
    assert.equal(launch.survivalRuleset, 'swarm');
    assert.equal(launch.swarmStake, 'exhibition');
    assert.equal(launch.survivalSetup.seed, swarmArcadeSeedFor(CRUCIBLE_ARENA_ID) ?? launch.survivalSetup.seed, 'Play again draws the seed as Launch does');
    assert.equal(launch.survivalSetup.hullId, 'ship_hornet');
    assert.equal(launch.survivalSetup.arenaId, CRUCIBLE_ARENA_ID);
    assert.deepEqual(launch.survivalSetup.loadout, []);
  } finally {
    clearCrucibleSetup();
  }
});


test('Play again is a fresh fight for an ordinary run; daily, weekly and ghost runs are fixed challenges and keep their seed', () => {
  const base = crucibleHullSetupFor({ hullId: 'ship_hornet', seed: 4242, swarmStake: 'exhibition' }).value;
  const cases = [
    ['ordinary', { ...base }],
    ['daily', { ...base, dailyDateKey: '2026-12-05' }],
    ['weekly', { ...base, weeklyMutatorId: 'weekly_test' }],
    ['ghost', { ...base, ghostHash: 'ghost-4242' }],
  ];
  for (const [kind, setup] of cases) {
    const retry = buildSwarmAgainRequest({ ruleset: 'swarm', seed: setup.seed, arenaId: setup.arenaId }, setup, 'swarm');
    assert.ok(retry, `${kind} has one retry request`);
    if (kind === 'ordinary') {
      const course = swarmArcadeSeedFor(setup.arenaId);
      if (course != null) assert.equal(retry.setup.seed, course, 'a ladder room draws its authored Course seed, as Launch does');
      else assert.notEqual(retry.setup.seed, 4242, 'an ordinary run draws a new seed');
    } else {
      assert.equal(retry.setup.seed, 4242, `${kind} is a fixed challenge and keeps its seed`);
    }
    assert.equal(retry.sameSeed, null, `${kind} has no second retry fork`);
  }
});


test('the fresh Crucible route starts with a shove and preserves deliberate kit choices', () => {
  const fresh = crucibleSetupFor({ seed: 4242 });
  assert.equal(fresh.ok, true);
  assert.ok(fresh.value.loadout.some(slot => slot.defId === 'wpn_concussion_cannon_m'), 'The Crucible starts with a shove (PQ-137.05)');
  assert.equal(crucibleStarterIdForSetup(null), 'ricochet_runner');
  for (const starterId of ['energy_baseline', 'kinetic_baseline', 'physics_toolkit', 'massline_rig']) {
    const choice = crucibleSetupFor({ seed: 4242, starterId });
    assert.equal(choice.ok, true);
    assert.equal(crucibleStarterIdForSetup(choice.value), starterId, 'Remember the kit, not merely the shared hull');
  }
  const energy = crucibleSetupFor({ seed: 4242, starterId: 'energy_baseline' });
  assert.equal(energy.value.loadout[0].defId, 'wpn_pulse_laser_s');
});

test('when the player kills with a shove, throw, slam, or field in swarm, results show the stunt name in words', () => {
  const stunts = [
    { type: 'shove', trickId: 'rock_discovery', name: 'Rock Discovery', family: 'impact' },
    { type: 'slam', trickId: 'wrecking_ball', name: 'Wrecking Ball', family: 'tether' },
    { type: 'throw', trickId: 'bolas', name: 'Bolas', family: 'tether' },
    { type: 'field', trickId: 'well_golf', name: 'Well Golf', family: 'field' },
  ];

  for (const stunt of stunts) {
    const harness = boot();
    harness.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: SEED, arenaId: CRUCIBLE_ARENA_ID });
    for (const next of ['loadout', 'arena_intro', 'wave_intro', 'active']) {
      harness.bus.emit('run:transitionRequested', { expectedPhase: next, nextPhase: next, reason: 't', tick: 0 });
    }
    harness.state.run.wave = 1;

    // Simulate stunt kill via stunt:trickDetected
    harness.bus.emit('stunt:trickDetected', {
      actorId: 1,
      trickId: stunt.trickId,
      name: stunt.name,
      family: stunt.family,
      baseScore: 90,
      consequence: { killed: true },
      victimLives: [{ lifeId: 'v1', dead: true }],
    });

    // End run
    harness.bus.emit('player:death', { ...DEFEAT_RECEIPT });
    flushDeathPlate(harness);

    const ready = named(harness.emitted, 'run:resultsReady');
    assert.equal(ready.length, 1);
    const result = ready[0].payload;

    // Stunt name must appear in stuntKills
    assert.ok(result.stuntKills.length > 0, `recorded stunt kill for ${stunt.type}`);
    assert.equal(result.stuntKills[0].name, stunt.name);

    // featDiagram returns the stunt name in words
    const feat = featDiagram(result);
    assert.equal(feat.kind, 'stunt');
    assert.ok(feat.text.includes(stunt.name), `featDiagram contains "${stunt.name}" in words`);

    // storyMomentsFor carries the stunt kill in moments
    assert.ok(result.moments.some((m) => m.text.includes(stunt.name)), `moments contains "${stunt.name}"`);

    // The plate mounts for a stunt-kill run.
    mountResults(result); // The Run Over plate prints no best-moment row; the stunt rides the record's moments above.
  }
});

test('stunt kill via entity:killed cause shows the stunt name in words', () => {
  const causes = [
    { cause: 'shove', expected: 'Rock Discovery' },
    { cause: 'slam', expected: 'Wrecking Ball' },
    { cause: 'throw', expected: 'Bolas' },
    { cause: 'field', expected: 'Well Golf' },
  ];

  for (const { cause, expected } of causes) {
    const harness = boot();
    harness.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: SEED, arenaId: CRUCIBLE_ARENA_ID });
    harness.state.run.wave = 1;

    const id = harness.state.nextEntityId++;
    const entity = { id, alive: true, type: 'ship', team: 1, pos: { x: 5, z: 5 }, data: { level: 1, runCohort: 'survival' } };
    harness.state.entities.set(id, entity);
    entity.alive = false;

    harness.bus.emit('entity:killed', { id, killerId: 1, type: 'ship', pos: { x: 5, z: 5 }, cause });
    harness.bus.emit('player:death', { ...DEFEAT_RECEIPT });
    flushDeathPlate(harness);

    const result = named(harness.emitted, 'run:resultsReady')[0].payload;
    assert.ok(result.stuntKills.some((s) => s.name === expected), `recorded ${expected} for cause ${cause}`);

    const feat = featDiagram(result);
    assert.equal(feat.kind, 'stunt');
    assert.ok(feat.text.includes(expected), `featDiagram mentions ${expected}`);
  }
});

test('if stunt name already appears in bestLine, it is preserved and no combo timer or decay is added', () => {
  const result = {
    outcome: 'defeat',
    seed: 7,
    wave: 3,
    kills: 2,
    bestChain: 2,
    bestLine: {
      points: 180,
      seed: 7,
      acts: [
        { episodeId: 1, trickId: 'rock_discovery', name: 'Rock Discovery', evidence: [{ kind: 'impulse' }], tick: 60 },
        { episodeId: 2, trickId: 'wrecking_ball', name: 'Wrecking Ball', evidence: [{ kind: 'impulse' }], tick: 120 },
      ],
    },
    stuntKills: [
      { name: 'Rock Discovery', trickId: 'rock_discovery', points: 50 },
    ],
  };

  const feat = featDiagram(result);
  assert.equal(feat.kind, 'stunt');
  assert.ok(feat.text.includes('Rock Discovery'));
  assert.ok(feat.text.includes('Wrecking Ball'));
  assert.ok(feat.text.includes('180 banked'));

  // No timer, decay, or vanishing score properties added
  assert.equal(result.comboTimer, undefined);
  assert.equal(result.decay, undefined);
});


/** Depth-first walk collecting nodes whose class list carries the given class. */
function findByClass(node, cls, out = []) {
  if (String(node.className || '').split(/\s+/).includes(cls)) out.push(node);
  for (const child of node.children || []) findByClass(child, cls, out);
  return out;
}

/** mountResults plus a ctx.state — the combo band only renders when the meter is visible. */
function mountResultsWithState(result, state) {
  const previousDocument = globalThis.document;
  const doc = fakeDom();
  globalThis.document = doc;
  const emitted = [];
  const bus = { emit(event, payload) { emitted.push({ event, payload }); }, on() {}, off() {}, once() {} };
  const registry = { get: (name) => (name === 'survivalResults' ? { lastResult: () => result } : null) };
  const root = doc._make('div');
  try {
    crucibleResultsScreen.mount(root, { bus, registry, state });
  } finally {
    globalThis.document = previousDocument;
  }
  return { root, emitted, lines: textLines(root), buttons: findButtons(root) };
}

test('the swarm kill chain and the trick combo never read as one number', () => {
  // The live plate printed "Best chain 5" beside "No chained tricks — 4 flat kills": two
  // different quantities sharing one word. The stat names what the swarm chain counts (kills
  // on a clock, swarmChain.js); the combo band keeps counting chained tricks (stuntCombo.js).
  const result = {
    outcome: 'defeat', ruleset: 'swarm', seed: 4242, wave: 2, deepestWave: 2,
    kills: 4, bestChain: 5, score: 210,
  };
  const rows = new Map(resultRows(result));
  assert.equal(rows.get('Best kill chain'), '5');
  assert.equal(rows.get('Best chain'), undefined, 'no ambiguous chain label beside the combo band');
  const summary = comboSummary({ gunKills: 4 });
  assert.match(comboLead(summary), /No chained tricks — 4 flat kills, no multiplier\./);
  assert.doesNotMatch(comboLead(summary), /\b5\b/, 'the trick band never cites the kill chain');
});

test('the share band is one aligned row per item: caption, single-line field, save link', () => {
  // A remembered launch makes the run code; a recorded ghost makes the file. Each item renders
  // as one row — label, the whole code on a single-line selectable field, a real download
  // anchor — the PQ-160.02 contract of selectable text and real links on every host.
  const setup = crucibleSetupFor({ seed: 4242 });
  assert.ok(setup.ok, 'the default starter produces a setup');
  const fakeBus = { emit() {}, on() { return () => {}; }, off() {}, once() {} };
  try {
    requestCrucibleRun(fakeBus, setup.value, 'swarm');
    const tape = {
      seed: 4242, hullId: 'ship_kestrel',
      frames: [{ t: 0, x: 0, z: 0, r: 0 }, { t: 60, x: 10, z: 5, r: 0.8 }],
    };
    const hash = ghostHash(tape);
    saveCrucibleMeta({
      ...loadCrucibleMeta(),
      ghosts: {
        byHash: {
          [String(hash)]: {
            hash, seed: 4242, hullId: 'ship_kestrel', frameCount: tape.frames.length,
            frames: tape.frames, recordedAt: '2026-09-24T00:00:00.000Z',
          },
        },
        lastHash: hash,
      },
    });
    const { root } = mountResultsWithState({ ...WAVE_6_DEATH, seed: 4242 }, createGameState(4242));
    const items = findByClass(root, 'sf-crres__share-item');
    assert.equal(items.length, 2, 'the run code and the ghost file each get an item');
    for (const item of items) {
      const rows = findByClass(item, 'sf-crres__share-row');
      assert.equal(rows.length, 1, 'one aligned row per item');
      const kids = rows[0].children;
      assert.equal(kids.length, 3, 'caption, field and save link share the row');
      const [cap, field, link] = kids;
      assert.equal(cap.tagName, 'span', 'the caption leads the row');
      assert.equal(field.tagName, 'input', 'the code is a single-line field, not a textarea');
      assert.equal(field.readOnly, true);
      assert.match(String(field.value), /^SF[CG]1-/, 'the field holds the whole share code');
      assert.ok(!String(field.value).includes('\n'), 'the field value never wraps a second line');
      assert.equal(link.tagName, 'a');
      assert.match(String(link.href), /^data:text\/plain/, 'the link carries the artifact text');
      assert.ok(link.download, 'the link is a real file download');
    }
  } finally {
    clearCrucibleSetup();
    resetCrucibleMetaForTests();
  }
});

test('a round-30 swarm win reads the Run Over plate and offers exactly Keep going and Take the win', () => {
  // Superseded by design/overhaul/04_SWARM.md section 8: the win reads on the six-line plate
  // (Kiln's line, best moment, the figures big, the build) instead of the full ledger.
  const win = {
    outcome: 'victory', ruleset: 'swarm', seed: 4242, wave: 30, deepestWave: 30,
    wavesCleared: 30, kills: 412, score: 9100, credits: 540, xp: 2400, level: 12, bestChain: 31,
    picks: ['Volume', 'Pierce', 'Screen', 'Pull', 'Shove', 'Pin', 'Plow']
      .map((verb, index) => ({ verb, wave: index + 2 })),
    rematch: { prior: { collisions: 4 }, line: 'Same sea, attempt 2: the room hit your hull 4 times last run — 2 this time.' },
    headline: 'The Pit is yours. Thirty rounds, every champion down.',
    defeat: null, damageTrail: [],
  };
  const { root, lines, buttons, emitted } = mountResults(win);
  const text = lines.join('\n');
  assert.equal(lines[0], 'The Pit is yours');
  assert.ok(lines.some(l => RUN_OVER_VERDICTS.win.includes(l)), 'one short line from the win list, said to the pilot; the round is the figure (membership, not one pinned line)');
  assert.ok(lines.some((line) => line.startsWith('Best chain 31')), 'the chain rides the quiet best-moment line');
  assert.ok(text.includes('412'), 'the kills read big');
  assert.ok(!text.includes('Killed by'), 'a win names no killer');
  assert.ok(!/Deepest round|Run purse|Build code/.test(text), 'no ledger rows on the win plate');
  const [summary] = findByClass(root, 'sf-runover__summary');
  assert.ok(summary);
  assert.equal(findByClass(summary, 'is-entered').length, 30);
  assert.equal(findByClass(summary, 'is-boss').length, 6);
  assert.deepEqual(findByClass(summary, 'sf-runover__summary-pick').map((node) => node.textContent),
    ['Volume', 'Pierce', 'Screen', 'Pull', 'Shove', 'Pin']);
  assert.match(textLines(summary).join('\n'), /4 times last run — 2 this time/);
  const verbs = buttons.map((b) => b.dataset.action).filter(Boolean);
  assert.deepEqual(verbs, ['keep-going', 'take-win'],
    'the win plate offers exactly the two authored choices');

  // Keep going asks the run owner to resume the course; the plate only pops itself first.
  const keep = buttons.find((b) => b.dataset.action === 'keep-going');
  keep.listeners.click[0]();
  assert.deepEqual(emitted.map((e) => e.event), ['ui:popScreen', 'run:swarmDeepRequested']);
  buttons.find(b => b.dataset.action === 'take-win').listeners.click[0]();
  assert.equal(emitted.length, 2, 'a queued Take the win cannot also exit after Keep going');
  const { buttons: fresh, emitted: takeExit } = mountResults(win);
  fresh.find(b => b.dataset.action === 'take-win').listeners.click[0]();
  assert.deepEqual(takeExit.map((e) => e.event),
    ['game:over:dismissed', 'game:exitToMenu', 'ui:closeAll', 'ui:pushScreen', 'ui:pushScreen'],
    'Take the win leaves through the ordinary hangar exit');
  assert.deepEqual(takeExit.slice(-2).map((e) => e.payload),
    [{ id: 'mainMenu' }, { id: 'crucible' }],
    'the title sits under the Swarm door so Back returns to the menu, never the finished arena');
});

test('End run from pause reads on the Run Over plate: Run ended, no killer, Again under Enter', () => {
  const { root, lines, buttons } = mountResults({
    outcome: 'aborted', stopReason: 'player_retired', ruleset: 'swarm', seed: 4242, wave: 4, deepestWave: 4,
    kills: 22, bestChain: 9, durationS: 180, defeat: null, damageTrail: [],
    startWave: 2, highestRoundEntered: 4,
    openingEquipment: { hullId: 'ship_hornet', gun: { defId: 'wpn_autocannon_s', slotIndex: 0 } },
    picks: [{ defId: 'wpn_autocannon_s', startingEquipment: true, wave: 1 }],
    rematch: { prior: null, line: null },
    bankLine: 'Retired run — unranked. Unbanked salvage does not carry back to the hangar.',
  });
  const text = lines.join('\n');
  assert.equal(lines[0], 'Run ended');
  assert.ok(lines.includes('Three minutes. Twenty-two kills. You walked.'), text);
  assert.ok(lines.some((line) => line.startsWith('Best chain 9')), text);
  assert.doesNotMatch(text, /Run ended at round/);
  assert.ok(text.includes('3:00'), 'the run clock reads m:ss');
  // A quit run says "You walked." and that is all: no clerk sentence about ranking.
  assert.doesNotMatch(text, /unranked|Ended early/i);
  assert.ok(!text.includes('Killed by'), 'an ended run names no killer');
  assert.ok(!/salvage|hangar\.|Run ledger|Build code/.test(text), 'no ledger or salvage words');
  const [summary] = findByClass(root, 'sf-runover__summary');
  assert.ok(summary);
  assert.match(findByClass(summary, 'sf-runover__impact-hull')[0].src, /ship_hornet/);
  assert.deepEqual(findByClass(summary, 'sf-runover__impact-kicker').map(el => el.textContent), ['Your run']);
  assert.deepEqual(textLines(summary), ['Your run', 'Rounds'],
    'the card is the ship picture and the course strip: the hull and gun are the build line, the round is the figure, each said once');
  assert.equal(lines[lines.indexOf('Your build') + 1], 'Hornet + Autocannon S', 'the build line names the hull and its fit once');
  const pips = findByClass(summary, 'sf-runover__summary-pip');
  assert.equal(pips.length, 30);
  assert.deepEqual(pips.flatMap((pip, index) => pip.classList.contains('is-entered') ? [index + 1] : []), [2, 3, 4]);
  const actions = buttons.map((b) => b.dataset.action).filter(Boolean);
  assert.equal(actions[0], 'again', 'Again leads');
  assert.ok(actions.includes('hangar') && actions.includes('menu'), actions.join(','));
});

function recordKillcamFight() {
  clearKillcamTape();
  const bus = createBus();
  const ctx = { state: null, bus };
  killcamRecorder.init(ctx);
  for (let t = 0; t <= 40; t++) {
    killcamRecorder.update(1 / 60, {
      tick: t,
      playerId: 'player',
      run: { kind: 'survival', phase: 'wave', seed: 4242 },
      entityList: [
        { id: 'player', type: 'ship', alive: true, team: 0, pos: { x: t, z: 0 }, rot: 0, radius: 14, data: { defId: 'kestrel' } },
        { id: 'wasp-0', type: 'ship', alive: true, team: 1, pos: { x: t + 30, z: 40 }, rot: 1.2, radius: 10, data: { defId: 'wasp' } },
      ],
    });
  }
}

// Rule (run-over lockout): keys are ignored for the lockout after the plate opens, so most tests step past it.
function firePlateConfirm(doc, key = 'Enter', target = null, { locked = false } = {}) {
  if (!locked) crucibleResultsScreen._runOverOpenedAt = -1e9;
  const event = {
    key,
    code: key === ' ' ? 'Space' : (key === 'r' || key === 'R' ? 'KeyR' : 'Enter'),
    repeat: false,
    target: target || {},
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.propagationStopped = true; },
  };
  const fns = (doc.listeners && doc.listeners.keydown) || [];
  assert.ok(fns.length, 'the plate owns document Enter/Space/R while it is top');
  for (const fn of fns) fn(event);
  return event;
}

test('Run Over ignores a mash inside the lockout and Space never restarts', () => {
  const previousMatch = globalThis.matchMedia;
  globalThis.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
  const setup = crucibleSetupFor({ seed: 4242 });
  assert.ok(setup.ok);
  const previousDocument = globalThis.document;
  try {
    requestCrucibleRun({ emit() {}, on() {}, off() {}, once() {} }, setup.value, 'swarm');
    const doc = fakeDom();
    globalThis.document = doc;
    const emitted = [];
    const bus = { emit(event, payload) { emitted.push({ event, payload }); }, on() {}, off() {}, once() {} };
    const state = { ui: { screenStack: ['crucibleResults'] }, run: { kind: 'survival', phase: 'ended' } };
    const registry = { get: (name) => (name === 'survivalResults' ? { lastResult: () => null } : null) };
    const root = doc._make('div');
    crucibleResultsScreen.mount(root, { bus, registry, state });
    const again = findButtons(root).find((button) => button.dataset.action === 'again');
    const mash = firePlateConfirm(doc, 'Enter', again, { locked: true });
    firePlateConfirm(doc, 'r', root, { locked: true });
    assert.equal(named(emitted, 'game:new').length, 0, 'a press inside the lockout does nothing');
    assert.equal(mash.defaultPrevented, true, 'the held key cannot click the focused Again word natively');
    firePlateConfirm(doc, ' ', root);
    assert.equal(named(emitted, 'game:new').length, 0, 'Space never restarts, even after the lockout');
    firePlateConfirm(doc, 'Enter', root);
    assert.equal(named(emitted, 'game:new').length, 1, 'Enter after the lockout plays again');
  } finally {
    try { crucibleResultsScreen.dispose(); } catch { /* best-effort in the stub */ }
    globalThis.document = previousDocument;
    clearCrucibleSetup();
    if (previousMatch === undefined) delete globalThis.matchMedia;
    else globalThis.matchMedia = previousMatch;
  }
});

test('the Reading plate keeps the cold mash guard; only a death gets the short one', () => {
  // 1e6a41a4727: a death is announced after the explosion hold, so its plate needs only the
  // 280 ms guard. The Reading plate opens cold — it is never that beat — so a held Enter must
  // still be swallowed 400 ms in, and only the defeat plate may answer one that early.
  const previousMatch = globalThis.matchMedia;
  globalThis.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
  const setup = crucibleSetupFor({ seed: 4242 });
  assert.ok(setup.ok);
  const previousDocument = globalThis.document;
  const clock = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  try {
    requestCrucibleRun({ emit() {}, on() {}, off() {}, once() {} }, setup.value, 'swarm');
    const doc = fakeDom();
    globalThis.document = doc;
    const emitted = [];
    const bus = { emit(event, payload) { emitted.push({ event, payload }); }, on() {}, off() {}, once() {} };
    const state = { ui: { screenStack: ['crucibleResults'] }, run: { kind: 'survival', phase: 'ended' } };
    const mountFor = (result) => {
      const registry = { get: (name) => (name === 'survivalResults' ? { lastResult: () => result } : null) };
      const root = doc._make('div');
      crucibleResultsScreen.mount(root, { bus, registry, state });
      return root;
    };

    // The record is still settling, so the plate reads the run back: no result yet.
    const readingRoot = mountFor(null);
    assert.equal(crucibleResultsScreen._runOverKind, 'reading');
    crucibleResultsScreen._runOverOpenedAt = clock() - 400;
    const mash = firePlateConfirm(doc, 'Enter', readingRoot, { locked: true });
    assert.equal(mash.defaultPrevented, true, 'the held Enter is swallowed by the cold guard');
    assert.equal(named(emitted, 'game:new').length, 0, 'the Reading plate never restarts inside 400 ms');

    // An ended run opens cold the same way.
    const retiredRoot = mountFor({ ...WAVE_6_DEATH, outcome: 'aborted', stopReason: 'player_retired', ruleset: 'swarm' });
    assert.equal(crucibleResultsScreen._runOverKind, 'retired');
    crucibleResultsScreen._runOverOpenedAt = clock() - 400;
    firePlateConfirm(doc, 'Enter', retiredRoot, { locked: true });
    assert.equal(named(emitted, 'game:new').length, 0, 'an ended run keeps the cold guard too');

    // A death is announced after the explosion hold, so its 280 ms guard has already cleared.
    const defeatRoot = mountFor({ ...WAVE_6_DEATH, ruleset: 'swarm' });
    assert.equal(crucibleResultsScreen._runOverKind, 'defeat');
    crucibleResultsScreen._runOverOpenedAt = clock() - 400;
    firePlateConfirm(doc, 'Enter', defeatRoot, { locked: true });
    assert.equal(named(emitted, 'game:new').length, 1, 'the defeat plate answers Enter 400 ms in');
  } finally {
    try { crucibleResultsScreen.dispose(); } catch { /* best-effort in the stub */ }
    globalThis.document = previousDocument;
    clearCrucibleSetup();
    if (previousMatch === undefined) delete globalThis.matchMedia;
    else globalThis.matchMedia = previousMatch;
  }
});

test('one Again press on a Run Over plate with a running replay starts the next run', () => {
  // DEMO-RUNOVER-1: the demo's first Enter was swallowed while the death film was still the
  // picture. One press — Enter, Space, pad A (the declared primary), or a click — must both
  // end the film and emit the next run's game:new.
  const previousMatch = globalThis.matchMedia;
  globalThis.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
  const fakeBus = { emit() {}, on() { return () => {}; }, off() {}, once() {} };
  const setup = crucibleSetupFor({ seed: 4242 });
  assert.ok(setup.ok, 'a remembered Swarm setup lets Again launch');
  requestCrucibleRun(fakeBus, setup.value, 'swarm');
  try {
    recordKillcamFight();
    const tape = takeKillcamTape({ seed: 4242 });
    assert.ok(isKillcamTape(tape), 'the death film is a real tape');
    const state = {
      ui: { screenStack: ['crucibleResults'], stageRequest: { scene: 'crucible-killcam' } },
      settings: { video: {} },
      run: { kind: 'survival', phase: 'ended' },
    };
    assert.ok(killcamStageRequestFor(state), 'the film is still requested when the plate mounts');
    const result = { ...WAVE_6_DEATH, ruleset: 'swarm' };
    const previousDocument = globalThis.document;
    const doc = fakeDom();
    globalThis.document = doc;
    const emitted = [];
    const bus = { emit(event, payload) { emitted.push({ event, payload }); }, on() {}, off() {}, once() {} };
    const registry = { get: (name) => (name === 'survivalResults' ? { lastResult: () => result } : null) };
    const root = doc._make('div');
    try {
      crucibleResultsScreen.mount(root, { bus, registry, state });
      const buttons = findButtons(root);
      const again = buttons.find((button) => button.dataset.action === 'again');
      assert.ok(again, 'Again is on the plate');
      assert.equal(again.attributes['aria-label'], 'Play again', 'Again\'s accessible name is the word, not the key chip');
      const keyChip = again.children.find((child) => String(child.className || '').includes('sf-runover__key'));
      assert.equal(keyChip && keyChip.attributes['aria-hidden'], 'true', 'the Enter chip is not part of the name');
      assert.equal(again.dataset.padPrimary, 'true', 'pad A has a declared primary when focus missed the plate');
      assert.ok(!buttons.some((button) => String(button.className || '').includes('sf-runover__skip')),
        'no film plays behind Run Over, so there is no Skip word');
      assert.equal(crucibleResultsScreen.stage({ bus, registry, state }), null, 'the death plate stages no kill-cam film');

      firePlateConfirm(doc, 'r', root);
      const launches = named(emitted, 'game:new');
      assert.equal(launches.length, 1, 'one R both ends the film and starts the next run');
      assert.equal(named(emitted, 'ui:closeAll').length, 1, 'Again closes the Run Over plate right away instead of sitting over the loading screen');
      assert.equal(launches[0].payload.crucibleLaunch, true);
      assert.equal(killcamStageRequestFor(state), null, 'the first press ended the running replay');
      assert.equal(state.ui.stageRequest, null);
      assert.equal(root.dataset.kStage, 'plate');
      assert.equal(again.disabled, true, 'Again does not queue a second launch from the same plate');
      assert.equal((doc.listeners && doc.listeners.keydown ? doc.listeners.keydown.length : 0), 0,
        'the plate removes its document key listener on launch so flight Space/Enter stays free');
      assert.equal(root.hidden, true, 'Again takes the plate out of layout so a probe does not see it under the loading veil');
      assert.equal(root.classList.contains('sf-runover'), false);
      crucibleResultsScreen.refresh({ bus, registry, state });
      assert.equal(named(emitted, 'game:new').length, 1, 'a refresh during the load does not rebuild the plate or launch again');
      assert.equal(root.hidden, true);

      // Simulate cached plate re-show via onShow, then onHide / empty screenStack cleanup.
      state.ui.screenStack = ['crucibleResults'];
      crucibleResultsScreen.onShow();
      assert.ok((doc.listeners && doc.listeners.keydown ? doc.listeners.keydown.length : 0) > 0,
        'onShow re-arms the plate key listener when the cached plate returns');
      crucibleResultsScreen.onHide();
      assert.equal((doc.listeners && doc.listeners.keydown ? doc.listeners.keydown.length : 0), 0,
        'onHide tears down the document key listener');
      // Even if a caller leaves an empty screenStack while hidden/unmounted, Space is never hijacked.
      state.ui.screenStack = [];
      crucibleResultsScreen.onShow();
      const postHideSpace = {
        key: ' ', code: 'Space', repeat: false, target: {},
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; },
      };
      for (const fn of (doc.listeners && doc.listeners.keydown) || []) fn(postHideSpace);
      assert.equal(postHideSpace.defaultPrevented, undefined,
        'an empty screenStack during flight never lets Run Over hijack Space');
    } finally {
      state.ui.screenStack = ['crucibleResults'];
      try { crucibleResultsScreen.dispose(); } catch { /* dispose is best-effort in the stub */ }
      globalThis.document = previousDocument;
    }

    // Enter and a click are the same press on a fresh plate (the first one already disabled Again).
    for (const surface of ['Enter', 'click']) {
      recordKillcamFight();
      takeKillcamTape({ seed: 4242 });
      state.ui.stageRequest = { scene: 'crucible-killcam' };
      const nextDoc = fakeDom();
      globalThis.document = nextDoc;
      const nextEmitted = [];
      const nextBus = { emit(event, payload) { nextEmitted.push({ event, payload }); }, on() {}, off() {}, once() {} };
      const nextRoot = nextDoc._make('div');
      try {
        crucibleResultsScreen.mount(nextRoot, {
          bus: nextBus,
          registry: { get: (name) => (name === 'survivalResults' ? { lastResult: () => result } : null) },
          state,
        });
        const again = findButtons(nextRoot).find((button) => button.dataset.action === 'again');
        if (surface === 'click') again.click();
        else firePlateConfirm(nextDoc, 'Enter', nextRoot);
        assert.equal(named(nextEmitted, 'game:new').length, 1, `${surface} starts the next run`);
        assert.equal(killcamStageRequestFor(state), null, `${surface} ended the running replay`);
      } finally {
        try { crucibleResultsScreen.dispose(); } catch { /* dispose is best-effort in the stub */ }
        globalThis.document = previousDocument;
      }
    }
  } finally {
    clearKillcamTape();
    try { killcamRecorder.destroy(); } catch { /* recorder may already be idle */ }
    clearCrucibleSetup();
    if (previousMatch === undefined) delete globalThis.matchMedia;
    else globalThis.matchMedia = previousMatch;
  }
});

test('a press while Run Over is still reading the run back starts the next run', () => {
  // DEMO-RUNOVER-2: the first frame of the plate used to be a generic "Reading the run back…"
  // with no Again. One Enter on that frame starts the next run, and the plate leaves the layout.
  const previousMatch = globalThis.matchMedia;
  globalThis.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
  const setup = crucibleSetupFor({ seed: 4242 });
  assert.ok(setup.ok);
  const previousDocument = globalThis.document;
  try {
    requestCrucibleRun({ emit() {}, on() {}, off() {}, once() {} }, setup.value, 'swarm');
    const doc = fakeDom();
    globalThis.document = doc;
    const emitted = [];
    const bus = { emit(event, payload) { emitted.push({ event, payload }); }, on() {}, off() {}, once() {} };
    const state = { ui: { screenStack: ['crucibleResults'] }, run: { kind: 'survival', phase: 'ended' } };
    const registry = { get: (name) => (name === 'survivalResults' ? { lastResult: () => null } : null) };
    const root = doc._make('div');
    crucibleResultsScreen.mount(root, { bus, registry, state });
    const again = findButtons(root).find((button) => button.dataset.action === 'again');
    assert.ok(again, 'Again is live while the record is still settling');
    assert.equal(again.attributes['aria-label'], 'Play again');
    const keyChip = again.children.find((child) => String(child.className || '').includes('sf-runover__key'));
    assert.equal(keyChip && keyChip.attributes['aria-hidden'], 'true');
    assert.ok(root.classList.contains('sf-runover'));
    assert.ok(textLines(root).some((line) => line.includes('Reading the run back')));
    firePlateConfirm(doc, 'Enter', root);
    assert.equal(named(emitted, 'game:new').length, 1, 'one Enter during reading starts the next run');
    assert.equal(named(emitted, 'ui:closeAll').length, 1);
    assert.equal(root.hidden, true);
    assert.equal(root.classList.contains('sf-runover'), false);
    assert.equal((doc.listeners.keydown || []).length, 0);
    crucibleResultsScreen.refresh({ bus, registry, state });
    assert.equal(named(emitted, 'game:new').length, 1, 'the settling record does not put the plate back');
  } finally {
    try { crucibleResultsScreen.dispose(); } catch { /* dispose is best-effort in the stub */ }
    globalThis.document = previousDocument;
    clearCrucibleSetup();
    if (previousMatch === undefined) delete globalThis.matchMedia;
    else globalThis.matchMedia = previousMatch;
  }
});

test('an Again press before the launch setup is remembered is acted on when the setup arrives', () => {
  const previousMatch = globalThis.matchMedia;
  globalThis.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
  const previousDocument = globalThis.document;
  try {
    clearCrucibleSetup();
    const doc = fakeDom();
    globalThis.document = doc;
    const emitted = [];
    const bus = { emit(event, payload) { emitted.push({ event, payload }); }, on() {}, off() {}, once() {} };
    const state = { ui: { screenStack: ['crucibleResults'] }, run: { kind: 'survival', phase: 'ended' } };
    const registry = { get: (name) => (name === 'survivalResults' ? { lastResult: () => null } : null) };
    const root = doc._make('div');
    crucibleResultsScreen.mount(root, { bus, registry, state });
    const again = findButtons(root).find((button) => button.dataset.action === 'again');
    firePlateConfirm(doc, 'Enter', again);
    assert.equal(named(emitted, 'game:new').length, 0, 'there is nothing to launch yet, so the press is kept');
    assert.equal(root.hidden, false);
    const setup = crucibleSetupFor({ seed: 4242 });
    requestCrucibleRun({ emit() {}, on() {}, off() {}, once() {} }, setup.value, 'swarm');
    crucibleResultsScreen.refresh({ bus, registry, state });
    assert.equal(named(emitted, 'game:new').length, 1, 'the remembered press starts the run once the setup exists');
    assert.equal(root.hidden, true);
    crucibleResultsScreen.refresh({ bus, registry, state });
    assert.equal(named(emitted, 'game:new').length, 1, 'the remembered press is not launched twice');
  } finally {
    try { crucibleResultsScreen.dispose(); } catch { /* dispose is best-effort in the stub */ }
    globalThis.document = previousDocument;
    clearCrucibleSetup();
    if (previousMatch === undefined) delete globalThis.matchMedia;
    else globalThis.matchMedia = previousMatch;
  }
});

/* --- R45-RUNOVER-BOSS: dying to the champion says how close you were -------------------------- */

const ROUND_5_MAW_DEATH = Object.freeze({
  ...WAVE_6_DEATH, ruleset: 'swarm', wave: 5, deepestWave: 5, wavesCleared: 4,
  headline: 'Reaver Corsair killed you on round 5 with its Heavy Autocannon M, through the hull.',
  boss: { name: 'Iron Maw', frac: 0.18 },
});

test('a round-5 death to a Corsair with a nearly dead Iron Maw says how much it had left, and Kiln does not blame the Maw', () => {
  const { lines } = mountResults(ROUND_5_MAW_DEATH);
  const text = lines.join('\n');
  const detail = lines.find((line) => line.includes('% left'));
  assert.ok(detail, text);
  assert.ok(detail.includes('Boss: Iron Maw · 18% left'), detail);
  // The killer row carries the name once. The plate's line speaks to the pilot, not about the Maw.
  assert.equal(lines[lines.indexOf('Killed by') + 1], 'Reaver Corsair');
  assert.ok(lines.some(l => ANY_VERDICT.has(l)), text);
  // One round number on the plate: the big figure. The line and the fatal-blow card never restate it.
  assert.ok(lines.includes('5'), text);
  assert.ok(!lines.some((line) => /\bround 5\b/i.test(line)), text);
  assert.ok(!lines.some((line) => /\bhits?:/i.test(line)), 'no hit list: the Killed-by row says why the run ended');
  assert.ok(!lines.some((line) => /One more bite|Half fed/.test(line)), text);
  assert.ok(lines.filter((line) => line.includes('Madame Kiln')).every((line) => line.includes('Foundry')), text);
  assert.equal(lines.filter((line) => line === 'Killed by').length, 1, text);
  assert.ok(!lines.includes('Best moment'), 'the plate carries no best-moment row');
  assert.ok(findButtons(mountResults(ROUND_5_MAW_DEATH).root).some((b) => b.dataset.action === 'again'));
});

test('a Swarm practice death says it was practice once, in plain words', () => {
  const { lines } = mountResults({ ...ROUND_5_MAW_DEATH, recordRules: { mode: 'practice' } });
  // The share band's deliberate course rematch keeps its own words; the plate says practice once.
  assert.deepEqual(lines.filter((line) => /^Practice|ranked score/i.test(line)), ['Practice run. It didn’t count.'], lines.join('\n'));
  assert.equal(lines[lines.findIndex(l => ANY_VERDICT.has(l)) + 1], 'Practice run. It didn’t count.', 'the note sits under the verdict line (membership, not one pinned line)');
});

test('the line stays the verdict whatever the chain, and a champion that landed the fatal hit is named once', async () => {
  const { runOverKiller, runOverLine } = await import('../src/ui/screens/crucible.js');
  const byMawDeath = { ...ROUND_5_MAW_DEATH, defeat: { ...ROUND_5_MAW_DEATH.defeat, attacker: 'Iron Maw' } };
  const chain12 = runOverLine({ ...byMawDeath, bestChain: 12 });
  const chain1 = runOverLine({ ...byMawDeath, bestChain: 1 });
  assert.ok(ANY_VERDICT.has(chain12), 'the verdict is a member of a verdict list, not one pinned line');
  assert.ok(ANY_VERDICT.has(chain1), 'the verdict is a member of a verdict list, not one pinned line');
  assert.equal(chain12, chain1, 'the chain does not change the verdict; the chain lives on the best-moment line');
  // A sliver of hull never rounds to "0% left".
  assert.match(runOverKiller({ ...ROUND_5_MAW_DEATH, boss: { name: 'Iron Maw', frac: 0.001 } }).detail, /Boss: Iron Maw · 1% left$/);
  // The champion that did the killing is not named twice.
  const byMaw = runOverKiller(byMawDeath);
  assert.equal(byMaw.name, 'Iron Maw');
  assert.match(byMaw.detail, /(^| · )18% left$/);
  assert.doesNotMatch(byMaw.detail, /Iron Maw/);
  // No boss on the result: the row reads exactly as before.
  const plain = runOverKiller({ ...ROUND_5_MAW_DEATH, boss: undefined });
  assert.doesNotMatch(plain.detail, /left/);
  // A killer the receipt cannot name is still a body: the last damaging hit's attacker kind.
  const nameless = runOverKiller({ ...ROUND_5_MAW_DEATH, boss: undefined,
    defeat: { attacker: 'Unknown contact', direction: 'AFT' },
    damageTrail: [{ attackerLabel: 'Wasp', amount: 9, type: 'kinetic' }, { attackerLabel: null, amount: 0 }] });
  assert.equal(nameless.name, 'Wasp');
  assert.doesNotMatch(runOverLine({ ...ROUND_5_MAW_DEATH, defeat: { attacker: 'Unknown contact' }, damageTrail: [] }), /unknown|\?/i);
});

test('survivalResults stamps the standing champion on a Swarm defeat and forgets it when it goes down', () => {
  {
    const h = boot();
    try {
      beginActive(h, 'swarm');
      h.state.run.wave = 5;
      h.bus.emit('swarm:bossHp', { frac: 0.6, alive: 1, total: 1, name: 'Iron Maw', wave: 5 });
      h.bus.emit('swarm:bossHp', { frac: 0.18, alive: 1, total: 1, name: 'Iron Maw', wave: 5 });
      h.bus.emit('player:death', DEFEAT_RECEIPT);
      assert.deepEqual(survivalResults.lastResult().boss, { name: 'Iron Maw', frac: 0.18 });

      // A new run starts clean.
      h.bus.emit('run:started', {});
      assert.equal(survivalResults._bossLast, null);
    } finally { survivalResults.destroy(); runSession.destroy(); }

    const down = boot();
    try {
      beginActive(down, 'swarm');
      down.state.run.wave = 5;
      down.bus.emit('swarm:bossHp', { frac: 0.18, alive: 1, total: 1, name: 'Iron Maw', wave: 5 });
      down.bus.emit('swarm:bossDown', { name: 'Iron Maw', wave: 5 });
      down.bus.emit('player:death', DEFEAT_RECEIPT);
      assert.equal(survivalResults.lastResult().boss, undefined, 'a dead champion is not close');
    } finally { survivalResults.destroy(); runSession.destroy(); }

    const gauntlet = boot();
    try {
      beginActive(gauntlet, 'scored');
      gauntlet.bus.emit('swarm:bossHp', { frac: 0.18, alive: 1, total: 1, name: 'Iron Maw', wave: 5 });
      gauntlet.bus.emit('player:death', DEFEAT_RECEIPT);
      assert.equal(survivalResults.lastResult().boss, undefined, 'only a Swarm defeat carries the champion');
    } finally { survivalResults.destroy(); runSession.destroy(); }
  }
});

/* --- the Run Over plate's one reward accent (FX-53) ---------------------------------------------- */

/** Mount the live plate on a page with a recording animate(), after the run earned `feats`. */
function mountRunOverPlate(t, { feats = [], reduce = null } = {}) {
  resetCrucibleMetaForTests();
  const dom = installDom();
  const { document } = dom;
  document.addEventListener = () => {};
  document.removeEventListener = () => {};
  const accents = [];
  const create = document.createElement;
  document.createElement = (tag) => {
    const node = create(tag);
    node.animate = (frames, options) => {
      const animation = { node, addEventListener() {}, cancel() { this.oncancel?.(); } };
      if (options?.pseudoElement === '::after') accents.push(animation);
      return animation;
    };
    return node;
  };
  document.documentElement.classList.remove('sf-reduce-motion');
  if (reduce) document.documentElement.classList.add(reduce);
  const bus = createBus();
  const tracker = runOverFeatTrackerFor(bus);
  for (const id of feats) bus.emit('feat:earned', { id, wave: 1 });
  const root = document.createElement('div');
  document.body.appendChild(root);
  const result = { ...WAVE_6_DEATH, ruleset: 'swarm', durationS: 252 };
  const owner = { lastResult: () => result };
  const ctx = { bus, state: createGameState(SEED), registry: { get: (name) => (name === 'survivalResults' ? owner : null) } };
  t.after(() => {
    try { crucibleResultsScreen.dispose(); } catch { /* best-effort on the test page */ }
    tracker.dispose();
    dom.restore();
  });
  crucibleResultsScreen.mount(root, ctx);
  return { document, root, ctx, accents };
}

test('Run Over shows cause, figures and Again at once, then one accent on an earned feat', (t) => {
  const h = mountRunOverPlate(t, { feats: ['first_rope'] });
  const text = h.root.textContent;
  assert.match(text, /Reaver Corsair/, 'the actual killer');
  assert.match(text, /31/);
  assert.match(text, /4:12/);
  assert.match(text, /Feats earned: First Rope/);
  assert.equal(h.document.activeElement.dataset.action, 'again', 'Again holds the focus');
  assert.equal(h.accents.length, 1);
  assert.ok(h.accents[0].node.classList.contains('sf-runover__feats'), 'the accent belongs to the reward');

  crucibleResultsScreen.refresh(h.ctx);
  injectRunOverLayouts(h.document);
  assert.equal(h.accents.length, 1, 'the same plate never sprays twice');
});

test('a death that earned nothing gets no accent', (t) => {
  assert.equal(mountRunOverPlate(t).accents.length, 0);
});

for (const reduce of ['sf-reduce-motion', 'sf-reduce-flash']) {
  test(`${reduce} keeps the steady reward rule and skips the spray`, (t) => {
    const h = mountRunOverPlate(t, { feats: ['first_rope'], reduce });
    assert.equal(h.accents.length, 0);
    assert.match(h.root.textContent, /Feats earned: First Rope/);
    assert.match(RUN_OVER_CSS, /\.sf-runover__feats, \.sf-runover__delta\.is-up\)::after \{ content:""/,
      'the resting rule needs no animation');
  });
}

test('the results sheet prints its final text at once, with motion on', (t) => {
  const dom = installDom();
  t.after(() => dom.restore());
  dom.document.documentElement.classList.remove('sf-reduce-motion');
  const sheet = renderResultsSheet(resultsSheetModel({
    result: { arenaId: CRUCIBLE_ARENA_ID, stuntRoundRows: [['Rock Discovery', '2 rounds']] }, overconfidenceStreak: 2,
  }));
  assert.match(sheet.textContent, /Rock Discovery/);
  assert.match(sheet.textContent, /2 rounds/);
  assert.match(sheet.textContent, /2 runs in a row/);
});

// FX-RESULTS-PLATE-SKIN: the results plate and the station industry tab wear the riveted
// plate skin — square corners everywhere, a 2px border in #3a3631 with 4px corner rivets,
// and section headings set as stencils (uppercase, .12em tracking, bone #e9e2cf).
const plateRules = css => [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)];

test('FX-RESULTS-PLATE-SKIN: refresh from a dial defeat restores the victory ledger and damage history', () => {
  const previous = globalThis.document;
  const doc = fakeDom();
  // Supply the SVG and layout surface required to mount the real death dial.
  doc.createElementNS = (_, tag) => doc._make(tag);
  doc.createElement = tag => {
    const node = doc._make(tag);
    node.ownerDocument = doc;
    node.style.setProperty = (key, value) => { node.style[key] = value; };
    node.getBoundingClientRect = () => ({ width: 0, height: 0 });
    node.append = (...children) => children.forEach(child => node.appendChild(child));
    node.removeChild = child => { node.children.splice(node.children.indexOf(child), 1); child.parentNode = null; };
    node.insertBefore = (child, before) => {
      child.parentNode = node;
      node.children.splice(before ? node.children.indexOf(before) : 0, 0, child);
    };
    return node;
  };
  const root = doc.createElement('div');
  Object.defineProperty(root, 'innerHTML', { set(value) { if (!value) this.children.length = 0; } });
  let result = WAVE_6_DEATH;
  const ctx = { bus: { emit() {}, on() {}, off() {} },
    registry: { get: name => name === 'survivalResults' ? { lastResult: () => result } : null } };
  const clipped = plateRules(ORRERY_SCREEN_CSS).filter(([, selector, body]) =>
    selector.includes('.sf-crres__band') && body.includes('clip:rect(0 0 0 0)'));
  const checkBands = hidden => {
    for (const id of ['ledger', 'last_seconds']) {
      const band = findByClass(root, 'sf-crres__band').find(node => node.dataset.band === id);
      assert.ok(band && !band.hidden, `${id} mounted`);
      const rules = clipped.filter(([, selector]) => selector.includes(`[data-band="${id}"]`));
      assert.ok(rules.length);
      assert.equal(rules.some(([, selector]) => !selector.includes('.has-deathdial') ||
        root.classList.contains('has-deathdial')), hidden, `${id} clipped only for the dial`);
    }
  };
  globalThis.document = doc;
  try {
    crucibleResultsScreen.mount(root, ctx);
    assert.ok(root.classList.contains('has-deathdial'));
    checkBands(true);
    result = { outcome: 'victory', wave: 10, wavesCleared: 10, defeat: null };
    crucibleResultsScreen.refresh(ctx);
    assert.equal(root.classList.contains('has-deathdial'), false);
    assert.equal(findByClass(root, 'sf-crres__dial').length, 0);
    checkBands(false);
  } finally {
    globalThis.document = previous;
    crucibleResultsScreen.dispose();
  }
});

test('FX-RESULTS-PLATE-SKIN: the mounted wave-10 victory matches the plate without a death dial', () => {
  const { root } = mountResults({ outcome: 'victory', wave: 10, wavesCleared: 10, defeat: null });
  assert.equal(root.classList.contains('has-deathdial'), false);
  assert.equal(root.classList.contains('sf-runover'), false);
  const results = plateRules(CRUCIBLE_RESULTS_LAYOUT_CSS);
  const stage = findByClass(root, 'sf-crres__stage')[0];
  for (const id of ['ledger', 'last_seconds']) {
    const band = findByClass(stage, 'sf-crres__band').find(node => node.dataset.band === id);
    assert.ok(band && findByClass(band, 'sf-crres__band-title').length, `${id} has a stencil heading`);
    const rule = results.find(([, selector]) => selector.includes(':not(.has-deathdial) .sf-crres__band:is(')
      && selector.split(':not(.has-deathdial) .sf-crres__band:is(')[1].includes(`[data-band="${band.dataset.band}"]`));
    assert.ok(rule, `${id} matches the non-dial skin`);
    assert.match(rule[2], /border:2px solid #3a3631 !important/);
    assert.match(rule[2], /background:linear-gradient\([^;]*rgb\(17 17 18 \/ .97\) !important/);
  }
  for (const [target, material] of [
    [' > .k-title', /border:2px solid #3a3631 !important;[^}]*background:linear-gradient/],
    [' .sf-crres__stage', /background:linear-gradient/],
    [' :is(.sf-crres__band:', /background:linear-gradient/],
    [' .sf-crres__band-title', /font-family:var\(--dp-face-stencil/],
  ]) {
    const rule = results.find(([, selector, body]) => selector.includes(target) && material.test(body));
    assert.ok(rule, `skin rule for ${target}`);
    const compound = rule[1].match(/#screens > (\S+) /)?.[1];
    assert.match(compound ?? '', /^(?:\.[\w-]+)+:not\(\.sf-runover\)$/);
    for (const name of compound.split(':')[0].slice(1).split('.')) {
      assert.ok(root.classList.contains(name), `mounted victory must match ${name} for ${target}`);
    }
  }
});

test('FX-RESULTS-PLATE-SKIN: the stencil clock fits its well even with a best mark', () => {
  const rules = plateRules(RUN_OVER_CSS);
  const rule = suffix => rules.find(([, selector]) => selector.trim().endsWith(suffix));
  assert.match(rule('.sf-runover__figures')[2], /display:flex;\s*flex-wrap:wrap/);
  const head = rule('.sf-runover__fig-head')[2];
  assert.match(head, /container-type:inline-size/);
  assert.match(head, /display:flex;\s*flex-direction:column/, 'a delta takes no width from the clock');
  const well = rule('.sf-runover__figure')[2];
  assert.match(well, /box-sizing:border-box/);
  const countBasis = Number(well.match(/flex:1 1 (\d+)px/)[1]);
  const clockBasis = Number(rule('.sf-runover__figure:nth-child(3)')[2].match(/flex-basis:(\d+)px/)[1]);
  const [, selector, clock] = rule('.sf-runover__figure:nth-child(3) .sf-runover__n');
  const shipped = plateRules(readFileSync(new URL('../styles/crucible.css', import.meta.url), 'utf8'));
  const weight = s => s.match(/[.:][\w-]+/g).length;
  const sizes = shipped.filter(([, s, body]) => s.trim().endsWith('.sf-runover__n') && /font(?:-size)?:/.test(body));
  assert.ok(sizes.length && sizes.every(([, s, body]) =>
    weight(selector) > weight(s) && !/font(?:-size)?:[^;]*!important/.test(body)), 'beat the shipped stencil sizes');
  const [, floor, percent, cap] = clock.match(/font-size:clamp\((\d+)px, (\d+)cqi, var\(--ro-figure-cap, (\d+)px\)\)/);
  // 1920: 620px plate, 32px insets, two 16px gaps. Narrow rows wrap before shrinking.
  const available = 620 - 2 * 32 - 2 * 16;
  const spare = available - 2 * countBasis - clockBasis;
  assert.ok(spare >= 0, 'all three figures share the desktop row');
  for (const width of [clockBasis + spare / 3 - 2 * (16 + 2), clockBasis - 2 * (16 + 2)]) {
    const size = Math.max(+floor, Math.min(+cap, width * percent / 100));
    assert.ok(size * 193 / 60 <= width, '10:08 measured 193px at 60px');
    assert.ok(size * 8 * 0.7 <= width, 'reserve eight stencil characters for hh:mm:ss');
    assert.ok(10 * 12 * 0.65 <= width, '12px mono delta fits on its own line');
  }
});

test('FX-RESULTS-PLATE-SKIN: only Industry squares selected rows; Shipworks and Factions keep 2px corners', () => {
  const doc = fakeDom();
  injectOrreryStationFactions(doc);
  injectOrreryStationFlat(doc);
  const factions = plateRules(doc.getElementById('sf-orrery-station-factions').textContent);
  const flat = plateRules(doc.getElementById('sf-orrery-station-flat').textContent);
  const selected = flat.filter(([, selector, body]) =>
    /\.k-row:is\([^)]*\.is-active[^)]*\)$/.test(selector.trim()) && body.includes('border-radius:'));
  assert.equal(selected.length, 2, 'shared selected corners and one Industry override');
  const [, sharedScope, sharedBody] = selected[0];
  assert.match(sharedScope, /#screens > :is\(\.sx-berth\.orr-station, \.sf-ship\) \.k-row:is\([^)]*\[aria-selected="true"\]/,
    'the shared selection reaches the in-flight Shipworks hull button');
  assert.match(sharedBody, /border-radius:\s*2px !important;/);
  const [, rowScope, cornersBody] = selected[1];
  assert.match(rowScope, /#screens > \.sx-berth\.orr-station \.sx-ind \.k-row:is\(/, 'only Industry overrides selected corners');
  assert.match(cornersBody, /border-radius:\s*0 !important;/, 'selected blueprint stays square');
  assert.ok(factions.some(([, selector, body]) => selector.trim().endsWith('.sx-fac .sx-fac__rows .sx-fac-row')
    && /border-radius:\s*2px !important;/.test(body)), 'Factions row keeps its own corners');
});

test('FX-RESULTS-PLATE-SKIN: results + industry sheets are square riveted plate, stencil headings', (t) => {
  for (const [name, css, expected] of [['crucible results', CRUCIBLE_RESULTS_LAYOUT_CSS, 6], ['run over', RUN_OVER_CSS, 2]]) {
    assert.ok(!/background-image\s*:[^;}]*linear-gradient\(#3a3631 0 0\)\s+(left|right)\b/i.test(css),
      `${name}: background-image rejects positioned rivets; use background`);
    const plates = css.match(/background\s*:\s*linear-gradient\(#3a3631 0 0\)[^;}]*/g) ?? [];
    assert.equal(plates.length, expected, `${name}: missing rivet backgrounds in evaluated CSS`);
    for (const plate of plates) {
      assert.equal(plate.match(/\/\s*4px 4px no-repeat/g)?.length, 4, `${name}: each plate needs four rivets`);
    }
  }
  const doc = fakeDom();
  injectOrreryStationIndustry(doc);
  const industry = doc.getElementById('sf-orrery-station-industry').textContent;
  for (const [name, css] of [['crucible results', CRUCIBLE_RESULTS_LAYOUT_CSS], ['run over', RUN_OVER_CSS], ['station industry', industry]]) {
    for (const m of css.matchAll(/border-radius:\s*([^\s;!]+)/g)) {
      assert.equal(m[1], '0', `${name}: every radius is square, found ${m[1]}`);
    }
    assert.match(css, /2px solid #3a3631/, `${name}: panels carry the 2px riveted border`);
    assert.equal((css.match(/linear-gradient\(#3a3631 0 0\)[^;]*?\/ 4px 4px no-repeat/g) || []).length >= 4, true,
      `${name}: four 4px corner rivets are drawn in CSS`);
  }
  const bandTitle = CRUCIBLE_RESULTS_LAYOUT_CSS.match(/\.sf-crres__band-title \{[^}]+\}/);
  assert.ok(bandTitle, 'results band-title rule exists');
  assert.match(bandTitle[0], /letter-spacing:\.12em/, 'band titles track .12em');
  assert.match(bandTitle[0], /text-transform:uppercase/, 'band titles are uppercase');
  assert.match(bandTitle[0], /color:#e9e2cf/, 'band titles are bone');
  const rules = plateRules;
  for (const [target, fill] of [
    ['.k-title', '22 22 23 / .98'], ['.orr-crres-figure', '17 17 18 / .98'],
    ['.sf-crs-stat', '17 17 18 / .98'], ['.sf-crs-band', '17 17 18 / .97'],
  ]) {
    const backgrounds = rules(CRUCIBLE_RESULTS_LAYOUT_CSS)
      .filter(([, selector]) => selector.includes(target))
      .flatMap(([, , body]) => [...body.matchAll(/\bbackground(?:-color)?:\s*([^;]+)/g)]);
    const value = backgrounds.at(-1)?.[1] ?? '';
    assert.ok(value.startsWith('linear-gradient(') && value.endsWith(`, rgb(${fill}) !important`),
      `${target}: rivet shorthand must retain its dark final colour`);
  }

  // Both sheets use the same html/body/#screens prefix. Count classes, including
  // the rows ancestor and :first-child, and check importance before comparing reach.
  const shipped = readFileSync(new URL('../styles/crucible.css', import.meta.url), 'utf8');
  const repeats = s => s.match(/\.sf-runover\b/g)?.length ?? 0;
  const weight = s => s.match(/[.:][\w-]+/g)?.length ?? 0;
  function winningSkin(target, property, expected) {
    const end = target instanceof RegExp ? target : new RegExp(`\\.sf-runover__${target}(:first-child)?$`);
    const declarations = css => rules(css).flatMap(([, group, body]) => {
      const value = body.match(new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`))?.[1].trim();
      if (!value) return [];
      return group.split(',').map(s => s.trim()).filter(s => end.test(s)).map(selector => ({ selector, value, body }));
    });
    const [skin] = declarations(RUN_OVER_CSS);
    const competitors = declarations(shipped);
    assert.ok(skin && competitors.length, `${target} ${property}: compare both sheets`);
    for (const other of competitors) {
      assert.ok(!other.value.includes('!important') || skin.value.includes('!important'), `${property}: importance`);
      assert.ok(repeats(skin.selector) > repeats(other.selector) && weight(skin.selector) > weight(other.selector),
        `${skin.selector} must beat ${other.selector}`);
    }
    assert.match(skin.value, expected, `${target}: winning ${property}`);
    return skin.body;
  }
  for (const target of ['figure', 'share']) {
    winningSkin(target, 'background', /^linear-gradient\(#3a3631 0 0\)/);
    const body = winningSkin(target, 'border(?:-color)?', /^2px solid #3a3631$/);
    if (target === 'share') {
      assert.doesNotMatch(body, /\bborder\s*:[^;]*;[\s\S]*?\bborder-top(?:-color|-style|-width)?\s*:/i,
        'Share must keep the plate border on its top edge');
    }
  }
  winningSkin('figure', 'padding', /^12px 16px$/);
  winningSkin('figure', 'gap', /^4px$/);
  for (const target of ['label', 'impact-kicker']) {
    const body = winningSkin(target, 'font(?:-family)?', /^var\(--dp-face-stencil,\s*"SpaceFace Stencil",[^;]+\) !important$/);
    winningSkin(target, 'letter-spacing', /^\.12em !important$/);
    winningSkin(target, 'text-transform', /^uppercase !important$/);
    winningSkin(target, 'color', /^#e9e2cf$/);
    checkStencil(body, target);
  }
  winningSkin(/\.sf-runover__share\s+\.sf-crres__band-title$/, 'color', /^#e9e2cf$/);
  injectCruciblePreparation(doc);
  injectOrreryStationTabs(doc);
  const prep = rules(doc.getElementById('orr-crucible-preparation-style').textContent);
  const tabs = rules(doc.getElementById('sf-orrery-station-tabs').textContent);
  const titleResets = prep.filter(([, selector, body]) => selector.includes('#screens#screens')
    && selector.includes('.sf-crucible-door') && selector.trim().endsWith('.k-title') && /background:|border:/.test(body));
  assert.ok(titleResets.length, 'exercise the preparation door title reset');
  for (const [, selector] of titleResets) {
    assert.match(selector, /\.sf-crucible-door:not\(\.sf-crucible-results\)/, 'results also mount as a door');
  }

  // Pass the winning family through the real governor; an Archivo label is the positive control.
  function governedWrites(body) {
    const token = body.match(/font-family:\s*var\((--dp-face-[\w-]+),[^;]*\)\s*!important/)?.[1];
    assert.ok(token, 'the heading must win against an important font-family');
    const fontFamily = DECKPLATE_TOKENS_CSS.match(new RegExp(`${token}:\\s*([^;]+)`))?.[1];
    assert.ok(fontFamily, token);
    const writes = {};
    const el = { nodeType: 1, tagName: 'P', childNodes: [{ nodeType: 3, nodeValue: 'Heading' }],
      ownerDocument: { createTreeWalker: () => ({ nextNode: () => null }) },
      style: { setProperty: (key, value) => { writes[key] = value; } } };
    governTree(el, { getComputedStyle: () => ({ fontFamily, textTransform: 'uppercase', fontSize: '12px' }) });
    return writes;
  }
  function checkStencil(body, heading) {
    assert.match(body, /letter-spacing:\s*\.12em\s*!important;/, heading);
    assert.match(body, /text-transform:\s*uppercase\s*!important;/, heading);
    assert.deepEqual(governedWrites(body), {}, `${heading}: governor must leave stencil ink alone`);
  }
  // The initials prompt sits outside the protected footer. Its inline family must
  // beat the plate's important reading-font shorthand before the governor runs.
  resetCrucibleMetaForTests();
  t.after(() => resetCrucibleMetaForTests());
  const store = new Map();
  useCrucibleMetaStorage({ getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) });
  useCrucibleMetaClock(() => '2026-10-20T12:00:00.000Z');
  const recordRules = {
    mode: 'swarm', arenaId: 'helios_core', balanceRevision: 'cabinet-test', physicsRevision: 'rapier-test',
    scoringRevision: 'survival-v1', difficulty: 'contender', loadoutRules: '{"ruleset":"swarm","starter":"physics_toolkit"}',
    simulationAssistProfile: 'assisted', complete: true,
  };
  const run = { kind: 'survival', ruleset: 'swarm', seed: 4242, arenaId: recordRules.arenaId, recordRules };
  const { result } = settleCrucibleRun({
    run, result: { ...run, outcome: 'defeat', wave: 4, wavesCleared: 3, highestRoundEntered: 4,
      lastRoundCleared: 3, roundThreatBudget: 100, roundThreatResolved: 50, score: 1200 },
  });
  const entryDoc = cabinetDom();
  const create = entryDoc.createElement;
  entryDoc.createElement = tag => {
    const el = create(tag);
    el.style.setProperty = (key, value, priority) => { el.style[key] = `${value} !${priority}`; };
    return el;
  };
  const band = createCabinetEntryBand({ doc: entryDoc, result });
  const prompt = band.children.find(child => child.tagName === 'h2');
  const plate = rules(RUN_OVER_CSS).find(([, selector]) => selector.trim().endsWith('.sf-cabinet-entry h2'));
  checkStencil(`${plate[2]};font-family:${prompt.style['font-family']};`, 'arcade initials');

  const reset = prep.find(([, selector, body]) => selector.includes('.orr-crucible :is(button,')
    && body.includes('text-transform:none !important'));
  assert.ok(reset && reset[2].includes('letter-spacing:0 !important'), 'exercise the preparation type reset');
  for (const [tag, suffix] of [['p', '.sf-runover__label'], ['p', '.sf-runover__share .sf-crres__band-title'], ['h3', '.sf-runover__summary-label']]) {
    assert.match(reset[1], new RegExp(`\\b${tag}\\b`));
    const rule = rules(RUN_OVER_CSS).find(([, selector]) => selector.trim().endsWith(suffix));
    assert.ok(rule && rule[1].includes('#screens') && weight(rule[1]) > weight(reset[1]), `${suffix}: beat preparation`);
    checkStencil(rule[2], suffix);
  }
  // Station mounts this sheet last. Its six-ID important resets win whenever they match.
  injectOrreryStationFlat(doc);
  const flatCss = doc.getElementById('sf-orrery-station-flat').textContent;
  const flat = rules(flatCss);
  const radius = body => body.match(/border-radius:\s*([^;]+)!important;/)?.[1].trim();
  const ticket = marketTradeHtml({ mode: 'sell', qty: 1, canAct: true, receiptHtml: '' });
  const buy = ticket.match(/class="([^"]+)" data-mode="buy" aria-pressed="false"/)?.[1];
  assert.ok(buy?.includes('sx-trade__go--buy') && !buy.includes('k-word--primary'), 'inactive Buy relies on the flat finish');
  const primaryKeys = flat.filter(([, selector]) =>
    /:is\(button, \.k-word\):is\([^)]*\.k-word--primary[^)]*\):not\(.sxb-launch\)$/.test(selector.trim()));
  assert.equal(primaryKeys.length, 2);
  const [stationKey, industryKey] = primaryKeys;
  assert.match(stationKey[1], /#screens > :is\(\.sx-berth\.orr-station, \.sf-ship\) :is\(button, \.k-word\):is\([^)]*\.sx-trade__go--buy/);
  assert.match(industryKey[1], /#screens > \.sx-berth\.orr-station \.sx-ind :is\(button,/);
  for (const [key, label, expected] of [[stationKey, 'Market Buy', '2px'], [industryKey, 'Industry Fabricate/Refine', '0']]) {
    for (const [state, matches] of [['enabled', /^:enabled|^:not\(:disabled\)/], ['disabled', /^:disabled|^:is\(:disabled/]]) {
      let winning = radius(key[2]);
      const base = key[1].trim();
      for (const [, selector, body] of flat) {
        if (selector.trim().startsWith(base) && matches.test(selector.trim().slice(base.length))) winning = radius(body) ?? winning;
      }
      assert.equal(winning, expected, `${state} ${label} flat corners`);
    }
  }
  // Layered !important beats even the six-ID flat reset and the shipped Run Over sheet.
  // Route + key outranks the shared :is() (one class + a type) and ties lamp focus.
  const finish = doc.getElementById('sf-house-finish').textContent;
  const components = finish.match(/@layer\s+components\s*\{([\s\S]*?)\n\}/)?.[1];
  assert.ok(components, 'the mounted house finish supplies the components layer');
  const corners = rules(components).filter(([, , body]) => radius(body) != null);
  const shared = corners.find(([, selector]) => selector.trim().startsWith('#screens :is(:is('));
  assert.ok(shared && radius(shared[2]) === '2px', 'ordinary keys retain the house corners');
  const scope = '#screens :is(.sf-crucible-results, .sx-ind) ';
  for (const [, selector, body] of corners) {
    if (radius(body) === '0' && /sx-trade__go|k-word--primary|orr-lampkey/.test(selector)) {
      assert.ok(selector.trim().split(/,\s*(?=#screens)/).every(part => part.startsWith(scope)),
        'house finish must not square Market Buy or Sell');
    }
  }
  const square = corners.find(([, selector]) => selector.trim().startsWith(`${scope}:is(`));
  assert.ok(square, 'plate keys override the house radius inside components');
  const [keys, hatch] = square[1].trim().split(/,\s*(?=#screens)/);
  assert.equal(hatch, `${scope}.orr-lampkey::before`);
  const targets = keys.slice(scope.length).match(/^:is\(([^)]+)\)$/)?.[1].split(/,\s*/);
  for (const target of ['.k-word--primary', '.sf-runover__again', '.orr-lampkey']) {
    assert.ok(shared[1].includes(target) && targets?.includes(target), `${target}: both rules apply enabled or disabled`);
  }
  assert.equal(radius(square[2]), '0', 'route + key beats the shared key selector');
  assert.ok(corners.indexOf(square) > corners.indexOf(shared));
  for (const [, selector] of corners.slice(corners.indexOf(square) + 1)) {
    assert.doesNotMatch(selector, /\.orr-lampkey:(?:focus-visible|:before)/, 'lamp focus and hatch must not re-round the key');
  }
  const rackClasses = industryFrameHtml().match(/<nav class="([^"]+)"/)[1].split(/\s+/);
  assert.deepEqual(rackClasses.sort(), ['dp-frame__scroll', 'dp-work__index', 'sx-ind__list']);
  const rack = rules(industry).find(([, selector, body]) =>
    selector.trim().endsWith('.sx-ind > .sx-ind__list') && body.includes('background:'));
  assert.ok(rack, 'desktop blueprint rack');
  assert.match(rack[2], /border:\s*2px solid #3a3631 !important;/);
  const rackFill = rack[2].match(/background:\s*([^;]+) !important;/)?.[1] ?? '';
  assert.equal(rackFill.match(/linear-gradient\(#3a3631 0 0\)[^,]+\/ 4px 4px no-repeat/g)?.length, 4);
  assert.match(rackFill, /linear-gradient\(160deg,.*rgb\(7 16 24 \/ \.97\) 100%\)$/);
  // At 1280x720 the compact fallback is inactive, as is the phone sheet.
  const desktop = flatCss.replace(/@media not all and \(min-width:901px\) and \(min-height:641px\)\s*\{[^{}]*\{[^{}]*\}\s*\}/g, '');
  const indexResets = rules(desktop).filter(([, selector, body]) =>
    !selector.includes('html[data-sf-mobile="1"]') && selector.includes('.dp-work__index')
    && selector.includes('.dp-frame__scroll') && /(?:background|border):[^;]*!important/.test(body));
  assert.ok(indexResets.some(([, , body]) => body.includes('background:transparent')));
  assert.ok(indexResets.some(([, , body]) => body.includes('border-right:')));
  for (const [, selector] of indexResets) {
    const excluded = selector.trim().match(/:not\(:where\((\.[\w.-]+)\)\)$/)?.[1];
    assert.deepEqual(excluded?.slice(1).split('.').sort(), rackClasses, `rack must escape ${selector}`);
  }
  const fab = rules(industry).find(([, selector]) => selector.trim().endsWith('.sx-ind .sx-ind__stage > .sx-fab'));
  assert.ok(fab, 'desktop fabrication card');
  assert.match(fab[2], /border:\s*2px solid #3a3631 !important;/);
  assert.match(fab[2], /border-radius:\s*0 !important;/);
  const fill = fab[2].match(/background:\s*([^;]+) !important;/)?.[1] ?? '';
  assert.equal(fill.match(/linear-gradient\(#3a3631 0 0\)[^,]+\/ 4px 4px no-repeat/g)?.length, 4);
  assert.match(fill, /linear-gradient\(160deg,.*100%\)$/);
  assert.ok(!flat.some(([, selector, body]) => /\.sx-fab(?![\w-])/.test(selector)
    && /(?:background|border)[\w-]*:[^;]*!important/.test(body)), 'flat plate must not repaint the fabrication card');
  const resets = flat.filter(([, selector, body]) => selector.includes('.k-caps')
    && /(?:font(?:-family)?|color|text-transform|letter-spacing):[^;]*!important/.test(body));
  assert.ok(resets.length, 'exercise the flat label resets');
  for (const heading of ['sx-ind-process__head', 'sx-fab-head__cat', 'sx-fab-col-k']) {
    for (const [, selector] of resets) {
      const excluded = selector.match(/\.k-caps:not\(:where\([^]*?\.sx-ind :is\(([^)]+)\)/)?.[1];
      assert.ok(excluded?.split(',').some(s => s.trim() === `.${heading}`), `${heading}: escape ${selector}`);
    }
    // When the recipe diagram cannot fit, “Needs” is a direct child of the fabrication card.
    const target = heading === 'sx-fab-col-k' ? '.sx-fab > .k-caps' : `.${heading}.k-caps`;
    const suffix = `.sx-berth.orr-station .sx-ind ${target}`;
    const rule = rules(industry).find(([, group]) => group.split(',').some(s => s.trim().endsWith(suffix)));
    assert.ok(rule, `${heading}: k-caps is on the heading itself`);
    assert.match(rule[2], /font-family:\s*var\(--dp-face-stencil,[^;]+\)\s*!important;/, heading);
    assert.match(rule[2], /color:\s*#e9e2cf\s*!important;/, heading);
    const base = tabs.find(([, selector, body]) => selector.includes(`.${heading}`) && body.includes('--dp-face-label'));
    assert.ok(base && weight(suffix) > weight(base[1].split(',')[0]), `${heading}: beat station tab label`);
    assert.equal(governedWrites(base[2])['text-transform'], 'none');
    checkStencil(rule[2], heading);
  }
  // “Goes into” is a plain paragraph, without the sibling headings' k-caps class.
  const into = '.sx-berth.orr-station .sx-ind .sx-fab-into > .sx-fab-into__k';
  const label = tabs.find(([, selector]) => selector.trim().endsWith(' .sx-fab-into__k'));
  const stencil = rules(industry).find(([, group]) => group.split(',').some(s => s.trim().endsWith(into)));
  assert.ok(label && stencil && weight(into) > weight(label[1]), 'Goes into: beat the station tab label');
  assert.match(stencil[2], /font-family:\s*var\(--dp-face-stencil,[^;]+\)\s*!important;/);
  assert.match(stencil[2], /color:\s*#e9e2cf\s*!important;/);
  checkStencil(stencil[2], 'Goes into');
});
