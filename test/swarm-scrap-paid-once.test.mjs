// META-01: every way a Swarm run can end pays its Scrap once, whatever happens to the saved copy.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CRUCIBLE_RESUME_STORAGE_KEY, loadCrucibleMeta, saveCrucibleMeta, swarmResumeFor, useCrucibleMetaStorage,
} from '../src/systems/survivalRecords.js';
import { survivalResults } from '../src/systems/survivalResults.js';
import { benchStop } from './helpers/bench-stop.mjs';

/** A run standing at the break after `wave`, with a pilot profile kept in memory. */
function atBreak(t, wave = 10) {
  const bag = new Map();
  const storage = {
    getItem: (k) => bag.get(k) ?? null, setItem: (k, v) => { bag.set(k, String(v)); }, removeItem: (k) => { bag.delete(k); },
  };
  useCrucibleMetaStorage(storage);
  t.after(() => useCrucibleMetaStorage(null));
  const h = benchStop(t, wave);
  survivalResults.init({ state: h.state, bus: h.bus, helpers: {} });
  t.after(() => survivalResults.destroy());
  const { state, bus, tick } = h;
  return {
    ...h,
    bag,
    slot: () => bag.get(CRUCIBLE_RESUME_STORAGE_KEY),
    profile: () => loadCrucibleMeta(storage),
    kept: () => loadCrucibleMeta(storage).scrap.earned,
    history: () => loadCrucibleMeta(storage).history.length,
    offered: () => swarmResumeFor(loadCrucibleMeta(storage)),
    earn: (credits) => bus.emit('run:awardRequested', { credits, reason: 'kill' }),
    nextRound() {
      bus.emit('run:refitCloseRequested', {});
      for (let i = 0; i < 5 && state.run.phase === 'refit'; i += 1) tick();
    },
    end(outcome, reason) {
      for (let i = 0; i < 2; i += 1) bus.emit('run:endRequested', { outcome, reason });
      tick();
    },
    begin(resume) {
      state.mode = 'loading';
      bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: resume.seed,
        arenaId: resume.arenaId, startWave: resume.wave, resume });
      bus.emit('run:loadoutReady', {});
      bus.emit('run:openingPrepareRequested', {});
      state.mode = 'flight';
      for (let i = 0; i < 5; i += 1) tick();
    },
  };
}

test('a death pays once, and its saved copy cannot be flown and paid again', (t) => {
  const h = atBreak(t);
  const slot = h.slot();
  const resume = h.offered();
  const { scrapEarned } = h.state.run.telemetry;
  assert.ok(resume && scrapEarned > 0);
  h.nextRound();
  h.earn(70);
  h.end('defeat', 'player_death');
  assert.equal(h.kept(), scrapEarned + 70);
  assert.equal(h.offered(), null);

  // The computer stopped between the payment and the clearing of the saved run.
  h.bag.set(CRUCIBLE_RESUME_STORAGE_KEY, slot);
  assert.equal(h.offered(), null, 'a run that has been paid is over');
  h.begin(resume);
  h.earn(30);
  h.end('defeat', 'player_death');
  assert.equal(h.kept(), scrapEarned + 70, 'nothing is paid twice');
  assert.equal(h.history(), 1, 'and it is one run in the history');
});

test('leaving for the menu any number of times pays nothing, and the death after it pays all of it once', (t) => {
  const h = atBreak(t);
  let { scrapEarned } = h.state.run.telemetry;
  for (let i = 0; i < 2; i += 1) {
    h.bus.emit('game:exitToMenu', { source: 'exit_to_menu' });
    h.tick();
    assert.equal(h.kept(), 0);
    h.begin(h.offered());
    assert.equal(h.state.run.telemetry.scrapEarned, scrapEarned, 'the count comes back with the run');
  }
  h.nextRound();
  h.earn(40);
  scrapEarned += 40;
  h.end('defeat', 'player_death');
  assert.equal(h.kept(), scrapEarned);
});

test('a run left for the menu before runs had their own number still comes back and is paid', (t) => {
  const h = atBreak(t);
  const { scrapEarned } = h.state.run.telemetry;
  // The older build marked the run's only number as used when it was left.
  const saved = JSON.parse(h.slot());
  const { telemetry } = (saved.data ?? saved).run;
  delete telemetry.swarmPurse;
  h.bus.emit('game:exitToMenu', { source: 'exit_to_menu' });
  h.tick();
  const profile = h.profile();
  profile.scrap.settled = [`run:swarm-purse:${telemetry.swarmBankOrdinal}:0`];
  assert.equal(saveCrucibleMeta(profile), true);
  h.bag.set(CRUCIBLE_RESUME_STORAGE_KEY, JSON.stringify(saved));
  h.begin(h.offered());
  h.end('defeat', 'player_death');
  assert.equal(h.kept(), scrapEarned);
});

test('Scrap from a round that was quit half way is not kept as well as earned again', (t) => {
  const h = atBreak(t);
  h.nextRound();
  const { scrapEarned } = h.state.run.telemetry;
  h.earn(500);
  h.bus.emit('game:exitToMenu', { source: 'exit_to_menu' });
  h.tick();
  h.begin(h.offered());
  assert.equal(h.state.run.telemetry.scrapEarned, scrapEarned, 'the round is played again, so its Scrap is too');
  h.end('aborted', 'player_retired');
  assert.equal(h.kept(), scrapEarned);
});

function launchNew(h, more = {}) {
  h.state.mode = 'loading';
  h.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 71, arenaId: 'helios_core', ...more });
  h.bus.emit('run:loadoutReady', {});
  h.state.mode = 'flight';
}

for (const how of ['left for the menu', 'cut off by a closed window', 'left in a build before runs had their own number']) {
  test(`starting a new run pays the one ${how}, and the new one is paid too`, (t) => {
    const h = atBreak(t);
    const { scrapEarned } = h.state.run.telemetry;
    const saved = JSON.parse(h.slot());
    h.bus.emit('game:exitToMenu', { source: 'exit_to_menu' });
    h.tick();
    const profile = h.profile();
    const { telemetry } = saved.data.run;
    if (how.startsWith('cut off')) profile.scrap.settled = []; // nothing was told that the run stopped
    if (how.startsWith('left in')) {
      profile.scrap.settled = [`run:swarm-purse:${telemetry.swarmBankOrdinal}:0`];
      delete telemetry.swarmPurse;
    }
    assert.equal(saveCrucibleMeta(profile), true);
    h.bag.set(CRUCIBLE_RESUME_STORAGE_KEY, JSON.stringify(saved));

    const said = [];
    h.bus.on('run:started', (p) => said.push(p.replacedPaid));
    launchNew(h);
    assert.equal(h.kept(), scrapEarned);
    assert.deepEqual(said, [scrapEarned], 'and the run knows what to say about it');
    assert.equal(h.offered(), null);
    h.earn(33);
    h.end('defeat', 'player_death');
    assert.equal(h.kept(), scrapEarned + 33);
  });
}

test('a saved drill pays nothing when a new run replaces it', (t) => {
  const h = atBreak(t);
  const saved = JSON.parse(h.slot());
  saved.data.practice = true;
  h.bus.emit('game:exitToMenu', { source: 'exit_to_menu' });
  h.tick();
  h.bag.set(CRUCIBLE_RESUME_STORAGE_KEY, JSON.stringify(saved));
  let started;
  h.bus.on('run:started', (p) => { started = p; });
  launchNew(h);
  assert.equal('replacedPaid' in started, false, 'so there is nothing to say');
  assert.equal(h.kept(), 0);
  assert.equal(h.offered(), null);
});

test('walking out pays half as much again, once', (t) => {
  const h = atBreak(t);
  const { scrapEarned } = h.state.run.telemetry;
  h.bus.emit('run:extractionRequested', {});
  for (let i = 0; i < 5; i += 1) h.tick();
  const paid = Math.round(scrapEarned * 1.5);
  assert.equal(h.kept(), paid);
  h.end('victory', 'extracted');
  h.end('defeat', 'player_death');
  assert.equal(h.kept(), paid);
  assert.equal(h.offered(), null);
});

test('a win is paid, and flying on past it pays only what is earned after it', (t) => {
  const h = atBreak(t, 20);
  const { state, bus, tick } = h;
  h.nextRound();
  const { scrapEarned } = state.run.telemetry;
  if (state.run.phase === 'wave_intro') bus.emit('run:transitionRequested',
    { expectedPhase: 'wave_intro', nextPhase: 'active', reason: 'round', tick: state.tick });
  state.run.wave = 30;
  bus.emit('run:waveCleared', { wave: 30, runWave: 30, completionKind: 'cohort', starved: false, admitted: 5 });
  for (let i = 0; i < 300 && state.run.phase !== 'victory'; i += 1) tick();
  assert.equal(state.run.phase, 'victory');
  tick();
  const won = Math.round(scrapEarned * 1.5);
  assert.equal(h.kept(), won);

  bus.emit('run:swarmDeepRequested', {});
  for (let i = 0; i < 5 && state.run.phase === 'victory'; i += 1) tick();
  assert.equal(state.run.telemetry.deepContinued, true);
  assert.equal(state.run.telemetry.scrapEarned, 0);
  h.earn(200);
  assert.equal(h.kept(), won);
  h.registry.get('survivalRun').checkpointForQuit();
  bus.emit('game:exitToMenu', { source: 'exit_to_menu' });
  tick();
  const resume = h.offered();
  assert.ok(resume, 'the run past the win can be left and resumed');
  h.begin(resume);
  const deep = state.run.telemetry.scrapEarned;
  assert.ok(deep <= 200);
  h.end('defeat', 'player_death');
  assert.equal(h.kept(), won + deep);
});
