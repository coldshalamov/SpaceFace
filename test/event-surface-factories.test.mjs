import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scanLocalEventHelpers, registeredPresentationRanges, rows, computeForwardSet } from '../scripts/lib/eventSurfaceCensus.mjs';
import { createBreakwaterSpurPromptSystem } from '../src/features/breakwaterSpur/presentation.js';
import { crucibleDraftScreen } from '../src/ui/screens/crucibleDraft.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { MAIN_TO_SIM_BUS_EVENTS, KNOWN_UNFORWARDED_BUS_EVENTS } from '../src/core/mainToSimEventSurface.js';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';

test('local event parameters follow lexical helpers and the owning object across multiple hops', () => {
  const source = `
    function dispatch(ctx, kind, payload) { ctx.bus?.emit?.(kind, payload); }
    const screen = {
      relay(ctx, kind, payload) { dispatch(ctx, kind, payload); },
      choose(ctx) { this.relay(ctx, 'input:fit', {}); },
    };
    const other = { relay(ctx, kind) {}, choose(ctx) { this.relay(ctx, 'unsupported:method'); } };
    function queued(kind) { bus.queue(kind, {}); }
    queued('input:queued');
    function unrelated() { function queued(kind) {} queued('unsupported:shadow'); }
    function plugin(kind) { socket.emit(kind, {}); }
    plugin('unsupported:socket');
    function replaced(kind) { kind = 'actual:other'; bus.emit(kind); }
    replaced('unsupported:reassigned');
    foreign('unsupported:import');
  `;
  assert.deepEqual(scanLocalEventHelpers(source).filter(h => h.kind === 'literal')
    .map(h => [h.verb, h.type]).sort(), [['emit', 'input:fit'], ['queue', 'input:queued']]);
});

test('registration and manifest capability select factory ranges inside a shared module', () => {
  const files = new Map([
    ['registry', `import { makeGlass as createPrompt, makeSim } from 'feature';
      const entries = [['glass', createPrompt()], ['sim', makeSim()]];`],
    ['feature', `const glass = { name: 'glass', init(ctx) { ctx.bus.emit('input:choose'); } };
      const shadowed = { init(ctx) { ctx.bus.emit('unsupported:shadow'); } };
      export function makeGlass() { const shadowed = null; return Object.create(glass); }
      export function makeSim() { return { name: 'sim', init(ctx) { ctx.bus.on('input:choose', () => {}); } }; }`],
  ]);
  const ranges = registeredPresentationRanges('registry', {
    readSource: file => files.get(file), resolveModule: spec => spec,
    isPresentationId: id => id === 'glass',
  }).get('feature');
  const contains = offset => ranges.some(([start, end]) => start <= offset && offset < end);
  assert.equal(contains(files.get('feature').indexOf("ctx.bus.emit")), true);
  assert.equal(contains(files.get('feature').indexOf("ctx.bus.on")), false);
  assert.equal(contains(files.get('feature').indexOf("ctx.bus.emit('unsupported")), false);
});

test('actual prompt factory and current screen helper produce census-backed inputs', () => {
  const emitted = [], bus = createBus();
  const original = bus.emit;
  bus.emit = (type, payload) => { emitted.push(type); return original(type, payload); };
  const prompt = createBreakwaterSpurPromptSystem();
  let decision;
  prompt._deck = () => ({ offerDecision(spec) { decision = spec; }, resolveDecision() {} });
  prompt.init({ bus });
  try {
    prompt.offer({ revision: 'rev1', actions: [{ id: 'accept', label: 'Accept' }] });
    decision.onChoose('accept', 'keyboard');
    const screen = Object.assign(Object.create(crucibleDraftScreen), { refresh() {} });
    screen._requestReroll({ bus });
    const currentHelpers = scanLocalEventHelpers(readFileSync(new URL('../src/ui/screens/crucibleDraft.js', import.meta.url), 'utf8'));
    assert.ok(currentHelpers.some(hit => hit.type === emitted[1]));
    assert.equal(emitted.length, 2);
    for (const type of emitted) {
      const row = rows.find(row => row.type === type);
      assert.equal(row?.needsForward, true, `${type} has a main emitter and sim subscriber`);
      assert.equal(computeForwardSet().all.has(type), true);
    }
  } finally { prompt.destroy(); }
});

test('a shared system helper called by a page screen is attributed to the page emitter', () => {
  const row = rows.find(candidate => candidate.type === 'run:extractionRequested');
  assert.ok(row, 'the census sees the literal emit in src/systems/survivalExtraction.js');
  assert.ok(row.mainEmitters.includes('src/ui/screens/crucibleDraft.js'),
    'the screen importing requestSurvivalExtraction is a main-side emitter');
  assert.equal(row.needsForward, true);
  const g = computeForwardSet();
  assert.equal(g.censusTypes.has('run:extractionRequested'), true,
    'derived by the census, not filed under a manual dynamic/legacy exception');
  assert.equal(g.all.has('run:extractionRequested'), true);
});

test('candidate allow-set preserves live inputs in the real forwarder and refuses unsupported traffic', async () => {
  const candidate = computeForwardSet();
  const savedForward = [...MAIN_TO_SIM_BUS_EVENTS], savedKnown = [...KNOWN_UNFORWARDED_BUS_EVENTS];
  // Substitute generated data only in this test process. The shared leaf stays read-only.
  MAIN_TO_SIM_BUS_EVENTS.clear(); KNOWN_UNFORWARDED_BUS_EVENTS.clear();
  for (const type of candidate.all) MAIN_TO_SIM_BUS_EVENTS.add(type);
  for (const type of candidate.knownUnforwarded) KNOWN_UNFORWARDED_BUS_EVENTS.add(type);
  const bus = createBus(), outgoing = [];
  let receive, init, lane, lean;
  try {
    lane = createSimLaneRuntime({ state: createGameState(7), bus, registry: {}, helpers: {},
      flags: { lane: 'worker', sab: false, warnings: [] }, clockMode: 'worker-local',
      channelFactory: () => ({ onMessage(fn) { receive = fn; }, terminate() {},
        post(message) { if (message.kind === 'init') init = message;
          else if (message.kind === 'clockCommand') outgoing.push(message); } }) });
    lean = createLeanWorkerHarness({ init, host: null });
    receive({ kind: 'ready', seq: init.seq, leanTransport: lean.ready });
    await lane.readyPromise;
    const live = ['cinderglassJob:presentationReady', 'breakwaterSpur:action', 'counterweightCircuit:action',
      'run:draftLockRequested', 'run:draftRerollRequested', 'run:refitFitRequested',
      'run:refitSellRequested', 'run:refitStripRequested', 'ui:unfitModule', 'run:partialBankRequested'];
    for (const type of live) {
      assert.equal(rows.find(row => row.type === type)?.needsForward, true, type);
      bus.emit(type, { requestId: type });
      bus.queue(type, { requestId: `${type}:queued` });
    }
    for (const type of ['counterweightCircuit:inspect', 'unsupported:input', 'race:armed', 'game:started',
      'hud:receiptGeometryChanged', 'station:marketTradeIntentRetired', 'station:marketTradeReceiptRecovered', 'ui:toast']) bus.emit(type, {});
    // This channel runs no simulation: each command batch is answered by a bare lean durable that
    // names its commandSequence, which is what releases the lane to send the next batch.
    for (let i = 0, answered = 0; i < outgoing.length && answered < 200; i++, answered++) {
      lean.publish({ tick: i + 1, stateTick: i + 1, simTime: 0, commandSequence: outgoing[i].commandSequence, events: [] }, { deliver: receive });
      pumpLane(lane);
    }
    const sent = outgoing.flatMap(message => message.commands || []).filter(command => command.t === 'bus');
    assert.deepEqual(sent.map(command => command.p.emit), live.flatMap(type => [type, type]));
    assert.ok(sent.every(command => command.p.payload.requestId.startsWith(command.p.emit)));
  } finally {
    lane?.close();
    MAIN_TO_SIM_BUS_EVENTS.clear(); KNOWN_UNFORWARDED_BUS_EVENTS.clear();
    for (const type of savedForward) MAIN_TO_SIM_BUS_EVENTS.add(type);
    for (const type of savedKnown) KNOWN_UNFORWARDED_BUS_EVENTS.add(type);
  }
});

test('failed worker startup leaves local bus delivery untouched for retry', () => {
  const bus = createBus(), { emit, queue } = bus;
  const lane = createSimLaneRuntime({ state: createGameState(7), bus,
    channelFactory() { throw new Error('worker unavailable'); } });
  assert.equal(lane, null);
  assert.equal(bus.emit, emit);
  assert.equal(bus.queue, queue);
});

test('committed forward sets equal the generator output (drift guard; keeps voice:cancel forwarded)', () => {
  const g = computeForwardSet();
  assert.equal(g.all.has('voice:cancel'), true);
  assert.equal(MAIN_TO_SIM_BUS_EVENTS.has('voice:cancel'), true);
  assert.deepEqual([...MAIN_TO_SIM_BUS_EVENTS].sort(), [...g.all].sort(), 'regenerate: node scripts/lib/eventSurfaceCensus.mjs --forward-set src/core/mainToSimEventSurface.js');
  assert.deepEqual([...KNOWN_UNFORWARDED_BUS_EVENTS].sort(), [...g.knownUnforwarded].sort());
});
