import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installDom } from './helpers/hud-fake-dom.mjs';
import { createRunState } from '../src/core/runState.js';
import { createBus } from '../src/core/eventBus.js';
import { swarmPlanBlock } from '../src/data/swarmMode.js';
import { swarmCourseFor } from '../src/data/swarmCourse.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { swarmJuiceHud as hud } from '../src/ui/swarmJuiceHud.js';

function boot(t, wave, arenaId) {
  const env = installDom();
  const state = { simTime: 0, settings: {}, ui: {}, mode: 'flight', tick: 0,
    run: createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242, arenaId }) };
  Object.assign(state.run, { wave, arenaId, phase: 'wave_intro' });
  const bus = createBus();
  const ctx = { bus, state, helpers: {} };
  swarmJuice.init(ctx);
  hud.init(ctx);
  t.after(() => { hud.destroy(); swarmJuice.destroy(); env.restore(); });
  const plan = () => bus.emit('run:wavePlanned',
    { wave, plan: { swarm: swarmPlanBlock(wave, undefined, undefined, arenaId) } });
  const at = time => { state.simTime = time; hud.update(0, state); };
  const words = () => [hud._dom.titleName, hud._dom.titleKicker, hud._dom.titleLine]
    .filter(node => !node.hidden).map(node => node.textContent);
  return { plan, at, words, state, bus };
}

test('a plain round title hands the fight back after 1.1 seconds', t => {
  const h = boot(t, 6, 'helios_core');
  h.bus.emit('swarm:roundSlam', { wave: 6 });
  h.at(.1);
  assert.deepEqual(h.words(), ['The Charge', 'Round 6']);
  h.at(1.19);
  assert.equal(hud._dom.title.hidden, false);
  h.at(1.21);
  assert.equal(hud._dom.title.hidden, true);
});

for (const wave of [6, 11]) test(`round ${wave} holds its own tactic for 1.4 seconds, then hands the fight back`, t => {
  const h = boot(t, wave, 'helios_core');
  h.plan();
  h.at(.1);
  const { title } = hud._dom;
  assert.equal(title.hidden, false);
  assert.equal(title.dataset.kind, 'round');
  const course = swarmCourseFor(wave, 'helios_core');
  assert.deepEqual(h.words(), [course.name, `Round ${wave}`, course.twist]);
  h.at(1.49);
  assert.equal(title.hidden, false);
  h.at(1.51);
  assert.equal(title.hidden, true);
});

for (const wave of [5, 10]) test(`boss round ${wave} is one card, the boss, for two seconds`, t => {
  const h = boot(t, wave, 'the_hive');
  h.plan();
  h.at(.1);
  const { title } = hud._dom;
  assert.equal(title.dataset.kind, 'boss');
  assert.deepEqual(h.words(), [swarmCourseFor(wave, 'the_hive').name, `Round ${wave}`,
    wave === 5 ? 'The chamber knows you are warm.' : 'Five aces. One brain between them.']);
  h.at(2.05);
  assert.equal(title.hidden, false);
  h.at(2.15);
  assert.equal(title.hidden, true);
});
