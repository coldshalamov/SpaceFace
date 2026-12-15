// The Mission Log's abandon confirmation must not lie about a Counterweight watch.
//
// The screen's generic abandon copy says "you will lose all progress" and "no payout will be
// issued". That is true for an ordinary contract, but the sim's own abandon path
// (src/systems/missions.js `abandonMission`) settles an unsettled Counterweight watch at once: the
// yard pays for the crates the pad already logged and the rest of the watch is dropped (SF-143). If
// the confirmation kept the generic pair, the player would be told their logged work pays nothing
// and then receive credits — the copy and the settlement would disagree.
//
// This drives the real click path: mount the Mission Log, click its Abandon word, read the
// confirmation dialog the player actually sees, and press its key to prove the intent is emitted.
// The assertions check the meaning (a synonym of the settlement still passes) and the real
// collateral figure from missionConsequenceSummary (a missing collateral line fails).
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { formatCredits } from '../src/core/numberFormat.js';
import { missionConsequenceSummary } from '../src/ui/missionPreflight.js';
import { ensurePadWalkDocument } from '../scripts/lib/pq16400-gamepad-screens.mjs';
import { missionLogScreen } from '../src/ui/screens/missionLog.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function fixture(active) {
  const state = createGameState(4242);
  state.mode = 'docked';
  state.onboarding = { active: false, finished: true };
  state.settings.gameplay.tutorialHints = false;
  state.ui = state.ui || {};
  state.ui.screenStack = ['missionLog'];
  state.missions.active = active;
  const bus = createBus();
  const abandoned = [];
  bus.on('ui:abandonMission', (payload) => abandoned.push(payload));
  return { state, bus, abandoned };
}

function mountLog(state, bus) {
  ensurePadWalkDocument();
  const root = document.createElement('div');
  document.body.appendChild(root);
  const ctx = {
    state,
    bus,
    screenManager: { pushScreen() {}, popScreen() {}, top() { return 'missionLog'; } },
    registry: { get: () => null },
  };
  missionLogScreen.mount(root, ctx);
  return { root, ctx };
}

function cleanup(root) {
  if (typeof missionLogScreen.unmount === 'function') missionLogScreen.unmount();
  else if (typeof missionLogScreen.onHide === 'function') missionLogScreen.onHide();
  root.remove();
}

function clickAbandon(root, missionId) {
  const buttons = Array.from(root.querySelectorAll('[data-act="abandon"]'))
    .filter((btn) => btn.getAttribute('data-mid') === String(missionId));
  assert.ok(buttons.length > 0, `the focused mission card for ${missionId} offers its Abandon word`);
  buttons[0].click();
}

function readConfirm() {
  const title = document.querySelector('#sf-confirm-title');
  const body = document.querySelector('#sf-confirm-body');
  assert.ok(title && body, 'the real confirm dialog opened');
  return { title: title.textContent, body: body.textContent };
}

function confirmDialogKey() {
  const ok = document.querySelector('#sf-confirm-root .sf-confirm__ok, .sf-confirm__ok');
  assert.ok(ok, 'the confirm dialog has its OK key');
  return ok;
}

test('an unsettled Counterweight watch confirms the yard settlement, never a forfeit, through the click path', async () => {
  const watch = {
    id: 'cw', status: 'active', type: 'counterweight_watch', title: 'Counterweight Watch',
    counterweight: { settled: false },
  };
  const { state, bus, abandoned } = fixture([watch]);
  const { root } = mountLog(state, bus);
  try {
    clickAbandon(root, 'cw');
    const { title, body } = readConfirm();
    assert.equal(title, 'Abandon Counterweight Watch?');
    // Meaning, not wording: a settled watch pays for logged crates and drops the rest.
    assert.match(body, /(paid|pays?|pays out|settle|settles|settlement)/i,
      `a Counterweight watch must promise the yard's settlement: ${body}`);
    assert.match(body, /(crate|logged|delivered|manifest)/i,
      `the settlement must name the logged crates that are paid: ${body}`);
    assert.match(body, /(rest|remainder|remaining)/i,
      `the settlement must say what happens to the rest of the watch: ${body}`);
    assert.doesNotMatch(body, /no payout|not (?:be )?paid|nothing (?:is |will be )?paid|lose all progress|will lose/i,
      `a reversed settlement (forfeit/no payout) must fail: ${body}`);
    confirmDialogKey().click();
    await sleep(220);
    assert.deepEqual(abandoned, [{ missionId: 'cw' }],
      'confirming the real dialog emits the abandon intent the sim settles');
  } finally {
    cleanup(root);
  }
});

test('an ordinary contract keeps the forfeit copy and names the real collateral through the click path', async () => {
  const contract = {
    id: 'c1', status: 'active', type: 'cargo_delivery', title: 'Ore Run',
    collateral_cr: 120, params: {},
  };
  const { state, bus, abandoned } = fixture([contract]);
  const collateral = missionConsequenceSummary(contract, state).collateral;
  assert.equal(collateral, 120, 'the consequence summary carries the real stake');
  const { root } = mountLog(state, bus);
  try {
    clickAbandon(root, 'c1');
    const { title, body } = readConfirm();
    assert.equal(title, 'Abandon Ore Run?');
    assert.match(body, /(lose all progress|forfeit|no payout)/i,
      `an ordinary contract keeps its forfeit warning: ${body}`);
    assert.ok(body.includes(formatCredits(collateral)),
      `the forfeit line must carry the real collateral (${formatCredits(collateral)}): ${body}`);
    assert.match(body, /(stake|collateral|deposit)/i,
      `the collateral figure must be named as the stake, not left bare: ${body}`);
    confirmDialogKey().click();
    await sleep(220);
    assert.deepEqual(abandoned, [{ missionId: 'c1' }],
      'confirming the real dialog emits the abandon intent that forfeits the stake');
  } finally {
    cleanup(root);
  }
});

test('cancelling the real dialog keeps the contract and emits no abandon intent', async () => {
  const contract = { id: 'c2', status: 'active', type: 'cargo_delivery', title: 'Ore Run', params: {} };
  const { state, bus, abandoned } = fixture([contract]);
  const { root } = mountLog(state, bus);
  try {
    clickAbandon(root, 'c2');
    const { body } = readConfirm();
    assert.match(body, /no payout/i, 'the dialog is open for the focused contract');
    const cancel = document.querySelector('#sf-confirm-root .sf-confirm__cancel, .sf-confirm__cancel');
    assert.ok(cancel, 'the confirm dialog has its cancel key');
    cancel.click();
    await sleep(220);
    assert.deepEqual(abandoned, [], 'cancelling never emits ui:abandonMission');
  } finally {
    cleanup(root);
  }
});
