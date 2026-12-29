// PQ-163.03: the store-page sentence is shown once; leftover clauses are performed
// before minute ten. No invented stranger-playtest percentage.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { makeEntity } from '../src/core/entity.js';
import { RESCUE_PROOF_SEED, rescueRockHitDerelict } from '../src/onboarding/rescueOpening.js';
import { STORE_CLAUSES, STORE_SENTENCE, STORE_FLIGHT_SENTENCE, STORE_SENTENCE_WINDOW_S, allStoreClausesPerformedBefore, buildFirstHourSentenceEvent, freshStoreSentenceState, stampStoreClause, storeSentenceLine, strangerReadback } from '../src/onboarding/storeSentence.js';
import { onboarding } from '../src/systems/onboarding.js';
import { voiceArbiter } from '../src/ui/voiceArbiter.js';
import { stubElement } from './helpers/onboardingElement.mjs';

globalThis.document = {
  getElementById: () => null,
  querySelector: () => null,
  head: stubElement(),
  body: stubElement(),
  documentElement: null,
  createElement: () => stubElement(),
};

function makeState() {
  const player = makeEntity({
    type: 'ship',
    team: 1,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    radius: 8,
    data: {
      weapons: [{ defId: 'pulse_laser_s', _heat: 0, heatMax: 100 }],
      combat: {},
      ai: {},
    },
  });
  player.id = 1;
  return {
    meta: { seed: RESCUE_PROOF_SEED },
    simTime: 10,
    tick: 0,
    mode: 'flight',
    settings: { gameplay: { tutorialHints: true } },
    playerId: 1,
    player: { hints: {}, targetId: null },
    entities: new Map([[1, player]]),
    entityList: [player],
    nextEntityId: 10,
    freeIds: [],
    nav: {},
    combat: { attachments: { byId: {} } },
    input: {
      boost: false,
      autoTargetPath: { active: false, drawing: false, points: [] },
    },
    world: { activeSector: { stations: [], gates: [] } },
    story: { beatIndex: 0 },
  };
}

// Both harnesses step the REAL registry (createSimulation), not system update() directly: a
// flight tick runs the production full-tick branch (core preStep/sweep + onboarding in update
// order), and a docked tick runs the production frozen branch — keepalive only — where the
// HIDDEN_KEEPALIVE_SERVICES onboarding row (dockSentenceKeepalive) is the caller that delivers
// the deferred store sentence. Driving sys.update by hand would bypass that freeze gate, which
// is exactly the branch this file exists to prove.
function boot({ presenter = true } = {}) {
  const bus = createBus();
  const state = makeState();
  const spawned = [];
  const helpers = {
    spawnEntity(spec) {
      const entity = makeEntity(spec);
      entity.id = state.nextEntityId++;
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      spawned.push(entity);
      return entity;
    },
    removeEntity(id) {
      const entity = state.entities.get(id);
      if (entity) entity.alive = false;
    },
  };
  const seen = { rescue: [], firsthour: [], sentence: [], offers: [], presented: [], toast: [] };
  const sim = createSimulation({ seed: RESCUE_PROOF_SEED, state, bus, helpers, systems: [onboarding] });
  bus.on('rescue:started', (p) => seen.rescue.push({ event: 'rescue:started', ...p }));
  bus.on('rescue:beat', (p) => seen.rescue.push({ event: 'rescue:beat', ...p }));
  bus.on('rescue:complete', (p) => seen.rescue.push({ event: 'rescue:complete', ...p }));
  bus.on('firsthour:started', (p) => seen.firsthour.push({ event: 'firsthour:started', ...p }));
  bus.on('firsthour:verb', (p) => seen.firsthour.push({ event: 'firsthour:verb', ...p }));
  bus.on('firsthour:beat', (p) => seen.firsthour.push({ event: 'firsthour:beat', ...p }));
  bus.on('firsthour:complete', (p) => seen.firsthour.push({ event: 'firsthour:complete', ...p }));
  bus.on('firsthour:sentence', (p) => seen.sentence.push({ event: 'firsthour:sentence', ...p }));
  bus.on('toast', (p) => seen.toast.push(p));
  if (presenter) wireDockSentencePresenter(bus, state, seen);
  return { bus, state, sys: sim.registry.get('onboarding'), helpers, spawned, seen, sim };
}

// The live default route carries `helpers.voice` (voiceArbiter, registry slot 352 — before
// onboarding at 459). boot() above has no voice helper; this second harness wires the real
// arbiter in registry init + update order so the player's actual frozen-dock branch is the
// one under test — through the same real registry steps. Under both harnesses the sentence
// itself now travels the dock-surface offer/presented pair, never the arbiter queue.
function bootLive() {
  const bus = createBus();
  const state = makeState();
  const helpers = {
    spawnEntity(spec) {
      const entity = makeEntity(spec);
      entity.id = state.nextEntityId++;
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
    removeEntity(id) {
      const entity = state.entities.get(id);
      if (entity) entity.alive = false;
    },
  };
  const seen = { surface: [], clear: [], offers: [], presented: [], toast: [] };
  // Registry update order: the arbiter steps first, then onboarding may enqueue.
  const sim = createSimulation({
    seed: RESCUE_PROOF_SEED, state, bus, helpers, systems: [voiceArbiter, onboarding],
  });
  bus.on('voice:surface', (p) => seen.surface.push({ atS: state.simTime, ...p }));
  bus.on('voice:clear', (p) => seen.clear.push({ atS: state.simTime, ...p }));
  bus.on('toast', (p) => seen.toast.push({ atS: state.simTime, ...p }));
  wireDockSentencePresenter(bus, state, seen);
  return {
    bus, state, sys: sim.registry.get('onboarding'), arb: sim.registry.get('voiceArbiter'),
    helpers, seen, sim,
    step: (dt = 0.25) => sim.step(dt),
  };
}

// The real dock presenter contract (stationApp's 'firsthour:sentenceOffer' subscription):
// while the berth comms receipt is live it paints the offer once per offer id and answers
// 'firsthour:sentencePresented'. An offer the surface cannot draw — anything that arrives
// while undocked — goes unanswered, exactly like a receipt queued behind a hidden berth.
function wireDockSentencePresenter(bus, state, seen) {
  const presentedIds = new Set();
  bus.on('firsthour:sentenceOffer', (p = {}) => {
    seen.offers.push(p);
    const offerId = p.id != null ? String(p.id) : p.text;
    if (state.ui && state.ui.docked === true && typeof p.text === 'string' && p.text && !presentedIds.has(offerId)) {
      presentedIds.add(offerId);
      seen.presented.push({ atS: state.simTime, ...p });
      bus.emit('firsthour:sentencePresented', { id: offerId });
    }
  });
}

function launchDefaultRoute(h) {
  h.bus.emit('game:started', {});
  return h.state.onboarding;
}

function tick(h, dt = 0.25) {
  h.sim.step(dt);
}

function advanceTime(h, seconds = 5) {
  h.state.simTime += seconds;
}

function tutorialLines(h) {
  return (h.state.onboarding.tutorialLog || []).map((entry) => entry.text);
}

function rescueActor(h, slot) {
  // 5c5db013b7 (PLAY-ONE-OPENER) replaced onboarding.rescue with the opening cast.
  const id = h.state.onboarding.openingCast && h.state.onboarding.openingCast[slot];
  return id == null ? null : h.state.entities.get(id);
}

// Production route order (onboarding.js BEATS): tether, then the first Helios berth, then
// raid/claimed/seam/dock; the movement drills wait behind that dock (OPENING-1b —
// firstHalfHourPace.js: "the flight and gun drills wait behind the first dock").
function completeSwing(h) {
  const rock = rescueActor(h, 'rock');
  const derelict = rescueActor(h, 'derelict');
  h.bus.emit('tether:latched', { targetId: rock.id });
  h.bus.emit('tether:reel', { targetId: rock.id, before: 80, after: 50 });
  h.bus.emit('tether:released', { targetId: rock.id });
  rock.pos.x = derelict.pos.x + 20;
  rock.pos.z = derelict.pos.z;
  rock.vel.x = -30;
  rock.vel.z = 0;
  assert.ok(rescueRockHitDerelict(rock, derelict), 'swing setup is a genuine hit');
  tick(h);
}

test('a slow dock receives one offer in a frozen burst and can still request it immediately', () => {
  const h = boot({ presenter: false });
  const ob = launchDefaultRoute(h);
  h.state.ui = { docked: true, dockedStationId: 'station_helios' };
  let offers = 0;
  h.bus.on('firsthour:sentenceOffer', () => { offers++; });
  for (let i = 0; i < 14; i++) h.sim.step(1 / 60);
  assert.equal(offers, 1);
  assert.equal(ob.storeSentence.shown, false);
  h.sim.step(0.25);
  assert.equal(offers, 2, 'a missed delivery is retried');
  h.state.ui.dockedStationId = 'station_coalition';
  h.sim.step(1 / 60);
  assert.equal(offers, 3, 'a different berth is not the old pending delivery');
  ob.storeSentence = freshStoreSentenceState();
  h.sim.step(1 / 60);
  assert.equal(offers, 4, 'restored records never inherit a retry delay');
  wireDockSentencePresenter(h.bus, h.state, h.seen);
  h.bus.emit('ui:screenTop', { id: 'station' });
  assert.equal(offers, 5, 'a live surface never waits for the next retry');
  assert.equal(h.seen.presented.length, 1);
  assert.equal(ob.storeSentence.shown, true);
  h.sim.step(0.25);
  assert.equal(offers, 5);
});

test('store sentence is one exact line and does not import hudAttention', () => {
  assert.equal(STORE_SENTENCE, 'Light ships are ammunition. Swing a rock. Keep the speed.');
  assert.equal(storeSentenceLine(), STORE_SENTENCE);
  assert.equal(STORE_SENTENCE.includes('\n'), false, 'exactly one line');
  // X3: the in-flight lesson is one sentence; Adventure glass rejects multi-sentence prose.
  assert.equal(STORE_FLIGHT_SENTENCE, 'Light ships are ammunition.');
  assert.equal(/[.!?]\s+[A-Z]/.test(STORE_FLIGHT_SENTENCE), false,
    'the flight line is one sentence the glass can admit');
  assert.deepEqual(STORE_CLAUSES, ['swing', 'ammunition', 'speed']);
  assert.equal(STORE_SENTENCE_WINDOW_S, 600);
  assert.deepEqual(buildFirstHourSentenceEvent(12), {
    type: 'firsthour:sentence',
    shown: true,
    atS: 12,
  });
  const rec = freshStoreSentenceState();
  assert.equal(rec.shown, false);
  assert.equal(stampStoreClause(rec, 'swing', 40), true);
  assert.equal(stampStoreClause(rec, 'swing', 41), false, 'clause stamps once');
  assert.equal(stampStoreClause(rec, 'shove', 80), true);
  assert.equal(stampStoreClause(rec, 'boost', 120), true);
  assert.equal(allStoreClausesPerformedBefore(rec, 600), true);
  const src = readFileSync(fileURLToPath(new URL('../src/onboarding/storeSentence.js', import.meta.url)), 'utf8');
  assert.doesNotMatch(src, /hudAttention/, 'sentence copy must not live in or import hudAttention');
});

test('default New Game glass-gates the sentence in flight and shows it once at the dock', () => {
  const h = boot();
  launchDefaultRoute(h);
  // 5c5db013b7 (PLAY-ONE-OPENER): the default route stages the opening cast
  // (rock/derelict/asteroid) instead of the old leftover rescue/‘rescue:started’.
  assert.ok(h.state.onboarding.openingCast, 'default route stages the opening cast');
  assert.equal(h.state.onboarding.castStaged, true);
  assert.ok(h.state.onboarding.openingCast.rock != null, 'opening rock is staged');
  assert.ok(h.state.onboarding.openingCast.derelict != null, 'opening derelict is staged');
  assert.equal(h.state.onboarding.storeSentence.line, STORE_SENTENCE);

  // X3/W5: the store hook is prose, not a flight receipt — the Adventure glass refuses a
  // tutorial-channel sentence over rescue-start flight, so it defers instead of drawing.
  assert.equal(h.state.onboarding.storeSentence.shown, false,
    'the sentence must not draw over rescue-start flight');
  assert.equal(h.seen.sentence.length, 0, 'firsthour:sentence waits for an admitted surface');
  assert.equal(h.seen.offers.length, 0, 'the glass refuses the offer before any lane sees it');
  assert.equal(tutorialLines(h).filter((t) => t === STORE_FLIGHT_SENTENCE).length, 0);
  assert.equal(h.seen.toast.filter((t) => t && t.text === STORE_FLIGHT_SENTENCE).length, 0);

  // The deferred line lands once on the first glass-legal surface — the dock that owns the
  // store page it hooks. Production announces that surface through screenManager's forwarded
  // 'ui:screenTop' (the paused dock has no ticks to re-offer on); the harness emits the same
  // signal at dock, and the frozen-tick keepalive is the belt behind it. The berth receipt
  // paints the line; `shown` stamps only after the surface reports it presented — then silence.
  h.state.ui = { docked: true };
  h.bus.emit('ui:screenTop', { id: 'station' });
  tick(h);
  assert.equal(h.seen.presented.length, 1, 'the dock surface painted the line exactly once');
  assert.equal(h.seen.presented[0].text, STORE_FLIGHT_SENTENCE);
  assert.equal(h.state.onboarding.storeSentence.shown, true,
    'shown stamps after the admitted surface presented the line, not at offer time');
  assert.equal(h.seen.sentence.length, 1, 'firsthour:sentence fires exactly once');
  assert.equal(h.seen.sentence[0].type, 'firsthour:sentence');
  assert.equal(h.seen.sentence[0].shown, true);
  assert.equal(h.seen.sentence[0].atS, h.state.simTime, 'shownAt is the admitted surface time');
  const said = tutorialLines(h).filter((t) => t === STORE_FLIGHT_SENTENCE);
  assert.equal(said.length, 1, 'tutorial voice speaks the sentence once');
  assert.equal(h.seen.toast.filter((t) => t && t.text === STORE_FLIGHT_SENTENCE).length, 0,
    'the sentence belongs to the dock receipt — never the flight toast lane');
  const offersAfterPresent = h.seen.offers.length;

  // Silence: no second display if rescue:started is emitted again.
  h.bus.emit('rescue:started', { type: 'rescue:started', beats: ['swing', 'shove', 'grab'], atS: 11 });
  tick(h);
  assert.equal(h.seen.sentence.length, 1);
  assert.equal(h.seen.presented.length, 1);
  assert.equal(h.seen.offers.length, offersAfterPresent, 'once stamped, no offer is emitted again');
  assert.equal(tutorialLines(h).filter((t) => t === STORE_FLIGHT_SENTENCE).length, 1);
});

test('stranger readback fails closed when the sentence was only text', () => {
  const shownOnly = freshStoreSentenceState();
  shownOnly.shown = true;
  shownOnly.shownAt = 10;
  const empty = strangerReadback(shownOnly);
  assert.equal(empty.complete, false);
  assert.equal(empty.textOnly, true);
  assert.equal(empty.clauses.length, 0);
  assert.equal(empty.line, 'STRANGER_READBACK');
  console.log(`${empty.line} TEXT_ONLY`);
});

test('47-A scenario payload still skips the rail and never shows the sentence', () => {
  const h = boot();
  h.bus.emit('game:started', { source: 'sf-sim', scenario: '47a' });
  assert.equal(h.state.onboarding.rescue, undefined);
  assert.equal(h.state.onboarding.missingThree, undefined);
  assert.equal(h.state.onboarding.storeSentence, undefined);
  assert.equal(h.state.entityList.length, 1, 'no rescue bodies enter the harness snapshot');
  assert.deepEqual(h.seen.rescue, []);
  assert.deepEqual(h.seen.sentence, []);
  assert.deepEqual(h.seen.offers, []);
  assert.equal(tutorialLines(h).includes(STORE_FLIGHT_SENTENCE), false);
  assert.equal(h.seen.toast.some((t) => t && t.text === STORE_FLIGHT_SENTENCE), false);
});

test('with the live voice arbiter wired, the dock presenter delivers the line and the flight floor never takes it', () => {
  const h = bootLive();
  assert.equal(typeof h.helpers.voice.say, 'function', 'the live route hands onboarding a voice helper');
  launchDefaultRoute(h);

  // In flight the glass refuses the line: no offer is even emitted — nothing reaches the
  // arbiter queue, no floor, no fallback toast for the whole rescue drive.
  for (let i = 0; i < 120; i++) h.step();   // 30 s of sim on the flight glass
  assert.equal(h.seen.offers.length, 0, 'the glass refuses the offer before any lane sees it');
  assert.equal(h.seen.surface.filter((s) => s.text === STORE_FLIGHT_SENTENCE).length, 0,
    'the one-voice floor must not show the store hook over flight');
  assert.equal(h.seen.toast.filter((t) => t.text === STORE_FLIGHT_SENTENCE).length, 0);
  assert.equal(h.state.onboarding.storeSentence.shown, false);

  // The dock freeze skips every non-keepalive system — the arbiter among them — so the
  // keepalive caller offers the line to the admitted dock surface instead: the berth comms
  // receipt paints it, and only then does `shown` stamp. The frozen arbiter never sees it.
  h.state.ui = { docked: true };
  h.bus.emit('ui:screenTop', { id: 'station' });
  for (let i = 0; i < 40; i++) h.step();
  assert.ok(h.seen.offers.length >= 1, 'the live surface signal offered the line to the dock surface');
  assert.equal(h.seen.presented.length, 1, 'the berth receipt presented the line once');
  assert.equal(h.seen.presented[0].text, STORE_FLIGHT_SENTENCE);
  assert.equal(h.state.onboarding.storeSentence.shown, true,
    'shown stamps after the admitted surface presented the line, not at offer time');
  assert.equal(h.seen.surface.filter((s) => s.text === STORE_FLIGHT_SENTENCE).length, 0,
    'the one-voice flight floor never carries the store hook');
  const offersAfterPresent = h.seen.offers.length;

  // Launch: the line was already delivered berthed — the arbiter resumes with nothing
  // queued for it, so no surface, no mirror, no floor. Unrelated queued voices are not
  // promoted to serve it either: the arbiter simply never heard of this line.
  h.state.ui = { docked: false };
  for (let i = 0; i < 40; i++) h.step();
  assert.equal(h.seen.offers.length, offersAfterPresent, 'once stamped, no offer is emitted again');
  assert.equal(h.seen.surface.filter((s) => s.text === STORE_FLIGHT_SENTENCE).length, 0,
    'after launch the flight floor stays silent — delivery already happened at the dock');
  assert.equal(h.seen.toast.filter((t) => t.text === STORE_FLIGHT_SENTENCE).length, 0,
    'no toast mirror — the line belongs to the dock receipt alone');
  assert.equal(h.seen.clear.filter((c) => c.id === 'firsthour:sentence').length, 0,
    'the arbiter never held the line, so nothing is released');

  // Silence: a second rescue:started must not re-present.
  h.bus.emit('rescue:started', { type: 'rescue:started', beats: ['swing', 'shove', 'grab'], atS: h.state.simTime });
  h.state.ui = { docked: true };
  h.bus.emit('ui:screenTop', { id: 'station' });
  for (let i = 0; i < 40; i++) h.step();
  assert.equal(h.seen.presented.length, 1);
  assert.equal(h.seen.surface.filter((s) => s.text === STORE_FLIGHT_SENTENCE).length, 0);
});
