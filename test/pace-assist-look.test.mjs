import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { effectiveFlightScale } from '../src/core/flightPacing.js';
import { workerRateAt } from './helpers/workerRateAt.mjs';
import { createTelekinesisVfx, SLOW_TIME_GREY, SLOW_TIME_POST_UNIFORMS } from '../src/render/telekinesisVfx.js';
import { applyBulletTimeAudioTreatment, BULLET_TIME_AUDIO, syncPaceAudio } from '../src/audio/audioSystem.js';

test('crowd pacing drives the shared slow-time presentation and releases it', () => {
  const player = { id: 1, alive: true, type: 'ship', team: 0, pos: { x: 0, z: 0 } };
  const foes = [2, 3, 4].map(id => ({ id, alive: true, type: 'ship', team: 1, pos: { x: 100, z: 0 }, data: { encounter: true } }));
  const state = { mode: 'flight', playerId: 1, entities: new Map([[1, player]]), entityIndex: { shipLike: [player, ...foes] }, player: { telekinesis: { phase: 'idle', boxes: [] } } };
  const vfx = createTelekinesisVfx({ THREE, scene: new THREE.Scene(), eventTarget: new EventTarget() });
  const frequency = { value: BULLET_TIME_AUDIO.openHz, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime(value) { this.value = value; } };
  const rt = { ctx: { currentTime: 0 }, _bulletTimeFilters: [{ frequency }] };
  const frame = time => {
    effectiveFlightScale(state);
    const rate = workerRateAt(state, time);
    vfx.update(state, null, { wallDt: 0.1, rate });
    syncPaceAudio(state, rt);
  };
  frame(0);
  assert.ok(SLOW_TIME_POST_UNIFORMS.uSlowTime.value > 0 && SLOW_TIME_POST_UNIFORMS.uSlowTime.value < SLOW_TIME_GREY * 0.5);
  for (let i = 1; i <= 4; i++) frame(i * 100);
  assert.equal(SLOW_TIME_POST_UNIFORMS.uSlowTime.value, SLOW_TIME_GREY * 0.5);
  assert.equal(vfx.slowTimeMaskInputs(), null, 'pace alone never highlights a stale target');
  assert.equal(frequency.value, Math.sqrt(BULLET_TIME_AUDIO.openHz * BULLET_TIME_AUDIO.cutoffHz));
  assert.equal(rt._bulletTimePitch, 1, 'pace assist only adds the low-pass');
  assert.equal(rt._bulletTimeMusicMult, 1);
  applyBulletTimeAudioTreatment(rt, true);
  assert.equal(frequency.value, BULLET_TIME_AUDIO.cutoffHz, 'telekinesis wins while pace assist is active');
  applyBulletTimeAudioTreatment(rt, false);
  assert.equal(frequency.value, Math.sqrt(BULLET_TIME_AUDIO.openHz * BULLET_TIME_AUDIO.cutoffHz));
  foes[0].alive = false;
  for (let i = 5; i <= 10; i++) frame(i * 100);
  assert.equal(SLOW_TIME_POST_UNIFORMS.uSlowTime.value, 0);
  assert.equal(frequency.value, BULLET_TIME_AUDIO.openHz);
  vfx.dispose();
});
