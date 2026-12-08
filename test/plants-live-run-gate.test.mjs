// One shared Swarm run gate for plants: story, coin and bark content never fires over a won run.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { liveSwarmRunInProgress } from '../src/core/runState.js';
import { broodShortcutPlant } from '../src/systems/plants/broodShortcutPlant.js';
import { dingPlant, PLANTS_DING_EVENT } from '../src/systems/plants/dingPlant.js';
import { nightlyGhostPlant } from '../src/systems/plants/nightlyGhostPlant.js';

const PHASES = ['inactive', 'ended', 'victory', 'wave_intro', 'active', 'break'];
const DEAD = new Set(['inactive', 'ended', 'victory']);

test('liveSwarmRunInProgress answers only a survival swarm run that is not inactive, ended or won', () => {
  assert.equal(liveSwarmRunInProgress(null), null);
  assert.equal(liveSwarmRunInProgress({}), null);
  assert.equal(liveSwarmRunInProgress({ run: null }), null);
  for (const kind of ['survival', 'other']) {
    for (const ruleset of ['swarm', 'other']) {
      for (const phase of PHASES) {
        const run = { kind, ruleset, phase };
        const want = kind === 'survival' && ruleset === 'swarm' && !DEAD.has(phase) ? run : null;
        assert.equal(liveSwarmRunInProgress({ run }), want, `${kind}/${ruleset}/${phase}`);
      }
    }
  }
});

for (const [name, plant] of [['broodShortcut', broodShortcutPlant], ['ding', dingPlant], ['nightlyGhost', nightlyGhostPlant]]) {
  test(`${name}: a won run fires no plant content`, () => {
    const saved = plant.state;
    try {
      plant.state = { run: { kind: 'survival', ruleset: 'swarm', phase: 'victory' } };
      assert.equal(plant._liveRun(), null, 'a won run fires no plant content');
      const live = { kind: 'survival', ruleset: 'swarm', phase: 'active' };
      plant.state = { run: live };
      assert.equal(plant._liveRun(), live);
    } finally {
      plant.state = saved;
    }
  });
}

test('ding plant emits nothing for a storm warning once the run is won, and does while active', () => {
  for (const [phase, expectSchedule] of [['victory', false], ['active', true]]) {
    const bus = createBus();
    const state = { simTime: 0, tick: 0, run: { kind: 'survival', ruleset: 'swarm', arenaId: 'storm_lattice', phase } };
    const p = Object.create(dingPlant);
    p.init({ state, bus, helpers: {} });
    const seen = [];
    bus.on(PLANTS_DING_EVENT, (e) => seen.push(e));
    bus.emit('survivalArena:stormWarning', { serial: 1, atSim: 0, warningS: 4, nodes: [{ x: 0, z: 0 }, { x: 1, z: 1 }] });
    assert.equal(seen.length > 0, expectSchedule, `phase ${phase}`);
    p.destroy();
  }
});
