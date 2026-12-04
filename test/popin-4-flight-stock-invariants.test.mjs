import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { MAIN_TO_SIM_BUS_EVENTS } from '../src/core/mainToSimEventSurface.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import {
  __setStartupBudgetScaleForTests,
  flightStockReserveBudgetMs,
} from '../src/render/startupPacing.js';
import {
  authoredUpgradePriority,
  releaseClaimedFoundryFlightBoundary,
} from '../src/render/partsLibrary.js';
import { runSession } from '../src/systems/runSession.js';
import {
  SURVIVAL_ARENA_INTRO_TICKS,
  SURVIVAL_WAVE_INTRO_TICKS,
  SWARM_WAVE_STOCK_HOLD_MAX_TICKS,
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

test('flightStockReserveBudgetMs scales generously for desktop and handset hosts', () => {
  try {
    __setStartupBudgetScaleForTests(2);
    assert.equal(flightStockReserveBudgetMs(), 300000);
    assert.equal(flightStockReserveBudgetMs(400000), 400000);
    __setStartupBudgetScaleForTests(4);
    assert.equal(flightStockReserveBudgetMs(), 540000);
    __setStartupBudgetScaleForTests(6);
    assert.equal(flightStockReserveBudgetMs(), 540000);
  } finally {
    __setStartupBudgetScaleForTests(null);
  }
});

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

test('run:waveStockHold is forwarded on mainToSimEventSurface and holds wave_intro until ship stock completes', () => {
  assert.ok(MAIN_TO_SIM_BUS_EVENTS.has('run:waveStockHold'),
    'run:waveStockHold must cross the main-to-sim worker event surface');

  const { bus, state } = makeSwarmMachine();
  try {
    // Advance loadout -> arena_intro -> wave_intro (wave 1).
    tickMachine(state, 1);
    assert.equal(state.run.phase, 'arena_intro');
    tickMachine(state, SURVIVAL_ARENA_INTRO_TICKS);
    assert.equal(state.run.phase, 'wave_intro');
    assert.equal(state.run.wave, 1);

    // Arm the stock hold for wave 1 with the live retireToken.
    bus.emit('run:waveStockHold', {
      wave: 1,
      retireToken: state.run.retireToken,
      held: true,
    });
    // Even past the full intro window and an explicit announce receipt, wave 1 stays in wave_intro.
    tickMachine(state, SURVIVAL_WAVE_INTRO_TICKS + 30);
    bus.emit('run:waveIntroComplete', { wave: 1 });
    tickMachine(state, 10);
    assert.equal(state.run.phase, 'wave_intro',
      'wave must not spawn while its ship stock is still building');

    // A stale retireToken release cannot lift the hold.
    bus.emit('run:waveStockHold', {
      wave: 1,
      retireToken: state.run.retireToken + 99,
      held: false,
    });
    tickMachine(state, 5);
    assert.equal(state.run.phase, 'wave_intro', 'stale retireToken must not lift the stock hold');

    // Releasing the hold lets wave 1 start immediately on the next tick.
    bus.emit('run:waveStockHold', {
      wave: 1,
      retireToken: state.run.retireToken,
      held: false,
    });
    tickMachine(state, 1);
    assert.equal(state.run.phase, 'active',
      'releasing the stock hold starts the wave on the next tick');
  } finally {
    survivalRun.destroy();
    runSession.destroy();
  }
});

test('run:waveStockHold enforces a bounded ceiling so a wedged client cannot softlock forever', () => {
  const { bus, state } = makeSwarmMachine();
  try {
    tickMachine(state, 1 + SURVIVAL_ARENA_INTRO_TICKS);
    assert.equal(state.run.phase, 'wave_intro');
    bus.emit('run:waveStockHold', {
      wave: 1,
      retireToken: state.run.retireToken,
      held: true,
    });
    // Just before ceiling: still held.
    tickMachine(state, SWARM_WAVE_STOCK_HOLD_MAX_TICKS - 1);
    assert.equal(state.run.phase, 'wave_intro');
    // At ceiling: fails open to active.
    tickMachine(state, 1);
    assert.equal(state.run.phase, 'active');
  } finally {
    survivalRun.destroy();
    runSession.destroy();
  }
});

test('LOAD-1: a first launch holds stock behind the opening picture; Again starts it at once', () => {
  // The player's hull is the opening picture's one required body. A first launch used to hand
  // its admission to a lane already carrying 41 stock bodies; the stock build waits (bounded)
  // for the opening pending set to clear, so the same work is ordered behind the first picture
  // instead of in front of it. Again has no opening wait: its recook call passes no gate.
  assert.match(RENDERER_SOURCE, /async _buildRunFlightReserve\(isStale, flushLane, \{ waitForOpening = false \} = \{\}\)/);
  assert.match(RENDERER_SOURCE, /const pending = authoredCriticalVisualReadiness\(state\)\?\.openingPending \|\| \[\];/);
  assert.match(RENDERER_SOURCE, /performance\.now\(\) - gateStart < 3000/);
  assert.match(RENDERER_SOURCE, /waitForOpening: true/);
  assert.doesNotMatch(RENDERER_SOURCE, /_buildRunFlightReserve\(recookStale,[^)]*waitForOpening/,
    'Again starts stock immediately: no opening gate on the recook path');
});

test('Again, paused between-round screens, and ambient budget priority are wired structurally', () => {
  // Fresh non-recook loading resets openingCohort so Again is never rejected as late-opening-root.
  assert.match(RENDERER_SOURCE, /this\._resetOpeningAdmissionCohort\?\.\(\)/);
  // Flight stock preparation is explicitly admitted even if openingCohort is frozen or liveSectorGpuAdmission is off.
  assert.match(PARTS_SOURCE, /foundryFlightReserve: isFoundryReserve/);
  assert.match(RENDERER_SOURCE, /admissionOptions\.foundryFlightReserve === true/);
  assert.match(RENDERER_SOURCE, /options\.foundryFlightReserve !== true/);
  // run_ended preserves proven idle stock for Again; menu/context-loss still clear it.
  assert.match(RENDERER_SOURCE, /if \(reason !== 'run_ended'\) clearFoundryFlightBoundaries/);
  // Unparkable dead meshes release their claimed stock seat immediately before paced disposal.
  assert.match(RENDERER_SOURCE, /if \(recipeKey\) releaseClaimedFoundryFlightBoundary\(mesh\)/);
  // First-launch loading still builds direct roots; the same-sector Again recook may claim stock because it returns before exact.capture.
  assert.match(RENDERER_SOURCE, /const sameSectorRecook = state\?\.render\?\.sessionLiveSectorCookedId != null/);
  assert.match(RENDERER_SOURCE, /if \(state\?\.mode === 'loading' && !sameSectorRecook && !isAdventureEntryTraffic\(entity, state\)\) return false;/);
  // Between-round warm runs in paused screens (Armory, Pilot Cards, Refit) and does not abort same-wave ships on geology drift.
  assert.match(RENDERER_SOURCE, /const activeMode = state\.mode === 'flight' \|\| state\.mode === 'paused'/);
  assert.match(RENDERER_SOURCE, /previous\.pending && previous\.shipSignature === shipSignature/);
  // Ambient tasks yield the frame task budget while next-round ship stock is building.
  assert.match(RENDERER_SOURCE, /if \(this\._activityFrame != null && this\._foundryShipStockBuilding\(\)\) return;/);
  assert.match(RENDERER_SOURCE, /const stockBuildPriority = owner\._foundryShipStockBuilding\?\.\(\) === true;/);
  // Pilot cards kick next-wave reserve on show.
  assert.match(PILOT_CARDS_SOURCE, /prepareFoundryNextWave\?\.\(\)/);
  // Probe records live.foundryFlightReserve and reserve build phases/counts.
  assert.match(PROBE_SOURCE, /live\.foundryFlightReserve/);
  assert.match(PROBE_SOURCE, /foundryFlightReserve/);
});

test('waitForCrucibleLaunchWarm uses the generous flightStockReserveBudgetMs ceiling', async () => {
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
    assert.ok(delays.length > 0 && delays[0] >= 300000,
      `expected generous stock reserve wait budget (>= 300000 ms), got ${delays[0]}`);
    finish();
    assert.equal(await p, true);
  } finally {
    globalThis.setTimeout = originalSetTimeout;
  }
});
