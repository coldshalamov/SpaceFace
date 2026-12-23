import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installDom } from './helpers/hud-fake-dom.mjs';
import { createRunState } from '../src/core/runState.js';
import { createBus } from '../src/core/eventBus.js';
import { swarmBossFor, swarmPlanBlock } from '../src/data/swarmMode.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { swarmChainBridge } from '../src/ui/survivalHud.js';
import { swarmJuiceHud as hud } from '../src/ui/swarmJuiceHud.js';

for (const wave of [5, 10]) test('boss beside round ' + wave, t => {
  const env = installDom();
  const arenaId = 'the_hive';
  const state = { simTime: 0, settings: {}, ui: {}, mode: 'flight',
    tick: 0, run: createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242, arenaId }) };
  Object.assign(state.run, { wave, arenaId, phase: 'wave_intro' });
  const bus = createBus();
  const ctx = { bus, state, helpers: {} };
  swarmJuice.init(ctx);
  hud.init(ctx);
  t.after(() => { hud.destroy(); swarmJuice.destroy(); env.restore(); });
  const cues = [];
  bus.on('audio:cue', p => { if (p.id === 'sfx_ui_drawer_latch') cues.push(p.gain); });
  let intro;
  bus.on('swarm:bossIntro', p => { intro = p; });
  bus.emit('run:wavePlanned', { wave, plan: { swarm: swarmPlanBlock(wave, undefined, undefined, arenaId) } });
  assert.equal(intro.bossId, swarmBossFor(wave, arenaId).id);
  // The Hive's own champion wears the Maw's hull in round five, never the Maw's billing.
  assert.equal(intro.line, wave === 5 ? 'The chamber knows you are warm.' : 'Five aces. One brain between them.');
  const at = time => { state.simTime = time; hud.update(0, state); };
  at(.1);
  const { dim, root, card, cardLine, slam } = hud._dom;
  assert.ok(card.parentNode === root);
  assert.equal(Number(dim.style.opacity), .18);
  assert.ok(card.hidden);
  at(.2);
  assert.ok(!card.hidden && !slam.hidden);
  assert.equal(cardLine.style.visibility, 'hidden');
  at(.32);
  assert.equal(cardLine.style.visibility, 'visible');
  at(1.8);
  assert.equal(Number(dim.style.opacity), 0);
  at(1.9);
  assert.ok(!card.hidden);
  at(2);
  // The two seconds are up: the plate is cut at once on a beat, or tears away over
  // SWARM_PLATE_TEAR_S (0.11 s) when no beat owns the glass.
  assert.ok(card.hidden || card.dataset?.tear === '1', 'cut, or tearing away');
  at(2.12);
  assert.ok(card.hidden);
  assert.deepEqual(cues, [.6]);
});

test('a phone reads the billing for two seconds from the moment the boss bar goes up', t => {
  const env = installDom();
  const state = { simTime: 0, settings: {}, ui: {}, mode: 'flight', tick: 0,
    run: createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242, arenaId: 'helios_core' }) };
  Object.assign(state.run, { wave: 5, arenaId: 'helios_core', phase: 'wave_intro' });
  document.documentElement.setAttribute('data-sf-mobile-flight', '1');
  const bus = createBus();
  const ctx = { bus, state, helpers: {} };
  swarmJuice.init(ctx);
  hud.init(ctx);
  t.after(() => { hud.destroy(); swarmJuice.destroy(); env.restore(); });
  bus.emit('run:wavePlanned', { wave: 5, plan: { swarm: swarmPlanBlock(5, undefined, undefined, 'helios_core') } });
  hud.update(0, state);
  assert.ok(hud._dom.card.hidden, 'the bar speaks, not the plate');
  state.simTime = 1.5;
  bus.emit('run:waveStarted', { wave: 5 });
  assert.equal(swarmChainBridge.bossMove, 'It eats. You cater.');
  assert.equal(swarmChainBridge.bossMoveUntil, 3.5);
});
