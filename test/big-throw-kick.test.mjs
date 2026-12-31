import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createChaseCamera } from '../src/render/camera.js';
import { createCameraGate } from '../src/render/shakeAdmission.js';
import { registerTimeBeats } from '../src/render/timeBeats.js';
import { beginWorldFrame } from '../src/render/worldFrame.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { HERO_BEAT_EVENT, heroBeat } from '../src/systems/heroBeat.js';

const VIEWPORT = { innerWidth: 1600, innerHeight: 900 };
const CONTACT = { pos: { x: 70, z: 9 }, normal: { x: 0.6, z: 0.8 } };

function rig(t, video = {}) {
  beginWorldFrame({ worldState: 'held', wallNowMs: 2000 });
  const player = {
    id: 1, type: 'ship', alive: true, radius: 6,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {},
  };
  const state = {
    mode: 'flight', playerId: player.id, entities: new Map([[player.id, player]]), simTime: 10,
    settings: { video: { fov: 50, ...video } },
    camera: { zoom: 144, tilt: 60 },
    render: { cameraGate: createCameraGate() },
  };
  const bus = createBus();
  const camera = createChaseCamera(state, VIEWPORT, null, bus);
  state.render.cameraCtrl = camera;
  camera.snapToPlayer();
  const beats = Object.create(heroBeat);
  beats.init({ state, bus });
  t.after(() => beats.destroy());
  t.after(registerTimeBeats({ state, bus }));
  const collisions = Object.assign(Object.create(collisionConsequences), { state, bus });
  return {
    state, bus, camera, collisions,
    landThrow() { collisions._finishThrowImpact(null, CONTACT, 200, false, true); },
    drawHeldFrame(wallNowMs = 2000) { camera.follow(beginWorldFrame({ worldState: 'held', wallNowMs }), 1); },
  };
}

test('a heavy throw that lands leaves the picture still', (t) => {
  const hit = rig(t);
  hit.drawHeldFrame(2000);
  const before = hit.camera.obj.position.clone();
  let beats = 0;
  hit.bus.on(HERO_BEAT_EVENT, () => beats++);
  hit.landThrow();
  for (let now = 2016; now < 2200; now += 16) {
    hit.drawHeldFrame(now);
    assert.ok(hit.camera.obj.position.equals(before));
  }
  assert.equal(beats, 1);
});

test('a thrown wreck that kills a light ship is the hero shot; a rock or your own hull is not', (t) => {
  const { state, bus, collisions } = rig(t);
  const causes = [];
  bus.on(HERO_BEAT_EVENT, (beat) => causes.push(beat.cause));
  const victim = { id: 2, type: 'ship', team: 1, alive: false, data: { ai: { huntPlayer: true } } };
  const hits = (type, thrown, who = victim) => {
    state.simTime += 1;
    collisions._finishThrowImpact({ id: 9, type }, CONTACT, 14, false, thrown, who);
  };
  hits('asteroid', true);
  hits('wreck', false);
  hits('wreck', true, { ...victim, team: 0 });
  assert.deepEqual(causes, []);
  hits('wreck', true);
  assert.deepEqual(causes, ['caromKill']);
});
