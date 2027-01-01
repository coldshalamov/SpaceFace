// Game Over has one load verb. It reads fresh campaign headers and opens the trusted browser.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { makeDocument } from './helpers/mini-dom.mjs';
import { selectLatestOccupiedSlot } from '../src/save/saveSlotIdentity.js';
import { gameOverScreen, afterActionModel, isIronmanDeath } from '../src/ui/screens/gameOver.js';
import { loadConfirmBody, slotConfirmSummary } from '../src/ui/screens/saveLoad.js';

const OLD = '2026-09-01T00:00:00.000Z';
const NEW = '2026-09-29T00:00:00.000Z';

// Header cards with savedAt, plus an empty slot.
function slotCards(extra = {}) {
  return {
    auto: { savedAt: NEW, playtimeS: 900, credits: 4242, sectorName: 'Helios' },
    quick: { savedAt: OLD, playtimeS: 120, credits: 10 },
    slot2: { playtimeS: 300, savedAt: '2026-09-15T00:00:00.000Z' },
    slot3: {},
    ...extra,
  };
}

function ctxWith(slots, difficulty = 'standard') {
  return {
    cards: slots,
    state: {
      settings: { gameplay: { difficulty } },
      combat: { lastPlayerDefeat: { causeId: 'wreck' } },
    },
  };
}

// ---------------------------------------------------------------------------------------
// The Done sentence — the model
// ---------------------------------------------------------------------------------------

test('PRO-14: the model exposes the newest occupied slot as a load verb', () => {
  const ctx = ctxWith(slotCards());
  const model = afterActionModel(ctx, ctx.cards);
  // The model must agree with the save system's own rule, not a second copy of it.
  assert.equal(model.latestSlot, selectLatestOccupiedSlot(ctx.cards),
    'the model resolves the latest slot through the save system rule');
  assert.equal(model.loadLatestSlot, model.latestSlot, 'the verb names that slot');
  assert.equal(model.canLoadLatest, true);
  assert.equal(model.ironman, false);
});

test('PRO-14: an empty slot is never a load target', () => {
  // slot3 exists but has no savedAt/playtimeS — occupied-ness is the save system rule, so the
  // model must not treat a listed-but-empty slot as something to load.
  const ctx = ctxWith({ auto: { savedAt: NEW, playtimeS: 5 }, empty: {} });
  const model = afterActionModel(ctx, ctx.cards);
  assert.equal(model.latestSlot, 'auto');
  assert.notEqual(model.loadLatestSlot, 'empty');
});

test('PRO-14: with no saves at all the verb is simply not offered', () => {
  const model = afterActionModel(ctxWith({}));
  assert.equal(model.canLoadLatest, false);
  assert.equal(model.loadLatestSlot, null);
  assert.equal(model.ironman, false, 'an empty drawer is not Ironman');
});

test('PRO-14: Ironman deaths do not expose the verb at all', () => {
  const ctx = ctxWith(slotCards(), 'ironman');
  assert.equal(isIronmanDeath(ctx), true);
  const model = afterActionModel(ctx, ctx.cards);
  assert.equal(model.ironman, true);
  assert.equal(model.canLoadLatest, false, 'Ironman must not offer Load latest');
  assert.equal(model.loadLatestSlot, null);
  // And it must not leak the slot it resolved, so no later code can pick it up by accident.
  assert.equal(model.latestSlot, null, 'Ironman does not even name a target slot');
});

test('PRO-14: the verb survives every non-ironman difficulty', () => {
  for (const difficulty of ['casual', 'standard', 'veteran']) {
    const model = afterActionModel(ctxWith({}, difficulty), slotCards());
    assert.equal(model.canLoadLatest, true, `${difficulty} offers the verb`);
    assert.equal(model.ironman, false);
  }
  // A missing difficulty setting must not be mistaken for ironman.
  assert.equal(isIronmanDeath({ state: {} }), false);
});
// ---------------------------------------------------------------------------------------
// The Done sentence — routed through the trusted-slot confirmation
// ---------------------------------------------------------------------------------------

test('PRO-14: the confirmation the verb shows is the save browser own sentence', () => {
  // The verb must reuse loadConfirmBody verbatim, so the death screen can never drift into
  // quieter, safer-sounding wording than the browser uses for the same destructive action.
  const slots = slotCards();
  const id = selectLatestOccupiedSlot(slots);
  const body = loadConfirmBody(id, slots[id]);
  assert.ok(body.includes(slotConfirmSummary(slots[id])), 'the summary is the real slot summary');
  assert.match(body, /Unsaved progress is lost/, 'the warning survives');
  assert.match(body, /replace your current game/i, 'the verb names what is replaced');
});

// Owner review 2026-12-07: "Load save" and "Load latest" were two verbs for one idea. The death screen now
// has ONE load verb, "Load earlier save", which opens the browser (newest save first, its own confirmation,
// Ironman gate).
test('PRO-14: the death screen has one load verb', () => {
  const src = readFileSync(new URL('../src/ui/screens/gameOver.js', import.meta.url), 'utf8');
  assert.ok(src.includes("wordItem(list, 'Load earlier save')"), 'the one load verb');
  assert.ok(!src.includes("wordItem(list, 'Load latest')") && !src.includes("wordItem(list, 'Load save')"), 'no second load verb');
  const retry = src.indexOf("wordItem(list, 'Return to dock'");
  assert.ok(retry > 0 && src.indexOf("wordItem(list, 'Load earlier save'") > retry, 'it sits after the recovery key');
});

test('Game Over reads campaign headers on open and save changes, and discards stale and hidden replies', async () => {
  const pending = [];
  const save = { listSlots: () => new Promise(resolve => pending.push(resolve)) };
  const ctx = { ...ctxWith({}), bus: createBus(), registry: { get: key => key === 'save' ? save : null } };
  const button = makeDocument().createElement('button');
  const screen = { ...gameOverScreen, _loadButton: button };
  screen.onShow(ctx);
  assert.equal(pending.length, 1);
  ctx.bus.emit('save:completed', { slot: 'quick' });
  pending[1](slotCards());
  await Promise.resolve();
  assert.match(button.title, /Helios/);
  pending[0]({});
  await Promise.resolve();
  assert.match(button.getAttribute('aria-label'), /Helios/);
  ctx.bus.emit('save:deleted', { slot: 'auto' });
  pending[2]({});
  await Promise.resolve();
  assert.doesNotMatch(button.title, /Helios/);
  ctx.bus.emit('save:completed', { slot: 'auto' });
  screen.onHide();
  pending[3](slotCards());
  await Promise.resolve();
  assert.doesNotMatch(button.title, /Helios/);
  ctx.bus.emit('save:deleted', { slot: 'auto' });
  assert.equal(pending.length, 4);
});

// The death report waits for the blast before it opens (uiRoot.js). It once hid its own painting for another 0.4 s
// under a scrim that is nearly solid, and eleven of eleven pictures from GitHub caught that as a black screen.
test('the lost-ship screen shows its room from the moment it opens', () => {
  const ctx = { ...ctxWith({}), bus: createBus(), registry: { get: () => null } };
  ctx.state.settings = { ...ctx.state.settings, video: {}, accessibility: {} };
  const doc = makeDocument(), root = doc.createElement('section'), room = doc.createElement('div');
  root.appendChild(room);
  const screen = { ...gameOverScreen, _rootEl: root, _loadButton: doc.createElement('button') };
  screen.onShow(ctx);
  assert.notEqual(room.style.opacity, '0');
  screen.onHide();
});

// Go-beyond: the two unavailable reasons must not share a lie
// ---------------------------------------------------------------------------------------

test('PRO-14: the model tolerates a half-built state', () => {
  // The screen is built during route transitions; state.save may not exist yet.
  for (const ctx of [{}, { state: {} }, { state: { save: {} } }, { state: { save: { slots: null } } }]) {
    const model = afterActionModel(ctx, ctx.cards);
    assert.equal(model.canLoadLatest, false);
    assert.equal(model.loadLatestSlot, null);
  }
});