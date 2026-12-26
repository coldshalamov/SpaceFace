// fh2-mix-reel-complete-click — a completed reel ends with the existing hitch latch
// click after the reel whine falls silent; a break, cut or lost target during the same
// reel keeps its own voice and never borrows the click. Exercised through the live bus
// route (tether:reel steps into the massline instrument, tether:strain as the surviving
// line's cadence, tether:broken/tether:cut as the failure exits), plus the pure resolver.
import test from 'node:test';
import assert from 'node:assert/strict';

import { audio } from '../src/audio/audioSystem.js';
import { createBus } from '../src/core/eventBus.js';
import { RECIPES } from '../src/data/audioRecipes.js';
import {
  MASSLINE_REEL_COMPLETE,
  MASSLINE_REEL_SEAT_MIN_TRAVEL_WU,
  resolveReelCompleteClick,
  resolveReelSeatStep,
} from '../src/audio/masslineInstrument.js';

function makeHost() {
  const bus = createBus();
  const player = {
    id: 'player', alive: true, pos: { x: 0, z: 0 }, hull: 100, hullMax: 100, flags: {},
    tether: { active: true, load: 0.6, strain: 0.2, phase: 'loaded', targetId: 'wreck' },
  };
  const state = {
    playerId: 'player', simTime: 10, tick: 100,
    entities: new Map([['player', player], ['wreck', { id: 'wreck', pos: { x: 30, z: 0 }, mass: 400 }]]),
    player, input: {}, settings: { audio: { muted: false } }, ui: {}, audioRuntime: {},
  };
  const plays = [];
  const captions = [];
  const host = Object.create(audio);
  host.init({ state, bus, helpers: {} });
  host.play = (recipeId, opts = {}) => {
    const voice = { recipeId };
    plays.push({ recipeId, opts, voice });
    return voice;
  };
  host.rt.ctx = { currentTime: 100, state: 'running' };
  bus.on('presentation:caption', (p) => captions.push(p));
  return { host, bus, state, plays, captions };
}

const hitchPlays = (plays) => plays.filter((p) => p.recipeId === MASSLINE_REEL_COMPLETE.recipeId);
const reelIn = (bus, state, tick, before, after) => {
  state.tick = tick;
  state.simTime = tick / 60;
  if (host_now(hostRef) != null) hostRef.rt.ctx.currentTime = tick / 60;
  bus.emit('tether:reel', { actorId: 'player', targetId: 'wreck', before, after });
};
const hostRefHolder = { host: null };
function hostRef() { return hostRefHolder.host; }
function host_now(h) { return h && h.rt && h.rt.ctx ? h.rt.ctx.currentTime : null; }
const strainAt = (bus, state, tick) => {
  state.tick = tick;
  state.simTime = tick / 60;
  if (hostRef() && hostRef().rt.ctx) hostRef().rt.ctx.currentTime = tick / 60;
  bus.emit('tether:strain', { ratio: 0.2 });
};

test('pure seat law: travel floor, silence gap and a live line are all required', () => {
  const voice = resolveReelCompleteClick({ armed: true, travelWU: 60, lastReelTick: 100, nowTick: 130, lineActive: true });
  assert.equal(voice.recipeId, 'sfx_hitch_latch', 'the existing hitch latch, never a generic confirm');
  assert.equal(voice.caption, 'Rope seated.');
  assert.equal(voice.play, true);
  assert.equal(resolveReelCompleteClick({ armed: false, travelWU: 60, lastReelTick: 100, nowTick: 130, lineActive: true }), null, 'pay-out / cleared bout never seats');
  assert.equal(resolveReelCompleteClick({ armed: true, travelWU: MASSLINE_REEL_SEAT_MIN_TRAVEL_WU - 1, lastReelTick: 100, nowTick: 130, lineActive: true }), null, 'a tap on the winch is not a completed reel');
  assert.equal(resolveReelCompleteClick({ armed: true, travelWU: 60, lastReelTick: 100, nowTick: 110, lineActive: true }), null, 'still inside the whine cadence — not yet silent');
  assert.equal(resolveReelCompleteClick({ armed: true, travelWU: 60, lastReelTick: 100, nowTick: 130, lineActive: false }), null, 'a dead line is a break/cut/lost target, whose own voice spoke');
  assert.ok(RECIPES.some((r) => r.id === MASSLINE_REEL_COMPLETE.recipeId), 'recipe already exists — no new recording');

  let bout = resolveReelSeatStep(null, 200, 170);
  assert.deepEqual({ ...bout }, { armed: true, travelWU: 30 });
  bout = resolveReelSeatStep(bout, 170, 190);
  assert.deepEqual({ ...bout }, { armed: false, travelWU: 0 }, 'pay-out disarms the bout');
});

test('live route: reel-in travel, whine falls silent, hitch latch seats exactly once', () => {
  const { host, bus, state, plays, captions } = makeHost();
  hostRefHolder.host = host;
  reelIn(bus, state, 100, 200, 180);
  reelIn(bus, state, 101, 180, 140);
  assert.ok(plays.some((p) => p.recipeId === 'sfx_massline_reel_whine'), 'unchanged default path: the reel whine still plays');

  strainAt(bus, state, 110);
  assert.equal(hitchPlays(plays).length, 0, 'no click while the whine cadence is still warm');

  strainAt(bus, state, 125);
  const clicks = hitchPlays(plays);
  assert.equal(clicks.length, 1, 'the completed reel seats with one hitch latch click');
  assert.equal(clicks[0].opts.gain, MASSLINE_REEL_COMPLETE.gain);
  assert.equal(clicks[0].opts.captionOwned, true);
  assert.ok(captions.some((c) => c.text === MASSLINE_REEL_COMPLETE.caption), 'caption names the seat');

  strainAt(bus, state, 150);
  assert.equal(hitchPlays(plays).length, 1, 'one click per bout — later strain receipts do not re-seat');
  assert.equal(host.rt._reelSeatArmed, false);
});

test('live route: a snapped line during the same reel never borrows the click', () => {
  const { host, bus, state, plays } = makeHost();
  hostRefHolder.host = host;
  reelIn(bus, state, 200, 200, 150);
  state.tick = 202;
  bus.emit('tether:broken', { targetId: 'wreck', reason: 'overload' });
  state.player.tether.active = false;
  strainAt(bus, state, 240);
  assert.equal(hitchPlays(plays).length, 0, 'break keeps its own voice; no seat click after it');
  assert.equal(host.rt._reelSeatArmed, false);
});

test('live route: a cut during the reel keeps the twang and never seats', () => {
  const { host, bus, state, plays } = makeHost();
  hostRefHolder.host = host;
  reelIn(bus, state, 300, 200, 140);
  state.tick = 302;
  bus.emit('tether:cut', { targetId: 'wreck' });
  strainAt(bus, state, 340);
  assert.equal(hitchPlays(plays).length, 0);
  assert.ok(plays.some((p) => p.recipeId === 'sfx_tether_twang'), 'the cut voice is unchanged');
});

test('live route: a tap and a pay-out never seat; attach keeps the bare latch', () => {
  const { host, bus, state, plays } = makeHost();
  hostRefHolder.host = host;
  // Unchanged default path first: attach still plays the authored latch.
  state.tick = 400;
  bus.emit('tether:attached', { targetId: 'wreck', actorId: 'player' });
  assert.ok(plays.some((p) => p.recipeId === 'sfx.tetherLatch'), 'attach latch is untouched');

  // A short tap: 10 WU of travel, then silence — below the seat floor.
  reelIn(bus, state, 410, 200, 190);
  strainAt(bus, state, 450);
  assert.equal(hitchPlays(plays).length, 0, 'a momentary tap does not seat');

  // A real haul undone by paying back out before it settles.
  reelIn(bus, state, 460, 200, 140);
  reelIn(bus, state, 461, 140, 185);
  strainAt(bus, state, 500);
  assert.equal(hitchPlays(plays).length, 0, 'pay-out disarmed the bout');
});
