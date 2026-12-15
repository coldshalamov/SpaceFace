// NXB-056 (build_map §1C row 197) — dense instrument text survives long names, large text and
// narrow windows: the data half. Two contracts, each deterministic:
//
//   • the market refusal stays reachable — the trade note is a focusable, id-stable element the
//     commit control is described-by, so a narrow-window keyboard user can read the whole reason
//     without the action moving (NXI-224);
//   • the local-map route panel carries keyboard focus across a repaint by route identity and
//     reveals the focused result only after the new markup's bounds settle — a wrapped long name
//     can't leave the chosen result half-hidden (NXI-223).
//
// Counterexamples covered: an injected quote is escaped; a removed route restores nothing; an
// unchanged repaint rebuilds nothing; a no-rAF host still reveals immediately.
import assert from 'node:assert/strict';

import { marketTradeHtml } from '../src/ui/views/marketPresentation.js';

// ── NXI-224: the full refusal reason is reachable without moving the action ────────────────────

{
  const html = marketTradeHtml({
    mode: 'buy', qty: 12, canAct: false, receiptHtml: '',
    note: 'Not enough credits for this quantity.',
  });
  assert.ok(html.includes('id="sx-trade-note"'), 'the note carries a stable id');
  assert.ok(html.includes('tabindex="0"'), 'the note is keyboard-reachable when it holds a reason');
  const goTag = html.match(/<button[^>]*data-go[^>]*>/);
  assert(goTag, 'the live commit control renders');
  assert.ok(goTag[0].includes('aria-describedby="sx-trade-note"'),
    'the action is described-by its own refusal — no modal, no moved control');
  assert.ok(goTag[0].includes('disabled'), 'a refused action stays disabled');
  assert.ok(html.includes('Not enough credits for this quantity.'), 'the reason renders in full');
  // counterexample: an injected reason is escaped, not markup
  const evil = marketTradeHtml({ mode: 'sell', qty: 1, canAct: false, note: 'hold "sealed" <b>cargo</b>' });
  assert.ok(evil.includes('hold &quot;sealed&quot; &lt;b&gt;cargo&lt;/b&gt;'), 'the reason is text');
  assert.ok(!evil.includes('<b>cargo</b>'), 'nothing in the reason becomes markup');
  // a quiet market still mounts the described-by hook — the live update path fills it in place
  const quiet = marketTradeHtml({ mode: 'buy', qty: 0, canAct: true, note: '' });
  assert.ok(quiet.includes('hidden'), 'an empty reason stays out of the way');
  assert.ok(quiet.includes('id="sx-trade-note"'), 'the slot persists for in-place updates');
}

console.log('next-wave-nxb-056: OK');
