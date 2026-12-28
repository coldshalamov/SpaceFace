import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { PowerFx } from '../src/render/vfx/kit/powerFx.js';
import { sparkSpec, SPARK_SHAPE } from '../src/render/vfx/kit/sparkField.js';

function fixture(type = 'wasp_swarmer', pixel = 0.8) {
  const player = { id: 1, pos: { x: 250, y: 22, z: -100 }, occupantGeneration: 1 };
  const hull = { id: 7, radius: 12, rot: 0, pos: { x: 10, y: 82, z: -100 }, occupantGeneration: 3,
    data: { enemyTypeId: type, runCohort: 'survival' } };
  const state = { tick: 600, simTime: 10, playerId: 1, settings: { video: {} },
    entities: new Map([[1, player], [7, hull]]) };
  const fx = new PowerFx(new Scene(), { wuPerPx: () => pixel });
  const wasp = type === 'wasp_swarmer';
  fx.telegraph({ entityId: 7, sourceGeneration: 3, waspWing: wasp ? 42 : null, targetId: 1,
    kind: wasp ? 'engine_flare' : 'weapon_charge', phase: 'windup', durationTicks: 60 }, state);
  return { fx, state, hull };
}

// Inspect exactly the records submitted for the current held frame, including
// stale records earlier in the draw that a tail-only trim cannot remove.
function heldRows(fx) {
  const { geometry, attrs: [pos, vel, size, tint], material } = fx.sparks;
  const stamp = material.uniforms.uPlayer.value.y;
  const rows = [];
  for (let i = 0; i < geometry.instanceCount; i++) {
    if (size.getZ(i) !== stamp || stamp >= 0) continue;
    assert.equal(pos.getW(i), Math.fround(material.uniforms.uTime.value));
    rows.push({ x: pos.getX(i), y: pos.getY(i), dx: vel.getX(i) * size.getW(i),
      dy: vel.getY(i) * size.getW(i), width: size.getX(i), shape: tint.getW(i), red: tint.getX(i) });
  }
  return rows;
}

test('one live Wasp fork at the current pose across stalls, repeated frames, slow motion and ring wrap', () => {
  const { fx, state, hull } = fixture();
  fx.time = 65536; // float32 clocks at this age cannot distinguish all display frames
  fx.telegraph({ entityId: 7, sourceGeneration: 3, waspWing: 42, targetId: 1,
    kind: 'engine_flare', phase: 'strike', durationTicks: 60 }, state);
  state.settings.video.qualityPreset = 'low';
  fx.sparks._heldFrame = -16777215;
  for (const dt of [0, 1 / 20, 1 / 30, 1 / 60, 1 / 144, 0.1 / 144, 0.2, ...Array(260).fill(0)]) {
    hull.pos.x += 1;
    state.simTime += dt;
    fx.update(dt, state);
    const rows = heldRows(fx);
    assert.equal(rows.length, 3);
    assert.equal(rows.filter(r => r.shape === SPARK_SHAPE.STREAK && r.dx < -12).length, 2);
    assert.ok(rows.every(r => Math.abs(r.x - hull.pos.x + 12 * 0.87) < 0.001));
    fx.sparks.stream.onUploadCallback();
  }
  hull.occupantGeneration++;
  fx.update(0, state);
  assert.equal(fx.sparks.geometry.instanceCount, 0, 'no ghost even on a frozen clock');
  fx.dispose();
});

test('reduced flash holds a steady Wasp fork, ordinary transient sparks keep their own lifetime', () => {
  const { fx, state } = fixture();
  state.settings.video.flashReduce = true;
  fx.sparks.emit(Object.assign(sparkSpec(), { life: 2, drag: 3 }));
  fx.update(0, state);
  const early = heldRows(fx);
  assert.equal(early.length, 3);
  assert.equal(fx.sparks.material.uniforms.uFlash.value, 0.55);
  state.simTime += 0.8;
  fx.update(0.8, state);
  assert.deepEqual(heldRows(fx), early);
  state.simTime += 0.3;
  fx.update(0.3, state);
  assert.equal(fx.sparks.geometry.instanceCount, 1);
  assert.equal(fx.sparks.attrs[2].getZ(0), 3);
  fx.dispose();
});

test('a tracking lance slopes with the displayed target, a fixed strip stays on the deck', () => {
  const { fx, state, hull } = fixture('lancer_sniper');
  fx.update(0, state);
  const [barrel, ...line] = heldRows(fx);
  assert.ok(barrel.dx > 0);
  assert.equal(line.length, 17);
  assert.ok(line.every(p => Math.abs(p.y - (83.8 - (p.x - 10) * 0.25)) < 0.001));
  assert.ok(line.every(p => Math.abs(p.dy + p.dx * 0.25) < 0.001));
  fx.tells.get(7).line = { follow: 'fixed', x: 10, z: -100, to: { x: 250, z: -100 } };
  hull.pos.x += 80;
  state.simTime += 0.9;
  fx.update(0.9, state);
  const [hot, ...fixed] = heldRows(fx);
  assert.ok(hot.red > barrel.red && hot.dx > barrel.dx);
  assert.ok(fixed.every(p => p.y === Math.fround(1.8) && p.dy === 0));
  assert.ok(Math.abs(fixed[0].x - fixed[0].dx * 0.5 - 10) < 0.001);
  assert.ok(Math.abs(fixed.at(-1).x + fixed.at(-1).dx * 0.5 - 250) < 0.001);
  fx.dispose();
});
