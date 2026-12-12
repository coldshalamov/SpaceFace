// SHIFT-55 / SHIFT-56 / RC-49 residual finishes:
// - SHIFT-55: the Swarm Run Over "Play again" pairs with the actual last arena name as an
//   aria-hidden secondary span; the accessible name stays exactly "Play again".
// - SHIFT-56: killer line and best-moment counter read as one wrapping block in
//   `.sf-runover__kiln` — the counter wraps whole instead of truncating at 720p, at its
//   original size.
// - RC-49: at the wrapped <=1280 station head band the vital figure sits in grid flow
//   beside its (ellipsised) label, so long gauge words never print under the figure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { bestMomentFor } from '../src/systems/survivalResults.js';
import {
  clearCrucibleSetup,
  crucibleSetupFor,
  requestCrucibleRun,
} from '../src/ui/crucibleLaunch.js';
import { ARENA_DESCRIPTIONS, crucibleResultsScreen } from '../src/ui/screens/crucible.js';
import { RUN_OVER_CSS } from '../src/ui/orrery/crucibleResultsLayouts.js';
import { installDom } from './helpers/mini-dom.mjs';

function findByClass(node, cls, out = []) {
  if (node && node.className && String(node.className).split(/\s+/).includes(cls)) out.push(node);
  for (const child of (node && node.children) || []) findByClass(child, cls, out);
  return out;
}

function findByAction(node, action, out = []) {
  if (node && node.dataset && node.dataset.action === action) out.push(node);
  for (const child of (node && node.children) || []) findByAction(child, action, out);
  return out;
}

const defeatResult = (extra = {}) => ({
  ruleset: 'swarm', outcome: 'defeat', wave: 6, kills: 31, bestChain: 12, durationS: 252,
  arenaId: 'cryo_drift',
  defeat: { attacker: 'Reaver Corsair', weapon: 'Heavy Autocannon M', direction: 'AFT', dominantLayer: 'hull' },
  damageTrail: [],
  bestMoment: bestMomentFor({
    stuntKills: [{ name: 'Kiln Press', trickId: 'kiln_press', points: 80, victim: 'Wasp', wave: 4 }],
  }),
  ...extra,
});

const plateCtx = () => ({
  bus: { emit() {}, on() { return () => {}; }, off() {}, once() {} },
  state: { run: { kind: 'survival' }, player: null },
});

test('SHIFT-55: Play again pairs with the last arena name, accessible name unchanged', () => {
  const { document: doc, restore } = installDom();
  try {
    clearCrucibleSetup();
    const root = doc.createElement('div');
    crucibleResultsScreen._mountRunOver(root, plateCtx(), defeatResult(), 'defeat');
    const again = findByAction(root, 'again')[0];
    assert.ok(again, 'the Again control is on the plate');
    assert.equal(again.attributes['aria-label'], 'Play again', 'accessible name stays exactly "Play again"');
    const word = findByClass(again, 'sf-runover__again-word')[0];
    assert.equal(word.textContent, 'Play again', 'the visible word is unchanged');
    const arena = findByClass(again, 'sf-runover__again-arena');
    assert.equal(arena.length, 1, 'one secondary arena span rides beside the word');
    assert.equal(arena[0].textContent, ARENA_DESCRIPTIONS.cryo_drift[0], 'the span names the arena the run was in');
    assert.equal(arena[0].attributes['aria-hidden'], 'true', 'the span is not part of the accessible name');
    const key = findByClass(again, 'sf-runover__key')[0];
    assert.equal(key.attributes['aria-hidden'], 'true', 'the Enter chip stays out of the name too');
  } finally {
    clearCrucibleSetup();
    restore();
  }
});

test('SHIFT-55: the settling plate names the launched setup arena; an unknown room names none', () => {
  const { document: doc, restore } = installDom();
  try {
    clearCrucibleSetup();
    const setup = crucibleSetupFor({ seed: 4242, arenaId: 'lagrange_crucible', ruleset: 'swarm' });
    assert.equal(setup.ok, true);
    assert.equal(requestCrucibleRun(plateCtx().bus, setup.value, 'swarm'), true);
    const reading = doc.createElement('div');
    crucibleResultsScreen._mountRunOverReading(reading, plateCtx());
    const again = findByAction(reading, 'again')[0];
    assert.equal(again.attributes['aria-label'], 'Play again');
    const arena = findByClass(again, 'sf-runover__again-arena');
    assert.equal(arena.length, 1, 'the settling plate also pairs the arena name');
    assert.equal(arena[0].textContent, ARENA_DESCRIPTIONS.lagrange_crucible[0]);

    clearCrucibleSetup();
    const bare = doc.createElement('div');
    crucibleResultsScreen._mountRunOver(bare, plateCtx(), defeatResult({ arenaId: 'nowhere' }), 'defeat');
    const bareAgain = findByAction(bare, 'again')[0];
    assert.equal(findByClass(bareAgain, 'sf-runover__again-arena').length, 0, 'no known arena, no invented span');
    assert.equal(bareAgain.attributes['aria-label'], 'Play again');
  } finally {
    clearCrucibleSetup();
    restore();
  }
});

test('SHIFT-56: killer and counter wrap together in one block, sizes unchanged', () => {
  const kiln = RUN_OVER_CSS.match(/\.sf-runover__kiln \{[^}]+\}/);
  assert.ok(kiln, 'kiln rule exists');
  assert.match(kiln[0], /display:block/, 'the kiln is one wrapping block, not a flex column');
  assert.doesNotMatch(kiln[0], /flex-direction:column/, 'no column-flex splitting the lines apart');
  const quote = RUN_OVER_CSS.match(/\.sf-runover__quote \{[^}]+\}/);
  assert.match(quote[0], /22px/, 'the killer line keeps its size');
  const best = RUN_OVER_CSS.match(/\.sf-runover__best \{[^}]+\}/);
  assert.ok(best, 'best-moment rule exists');
  assert.match(best[0], /16px/, 'the counter keeps its size (no shrinking to fit)');
  assert.doesNotMatch(best[0], /white-space:nowrap/, 'the counter is no longer pinned to one line');
  assert.doesNotMatch(best[0], /text-overflow:ellipsis/, 'the counter no longer truncates');
  assert.doesNotMatch(best[0], /overflow:hidden/, 'the counter no longer clips');
});

test('RC-49: the wrapped station band puts the vital figure in grid flow beside its label', () => {
  const css = readFileSync(fileURLToPath(new URL('../styles/station.css', import.meta.url)), 'utf8');
  const label = css.match(/#screens \.sx-berth \.sxb-crown \.sxb-vital__label \{[^}]+\}/);
  assert.ok(label, 'head-band label rule exists');
  assert.match(label[0], /text-overflow:\s*ellipsis/, 'a long gauge word ellipsises in its column');
  assert.match(label[0], /min-width:\s*0/, 'the label column may shrink below its word');

  const cell = css.match(/\.sxb-vitals > \.sxb-vital:not\(\.sxb-vital--note\) \{\s*display:\s*grid !important;/);
  assert.ok(cell, 'the gauge cell becomes a grid in the wrapped band');
  assert.match(css, /grid-template-columns:\s*minmax\(0, 1fr\) minmax\(0, auto\)/, 'word column + reserved figure column');

  const value = css.match(/\.sxb-vital__value \{\s*position:\s*static !important;[^}]+\}/);
  assert.ok(value, 'the figure joins the flow in the wrapped band (no absolute overlap)');
  assert.match(value[0], /grid-column:\s*2/, 'the figure reserves the second column');
  assert.match(css, /\(min-width:\s*1101px\) and \(max-width:\s*1280px\)/, 'the fix covers the 1280 wrap band');
});
