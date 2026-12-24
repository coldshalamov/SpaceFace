import test from 'node:test';
import assert from 'node:assert/strict';
import { yearsText, yearsWords } from '../src/data/swarmSentence.js';
import { settleCrucibleRun } from '../src/systems/survivalRecords.js';
import { renderRecordRows } from '../src/ui/screens/crucible.js';
import { installDom } from './helpers/mini-dom.mjs';

test('PLAY-SCORE-IN-YEARS converts only the displayed number', () => {
  for (const score of [0, -1, Infinity, NaN, undefined]) assert.equal(yearsText(score), 'A CAUTION');
  assert.deepEqual([149, 4000, 61800, 198000].map(yearsText), ['1 YEAR', '27 YEARS', '412 YEARS', '1,320 YEARS']);
  assert.equal(yearsWords(150), '1 year');
});

test('PLAY-SCORE-IN-YEARS settles 45,000 and shows 300 years in records', t => {
  const dom = installDom();
  t.after(() => dom.restore());
  const storage = { getItem() { return null; }, setItem() {}, removeItem() {} };
  const run = { kind: 'survival', ruleset: 'swarm', seed: 4242, arenaId: 'helios_core', wave: 10, score: 45000 };
  const { profile } = settleCrucibleRun({ storage, run, result: { ...run, outcome: 'defeat', wavesCleared: 9 } });
  assert.equal(profile.records.lifetime.bestScore, 45000);
  const rows = renderRecordRows(profile);
  assert.match(rows.textContent, /300 years/i);
  assert.doesNotMatch(rows.textContent, /\b(points|score|wave)\b/i);
});
