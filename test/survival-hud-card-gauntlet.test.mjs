// The .sf-crun card after the Swarm half was cut: a 'scored' (Gauntlet) run still
// gets its round card (WAVE n / 30, threat census, score), and it never creates the
// Swarm-only chain / cast / boss / twist rows again; a 'swarm' run keeps the card
// hidden and the UI route draws the run plate. This is the "plays the same" guard for the cut.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { survivalHud } from '../src/ui/survivalHud.js';
import { createSwarmRunHud } from '../src/ui/swarmHudLayer.js';

const DT = 1 / 60;
const ARENA = 'helios_core';

class HudTestNode {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.attributes = {};
    this.style = {};
    this.dataset = {};
    this.hidden = false;
    this.textContent = '';
    this.classList = { add() {}, remove() {}, toggle() {} };
  }
  appendChild(child) { child.parentNode = this; child.isConnected = true; this.children.push(child); return child; }
  removeChild(child) { this.children = this.children.filter((entry) => entry !== child); child.parentNode = null; child.isConnected = false; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
}

function withHudDocument(fn) {
  const previous = globalThis.document;
  const body = new HudTestNode('body');
  const head = new HudTestNode('head');
  const findById = (root, id) => root.children.find((child) => child.attributes.id === id)
    || root.children.map((child) => findById(child, id)).find(Boolean);
  globalThis.document = {
    body, head,
    querySelector: () => null,
    getElementById: (id) => findById(body, id) || findById(head, id) || null,
    createElement: (tagName) => new HudTestNode(tagName),
  };
  try { return fn(); }
  finally {
    survivalHud.destroy();
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
}

function gauntletState(phase) {
  const state = createGameState(4242);
  state.mode = 'flight';
  state.entities = new Map();
  state.entityList = [];
  state.run = { kind: 'survival', ruleset: 'scored', phase, wave: 3,
    arenaId: ARENA, score: 1250, credits: 300, level: 2, xp: 40,
    threatBudget: 30, spawnedThreat: 30, resolvedThreat: 5 };
  return state;
}

function classNamesUnder(root) {
  const out = [];
  const walk = (node) => {
    if (node.className) out.push(node.className);
    node.children.forEach(walk);
  };
  walk(root);
  return out.join(' ');
}

test('the Gauntlet card shows wave of total, a threat census and the score', () => {
  withHudDocument(() => {
    for (const phase of ['wave_intro', 'active', 'cleanup']) {
      const state = gauntletState(phase);
      survivalHud.init({ state, bus: createBus() });
      survivalHud.update(DT, state);
      const dom = survivalHud._dom;
      assert.ok(dom, `${phase}: the card mounts`);
      assert.equal(dom.waveN.textContent, 'WAVE 3 / 30');
      const threatHidden = dom.threat.hidden;
      assert.equal(threatHidden, phase === 'wave_intro', `${phase}: threat only in fight`);
      if (!threatHidden) {
        assert.equal(dom.threatWord.textContent, 'Threat');
        assert.match(dom.threatFig.textContent, /^\d+ \/ \d+$/);
        assert.equal(dom.threatFig.textContent, '25 / 30');
      }
      // Score reads in years since 0a6a876276 ([FND:PLAY-SCORE-IN-YEARS]): 1250 / 150 = 8.
      assert.equal(dom.score.textContent, '8');
      assert.match(dom.level.textContent, /LV 2/);
      survivalHud.destroy();
    }
  });
});

test('the Gauntlet card never creates chain, cast, boss or twist rows', () => {
  withHudDocument(() => {
    const state = gauntletState('active');
    state.run.threatBudget = 30;
    survivalHud.init({ state, bus: createBus() });
    survivalHud._chain = 99;
    survivalHud._cast = { jobs: ['rush'], line: 'Rush incoming', answer: '', wave: 3 };
    survivalHud._castUntil = 999;
    survivalHud.update(DT, state);
    const dom = survivalHud._dom;
    assert.ok(dom);
    for (const gone of ['chainRow', 'chainFig', 'chainCause', 'chainBest', 'chainDeplete', 'cast', 'castGlyphs', 'castLine', 'castAnswer', 'boss', 'bossWord', 'bossFill', 'bossFig', 'twist']) {
      assert.equal(gone in dom, false, `no ${gone} handle`);
    }
    const classes = classNamesUnder(dom.root);
    assert.ok(!classes.includes('sf-crun__chain'), 'no chain row in the DOM');
    assert.ok(!classes.includes('sf-crun__cast'), 'no cast row in the DOM');
    assert.ok(!classes.includes('sf-crun__boss'), 'no boss row in the DOM');
    assert.ok(!classes.includes('sf-crun__twist'), 'no twist row in the DOM');
    survivalHud.destroy();
  });
});

test('a Swarm run keeps the card hidden and the UI route draws the one run plate', () => {
  withHudDocument(() => {
    const state = createGameState(4242);
    state.mode = 'flight';
    state.entities = new Map();
    state.entityList = [];
    state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 3,
      arenaId: ARENA, score: 0, credits: 0, level: 1, xp: 0,
      threatBudget: 26, spawnedThreat: 26, resolvedThreat: 0 };
    const bus = createBus();
    survivalHud.init({ state, bus });
    const plate = createSwarmRunHud({ bus, readView: (st) => survivalHud.swarmRunView(st) });
    survivalHud.update(DT, state);
    plate.update(state);
    assert.equal(survivalHud._dom, null, 'the card DOM is never built for Swarm');
    assert.equal(plate.dom.root.hidden, false, 'the run plate is up');

    // The next run is a Gauntlet: its own card returns and the Swarm plate leaves.
    bus.emit('swarm:chain', { chain: 12, best: 12, cause: 'direct', step: 1, at: state.simTime });
    state.run = gauntletState('active').run;
    survivalHud.update(DT, state);
    plate.update(state);
    assert.equal(plate.dom.root.hidden, true, 'no Swarm plate over a Gauntlet');
    assert.equal(survivalHud._dom.root.hidden, false, 'the Gauntlet card is up');
    assert.equal(survivalHud._dom.score.textContent, '8');
    plate.destroy();
    survivalHud.destroy();
  });
});
