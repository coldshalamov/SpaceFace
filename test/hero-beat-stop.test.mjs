// fh2-engine-render-one-hitstop-writer: a hero hit stops the world once, from one place.
// The sim names the beat (heroBeat on tether:releaseRated); presentation's timeBeats.js is the
// only subscriber that bends time, through timeEffects.holdFor (scale 0.001 for 45 ms, easing
// back over 15 ms — never over 60 ms in all). The camera's general hold, the mass-line release
// snap's hsDur and feel's _holdCameraBeat are deleted: none of camera.js, masslinePresentation.js
// or feel.js may write the presentation scale, and a hero beat must not arm a camera-only hold.
// The death-cam hold is the one deliberate exception: framing, not a stop.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { workerRateAt } from './helpers/workerRateAt.mjs';
import { DEATH_CAM_HOLD_S, createChaseCamera } from '../src/render/camera.js';
import { feel } from '../src/render/feel.js';
import { resolveMasslineFeelPunch } from '../src/render/masslinePresentation.js';
import { HERO_TIME_BEAT_SOURCE, registerTimeBeats } from '../src/render/timeBeats.js';
import { HERO_BEAT_EVENT, heroBeat } from '../src/systems/heroBeat.js';

// Real camera controller, real feel owner, real heroBeat emitter and real timeBeats subscriber;
// only the DOM is stubbed (the rig the ovh-06a camera-discipline test uses).
function rig(t) {
  const player = { id: 1, pos: { x: 0, z: 0 }, hull: 1000, hullMax: 1000 };
  const state = {
    mode: 'flight',
    playerId: 1,
    simTime: 10,
    tick: 600,
    timeScale: 1,
    settings: { video: {}, accessibility: {} },
    ui: { screenStack: [], docked: false },
    entities: new Map([[1, player]]),
    camera: { zoom: 72, tilt: 60, lookAhead: 18, lerp: 6, trauma: 0 },
    input: { aimWorld: null },
    render: {},
  };
  const camera = createChaseCamera(state, { innerWidth: 1600, innerHeight: 900 });
  state.render.cameraCtrl = camera;

  const bus = createBus();
  const effects = createTimeEffects(state);
  const host = Object.create(feel);
  host._injectStyle = () => {};
  host._mountVignette = () => {};
  host._ensureVignette = () => null;
  host._updateSpeedLines = () => {};
  const edge = { style: {}, isConnected: true };
  host._ensureEdge = () => edge;
  host.init({ state, bus, timeEffects: effects });
  host._edgeEl = edge;

  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  const offTimeBeats = registerTimeBeats({ state, bus, timeEffects: effects });
  t.after(offTimeBeats);

  // The sim lane names the beat; the bridge carries it to presentation exactly once.
  const simState = { simTime: 1, playerId: 1, tick: 60, entities: new Map([[1, player]]) };
  const simBus = createBus();
  const source = Object.create(heroBeat);
  source.init({ state: simState, bus: simBus });
  t.after(() => source.destroy());
  simBus.on(HERO_BEAT_EVENT, (payload) => bus.emit(HERO_BEAT_EVENT, payload));

  return {
    state, camera, host, effects, bus, simBus, simState,
    at(ms) { now = ms; return workerRateAt(state, now); },
    setNow(ms) { now = ms; },
    // The payload the game really sends on a razor release (heroBeat reads exactly these).
    razorRelease() {
      simBus.emit('tether:releaseRated', {
        classification: 'razor', tonnageU: 200, targetX: 10, targetZ: 5,
      });
    },
  };
}

test('a razor release stops the world once through timeEffects; feel and the camera add no second stop', (t) => {
  const h = rig(t);

  // The presentation side of the very same release: feel resolves its mass-line punch.
  // It must carry no hitstop duration and must not bend time or hold the camera.
  h.bus.emit('tether:releaseRated', { classification: 'razor', tonnageU: 200 });
  const punch = resolveMasslineFeelPunch({ type: 'tether.release.razor', rating: 'razor' });
  assert.ok(punch, 'the razor punch still resolves (vignette/FOV channel)');
  assert.equal('hsDur' in punch, false, 'a punch carries no hitstop duration any more');
  assert.equal(typeof h.host._holdCameraBeat, 'undefined', 'feel has no camera-beat hold left');
  assert.equal(typeof h.camera.hold, 'undefined', 'the chase controller offers no general hold()');
  assert.equal(h.state.timeScale, 1, 'feel/mass-line never write the presentation scale');
  assert.deepEqual(h.effects.describeRequests(), {}, 'no time request from the release alone');
  assert.equal(h.camera.holdRemaining(), 0, 'no camera-only hold from the release');

  // The sim names the hero beat; timeBeats is the one writer that answers it.
  h.razorRelease();
  assert.equal(h.state.timeScale, 0.001, 'timeEffects alone changed the scale');
  assert.deepEqual(h.effects.describeRequests(), {
    [HERO_TIME_BEAT_SOURCE]: { scale: 0.001, releaseEaseMs: 15, holdUntilMs: 1045 },
  });
  assert.equal(h.camera.holdRemaining(), 0, 'the world stops; the camera never holds alone');

  // A second release inside the sim rearm writes nothing twice: one request, same deadline.
  h.razorRelease();
  assert.deepEqual(Object.keys(h.effects.describeRequests()), [HERO_TIME_BEAT_SOURCE]);
  assert.equal(h.effects.describeRequests()[HERO_TIME_BEAT_SOURCE].holdUntilMs, 1045,
    'stops never add');

  // Past the rearm a new beat overwrites the same single source — still exactly one stop.
  h.simState.simTime += 1;
  h.setNow(1020);
  h.razorRelease();
  assert.deepEqual(h.effects.describeRequests(), {
    [HERO_TIME_BEAT_SOURCE]: { scale: 0.001, releaseEaseMs: 15, holdUntilMs: 1065 },
  }, 'one source, refreshed — never a second writer stacked on top');

  // Under a tenth of a second all-in: held at 45 ms, fully back to 1 by 60 ms.
  assert.equal(h.at(1064), 0.001);
  assert.equal(h.at(1080), 1, 'the stop is over within 60 ms of the beat');
  assert.deepEqual(h.effects.describeRequests(), {});
});

test('the death-cam hold survives as framing only: it holds the picture and never bends time', (t) => {
  const h = rig(t);
  assert.equal(h.camera.holdRemaining(), 0);
  h.camera.deathCam();
  assert.equal(h.camera.isDeathCam(), true);
  assert.equal(h.camera.holdRemaining(), DEATH_CAM_HOLD_S, 'the death picture still holds');
  assert.equal(h.state.timeScale, 1, 'the death hold is not a hitstop');
  assert.deepEqual(h.effects.describeRequests(), {}, 'no time request armed by the death cam');
  h.camera.endDeathCam();
  assert.equal(h.camera.holdRemaining(), 0, 'the next flight frames normally');
});

test('camera.js, masslinePresentation.js and feel.js contain no presentation-scale writer', () => {
  const forbidden = [
    [/\.holdFor\s*\(/, 'holdFor (timeEffects.holdFor is the one stop writer, via timeBeats.js)'],
    [/\btimeScale\s*=(?!=)/, 'a direct timeScale write'],
    [/\bhsDur\b/, 'an hsDur hitstop duration on a punch'],
    [/_holdCameraBeat/, 'feel camera-beat hold'],
    [/\bCAMERA_HOLD_S\b/, 'the deleted general camera hold constant'],
    [/\.hold\s*\(/, 'a camera hold() call'],
  ];
  for (const name of ['camera.js', 'masslinePresentation.js', 'feel.js']) {
    const source = readFileSync(new URL(`../src/render/${name}`, import.meta.url), 'utf8');
    for (const [pattern, what] of forbidden) {
      assert.equal(pattern.test(source), false, `${name} must not contain ${what}`);
    }
  }
  const timeBeats = readFileSync(new URL('../src/render/timeBeats.js', import.meta.url), 'utf8');
  assert.match(timeBeats, /holdFor\(HERO_TIME_BEAT_SOURCE/,
    'timeBeats.js is the one place a hero beat becomes a stop');
});
