import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import {
  authoredUpgradePriority,
  releaseClaimedFoundryFlightBoundary,
} from '../src/render/partsLibrary.js';
import { runSession } from '../src/systems/runSession.js';
import {
  SURVIVAL_ARENA_INTRO_TICKS,
  SURVIVAL_WAVE_INTRO_TICKS,
  survivalRun,
} from '../src/systems/survivalRun.js';
import { waitForCrucibleLaunchWarm } from '../src/ui/screens/crucibleDraft.js';

const DT = 1 / 60;
const RENDERER_SOURCE = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
const PARTS_SOURCE = readFileSync(new URL('../src/render/partsLibrary.js', import.meta.url), 'utf8');
const PILOT_CARDS_SOURCE = readFileSync(new URL('../src/ui/pilotCards.js', import.meta.url), 'utf8');
const PROBE_SOURCE = readFileSync(new URL('../scripts/probe-owner-baseline.mjs', import.meta.url), 'utf8');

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

test('authoredUpgradePriority ranks flight-stock ships ahead of ambient and dressing in every mode', () => {
  const shipStock = {
    entity: { type: 'ship', team: 1, alive: true, data: { defId: 'ship_wasp' } },
    options: { prepareFoundryInstance: true },
  };
  const rockStock = {
    entity: { type: 'asteroid', team: 0, alive: true, data: { placeId: 'place_rock_silicate_monolith' } },
    options: { prepareFoundryInstance: true },
  };
  const ambientEnemy = {
    entity: { type: 'ship', team: 1, alive: true, data: { defId: 'ship_wasp' } },
    options: {},
  };
  const openingVisible = {
    entity: { type: 'ship', team: 1, alive: true, data: { defId: 'ship_wasp' } },
    options: { admissionVisible: true },
  };
  const player = {
    entity: { type: 'ship', isPlayer: true, team: 0, alive: true },
    options: {},
  };
  assert.equal(authoredUpgradePriority(player), 0);
  assert.equal(authoredUpgradePriority(openingVisible), 0.65);
  assert.equal(authoredUpgradePriority(shipStock), 0.75);
  assert.equal(authoredUpgradePriority(rockStock), 1.35);
  assert.ok(authoredUpgradePriority(openingVisible) < authoredUpgradePriority(shipStock),
    'the opening picture outranks hidden ship stock');
  assert.ok(authoredUpgradePriority(shipStock) < authoredUpgradePriority(rockStock),
    'ship stock outranks geology stock');
  assert.ok(authoredUpgradePriority(shipStock) < authoredUpgradePriority(ambientEnemy),
    'ship stock outranks ambient work even outside flight');
  assert.equal(releaseClaimedFoundryFlightBoundary(null), false);
  assert.equal(releaseClaimedFoundryFlightBoundary({}), false);
});

test('a Swarm round starts when its intro ends and never waits for the renderer', () => {
  const { bus, state } = makeSwarmMachine();
  try {
    tickMachine(state, 1);
    assert.equal(state.run.phase, 'arena_intro');
    tickMachine(state, SURVIVAL_ARENA_INTRO_TICKS);
    assert.equal(state.run.phase, 'wave_intro');
    assert.equal(state.run.wave, 1);
    // A stray stock-hold event (an old build's renderer) is not a listener target any more.
    bus.emit('run:waveStockHold', { wave: 1, retireToken: state.run.retireToken, held: true });
    tickMachine(state, SURVIVAL_WAVE_INTRO_TICKS);
    bus.emit('run:waveIntroComplete', { wave: 1 });
    tickMachine(state, 2);
    assert.equal(state.run.phase, 'active',
      'a stray stock-hold event can no longer hold a Swarm round; the sim never waits on render');
  } finally {
    survivalRun.destroy();
    runSession.destroy();
  }
});

test('the sim never waits on render (render-frame.stock-hold-removal)', () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
  const run = read('../src/systems/survivalRun.js');
  for (const name of ['run:waveStockHold', '_waveStockHeld', '_waveStockHold', 'SWARM_WAVE_STOCK_HOLD_MAX_TICKS']) {
    assert.equal(run.includes(name), false, `survivalRun.js must not contain ${name}: the sim never waits on render`);
  }
  assert.equal(read('../src/core/mainToSimEventSurface.js').includes('run:waveStockHold'), false,
    'the sim never waits on render: the event is not forwarded');
  assert.equal(RENDERER_SOURCE.includes("bus.emit('run:waveStockHold'"), false, 'the renderer no longer emits the hold');
  assert.equal(RENDERER_SOURCE.includes('_setFoundryWaveStockHold'), false, 'the renderer emit helper is deleted');
});

test('waitForCrucibleLaunchWarm waits on the stock itself and arms no timer', async () => {
  const originalSetTimeout = globalThis.setTimeout;
  const delays = [];
  globalThis.setTimeout = (fn, ms, ...args) => {
    delays.push(ms);
    return originalSetTimeout(fn, ms, ...args);
  };
  try {
    let finish;
    const state = {
      run: { retireToken: 11, phase: 'draft', wave: 6 },
      render: {
        admissionRunGeneration: 1,
        prepareFoundryNextWave: () => new Promise((resolve) => { finish = resolve; }),
      },
    };
    const p = waitForCrucibleLaunchWarm(state, 'draft');
    assert.equal(delays.length, 0, 'the launch warm must not arm a clock; the load stall watch owns hangs');
    finish();
    assert.equal(await p, true);
  } finally {
    globalThis.setTimeout = originalSetTimeout;
  }
});
