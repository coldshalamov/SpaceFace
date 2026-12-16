import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { createGameState } from '../src/core/gameState.js';
import { audio } from '../src/audio/audioSystem.js';
import {
  WRECK_SPLIT_GAIN,
  WRECK_SPLIT_MIN_PIECES,
  WRECK_SPLIT_PIECES_CAP,
  WRECK_SPLIT_PIECES_STEP,
  WRECK_SPLIT_RATE,
  WRECK_SPLIT_RECIPE,
  wreckSplitVoice,
} from '../src/audio/feelVerbCues.js';
import { spawnFracturePieces } from '../src/systems/hullFracture.js';

function fractureSound(mass, radius) {
  const state = createGameState(231);
  state.mode = 'flight';
  state.simTime = 10;
  state.tick = 600;
  state.world.currentSectorId = 'test';
  const ctx = { state, bus: createBus(), helpers: {} };
  Object.create(core).init(ctx);
  const plays = [];
  const host = Object.create(audio);
  host.state = state;
  host.rt = {};
  host.init(ctx);
  host.play = (recipe, opts) => {
    if (recipe === WRECK_SPLIT_RECIPE) plays.push(opts);
    return { recipe };
  };
  const victim = ctx.helpers.spawnEntity({
    type: 'ship', pos: { x: 80, z: -40 }, vel: { x: 0, z: 0 }, radius, mass,
    hull: 100, hullMax: 100, collides: true, data: {},
    physicsBody: { shape: 'capsule', dynamic: true, mass, radius },
  });
  const hit = {
    victimId: victim.id, pos: victim.pos, vel: victim.vel, radius, mass,
    normal: { x: 1, z: 0 }, closingSpeed: 50, count: 2, tick: state.tick,
  };
  assert.equal(spawnFracturePieces(ctx, hit).pieces.length, 2);
  assert.equal(spawnFracturePieces(ctx, hit), null, 'the same breakup cannot play twice');
  assert.equal(plays.length, 1);
  assert.deepEqual(plays[0].position, { x: 80, z: -40 });
  assert.equal(plays[0].captionOwned, true);
  return plays[0];
}

test('heavier hulls tear louder and lower at the split site without a second caption', () => {
  const medium = fractureSound(50, 14);
  const heavy = fractureSound(120, 18);
  assert.equal(medium.gain, WRECK_SPLIT_GAIN.medium);
  assert.equal(medium.rate, WRECK_SPLIT_RATE.medium);
  assert.equal(heavy.gain, WRECK_SPLIT_GAIN.heavy);
  assert.equal(heavy.rate, WRECK_SPLIT_RATE.heavy);
  assert.ok(heavy.gain > medium.gain && heavy.rate < medium.rate);
});

test('a four-piece capital is louder than a two-piece one, by no more than the cap', () => {
  const site = { x: 12, z: -8 };
  const two = wreckSplitVoice({ pos: site, massClass: 'capital', pieces: 2 });
  const four = wreckSplitVoice({ pos: site, massClass: 'capital', pieces: 4 });
  const many = wreckSplitVoice({ pos: site, massClass: 'capital', pieces: 12 });

  assert.equal(two.gain, WRECK_SPLIT_GAIN.capital, 'the minimum split keeps the class base');
  assert.equal(four.gain, WRECK_SPLIT_GAIN.capital + 2 * WRECK_SPLIT_PIECES_STEP);
  assert.ok(four.gain > two.gain, 'a four-piece break carries more body');
  assert.ok(four.gain - two.gain <= WRECK_SPLIT_PIECES_CAP, 'the piece step is capped');
  assert.equal(many.gain, WRECK_SPLIT_GAIN.capital + WRECK_SPLIT_PIECES_CAP, 'the cap holds');
  assert.ok(four.rate === two.rate && many.rate === two.rate, 'pieces never change the pitch');
  assert.deepEqual(four.position, site);
});

test('a light, classless, single-piece or siteless payload never reaches play', () => {
  assert.equal(wreckSplitVoice(null), null);
  assert.equal(wreckSplitVoice({ pos: { x: 0, z: 0 }, pieces: 2 }), null, 'missing class');
  assert.equal(wreckSplitVoice({ pos: { x: 0, z: 0 }, massClass: 'light', pieces: 2 }), null, 'light');
  assert.equal(wreckSplitVoice({ pos: { x: 0, z: 0 }, massClass: 'medium', pieces: 1 }), null, 'one piece');
  assert.equal(wreckSplitVoice({ pos: { x: 0, z: 0 }, massClass: 'medium', pieces: 'two' }), null, 'non-numeric pieces');
  assert.equal(wreckSplitVoice({ massClass: 'medium', pieces: 2 }), null, 'no site');
  assert.equal(wreckSplitVoice({ pos: { x: NaN, z: 0 }, massClass: 'medium', pieces: 2 }), null);
  assert.equal(wreckSplitVoice({ pos: { x: 0, z: Infinity }, massClass: 'medium', pieces: 2 }), null);
  assert.equal(
    wreckSplitVoice({ pos: { x: 1, z: 2 }, massClass: 'medium', pieces: WRECK_SPLIT_MIN_PIECES }).recipe,
    WRECK_SPLIT_RECIPE,
  );
});
