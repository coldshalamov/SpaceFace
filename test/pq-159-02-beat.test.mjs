// PQ-159.02 — The beat: rated moments get a stinger; death gets a cam. Seed 15902.
// Fires on the moment detector only; headless sims unchanged.
// del-feel-zombie took the camera accent off the moment: the beat's only surviving effect is the
// audio stinger (the stunt grammar's own owner keeps its beat, and reduced motion keeps silence).
// The world clock belongs to explicit owners and automatic feedback never writes it.
import assert from 'node:assert/strict';
import test from 'node:test';

import { feel } from '../src/render/feel.js';
import { createChaseCamera } from '../src/render/camera.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createTimeEffects } from '../src/core/timeEffects.js';

const SEED = 15902; // was BEAT_SEED
const STINGER = 'moment.stinger';
const DT = 1 / 60;

function makeBody({ id, type = 'ship', x, z, vx = 0, vz = 0, radius = 7, mass = 20 }) {
  return {
    id, type, alive: true, collides: true, collisionMask: 0xffff,
    pos: { x, z }, vel: { x: vx, z: vz }, radius, mass, team: 0, flags: {}, data: {}, hull: 100,
  };
}

function entityHash(state) {
  const parts = [];
  for (const e of state.entities.values()) {
    parts.push([
      e.id,
      e.pos && e.pos.x,
      e.pos && e.pos.z,
      e.vel && e.vel.x,
      e.vel && e.vel.z,
      e.hull,
    ].join(':'));
  }
  return parts.sort().join('|');
}

function feelFixture() {
  const player = makeBody({ id: 1, x: 0, z: 0 });
  player.maxSpeed = 120;
  const state = {
    tick: 120,
    simTime: 2,
    mode: 'flight',
    playerId: 1,
    entities: new Map([[1, player]]),
    settings: { video: { fov: 50, motionReduce: false } },
    camera: { zoom: 144, tilt: 60, lookAhead: 18, lerp: 6, trauma: 0 },
    input: { aimWorld: null },
    player: {},
    ui: { screenStack: [], docked: false },
    render: {},
    rng: () => { throw new Error('presentation must not consume sim RNG'); },
  };
  globalThis.window = { innerWidth: 1600, innerHeight: 900 };
  const camera = createChaseCamera(state);
  camera.snapToPlayer();
  state.render.cameraCtrl = camera;
  const bus = createBus();
  const effects = createTimeEffects(state);
  const cues = [];
  bus.on('audio:cue', (c) => cues.push(c));
  const host = Object.create(feel);
  host._injectStyle = () => {};
  host._mountVignette = () => {};
  host._ensureVignette = () => null;
  host._updateSpeedLines = () => {};
  host.init({ state, bus, timeEffects: effects });
  return {
    state, bus, host, camera, player, cues, effects,
    frame: (dt = DT) => host.frame(dt, state),
  };
}

test('a rated moment plays exactly one stinger — no camera hold, no clock write', () => {
  const { state, bus, camera, cues, effects, frame } = feelFixture();
  camera.follow({ gameDt: DT, wallDt: DT, steerDt: DT });
  bus.emit('moment:holyShit', { score: 8, trickId: 'wrecking_ball' });
  frame(DT);

  assert.equal(state.timeScale, 1, 'a presentation beat must never write the world clock');
  assert.equal(camera.holdRemaining(), 0,
    'del-feel-zombie: the moment camera hold is deleted — the camera never answers a moment');
  assert.equal(cues.filter((c) => c && c.id === STINGER).length, 1, 'exactly one stinger fires');
  assert.equal(cues[0].importance, 0.9);
  assert.deepEqual(effects.describeRequests(), {}, 'and no time-effects request');

  for (let i = 0; i < 20; i++) frame(DT);
  assert.equal(state.timeScale, 1, 'the world clock never moves for a presentation beat');
  assert.equal(cues.length, 1, 'the stinger does not repeat on its own');
});

test('the stunt grammar keeps its own voice: no stinger from a stuntGrammar-owned moment', () => {
  const { bus, camera, cues, frame } = feelFixture();
  bus.emit('moment:holyShit', { score: 8, presentationOwner: 'stuntGrammar' });
  frame(DT);
  assert.equal(cues.length, 0, 'the stunt grammar owns its beat; feel stays silent');
  assert.equal(camera.holdRemaining(), 0);
});

test('collisions do not fire the rated-moment stinger', () => {
  const { bus, camera, cues, frame } = feelFixture();
  bus.emit('physics:impact', {
    tick: 10, aId: 1, bId: 2, dp: 1200, playerInvolved: true, playerDeltaV: 60,
    pos: { x: 4, z: 0 }, normal: { x: 1, z: 0 },
  });
  frame(DT);
  assert.equal(camera.holdRemaining(), 0, 'a collision must not arm the 150 ms camera hold');
  assert.equal(cues.some((c) => c && c.id === STINGER), false, 'collision is not a stinger');
});

test('reduced motion silences the stinger', () => {
  const fixture = feelFixture();
  fixture.state.settings.video.motionReduce = true;
  fixture.bus.emit('moment:holyShit', { score: 8 });
  fixture.frame(DT);
  assert.equal(fixture.cues.length, 0, 'reduced motion keeps the stinger off');
});

test('player death arms the death cam', () => {
  const { bus, camera, frame } = feelFixture();
  bus.emit('player:death', { pos: { x: 0, z: 0 } });
  frame(DT);
  assert.equal(camera.isDeathCam(), true);
  assert.ok(camera.holdRemaining() > 0.5, 'death cam holds longer than the 150 ms beat');
});

test('a new life ends the death cam; ending with no death is a no-op', () => {
  const { bus, camera, frame } = feelFixture();
  camera.endDeathCam();
  assert.equal(camera.isDeathCam(), false, 'no death cam armed — nothing to end');
  assert.equal(camera.holdRemaining(), 0);
  bus.emit('player:death', { pos: { x: 0, z: 0 } });
  frame(DT);
  assert.equal(camera.isDeathCam(), true);
  camera.endDeathCam();
  assert.equal(camera.isDeathCam(), false, 'the next flight frames normally');
  assert.equal(camera.holdRemaining(), 0, 'the death hold leaves with the cam');
});

test('headless sim hash is unchanged by the presentation beat', () => {
  const a = createGameState(SEED);
  const b = createGameState(SEED);
  assert.equal(entityHash(a), entityHash(b), 'same seed, same entities');

  const { state, bus, frame } = feelFixture();
  const before = entityHash(state);
  const timeBefore = state.simTime;
  bus.emit('moment:holyShit', { score: 12 });
  frame(DT);
  assert.equal(entityHash(state), before, 'the beat must not move sim bodies');
  assert.equal(state.simTime, timeBefore, 'the beat must not advance simTime');
  assert.equal(state.timeScale, 1, 'the beat is presentation only — the clock stays put');
});
