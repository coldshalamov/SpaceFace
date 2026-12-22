// W2-AUDIO-DUCK-CEILING — one owner for the music duck.
//
// `_duckMusic` only files a request; `_applySettings` is the one writer of the music level and
// folds the live duck into its target (attack straight to depth, 0.15 s exponential release).
import assert from 'node:assert/strict';
import test from 'node:test';

import { audio } from '../src/audio/audioSystem.js';
import { MIX_BUS_LEVELS } from '../src/audio/outputMix.js';

function makeParam(ctx) {
  const p = {
    value: 0.0001, scheduled: 0.0001,
    cancelScheduledValues() {},
    setValueAtTime(v) { ctx.writes++; p.value = v; p.scheduled = v; },
    linearRampToValueAtTime(v) { ctx.writes++; p.scheduled = v; },
    exponentialRampToValueAtTime(v) { p.scheduled = v; },
    setTargetAtTime(v) { p.scheduled = v; },
  };
  return p;
}

const SETTINGS = { master: 0.55, sfx: 0.7, engine: 0.7, ambient: 0.7, combat: 0.7, ui: 0.7, comms: 0.7, music: 0.32, muted: false };
// The music slider above sits at its default, which is full level.
const MUSIC_FULL = MIX_BUS_LEVELS.music;

function makeHost() {
  const ctx = { state: 'running', currentTime: 0, writes: 0 };
  const rt = { ctx, sidechainDuck: 1, _paused: false, _bulletTimeMusicMult: 1, _busGainCache: null, _bedTargetCache: null };
  for (const k of ['masterGain', 'engineBus', 'ambientBus', 'combatBus', 'uiBus', 'commsBus', 'musicBus']) {
    rt[k] = { gain: makeParam(ctx), connect() {}, disconnect() {} };
  }
  const host = Object.create(audio);
  host.rt = rt;
  host.state = { settings: { audio: SETTINGS } };
  let wall = 1000;
  host._wallClockMs = () => wall;
  const frames = (n, dt = 1 / 60) => {
    for (let i = 0; i < n; i++) { ctx.currentTime += dt; wall += dt * 1000; host._applySettings(); }
  };
  return { host, rt, ctx, frames, setWall: (v) => { wall = v; }, getWall: () => wall };
}
const level = (rt) => rt.musicBus.gain.scheduled;

test('a mission duck holds the music near half for 30 frames', () => {
  const { host, rt, frames } = makeHost();
  frames(300);
  assert.equal(level(rt), MUSIC_FULL);
  host._duckMusic(1.0, { source: 'mission' });
  frames(30);
  assert.ok(level(rt) <= MUSIC_FULL * 0.55, `ducked: ${level(rt)} vs ${MUSIC_FULL}`);
});

test('after expiry and release the level is exact and automation returns to zero', () => {
  const { host, rt, ctx, frames } = makeHost();
  frames(300);
  host._duckMusic(0.5, { source: 'mission' });
  frames(180);
  assert.equal(level(rt), MUSIC_FULL, 'back on the settings target exactly');
  ctx.writes = 0;
  frames(60);
  assert.equal(ctx.writes, 0, 'no automation once released');
});

test('a deep death duck survives a shallow mission duck expiring', () => {
  const { host, rt, frames } = makeHost();
  frames(300);
  host._duckMusic(2.0, { source: 'death', gain: 0.4 });
  host._duckMusic(0.5, { source: 'mission', gain: 0.6 });
  frames(100); // 1.67 s: mission expired at 0.5 s, death still live
  assert.ok(Math.abs(level(rt) - MUSIC_FULL * 0.4) < 1e-12, `held at 0.4: ${level(rt) / MUSIC_FULL}`);
});

test('a same-source re-fire extends but never shortens or lightens the duck', () => {
  const { host, rt } = makeHost();
  host._duckMusic(2.0, { source: 'mission', gain: 0.4 });
  const [req] = rt._musicDuckReqs;
  const end = req.endS;
  host._duckMusic(0.1, { source: 'mission', gain: 0.9 });
  assert.equal(rt._musicDuckReqs.length, 1);
  assert.equal(rt._musicDuckReqs[0].endS, end, 'not shortened');
  assert.equal(rt._musicDuckReqs[0].gain, 0.4, 'not lightened');
  host.rt.ctx.currentTime = 1;
  host._duckMusic(3.0, { source: 'mission', gain: 0.3 });
  assert.equal(rt._musicDuckReqs[0].endS, 4, 'extended');
  assert.equal(rt._musicDuckReqs[0].gain, 0.3, 'deeper gain kept');
});

test('a pause during a duck leaves the bus silent and unpausing is not ducked', () => {
  const { host, rt, frames } = makeHost();
  host._ensureContinuousSources = () => {}; // the bare ctx has no node factories
  rt._alarmNext = { lowShield: 0, lowHull: 0 };
  frames(300);
  host._duckMusic(5.0, { source: 'mission' });
  frames(10);
  host._onPause(true);
  assert.deepEqual(rt._musicDuckReqs, []);
  host._onPause(false);
  frames(120);
  assert.equal(level(rt), MUSIC_FULL, 'resumed at full level');
});

test('FX-25: overlapping causes hold the deepest duck, they never multiply', () => {
  const { host, rt, frames } = makeHost();
  frames(300);
  host._duckMusic(2.0, { source: 'mission', gain: 0.5 });
  host._duckMusic(2.0, { source: 'alarm', gain: 0.4 });
  frames(10);
  assert.equal(rt._musicDuckReqs.length, 2);
  assert.ok(Math.abs(level(rt) - MUSIC_FULL * 0.4) < 1e-12, `one duck at 0.4: ${level(rt) / MUSIC_FULL}`);
});

test('FX-25: a repeated pause decision clears a duck only when the pause really changed', () => {
  const { host, rt, frames } = makeHost();
  host._ensureContinuousSources = () => {};
  rt._alarmNext = { lowShield: 0, lowHull: 0 };
  frames(300);
  host._duckMusic(2.0, { source: 'mission', gain: 0.5 });
  frames(10);
  host._onPause(false); // a screen opened over live play: same answer as before
  assert.equal(rt._musicDuckReqs.length, 1, 'the live duck stands');
  assert.ok(Math.abs(level(rt) - MUSIC_FULL * 0.5) < 1e-9, 'and the ramp lands on the ducked level');

  host._onPause(true);
  host._onPause(true); // dock and its screen both ask for the same pause
  host._onPause(false);
  assert.deepEqual(rt._musicDuckReqs, []);
  frames(120);
  assert.equal(level(rt), MUSIC_FULL);
});

test('a wall-clock expiry releases the duck while the audio clock is frozen', () => {
  const { host, rt, ctx, setWall, getWall } = makeHost();
  for (let i = 0; i < 5; i++) host._applySettings();
  host._duckMusic(1.0, { source: 'mission' });
  host._applySettings();
  assert.ok(level(rt) <= MUSIC_FULL * 0.55);
  const frozen = ctx.currentTime;
  for (let i = 0; i < 200; i++) { setWall(getWall() + 20); host._applySettings(); }
  assert.equal(ctx.currentTime, frozen);
  assert.equal(level(rt), MUSIC_FULL);
});
