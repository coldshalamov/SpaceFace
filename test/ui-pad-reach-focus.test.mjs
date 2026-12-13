// CX-fh2-fix-ui-pad-reach — two pad-focus losses on the ordinary route:
// (1) Adventure setup: the closed Options <summary> was never in the pad focus list, so a
//     controller player could not open difficulty / pilot name+seed / first-flight at all.
// (2) Load Game: the save:slotsValidated receipt repaints the slot list, detaching the
//     focused row, and focus fell to <body> instead of the same slot's replacement row.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createLaneSystemFacade } from '../src/runtime/laneSystemFacades.js';
import { listGamepadFocusables } from '../src/ui/input.js';
import { newGameScreen } from '../src/ui/screens/newGame.js';
import { saveLoadScreen } from '../src/ui/screens/saveLoad.js';
import { fakeDom, findAll } from './helpers/fake-dom.mjs';

// ---- (1) New Game: the mounted setup's Options summary is a pad stop ----------------------
// The environment is the cam-ui-truth mount stub, plus the one browser behaviour a summary
// owns natively: a click on the first summary toggles its <details>. Pad A is a click on
// the focused element (input.js activateFocused), so this is the activation a pad sends.
function withNewGameDom(fn) {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevRO = globalThis.ResizeObserver;
  const prevMO = globalThis.MutationObserver;
  const prevGcs = globalThis.getComputedStyle;
  const doc = fakeDom();
  const baseCreate = doc.createElement;
  doc.createElement = (tag) => {
    const node = baseCreate(tag);
    node.ownerDocument = doc;
    node.offsetWidth = 120;
    node.offsetHeight = 28;
    node.offsetTop = 0;
    node.clientWidth = 400;
    node.clientHeight = 400;
    node.scrollHeight = 400;
    node.scrollTop = 0;
    let rawInnerHtml = '';
    Object.defineProperty(node, 'innerHTML', {
      get: () => rawInnerHtml,
      set(val) {
        rawInnerHtml = String(val);
        node.children = [];
        if (rawInnerHtml.includes('orr-hrig__verb')) {
          const span = doc.createElement('span');
          span.className = 'orr-hrig__verb';
          node.appendChild(span);
        }
      },
    });
    node.getBoundingClientRect = () => ({ left: 0, top: 0, width: 120, height: 28, right: 120, bottom: 28 });
    node.getClientRects = () => [{ width: 120, height: 28 }];
    node.scrollTo = () => {};
    node.remove = () => {
      if (node.parentNode && node.parentNode.children) {
        node.parentNode.children = node.parentNode.children.filter((c) => c !== node);
      }
      node.parentNode = null;
    };
    node.removeChild = (child) => {
      if (node.children) node.children = node.children.filter((c) => c !== child);
      if (child) child.parentNode = null;
      return child;
    };
    node.removeEventListener = (name, cb) => {
      if (node.listeners && node.listeners[name]) {
        node.listeners[name] = node.listeners[name].filter((x) => x !== cb);
      }
    };
    const matchesSel = (el, sel) => {
      if (!el || !sel) return false;
      if (sel.startsWith('.')) return !!(el.classList && el.classList.contains(sel.slice(1)));
      if (sel.startsWith('#')) return el.id === sel.slice(1);
      if (sel === '[data-sfs]') return Boolean(el.attributes?.['data-sfs'] !== undefined);
      return String(el.tagName || '').toLowerCase() === sel.toLowerCase();
    };
    node.prepend = (...kids) => {
      for (let i = kids.length - 1; i >= 0; i--) {
        kids[i].parentNode = node;
        node.children.unshift(kids[i]);
      }
    };
    node.querySelectorAll = (sel) => {
      const parts = String(sel).split(',').map((s) => s.trim()).filter(Boolean);
      const out = [];
      const walk = (n) => {
        for (const ch of n.children || []) {
          if (parts.some((p) => matchesSel(ch, p))) out.push(ch);
          walk(ch);
        }
      };
      walk(node);
      return out;
    };
    node.querySelector = (sel) => node.querySelectorAll(sel)[0] || null;
    if (!node.insertAdjacentHTML) node.insertAdjacentHTML = () => {};
    if (String(tag).toLowerCase() === 'summary') {
      node.addEventListener('click', () => {
        const details = node.parentNode;
        if (details && String(details.tagName).toLowerCase() === 'details' && details.children[0] === node) {
          details.open = !details.open;
        }
      });
    }
    return node;
  };
  doc.createElementNS = (_, tag) => doc.createElement(tag);
  doc.createTextNode = (t) => { const n = doc.createElement('#text'); n.textContent = String(t); return n; };
  globalThis.document = doc;
  globalThis.window = { innerWidth: 1280, innerHeight: 720, addEventListener() {}, removeEventListener() {} };
  globalThis.getComputedStyle = () => ({ position: 'relative', display: 'block', overflowY: 'auto' });
  globalThis.requestAnimationFrame = undefined;
  globalThis.ResizeObserver = undefined;
  globalThis.MutationObserver = undefined;
  try {
    return fn(doc);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.getComputedStyle = prevGcs;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.ResizeObserver = prevRO;
    globalThis.MutationObserver = prevMO;
  }
}

test('Adventure setup: the closed Options summary is in the pad focus list, its folded fields are not until it opens', () => {
  withNewGameDom((doc) => {
    const root = doc.createElement('section');
    const state = createGameState(42);
    const screen = Object.create(newGameScreen);
    screen.mount(root, { state, bus: { on: () => () => {}, emit() {} }, registry: { get: () => null } });
    try {
      const summary = findAll(root, (n) => String(n.tagName).toLowerCase() === 'summary'
        && String(n.textContent || '').trim() === 'Options')[0];
      assert.ok(summary, 'the mounted setup closes its choices behind an Options summary');
      const details = summary.parentNode;
      assert.ok(details && String(details.tagName).toLowerCase() === 'details', 'the summary heads its details fold');
      assert.equal(details.open || false, false, 'the fold starts closed');

      const folded = findAll(details, (n) => ['button', 'input', 'select'].includes(String(n.tagName).toLowerCase()));
      assert.ok(folded.length > 0, 'difficulty / first-flight / seed controls live inside the fold');

      const closedList = listGamepadFocusables(root);
      assert.ok(closedList.includes(summary), 'a controller player can land on the closed Options summary');
      assert.deepEqual(folded.filter((el) => closedList.includes(el)), [],
        'folded descendants stay out of the pad walk while the fold is closed');

      // Pad A on the focused summary is a click; the browser toggles the fold open.
      summary.click();
      assert.equal(details.open, true, 'one activation opens the Options fold');

      const openList = listGamepadFocusables(root);
      assert.ok(openList.includes(summary), 'the summary stays a pad stop once open');
      assert.ok(folded.some((el) => openList.includes(el)),
        'the folded fields join the pad walk once the fold opens');
    } finally {
      screen.dispose();
    }
  });
});

test('New Game picks its composition once: a touch tablet or laptop lays the desk stage, a phone its own page', async () => {
  // The desk sheet keys off the mark the screen sets here, never off the touch flag, so a touch screen that lays
  // the desk stage also takes the desk rules (without them the hull sat on the stat numbers at 1366x1024).
  const { NEW_GAME_PHONE_CLASS } = await import('../src/ui/orrery/newGameLayouts.js');
  const { PHONE_SHEET_MEDIA } = await import('../src/ui/orrery/mobileScreenLayouts.js');
  const cases = [
    { w: 1366, h: 1024, touch: true, phone: false, why: 'an iPad Pro held landscape' },
    { w: 1920, h: 1080, touch: true, phone: false, why: 'a touch laptop' },
    { w: 1024, h: 600, touch: true, phone: false, why: 'a small tablet held landscape (no phone sheet there)' },
    { w: 1920, h: 1080, touch: false, phone: false, why: 'a desk' },
    { w: 500, h: 800, touch: false, phone: false, why: 'a narrow desk window (no touch, no phone sheet)' },
    { w: 768, h: 1024, touch: true, phone: true, why: 'a tablet held upright (the phone sheet lays it)' },
    { w: 390, h: 844, touch: true, phone: true, why: 'a phone' },
    { w: 844, h: 390, touch: true, phone: true, why: 'a phone held landscape' },
  ];
  const prevMatchMedia = globalThis.matchMedia;
  try { for (const c of cases) {
    // the browser's answer to the phone sheet's own media at this size, under a touch pointer
    globalThis.matchMedia = (query) => ({
      matches: query === PHONE_SHEET_MEDIA && (c.w <= 960 || (c.h <= 540 && c.touch)),
    });
    withNewGameDom((doc) => {
      doc.documentElement = { dataset: c.touch ? { sfMobile: '1' } : {} };
      globalThis.window.innerWidth = c.w;
      globalThis.window.innerHeight = c.h;
      const root = doc.createElement('section');
      const screen = Object.create(newGameScreen);
      screen.mount(root, { state: createGameState(42), bus: { on: () => () => {}, emit() {} }, registry: { get: () => null } });
      try {
        assert.equal(root.classList.contains(NEW_GAME_PHONE_CLASS), c.phone, `${c.why}: phone page ${c.phone}`);
        const scroll = findAll(root, (n) => !!n.classList?.contains('sf-ng-scroll'))[0];
        assert.equal(!!scroll, c.phone, `${c.why}: the one-scroll phone page only where the mark says so`);
        assert.equal(!!screen._diffDial, !c.phone, `${c.why}: the desk stage stands the difficulty scale on end`);
      } finally {
        screen.dispose();
      }
    });
  } } finally {
    globalThis.matchMedia = prevMatchMedia;
  }
});

// ---- (2) Load Game: a slotsValidated repaint restores focus to the same slot row ----------
// The env is the save-validated-cards mount stub, with focus tracked on the document and
// innerHTML clearing children the way a browser does, so a repaint really detaches rows.
function saveDom() {
  const doc = fakeDom(), make = doc.createElement;
  doc.activeElement = null;
  doc.createElement = (tag) => {
    const node = make(tag);
    node.remove = () => {
      if (node.parentNode) {
        const siblings = node.parentNode.children;
        siblings.splice(siblings.indexOf(node), 1);
        node.parentNode = null;
      }
    };
    const asNode = child => typeof child === 'string'
      ? Object.assign(make('#text'), { textContent: child }) : child;
    node.appendChild = child => {
      child = asNode(child); child.remove?.(); child.parentNode = node;
      node.children.push(child); return child;
    };
    node.insertBefore = (child, ref) => {
      child.remove?.(); child.parentNode = node;
      const at = node.children.indexOf(ref);
      node.children.splice(at < 0 ? node.children.length : at, 0, child); return child;
    };
    node.append = (...children) => children.forEach(child => node.appendChild(child));
    node.prepend = (...children) => children.reverse().forEach(child => node.insertBefore(asNode(child), node.firstChild));
    node.replaceChildren = (...children) => {
      for (const child of node.children) child.parentNode = null;
      node.children = []; node.append(...children);
    };
    node.insertAdjacentElement = (_where, child) => node.parentNode?.appendChild(child);
    node.removeEventListener = () => {};
    node.style.removeProperty = name => { delete node.style[name]; };
    node.focus = () => { doc.activeElement = node; };
    Object.defineProperty(node, 'innerHTML', {
      configurable: true,
      get: () => '',
      set: () => { for (const child of node.children) child.parentNode = null; node.children = []; },
    });
    node.querySelectorAll = selector => findAll(node, child => {
      if (child === node) return false;
      if (selector.startsWith('.')) return child.classList?.contains(selector.slice(1));
      return false;
    });
    node.querySelector = selector => node.querySelectorAll(selector)[0] || null;
    node.getContext = () => null;
    return node;
  };
  return doc;
}

test('Load Game: the save:slotsValidated repaint puts focus back on the same slot row', (t) => {
  const keys = ['document', 'localStorage', 'matchMedia', 'Worker'];
  const previous = keys.map(key => Object.getOwnPropertyDescriptor(globalThis, key));
  const doc = saveDom();
  const stored = new Map();
  Object.assign(globalThis, {
    document: doc, Worker: undefined,
    matchMedia: () => ({ matches: true }),
    localStorage: {
      getItem: key => stored.get(key) ?? null,
      setItem: (key, value) => stored.set(key, String(value)),
      removeItem: key => stored.delete(key), clear: () => stored.clear(),
      get length() { return stored.size; }, key: i => [...stored.keys()][i] ?? null,
    },
  });
  t.after(() => {
    saveLoadScreen.dispose?.();
    keys.forEach((key, i) => {
      if (previous[i]) Object.defineProperty(globalThis, key, previous[i]);
      else delete globalThis[key];
    });
  });
  const ctx = { bus: createBus(),
    state: { mode: 'menu', save: { currentSlot: null }, player: { ownedShips: [] },
      settings: { accessibility: { motionReduce: true } } } };
  ctx.registry = { get: createLaneSystemFacade(ctx) };
  const root = doc.createElement('div');
  saveLoadScreen.mount(root, ctx);
  const rows = () => Object.fromEntries(
    findAll(root, node => node.dataset?.id && node.classList?.contains('sf-slot'))
      .map(node => [node.dataset.id, node]));

  const before = rows()['2'];
  assert.ok(before, 'slot 2 row mounts');
  before.focus();
  assert.equal(doc.activeElement, before, 'the player is standing on slot 2');

  // The real receipt the save worker sends when validation finishes (saveSystem.js).
  ctx.bus.emit('save:slotsValidated', { slots: {} });

  const after = rows()['2'];
  assert.ok(after, 'slot 2 row repaints');
  assert.notEqual(after, before, 'the repaint built a replacement row');
  assert.equal(doc.activeElement, after,
    'focus lands back on the replacement slot 2 row, not on <body>');

  // And a repaint while focus sits on a persistent control must not steal it to a row.
  const back = findAll(root, node => node.dataset?.action === 'back')[0];
  assert.ok(back, 'the Back word mounts');
  back.focus();
  ctx.bus.emit('save:slotsValidated', { slots: {} });
  assert.equal(doc.activeElement, back, 'focus on Back survives a repaint untouched');
});
