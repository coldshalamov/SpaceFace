// Drive the production impact handlers and read the Three camera that would be drawn.
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { heroBeat } from '../src/systems/heroBeat.js';
import { createChaseCamera } from '../src/render/camera.js';
import { feel } from '../src/render/feel.js';
import { createCameraGate } from '../src/render/shakeAdmission.js';
import { registerTimeBeats } from '../src/render/timeBeats.js';
import { beginWorldFrame, resetWorldFrame } from '../src/render/worldFrame.js';

function probe(screenShake, reduced = false) {
  const state = createGameState(47);
  state.mode = 'flight';
  state.settings.video.screenShake = screenShake;
  state.settings.video.motionReduce = reduced;
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    team: 0, hull: 100, hullMax: 100, radius: 7, combatSpeed: 120 };
  state.entities.set(1, player);
  state.entityList.push(player);
  state.playerId = player.id;
  const bus = createBus();
  const camera = createChaseCamera(state, { innerWidth: 1600, innerHeight: 900 }, null, bus);
  state.render.cameraCtrl = camera;
  state.render.cameraGate = createCameraGate();
  const effects = createTimeEffects(state);
  // Supply just the DOM paint targets. Damage routing, the gate and camera run unchanged.
  const edge = { style: {} };
  const impacts = Object.assign(Object.create(feel), {
    _injectStyle() {}, _mountVignette() {}, _ensureEdge: () => edge, _ensureVignette: () => ({ style: {} }),
  });
  const beats = Object.create(heroBeat);
  impacts.init({ state, bus, helpers: {}, timeEffects: effects });
  beats.init({ state, bus });
  const stop = registerTimeBeats({ state, bus, timeEffects: effects, input: null });
  let tick = 0;
  const draw = ms => {
    beginWorldFrame({ frame: ++tick, wallNowMs: ms, wallDt: 1 / 60, presentedS: 0 });
    camera.follow({ gameDt: 0, wallDt: 1 / 60, steerDt: 1 / 60, wallNowMs: ms });
    return camera.obj.position.clone();
  };
  try {
    camera.snapToPlayer();
    const baseline = draw(0);
    const orientation = camera.obj.quaternion.clone();
    const damage = amount => bus.emit('combat:damage', {
      targetId: 1, hullDamage: amount, hullHit: true, amount,
      normal: { x: -1, z: 0 }, before: { hull: 100 }, after: { hull: 100 - amount },
    });
    damage(1);
    damage(15);
    bus.emit('entity:killed', { id: 2, pos: { x: 900, z: 0 } });
    const ordinary = draw(16);
    const { admitted, refused } = state.render.cameraGate.counts();
    assert.equal(refused.hullChip, 1);
    assert.equal(admitted.hullHit, 1);
    assert.equal(edge.style.display, 'block', 'a hard blow lights the struck edge');
    assert.deepEqual(ordinary, baseline, 'damage and an ordinary kill must leave the camera steady');
    assert.ok(camera.obj.quaternion.equals(orientation));
    bus.emit('combat:ploughKill', { mass: 150, pos: { x: 1, z: 0 }, impactNormal: { x: 1, z: 0 } });
    const peak = draw(32);
    assert.ok(camera.obj.quaternion.equals(orientation), 'hero impact may translate but never roll');
    const expected = reduced ? 0 : 0.18 * screenShake / 100;
    assert.ok(Math.abs(peak.x - baseline.x - expected) < 1e-8, 'kick follows the normal at the selected strength');
    assert.equal(peak.y, baseline.y);
    assert.equal(peak.z, baseline.z);
    const tail = draw(92);
    const settled = draw(152);
    const remaining = tail.distanceTo(baseline);
    if (expected === 0) assert.equal(remaining, 0);
    else assert.ok(remaining > 0 && remaining < expected, 'hero cue should ease back');
    assert.deepEqual(settled, baseline, 'the kick must expire after 120 ms even during a held world');
    assert.ok(camera.obj.quaternion.equals(orientation));
  } finally {
    stop();
    beats.destroy();
    impacts.destroy();
    resetWorldFrame();
  }
}
probe(100);
probe(25);
probe(0);
probe(100, true);
console.log('PASS check:camera-shake-scope · ordinary hits stay steady, hero cue follows strength and reduced motion');
