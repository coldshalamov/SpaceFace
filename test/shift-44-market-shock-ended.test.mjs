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

// ── The painted tape ───────────────────────────────────────────────────────────────────────────────
// renderTicker returns early without a document, so the tests above prove the record and the text
// helper but not that the tape span a player reads carries the word. This gives the module a minimal
// document (a `news-ticker` host, as the flight tape provides) and reads the span the real end edge
// repainted.

function fakeTapeDocument() {
  const make = () => {
    let text = '';
    const el = {
      children: [], attrs: {}, className: '', id: '', title: '', hidden: false, isConnected: false, parentNode: null,
      clientWidth: 0, style: { setProperty() {} },
      classList: { add() {}, remove() {}, contains: () => false },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      appendChild(child) { child.parentNode = this; child.isConnected = true; this.children.push(child); return child; },
      removeChild(child) { this.children = this.children.filter((c) => c !== child); child.isConnected = false; },
      closest: () => null,
      querySelector: () => null,
    };
    Object.defineProperty(el, 'textContent', {
      get() { return this.children.length ? this.children.map((c) => c.textContent).join('') : text; },
      set(v) { text = String(v); this.children = []; },
    });
    return el;
  };
  const host = make();
  host.id = 'news-ticker';
  host.isConnected = true;
  const document = {
    getElementById: (id) => (id === 'news-ticker' ? host : null),
    createElement: () => make(),
    documentElement: { classList: { contains: () => false } },
  };
  return { document, host };
}

test('the tape span the player reads says Ended after the real end edge, and not before', () => {
  const previous = globalThis.document;
  const previousWindow = globalThis.window;
  const tape = fakeTapeDocument();
  globalThis.document = tape.document;
  // The tape rotates on a 7 s window timer; hold the callbacks so the test turns it by hand.
  const timers = new Map();
  let timerId = 0;
  globalThis.window = {
    setTimeout: (fn) => { timers.set(++timerId, fn); return timerId; },
    clearTimeout: (id) => { timers.delete(id); },
  };
  const rotate = () => { const [id, fn] = [...timers.entries()].at(-1) || []; if (!fn) return false; timers.delete(id); fn(); return true; };
  let t = null;
  try {
    t = boot();
    t.econ.ensureMarket(STATION);
    const ev = t.econ.injectEvent({ type: 'shortage', stationId: STATION, commodityId: CMDTY, duration: 120 });
    const spans = () => (tape.host.children[0] ? tape.host.children[0].children : []);
    const line = () => t.news.getLog().find((rec) => rec && String(rec.eventId) === String(ev.id));
    assert.ok(line(), 'the start made the wire');
    assert.equal(t.news.getLog()[0], line(), 'the shock is the line the tape is showing');
    assert.equal(spans().length, 1, 'the tape painted one span');
    assert.equal(spans()[0].textContent, line().text, 'a live shock paints as published');
    assert.doesNotMatch(spans()[0].textContent, /Ended/);

    endEdge(t, ev);
    assert.equal(line().ended, true);
    assert.equal(spans().length, 1, 'the end repainted the one span, it did not add a second');
    // The sweep that closes the shock may start an unrelated one in front of it, and the tape then
    // shows that line first. Turn the tape (the 7 s rotation) until it reaches the shock's own line.
    const want = `${line().text} · Ended`;
    const seen = [];
    for (let turns = 0; turns <= t.news.getLog().length; turns += 1) {
      seen.push(spans()[0].textContent);
      if (spans()[0].textContent === want) break;
      assert.ok(rotate(), 'the tape has another line to turn to');
    }
    assert.equal(spans()[0].textContent, want, `the tape reaches the shock as "${want}"; it showed ${JSON.stringify(seen)}`);
    assert.equal(spans()[0].title, want, 'the hover text carries it too');
    assert.ok(seen.slice(0, -1).every((text) => !/ · Ended$/.test(text)), 'no other line on the tape claims to have ended');
  } finally {
    if (t) t.dispose();
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});
