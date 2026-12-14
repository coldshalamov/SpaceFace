import test from 'node:test';
import assert from 'node:assert/strict';
import { workerIntentLane } from './helpers/workerIntentLane.mjs';
import { promptDeckDocument } from './helpers/prompt-deck.mjs';
import { MAIN_TO_SIM_BUS_EVENTS, KNOWN_UNFORWARDED_BUS_EVENTS } from '../src/core/mainToSimEventSurface.js';
import { WARRANT_HUNTERS, WARRANT_WAVE_ARRIVAL_DELAY_S } from '../src/data/warrantHunters.js';
import { normalizeMemory } from '../src/systems/warrantHunterWaves.js';
import { createPromptDeck } from '../src/ui/promptDeck.js';
import { warrantOfferPrompt } from '../src/ui/warrantOfferPrompt.js';

test('PAY on Writ’s hail charges the bounty in the worker and returns the paid receipt', async t => {
  assert.ok(MAIN_TO_SIM_BUS_EVENTS.has('warrant:acceptPayment'));
  assert.equal(KNOWN_UNFORWARDED_BUS_EVENTS.has('warrant:acceptPayment'), false);
  const { page, worker, flush } = await workerIntentLane(t);
  const { state, bus, registry, runtime } = worker;
  state.mode = page.state.mode = 'flight';
  state.world.currentSectorId = 'sector_helios_prime';
  state.playerId = runtime.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 },
    hull: 200, hullMax: 200, radius: 8 }).id;
  Object.assign(state.player, { heat: 0.5, bounty: 1200, credits: 5000 });
  const writ = 'wh_ines_garrow';
  const hunters = Object.fromEntries(WARRANT_HUNTERS.map(({ id }) =>
    [id, id === writ ? {} : { recoverUntilT: 1e9 }]));
  state.lawSecurity.warrantHunters = normalizeMemory({ hunters });
  const waves = registry.get('lawSecurity')._warrantWaves;
  const deck = createPromptDeck({ ...page, document: promptDeckDocument(1280, 720) });
  const prompt = Object.create(warrantOfferPrompt);
  prompt.init(page);
  t.after(() => { prompt.destroy(); deck.destroy(); });
  const paid = [];
  page.bus.on('warrant:hunterPaid', p => paid.push(p));

  for (let i = 0; i < 4 && !waves._view().pending; i++) {
    bus.emit('jump:arrive', { sectorId: state.world.currentSectorId, fromSectorId: 'sector_ceres_belt',
      interdicted: false, ambushCount: 0, toPos: { x: 0, z: 0 }, playerId: state.playerId });
  }
  state.simTime += WARRANT_WAVE_ARRIVAL_DELAY_S + 1;
  waves.update(1 / 60, state);
  const boss = [...waves._view().live.values()].find(entry => entry.role === 'boss');
  assert.ok(boss, 'a wanted arrival spawns the hunter');
  boss.entity.pos = { x: 400, z: 0 };
  waves.update(1 / 60, state);
  await flush();
  assert.equal(page.state.ui.warrantOfferPrompt?.hunterId, writ);
  assert.ok(deck.choose('warrant-offer', 'accept'));
  await flush();
  assert.equal(state.player.credits, 3800);
  assert.equal(state.player.bounty, 0);
  assert.deepEqual(paid.map(p => [p.hunterId, p.amountCr]), [[writ, 1200]]);
  assert.equal(deck.hasDecision('warrant-offer'), false);
});
