// POLISH-2 / FRAME-QA-2 row 6: the jobs board's risk scale printed "ROUTINE" twice — once as the
// current reading above the track and again as the track's own first stop directly below it, which
// read as a duplication glitch at a glance. (The scale's words are sentence case since the
// 2026-12-04 screen pass, the same voice as the Time / Collateral / Next terms under it.) A reading parked on an end stop IS that stop's caption,
// so it prints once; a reading in the middle of the scale still names its own value.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { consequenceScalesSvg } from '../src/ui/station/screens/contracts.js';

const STATE = { player: { factions: {} }, missions: { active: [] } };
const offer = (tier) => ({ riskTier: tier, reward_cr: 1000, factionId: 'faction_scn' });

function shownWords(svg) {
  return [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
}
function countOf(words, word) {
  return words.filter((w) => w === word).length;
}

test('a routine job names ROUTINE once, never its own end stop twice', () => {
  const words = shownWords(consequenceScalesSvg(offer(0), STATE));
  assert.equal(countOf(words, 'Routine'), 1, `routine printed twice: ${JSON.stringify(words)}`);
  assert.equal(countOf(words, 'Severe'), 1, 'the far end keeps its caption');
  assert.equal(words.includes('Risk'), true);
});

test('a severe job names SEVERE once at its end stop', () => {
  const words = shownWords(consequenceScalesSvg(offer(5), STATE));
  assert.equal(countOf(words, 'Severe'), 1, `severe printed twice: ${JSON.stringify(words)}`);
  assert.equal(countOf(words, 'Routine'), 1, 'the near end keeps its caption');
});

test('a reading between the stops still names its own value', () => {
  for (const [tier, label] of [[1, 'Low'], [2, 'Elevated'], [3, 'High']]) {
    const words = shownWords(consequenceScalesSvg(offer(tier), STATE));
    assert.equal(words.includes(label), true, `tier ${tier} must read ${label}: ${JSON.stringify(words)}`);
    assert.equal(countOf(words, 'Routine'), 1);
    assert.equal(countOf(words, 'Severe'), 1);
  }
});

test('the compact scale has no end captions, so its reading always prints', () => {
  const words = shownWords(consequenceScalesSvg(offer(0), STATE, { compact: true }));
  assert.equal(countOf(words, 'Routine'), 1, `compact routine must still name its value: ${JSON.stringify(words)}`);
  assert.equal(words.includes('Severe'), false, 'compact draws no end captions');
});
