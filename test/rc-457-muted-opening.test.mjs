// Row 457 slice: the first two minutes are readable to a muted stranger on seed 4242.
// The rail opens on the rope instruction (KAEL's radio line is the story's, captioned on comms),
// and news records history without speaking over the lesson.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { makeEntity } from '../src/core/entity.js';
import { onboarding, BEATS } from '../src/systems/onboarding.js';
import { createMarketNews } from '../src/ui/marketNews.js';
import { tutorialTrackerCaptionText } from '../src/ui/hud.js';

const PREMISE = 'The contract says one weight. Your scale says another.';
// The loose rock is the game's first instruction (demo route 2026-11-23): stated plainly, not
// as an optional side lesson under the tracked 47-A job. Since ef8f2a6 the waypoint names the key
// it is taught with (taughtVerbLine), so the live line ends in the bracket, not a bare verb.
const TETHER_LINE = 'Rope the loose rock. [F]';

function makeState(overrides = {}) {
  const player = makeEntity({
    type: 'ship',
    team: 1,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    radius: 8,
    data: {
      weapons: [{ defId: 'pulse_laser_s', _heat: 0, heatMax: 100 }],
      combat: {},
      ai: {},
    },
  });
  player.id = 1;
  const state = {
    meta: { seed: 4242 },
    simTime: 0,
    tick: 0,
    mode: 'flight',
    settings: {
      gameplay: { tutorialHints: true },
      audio: { muted: true },
    },
    playerId: 1,
    player: { hints: {}, targetId: null },
    entities: new Map([[1, player]]),
    entityList: [player],
    nextEntityId: 10,
    nav: {},
    world: { activeSector: { stations: [], gates: [] } },
    story: { beatIndex: 0 },
    ...overrides,
  };
  return state;
}

function makeHelpers(state) {
  return {
    spawnEntity(spec) {
      const entity = makeEntity(spec);
      entity.id = state.nextEntityId++;
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
    removeEntity(id) {
      const entity = state.entities.get(id);
      if (entity) entity.alive = false;
    },
  };
}

function bootTutorial(overrides = {}) {
  const bus = createBus();
  const state = makeState(overrides);
  const helpers = makeHelpers(state);
  const sys = Object.create(onboarding);
  sys.init({ state, bus, helpers, registry: null });
  return { bus, state, helpers, sys };
}

function startAndReachTether(t) {
  t.bus.emit('game:started', {});
  const step = 1 / 60;
  for (let i = 0; i < 60 * 90; i++) {
    const ob = t.state.onboarding;
    const beat = ob && BEATS[ob.currentBeat];
    // The five-beat rail opens on the rope lesson (rope, raider, dock, ticket, free).
    if (ob && ob.active === true && beat && beat.key === 'rope') return;
    t.state.simTime += step;
    t.sys.update(step, t.state);
  }
  assert.fail('the tether lesson did not enter within 90 simulated seconds');
}

function fakeElement(tagName = 'div') {
  const el = {
    tagName: String(tagName).toUpperCase(),
    style: {},
    attributes: new Map(),
    children: [],
    isConnected: true,
    classList: {
      values: new Set(),
      contains(cls) { return this.values.has(cls); },
      toggle(cls, on) { if (on) this.values.add(cls); else this.values.delete(cls); },
    },
    setAttribute(key, value) { this.attributes.set(key, String(value)); },
    appendChild(child) { el.children.push(child); return child; },
  };
  let text = '';
  Object.defineProperty(el, 'textContent', {
    get() { return text + el.children.map((child) => child.textContent).join(''); },
    set(value) { text = value == null ? '' : String(value); el.children.length = 0; },
    enumerable: true,
  });
  return el;
}

// PLAY-ONE-OPENER: the rail has no premise line. KAEL's radio line is the first voice (captioned on
// comms by the story owner); the rail's first words are the rope instruction itself.
test('muted opening: the rail opens on the rope instruction with its key, and speaks no premise', () => {
  const t = bootTutorial();
  const said = [];
  t.bus.on('tutorial:say', (payload) => said.push(payload));

  startAndReachTether(t);

  assert.equal(t.state.onboarding.active, true);
  assert.equal(BEATS[t.state.onboarding.currentBeat].key, 'rope', 'the rail opens on the rope lesson');
  assert.equal(t.state.nav.waypoint.reason, TETHER_LINE, 'the waypoint carries the verb and its live key');
  assert.equal(said.some((line) => line.text === PREMISE), false, 'the old premise line is gone');
  assert.equal(tutorialTrackerCaptionText(t.state), '', 'no tracker caption competes with the verb');
});

test('news records the headline and emits news:headline while the tutorial keeps the floor silent', () => {
  const bus = createBus();
  const voices = [];
  const toasts = [];
  const headlines = [];
  const state = {
    meta: { seed: 4242 },
    simTime: 8,
    onboarding: { active: true, finished: false },
    ui: {},
  };
  bus.on('toast', (payload) => toasts.push(payload));
  bus.on('news:headline', (payload) => headlines.push(payload));
  const news = createMarketNews({
    bus,
    state,
    helpers: {
      voice: {
        say(payload) { voices.push(payload); return true; },
      },
    },
  });
  try {
    bus.emit('economy:eventStarted', {
      type: 'shortage',
      eventId: 'rc457-shortage-1',
      stationId: 'station_helios',
      commodityId: 'cmdty_medical',
    });

    assert.equal(news.getLog().length, 1, 'the headline history still records the event');
    assert.equal(headlines.length, 1, 'news:headline still reaches other owners');
    assert.equal(headlines[0].stationId, 'station_helios');
    assert.equal(voices.length, 0, 'no news voice competes with the tutorial');
    assert.equal(toasts.length, 0, 'no news toast fallback competes with the tutorial');
  } finally {
    news.destroy();
  }
});

test('the ticker hides during the tutorial and restores retained history on tutorial:finished', () => {
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  const timers = new Map();
  let nextTimer = 1;
  let ticker = null;
  const host = fakeElement('div');
  host.hidden = false;
  host.closest = () => ({
    hidden: false,
    querySelector: (selector) => (selector === '.sf-commtape__slots'
      ? { childElementCount: 1 }
      : null),
  });
  globalThis.document = {
    getElementById(id) {
      if (id === 'news-ticker') return host;
      if (id === 'sf-news-ticker') return ticker;
      return null;
    },
    createElement(tag) {
      const el = fakeElement(tag);
      el.appendChild = (child) => {
        el.children.push(child);
        return child;
      };
      return el;
    },
  };
  globalThis.window = {
    setTimeout(fn, ms) {
      const id = nextTimer++;
      timers.set(id, { fn, ms, cancelled: false });
      return id;
    },
    clearTimeout(id) {
      const timer = timers.get(id);
      if (timer) timer.cancelled = true;
    },
  };

  const bus = createBus();
  const state = {
    meta: { seed: 4242 },
    simTime: 5,
    onboarding: { active: false, finished: false },
    ui: {},
  };
  let news = null;
  try {
    news = createMarketNews({ bus, state, helpers: {} });
    ticker = host.children[0] || null;
    assert.ok(ticker, 'the ticker host mounts');
    bus.emit('economy:eventStarted', {
      type: 'shortage',
      eventId: 'rc457-ticker-1',
      stationId: 'station_helios',
      commodityId: 'cmdty_medical',
    });
    bus.emit('economy:eventStarted', {
      type: 'surplus',
      eventId: 'rc457-ticker-2',
      stationId: 'station_helios',
      commodityId: 'cmdty_food',
    });
    const retained = news.getLog()[0].text;
    assert.match(ticker.textContent, new RegExp(retained.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.equal(host.hidden, false, 'news is visible outside the tutorial');
    assert.ok(timers.size >= 1, 'two retained headlines schedule a rotation');

    state.onboarding = { active: true, finished: false };
    bus.emit('tutorial:say', { text: PREMISE, atS: 6 });
    assert.equal(ticker.textContent, '', 'the tutorial hides the painted headline');
    assert.equal(host.hidden, true, 'the ticker host is hidden while the lesson owns attention');
    assert.equal(timers.size >= 1 && [...timers.values()].every((timer) => timer.cancelled), true,
      'the rotation timer is cancelled, not left to repaint over the lesson');

    state.onboarding = { active: false, finished: true };
    bus.emit('tutorial:finished', {});
    assert.match(ticker.textContent, new RegExp(retained.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
      'the retained headline returns without another economy event');
    assert.equal(host.hidden, false);
    assert.equal(host.closest().hidden, false, 'a sibling comms slot keeps the tape host visible');
  } finally {
    if (news) news.destroy();
    globalThis.document = originalDocument;
    globalThis.window = originalWindow;
  }
});
