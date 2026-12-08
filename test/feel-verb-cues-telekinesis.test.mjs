// fh2-feel-verbs-tk-cast-sound — the telekinesis feel verbs have one ear owner.
//
// The sim emits `telekinesis:cast` as { thrown, tick, dir }; the caught ids live on the mirrored
// state.player.telekinesis.lastCast record (set immediately before the emit) and masses live on
// state.entities, the same live snapshot massAwareSound reads. These tests build exactly that
// production shape, never a payload field the sim does not send.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  FEEL_CANCEL_GAIN,
  FEEL_CANCEL_RECIPE,
  FEEL_CAST_MAX_SEMITONES,
  FEEL_CAST_LAYERS,
  FEEL_CATCH_PING,
  FEEL_LAYER_GAP_MS,
  registerFeelVerbCues,
  telekinesisCastRate,
} from '../src/audio/feelVerbCues.js';
import {
  REFUSAL_VOICE,
  installCombatVerbCueDispatch,
  verbCueDispatchIds,
} from '../src/audio/combatVerbCues.js';

function makeBus() {
  const subs = new Map();
  return {
    on(name, fn) {
      const list = subs.get(name) || [];
      list.push(fn);
      subs.set(name, list);
      return () => {};
    },
    emit(name, payload) {
      for (const fn of subs.get(name) || []) fn(payload);
    },
  };
}

function makeHarness({ ids = [], masses = [], thrown = ids.length, nowMs = 1000, clockS = 10 } = {}) {
  const entities = new Map();
  ids.forEach((id, i) => {
    entities.set(id, { id, mass: masses[i] ?? 2, pos: { x: 4 + i, z: 0 } });
  });
  const played = [];
  const host = {
    rt: { ctx: { currentTime: clockS } },
    state: {
      playerId: 1,
      player: { telekinesis: { lastCast: { tick: 600, boxes: [], dir: { x: 1, z: 0 }, ids } } },
      entities,
    },
    nowMs,
    _wallClockMs() { return this.nowMs; },
    play(recipe, opts) { played.push({ recipe, opts }); return { recipe }; },
    captions: [],
    _emitPresentationCaption(text, opts) { this.captions.push({ text, opts }); },
  };
  const bus = makeBus();
  registerFeelVerbCues(bus, host);
  return { bus, host, played, entities };
}

const CAST_RECIPES = new Set(FEEL_CAST_LAYERS.map((layer) => layer.recipe));
const CAST_PAYLOAD = Object.freeze({ thrown: 3, tick: 600, dir: { x: 1, z: 0 } });

test('a cast with three caught bodies is one cast voice (two layers) and three pings', () => {
  const h = makeHarness({ ids: [10, 11, 12], masses: [2, 2, 2] });
  h.bus.emit('telekinesis:cast', { ...CAST_PAYLOAD });

  const cast = h.played.filter((play) => CAST_RECIPES.has(play.recipe));
  const pings = h.played.filter((play) => play.recipe === FEEL_CATCH_PING.recipe);
  assert.equal(cast.length, 2, 'the cast is exactly the twang + shove pair');
  assert.equal(pings.length, 3, 'one ping per caught body');
  assert.equal(h.played.length, 5);

  assert.deepEqual(cast.map((play) => play.recipe), FEEL_CAST_LAYERS.map((layer) => layer.recipe));
  assert.equal(cast[0].opts.rate, cast[1].opts.rate, 'both cast layers share the mass pitch');
  assert.ok(cast[0].opts.rate < 1, 'a multi-body haul pitches down from unity');
  assert.equal(cast[0].opts.gain, FEEL_CAST_LAYERS[0].gain);
  assert.equal(cast[1].opts.gain, FEEL_CAST_LAYERS[1].gain);

  const starts = pings.map((play) => play.opts.startTime);
  assert.ok(starts.every((t) => Number.isFinite(t)), 'pings are scheduled on the audio clock');
  for (let i = 1; i < starts.length; i++) {
    assert.ok(Math.abs(starts[i] - starts[i - 1] - FEEL_CATCH_PING.gapS) < 1e-9, 'pings are 30 ms apart');
  }
  assert.equal(pings[0].opts.gain, FEEL_CATCH_PING.gain, 'pings sit -6 dB under the cast');
  assert.deepEqual(pings[0].opts.position, { x: 4, z: 0 }, 'a ping lands on the body it caught');
});

test('the cast pitch is monotone in caught mass and capped at four semitones', () => {
  assert.equal(telekinesisCastRate(2, 2), 1, 'one body is the unit');
  assert.equal(telekinesisCastRate(0, 2), 1, 'missing mass stays at unity');
  assert.equal(telekinesisCastRate(2, NaN), 1, 'missing first mass stays at unity');

  const light = telekinesisCastRate(4, 2);
  const heavy = telekinesisCastRate(16, 2);
  const huge = telekinesisCastRate(1e9, 2);
  assert.ok(light < 1 && heavy < light && huge < heavy, 'more caught mass means lower pitch');
  assert.ok(Math.abs(huge - Math.pow(2, -FEEL_CAST_MAX_SEMITONES / 12)) < 1e-12, 'the drop is capped');

  const lightH = makeHarness({ ids: [1, 2], masses: [2, 2] });
  const heavyH = makeHarness({ ids: [1, 2], masses: [2, 20] });
  lightH.bus.emit('telekinesis:cast', { thrown: 2, tick: 600, dir: { x: 1, z: 0 } });
  heavyH.bus.emit('telekinesis:cast', { thrown: 2, tick: 600, dir: { x: 1, z: 0 } });
  const lightRate = lightH.played.find((play) => play.recipe === FEEL_CAST_LAYERS[0].recipe).opts.rate;
  const heavyRate = heavyH.played.find((play) => play.recipe === FEEL_CAST_LAYERS[0].recipe).opts.rate;
  assert.ok(heavyRate < lightRate, 'the subscriber reads the live entity masses');
});

test('a recharging refusal maps to the deny voice, admitted once per 40 ms', () => {
  const h = makeHarness();
  h.bus.emit('telekinesis:refused', { reason: 'recharging', readyAt: 5 });
  assert.equal(h.played.length, 1);
  assert.equal(h.played[0].recipe, REFUSAL_VOICE);
  assert.equal(h.played[0].opts.gain, 0.62);

  h.bus.emit('telekinesis:refused', { reason: 'recharging', readyAt: 5 });
  assert.equal(h.played.length, 1, 'a held press does not machine-gun the deny tick');

  h.host.nowMs += FEEL_LAYER_GAP_MS;
  h.bus.emit('telekinesis:refused', { reason: 'recharging', readyAt: 5 });
  assert.equal(h.played.length, 2, 'the next press after the gap is heard');
});

test('only a cancelled aim lets go; cast and reset ends stay silent', () => {
  const h = makeHarness();
  h.bus.emit('telekinesis:end', { reason: 'cast' });
  h.bus.emit('telekinesis:end', { reason: 'reset' });
  h.bus.emit('telekinesis:end', { reason: 'window' });
  assert.equal(h.played.length, 0, 'the throw already spoke; these ends add no let-go');

  h.bus.emit('telekinesis:end', { reason: 'cancel' });
  assert.equal(h.played.length, 1);
  assert.equal(h.played[0].recipe, FEEL_CANCEL_RECIPE);
  assert.equal(h.played[0].opts.gain, FEEL_CANCEL_GAIN);
});

test('a huge haul pings at most six bodies', () => {
  const ids = [1, 2, 3, 4, 5, 6, 7, 8];
  const h = makeHarness({ ids, masses: ids.map(() => 1) });
  h.bus.emit('telekinesis:cast', { thrown: ids.length, tick: 601, dir: { x: 1, z: 0 } });
  assert.equal(h.played.filter((play) => play.recipe === FEEL_CATCH_PING.recipe).length, 6);
});

test('a whiffed cast and a second cast inside 40 ms stay silent', () => {
  const whiff = makeHarness({ ids: [], masses: [] });
  whiff.bus.emit('telekinesis:cast', { thrown: 0, tick: 600, dir: { x: 1, z: 0 } });
  assert.equal(whiff.played.length, 0, 'nothing caught, no charge spent: no heavy shove');

  const h = makeHarness({ ids: [1, 2], masses: [1, 1] });
  h.bus.emit('telekinesis:cast', { thrown: 2, tick: 1, dir: { x: 1, z: 0 } });
  const afterFirst = h.played.length;
  h.host.nowMs += FEEL_LAYER_GAP_MS - 1;
  h.bus.emit('telekinesis:cast', { thrown: 2, tick: 2, dir: { x: 1, z: 0 } });
  assert.equal(h.played.length, afterFirst, 'a second cast inside the layer gap does not stack');
});

test('the one subscriber list installs the feel verbs, and the table never doubles them', () => {
  for (const id of ['telekinesis:cast', 'telekinesis:refused', 'telekinesis:end']) {
    assert.equal(verbCueDispatchIds().includes(id), false, `${id} must have exactly one owner`);
  }

  const played = [];
  const host = {
    rt: {},
    state: { player: { telekinesis: { lastCast: null } }, entities: new Map() },
    play(recipe, opts) { played.push({ recipe, opts }); return { recipe }; },
  };
  const bus = makeBus();
  installCombatVerbCueDispatch(host, bus);
  bus.emit('telekinesis:refused', { reason: 'recharging', readyAt: 5 });
  assert.equal(played.length, 1, 'audio.init\'s one subscriber list reaches the feel verb voice');
  assert.equal(played[0].recipe, REFUSAL_VOICE);
});

test('telekinesis:cast has a single subscriber: audioSystem no longer plays a second cast voice', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/audio/audioSystem.js', import.meta.url), 'utf8');
  assert.equal(/bus\.on\(\s*'telekinesis:cast'/.test(src), false, 'audioSystem must not subscribe telekinesis:cast');
  assert.equal(src.includes('_onTelekinesisCast'), false, 'the old cast handler stays deleted');
});

test('one cast with two caught bodies shows exactly one caption, and every layer is captionOwned', () => {
  const h = makeHarness({ ids: [10, 11], masses: [2, 2] });
  h.bus.emit('telekinesis:cast', { thrown: 2, tick: 600, dir: { x: 1, z: 0 } });
  assert.equal(h.host.captions.length, 1);
  assert.equal(h.host.captions[0].text, 'The throw leaves the hand.');
  assert.equal(h.played.length, 4);
  assert.ok(h.played.every((p) => p.opts.captionOwned === true), 'no layer speaks its own rope caption');
});
