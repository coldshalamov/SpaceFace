import test from 'node:test';
import assert from 'node:assert/strict';
import { workerIntentLane } from './helpers/workerIntentLane.mjs';
import { promptDeckDocument } from './helpers/prompt-deck.mjs';
import { enableHtmlMarkup } from './helpers/fake-dom-markup.mjs';
import { createDockIntent } from '../src/core/dockIntent.js';
import { MAIN_TO_SIM_BUS_EVENTS } from '../src/core/mainToSimEventSurface.js';
import { wantedTierFor, WANTED_TIER } from '../src/systems/heat.js';
import { confirmGamepadAccept, isConfirmOpen } from '../src/ui/confirm.js';
import { commitDockedUiState } from '../src/ui/dockStateCommit.js';
import { impoundPayPrompt } from '../src/ui/impoundPayPrompt.js';
import { createPromptDeck } from '../src/ui/promptDeck.js';

test('the docked sponsor offers the posted warrant, refuses a short purse and settles PAY once', async t => {
  assert.ok(MAIN_TO_SIM_BUS_EVENTS.has('law:sponsorPay'));
  const { page, worker, flush } = await workerIntentLane(t);
  const { state, runtime, registry } = worker;
  state.mode = page.state.mode = 'flight';
  state.world.currentSectorId = 'sector_helios_prime';
  state.playerId = runtime.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 },
    hull: 200, hullMax: 200, radius: 8 }).id;
  runtime.spawn({ type: 'station', factionId: 'faction_scn', team: 1, pos: { x: 40, z: 0 },
    data: { stationId: 'station_helios', name: 'Helios' } });
  state.player.heat = 0.3;
  state.player.credits = 10;
  registry.get('lawSecurity')._syncWantedWarrant(state);
  const warrant = state.lawSecurity.wantedWarrant;
  const { stationId, feeCr, name } = warrant.sponsor;
  const quotedFee = feeCr.toLocaleString('en-US');
  await flush();

  const previous = globalThis.document;
  const doc = globalThis.document = enableHtmlMarkup(promptDeckDocument(1280, 720));
  const deck = createPromptDeck({ ...page, document: doc });
  const prompt = Object.create(impoundPayPrompt);
  prompt.init(page);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => {
    prompt.destroy();
    deck.destroy();
    t.mock.timers.tick(200);
    globalThis.document = previous;
  });
  const toasts = [], settled = [], payments = [];
  page.bus.on('toast', p => toasts.push(p.text));
  page.bus.on('law:sponsorSettled', p => settled.push(p));
  worker.bus.on('law:sponsorPay', p => payments.push(p.contractId));
  page.bus.on('dock:docked', p => commitDockedUiState(page.state, p, page.bus));
  page.bus.emit('dock:docked', createDockIntent(page.state, { stationId }));
  await flush();
  assert.equal(state.ui.dockedStationId, stationId);
  assert.equal(state.ui.docked, true);
  deck.tick();
  assert.ok(deck.hasDecision('law-sponsor'));
  assert.equal(doc.getElementById('sf-confirm-title').textContent, `SETTLE WARRANT ${quotedFee} CR`);
  assert.equal(doc.getElementById('sf-confirm-body').textContent, `${name} LAW DESK`);
  const dialog = doc.getElementById('sf-confirm-root');
  assert.equal(dialog.querySelector('.sf-confirm__cancel').textContent, 'NOT NOW');
  const pay = dialog.querySelector('.sf-confirm__ok');
  assert.equal(pay.textContent, `PAY ${quotedFee} CR`);
  pay.click();
  t.mock.timers.tick(200); // dialog fade
  await Promise.resolve();
  await flush();
  assert.equal(state.player.credits, 10);
  assert.equal(state.lawSecurity.wantedWarrant, warrant);
  assert.ok(toasts.includes(`SHORT — the sponsor wants ${quotedFee} cr`));
  assert.ok(deck.hasDecision('law-sponsor') && isConfirmOpen(), 'the offer remains answerable');

  state.player.credits = 20000;
  assert.ok(confirmGamepadAccept());
  t.mock.timers.tick(200);
  await Promise.resolve();
  await flush();
  assert.deepEqual(payments, [warrant.contractId, warrant.contractId]);
  assert.deepEqual(settled.map(p => p.contractId), [warrant.contractId]);
  assert.equal(state.player.credits, 20000 - feeCr);
  assert.equal(state.lawSecurity.wantedWarrant, null);
  assert.equal(wantedTierFor(state.player.heat), WANTED_TIER.SCAN);
  assert.equal(deck.hasDecision('law-sponsor'), false);
  assert.equal(isConfirmOpen(), false);
});
