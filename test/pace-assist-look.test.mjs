import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { effectiveFlightScale } from '../src/core/flightPacing.js';
import { PACE_CROWD } from '../src/data/paceCrowd.js';
import { workerRateAt } from './helpers/workerRateAt.mjs';
import { createTelekinesisVfx, SLOW_TIME_POST_UNIFORMS } from '../src/render/telekinesisVfx.js';
import { applyBulletTimeAudioTreatment, BULLET_TIME_AUDIO } from '../src/audio/audioSystem.js';

test('a crowd slows the clock and nothing else: no grey, no muffle', () => {
  const player = { id: 1, alive: true, type: 'ship', team: 0, pos: { x: 0, z: 0 } };
  const foes = Array.from({ length: PACE_CROWD.from }, (_, i) => ({ id: i + 2, alive: true, type: 'ship', team: 1, pos: { x: 100, z: 0 }, data: { encounter: true } }));
  const state = { mode: 'flight', playerId: 1, entities: new Map([[1, player]]), entityIndex: { shipLike: [player, ...foes] }, player: { telekinesis: { phase: 'idle', boxes: [] } } };
  const vfx = createTelekinesisVfx({ THREE, scene: new THREE.Scene(), eventTarget: new EventTarget() });
  for (let i = 0; i <= 10; i++) {
    effectiveFlightScale(state);
    vfx.update(state, null, { wallDt: 0.1, rate: workerRateAt(state, i * 100) });
    assert.equal(SLOW_TIME_POST_UNIFORMS.uSlowTime.value, 0);
  }
  assert.equal(state.timeScale, PACE_CROWD.scale, 'and the crowd is there');
  assert.equal(vfx.slowTimeMaskInputs(), null);
  vfx.dispose();
});

test('slow time the pilot asked for muffles the fight, and lets go of it again', () => {
  const frequency = { value: BULLET_TIME_AUDIO.openHz, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime(value) { this.value = value; } };
  const rt = { ctx: { currentTime: 0 }, _bulletTimeFilters: [{ frequency }] };
  applyBulletTimeAudioTreatment(rt, true);
  assert.ok(Math.abs(frequency.value - BULLET_TIME_AUDIO.cutoffHz) < 1e-6);
  applyBulletTimeAudioTreatment(rt, false);
  assert.equal(frequency.value, BULLET_TIME_AUDIO.openHz);
});
