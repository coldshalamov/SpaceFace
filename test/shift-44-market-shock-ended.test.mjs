// SHIFT-44 — a price shock that has run its course says "Ended" on the tape.
//
// `economy:eventEnded` had no listener, so a closed shock kept reading exactly like a live one.
// This drives the live producer end to end: the real economy injects the event (which emits
// `economy:eventStarted`, the line the tape cites) and its real edge pass emits the end. Nothing
// here sets a field by hand that the live path would not send.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { economy } from '../src/systems/economy.js';
import { createMarketNews, tickerItemText } from '../src/ui/marketNews.js';

const STATION = 'station_helios';
const CMDTY = 'cmdty_ore_iron';

function boot() {
  const sim = createSimulation({ seed: 4244, systems: [economy], updateOrder: [] });
  const news = createMarketNews({ bus: sim.bus, state: sim.state, helpers: {} });
  const econ = sim.registry.get('economy');
  const dispose = () => { news.destroy(); sim.dispose(); economy._instance = null; };
  return { sim, state: sim.state, bus: sim.bus, econ, news, dispose };
}

function endEdge(t, ev) {
  const clock = t.state.economy.econClock
    || (t.state.economy.econClock = { accumulator: 0, lastTickT: 0, ticksElapsed: 0 });
  clock.lastSweepT = ev.tStart;
  t.state.simTime = ev.tEnd + 1;
  t.econ._processEventEdges(t.state);
}

test('a closed price shock says Ended on its own tape line, silently, and a live one does not', () => {
  const t = boot();
  try {
    t.econ.ensureMarket(STATION);
    const ev = t.econ.injectEvent({ type: 'shortage', stationId: STATION, commodityId: CMDTY, duration: 120 });
    assert.ok(ev && ev.id, 'the real economy writes a live event');

    const line = () => t.news.getLog().find((rec) => rec && String(rec.eventId) === String(ev.id));
    const before = line();
    assert.ok(before, 'the start made the wire under the event id');
    assert.equal(tickerItemText(before), before.text, 'a live shock reads as published');
    assert.equal(before.ended, undefined);

    const text = before.text;

    // The shock is still running: a sweep inside its window leaves the line alone.
    t.state.economy.econClock = { accumulator: 0, lastTickT: 0, ticksElapsed: 0, lastSweepT: ev.tStart };
    t.state.simTime = ev.tStart + 10;
    t.econ._processEventEdges(t.state);
    assert.equal(line().ended, undefined, 'a running shock is never marked ended');

    // The real end edge. The same sweep may start unrelated scheduled events, so the wire can
    // grow by their lines; what must hold is that this shock still has exactly one line.
    endEdge(t, ev);
    const after = line();
    assert.equal(after.ended, true);
    assert.equal(after.text, text, 'the published words and citation are untouched');
    assert.equal(tickerItemText(after), `${text} · Ended`);
    assert.equal(after.endedAt, ev.tEnd + 1, 'stamped in sim time, never the wall clock');
    assert.equal(t.news.getLog().filter((rec) => rec && String(rec.eventId) === String(ev.id)).length, 1,
      'ending does not add a second line for the same shock');

    // The end handler itself is silent: a repeated end (a reload sweep) adds no line, toast or
    // headline and cannot double the word.
    const toasts = [];
    const headlines = [];
    t.bus.on('toast', (p) => toasts.push(p));
    t.bus.on('news:headline', (p) => headlines.push(p));
    const logLength = t.news.getLog().length;
    t.bus.emit('economy:eventEnded', { eventId: ev.id, stationId: STATION });
    assert.equal(t.news.getLog().length, logLength);
    assert.deepEqual(toasts, [], 'no toast or voice for the end');
    assert.deepEqual(headlines, [], 'no second news:headline for the end');
    assert.equal(tickerItemText(line()), `${text} · Ended`);
  } finally {
    t.dispose();
  }
});

test('an end for a shock the tape never cited changes nothing', () => {
  const t = boot();
  try {
    t.econ.ensureMarket(STATION);
    const ev = t.econ.injectEvent({ type: 'boom', stationId: STATION, commodityId: CMDTY, duration: 90 });
    const snapshot = JSON.stringify(t.news.getLog());
    t.bus.emit('economy:eventEnded', { eventId: 'evt_never_cited', stationId: STATION });
    t.bus.emit('economy:eventEnded', { stationId: STATION });
    t.bus.emit('economy:eventEnded', null);
    assert.equal(JSON.stringify(t.news.getLog()), snapshot);
    assert.ok(ev && ev.id);
  } finally {
    t.dispose();
  }
});

test('tickerItemText only ever adds the word to a record that was ended', () => {
  assert.equal(tickerItemText({ text: 'Iron is short at Helios.' }), 'Iron is short at Helios.');
  assert.equal(tickerItemText({ text: 'Iron is short at Helios.', ended: true }), 'Iron is short at Helios. · Ended');
  assert.equal(tickerItemText({ text: '', ended: true }), '', 'an empty line stays empty');
  assert.equal(tickerItemText(null), '');
});
