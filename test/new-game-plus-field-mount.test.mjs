// Row 20 — New Run+ mounts into the live left column, never into the hull caption.
//
// The candidate read resolves through the save worker after the screen's synchronous layout. By
// then the loadout block has moved under the hull (caption.append), so the old insert anchored on
// that block threw NotFoundError and the field never appeared. These tests mount the real screen
// against a stubbed save source and drive the real promise path: the field must land between the
// two rules in `.sf-ng-body`, a screen that leaves before the read lands must gain nothing, and a
// failed read must not take the form down.
import assert from 'node:assert/strict';
import test from 'node:test';

import { NEW_GAME_PLUS_SCHEMA } from '../src/core/newGamePlus.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { newGameScreen } from '../src/ui/screens/newGame.js';
import { installDom } from './helpers/mini-dom.mjs';

const dom = installDom();
const document = dom.document;

// mini-dom predates a few element methods the stage path calls. Add only the ones the real mount
// reaches: stageHull prepends its poster and the yard carousel seats nodes with before/after.
const createElement = document.createElement.bind(document);
document.createElement = (tag) => {
  const node = createElement(tag);
  node.getClientRects = () => [{ width: 1, height: 1, top: 0, left: 0, right: 0, bottom: 0 }];
  node.prepend = (...kids) => { for (const kid of [...kids].reverse()) node.insertBefore(kid, node.firstChild); };
  node.append = (...kids) => { for (const kid of kids) node.appendChild(kid); };
  node.before = (...kids) => { const parent = node.parentNode; if (!parent) return; for (const kid of kids) parent.insertBefore(kid, node); };
  node.after = (...kids) => { const parent = node.parentNode; if (!parent) return; const ref = node.nextSibling; for (const kid of kids) parent.insertBefore(kid, ref); };
  return node;
};

// An unhandled rejection here is the old failure mode (the insert threw inside a bare .then). The
// listener keeps node from taking the process down so each test can state the outcome itself.
const unhandled = [];
process.on('unhandledRejection', (reason) => { unhandled.push(reason); });
test.after(() => { dom.restore(); });

// The live shape the save owner projects (buildNewGamePlusCandidate), not a screen-local fake:
// leftoverNewRunLine reads schema/sourceEndingTitle, and the field lists keepsakes.
const CANDIDATE = {
  schema: NEW_GAME_PLUS_SCHEMA,
  sourceSlot: 'slot-1',
  sourceSavedAt: '2026-12-01T00:00:00.000Z',
  sourceEnding: 'A',
  sourceEndingTitle: 'THE CLEAN UNIFORM',
  keepsakes: [{ defId: 'mod_x', name: 'Kipling crate', size: 'S', slotType: 'cargo' }],
  grudgeCount: 0,
  scarCount: 0,
  titleCount: 0,
  worldFactCount: 0,
  worldFactTitle: '',
  leadGrudgeName: '',
  leadScarPhrase: '',
  leadTitleName: '',
};

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function mountNewGame(save) {
  const ctx = {
    state: createGameState(20261214),
    bus: createBus(),
    registry: { get: (name) => (name === 'save' ? save : null) },
    screenManager: {
      pushScreen() {},
      popScreen() {},
      isOpen: () => false,
      top: () => null,
      getActiveScreenDef: () => null,
    },
  };
  const root = document.createElement('div');
  document.body.appendChild(root);
  newGameScreen.mount(root, ctx);
  return root;
}

function teardown(root) {
  newGameScreen.dispose();
  root.remove();
}

test('a landing candidate mounts New Run+ between the rules of the left column', async () => {
  unhandled.length = 0;
  const source = deferred();
  let reads = 0;
  const root = mountNewGame({
    getNewGamePlusCandidateAsync: () => { reads += 1; return source.promise; },
  });

  const body = root.querySelector('.sf-ng-body');
  assert.ok(body, 'the form hangs in the left column');
  assert.equal(reads, 1, 'the screen reads the live save source once');
  assert.equal(root.querySelector('#sf-ng-legacy-keepsake'), null,
    'the opt-in field waits for the candidate');
  // The rule left behind by the loadout block is the anchor New Run+ must mount above; the
  // loadout itself has already moved under the hull.
  const anchor = body.children[body.children.length - 1];
  assert.ok(anchor && anchor.classList.contains('orr-ng-gap'), 'the loadout rule is still in the column');
  assert.ok(root.querySelector('.k-stage__foot .orr-ng-loadout'), 'the loadout reads at the hull');

  source.resolve(CANDIDATE);
  await source.promise;
  await flush();
  await flush();

  const keepsake = root.querySelector('#sf-ng-legacy-keepsake');
  assert.ok(keepsake, 'a returning pilot sees the New Run+ field');
  const wrap = keepsake.parentNode;
  assert.equal(wrap.parentNode, body, 'the field mounts inside the left body column');
  assert.equal(root.querySelector('.k-stage__foot #sf-ng-legacy-keepsake'), null,
    'the field never lands in the hull caption');

  const siblings = body.children;
  const at = siblings.indexOf(wrap);
  assert.ok(at > 0, 'the field has a rule above it');
  assert.ok(siblings[at - 1].classList.contains('orr-ng-gap'), 'a rule sits above New Run+');
  assert.equal(siblings[at + 1], anchor, 'the loadout rule follows New Run+');
  assert.equal(wrap.nextElementSibling, anchor, 'the rule the mount anchored on did not move');

  // The rest of the real field: its label, the carried keepsake and the leftover line.
  assert.equal(root.querySelector('#sf-ng-legacy-label').textContent, 'New Run+');
  assert.equal(keepsake.tagName, 'SELECT');
  assert.equal(keepsake.disabled, true, 'the pick stays read-only until the opt-in is chosen');
  assert.deepEqual(keepsake.children.map((option) => option.value), ['mod_x']);
  assert.equal(keepsake.children[0].textContent, 'Kipling crate · S cargo');
  assert.match(root.querySelector('#sf-ng-legacy-desc').textContent, /^THE CLEAN UNIFORM · keep one item/);

  assert.deepEqual(unhandled, [], 'the promise path throws nothing');
  teardown(root);
});

test('a pilot with no completed run gets no field and no error', async () => {
  unhandled.length = 0;
  const root = mountNewGame({ getNewGamePlusCandidateAsync: () => Promise.resolve(null) });
  await flush();
  await flush();

  assert.equal(root.querySelector('#sf-ng-legacy-keepsake'), null, 'no candidate, no New Run+ field');
  assert.equal(root.querySelector('#sf-ng-legacy-label'), null, 'the whole block stays off the form');
  assert.ok(root.querySelector('.sf-ng-body'), 'the form still reads');
  assert.ok(root.querySelector('.sf-ng-launch'), 'Launch is still on screen');
  assert.deepEqual(unhandled, [], 'a null candidate is not an error');

  teardown(root);
});

test('a candidate that lands after the screen leaves mounts nothing', async () => {
  unhandled.length = 0;
  const source = deferred();
  const root = mountNewGame({ getNewGamePlusCandidateAsync: () => source.promise });
  // The ordinary unmount: the screen manager hides and disposes this mount before resolving.
  newGameScreen.dispose();

  source.resolve(CANDIDATE);
  await source.promise;
  await flush();
  await flush();

  assert.equal(root.querySelector('#sf-ng-legacy-keepsake'), null, 'a closed screen never gains the field');
  assert.deepEqual(unhandled, [], 'a late candidate is dropped quietly');

  root.remove();
});

test('a failed candidate read is reported once and leaves the form usable', async () => {
  unhandled.length = 0;
  const warnings = [];
  const realWarn = console.warn;
  console.warn = (...args) => { warnings.push(args); };
  try {
    const root = mountNewGame({
      getNewGamePlusCandidateAsync: () => Promise.reject(new Error('save worker gone')),
    });
    await flush();
    await flush();

    assert.equal(root.querySelector('#sf-ng-legacy-keepsake'), null, 'a failed read mounts no field');
    assert.ok(root.querySelector('.sf-ng-launch'), 'Launch is still on screen');
    assert.equal(warnings.length, 1, 'the failure is reported once, not per remount');
    assert.match(String(warnings[0][0]), /New Run\+/);
    assert.deepEqual(unhandled, [], 'the rejection is handled');

    teardown(root);
  } finally {
    console.warn = realWarn;
  }
});
