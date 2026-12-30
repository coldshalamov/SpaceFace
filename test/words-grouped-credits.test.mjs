// words-grouped-credits — the money a player reads in flight, at the law desk and on the chart
// reads grouped, like every station receipt.
//
// The station screens group credits ("12,450 cr" — words-receipt-counts' grammar), but the money
// a player reads AWAY from the dock printed raw: the jump notice's toll ("Gate toll 12450 cr"),
// the customs bust fine, the bounty hunter's warrant and its PAY verb, the impound bill and its
// shift-work lines, the chart's remembered sell offers, the price watch's band line, and the
// sortie receipt's credit count. Four-figure money is ordinary here — a fine, a bounty, an
// accrued impound bill, a far-lane toll — and "12450" reads as a typo, not a price.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { jumpAbortText } from '../src/ui/jumpNotice.js';
import { bestKnownSellOffers } from '../src/ui/chart/chartScreen.js';
import { createBus } from '../src/core/eventBus.js';
import { impoundPayPrompt } from '../src/ui/impoundPayPrompt.js';
import { getPromptDeck, setPromptDeck } from '../src/ui/promptDeck.js';

test('the jump notice names a four-figure toll grouped', () => {
  const line = jumpAbortText({ reason: 'credits', creditsNeeded: 12450, creditsHeld: 312 });
  assert.equal(line, 'Gate toll 12,450 cr — purse holds 312 cr, 12,138 cr short. Earn it at a dock.');
  assert.equal(jumpAbortText({ reason: 'credits', creditsNeeded: 950, creditsHeld: 40 }),
    'Gate toll 950 cr — purse holds 40 cr, 910 cr short. Earn it at a dock.', 'small money stays plain');
});

test('the chart remembers sell offers grouped, largest first', () => {
  const state = {
    simTime: 1000,
    player: {
      marketMemory: {
        station_a: { cmdty_ore_iron: { sell: 2450, buy: 900, seenAt: 990, source: 'dock' } },
        station_b: { cmdty_ore_iron: { sell: 10250, buy: 940, seenAt: 995, source: 'dock' } },
      },
    },
  };
  const offers = bestKnownSellOffers(state, 'cmdty_ore_iron', 3);
  assert.equal(offers.length, 2);
  assert.equal(offers[0].sell, 10250, 'the best price sorts first');
  const fmt = (n) => Number(n).toLocaleString('en-US');
  assert.equal(fmt(offers[0].sell), '10,250');
});

test('law desk cards agree on grouped amounts and keep the original payment intent', t => {
  const previous = getPromptDeck(), bus = createBus(), prompt = Object.create(impoundPayPrompt);
  const state = { player: { credits: 2345, heat: 0.3 }, ui: {}, lawSecurity: {
    fineOffer: { stationId: 'station_coalition', amount: 12450 },
  } };
  const payments = [], messages = [];
  let card;
  setPromptDeck({ offerDecision(row) { card = row; }, resolveDecision() {} });
  t.after(() => { prompt.destroy(); setPromptDeck(previous); });
  prompt.init({ bus, state });
  bus.on('toast', row => messages.push(row.text));
  bus.on('law:fineChoice', row => payments.push(row));
  bus.emit('law:impoundPayOffer', { owedCr: 12450 });
  assert.match(card.detail, /12,450 cr.*2,345 cr/);
  assert.equal(card.choices[0].label, 'PAY 12,450 CR');
  bus.emit('law:fineAssessed', { offer: true, amount: 12450 });
  assert.equal(card.headline, 'FINE 12,450 CR');
  assert.match(card.detail, /12,450 cr.*2,345 cr/);
  assert.equal(card.choices[0].label, 'PAY 12,450 CR');
  assert.match(messages.at(-1), /12,450 cr/);
  card.onChoose('pay');
  assert.deepEqual(payments, [{ choice: 'pay', stationId: 'station_coalition' }]);
  assert.equal(state.player.credits, 2345);
  bus.emit('law:fineAssessed', { choice: 'pay', amount: 12450, shortfall: 10105 });
  assert.match(messages.at(-1), /12,450 cr/);
  bus.emit('law:sponsorOffer', { feeCr: 12450, name: 'Sponsor' });
  assert.equal(card.headline, 'SETTLE WARRANT 12,450 CR');
  assert.equal(card.choices[0].label, 'PAY 12,450 CR');
  bus.emit('helix:serviceOffer', { open: true, fines: [{ fineId: 'A', amount: 12450 }],
    warrant: { costCr: 2220 }, manifestFeeCr: 99 });
  assert.equal(card.headline, 'INSTRUMENT 12,450 CR');
  assert.deepEqual(card.choices.map(row => row.label),
    ['SETTLE 12,450 CR', 'CONTEST', 'REMIT 2,220 CR', 'FILE MANIFEST 99 CR', 'STEP AWAY']);
});

test('the legal money sites build grouped amounts (source contract)', () => {
  for (const [file, pattern] of [
    ['../src/ui/warrantOfferPrompt.js', /The bounty stands at \$\{owed\.toLocaleString\('en-US'\)\} cr/],
    ['../src/ui/warrantOfferPrompt.js', /label: `PAY \$\{owed\.toLocaleString\('en-US'\)\} CR`/],
    ['../src/ui/warrantOfferPrompt.js', /SHORT — the bounty is \$\{owed\.toLocaleString\('en-US'\)\} cr and you hold \$\{credits\.toLocaleString\('en-US'\)\} cr\./],
    ['../src/ui/customsPrompt.js', /fined \$\{Math\.max\(0, Math\.round\(fine\)\)\.toLocaleString\('en-US'\)\} cr/],
    ['../src/ui/watchlistHud.js', /\$\{word\} \$\{Number\(target\)\.toLocaleString\('en-US'\)\} cr — quoting \$\{Number\(price\)\.toLocaleString\('en-US'\)\}/],
    ['../src/ui/hudAttention.js', /parts\.push\(`\$\{credits\.toLocaleString\('en-US'\)\} cr`\)/],
  ]) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.match(source, pattern, `${file}: ${pattern}`);
  }
  // The chart's own Credits row was already grouped at its source — never double-formatted.
  const chart = readFileSync(new URL('../src/ui/chart/chartScreen.js', import.meta.url), 'utf8');
  assert.match(chart, /const credits = state\.player && state\.player\.credits \? Math\.round\(state\.player\.credits\)\.toLocaleString\('en-US'\) : '0';/);
  assert.ok(!chart.includes('${Number(credits).toLocaleString'), 'the already-grouped string stays untouched');
});
