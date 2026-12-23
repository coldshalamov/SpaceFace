// Every Deckplate module ships its CSS as a template literal, and this repo writes prose comments
// with markdown quoting. One backtick inside that template ends the string and takes the module
// with it. It has happened three times in this tree — twice in a shader comment, twice in this
// layer — and the third time got past a parity check, because a quoted phrase has TWO backticks,
// balances, and still ends the template and reopens it around live JS.
//
// So the rule is positional, not a count: inside a CSS template there are no backticks at all,
// except the `${...}` interpolations the module deliberately uses. Ordinary JS elsewhere in the
// file (icons.js builds markup with template literals) is none of this test's business.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBus } from '../src/core/eventBus.js';
import { slotCountForCargoCap } from '../src/data/cargoSlots.js';
import { economy } from '../src/systems/economy.js';
import { playMechanical, stopMechanical, withScreenTransition } from '../src/ui/deckplate/transition.js';
import { createStationApp } from '../src/ui/station/stationApp.js';
import { installDom } from './helpers/mini-dom.mjs';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'ui', 'deckplate');
const FENCE = '`';
const OPENS = new RegExp(`^export const [A-Z0-9_]+ = ${FENCE}$`);

test('no Deckplate CSS template holds a stray backtick', () => {
  const files = readdirSync(DIR).filter((name) => name.endsWith('.js'));
  assert.ok(files.length >= 6, 'the deckplate layer should have its modules');
  const strays = [];
  for (const name of files) {
    const lines = readFileSync(join(DIR, name), 'utf8').split('\n');
    let inside = false;
    lines.forEach((line, i) => {
      const trimmed = line.trim();
      if (!inside) { if (OPENS.test(trimmed)) inside = true; return; }
      if (trimmed === `${FENCE};`) { inside = false; return; }
      // `${...}` is the one legal use inside a CSS template: the module splicing in a constant.
      const bare = line.replaceAll(`${FENCE}$` + '{', '').replaceAll(FENCE + ';', '');
      if (bare.includes(FENCE)) strays.push(`${name}:${i + 1}  ${trimmed.slice(0, 70)}`);
    });
    assert.equal(inside, false, `${name} never closes a CSS template it opened`);
  }
  assert.deepEqual(strays, [], 'a backtick inside a CSS template ends the template');
});

test('the whole system still parses and carries its primitives', async () => {
  const DECKPLATE_CSS = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'styles', 'deckplate.generated.css'), 'utf8');
  for (const cls of ['dp-frame', 'dp-title__name', 'dp-menu__item', 'dp-field__slot',
    'dp-table__row', 'dp-work', 'dp-plate', 'dp-etch', 'dp-lamp', 'dp-logotype', 'dp-monogram']) {
    assert.ok(DECKPLATE_CSS.includes(`.${cls}`), `${cls} is missing from the combined sheet`);
  }
  // A truncated template loses its tail, and a tail of CSS is a pile of unclosed braces. This is
  // the check that would have caught the shape the parity count missed.
  const opens = (DECKPLATE_CSS.match(/\{/g) || []).length;
  const closes = (DECKPLATE_CSS.match(/\}/g) || []).length;
  assert.equal(opens, closes, 'the combined sheet has unbalanced braces — a template was cut short');
  // One system, one root: no module may declare a competing prefix.
  for (const stray of ['--k-s:', '--sf-you:', '--fh-ground:']) {
    assert.ok(!DECKPLATE_CSS.includes(stray), `Deckplate must not declare ${stray}`);
  }
});

/* --- the mechanical envelope -------------------------------------------------------------------- */

const KINDS = ['enter', 'back', 'select', 'confirm', 'refuse', 'leave', 'stroke', 'accent'];

/** Give every element this page creates a recording animate(). */
function recordMotion(document) {
  const calls = [];
  const animateOn = (node) => {
    node.animate = (frames, options) => {
      const animation = {
        frames, options, node, cancelled: 0, onfinish: null, oncancel: null,
        addEventListener() {},
        cancel() { this.cancelled += 1; this.oncancel?.(); },
        finish() { this.onfinish?.(); },
      };
      calls.push(animation);
      return animation;
    };
    return node;
  };
  const create = document.createElement;
  document.createElement = (tag) => animateOn(create(tag));
  document.documentElement.classList.remove('sf-reduce-motion');
  return { calls, animateOn };
}

test('each answer has its own shape, inside its time envelope', (t) => {
  const dom = installDom();
  t.after(() => dom.restore());
  const { calls } = recordMotion(dom.document);
  for (const kind of KINDS) playMechanical(dom.document.createElement('div'), kind);
  assert.equal(new Set(calls.map((c) => JSON.stringify(c.frames))).size, KINDS.length,
    'select, confirm, refuse and leave never share a movement');
  const ms = Object.fromEntries(KINDS.map((kind, i) => [kind, calls[i].options.duration]));
  assert.ok(ms.enter >= 100 && ms.enter <= 160, 'entry is 100-160 ms');
  for (const kind of ['select', 'confirm', 'refuse']) assert.ok(ms[kind] >= 60 && ms[kind] <= 100, `${kind} is 60-100 ms`);
  assert.ok(ms.leave < ms.enter, 'leaving is shorter than entering');
  for (const call of calls) {
    for (const frame of call.frames) {
      for (const prop of Object.keys(frame)) {
        assert.ok(['translate', 'scale', 'opacity', 'offset'].includes(prop), `${prop} would cost layout or paint`);
      }
    }
  }
});

test('an interrupted envelope settles exactly once, and no late callback survives it', (t) => {
  const dom = installDom();
  t.after(() => dom.restore());
  const { calls } = recordMotion(dom.document);
  const part = dom.document.createElement('div');
  const settled = [];
  const first = playMechanical(part, 'select', { onSettled: () => settled.push('first') });
  playMechanical(part, 'confirm', { onSettled: () => settled.push('second') });
  assert.deepEqual(settled, ['first'], 'a second press finishes the first movement at once');
  assert.equal(calls[0].cancelled, 1);
  first();
  calls[0].finish();
  assert.deepEqual(settled, ['first'], 'the stale movement cannot settle twice or stop the new one');
  assert.equal(calls[1].cancelled, 0);
  stopMechanical(part);
  stopMechanical(part);
  calls[1].finish();
  assert.deepEqual(settled, ['first', 'second']);
});

test('reduced motion, a hidden page and an engine without animations all swap directly', (t) => {
  const dom = installDom();
  t.after(() => dom.restore());
  const { document } = dom;
  const bare = document.createElement('div');
  const { calls } = recordMotion(document);
  let settled = 0;
  const onSettled = () => { settled += 1; };
  playMechanical(bare, 'leave', { onSettled });
  assert.equal(settled, 1, 'no animate()');
  const throwing = document.createElement('div');
  throwing.animate = () => { throw new TypeError('pseudoElement is not supported'); };
  playMechanical(throwing, 'leave', { onSettled });
  assert.equal(settled, 2, 'a refusing engine');
  document.hidden = true;
  playMechanical(document.createElement('div'), 'leave', { onSettled });
  assert.equal(settled, 3, 'a hidden page');
  document.hidden = false;
  document.documentElement.classList.add('sf-reduce-motion');
  playMechanical(document.createElement('div'), 'leave', { onSettled });
  assert.equal(settled, 4, 'reduced motion');
  assert.equal(calls.length, 0, 'none of them moved anything');
});

test('a screen change is complete before its frame moves, and never snapshots the page', (t) => {
  const dom = installDom();
  t.after(() => dom.restore());
  const { calls } = recordMotion(dom.document);
  dom.document.startViewTransition = () => assert.fail('a full-page snapshot delays the swap');
  const frame = dom.document.createElement('div');
  let changes = 0;
  withScreenTransition(() => { changes += 1; assert.equal(calls.length, 0, 'state first, picture second'); }, 'push', frame);
  assert.equal(changes, 1);
  assert.equal(calls.length, 1);
  withScreenTransition(() => { changes += 1; assert.equal(calls[0].cancelled, 1, 'the old movement is gone first'); }, 'pop', frame);
  assert.equal(changes, 2);
  assert.notDeepEqual(calls[0].frames, calls[1].frames, 'forward and back read apart');
});

/* --- the station's market, through the real economy owner ---------------------------------------- */

const SID = 'station_helios';
const ORE = 'cmdty_ore_iron';

function mountMarket(t) {
  const dom = installDom();
  const { document } = dom;
  document.addEventListener = () => {};
  document.removeEventListener = () => {};
  document.hidden = false;
  const previousWindow = globalThis.window;
  globalThis.window = {
    innerWidth: 1600, innerHeight: 900, devicePixelRatio: 1,
    addEventListener() {}, removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  const state = {
    meta: { seed: 4242 }, simTime: 600, mode: 'flight',
    player: {
      credits: 5000,
      // The slots are the hold; items is only their mirror, and a sale settles out of the slots.
      cargo: {
        slots: [{ commodityId: ORE, qty: 6 }], slotCount: slotCountForCargoCap(40),
        items: { [ORE]: 6 }, capVolume: 40, capMass: 60, usedVolume: 6,
      },
      ownedShips: [{ defId: 'ship_kestrel', fittings: [] }], activeShipIndex: 0,
      stats: {}, hints: {}, tradeLedger: [], tradeLots: {}, marketMemory: {},
    },
    factions: {}, world: { currentSectorId: 'sector_helios_prime' },
    ui: { docked: true, dockedStationId: SID, trackedMissionId: null },
    missions: { active: [], completed: [] }, story: { persistentCargo: [], flags: {} },
    economy: { markets: {}, marketIntel: {} }, entities: new Map(), entityList: [],
    settings: { video: {}, gameplay: {}, audio: {}, controls: {} }, nav: {}, input: { actions: {} },
  };
  const bus = createBus();
  const owner = Object.create(economy);
  owner.state = state;
  owner.bus = bus;
  owner.ctx = { state, bus };
  owner.ensureMarket(SID);
  const root = document.createElement('div');
  document.body.appendChild(root);
  const app = createStationApp(root, {
    state, bus, registry: { get: (name) => (name === 'economy' ? owner : null) },
    screenMemory: { read: () => null, write() {}, get: () => null, set() {} },
  }, {});
  t.after(() => {
    app.onHide();
    app.dispose();
    dom.restore();
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  });
  app.onShow();
  bus.emit('station:navigate', { destination: 'market' });
  assert.equal(root.dataset.operation, 'market');

  // The mini page has no layout, so the market's rows are given the boxes a desktop window has.
  const boxes = {
    'sx-mkt-browser__rail': [0, 100, 600, 700], 'sx-mkt-row': [0, 200, 600, 230],
    'sx-mkt-row__sell': [400, 200, 460, 230],
  };
  const measured = (node) => {
    if (!node || node.measured) return node;
    node.measured = true;
    node.getBoundingClientRect = () => {
      const [left, top, right, bottom] = boxes[Object.keys(boxes).find((cls) => node.classList.contains(cls))] || [0, 0, 0, 0];
      return { left, top, right, bottom, width: right - left, height: bottom - top };
    };
    const all = node.querySelectorAll.bind(node);
    const up = node.closest.bind(node);
    node.querySelectorAll = (selector) => all(selector).map(measured);
    node.closest = (selector) => measured(up(selector));
    return node;
  };
  const body = measured(root.querySelector('.sx-screen__body'));
  const motion = recordMotion(document);
  motion.animateOn(body);
  return { app, root, body, state, bus, owner, ...motion };
}

test('a refused sale gives one remedy and draws nothing; a settled sale draws one stroke, once', (t) => {
  const h = mountMarket(t);
  const strokes = () => h.root.querySelectorAll('.orr-mkt-stroke');
  const drawn = () => h.calls.filter((c) => c.node.className === 'orr-mkt-stroke');
  const receipt = h.root.querySelector('.sx-receipt');

  const credits = h.state.player.credits;
  const held = h.state.player.cargo.items[ORE];
  h.state.player.cargo.items[ORE] = 0;
  assert.deepEqual(h.owner.handleTrade(ORE, 'sell', 1), { ok: false, reason: 'no_cargo' });
  assert.equal(h.app.el.dataset.acceptedOutcome, 'refused');
  assert.equal(h.state.player.credits, credits, 'a refusal moves no money');
  assert.match(receipt.textContent, /Not Sold/, 'the receipt head is title-cased like every other');
  assert.match(receipt.textContent, /Pick a good that is in your hold/, 'one thing the pilot can do about it');
  assert.equal(drawn().length, 0, 'no receipt stroke for a trade that did not happen');

  h.state.player.cargo.items[ORE] = held;
  const sold = h.owner.handleTrade(ORE, 'sell', 1, { intentId: 'market:test:1' });
  assert.equal(sold.ok, true);
  assert.equal(h.app.el.dataset.acceptedOutcome, 'accepted');
  assert.match(receipt.textContent, /Sold/);
  assert.equal(h.state.player.credits, credits + sold.total, 'dealer and helm agree on the cash');
  assert.equal(h.state.player.cargo.items[ORE], held - 1, 'and the hold on the cargo');
  assert.equal(strokes().length, 1, 'one stroke, after the settlement');
  assert.equal(strokes()[0].getAttribute('aria-hidden'), 'true');
  assert.equal(drawn().length, 1);

  // The same press again is the same intent: the owner pays once and nothing is drawn again.
  h.owner.handleTrade(ORE, 'sell', 1, { intentId: 'market:test:1' });
  assert.equal(h.state.player.credits, credits + sold.total);
  assert.equal(drawn().length, 1);

  drawn()[0].finish();
  assert.equal(strokes().length, 0, 'the stroke takes its element with it');
});

test('leaving the market takes its stroke along, and reopening replays nothing', (t) => {
  const h = mountMarket(t);
  const drawn = () => h.calls.filter((c) => c.node.className === 'orr-mkt-stroke');
  assert.equal(h.owner.handleTrade(ORE, 'sell', 1, { intentId: 'market:test:2' }).ok, true);
  assert.equal(drawn().length, 1);
  h.bus.emit('station:navigate', { destination: 'concourse' });
  assert.equal(h.root.dataset.operation, 'concourse', 'the destination is live in the same call');
  assert.equal(h.root.querySelectorAll('.orr-mkt-stroke').length, 0);
  assert.equal(drawn()[0].cancelled, 1);
  h.bus.emit('station:navigate', { destination: 'market' });
  assert.equal(h.root.dataset.operation, 'market');
  assert.equal(drawn().length, 1, 'no stale receipt on the way back');
  h.app.onHide();
  const frame = h.calls.filter((c) => c.node === h.body).at(-1);
  assert.equal(frame.cancelled, 1, 'a hidden station keeps nothing moving');
});
