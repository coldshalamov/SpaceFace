// Re-entering Swarm must reflect the active pilot's checkpoint and earned hulls,
// whether the door stayed mounted or a run boundary rebuilt it.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createScreenManager } from '../src/ui/screenManager.js';
import { crucibleScreen } from '../src/ui/screens/crucible.js';
import { wireMenuExit } from '../src/ui/uiRoot.js';
import {
  clearSwarmResume,
  loadCrucibleMeta,
  resetCrucibleMetaForTests,
  saveCrucibleMeta,
  useCrucibleMetaClock,
  useCrucibleMetaStorage,
  writeSwarmResume,
} from '../src/systems/survivalRecords.js';
import { clearCrucibleSetup } from '../src/ui/crucibleLaunch.js';
import { doorRunShareCode } from '../src/ui/screens/shareCode.js';
import { installDom } from './helpers/mini-dom.mjs';

function memoryStorage() {
  const rows = new Map();
  return {
    getItem: (key) => rows.get(key) ?? null,
    setItem: (key, value) => rows.set(key, String(value)),
    removeItem: (key) => rows.delete(key),
  };
}

function resumeRecord(wave = 5) {
  return {
    wave, seed: 4242, arenaId: 'helios_core', ruleset: 'swarm',
    ship: { defId: 'ship_kestrel', loadout: [] },
    run: { wave: wave - 1, credits: 40 },
  };
}

function mountDoor(t, { resume = null, saucer = false } = {}) {
  clearCrucibleSetup();
  resetCrucibleMetaForTests();
  const storage = memoryStorage();
  useCrucibleMetaStorage(storage);
  useCrucibleMetaClock(() => '2026-12-16T00:00:00.000Z');
  const meta = loadCrucibleMeta();
  if (saucer) meta.crossover.earned['hull:ship_saucer'] = { wave: 30, at: '2026-12-16T00:00:00.000Z' };
  saveCrucibleMeta(meta);
  if (resume) assert.equal(writeSwarmResume(resumeRecord(resume)), true);

  const dom = installDom();
  const { document } = dom;
  document.addEventListener = (...args) => document.body.addEventListener(...args);
  document.removeEventListener = (...args) => document.body.removeEventListener(...args);
  const createElement = document.createElement.bind(document);
  document.createElement = (tag) => {
    const node = createElement(tag);
    node.append = (...children) => {
      for (const child of children) {
        node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
      }
    };
    node.prepend = (child) => node.insertBefore(child, node.firstChild);
    node.removeChild = (child) => {
      const at = node.childNodes.indexOf(child);
      if (at >= 0) node.childNodes.splice(at, 1);
      child.parentNode = null;
      return child;
    };
    node.replaceChild = (child, previous) => { previous.replaceWith(child); return previous; };
    node.replaceChildren = (...children) => {
      for (const child of [...node.childNodes]) node.removeChild(child);
      node.append(...children);
    };
    return node;
  };
  const screens = document.createElement('div');
  screens.id = 'screens';
  const backdrop = document.createElement('div');
  backdrop.id = 'modal-backdrop';
  document.body.append(screens, backdrop);

  const bus = createBus();
  const state = createGameState(4242);
  const registry = { get: () => null };
  const screenManager = createScreenManager({ state, bus, registry, helpers: {} });
  screenManager.register(crucibleScreen);
  const owner = { state, bus, screenManager, _cancelPendingScreenRetry() {} };
  wireMenuExit(owner);
  t.after(() => {
    try { screenManager.destroy(); } catch { /* best-effort */ }
    try { crucibleScreen.dispose?.(); } catch { /* best-effort */ }
    dom.restore();
    useCrucibleMetaStorage(null);
    resetCrucibleMetaForTests();
    clearCrucibleSetup();
  });
  return { storage, document, screens, bus, state, screenManager, owner };
}

function doorElement(screens) {
  return screens.childNodes.find((node) => node.dataset && node.dataset.screen === 'crucible');
}

test('leaving a run updates the Swarm door resume slot and unlocks a newly earned hull', (t) => {
  const h = mountDoor(t);
  h.screenManager.pushScreen('crucible');
  const first = doorElement(h.screens);
  assert.ok(first, 'the Swarm door mounted');
  assert.equal(first.querySelector('.sf-play__resume'), null, 'no Resume row before a checkpoint exists');
  const lockedSaucer = first.querySelectorAll('.sf-crd-anyhull-ship')
    .find((node) => node.dataset.starterId === 'hull:ship_saucer');
  assert.ok(lockedSaucer, 'the any-hull list carries the Saucer');
  assert.equal(lockedSaucer.dataset.locked, '1', 'an unearned Swarm hull is locked');

  // The run wrote a checkpoint and earned the Saucer, then the player returned to the title.
  assert.equal(writeSwarmResume(resumeRecord(5)), true);
  const meta = loadCrucibleMeta();
  meta.crossover.earned['hull:ship_saucer'] = { wave: 30, at: '2026-12-16T00:00:00.000Z' };
  saveCrucibleMeta(meta);
  h.bus.emit('game:exitToMenu', { source: 'crucible_results' });
  h.screenManager.pushScreen('crucible');

  const second = doorElement(h.screens);
  assert.ok(second !== first, 'the next open is a fresh mount, not the cached door');
  const resume = second.querySelector('.sf-play__resume');
  assert.ok(resume, 'the fresh door shows the checkpoint it now has');
  assert.match(resume.textContent, /Resume round 5/);
  const saucer = second.querySelectorAll('.sf-crd-hull')
    .find((node) => node.dataset.starterId === 'hull:ship_saucer');
  assert.ok(saucer, 'the earned Saucer joins the Swarm ship selector');
  assert.equal(saucer.dataset.locked, undefined, 'the earned Saucer is no longer locked');
  assert.equal(saucer.querySelector('.sf-crd-lock'), null, 'no lock badge on the earned hull');
  saucer.click();
  assert.equal(saucer.getAttribute('aria-pressed'), 'true', 'the unlocked Saucer can be selected');
});

test('a resume slot consumed by a new run disappears from the next Swarm door', (t) => {
  const h = mountDoor(t, { resume: 7 });
  h.screenManager.pushScreen('crucible');
  const first = doorElement(h.screens);
  assert.ok(first.querySelector('.sf-play__resume'), 'the checkpoint is offered on open');
  assert.match(first.querySelector('.sf-play__resume').textContent, /Resume round 7/);

  assert.equal(clearSwarmResume(), true);
  h.bus.emit('game:exitToMenu', { source: 'pause' });
  h.screenManager.pushScreen('crucible');
  const second = doorElement(h.screens);
  assert.equal(second.querySelector('.sf-play__resume'), null,
    'the cached checkpoint button does not survive the run that consumed it');
});

test('a cached door re-entry (Back, no run boundary) refreshes resume and hull unlocks', (t) => {
  const h = mountDoor(t);
  h.screenManager.pushScreen('crucible');
  const first = doorElement(h.screens);
  assert.ok(first, 'the Swarm door mounted');
  assert.equal(first.querySelector('.sf-play__resume'), null, 'no Resume row before a checkpoint exists');

  // Back to the title and in again: no game:exitToMenu, so the door is NOT remounted.
  // The entry refresh alone must pick up the checkpoint and the earned hull.
  h.screenManager.popScreen();
  assert.equal(writeSwarmResume(resumeRecord(5)), true);
  const meta = loadCrucibleMeta();
  meta.crossover.earned['hull:ship_saucer'] = { wave: 30, at: '2026-12-16T00:00:00.000Z' };
  saveCrucibleMeta(meta);
  h.screenManager.pushScreen('crucible');
  const second = doorElement(h.screens);
  assert.equal(second, first, 'same cached mount — the entry refresh, not a remount, did the work');
  const resume = second.querySelector('.sf-play__resume');
  assert.ok(resume, 'the Resume row appears on re-entry');
  assert.match(resume.textContent, /Resume round 5/);
  const saucer = second.querySelectorAll('.sf-crd-hull')
    .find((node) => node.dataset.starterId === 'hull:ship_saucer');
  assert.ok(saucer, 'the newly earned hull joins the ship row on re-entry');
  saucer.click();
  assert.equal(saucer.getAttribute('aria-pressed'), 'true', 'the unlocked Saucer can be selected');
  const anySaucer = second.querySelectorAll('.sf-crd-anyhull-ship')
    .find((node) => node.dataset.starterId === 'hull:ship_saucer');
  assert.equal(anySaucer.dataset.locked, undefined, 'the any-hull lock repaints on re-entry');
});

test('a consumed resume slot cannot launch from the stale word, and one press fires once', (t) => {
  const h = mountDoor(t, { resume: 7 });
  let launches = 0;
  h.bus.on('game:new', () => { launches += 1; });
  h.screenManager.pushScreen('crucible');
  const first = doorElement(h.screens);
  const resume = first.querySelector('.sf-play__resume');
  assert.ok(resume, 'the checkpoint is offered on open');

  // The slot is consumed elsewhere (the run settled) while this word still sits on screen.
  assert.equal(clearSwarmResume(), true);
  resume.focus();
  resume.click();
  assert.equal(launches, 0, 'a stale callback must not launch a consumed run');
  assert.equal(first.querySelector('.sf-play__resume'), null, 'the refused click withdraws the offer');
  assert.equal(h.document.activeElement, first.querySelector('.sf-play__go'),
    'keyboard input stays on Launch when the focused checkpoint disappears');

  // A live slot launches exactly once per intended press; duplicates coalesce.
  assert.equal(writeSwarmResume(resumeRecord(8)), true);
  h.screenManager.popScreen();
  h.screenManager.pushScreen('crucible');
  const again = doorElement(h.screens).querySelector('.sf-play__resume');
  assert.ok(again, 'the restored checkpoint is offered again');
  assert.match(again.textContent, /Resume round 8/);
  assert.match(again.title, /round 8/);
  again.click();
  again.click();
  assert.equal(launches, 1, 'duplicate resume clicks coalesce to one launch');
});

test('a Pact mutator earned under another pilot is pruned on cached re-entry and never launches', (t) => {
  const h = mountDoor(t);
  // Pilot A has earned No Re-roll and selects it in the Pact row.
  let meta = loadCrucibleMeta();
  meta.unlocks['unlock_mutator_no_reroll'] = {};
  saveCrucibleMeta(meta);
  h.screenManager.pushScreen('crucible');
  const first = doorElement(h.screens);
  const pact = first.querySelectorAll('.sf-crd-modifier')
    .find((node) => node.dataset.modifierId === 'no_reroll');
  assert.ok(pact, 'pilot A sees the earned Pact word');
  pact.click();
  assert.equal(pact.getAttribute('aria-pressed'), 'true', 'pilot A selected the mutator');

  // Back to the title, load Pilot B (no such grant), re-enter the CACHED door.
  h.screenManager.popScreen();
  meta = loadCrucibleMeta();
  delete meta.unlocks['unlock_mutator_no_reroll'];
  saveCrucibleMeta(meta);
  let launched = null;
  h.bus.on('game:new', (payload) => { launched = payload; });
  h.screenManager.pushScreen('crucible');
  const second = doorElement(h.screens);
  assert.equal(second, first, 'same cached mount — the entry refresh did the work');
  const stale = second.querySelectorAll('.sf-crd-modifier')
    .find((node) => node.dataset.modifierId === 'no_reroll');

  // Launch (Daily skips the wager popup) and prove the payload carries no unearned mutator.
  second.querySelector('.sf-crd-daily').click();
  second.querySelector('.sf-swarm-enter-key').click();
  assert.ok(launched, 'the launch fired');
  const mutators = (launched.crucibleSetup && launched.crucibleSetup.challengeMutators) || [];
  assert.ok(!mutators.includes('no_reroll'),
    `payload must not carry pilot A's mutator to pilot B (got ${JSON.stringify(mutators)})`);
  assert.ok(!stale || (stale.disabled && stale.getAttribute('aria-pressed') !== 'true'),
    'the unearned Pact word is removed or disabled and unpressed');
});

test('cached re-entry repaints Case Files, Grudge Ledger, Trick Book and the exotic card', (t) => {
  const h = mountDoor(t); // Pilot A: fresh profile, Saucer unearned, no filed history
  h.screenManager.pushScreen('crucible');
  const first = doorElement(h.screens);
  assert.ok(first, 'the Swarm door mounted');
  const exoticA = first.querySelector('.sf-play-ship__exotic');
  assert.ok(exoticA, 'the exotic plate mounted');
  assert.equal(exoticA.dataset.earned, '0', 'pilot A has not earned the exotic');
  assert.equal(first.querySelector('.sf-crd-grudges'), null, 'no Grudge Ledger on a fresh pilot');

  // Back to the title; a different pilot's profile is now authoritative; re-enter cached.
  h.screenManager.popScreen();
  const meta = loadCrucibleMeta();
  meta.crossover.earned['hull:ship_saucer'] = { wave: 30, at: '2026-12-16T00:00:00.000Z' };
  meta.history = [
    { outcome: 'defeat', seed: 7, deathBy: { attacker: 'Kiln Warden', weapon: 'slag lance' } },
    { outcome: 'victory', seed: 9, circuit: { route: [{ stage: 1, nodeKind: 'boss' }], clearedStages: 1 } },
  ];
  saveCrucibleMeta(meta);
  h.screenManager.pushScreen('crucible');
  const second = doorElement(h.screens);
  assert.equal(second, first, 'same cached mount — the entry refresh did the work');

  const exoticB = second.querySelector('.sf-play-ship__exotic');
  assert.equal(exoticB.dataset.earned, '1', 'the exotic plate repainted earned for the loaded pilot');
  assert.match(exoticB.textContent, /Earned exotic/);
  const grudges = second.querySelector('.sf-crd-grudges');
  assert.ok(grudges, 'the Grudge Ledger block appears for the loaded pilot');
  assert.match(grudges.textContent, /Kiln Warden/);
  const cases = second.querySelector('.sf-crd-casefiles');
  assert.ok(cases, 'the Case Files block appears for the loaded pilot');
  assert.match(cases.textContent, /beaten once/);
  const book = second.querySelector('.sf-crd-trickbook');
  assert.ok(book, 'the Trick Book block is present');
  assert.match(book.textContent, /Trick Book — 0 of \d+ proven/);
});

test('a Pact row created on re-entry lands in the live tree, selectable, and launches', (t) => {
  const h = mountDoor(t); // zero earned mutators: no Pact row at mount
  h.screenManager.pushScreen('crucible');
  const first = doorElement(h.screens);
  assert.ok(first, 'the Swarm door mounted');
  assert.equal(first.querySelector('.sf-crd-row--modifiers'), null, 'no Pact row with nothing earned');
  assert.equal(first.querySelectorAll('.sf-crd-modifier').length, 0);

  // Grant while popped (the save-load route: no exit-to-menu, no remount), re-enter cached.
  h.screenManager.popScreen();
  let meta = loadCrucibleMeta();
  meta.unlocks['unlock_mutator_no_reroll'] = {};
  saveCrucibleMeta(meta);
  h.screenManager.pushScreen('crucible');
  const second = doorElement(h.screens);
  assert.equal(second, first, 'same cached mount');
  const row = second.querySelector('.sf-crd-row--modifiers');
  assert.ok(row, 'the created Pact row is findable from the live root (not detached settings)');
  const pact = second.querySelectorAll('.sf-crd-modifier')
    .find((node) => node.dataset.modifierId === 'no_reroll');
  assert.ok(pact, 'the newly earned Pact word is reachable');
  assert.equal(pact.getAttribute('aria-pressed'), 'false', 'created words carry initial pressed state');
  pact.click();
  assert.equal(pact.getAttribute('aria-pressed'), 'true', 'the created word is selectable');

  let launched = null;
  h.bus.on('game:new', (payload) => { launched = payload; });
  second.querySelector('.sf-crd-daily').click();
  second.querySelector('.sf-swarm-enter-key').click();
  assert.ok(launched, 'the launch fired');
  const mutators = (launched.crucibleSetup && launched.crucibleSetup.challengeMutators) || [];
  assert.ok(mutators.includes('no_reroll'), `created-row selection launches (got ${JSON.stringify(mutators)})`);

  // Ungrant + re-grant across two more cached entries: row hides, then the word returns.
  h.screenManager.popScreen();
  meta = loadCrucibleMeta();
  delete meta.unlocks['unlock_mutator_no_reroll'];
  saveCrucibleMeta(meta);
  h.screenManager.pushScreen('crucible');
  assert.equal(doorElement(h.screens).querySelectorAll('.sf-crd-modifier').length, 0,
    'ungrant removes the word on the created row too');
  h.screenManager.popScreen();
  meta = loadCrucibleMeta();
  meta.unlocks['unlock_mutator_no_reroll'] = {};
  saveCrucibleMeta(meta);
  h.screenManager.pushScreen('crucible');
  const third = doorElement(h.screens);
  assert.ok(third.querySelector('.sf-crd-row--modifiers'), 'the row is findable again after re-grant');
  const again = third.querySelectorAll('.sf-crd-modifier')
    .find((node) => node.dataset.modifierId === 'no_reroll');
  assert.ok(again, 'the re-granted word returns');
  again.click();
  launched = null;
  third.querySelector('.sf-crd-daily').click();
  third.querySelector('.sf-swarm-enter-key').click();
  assert.ok(launched, 'the re-grant launch fired');
  const mutators2 = (launched.crucibleSetup && launched.crucibleSetup.challengeMutators) || [];
  assert.ok(mutators2.includes('no_reroll'), `re-granted selection launches (got ${JSON.stringify(mutators2)})`);
});

test('a pasted share code launches its terms same-showing only, never after re-entry', (t) => {
  const h = mountDoor(t); // zero-grant pilot: the mutator is unearned by every ledger read
  h.screenManager.pushScreen('crucible');
  const first = doorElement(h.screens);
  assert.ok(first, 'the Swarm door mounted');
  const enc = doorRunShareCode({
    starterId: 'kinetic_baseline', seed: 1234, arenaId: 'helios_core',
    ruleset: 'swarm', mutators: ['no_reroll'],
  });
  assert.ok(enc && enc.code, `share code encodes (${enc && enc.error})`);
  const input = first.querySelector('.sf-crd-code');
  assert.ok(input, 'the share-code field mounted');
  input.value = enc.code;
  const useBtn = first.querySelectorAll('button').find((b) => /use code/i.test(b.textContent || ''));
  assert.ok(useBtn, 'the Use code word mounted');
  useBtn.click();

  let launched = null;
  h.bus.on('game:new', (payload) => { launched = payload; });
  first.querySelector('.sf-swarm-enter-key').click();
  assert.ok(launched, 'the same-showing launch fired');
  const sameShowing = (launched.crucibleSetup && launched.crucibleSetup.challengeMutators) || [];
  assert.ok(sameShowing.includes('no_reroll'),
    `same-showing import channel preserved (got ${JSON.stringify(sameShowing)})`);

  // Back and in again: entry is a new authoritative context, the pasted terms are gone.
  h.screenManager.popScreen();
  h.screenManager.pushScreen('crucible');
  const second = doorElement(h.screens);
  assert.equal(second, first, 'same cached mount');
  launched = null;
  second.querySelector('.sf-crd-daily').click();
  second.querySelector('.sf-swarm-enter-key').click();
  assert.ok(launched, 'the re-entry launch fired');
  const after = (launched.crucibleSetup && launched.crucibleSetup.challengeMutators) || [];
  assert.ok(!after.includes('no_reroll'),
    `pasted terms must not survive re-entry (got ${JSON.stringify(after)})`);
});
