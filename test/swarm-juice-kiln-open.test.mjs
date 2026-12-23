// Swarm's opener keeps the ladder question and answering verb. Kiln speaks at the clear, and
// the Gauntlet ('scored') keeps its opener. Headless fake DOM; no game boot.
//
// Run: node --test test/swarm-juice-kiln-open.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createAlerts } from '../src/ui/alerts.js';
import {
  swarmJuiceHud,
  swarmRoundAnswer,
  swarmSlamBanner,
} from '../src/ui/swarmJuiceHud.js';
import { KILN_WAGERS, kilnWagerRow } from '../src/data/swarmCourseCast.js';
import { kilnBreathLine } from '../src/ui/pilotCards.js';

class El {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.parentNode = null;
    this.className = '';
    this.hidden = false;
    this.dataset = {};
    this.style = {};
    this._textContent = '';
    this.attributes = new Map();
    this.isConnected = true;
  }
  get textContent() {
    return this.children.length ? this.children.map((child) => child.textContent).join('') : this._textContent;
  }
  set textContent(value) {
    this._textContent = String(value == null ? '' : value);
    this.children.length = 0;
  }
  appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
  append(...nodes) { for (const node of nodes) this.appendChild(node); }
  remove() {
    if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((x) => x !== this);
    this.parentNode = null;
  }
  removeChild(child) {
    this.children = this.children.filter((x) => x !== child);
    child.parentNode = null;
    return child;
  }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
}

function installDom() {
  const byId = new Map();
  const body = new El('body');
  const head = new El('head');
  const alerts = new El('div');
  alerts.id = 'alerts';
  byId.set('alerts', alerts);
  body.appendChild(alerts);
  globalThis.document = {
    body, head, documentElement: body,
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => new El(tag),
  };
  return { body, head, alerts };
}

function floorPills(alerts) {
  return alerts.children.filter((child) => String(child.className).includes('sf-alert--floor'));
}

test('round one saves Kiln’s line for the clear while keeping the ladder question', () => {
  const banner = swarmSlamBanner({ wave: 1, arenaId: 'helios_core' });
  assert.equal(banner.kiln, null);
  assert.equal(banner.sub, swarmRoundAnswer(1, 'helios_core').question);
  assert.equal(banner.answer.verb, 'rope');
  assert.equal(swarmSlamBanner({ wave: 2, arenaId: 'helios_core' }).kiln, null,
    'a later ladder card stays the question and its key');
});

test('the round-one card draws the ladder question and the answering verb', () => {
  installDom();
  const handlers = new Map();
  const bus = { on: (event, fn) => { handlers.set(event, fn); return () => handlers.delete(event); } };
  const state = {
    simTime: 10, mode: 'flight', settings: {}, ui: {},
    run: { kind: 'survival', phase: 'active', ruleset: 'swarm', wave: 1, arenaId: 'helios_core' },
  };
  swarmJuiceHud.init({ state, bus, helpers: {} });
  try {
    const slam = handlers.get('swarm:roundSlam');
    assert.ok(slam, 'the hud listens for the round slam');
    slam({ wave: 1 });
    swarmJuiceHud.update(0.1, state);

    const dom = swarmJuiceHud._dom;
    const question = swarmRoundAnswer(1, 'helios_core');
    assert.equal(dom.slam.hidden, false, 'the round card owns the lane');
    assert.equal(dom.slamKiln.root.hidden, true, 'her line belongs to the clear');
    assert.equal(dom.slamSub.textContent, question.question);
    assert.equal(dom.slamAnswer.hidden, false, 'the answering verb still sits under the question');
  } finally {
    swarmJuiceHud.destroy();
  }
});

test('the first bet is one short line on the course row, spoken only in the breath', () => {
  // The bet's placement (never in flight, never in the round-1 breath) is pinned through the
  // live run owner in test/swarm-kiln-wager.test.mjs; here the opener's own words are pinned:
  // one line per wager, eight words or fewer, the first bet's line word for word. The spoken
  // line is read through the breath's own mouth (kilnBreathLine), so the words pinned here
  // are the words the pilot is shown — not a second copy on the course row.
  const line = kilnWagerRow('clean').line;
  assert.equal(line, 'No hull hits next round. Double Scrap.');
  for (const row of KILN_WAGERS) {
    assert.ok(row.line.split(/\s+/).length <= 8, `Kiln's ${row.id} line fits eight words`);
    assert.equal(kilnBreathLine({ id: row.id, forWave: 3 }), row.line,
      `the breath speaks the course row's ${row.id} line`);
  }
  assert.equal(kilnBreathLine({ id: 'missing', forWave: 3 }), '');
  assert.equal(kilnBreathLine(null), '');
  assert.equal(kilnWagerRow('missing'), null);
});

test('in Swarm the opener stays off the floor; another survival line still surfaces', () => {
  const { alerts } = installDom();
  const bus = createBus();
  const state = {
    simTime: 10,
    run: { kind: 'survival', phase: 'active', ruleset: 'swarm', wave: 1, arenaId: 'helios_core' },
  };
  createAlerts({ bus, state });

  bus.emit('voice:surface', {
    id: 'survival:w1:open',
    channel: 'objective',
    priority: 60,
    kind: 'objective',
    text: 'Wave 1. Ten Wasps inbound.',
    ttl: 6,
  });
  assert.equal(floorPills(alerts).length, 0, 'the round card speaks for the round in Swarm');

  bus.emit('voice:surface', {
    id: 'survival:w1:why',
    channel: 'objective',
    priority: 60,
    kind: 'objective',
    text: 'Ten wasps from the east.',
    ttl: 6,
  });
  const floors = floorPills(alerts);
  assert.equal(floors.length, 1, 'a non-opener survival line still takes the floor');
  assert.equal(floors[0].style.visibility, 'visible', 'the floor is on the glass');
  assert.equal(floors[0]._txt.textContent, 'Ten wasps from the east.');
});

test('a Gauntlet run keeps its opener: the filter is Swarm-only', () => {
  const { alerts } = installDom();
  const bus = createBus();
  const state = {
    simTime: 10,
    run: { kind: 'survival', phase: 'active', ruleset: 'scored', wave: 1 },
  };
  createAlerts({ bus, state });

  bus.emit('voice:surface', {
    id: 'survival:w1:open',
    channel: 'objective',
    priority: 60,
    kind: 'objective',
    text: 'Wave 1. Twelve raiders inbound from the east.',
    ttl: 6,
  });
  const floors = floorPills(alerts);
  assert.equal(floors.length, 1, 'the Gauntlet mode card needs its opener on the floor');
  assert.equal(floors[0].style.visibility, 'visible', 'the opener is on the glass');
  assert.equal(floors[0]._txt.textContent, 'Wave 1. Twelve raiders inbound from the east.');
});
