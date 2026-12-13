// fh2-u-named-rounds — every recipe wave carries a name and a lane read in plain words, and a
// recipe-planned (Gauntlet/arc) round shows them on the survivalHud banner for two seconds,
// through the real run:wavePlanned -> planWave route, then the banner leaves the fight clear.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import {
  SURVIVAL_WAVES,
  catalogQuestionIssues,
  validateWaveRecipe,
  wavePresentationFor,
} from '../src/data/survivalWaves.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { waveOpeningLine } from '../src/systems/survivalAnnounce.js';
import { ROUND_BANNER_S, roundBannerText, survivalHud } from '../src/ui/survivalHud.js';

const DT = 1 / 60;
const NAME_WORDS = /^[A-Z][A-Za-z'’ -]*$/;
const LANE_WORDS = /^[A-Z][A-Za-z'’ .,]*\.$/;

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

test('every recipe has a name and a laneRead in plain words, and the catalog stays clean', () => {
  assert.ok(SURVIVAL_WAVES.length > 0, 'the loop below pins nothing on an empty catalog');
  for (const recipe of SURVIVAL_WAVES) {
    assert.equal(typeof recipe.name, 'string', `${recipe.id}: name`);
    assert.equal(typeof recipe.laneRead, 'string', `${recipe.id}: laneRead`);
    assert.match(recipe.name, NAME_WORDS, `${recipe.id}: name is plain words`);
    assert.match(recipe.laneRead, LANE_WORDS, `${recipe.id}: laneRead is plain words`);
    assert.equal(validateWaveRecipe(recipe).ok, true, `${recipe.id}: validates`);
  }
  assert.deepEqual(catalogQuestionIssues(), []);
  // One name per template position; the Foundry wave-ten row wears its own (Mirrorjaw).
  const names = new Set();
  for (const recipe of SURVIVAL_WAVES) names.add(`${recipe.wave}:${recipe.name}`);
  assert.equal(names.size, 11, 'ten template names plus the Foundry foreman');
});

test('wavePresentationFor rides the template block past wave ten, with the Foundry exception', () => {
  assert.deepEqual(wavePresentationFor('lagrange_crucible', 11), wavePresentationFor('lagrange_crucible', 1));
  assert.equal(wavePresentationFor('helios_core', 10).name, 'The Foreman');
  assert.equal(wavePresentationFor('helios_core', 20).name, 'The Foreman');
  assert.equal(wavePresentationFor('lagrange_crucible', 10).name, 'Iron Maw');
  assert.equal(wavePresentationFor('lagrange_crucible', 0), null);
  assert.equal(roundBannerText(wavePresentationFor('lagrange_crucible', 3), null),
    'The Tether — A lone tether first, then waves of wasps from the other gate.');
});

test('a real Gauntlet plan opens under its name and lane read for two seconds, then clears', () => {
  withHudDocument(() => {
    const state = createGameState(4242);
    state.mode = 'flight';
    state.entities = new Map();
    state.entityList = [];
    state.simTime = 10;
    state.run = { kind: 'survival', ruleset: 'scored', phase: 'wave_intro', wave: 3,
      arenaId: 'helios_core', score: 0, credits: 0, level: 1, xp: 0,
      threatBudget: 12, spawnedThreat: 0, resolvedThreat: 0 };
    const bus = createBus();
    survivalHud.init({ state, bus });

    // The live producer: the real planner's wave-3 plan on the real bus event.
    const plan = planWave({ seed: 7, arenaId: 'helios_core', wave: 3 });
    assert.ok(plan && plan.ok !== false && Array.isArray(plan.packages), 'planWave fields a real plan');
    bus.emit('run:wavePlanned', { wave: 3, plan });

    survivalHud.update(DT, state);
    const dom = survivalHud._dom;
    assert.ok(dom, 'the card mounts');
    const recipe = SURVIVAL_WAVES.find((row) => row.arenaId === 'helios_core' && row.wave === 3);
    assert.equal(dom.intro.hidden, false, 'banner is up during wave_intro');
    assert.ok(dom.intro.textContent.startsWith(`${recipe.name} — ${recipe.laneRead}`),
      `intro leads with the recipe identity: ${dom.intro.textContent}`);
    const opening = waveOpeningLine(3, plan);
    assert.ok(opening && dom.intro.textContent.includes(opening),
      'the plan opening line still rides after the name');

    // Past the two-second banner the fight is clear of it.
    state.simTime = 10 + ROUND_BANNER_S + 0.01;
    state.run.phase = 'active';
    survivalHud.update(DT, state);
    assert.equal(dom.intro.hidden, true, 'banner leaves the fight clear after two seconds');
  });
});
