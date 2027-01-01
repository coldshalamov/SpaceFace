// deckbind / R17 — the decision surfaces answer on 6–0, on the number row and on the keypad.
// A flight verb put there is dead whenever a card, a resting chip, the hail panel or a comms /
// wingman radial has that digit live: the deck routes on the physical code before flight sees
// the press, and never consults the pilot's bindings. So the Settings capture refuses those
// codes the way it refuses any other interface key (F-CONTROLS-01). Headless: the real capture
// router, the real deck and the real Settings screen object; no renderer, no GPU.
import test from 'node:test';
import assert from 'node:assert/strict';

import { promptDeckDocument } from './helpers/prompt-deck.mjs';
import { createBus } from '../src/core/eventBus.js';
import { PROMPT_ANSWER_KEYS, promptAnswerSlot } from '../src/data/inputContexts.js';
import { DEFAULTS, binding } from '../src/data/inputBindingLabels.js';
import { normalizeControlBindings } from '../src/save/sanitize.js';
import { bindFlightInput } from '../src/core/inputCapture.js';
import { createPromptDeck } from '../src/ui/promptDeck.js';
import { settingsScreen, REBINDABLE, INTERFACE_KEY_OWNERS } from '../src/ui/screens/settings.js';

const row = (prefix) => Array.from({ length: 10 }, (_, digit) => `${prefix}${digit}`);

test('the prompt answers on 6–0 on either number row; 1–5 are the powers\' keys', () => {
  for (const code of [...row('Digit'), ...row('Numpad'), ...Array.from({ length: 10 }, String)]) {
    const digit = code.at(-1);
    assert.equal(promptAnswerSlot(code) >= 0, PROMPT_ANSWER_KEYS.includes(digit), `${code} answers a prompt`);
  }
  assert.equal(promptAnswerSlot('Digit6'), 0, 'the first answer key');
  assert.equal(promptAnswerSlot('Numpad0'), 4, 'the keypad prints the same five answers');
  assert.equal(promptAnswerSlot('KeyX'), -1, 'a letter is never an answer');
});

// One keydown the way a browser delivers it to a focused body: document capture, document
// bubble, window bubble, then the release. The router's flight fallback is the last to see it.
function keyEvent(code) {
  return {
    code, key: code.replace(/^(Digit|Numpad)/, ''), target: null, repeat: false, timeStamp: 1,
    shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, defaultPrevented: false, cancelBubble: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.cancelBubble = true; },
    stopImmediatePropagation() { this.cancelBubble = true; },
  };
}

function deckOverFlight(state) {
  const doc = promptDeckDocument(1500, 900);
  const win = doc.defaultView;
  win.document = doc;
  // The helper keeps its listeners private; record ours so the press can honour capture order.
  const record = (target) => {
    const rows = [];
    const add = target.addEventListener.bind(target);
    const remove = target.removeEventListener.bind(target);
    target.addEventListener = (type, fn, options) => {
      rows.push({ type, fn, capture: options === true || options?.capture === true });
      add(type, fn, options);
    };
    target.removeEventListener = (type, fn) => {
      const i = rows.findIndex((row_) => row_.type === type && row_.fn === fn);
      if (i >= 0) rows.splice(i, 1);
      remove(type, fn);
    };
    return rows;
  };
  const docRows = record(doc);
  const winRows = record(win);
  const bus = createBus();
  const flight = [];
  // The deck registers its capture shortcut first, as uiRoot does; flight binds the window after.
  const deck = createPromptDeck({ document: doc, state, bus });
  const disposeFlight = bindFlightInput({ state, bus, windowTarget: win, emit: (d) => flight.push(d) });
  // Resolves to the keydown codes flight received for THIS press (the keyup always does).
  const press = (code) => {
    flight.length = 0;
    const down = keyEvent(code);
    for (const r of [...docRows]) if (r.type === 'keydown' && r.capture) r.fn(down);
    for (const r of [...docRows]) if (r.type === 'keydown' && !r.capture) r.fn(down);
    for (const r of [...winRows]) if (r.type === 'keydown') r.fn(down);
    for (const r of [...winRows]) if (r.type === 'keyup') r.fn(keyEvent(code));
    return flight.filter((d) => d.type === 'keydown').map((d) => d.code);
  };
  const dispose = () => { disposeFlight(); deck.destroy(); };
  return { deck, press, dispose };
}

test('a raised card takes 6 and Num 6 from the verb the pilot bound there; 1–5 pass through to the ship', (t) => {
  // Settings used to accept this: the resolver returns the saved seat, so Pull really is on 6.
  const state = {
    mode: 'flight', simTime: 10, ui: {},
    settings: { controls: { bindings: { pull: ['Digit6'] } } },
  };
  assert.deepEqual(binding(state, 'pull'), ['Digit6']);
  const rig = deckOverFlight(state);
  t.after(rig.dispose);
  const chosen = [];

  // No decision up: the pilot's key reaches the ship like any other.
  assert.deepEqual(rig.press('Digit6'), ['Digit6'], 'with no card up, 6 is the pilot\'s Pull key');

  rig.deck.offerDecision({
    id: 'toll', sender: 'CUTLASS-7', headline: 'Pay the toll', choices: [
      { id: 'comply', label: 'Comply' }, { id: 'refuse', label: 'Refuse', cancel: true },
    ],
    onChoose: (choiceId, source) => chosen.push([choiceId, source]),
  });
  assert.deepEqual(rig.press('Digit6'), [], 'the card takes the press before flight can read it');
  assert.deepEqual(chosen, [['comply', 'keyboard']], '…and spends it on the first answer');
  assert.deepEqual(rig.press('Numpad6'), [], 'the keypad digit is the same answer');
  assert.deepEqual(rig.press('Digit1'), ['Digit1'], 'a power digit is never an answer, so it still flies');
});

// --- the Settings capture (the same fake window the J5 / F-CONTROLS-01 pins drive) -------------
function fakeWindow() {
  const listeners = { keydown: [], mousedown: [] };
  globalThis.window = {
    addEventListener(type, fn) { listeners[type]?.push(fn); },
    removeEventListener(type, fn) {
      const list = listeners[type] || [];
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
  };
  return listeners;
}

function fakeBtn() {
  const classes = new Set();
  const attrs = new Map();
  return {
    textContent: 'KeyX',
    classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) },
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: (k) => attrs.delete(k),
    closest: () => null,
  };
}

const keyEvent_ = (code) => ({ code, preventDefault() {}, stopPropagation() {} });

/** Drive one capture on `action`; resolves to what _commitBind received and the row's label. */
function captureKey(t, action, code, { base = {}, live } = {}) {
  const listeners = fakeWindow();
  const ctx = { state: { settings: { controls: {} } }, bus: { emit() {} }, gamepad: {} };
  const rows = live || Object.fromEntries(REBINDABLE.map((name) => [name, []]));
  const committed = [];
  const realCommit = settingsScreen._commitBind;
  const realRender = settingsScreen._render;
  settingsScreen._commitBind = function (c, name, key) { committed.push([name, key]); };
  settingsScreen._render = function () {};
  t.after(() => {
    settingsScreen._commitBind = realCommit;
    settingsScreen._render = realRender;
    delete globalThis.window;
  });
  const btn = fakeBtn();
  settingsScreen._capture(ctx, btn, action, rows, base);
  listeners.keydown[0](keyEvent_(code));
  const result = { committed, label: btn.textContent, capturing: settingsScreen._capturing };
  // A refusal arms a 900 ms close; a click-away closes it at once and clears the timer (J5).
  if (settingsScreen._capturing) listeners.mousedown[0]({ target: null });
  result.closed = settingsScreen._capturing === false && settingsScreen._activeCapture === null;
  return result;
}

test('Settings refuses a flight verb on every prompt digit, on either row, and names the prompt', (t) => {
  const owner = INTERFACE_KEY_OWNERS.get('Digit6');
  assert.ok(owner, 'the first answer key is reserved');
  for (const code of [...row('Digit'), ...row('Numpad')].filter((code) => promptAnswerSlot(code) >= 0)) {
    assert.equal(INTERFACE_KEY_OWNERS.get(code), owner, `${code} belongs to the prompt`);
    const pull = captureKey(t, 'pull', code);
    assert.match(pull.label, /in use/i, `${code}: the row says why`);
    assert.ok(pull.label.includes(owner), `${code}: the refusal names the owner`);
    assert.deepEqual(pull.committed, [], `${code}: a refused bind commits nothing`);
    assert.equal(pull.closed, true, `${code}: the listen closes without a stale timer`);
  }
});

test('the reservation is exactly what the prompt can answer on: 1–5 and Num 1–5 stay bindable', (t) => {
  // Both directions, so neither a drift in PROMPT_ANSWER_KEYS nor a copy-paste of the digit
  // list can reserve a power key or let an answer key through.
  for (const code of [...row('Digit'), ...row('Numpad')]) {
    assert.equal(INTERFACE_KEY_OWNERS.has(code), promptAnswerSlot(code) >= 0, code);
  }
  for (const code of ['Digit1', 'Digit5', 'Numpad1', 'Numpad5']) {
    assert.deepEqual(captureKey(t, 'cruise', code).committed, [['cruise', code]], `${code} is a legal flight key`);
  }
});

test('no stock seat is on a prompt digit, so no per-action reset is ever refused', (t) => {
  // R17 / G18-02 freed 6–0 on purpose (five-powers-merge-4242 pins Digit1–5 as the only digit
  // seats). A reset offers the stock codes to the same refusal, so this is what keeps it clean.
  for (const [name, scheme] of Object.entries(DEFAULTS.SCHEMES)) {
    for (const action of REBINDABLE) {
      for (const code of scheme[action] || []) {
        assert.equal(INTERFACE_KEY_OWNERS.get(code), undefined, `${name}.${action} seats ${code}, which is reserved`);
      }
    }
  }
  const base = DEFAULTS.SCHEMES.pilot;
  const live = Object.fromEntries(REBINDABLE.map((name) => [name, (base[name] || []).slice()]));
  live.pull = ['KeyJ'];
  assert.deepEqual(captureKey(t, 'pull', 'Backspace', { base, live }).committed, [['pull', null]],
    'resetting Pull restores 1 without a refusal');
});

test('the reservation lives in the capture only: saved seats and the restore path keep them', () => {
  // A seat saved while Settings still accepted it keeps flying whenever no decision is up, and
  // scenario harnesses inject Digit0 as a brake straight into state. Stripping it on restore
  // would silently unbind a working verb, so the data path is deliberately untouched.
  const state = { settings: { controls: { bindings: { pull: ['Digit6', 'Numpad1', 'Mouse4'], cruise: ['Digit0'] } } } };
  assert.deepEqual(binding(state, 'pull'), ['Digit6', 'Numpad1', 'Mouse4']);
  assert.deepEqual(binding(state, 'cruise'), ['Digit0']);
  assert.deepEqual(normalizeControlBindings(state.settings.controls.bindings),
    { pull: ['Digit6', 'Numpad1', 'Mouse4'], cruise: ['Digit0'] });
});
