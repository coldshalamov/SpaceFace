// What a job could cost reads at a glance on its sheet: the risk is five teeth, one lit for each tier, with
// the tier's word printed once; the standing says what you gain if it is done and lose if it is not.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { consequenceTermsHtml } from '../src/ui/station/screens/contracts.js';

const STATE = { player: { factions: {} }, missions: { active: [] } };
const offer = (tier) => ({ riskTier: tier, reward_cr: 1000, factionId: 'faction_scn' });
const words = (html) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

test('the risk lights one tooth for each tier and names the tier once', () => {
  for (const [tier, label] of [[0, 'Routine'], [1, 'Low'], [2, 'Elevated'], [3, 'High'], [5, 'Severe']]) {
    const html = consequenceTermsHtml(offer(tier), STATE);
    assert.equal(html.match(/<i(?: class="is-lit")?><\/i>/g).length, 5, 'five teeth');
    assert.equal((html.match(/is-lit/g) || []).length, tier, `tier ${tier} lights ${tier}`);
    assert.equal(words(html).split(label).length - 1, 1, `${label} is printed once: ${words(html)}`);
    assert.equal(/is-high/.test(html), tier >= 3, 'from High up the teeth burn red');
  }
});

test('the standing says what is gained and what is lost', () => {
  const text = words(consequenceTermsHtml(offer(2), STATE));
  assert.match(text, /Standing \+\d+ if done · \u2212\d+ if failed$/);
});
