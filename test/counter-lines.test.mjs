import test from 'node:test';
import assert from 'node:assert/strict';
import { COUNTER_LINES, counterLine } from '../src/data/counterLines.js';
import { createSimulation } from '../src/core/sim.js';
import { economy } from '../src/systems/economy.js';
import { tradeClearedReceipt } from '../src/ui/station/tradeReceipt.js';

const BANNED = /\b(thanks?|congratulations|successfully|select|mission complete|line|lines|massline|tether|waves?|arena|level|credits)\b|!/i;

function wordCount(line) {
  const filled = line.replaceAll('{item}', 'Hull wash').replaceAll('{short}', '40');
  return filled.trim().split(/\s+/).length;
}

function allLines() {
  const out = [];
  for (const [face, kinds] of Object.entries(COUNTER_LINES)) {
    for (const [kind, lines] of Object.entries(kinds)) {
      for (const line of lines) out.push({ face, kind, line });
    }
  }
  return out;
}

test('counter lines: total is 40 with brief counts per face and kind', () => {
  assert.deepEqual(Object.keys(COUNTER_LINES), ['concourse', 'smelter', 'plateshop', 'claim']);
  const expected = {
    concourse: { sale: 8, refusal: 2, short: 2 },
    smelter: { sale: 6, refusal: 2, short: 2 },
    plateshop: { sale: 6, refusal: 2, short: 2 },
    claim: { sale: 4, refusal: 2, short: 2 },
  };
  let total = 0;
  for (const [face, kinds] of Object.entries(expected)) {
    for (const [kind, count] of Object.entries(kinds)) {
      assert.equal(COUNTER_LINES[face][kind].length, count, `${face}.${kind} count`);
      total += COUNTER_LINES[face][kind].length;
    }
  }
  assert.equal(total, 40);
  assert.equal(allLines().length, 40);
});

test('counter lines: every structure is frozen', () => {
  assert.ok(Object.isFrozen(COUNTER_LINES), 'COUNTER_LINES frozen');
  for (const [face, kinds] of Object.entries(COUNTER_LINES)) {
    assert.ok(Object.isFrozen(kinds), `${face} frozen`);
    for (const [kind, lines] of Object.entries(kinds)) {
      assert.ok(Object.isFrozen(lines), `${face}.${kind} frozen`);
    }
  }
});

test('counter lines: sale lines are at most 32 characters with no {', () => {
  for (const { face, kind, line } of allLines()) {
    if (kind !== 'sale') continue;
    assert.ok(line.length <= 32, `${face}.sale ${JSON.stringify(line)} is ${line.length} characters`);
    assert.ok(!line.includes('{'), `${face}.sale ${JSON.stringify(line)} contains {`);
  }
});

test('counter lines: refusal lines are at most 10 words when filled', () => {
  for (const { face, kind, line } of allLines()) {
    if (kind !== 'refusal') continue;
    assert.ok(wordCount(line) <= 10, `${face}.refusal ${JSON.stringify(line)} is ${wordCount(line)} words`);
  }
});

test('counter lines: short lines contain {short} and are at most 10 words when filled', () => {
  for (const { face, kind, line } of allLines()) {
    if (kind !== 'short') continue;
    assert.ok(line.includes('{short}'), `${face}.short ${JSON.stringify(line)} lacks {short}`);
    assert.ok(wordCount(line) <= 10, `${face}.short ${JSON.stringify(line)} is ${wordCount(line)} words`);
  }
});

test('counter lines: no line matches the banned pattern', () => {
  for (const { face, kind, line } of allLines()) {
    assert.ok(!BANNED.test(line), `${face}.${kind} ${JSON.stringify(line)} matches banned pattern`);
  }
});

test('counter lines: no string repeats across the file', () => {
  const lines = allLines().map(({ line }) => line);
  assert.equal(new Set(lines).size, lines.length);
});

test('counter lines: each kind of station has its own clerk, the same words for the same trade, and silence where nobody has written', () => {
  const at = (stationId, seed) => counterLine(stationId, 'sale', {}, seed);
  assert.ok(COUNTER_LINES.concourse.sale.includes(at('station_helios', 1)));
  assert.ok(COUNTER_LINES.smelter.sale.includes(at('station_ceres', 1)));
  assert.ok(COUNTER_LINES.claim.sale.includes(at('station_beltout', 1)));
  assert.ok(COUNTER_LINES.plateshop.sale.includes(at('station_forge', 1)));
  assert.equal(at('station_helios', 'a'), at('station_helios', 'a'));
  assert.equal(new Set(Array.from({ length: 80 }, (_, i) => at('station_helios', i))).size, 8, 'every line gets said');
  assert.equal(at('station_customs', 1), '');
  assert.equal(at('station_nowhere', 1), '');
});

test('counter lines: the market itself refuses and sells in the clerk\'s words', () => {
  const sim = createSimulation({ seed: 4242, systems: [economy] });
  try {
    const { state, bus } = sim;
    const desk = sim.registry.get('economy');
    state.mode = 'flight';
    state.ui.docked = true; state.ui.dockedStationId = 'station_ceres';
    state.player.credits = 0;
    state.player.cargo = { items: { cmdty_ore_iron: 5 }, usedVolume: 5, usedMass: 5, capVolume: 400, capMass: 400 };
    desk.ensureMarket('station_ceres');
    const toasts = [], trades = [];
    bus.on('toast', (p) => toasts.push(p.text));
    bus.on('economy:tradeCompleted', (p) => trades.push(p));

    const quote = desk.quote('station_ceres', 'cmdty_ore_iron', 'buy', 3);
    desk.handleTrade('cmdty_ore_iron', 'buy', 3);
    assert.ok(COUNTER_LINES.smelter.short.some((line) => toasts.at(-1)
      === line.replace('{item}', 'Iron Ore').replace('{short}', String(quote.total))), toasts.at(-1));

    desk.handleTrade('cmdty_ore_iron', 'sell', 2);
    const { detail } = tradeClearedReceipt(state, trades[0]);
    assert.ok(COUNTER_LINES.smelter.sale.some((line) => detail.endsWith(` · ${line}`)), detail);
  } finally { sim.dispose?.(); }
});
