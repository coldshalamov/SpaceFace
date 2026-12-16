import test from 'node:test';
import assert from 'node:assert/strict';
import { createTitleInput } from '../src/ui/titleEntry.js';
import { installDom } from './helpers/mini-dom.mjs';

function rig() {
  const log = [];
  class KeyboardEvent { constructor(type, init) { this.type = type; Object.assign(this, init); } }
  const button = (name) => ({
    name,
    matches: () => true,
    click: () => log.push(`click:${name}`),
    focus: () => { doc.activeElement = button.byName[name]; },
    dispatchEvent: (event) => { log.push(`${event.type}:${event.key}@${name}`); return true; },
  });
  button.byName = {};
  const doc = { activeElement: null, body: {}, defaultView: { KeyboardEvent }, querySelector: () => button.byName.swarm };
  for (const n of ['swarm', 'adventure']) button.byName[n] = button(n);
  let pads = [];
  const nav = { getGamepads: () => pads };
  const pad = (buttons = [], axes = [0, 0]) => ({ index: 0, connected: true, axes,
    buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: buttons.includes(i) })) });
  return { log, doc, nav, setPads: (p) => { pads = p; }, pad, button: button.byName };
}

test('a fresh A or Start press clicks the focused title control, a held one does not', () => {
  const r = rig();
  const title = createTitleInput({ document: r.doc, window: { navigator: r.nav } });
  r.doc.activeElement = r.button.swarm;
  r.setPads([r.pad([0])]);
  title.poll(0);                       // held when polling began: not a press
  title.poll(16);
  assert.deepEqual(r.log, []);
  r.setPads([r.pad([])]); title.poll(32);
  r.setPads([r.pad([0])]); title.poll(48);
  assert.deepEqual(r.log, ['click:swarm']);
  title.poll(64);                      // still held: no second click
  r.setPads([r.pad([])]); title.poll(80);
  r.setPads([r.pad([9])]); title.poll(96);
  assert.deepEqual(r.log, ['click:swarm', 'click:swarm']);
});

test('d-pad and left stick move focus on the edge, then repeat after 360 ms every 120 ms', () => {
  const r = rig();
  const title = createTitleInput({ document: r.doc, window: { navigator: r.nav } });
  r.doc.activeElement = r.button.swarm;
  r.setPads([r.pad()]); title.poll(0);
  r.setPads([r.pad([13])]); title.poll(100);
  assert.deepEqual(r.log, ['keydown:ArrowDown@swarm']);
  title.poll(300); title.poll(450);
  assert.equal(r.log.length, 1, 'no repeat inside the initial delay');
  title.poll(470);
  assert.equal(r.log.length, 2);
  title.poll(600);
  assert.equal(r.log.length, 3);
  r.setPads([r.pad([], [0, -0.9])]); title.poll(700);
  assert.equal(r.log.at(-1), 'keydown:ArrowUp@swarm', 'the left stick is the same edge as the d-pad');
});

test('d-pad left/right and the left stick x move focus sideways', () => {
  const r = rig();
  const title = createTitleInput({ document: r.doc, window: { navigator: r.nav } });
  r.doc.activeElement = r.button.swarm;
  r.setPads([r.pad([14])]); title.poll(0);    // held when polling began: not a step
  title.poll(100);
  assert.deepEqual(r.log, []);
  r.setPads([r.pad()]); title.poll(150);
  r.setPads([r.pad([15])]); title.poll(200);
  assert.deepEqual(r.log, ['keydown:ArrowRight@swarm']);
  r.setPads([r.pad([14])]); title.poll(300);
  assert.deepEqual(r.log, ['keydown:ArrowRight@swarm', 'keydown:ArrowLeft@swarm']);
  r.setPads([r.pad([], [0.9, 0])]); title.poll(400);
  assert.equal(r.log.at(-1), 'keydown:ArrowRight@swarm', 'the left stick x is the same edge as the d-pad');
  r.setPads([r.pad([], [-0.9, 0])]); title.poll(500);
  assert.equal(r.log.at(-1), 'keydown:ArrowLeft@swarm');
});

test('a held horizontal direction repeats after 360 ms, then every 120 ms, and stops on release', () => {
  const r = rig();
  const title = createTitleInput({ document: r.doc, window: { navigator: r.nav } });
  r.doc.activeElement = r.button.swarm;
  r.setPads([r.pad()]); title.poll(0);
  r.setPads([r.pad([15])]); title.poll(100);
  assert.deepEqual(r.log, ['keydown:ArrowRight@swarm']);
  title.poll(300);
  assert.equal(r.log.length, 1, 'no repeat inside the initial delay');
  title.poll(460);
  assert.equal(r.log.length, 2);
  title.poll(580);
  assert.equal(r.log.length, 3);
  r.setPads([r.pad()]); title.poll(700);
  title.poll(900); title.poll(1100);
  assert.equal(r.log.length, 3, 'no stale step after the direction is released');
});

test('vertical wins while both are pressed and hands over the moment it releases', () => {
  const r = rig();
  const title = createTitleInput({ document: r.doc, window: { navigator: r.nav } });
  r.doc.activeElement = r.button.swarm;
  r.setPads([r.pad()]); title.poll(0);
  r.setPads([r.pad([13, 15])]); title.poll(100);
  assert.deepEqual(r.log, ['keydown:ArrowDown@swarm']);
  r.setPads([r.pad([15])]); title.poll(120);
  assert.deepEqual(r.log, ['keydown:ArrowDown@swarm', 'keydown:ArrowRight@swarm']);
});

test('releasing a vertical press leaves no direction behind to repeat', () => {
  const r = rig();
  const title = createTitleInput({ document: r.doc, window: { navigator: r.nav } });
  r.doc.activeElement = r.button.swarm;
  r.setPads([r.pad()]); title.poll(0);
  r.setPads([r.pad([12])]); title.poll(100);
  assert.deepEqual(r.log, ['keydown:ArrowUp@swarm']);
  r.setPads([r.pad()]); title.poll(200);
  title.poll(600); title.poll(700); title.poll(800);
  assert.equal(r.log.length, 1, 'a released press never repeats');
});

test('with nothing focused a press or a move focuses the first control; stop() ends it', () => {
  const r = rig();
  const title = createTitleInput({ document: r.doc, window: { navigator: r.nav } });
  r.setPads([r.pad()]); title.poll(0);
  r.setPads([r.pad([12])]); title.poll(16);
  assert.equal(r.doc.activeElement, r.button.swarm);
  title.stop();
  r.setPads([r.pad([0])]); title.poll(32); title.poll(48);
  assert.deepEqual(r.log, []);
  assert.equal(title.isStopped(), true);
});

test('no gamepad API or a throwing one is silent', () => {
  const r = rig();
  const a = createTitleInput({ document: r.doc, window: { navigator: {} } });
  a.poll(0); a.poll(16);
  const b = createTitleInput({ document: r.doc, window: { navigator: { getGamepads() { throw new Error('blocked'); } } } });
  b.poll(0);
  assert.deepEqual(r.log, []);
});

// Real title markup through the real screen (same MiniDOM harness pattern as
// test/title-door-ladder.test.mjs): the title's first control must be the
// title's lit primary, scoped to [data-screen="mainMenu"].
function makeTitleCtx(registered) {
  const listeners = new Map();
  const manager = {
    hasScreen: (id) => registered.has(id),
    pushScreen: (id) => { manager.pushed.push(id); },
    syncVisibility() {},
    pushed: [],
  };
  return {
    manager,
    ctx: {
      screenManager: manager,
      state: { mode: 'menu', settings: {} },
      registry: { get: () => null },
      bus: {
        emit(name, payload) { for (const fn of listeners.get(name) || []) fn(payload); },
        on(name, fn) {
          if (!listeners.has(name)) listeners.set(name, []);
          listeners.get(name).push(fn);
          return () => {};
        },
      },
    },
  };
}

function giveLayout(doc) {
  const create = doc.createElement;
  doc.createElement = (tag) => {
    const node = create(tag);
    node.dataset = new Proxy({}, {
      set(target, prop, value) {
        target[prop] = value;
        node.attributes['data-' + String(prop).replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())] = String(value);
        return true;
      },
    });
    node.style.removeProperty = (name) => { delete node.style[name]; };
    node.getClientRects = () => {
      for (let n = node; n && n.nodeType === 1; n = n.parentNode) if (n.hasAttribute('hidden')) return [];
      return [{}];
    };
    return node;
  };
}

async function mountTitle(registered) {
  const dom = installDom();
  giveLayout(dom.document);
  const savedWindow = globalThis.window;
  globalThis.window = { addEventListener() {}, removeEventListener() {}, innerWidth: 1600, innerHeight: 900, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
  dom.document.addEventListener = () => {};
  dom.document.removeEventListener = () => {};
  const { mainMenuScreen } = await import('../src/ui/screens/mainMenu.js');
  const root = dom.document.createElement('div');
  dom.document.body.appendChild(root);
  const { ctx, manager } = makeTitleCtx(registered);
  mainMenuScreen.mount(root, ctx);
  mainMenuScreen.onShow(ctx);
  return {
    dom, root, ctx, manager, screen: mainMenuScreen,
    done() { mainMenuScreen.onHide(); mainMenuScreen.dispose(); dom.restore(); globalThis.window = savedWindow; },
  };
}

const ALL_SCREENS = ['newGame', 'saveLoad', 'settings', 'help', 'sandbox', 'raceBoard', 'physicsVenues', 'crucible'];

const realPad = (buttons = []) => ({ index: 0, connected: true, axes: [0, 0],
  buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: buttons.includes(i) })) });

test('real title: a d-pad edge with nothing focused lands on the lit primary inside the title, never a stray earlier button', async (t) => {
  const h = await mountTitle(new Set(ALL_SCREENS));
  t.after(() => h.done());
  const doc = h.dom.document;
  const swarm = doc.querySelector('[data-screen="mainMenu"] [data-action="swarm"]');
  assert.ok(swarm, 'the real swarm door is mounted');
  assert.ok(swarm.classList.contains('dp-lit__item--primary'), 'the live render stamped swarm as the lit primary (no save in this ctx)');
  // A stray control earlier in the body, outside the title. The old global
  // selector focused this one; the scoped title must never.
  const decoy = doc.createElement('button');
  decoy.setAttribute('data-action', 'outside');
  doc.body.insertBefore(decoy, h.root);
  assert.ok(doc.querySelector('button[data-action]') === decoy, 'the decoy is document-first, so the old selector takes it');
  doc.activeElement = null; // blurred: nothing focused
  let pads = [realPad()];
  const title = createTitleInput({ document: doc, window: { navigator: { getGamepads: () => pads } } });
  title.poll(0); // arm: records what is already held
  pads = [realPad([13])]; // d-pad down edge
  title.poll(16);
  // Boolean form, not assert.equal on the nodes: a failed node equality makes
  // node format the whole circular MiniDOM graph and appears to hang.
  assert.ok(doc.activeElement === swarm, 'focus lands on the title primary door, got data-action=' + doc.activeElement?.getAttribute?.('data-action'));
  assert.ok(doc.activeElement !== decoy, 'focus never lands on the stray button outside the title');
});

test('with no title mounted a d-pad edge focuses nothing outside the title', () => {
  const dom = installDom();
  try {
    const doc = dom.document;
    const decoy = doc.createElement('button');
    decoy.setAttribute('data-action', 'outside');
    doc.body.appendChild(decoy);
    doc.activeElement = null;
    let pads = [realPad()];
    const title = createTitleInput({ document: doc, window: { navigator: { getGamepads: () => pads } } });
    title.poll(0);
    pads = [realPad([13])];
    title.poll(16);
    assert.ok(doc.activeElement === null, 'no title mounted: nothing is focused, got data-action=' + doc.activeElement?.getAttribute?.('data-action'));
  } finally {
    dom.restore();
  }
});
