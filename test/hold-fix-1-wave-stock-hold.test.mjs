import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { render } from '../src/render/renderer.js';
import { runSession } from '../src/systems/runSession.js';
import {
  SURVIVAL_ARENA_INTRO_TICKS,
  SURVIVAL_WAVE_INTRO_TICKS,
  survivalRun,
} from '../src/systems/survivalRun.js';
import { getLoadSession } from '../src/render/loadSession.js';

const DT = 1 / 60;

function makeSwarmMachine() {
  const bus = createBus();
  const state = createGameState();
  state.mode = 'flight';
  runSession.init({ state, bus });
  survivalRun.init({ state, bus });
  bus.emit('run:beginRequested', {
    kind: 'survival',
    ruleset: SWARM_RULESET,
    seed: 12345,
    arenaId: 'helios_core',
  });
  bus.emit('run:loadoutReady', {});
  return { bus, state };
}

function tickMachine(state, count = 1) {
  for (let i = 0; i < count; i++) {
    state.tick += 1;
    state.simTime += DT;
    survivalRun.update(DT);
  }
}

/** Drive the real phase machine to the shop-free intro of `target` (2 or later). */
function advanceToWaveIntro(state, bus, target) {
  tickMachine(state, 1);
  tickMachine(state, SURVIVAL_ARENA_INTRO_TICKS);
  let guard = 0;
  while (!(state.run.phase === 'wave_intro' && state.run.wave === target) && guard++ < 2000) {
    if (state.run.phase === 'wave_intro') {
      tickMachine(state, SURVIVAL_WAVE_INTRO_TICKS + 5);
    } else if (state.run.phase === 'active') {
      bus.emit('run:waveCleared', { wave: state.run.wave });
      tickMachine(state, 1);
    } else {
      tickMachine(state, 1);
    }
  }
  assert.equal(state.run.phase, 'wave_intro');
  assert.equal(state.run.wave, target);
}

/** The renderer members the between-round stock prep actually touches. */
function makeRenderOwner(state, bus) {
  return {
    state,
    bus,
    renderer: {},
    scene: new THREE.Scene(),
    _meshes: new Map(),
    _setFoundryWaveStockHold: render._setFoundryWaveStockHold,
    _beginFoundryWaveStockHold: render._beginFoundryWaveStockHold,
    _endFoundryWaveStockHold: render._endFoundryWaveStockHold,
    _startFoundryWaveStockHoldDeadline: render._startFoundryWaveStockHoldDeadline,
    _expireFoundryWaveStockHold: render._expireFoundryWaveStockHold,
    _nextFoundryWaveStockHoldOwner: render._nextFoundryWaveStockHoldOwner,
    _releaseAllFoundryWaveStockHolds: render._releaseAllFoundryWaveStockHolds,
    _releaseFoundryWaveStockHoldOwner: render._releaseFoundryWaveStockHoldOwner,
    _foundryShipStockBuilding: render._foundryShipStockBuilding,
    _prepareFlightStockReserve: render._prepareFlightStockReserve,
    _warmFoundryNextWave: render._warmFoundryNextWave,
    _foundryBetweenRoundStockBudgetMs: () => 60000,
  };
}

function wavePlan(wave, scheduledCount) {
  return {
    mode: SWARM_RULESET,
    ok: true,
    swarm: { wave, concurrent: 4, spawnCap: 12, killTarget: 8, roster: [] },
    schedule: [{ enemyId: 'wasp_swarmer', count: scheduledCount, atTick: 0 }],
  };
}

async function settle() {
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

test('F4: a late hold for an older round never downgrades the round the run is waiting on', () => {
  const { bus, state } = makeSwarmMachine();
  const holds = [];
  bus.on('run:waveStockHold', (payload) => holds.push(payload));
  try {
    advanceToWaveIntro(state, bus, 2);
    assert.equal(state.run.phase, 'wave_intro');
    const token = state.run.retireToken;

    bus.emit('run:waveStockHold', { wave: 2, retireToken: token, held: true, holdOwner: 1 });
    tickMachine(state, SURVIVAL_WAVE_INTRO_TICKS + 5);
    assert.equal(state.run.phase, 'wave_intro');
    // A queued plan from the round already cleared arrives late: it must not take the wait.
    bus.emit('run:waveStockHold', { wave: 1, retireToken: token, held: true, holdOwner: 2 });
    assert.equal(survivalRun._waveStockHold.wave, 2);
    assert.deepEqual([...survivalRun._waveStockHold.owners], [1]);
    tickMachine(state, 5);
    assert.equal(state.run.phase, 'wave_intro', 'the live round keeps waiting on its own stock');

    bus.emit('run:waveStockHold', { wave: 2, retireToken: token, held: false, holdOwner: 1 });
    tickMachine(state, 1);
    assert.equal(state.run.phase, 'active', 'releasing the live round starts it');

    // After the round starts, an old arm is inert rather than seeding a ghost hold.
    bus.emit('run:waveStockHold', { wave: 1, retireToken: token, held: true, holdOwner: 3 });
    assert.equal(survivalRun._waveStockHold, null);
    assert.equal(holds.filter((entry) => entry.held === true && entry.wave === 2).length, 1);
  } finally {
    survivalRun.destroy();
    runSession.destroy();
  }
});

test('F2: replacing a pending same-wave prep hands the hold to the new prep, and only owners release shares', async () => {
  const { bus, state } = makeSwarmMachine();
  const owner = makeRenderOwner(state, bus);
  const releases = [];
  const prepEvents = [];
  owner._warmFoundryNextWave = render._warmFoundryNextWave;
  owner._prepareFlightStockReserve = async (rows, active, wave, canFinish, targetDepth, stockHold) => {
    const hold = owner._beginFoundryWaveStockHold(wave, state.run.retireToken, stockHold);
    prepEvents.push({ wave, owner: stockHold?.owner ?? null });
    await new Promise((resolve) => releases.push(resolve));
    owner._endFoundryWaveStockHold(hold);
    return { missing: 0 };
  };
  try {
    advanceToWaveIntro(state, bus, 2);
    assert.equal(state.run.phase, 'wave_intro');

    owner._warmFoundryNextWave(wavePlan(2, 1));
    owner._warmFoundryNextWave(wavePlan(2, 2));
    assert.equal(prepEvents.length, 2, 'the changed ship signature starts a replacement prep');
    assert.notEqual(prepEvents[0].owner, prepEvents[1].owner, 'each prep owns its own hold share');
    assert.equal(survivalRun._waveStockHold.wave, 2);
    assert.deepEqual([...survivalRun._waveStockHold.owners], [prepEvents[1].owner],
      'the replacement takes over the old prep\'s share instead of leaving a zombie wait');
    tickMachine(state, SURVIVAL_WAVE_INTRO_TICKS + 5);
    assert.equal(state.run.phase, 'wave_intro');

    // The superseded prep finishing first must not release the replacement prep's hold.
    releases[0]();
    await settle();
    assert.deepEqual([...survivalRun._waveStockHold.owners], [prepEvents[1].owner]);
    tickMachine(state, 5);
    assert.equal(state.run.phase, 'wave_intro', 'the round still waits for the replacement prep');

    releases[1]();
    await settle();
    assert.equal(survivalRun._waveStockHold, null);
    assert.equal(owner._foundryShipStockBuilding(), false);
    tickMachine(state, 1);
    assert.equal(state.run.phase, 'active');
  } finally {
    for (const release of releases) release();
    owner._releaseAllFoundryWaveStockHolds();
    survivalRun.destroy();
    runSession.destroy();
  }
});

test('F2: the between-round prep arms and releases the exact owner token the wave work minted', async () => {
  const { bus, state } = makeSwarmMachine();
  const owner = makeRenderOwner(state, bus);
  const holds = [];
  bus.on('run:waveStockHold', (payload) => holds.push(payload));
  owner.vf = { build() { return null; } };
  try {
    tickMachine(state, 1 + SURVIVAL_ARENA_INTRO_TICKS);
    assert.equal(state.run.phase, 'wave_intro');
    const rows = [{
      key: 1000000002, capacity: 1, warmCount: 1,
      exemplar: { type: 'ship', data: {} },
    }];
    const result = await owner._prepareFlightStockReserve(rows, () => true, 1, null, null, { owner: 77 });
    assert.equal(result.shipMissing, 1);
    assert.deepEqual(holds.map((entry) => [entry.held, entry.holdOwner]), [[true, 77], [false, 77]]);
    assert.equal(owner._foundryShipStockBuilding(), false);
  } finally {
    owner._releaseAllFoundryWaveStockHolds();
    survivalRun.destroy();
    runSession.destroy();
  }
});

test('F3: a wedged between-round admission releases the hold on its wall deadline and resumes the residency poll', async () => {
  const { bus, state } = makeSwarmMachine();
  const owner = makeRenderOwner(state, bus);
  const holds = [];
  bus.on('run:waveStockHold', (payload) => holds.push(payload));
  let rejectRequest = null;
  owner._foundryBetweenRoundStockBudgetMs = () => 25;
  owner.vf = {
    build() {
      const boundary = new THREE.Group();
      boundary.userData.requestAuthoredUpgrade = () => new Promise((_, reject) => {
        rejectRequest = reject;
      });
      return boundary;
    },
  };
  try {
    tickMachine(state, 1 + SURVIVAL_ARENA_INTRO_TICKS);
    assert.equal(state.run.phase, 'wave_intro');
    const rows = [{
      key: 1000000002, capacity: 1, warmCount: 1,
      exemplar: { type: 'ship', data: {} },
    }];
    const prep = owner._prepareFlightStockReserve(rows, () => true, 1, null, null, { owner: 91 });
    assert.equal(owner._foundryShipStockBuilding(), true);
    assert.equal(holds.at(-1).held, true);

    for (let i = 0; i < 200 && holds.at(-1).held === true; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(holds.at(-1).held, false, 'the wall deadline releases the wedged hold');
    assert.equal(holds.at(-1).holdOwner, 91);
    assert.equal(owner._foundryShipStockBuilding(), false,
      'the residency poll and ambient work stop being suppressed once the hold expires');
    assert.equal(state.render.foundryWaveStockHoldTimeouts, 1);
    assert.ok(getLoadSession(state.render).census.cookLedger.some((row) => row.step === 'live.foundryFlightReserve'
      && row.outcome === 'hold-timeout' && row.wave === 1),
    'the timeout leaves a cook-ledger diagnostic');

    rejectRequest(new Error('wedged admission'));
    await prep;
  } finally {
    owner._releaseAllFoundryWaveStockHolds();
    survivalRun.destroy();
    runSession.destroy();
  }
});
