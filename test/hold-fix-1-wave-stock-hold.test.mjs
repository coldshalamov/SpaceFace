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

test('F2: replacing a pending same-wave prep hands the renderer-local hold to the new prep, and only owners release shares', async () => {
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
    const owners = () => [...(owner._foundryStockHolds || [])].map((hold) => hold.owner);
    assert.deepEqual(owners(), [prepEvents[1].owner],
      'the replacement takes over the share of the superseded prep; the renderer hold is renderer-local and the sim never sees it');
    assert.equal(owner._foundryShipStockBuilding(), true);
    tickMachine(state, SURVIVAL_WAVE_INTRO_TICKS + 5);
    assert.equal(state.run.phase, 'active', 'the round starts on its own intro however long the renderer prep takes');

    // The superseded prep finishing first must not release the replacement prep's hold.
    releases[0]();
    await settle();
    assert.deepEqual(owners(), [prepEvents[1].owner], 'the superseded prep releases only its own share');
    assert.equal(owner._foundryShipStockBuilding(), true);

    releases[1]();
    await settle();
    assert.deepEqual(owners(), []);
    assert.equal(owner._foundryShipStockBuilding(), false);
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
    assert.equal(owner._foundryShipStockBuilding(), false, 'the prep released the exact owner token it armed');
    assert.equal((owner._foundryStockHolds || new Set()).size, 0);
  } finally {
    owner._releaseAllFoundryWaveStockHolds();
    survivalRun.destroy();
    runSession.destroy();
  }
});

test('F3: a wedged between-round admission releases the hold on its wall deadline and resumes the residency poll', async () => {
  const { bus, state } = makeSwarmMachine();
  const owner = makeRenderOwner(state, bus);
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
    assert.equal([...owner._foundryStockHolds].some((hold) => hold.owner === 91), true);
    for (let i = 0; i < 200 && owner._foundryShipStockBuilding(); i++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal([...owner._foundryStockHolds].length, 0,
      'the wall deadline releases the wedged hold; the renderer hold is renderer-local and the sim never sees it');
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
