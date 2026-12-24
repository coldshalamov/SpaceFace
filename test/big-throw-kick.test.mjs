import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';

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
  const cameraGate = state.render.cameraGate;
  const beats = Object.create(heroBeat);
  beats.init({ state, bus });
  t.after(() => beats.destroy());
  t.after(registerTimeBeats({ state, bus }));
  const collisions = Object.assign(Object.create(collisionConsequences), { state, bus });
  return {
    state, bus, camera, cameraGate, collisions,
    landThrow() { collisions._finishThrowImpact(null, CONTACT, 200, false, true); },
    drawHeldFrame(wallNowMs = 2000) { camera.follow(beginWorldFrame({ worldState: 'held', wallNowMs }), 1); },
  };
}

test('a heavy throw displaces the displayed camera along the projected normal and settles in 120 ms', (t) => {
  let now = 2_000;
  const quiet = rig(t);
  const hit = rig(t);
  hit.landThrow();
  now += 33; // The receipt can arrive just after a frame was submitted.
  quiet.drawHeldFrame(now);
  hit.drawHeldFrame(now);

  const quietCamera = quiet.camera.obj;
  const hitCamera = hit.camera.obj;
  const direction = new Vector3(CONTACT.normal.x, 0, CONTACT.normal.z)
    .projectOnPlane(quietCamera.getWorldDirection(new Vector3())).normalize();
  const offset = hitCamera.position.clone().sub(quietCamera.position);
  assert.ok(offset.distanceTo(direction.multiplyScalar(0.18)) < 1e-9);
  assert.ok(hitCamera.quaternion.equals(quietCamera.quaternion));
  assert.ok(hit.state.camera.focus.equals(quiet.state.camera.focus));
  assert.equal(hit.state.camera.eyeY, hitCamera.position.y, 'publish the kicked pose');

  now += 60;
  hit.drawHeldFrame(now);
  const halfway = hitCamera.position.distanceTo(quietCamera.position);
  assert.ok(halfway > 0 && halfway < offset.length());
  now += 60;
  hit.drawHeldFrame(now);
  assert.ok(hitCamera.position.equals(quietCamera.position), 'returns to the base pose during held world frames');
});

test('the kick gate admits one impulse per beat and reopens after cooldown', (t) => {
  const hit = rig(t);
  let beat;
  hit.bus.on(HERO_BEAT_EVENT, (payload) => { beat = payload; });
  hit.landThrow();
  hit.bus.emit(HERO_BEAT_EVENT, beat); // a repeated delivery of the real receipt
  hit.state.simTime += 0.1;
  hit.landThrow(); // the producer's rearm suppresses this receipt

  assert.deepEqual(hit.cameraGate.events().map(({ kind, ok }) => [kind, ok]), [
    ['kick', true], ['kick', false],
  ]);
  hit.state.simTime += 1;
  beginWorldFrame({ worldState: 'held', wallNowMs: 3100 });
  hit.landThrow();
  assert.equal(hit.cameraGate.counts().admitted.throwKillHeavy, 2);
});

test('the Screen shake slider scales the heavy-throw kick: 0% gives no kick, 50% gives half', (t) => {
  const still = rig(t, { screenShake: 0 });
  still.drawHeldFrame();
  const before = still.camera.obj.position.clone();
  still.landThrow();
  still.drawHeldFrame();
  assert.deepEqual(still.cameraGate.events(), [], 'a 0% shake slider sends no kick through the gate');
  assert.ok(still.camera.obj.position.equals(before), 'the camera does not move at 0% shake');

  const half = rig(t, { screenShake: 50 });
  half.landThrow();
  const events = half.cameraGate.events();
  assert.equal(events.length, 1, 'the scaled kick still passes the gate');
  assert.equal(events[0].kind, 'kick');
  assert.equal(events[0].ok, true);
  assert.equal(events[0].amount, 0.09, 'the kick amplitude is scaled by screenShakeScale before the gate');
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

test('a heavy throw in reduced effects leaves the camera still', (t) => {
  const reduced = rig(t, { arcadeEffects: 'reduced' });
  reduced.drawHeldFrame();
  const before = reduced.camera.obj.position.clone();
  reduced.landThrow();
  reduced.drawHeldFrame();

  assert.deepEqual(reduced.cameraGate.events(), []);
  assert.ok(reduced.camera.obj.position.equals(before));
});
