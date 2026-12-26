// The Swarm door says what the next run is chasing: best round, the next unlock and what
// earns it, and a banked checkpoint — read from the landed ladder record and unlock catalog.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, statSync } from 'node:fs';

import { SHIPS } from '../src/data/ships.js';
import { swarmOpeningGuns } from '../src/data/survivalDraft.js';
import { swarmFitFile } from '../src/ui/swarmHullPoster.js';
import { lastCrucibleSetup, clearCrucibleSetup, requestCrucibleRun, swarmPlaySetup } from '../src/ui/crucibleLaunch.js';
import { createGameState } from '../src/core/gameState.js';
import { SURVIVAL_UNLOCK_CATALOG, SURVIVAL_FIRST_EIGHT_UNLOCKS, SWARM_HULL_UNLOCKS } from '../src/data/survivalUnlocks.js';
import { doorGoalLines, crucibleScreen, crucibleResultsScreen } from '../src/ui/screens/crucible.js';
import {
  emptyCrucibleProfile,
  loadCrucibleMeta,
  saveCrucibleMeta,
  useCrucibleMetaStorage,
} from '../src/systems/survivalRecords.js';
import { dispatch, installDom } from './helpers/mini-dom.mjs';

function memoryStorage() {
  const rows = new Map();
  return { getItem: (key) => rows.get(key) ?? null, setItem: (key, value) => rows.set(key, String(value)), removeItem: (key) => rows.delete(key) };
}

test('every legal starter fit has a launch photo and a matching overhead sprite', () => {
  const dir = new URL('../assets/ui/renders/hulls/', import.meta.url);
  const { hulls } = JSON.parse(readFileSync(new URL('manifest.json', dir)));
  for (const { id, stockGuns } of SHIPS) {
    const row = hulls[id];
    for (const view of ['hero', 'side', 'top']) {
      assert.equal(statSync(new URL(row[view].file, dir)).size, row[view].bytes, id + ' ' + view);
    }
    for (const { defId } of swarmOpeningGuns(id)) {
      const isStock = stockGuns?.length === 1 && stockGuns[0] === defId;
      for (const view of ['hero', 'top']) {
        const file = swarmFitFile(id, defId, view);
        assert.equal(!file, isStock, id + ' ' + defId);
        const path = file || row[view].file;
        assert.ok(statSync(new URL(path, dir)).size > 0, path);
        if (view === 'hero') assert.equal(row.startingGuns[defId], path);
      }
    }
  }
  assert.deepEqual(hulls.ship_saucer.startingGuns, {});
});

// FND-PLAY-BETWEEN-RUNS: while the between-runs queue is shut, its head is the chase.
test('a fresh profile shows only the next unlock', () => {
  assert.deepEqual(doorGoalLines(emptyCrucibleProfile(), null), ['Web Weaver opens after your next finished run']);
  assert.deepEqual(doorGoalLines(null, null), ['Web Weaver opens after your next finished run'],
    'an absent profile still names the first chase and never throws');
});

test('best round rides the unlock line; a banked checkpoint adds the second line', () => {
  const profile = emptyCrucibleProfile();
  const ladder = { arenas: { helios_core: { zones: {}, bestWave: 9, checkpoint: 0 } } };
  assert.deepEqual(doorGoalLines(profile, ladder), ['Best round 9 — Web Weaver opens after your next finished run']);
  ladder.arenas.helios_core.checkpoint = 1;
  assert.deepEqual(doorGoalLines(profile, ladder), [
    'Best round 9 — Web Weaver opens after your next finished run',
    'Checkpoint banked — Round 11 is open',
  ]);
});

test('the best round and checkpoint are the deepest the ladder record holds', () => {
  const ladder = {
    arenas: {
      helios_core: { zones: {}, bestWave: 7, checkpoint: 1 },
      cryo_drift: { zones: {}, bestWave: 14, checkpoint: 2 },
      bogus: 'not a record',
    },
  };
  const lines = doorGoalLines(emptyCrucibleProfile(), ladder);
  assert.match(lines[0], /^Best round 14 — /);
  assert.equal(lines[1], 'Checkpoint banked — Round 21 is open');
  assert.ok(lines.length <= 2, 'never more than two lines');
});

test('earned rows stop being the chase; threshold-less rows are worded by their condition', () => {
  const profile = emptyCrucibleProfile();
  profile.unlocks.unlock_kit_web = true;
  assert.deepEqual(doorGoalLines(profile, null), ['Physics Toolkit opens after your next finished run'],
    'an earned queue row stops being the chase; the next queue row is named');

  const queueDone = emptyCrucibleProfile();
  for (const id of SURVIVAL_FIRST_EIGHT_UNLOCKS) queueDone.unlocks[id] = true;
  assert.deepEqual(doorGoalLines(queueDone, null), ['Round 10 opens One Weapon'],
    'past the queue, the lowest round threshold is the chase');

  const veteran = emptyCrucibleProfile();
  for (const id of SURVIVAL_FIRST_EIGHT_UNLOCKS) veteran.unlocks[id] = true;
  for (const entry of SURVIVAL_UNLOCK_CATALOG) {
    if (entry.earn && Number.isInteger(entry.earn.min)) veteran.unlocks[entry.id] = true;
  }
  // edfff05efb ([FND:PLAY-DOOR-HULLS]) prepended seven finished-run hull rows to the
  // catalog; a veteran who has not earned them is chased to Hornet first, ahead of
  // every threshold-less row. Earning them too leaves Draftless as the first shut row.
  for (const entry of SWARM_HULL_UNLOCKS) veteran.unlocks[entry.id] = true;
  assert.deepEqual(doorGoalLines(veteran, null), ['Draftless opens — win the authored run']);
});

/** A pilot with one finished run in the book meets the full door, not a new pilot's simple one. */
function oneFinishedRun(profile) {
  profile.records.lifetime.runs = 1;
  profile.records.lifetime.deepestWave = 3;
}

function mountDoor(mutate) {
  clearCrucibleSetup();
  useCrucibleMetaStorage(memoryStorage());
  const profile = loadCrucibleMeta();
  if (mutate) mutate(profile);
  saveCrucibleMeta(profile);
  const { document, restore } = installDom();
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
      node.childNodes.splice(node.childNodes.indexOf(child), 1);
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
  const root = document.createElement('div');
  document.body.appendChild(root);
  const screen = Object.create(crucibleScreen);
  const events = [];
  const bus = { emit(name) { events.push(name); }, on() {}, off() {}, once() {} };
  try {
    const ctx = { state: createGameState(4242), bus, registry: { get: () => null } };
    screen.mount(root, ctx);
    return { root, screen, ctx, restore, events };
  } catch (err) {
    screen.dispose?.();
    restore();
    useCrucibleMetaStorage(null);
    throw err;
  }
}

test('the mounted Swarm door renders the goal line under the Play key', () => {
  const ranked = mountDoor((profile) => {
    oneFinishedRun(profile);
    profile.ladder.arenas.helios_core = { zones: { 0: { stars: 2 } }, checkpoint: 1, bestWave: 9 };
  });
  try {
    const goal = ranked.root.querySelector('.sf-door-goal');
    assert.ok(goal, 'the goal line is on the mounted door');
    assert.equal(goal.hidden, false);
    const panel = ranked.root.querySelector('.sf-play__panel');
    const go = ranked.root.querySelector('.sf-play__go');
    assert.ok(panel && go, 'the Play front mounted');
    assert.equal(goal.parentNode, panel, 'the goal line sits in the Play panel');
    const panelChildren = [...panel.childNodes];
    assert.ok(panelChildren.indexOf(goal) > panelChildren.indexOf(go),
      'the goal line renders under the Play plate');
    const lines = [...goal.querySelectorAll('.sf-door-goal__line')].map((node) => node.textContent);
    assert.deepEqual(lines, [
      'Best round 9 — Web Weaver opens after your next finished run',
      'Checkpoint banked — Round 11 is open',
    ]);
  } finally {
    ranked.screen.dispose();
    ranked.restore();
    useCrucibleMetaStorage(null);
  }

  const second = mountDoor(oneFinishedRun);
  try {
    const goal = second.root.querySelector('.sf-door-goal');
    assert.ok(goal, 'the visit after a first run gets its one line');
    assert.equal(goal.hidden, false);
    const lines = [...goal.querySelectorAll('.sf-door-goal__line')].map((node) => node.textContent);
    assert.deepEqual(lines, ['Web Weaver opens after your next finished run'],
      'with no ladder record it names only the next unlock');
  } finally {
    second.screen.dispose();
    second.restore();
    useCrucibleMetaStorage(null);
  }

  const fresh = mountDoor(null);
  try {
    const goal = fresh.root.querySelector('.sf-door-goal');
    assert.equal(goal.hidden, true, 'a pilot with no finished run is shown nothing to chase');
    assert.equal(goal.querySelectorAll('.sf-door-goal__line').length, 0);
  } finally {
    fresh.screen.dispose();
    fresh.restore();
    useCrucibleMetaStorage(null);
  }
});

test('the Swarm gun opens the Rig, previews a mounted gun without purchasing it and fits through Launch', t => {
  const { root, screen, restore } = mountDoor(oneFinishedRun);
  t.after(() => { screen.dispose(); clearCrucibleSetup(); restore(); useCrucibleMetaStorage(null); });
  const gun = [...root.querySelectorAll('.sf-play-pick')].find(n => n.dataset.pick === 'gun');
  const active = () => [...gun.querySelectorAll('.sf-play-pick__opt')].find(n => !n.hidden);
  active().click();
  const rig = root.querySelector('.sf-rig');
  assert.ok(rig);
  const poster = root.querySelector('.sf-play-ship__hero img');
  const fittedPhoto = poster.src;
  assert.equal(rig.querySelector('.sf-rig__photo').src, fittedPhoto);
  const parts = rig.querySelectorAll('.sf-rig__shelf button');
  assert.equal(parts.length, 3);
  assert.equal(rig.querySelectorAll('.sf-rig__faces button').length, 8);
  const next = [...parts].find(button => button.dataset.rigPart !== active().dataset.value);
  next.focus();
  dispatch(next, 'focus');
  const strip = rig.querySelector('.sf-rig__strip');
  assert.match(strip.textContent, /Preview.*Mass.*Handling.*DPS/);
  const trialPhoto = rig.querySelector('.sf-rig__photo').src;
  assert.notEqual(trialPhoto, fittedPhoto);
  assert.equal(poster.src, fittedPhoto);
  assert.equal(rig.querySelector('.sf-rig__mount').dataset.preview, '1');
  assert.notEqual(active().dataset.value, next.dataset.rigPart);
  assert.ok(screen.onEscape());
  assert.equal(root.querySelector('.sf-rig'), null);
  assert.equal(poster.src, fittedPhoto);
  assert.equal(root.ownerDocument.activeElement, active());
  active().click();
  const choice = [...root.querySelectorAll('.sf-rig__shelf button')].find(b => b.dataset.rigPart === next.dataset.rigPart);
  choice.click();
  assert.equal(active().dataset.value, choice.dataset.rigPart);
  assert.equal(poster.src, trialPhoto);
  // Fitting closes the Rig. Compared with ===: an assertion formatter handed a node walks the whole tree.
  assert.ok(!screen._front.rigOpen, 'fitting closes the Rig');
  assert.ok(root.ownerDocument.activeElement === active(), 'after fitting another gun the gun row holds focus');
  root.querySelector('.sf-play__go').click();
  assert.equal(lastCrucibleSetup().loadout[0].defId, choice.dataset.rigPart);
});

test('the live difficulty picker shows House Rules first and starts the chosen stake once', t => {
  const { root, screen, events, restore } = mountDoor(oneFinishedRun);
  t.after(() => { screen.dispose(); clearCrucibleSetup(); restore(); useCrucibleMetaStorage(null); });
  const row = [...root.querySelectorAll('.sf-play-pick')].find(n => n.dataset.pick === 'difficulty');
  const [prev] = row.querySelectorAll('.sf-play-pick__step');
  const go = root.querySelector('.sf-play__go');
  const selected = () => [...row.querySelectorAll('.sf-play-pick__opt')]
    .find(n => n.getAttribute('aria-checked') === 'true');
  assert.equal(selected().dataset.value, 'contender');
  assert.equal(selected().textContent, 'House Rules');
  assert.equal(row.querySelector('.sf-play-pick__line').textContent, 'Full room. Full Scrap. Full sentence.');
  assert.equal(root.querySelector('.sf-play__reward'), null);
  prev.click();
  assert.equal(selected().dataset.value, 'exhibition');
  assert.equal(selected().textContent, 'Matinee');
  assert.equal(row.querySelector('.sf-play-pick__line').textContent, 'Fewer ships. Less Scrap. Half the sentence.');
  assert.equal(root.querySelector('.sf-play__reward'), null);
  assert.equal(go.getAttribute('aria-label'), 'Launch round 1');
  go.click(); go.click();
  assert.equal(events.filter(e => e === 'game:new').length, 1);
  assert.equal(lastCrucibleSetup().swarmStake, 'exhibition');
});

test('Again shows the launch terms and routes an expired opening pick to the chooser once', t => {
  const { root, screen, ctx, events, restore } = mountDoor(oneFinishedRun);
  const results = Object.create(crucibleResultsScreen);
  t.after(() => {
    results.dispose();
    screen.dispose();
    clearCrucibleSetup();
    restore();
    useCrucibleMetaStorage(null);
  });
  const setup = swarmPlaySetup({ seed: 1188, stake: 'veteran' });
  setup.swarmThreats = ['thick_pack'];
  setup.loadout[0].defId = 'removed-offer';
  assert.equal(requestCrucibleRun(ctx.bus, setup, 'swarm'), true);
  events.length = 0;
  const plate = root.ownerDocument.body.appendChild(root.ownerDocument.createElement('div'));
  results._mountRunOverReading(plate, ctx);
  // The screen manager holds the results plate on top while it is up; Again answers only there.
  ctx.state.ui.screenStack = ['crucibleResults'];
  const [again, change] = plate.querySelectorAll('button');
  assert.equal(change.textContent, 'Change ship');
  const description = again.getAttribute('aria-description');
  assert.ok(description.includes(SHIPS.find(s => s.id === setup.hullId).name));
  assert.ok(description.includes(plate.querySelector('.sf-runover__again-arena').textContent));
  assert.match(description, /Late Show.*Thick Pack/);
  again.click();
  assert.equal(events.includes('game:new'), false);
  assert.ok(events.includes('ui:pushScreen'));
  screen.onShow();
  const gun = [...root.querySelectorAll('.sf-play-pick')].find(n => n.dataset.pick === 'gun');
  assert.equal(root.ownerDocument.activeElement.closest('.sf-play-pick'), gun);
  root.ownerDocument.activeElement.click();
  root.querySelector('.sf-play__go').click();
  assert.equal(events.filter(name => name === 'game:new').length, 1);
  assert.notEqual(lastCrucibleSetup().loadout[0].defId, 'removed-offer');
});
