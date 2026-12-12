// Run Over names your best moment (fh2-look-screens-run-over-best-moment): the sim's
// structured best moment (`bestMomentFor`, the live producer in survivalResults) is
// worded by the plate (`runOverBestMomentLine`) and styled as its own quiet line
// under Kiln's quote. No moment, no line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bestMomentFor } from '../src/systems/survivalResults.js';
import { crucibleResultsScreen, runOverBestMomentLine } from '../src/ui/screens/crucible.js';
import { RUN_OVER_CSS } from '../src/ui/orrery/crucibleResultsLayouts.js';
import { installDom } from './helpers/mini-dom.mjs';

test('the best moment reads as the stunt, the chain, or the busiest round', () => {
  const stunt = bestMomentFor({
    stuntKills: [{ name: 'Kiln Press', trickId: 'kiln_press', points: 80, victim: 'Wasp', wave: 4 }],
    bestChain: 30, chainWave: 6,
  });
  assert.equal(runOverBestMomentLine({ bestMoment: stunt }), 'Kiln Press on a Wasp, round 4');

  const chain = bestMomentFor({ bestChain: 12, chainWave: 3, waveStats: [{ wave: 3, kills: 20 }] });
  assert.equal(runOverBestMomentLine({ bestMoment: chain }), '12-kill chain, round 3');

  const round = bestMomentFor({ waveStats: [{ wave: 2, kills: 3 }, { wave: 5, kills: 9 }] });
  assert.deepEqual(round, { kind: 'round', kills: 9, wave: 5 });
  assert.equal(runOverBestMomentLine({ bestMoment: round }), 'Busiest round: 9 down in round 5');
});

test('without a best moment there is no line to print', () => {
  assert.equal(bestMomentFor({}), null);
  assert.equal(runOverBestMomentLine({ bestMoment: bestMomentFor({}) }), '');
  assert.equal(runOverBestMomentLine({}), '');
  assert.equal(runOverBestMomentLine(null), '');
  assert.equal(runOverBestMomentLine({ bestMoment: { kind: 'mystery', wave: 2 } }), '');
});

test('a stunt missing its victim or round still reads whole', () => {
  assert.equal(
    runOverBestMomentLine({ bestMoment: bestMomentFor({ stuntKills: [{ name: 'Bolas', points: 10, wave: 2 }] }) }),
    'Bolas, round 2');
  assert.equal(
    runOverBestMomentLine({ bestMoment: bestMomentFor({ stuntKills: [{ name: 'Bolas', points: 10, victim: 'Wasp' }] }) }),
    'Bolas on a Wasp');
  assert.equal(runOverBestMomentLine({ bestMoment: { kind: 'chain', count: 7, wave: null } }), '7-kill chain');
});

// SHIFT-56: killer and counter read as one wrapping block, so the best line wraps whole
// instead of truncating to one ellipsised line at 720p.
test('the best-moment line is styled under the quote: read face, wraps whole', () => {
  const rule = RUN_OVER_CSS.match(/\.sf-runover__best \{[^}]+\}/);
  assert.ok(rule, 'run-over best-moment rule exists');
  assert.match(rule[0], /--dp-face-read/, 'the best moment keeps the read face');
  assert.doesNotMatch(rule[0], /white-space:\s*nowrap/, 'no one-line clamp: the counter wraps');
  assert.doesNotMatch(rule[0], /text-overflow:\s*ellipsis/, 'no ellipsis truncation');
  assert.ok(
    RUN_OVER_CSS.indexOf('.sf-runover__quote') < RUN_OVER_CSS.indexOf('.sf-runover__best'),
    'the best-moment rule follows the quote rule, under Kiln\u2019s line');
});

function findByClass(node, cls, out = []) {
  if (node.className && String(node.className).split(/\s+/).includes(cls)) out.push(node);
  for (const child of node.children || []) findByClass(child, cls, out);
  return out;
}

test('the plate mounts the best moment after the quote, and omits it when there is none', () => {
  const { document: doc, restore } = installDom();
  try {
    const result = {
      ruleset: 'swarm', outcome: 'defeat', wave: 6, kills: 31, bestChain: 12, durationS: 252,
      defeat: { attacker: 'Reaver Corsair', weapon: 'Heavy Autocannon M', direction: 'AFT', dominantLayer: 'hull' },
      damageTrail: [],
      bestMoment: bestMomentFor({
        stuntKills: [{ name: 'Kiln Press', trickId: 'kiln_press', points: 80, victim: 'Wasp', wave: 4 }],
      }),
    };
    const bus = { emit() {}, on() { return () => {}; }, off() {}, once() {} };
    const ctx = { bus, state: { run: { kind: 'survival' }, player: null } };

    const root = doc.createElement('div');
    crucibleResultsScreen._mountRunOver(root, ctx, result, 'defeat');
    const quote = findByClass(root, 'sf-runover__quote');
    const best = findByClass(root, 'sf-runover__best');
    assert.equal(quote.length, 1);
    assert.equal(best.length, 1);
    assert.equal(best[0].textContent, 'Kiln Press on a Wasp, round 4');
    assert.equal(quote[0].nextSibling, best[0], 'its own element directly after the quote, never inside it');

    const bare = doc.createElement('div');
    crucibleResultsScreen._mountRunOver(bare, ctx, { ...result, bestMoment: null }, 'defeat');
    assert.equal(findByClass(bare, 'sf-runover__best').length, 0, 'no moment, no line on the plate');
  } finally {
    restore();
  }
});
