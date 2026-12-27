// fh2-wayfinding-market-limiting-factor-max-affordable — when the named
// quantity cannot fill, the trade note beside Buy/Sell names the binder
// (credits, stock, hold, or cargo held) and offers the exact executable
// maximum as an explicit "Use N" choice on the existing data-q="max" route.
// The entered quantity is never rewritten silently: until the pilot chooses,
// the input still reads what they typed and the verb stays disabled. At a
// maximum of zero there is no offer and the verb stays disabled.
import test from 'node:test';
import assert from 'node:assert/strict';

import { marketLimitingFactor } from '../src/ui/market/tradeLogic.js';
import { marketTradeHtml, marketTradeNoteHtml } from '../src/ui/views/marketPresentation.js';

// The screen's chain, fed by the live producers: caps -> named factor ->
// note text + inline offer inside the existing note element.
function renderTrade({ mode = 'buy', qty, detail, canAct }) {
  const limiting = marketLimitingFactor({ mode, qty, ...detail });
  return {
    limiting,
    html: marketTradeHtml({
      mode, qty, canAct, receiptHtml: '', note: limiting ? limiting.sentence : '',
      limit: detail.maxAffordable, limitFactor: limiting ? limiting.factor : '',
    }),
  };
}

const goTag = (html) => html.match(/<button[^>]*data-go[^>]*>/)?.[0] || '';

test('a full flight rack names the rack even when the freight hold has empty slots', () => {
  for (const [commodityId, sentence] of [['cmdty_munitions', 'Magazine full.'], ['cmdty_impulse_charge', 'Impulse rack full.']]) {
    const { limiting, html } = renderTrade({ qty: 1, detail: { maxAffordable: 0, holdCap: 0, stockCap: 3, commodityId }, canAct: false });
    assert.equal(limiting.sentence, sentence);
    assert.ok(html.includes(sentence));
  }
});

test('credits binder: names credits, offers the affordable maximum, verb stays disabled', () => {
  const { limiting, html } = renderTrade({
    qty: 10, canAct: false,
    detail: { maxAffordable: 3, creditCap: 3, stockCap: 40, holdCap: 25 },
  });
  assert.equal(limiting.factor, 'credits');
  assert.equal(limiting.maxAffordable, 3);
  assert.match(limiting.sentence, /Credits cover 3 units\./);
  assert.ok(html.includes(limiting.sentence), 'the note beside the verb names the binder');
  assert.ok(goTag(html).includes('disabled'), 'the verb cannot commit the unfillable quantity');
  assert.ok(goTag(html).includes('aria-describedby="sx-trade-note"'));
  // Honest intent: the typed quantity is untouched; the maximum is a choice.
  assert.ok(html.includes('value="10"'), 'the entered quantity still reads 10 — never silently reduced');
  const offer = html.match(/<button[^>]*sx-trade__usemax[^>]*>/);
  assert.ok(offer, 'the maximum is offered inline in the note, no extra layout row');
  assert.ok(offer[0].includes('data-q="max"'), 'the offer rides the live Max quantity route');
  assert.ok(offer[0].includes('data-limit-factor="credits"'));
  assert.ok(html.includes('>Use 3</button>'));
});

test('choosing the maximum (qty := maxAffordable) re-enables the verb on that quantity', () => {
  const { limiting, html } = renderTrade({
    qty: 3, canAct: true,
    detail: { maxAffordable: 3, creditCap: 3, stockCap: 40, holdCap: 25 },
  });
  assert.equal(limiting, null, 'the chosen maximum fills, so no limiter note remains');
  assert.ok(!goTag(html).includes('disabled'), 'the verb is live at the offered maximum');
  assert.ok(html.includes('value="3"'));
  assert.ok(!html.includes('sx-trade__usemax'), 'no offer is left dangling once the quantity fills');
});

test('stock and hold binders are named by their smallest cap', () => {
  const stock = marketLimitingFactor({ mode: 'buy', qty: 9, maxAffordable: 4, creditCap: 99, stockCap: 4, holdCap: 30 });
  assert.equal(stock.factor, 'stock');
  assert.match(stock.sentence, /Station can spare 4 units/);
  const hold = marketLimitingFactor({ mode: 'buy', qty: 8, maxAffordable: 2, creditCap: 99, stockCap: 40, holdCap: 2 });
  assert.equal(hold.factor, 'hold');
  assert.match(hold.sentence, /Room for 2 units/);
});

test('sell names cargo held as the binder', () => {
  const held = marketLimitingFactor({ mode: 'sell', qty: 6, maxAffordable: 2, heldCap: 2 });
  assert.equal(held.factor, 'held');
  assert.match(held.sentence, /2 units available to sell\./);
  const { html } = renderTrade({ mode: 'sell', qty: 6, canAct: false, detail: { maxAffordable: 2, heldCap: 2 } });
  assert.ok(html.includes('>Use 2</button>'));
  assert.ok(goTag(html).includes('disabled'));
});

test('a maximum of zero names the binder, offers nothing, and keeps the verb disabled', () => {
  const { limiting, html } = renderTrade({
    qty: 1, canAct: false,
    detail: { maxAffordable: 0, creditCap: 0, stockCap: 10, holdCap: 10 },
  });
  assert.equal(limiting.factor, 'credits');
  assert.match(limiting.sentence, /Short on credits/);
  assert.ok(!html.includes('sx-trade__usemax'), 'nothing affordable means nothing to offer');
  assert.ok(goTag(html).includes('disabled'));
  // Still named after Max collapsed the quantity to zero.
  assert.equal(marketLimitingFactor({ mode: 'buy', qty: 0, maxAffordable: 0, creditCap: 0, stockCap: 10, holdCap: 10 })?.factor, 'credits');
});

test('a quantity that fills stays quiet', () => {
  assert.equal(marketLimitingFactor({ mode: 'buy', qty: 2, maxAffordable: 5, creditCap: 5, stockCap: 9, holdCap: 9 }), null);
  assert.equal(marketLimitingFactor({ mode: 'sell', qty: 0, maxAffordable: 5, heldCap: 5 }), null);
});

test('the in-place typing refresh renders the same note and offer', () => {
  const note = marketLimitingFactor({ mode: 'buy', qty: 10, maxAffordable: 3, creditCap: 3, stockCap: 40, holdCap: 25 });
  const inner = marketTradeNoteHtml({ note: note.sentence, qty: 10, limit: 3, limitFactor: note.factor });
  assert.ok(inner.includes(note.sentence));
  assert.ok(inner.includes('>Use 3</button>'));
  assert.equal(marketTradeNoteHtml({ note: '', qty: 3, limit: 3 }), '');
  // Note text stays text: injected markup in a reason never becomes a button.
  const evil = marketTradeNoteHtml({ note: 'hold <b>sealed</b>', qty: 10, limit: 3, limitFactor: 'credits' });
  assert.ok(!evil.includes('<b>sealed</b>'));
  assert.ok(evil.includes('sx-trade__usemax'));
});

test('an unavailable quote is not attributed to credits, and pending trades have no Max action', () => {
  assert.equal(marketLimitingFactor({ mode: 'buy', qty: 2, maxAffordable: 0,
    stockCap: 7, holdCap: 10, creditCap: null }).factor, 'quote');
  assert.equal(marketTradeNoteHtml({ note: 'Trade sent.', qty: 10, limit: 3 }), 'Trade sent.');
});
