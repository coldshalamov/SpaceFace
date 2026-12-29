// Death to Again is fast: the plate opens at 0.6 sim seconds, Enter and R fire Again once, a
// same-arena Again goes through the one launch route (the engine reuses the resident arena), and
// the Again veil's pre-roll is capped at 300 ms.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RESULTS_DEATH_DELAY_S } from '../src/systems/survivalResults.js';
import { AGAIN_PREROLL } from '../src/ui/loadingPresenter.js';
import { mountRunOverKeys, crucibleResultsScreen } from '../src/ui/screens/crucible.js';
import { swarmPlaySetup, swarmResumeSetup, buildSwarmAgainRequest, requestCrucibleRun, clearCrucibleSetup } from '../src/ui/crucibleLaunch.js';
import { createBus } from '../src/core/eventBus.js';
import { fakeDom, findButtons } from './helpers/fake-dom.mjs';
import { createSimulation } from '../src/core/sim.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { survivalResults } from '../src/systems/survivalResults.js';
import { resetCrucibleMetaForTests } from '../src/systems/survivalRecords.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { combat } from '../src/systems/combat.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { capitalBossEncounters } from '../src/systems/capitalBossRuntime.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { audio } from '../src/audio/audioSystem.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';

function course(t, startWave, { seed = 77, arenaId = FOUNDRY_ARENA_ID } = {}) {
  resetCrucibleMetaForTests();
  const sim = createSimulation({ seed, systems: [
    runSession, spawnBudget, combat, survivalWave, survivalRewards, survivalResults,
    survivalRun, capitalBossEncounters, swarmJuice,
  ] });
  const { state, bus } = sim;
  const mix = Object.create(audio);
  mix.init(sim);
  t.after(() => { mix.destroy(); sim.dispose(); clearCrucibleSetup(); resetCrucibleMetaForTests(); });
  state.playerId = sim.spawn({ type: 'ship', team: 0, isPlayer: true, hull: 300, hullMax: 300,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 14 }).id;
  const results = [], warnings = [], ends = [], stopped = [];
  bus.on('run:resultsReady', p => results.push(p));
  bus.on('capitalBoss:telegraph', p => warnings.push(p));
  bus.on('capitalBoss:telegraphEnd', p => ends.push(p));
  bus.on('run:ended', p => stopped.push(p));
  state.mode = 'flight';
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed, arenaId, startWave });
  bus.emit('run:loadoutReady', {});
  state.input.fire = true;
  return { sim, state, bus, results, warnings, ends, stopped };
}

test('retirement during a live Maw tell cancels it once and disarms the pit before the next launch', t => {
  const { sim, state, bus, results, warnings, ends, stopped } = course(t, 5);
  for (let i = 0; i < 600 && !warnings.length; i++) sim.step();
  assert.ok(warnings.length);
  const rt = state.audioRuntime;
  assert.equal(rt._pitPhase, 'boss');
  const token = state.run.retireToken;
  bus.emit('run:retireRequested', { token });
  bus.emit('run:retireRequested', { token });
  assert.equal(stopped.length, 1);
  assert.deepEqual(results.map(p => p.stopReason), ['player_retired']);
  assert.equal(ends.filter(p => p.castId === warnings[0].castId).length, 1);
  assert.deepEqual(Object.keys(state.capitalBossEncounters.fights), []);
  assert.equal(rt._pitPhase, 'run_over');
  assert.equal(rt._pitLost, true);
  assert.equal(rt._championFight, null);
  assert.equal(rt._pendingClear, null);
  bus.emit('game:exitToMenu');
  assert.equal(rt._pitPhase, null);
});

test('a rapid Again owns the plate once, starts a fresh run, and the next Menu returns to title', t => {
  const first = swarmPlaySetup({});
  const { sim, state, bus, results } = course(t, 1, first);
  requestCrucibleRun(bus, first, first.ruleset);
  const old = state.run.retireToken;
  const ordinal = state.run.telemetry.swarmBankOrdinal;
  for (let i = 0; i < 600 && !results.length; i++) {
    sim.step();
    const attacker = state.entityList.find(e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival');
    if (attacker && state.run.phase === 'active') {
      sim.helpers.routeCombatDamage({ attackerId: attacker.id, targetId: state.playerId, origin: { kind: 'weapon' },
        packet: scalarHitToDamagePacket({ damage: 24, damageType: 'kinetic' }) });
    }
  }
  assert.equal(results.length, 1);
  assert.equal(results[0].outcome, 'defeat');
  assert.equal(state.audioRuntime._pitLost, true);
  const doc = fakeDom(), keys = new Set(), launches = [], titles = [];
  doc.addEventListener = (name, fn) => { if (name === 'keydown') keys.add(fn); };
  doc.removeEventListener = (name, fn) => { if (name === 'keydown') keys.delete(fn); };
  const previous = globalThis.document;
  globalThis.document = doc;
  const screen = crucibleResultsScreen;
  t.after(() => {
    screen.dispose();
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  const mount = () => {
    const root = doc.createElement('div');
    root.ownerDocument = doc;
    state.ui.screenStack = ['crucibleResults'];
    screen.mount(root, sim);
    screen._runOverOpenedAt = -1e9;
    const button = action => findButtons(root).find(b => b.dataset.action === action);
    return { root, again: button('again'), menu: button('menu') };
  };
  const plate = mount();
  assert.ok(!plate.root.textContent.includes(`Banked +${results[0].bankedBounty.toLocaleString()} cr`));
  bus.on('ui:pushScreen', p => titles.push(p.id));
  bus.on('game:new', p => { launches.push(p); plate.menu.click(); });
  for (const key of keys) key({ key: 'Enter', target: plate.again, preventDefault() {} });
  plate.again.click();
  assert.equal(launches.length, 1);
  assert.deepEqual(titles, []);
  assert.equal(plate.root.hidden, true);
  assert.equal(keys.size, 0);
  const next = launches[0].crucibleSetup;
  assert.equal(next.survivalSetup.arenaId, first.arenaId);
  sim.registry.get('runSession').newGame();
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: next.survivalRuleset, ...next.survivalSetup });
  assert.notEqual(state.run.retireToken, old);
  assert.notEqual(state.run.telemetry.swarmBankOrdinal, ordinal);
  assert.equal(state.run.result, null);
  assert.deepEqual(state.run.pilot.nodes, []);
  assert.equal(sim.registry.get('survivalResults').lastResult(), null);
  assert.equal(state.audioRuntime._pitPhase, 'round');
  assert.equal(state.audioRuntime._pitLost, false);
  const credits = state.run.credits;
  bus.emit('run:awardRequested', { credits: 99, runToken: old });
  bus.emit('run:retireRequested', { token: old });
  assert.equal(state.run.credits, credits);
  assert.equal(state.run.phase, 'loadout');
  bus.emit('run:retireRequested', { token: state.run.retireToken });
  const second = mount();
  second.menu.click();
  second.again.click();
  assert.deepEqual(titles, ['mainMenu']);
  assert.equal(keys.size, 0);
  assert.equal(launches.length, 1);
  assert.equal(state.audioRuntime._pitPhase, null);
});

test('the final champion settles victory once through the normal cleanup transition', t => {
  const { sim, state, bus, results, stopped } = course(t, 30);
  for (let i = 0; i < 2400 && !results.length; i++) {
    sim.step();
    const enemy = state.entityList.find(e => e.alive && e.type === 'ship' && e.data?.runCohort === 'survival');
    if (!enemy || state.run.phase !== 'active') continue;
    sim.helpers.routeCombatDamage({ attackerId: state.playerId, targetId: enemy.id, origin: { kind: 'weapon' },
      packet: scalarHitToDamagePacket({ damage: 24, damageType: 'kinetic' }) });
  }
  assert.equal(state.run.phase, 'victory');
  assert.equal(state.run.result.outcome, 'victory');
  assert.ok(results[0].bankedBounty > 0);
  bus.emit('run:retireRequested', { token: state.run.retireToken });
  bus.emit('run:endRequested', { outcome: 'defeat' });
  assert.deepEqual(results.map(r => r.outcome), ['victory']);
  assert.equal(stopped.length, 0, 'the win stays aboard for Keep going');
  bus.emit('run:swarmDeepRequested', {});
  assert.equal(state.run.phase, 'draft');
  assert.equal(state.run.result, null);
  assert.equal(state.run.credits, 0, 'Keep going cannot spend the banked win twice');
});

test('the Run Over plate is due 0.6 sim seconds after the death', () => {
  assert.equal(RESULTS_DEATH_DELAY_S, 0.6);
});

test('the Again veil pre-roll is 300 ms at most', () => {
  assert.ok(AGAIN_PREROLL.capMs <= 300);
});

function pressKeys(keys) {
  const listeners = [];
  const doc = {
    addEventListener: (t, fn) => { if (t === 'keydown') listeners.push(fn); },
    removeEventListener: () => {},
  };
  const screenDef = {};
  let presses = 0;
  mountRunOverKeys(screenDef, doc, () => true, { owns: () => false, press: () => { presses += 1; } });
  screenDef._runOverOpenedAt = -1e9; // past the mash guard
  for (const key of keys) for (const fn of listeners) fn({ key, code: key === 'r' ? 'KeyR' : key, target: null });
  return presses;
}

test('Enter and R each fire Again once; Space never does', () => {
  assert.equal(pressKeys(['Enter']), 1);
  assert.equal(pressKeys(['r']), 1);
  assert.equal(pressKeys([' ']), 0);
});

test('Again after Resume keeps the opening gun, never the saved wave or purchased fit', t => {
  t.after(clearCrucibleSetup);
  const bus = createBus(), launches = [];
  bus.on('game:new', opts => launches.push(opts.crucibleSetup));
  const play = swarmPlaySetup({ hullId: 'ship_hornet', arenaId: FOUNDRY_ARENA_ID, gunDefId: 'wpn_pulse_laser_s' });
  const saved = swarmPlaySetup({ hullId: play.hullId, arenaId: play.arenaId, gunDefId: 'wpn_autocannon_s' });
  assert.notDeepEqual(saved.loadout, play.loadout);
  const record = { wave: 3, seed: 4242, arenaId: play.arenaId, ship: { defId: play.hullId, loadout: saved.loadout },
    run: { wave: 2, credits: 99, modifiers: [{ ...play.loadout[0], startingEquipment: true }],
      telemetry: { threats: ['thick_pack'], swarmTerms: { dare: 'no_guns' } } } };
  assert.ok(requestCrucibleRun(bus, swarmResumeSetup(record), 'swarm'));
  assert.equal(launches[0].survivalSetup.wave, 3);
  assert.deepEqual(launches[0].survivalSetup.loadout, saved.loadout);
  assert.deepEqual(launches[0].swarmResume, record);
  for (let i = 1; i <= 2; i++) {
    const retry = buildSwarmAgainRequest(i === 1 ? null : { outcome: 'defeat' });
    assert.ok(requestCrucibleRun(bus, retry.setup, retry.ruleset));
    assert.equal(launches[i].survivalSetup.wave, 1);
    assert.equal(launches[i].survivalSetup.seed, play.seed);
    assert.deepEqual(launches[i].survivalSetup.loadout, play.loadout);
    assert.equal(launches[i].zeroScrapOpening, true);
    assert.deepEqual(launches[i].swarmThreats, ['thick_pack']);
    assert.deepEqual(launches[i].swarmTerms, { dare: 'no_guns' });
    assert.ok(!launches[i].swarmResume);
  }
  assert.equal(record.wave, 3);
  assert.ok(requestCrucibleRun(bus, swarmResumeSetup({ ...record, practice: true }), 'swarm'));
  const drill = buildSwarmAgainRequest().setup;
  assert.equal(drill.practice, true);
  assert.equal(drill.seed, record.seed, 'a resumed practice course keeps its seed');
  assert.equal(drill.wave, 1);
  const weekly = { ...record, run: { wave: 2, arenaMutators: ['gravity_slalom'] } };
  assert.ok(requestCrucibleRun(bus, swarmResumeSetup(weekly), 'swarm'));
  const retry = buildSwarmAgainRequest().setup;
  assert.equal(retry.seed, record.seed);
  assert.equal(retry.weeklyMutatorId, 'gravity_slalom');
  assert.deepEqual(retry.challengeMutators, ['gravity_slalom']);
  assert.equal(launches.at(-1).challengeMutators, undefined, 'resume applies saved rules only');
  for (const signature of [
    { telemetry: { pacts: [{ mutatorId: 'one_hull', wave: 2 }] } },
    { modifiers: [{ kind: 'pact', mutatorId: 'one_hull', wave: 2 }] },
  ]) {
    const signed = { ...record, run: { wave: 2, ...signature,
      telemetry: { ...signature.telemetry, threats: ['no_rerolls'] },
      arenaMutators: ['one_hull', 'no_reroll', 'gravity_slalom'] } };
    assert.ok(requestCrucibleRun(bus, swarmResumeSetup(signed), 'swarm'));
    const next = buildSwarmAgainRequest().setup;
    assert.deepEqual(next.challengeMutators, ['gravity_slalom'], 'no mid-run pact or duplicate threat');
    assert.deepEqual(next.swarmThreats, ['no_rerolls']);
    assert.deepEqual(signed.run.arenaMutators, ['one_hull', 'no_reroll', 'gravity_slalom']);
  }
  const explicit = { ...record, run: { wave: 2, arenaMutators: ['one_hull', 'no_reroll'] } };
  assert.ok(requestCrucibleRun(bus, swarmResumeSetup(explicit), 'swarm'));
  assert.deepEqual(buildSwarmAgainRequest().setup.challengeMutators, ['one_hull', 'no_reroll']);
  assert.ok(requestCrucibleRun(bus, { ...play, wave: 11 }, 'swarm'));
  assert.equal(buildSwarmAgainRequest().setup.wave, 11, 'intentional checkpoint start remains repeatable');
});

test('a same-arena Again is one game:new through the ordinary route, same room', () => {
  const first = swarmPlaySetup({});
  assert.ok(first);
  const events = [];
  const bus = { emit: (event, payload) => events.push({ event, payload }) };
  assert.equal(requestCrucibleRun(bus, first, first.ruleset), true);
  const again = buildSwarmAgainRequest(null);
  assert.ok(again);
  assert.equal(again.setup.arenaId, first.arenaId, 'same arena, so the resident room is reused');
  events.length = 0;
  assert.equal(requestCrucibleRun(bus, again.setup, again.ruleset), true);
  assert.equal(events.filter((e) => e.event === 'game:new').length, 1);
});

test('holding Enter through defeat never reactivates the focused button after the guard expires', () => {
  const plate = {};
  const target = { tagName: 'BUTTON' };
  let calls = 0, prevented = false;
  mountRunOverKeys(plate, null, () => true, {
    owns: node => node === target, press: () => calls++,
  });
  plate._runOverOpenedAt = -1e9;
  plate._runOverKey({ key: 'Enter', repeat: true, target, preventDefault() { prevented = true; } });
  assert.ok(prevented, 'native key repeat would click the button');
  assert.equal(calls, 0);
  plate._runOverKey({ key: 'Enter', repeat: false, target });
  assert.equal(calls, 1);
});
