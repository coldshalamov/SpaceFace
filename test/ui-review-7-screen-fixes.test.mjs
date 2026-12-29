// UI-REVIEW-7 — four screen fixes from the batch-7 review, each driven through its live module:
//   1. marketNews: a scrolling ticker item dwells at least its scroll time before rotating.
//   2. mobileFlightLayouts: the open phone details sheet rule forces #hud opacity 1 so a dimmed
//      HUD cannot become a stacking context that traps the sheet under the touch deck.
//   3. visorHudSkin: the utility chip height/pad custom properties are declared on the skin root
//      (body[data-hud-skin="orrery"]) so stage-mounted surfaces such as the prompt deck inherit them.
//   4. inputBindingLabels: Dvorak/AZERTY print uppercase letters and never label two physical keys
//      with the same letter.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createMarketNews, tickerScrollDuration } from '../src/ui/marketNews.js';
import { MOBILE_FLIGHT_LAYOUT_CSS } from '../src/ui/orrery/mobileFlightLayouts.js';
import { VISOR_HUD_CSS } from '../src/ui/orrery/visorHudSkin.js';
import {
  DEFAULTS,
  formatBindingCode,
  readKeyboardLayout,
  resolveActionLabel,
} from '../src/data/inputBindingLabels.js';

function fakeTickerElement() {
  const el = {
    tagName: 'DIV',
    style: { setProperty() {}, removeProperty() {} },
    classList: { add() {}, remove() {}, contains: () => false },
    children: [],
    isConnected: true,
    clientWidth: 288,
    className: '',
    hidden: false,
    setAttribute() {},
    appendChild(child) { el.children.push(child); return child; },
    addEventListener() {},
    removeEventListener() {},
    closest() { return null; },
  };
  let text = '';
  Object.defineProperty(el, 'textContent', {
    get() { return text + el.children.map((child) => child.textContent).join(''); },
    set(value) { text = value == null ? '' : String(value); el.children.length = 0; },
  });
  return el;
}

test('UI-REVIEW-7 ticker: a scrolling headline dwells at least its scroll time before rotating', () => {
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  const host = { hidden: false, children: [], closest: () => ({ hidden: false, querySelector: () => ({ childElementCount: 1 }) }) };
  let ticker = null;
  const timers = new Map();
  let nextTimer = 1;

  globalThis.document = {
    getElementById(id) {
      if (id === 'news-ticker') return host;
      if (id === 'sf-news-ticker') return ticker;
      return null;
    },
    createElement() {
      const el = fakeTickerElement();
      el.addEventListener = () => {};
      if (!ticker) ticker = el;
      return el;
    },
    createRange() {
      let node = null;
      return {
        selectNodeContents(el) { node = el; },
        getBoundingClientRect() { return { width: (node ? node.textContent.length : 0) * 8 }; },
      };
    },
  };
  globalThis.window = {
    setTimeout(fn, ms) { const id = nextTimer++; timers.set(id, { fn, ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
  };
  // The host must return the one ticker element ensureTicker() appended on first render.
  host.appendChild = (child) => { host.children.push(child); ticker = child; return child; };

  const bus = createBus();
  const state = {
    meta: { seed: 7 },
    simTime: 5,
    onboarding: { active: false, finished: true },
    ui: {},
    settings: { video: {}, accessibility: {}, controls: {} },
  };
  let news = null;
  try {
    news = createMarketNews({ state, bus, helpers: {} });
    const longText = 'TRAGEDY AT HELIOS: RELIEF FREIGHTER LOST WITH ALL HANDS — CONVOY LANES CLOSED';
    bus.emit('news:publish', { text: 'Earlier cited headline', source: 'UI-REVIEW-7', sourceRef: 'ui-review-7:1', eventId: 'ui-review-7:1' });
    bus.emit('news:publish', { text: longText, source: 'UI-REVIEW-7', sourceRef: 'ui-review-7:2', eventId: 'ui-review-7:2' });

    const shown = news.getLog()[0].text;
    const fullWidth = shown.length * 8;
    const overflowPx = fullWidth - ticker.clientWidth;
    const expected = Math.max(7000, Math.ceil((0.35 + tickerScrollDuration(overflowPx)) * 1000) + 1500);
    assert.ok(overflowPx > 0, 'the headline overflows the 288 px tape');
    assert.ok(expected > 7000, 'a long scrolling headline needs longer than the 7 s floor');
    assert.equal(timers.size, 1, 'two headlines schedule one rotation timer');
    const timer = [...timers.values()][0];
    assert.equal(timer.ms, expected,
      `the rotation timer (${timer.ms} ms) waits at least the scroll dwell (${expected} ms)`);

    // Reduced motion shows the truncated line with no scroll, so the 7 s floor stands.
    state.settings.video.motionReduce = true;
    news.render();
    const reducedTimer = [...timers.values()][0];
    assert.equal(reducedTimer.ms, 7000, 'reduced motion keeps the 7 s dwell');
  } finally {
    news?.destroy();
    if (originalDocument === undefined) delete globalThis.document; else globalThis.document = originalDocument;
    if (originalWindow === undefined) delete globalThis.window; else globalThis.window = originalWindow;
  }
});

test('UI-REVIEW-7 phone sheet: the open sheet rule forces #hud opacity 1 for a dimmed HUD', () => {
  const ruleMatch = MOBILE_FLIGHT_LAYOUT_CSS.match(
    /:root\[data-sf-mobile="1"\]\[data-sf-mobile-flight="1"\]\[data-mission-details\]\[data-mission-details\] #hud\s*\{([^}]+)\}/,
  );
  assert.ok(ruleMatch, 'the phone sheet-open rule exists in the live layout CSS');
  const rule = ruleMatch[1];
  assert.match(rule, /z-index:\s*auto!important/, 'the open sheet still yields the HUD layer');
  assert.match(rule, /opacity:\s*1!important/,
    'an open sheet keeps #hud at opacity 1 so HUD opacity cannot trap the sheet under the deck');
});

test('UI-REVIEW-7 utility chips: the chip height is declared on the skin root, not only inside #hud', () => {
  const root = VISOR_HUD_CSS.match(/(?:^|\n)body\[data-hud-skin="orrery"\]\s*\{([^}]*--sf-utility-chip-h[^}]*)\}/);
  assert.ok(root, 'the skin root declares --sf-utility-chip-h and --sf-utility-chip-pad');
  assert.match(root[1], /--sf-utility-chip-h:\s*calc\(46px \* var\(--sf-text-scale, 1\)\)/);
  assert.match(root[1], /--sf-utility-chip-pad:\s*calc\(14px \* var\(--sf-text-scale, 1\)\)/);
  assert.doesNotMatch(VISOR_HUD_CSS, /body\[data-hud-skin="orrery"\] #hud\s*\{[^}]*--sf-utility-chip-h/,
    'the variable is not scoped only to #hud, so stage-mounted cards inherit the same value');
  assert.match(VISOR_HUD_CSS, /top:calc\(31px \+ var\(--sf-utility-chip-h, 46px\)/,
    'the prompt deck consumes the inherited variable');
});

function defaultBindingCodes() {
  const codes = new Set();
  for (const list of Object.values(DEFAULTS.SCHEMES)) {
    for (const binding of Object.values(list)) {
      for (const code of Array.isArray(binding) ? binding : [binding]) if (code) codes.add(code);
    }
  }
  for (const list of Object.values(DEFAULTS.BINDINGS)) {
    for (const code of Array.isArray(list) ? list : [list]) if (code) codes.add(code);
  }
  return [...codes];
}

function assertHonestLabels(labelByCode, layoutName) {
  const seen = new Map();
  for (const [code, label] of labelByCode) {
    if (/^\p{L}$/u.test(label)) {
      assert.equal(label, label.toUpperCase(), `${layoutName}: ${code} prints uppercase "${label}"`);
      assert.ok(!seen.has(label), `${layoutName}: "${label}" is printed by both ${seen.get(label)} and ${code}`);
      seen.set(label, code);
    }
  }
}

test('UI-REVIEW-7 layout labels: Dvorak and AZERTY print uppercase letters with no duplicate letter for two keys', async (t) => {
  t.after(() => readKeyboardLayout(null));
  const state = { settings: { controls: {}, gameplay: {} }, mode: 'flight', ui: {} };
  const codes = defaultBindingCodes();

  const dvorak = new Map([
    ['KeyW', ','], ['KeyS', 'o'], ['KeyD', 'e'], ['KeyA', 'a'], ['KeyX', 'q'], ['KeyQ', "'"],
    ['KeyC', 'j'], ['KeyG', 'i'], ['KeyV', 'k'], ['Comma', 'w'], ['Period', 'v'],
  ]);
  await readKeyboardLayout({ getLayoutMap: async () => dvorak });
  assert.equal(formatBindingCode('KeyW'), ',', 'Dvorak forward key prints the comma keycap glyph');
  assert.equal(formatBindingCode('Comma'), 'W', 'Dvorak strafe-left key prints uppercase W');
  assert.equal(formatBindingCode('Period'), 'V', 'Dvorak strafe-right key prints uppercase V');
  assert.equal(resolveActionLabel(state, 'strafeLeft'), 'W');
  assert.equal(resolveActionLabel(state, 'strafeRight'), 'V');
  assert.equal(resolveActionLabel(state, 'forward'), ',/↑');
  assertHonestLabels(codes.map((code) => [code, formatBindingCode(code)]), 'Dvorak');

  const azerty = new Map([
    ['KeyW', 'z'], ['KeyS', 's'], ['KeyD', 'd'], ['KeyA', 'q'], ['KeyX', 'x'], ['KeyQ', 'a'],
    ['KeyC', 'c'], ['KeyG', 'g'], ['KeyV', 'v'], ['Comma', ';'], ['Period', ':'],
  ]);
  await readKeyboardLayout({ getLayoutMap: async () => azerty });
  assert.equal(formatBindingCode('KeyW'), 'Z', 'AZERTY forward key prints uppercase Z');
  assert.equal(formatBindingCode('KeyA'), 'Q', 'AZERTY physical KeyA prints uppercase Q');
  assert.equal(formatBindingCode('KeyQ'), 'A', 'AZERTY physical KeyQ prints uppercase A');
  assert.equal(formatBindingCode('Comma'), ';');
  assert.equal(formatBindingCode('Period'), ':');
  assert.equal(resolveActionLabel(state, 'forward'), 'Z/↑');
  assert.equal(resolveActionLabel(state, 'strafeLeft'), ';');
  assertHonestLabels(codes.map((code) => [code, formatBindingCode(code)]), 'AZERTY');
});
