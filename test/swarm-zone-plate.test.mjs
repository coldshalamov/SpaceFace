// fh2-content-first-hour-zone-chapter-plates — rounds 1, 11 and 21 open a chapter with its
// own name on the slam plate: THE PACK / THE WING / THE ANVIL in stencil, the stars banked
// in that zone's record beside it, the chapter's debut in the sub line, and Kiln's chapter
// line under the plate at zones two and three. The plate holds 2.2 s and never shows over a
// teaching card: it waits, hidden, for the card to retire.
//
// Run: node --test test/swarm-zone-plate.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createRunState } from '../src/core/runState.js';
import { createGameState } from '../src/core/gameState.js';
import { KILN_ZONE_BARKS } from '../src/data/barks.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import {
  swarmJuiceHud,
  swarmSlamBanner,
  swarmZonePlate,
  SWARM_ZONE_PLATE_S,
} from '../src/ui/swarmJuiceHud.js';
import {
  buildSwarmRoundCard,
  mountSwarmTeaching,
  resetSwarmTeachingSession,
  visibleTeachingCardId,
} from '../src/ui/swarmTeaching.js';

// The payload swarmJuice (src/systems/swarmJuice.js) actually sends at a zone start:
// wave, boss/newcomer cards, and the zone record read from the ladder at plan time.
const ZONE_TWO_SLAM = {
  wave: 11,
  boss: null,
  newcomer: { enemyId: 'warden_escort', name: 'Warden Escort', counter: null },
  zone: { index: 1, name: 'The Wing', startWave: 11, starsEarned: 2 },
};

test('the chapter words come from the slam zone field: name, banked stars, Kiln line', () => {
  const plate = swarmZonePlate(ZONE_TWO_SLAM.zone);
  assert.equal(plate.title, 'THE WING');
  assert.equal(plate.stars, '★★☆', 'two stars banked in zone two, one still to chase');
  assert.equal(plate.kiln, KILN_ZONE_BARKS[1].text);

  const banner = swarmSlamBanner({ ...ZONE_TWO_SLAM, arenaId: FOUNDRY_ARENA_ID });
  assert.equal(banner.chapter.title, 'THE WING');
  assert.equal(banner.kiln, KILN_ZONE_BARKS[1].text, 'the zone bark rides under the plate, not the generic opener');
  assert.equal(banner.sub, 'New threat · Warden Escort', 'the chapter debut is named in one line');

  // Zone three carries its own line; an ordinary round carries no chapter at all.
  assert.equal(swarmZonePlate({ index: 2, name: 'The Anvil', startWave: 21, starsEarned: 0 }).kiln,
    KILN_ZONE_BARKS[2].text);
  assert.equal(swarmZonePlate(null), null);
  assert.equal(swarmZonePlate({ index: 1 }), null, 'a nameless zone draws nothing');
  assert.equal(swarmSlamBanner({ wave: 12, arenaId: FOUNDRY_ARENA_ID }).chapter, null,
    'round 12 is not a chapter opening');
});

function installDom() {
  class El {
    constructor(tag = 'div') {
      this.tagName = String(tag).toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.id = '';
      this._className = '';
      this.textContent = '';
      this.attributes = new Map();
      this.listeners = new Map();
      this.nodeType = 1;
      this.dataset = {};
      this.hidden = false;
      this.style = { setProperty() {}, removeProperty() {} };
      const names = () => this._className.split(/\s+/).filter(Boolean);
      this.classList = {
        add: (...vs) => { const s = new Set(names()); vs.forEach((v) => v && s.add(v)); this._className = [...s].join(' '); },
        remove: (...vs) => { const d = new Set(vs); this._className = names().filter((n) => !d.has(n)).join(' '); },
        toggle: (v, force) => {
          const on = force === undefined ? !names().includes(v) : !!force;
          if (on) this.classList.add(v); else this.classList.remove(v);
          return on;
        },
        contains: (v) => names().includes(v),
      };
    }
    get className() { return this._className; }
    set className(v) { this._className = String(v); }
    get isConnected() {
      let node = this;
      while (node) { if (node === doc.documentElement) return true; node = node.parentNode; }
      return false;
    }
    get firstChild() { return this.children[0] || null; }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    hasAttribute(k) { return this.attributes.has(k); }
    removeAttribute(k) { this.attributes.delete(k); }
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    append(...nodes) { nodes.forEach((n) => this.appendChild(n)); }
    removeChild(child) {
      const i = this.children.indexOf(child);
      if (i >= 0) this.children.splice(i, 1);
      child.parentNode = null;
      return child;
    }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    insertBefore(child, ref) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      const at = ref ? this.children.indexOf(ref) : -1;
      if (at < 0) this.children.push(child); else this.children.splice(at, 0, child);
      return child;
    }
    addEventListener(type, fn) { (this.listeners.get(type) || this.listeners.set(type, []).get(type)).push(fn); }
    removeEventListener() {}
    contains(node) { for (let n = node; n; n = n.parentNode) if (n === this) return true; return false; }
    get firstElementChild() { return this.children[0] || null; }
    querySelector() { return null; }
    querySelectorAll() { return []; }
    getBoundingClientRect() { return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 100, height: 20 }; }
  }
  const documentElement = new El('html');
  const body = new El('body');
  const hud = new El('div'); hud.id = 'hud';
  documentElement.appendChild(body);
  body.appendChild(hud);
  const head = new El('head');
  const doc = {
    documentElement,
    body,
    head,
    createElement: (tag) => new El(tag),
    addEventListener() {},
    removeEventListener() {},
    getElementById: (id) => {
      if (id === 'hud') return hud;
      const walk = (el) => {
        if (el.id === id) return el;
        for (const c of el.children) { const hit = walk(c); if (hit) return hit; }
        return null;
      };
      return walk(documentElement);
    },
  };
  const saved = {
    document: globalThis.document,
    raf: globalThis.requestAnimationFrame,
    caf: globalThis.cancelAnimationFrame,
  };
  globalThis.document = doc;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  return {
    doc,
    restore() {
      if (saved.document === undefined) delete globalThis.document; else globalThis.document = saved.document;
      if (saved.raf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = saved.raf;
      if (saved.caf === undefined) delete globalThis.cancelAnimationFrame; else globalThis.cancelAnimationFrame = saved.caf;
    },
  };
}

function swarmState(wave) {
  const state = createGameState(7);
  state.mode = 'flight';
  state.tick = 0;
  state.simTime = 10;
  state.run = Object.assign(createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: 7 }), {
    arenaId: FOUNDRY_ARENA_ID, wave, phase: 'active',
  });
  state.settings = { controls: { bindings: null }, gameplay: { controlScheme: 'pilot' } };
  state.ui = { docked: false, screenStack: [] };
  return state;
}

test('a zone-start slam draws the chapter row for 2.2 s; an ordinary round draws none', () => {
  const env = installDom();
  const bus = createBus();
  const state = swarmState(11);
  swarmJuiceHud.init({ state, bus, helpers: {} });
  try {
    bus.emit('swarm:roundSlam', ZONE_TWO_SLAM);
    swarmJuiceHud.update(1 / 60, state);
    const dom = swarmJuiceHud._dom;
    assert.equal(dom.slam.hidden, false, 'the slam owns the lane');
    assert.equal(dom.slamChapter.hidden, false, 'the chapter row shows');
    assert.equal(dom.slamTitle.textContent, 'THE WING');
    assert.equal(dom.slamStars.textContent, '★★☆');
    assert.equal(dom.slamStars.hidden, false);
    assert.equal(dom.slamSub.textContent, 'New threat · Warden Escort');
    assert.equal(dom.slamKiln.root.hidden, false, 'Kiln speaks under the plate');
    assert.equal(dom.slamKiln.line.textContent, `"${KILN_ZONE_BARKS[1].text}"`);

    state.simTime = 10 + SWARM_ZONE_PLATE_S - 0.05;
    swarmJuiceHud.update(1 / 60, state);
    assert.equal(dom.slam.hidden, false, 'still inside the chapter plate’s 2.2 s');

    state.simTime = 10 + SWARM_ZONE_PLATE_S + 0.05;
    swarmJuiceHud.update(1 / 60, state);
    state.simTime += .12;
    swarmJuiceHud.update(1 / 60, state);
    assert.equal(dom.slam.hidden, true, 'the plate retires after 2.2 s, not the ordinary card’s time');

    // An ordinary round right after: no chapter row, no stars, the usual card.
    state.run.wave = 12;
    bus.emit('swarm:roundSlam', { wave: 12, boss: null, newcomer: null });
    swarmJuiceHud.update(1 / 60, state);
    assert.equal(dom.slam.hidden, false, 'the ordinary slam still shows');
    assert.equal(dom.slamTitle.hidden, true, 'no chapter name on an ordinary round');
    assert.equal(dom.slamStars.hidden, true, 'no stars row on an ordinary round');
  } finally {
    swarmJuiceHud.destroy();
    env.restore();
  }
});

test('the chapter plate waits hidden while a teaching card is up, then holds its full 2.2 s', () => {
  resetSwarmTeachingSession();
  const env = installDom();
  const bus = createBus();
  const state = swarmState(11);
  const lane = mountSwarmTeaching({ bus, state, ttlMs: 600_000 });
  swarmJuiceHud.init({ state, bus, helpers: {} });
  try {
    bus.emit('ui:loadingHidden', { mode: 'flight' });
    const card = buildSwarmRoundCard(state, 1);
    assert.ok(card, 'the teaching lane seats a real round card');
    lane.offer({ ...card, repeat: true });
    assert.equal(visibleTeachingCardId(), card.id, 'a teaching card is on the glass');

    bus.emit('swarm:roundSlam', ZONE_TWO_SLAM);
    swarmJuiceHud.update(1 / 60, state);
    const dom = swarmJuiceHud._dom;
    assert.equal(dom.slam.hidden, true, 'one instruction at a time: the plate waits behind the card');

    // Well past the plate’s own 2.2 s the card still owns the glass — and the plate survives.
    state.simTime = 16;
    swarmJuiceHud.update(1 / 60, state);
    assert.equal(dom.slam.hidden, true, 'still held, not expired unseen');

    lane.used(card.mechanic);
    assert.equal(visibleTeachingCardId(), null, 'using the verb retires the card');
    swarmJuiceHud.update(1 / 60, state);
    assert.equal(dom.slam.hidden, false, 'the plate shows the moment the card retires');
    assert.equal(dom.slamTitle.textContent, 'THE WING');
    assert.equal(dom.slamStars.textContent, '★★☆');

    state.simTime = 16 + SWARM_ZONE_PLATE_S - 0.05;
    swarmJuiceHud.update(1 / 60, state);
    assert.equal(dom.slam.hidden, false, 'its 2.2 s runs from showing, not from the slam');
    state.simTime = 16 + SWARM_ZONE_PLATE_S + 0.05;
    swarmJuiceHud.update(1 / 60, state);
    state.simTime += .12;
    swarmJuiceHud.update(1 / 60, state);
    assert.equal(dom.slam.hidden, true, 'and retires 2.2 s after showing');
  } finally {
    swarmJuiceHud.destroy();
    lane.destroy();
    resetSwarmTeachingSession();
    env.restore();
  }
});
