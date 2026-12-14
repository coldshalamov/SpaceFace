import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createSimulation } from '../src/core/sim.js';
import { FOUNDRY_ARENA_ID as arenaId } from '../src/data/survivalArenas.js';
import {
  applySwarmLadderResult, emptySwarmLadder, migrateSwarmLadder, swarmArcadeSeedFor,
} from '../src/data/swarmLadder.js';
import { combat } from '../src/systems/combat.js';
import { runSession } from '../src/systems/runSession.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { survivalDraft } from '../src/systems/survivalDraft.js';
import {
  CRUCIBLE_META_STORAGE_KEY, emptyCrucibleProfile, useCrucibleMetaStorage,
} from '../src/systems/survivalRecords.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { crucibleScreen, doorGoalLines } from '../src/ui/screens/crucible.js';
import { installDom } from './helpers/mini-dom.mjs';

const seed = swarmArcadeSeedFor(arenaId);

test('clearing the Anvil or winning banks at most Round 21, only once', () => {
  const anvil = applySwarmLadderResult(emptySwarmLadder(), {
    arenaId, startWave: 1, lastClearedWave: 25, deepestWave: 26,
  });
  assert.equal(anvil.ladder.arenas[arenaId].checkpoint, 2);
  assert.equal(anvil.delta.newCheckpoint.startWave, 21);
  assert.ok(anvil.ladder.arenas[arenaId].zones[2].stars > 0);

  const win = applySwarmLadderResult(anvil.ladder, {
    arenaId, startWave: 21, lastClearedWave: 30, deepestWave: 30,
  });
  assert.equal(win.ladder.arenas[arenaId].checkpoint, 2);
  assert.equal(win.delta.newCheckpoint, null);
});

test('a saved Round 31 checkpoint keeps its zone history and the door stops at Round 21', (t) => {
  const profile = emptyCrucibleProfile();
  const zones = { 3: { stars: 2, bestChain: 18 } };
  profile.ladder.arenas[arenaId] = { zones, bestWave: 36, checkpoint: 3 };
  const migrated = migrateSwarmLadder(profile.ladder).arenas[arenaId];
  assert.equal(migrated.checkpoint, 2);
  assert.deepEqual(migrated.zones, zones);
  assert.equal(doorGoalLines(profile).at(-1), 'Checkpoint banked — Round 21 is open');

  const { document, restore } = installDom();
  const screen = Object.create(crucibleScreen);
  t.after(() => {
    screen.dispose();
    restore();
    useCrucibleMetaStorage(null);
  });
  useCrucibleMetaStorage({
    getItem: key => key === CRUCIBLE_META_STORAGE_KEY ? JSON.stringify(profile) : null,
  });
  // Give the station test DOM the door's document events and word-row operations.
  document.addEventListener = (...args) => document.body.addEventListener(...args);
  document.removeEventListener = (...args) => document.body.removeEventListener(...args);
  const create = document.createElement.bind(document);
  document.createElement = tag => {
    const node = create(tag);
    node.append = (...kids) => {
      for (const kid of kids) node.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
    };
    node.prepend = kid => node.insertBefore(kid, node.firstChild);
    node.replaceChildren = (...kids) => { node.textContent = ''; node.append(...kids); };
    return node;
  };
  const root = document.createElement('div');
  document.body.appendChild(root);
  screen.mount(root, { state: createGameState(seed), bus: createBus(), registry: { get: () => null } });
  const picks = [...root.querySelectorAll('.sf-crd-zone-pick')];
  assert.deepEqual(picks.map(button => button.textContent), [
    'Round 1 — The Pack', 'The Wing — Round 11', 'The Anvil — Round 21',
  ]);
});

function makeRun(t) {
  const systems = [combat, spawnBudget, runSession, survivalRewards, survivalWave, survivalRun, survivalDraft];
  const sim = createSimulation({ seed, systems });
  t.after(() => sim.dispose());
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, hull: 200, hullMax: 200,
    radius: 14, pos: { x: 825, z: -350 }, vel: { x: 0, z: 0 } });
  sim.state.playerId = pilot.id;
  sim.state.mode = 'loading';
  return sim;
}

test('a fresh Round 31 request plays Round 30 after the opening draft instead of winning', (t) => {
  const sim = makeRun(t);
  const { state, bus } = sim;
  const phases = [];
  const planned = [];
  const materialized = [];
  bus.on('run:transitioned', p => phases.push(p.phase));
  bus.on('run:wavePlanned', p => planned.push(p.wave));
  bus.on('run:waveMaterialized', p => materialized.push(p));
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', arenaId, seed, startWave: 31 });
  bus.emit('run:loadoutReady', { source: 'crucible:launch', arenaId });
  bus.emit('run:openingPrepareRequested', { source: 'crucible:launch' });
  assert.equal(state.run.phase, 'draft');
  assert.ok(state.run.pilot.offer);
  for (let i = 0; state.run.pilot.offer && i < 31; i++) {
    bus.emit('run:pilotCardRequested', { index: 0 });
  }
  assert.equal(state.run.pilot.offer, null);
  bus.emit('run:draftPickRequested', { offerId: null });
  state.mode = 'flight';
  for (let i = 0; i < 3000 && !materialized.length && state.run.phase !== 'victory'; i++) sim.step();

  assert.ok(!phases.includes('victory'), phases.join(' → '));
  assert.equal(state.run.telemetry.startWave, 30);
  assert.deepEqual(planned, [30]);
  assert.equal(state.run.phase, 'active');
  assert.equal(state.run.wave, 30);
  assert.ok(materialized.some(p => p.wave === 30 && p.admitted > 0));
});

test('a deep continuation resumes at its saved round boundary', (t) => {
  const { state, bus } = makeRun(t);
  bus.emit('run:beginRequested', {
    kind: 'survival', ruleset: 'swarm', arenaId, seed, startWave: 32,
    resume: { wave: 32, run: { wave: 31, telemetry: { deepContinued: true } } },
  });
  assert.equal(state.run.wave, 31);
  assert.equal(state.run.telemetry.startWave, 32);
});
