import * as THREE from 'three';
import { MasslineReleaseMatter } from '../src/render/vfx/masslineReleaseMatter.js';
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createMasslineReleaseArcPlan,
  resolveMasslineReleaseArcPlan,
} from '../src/render/masslineReleaseArc.js';

test('release marker stays on the captured world target and keeps anticipation distinct from ratings', () => {
  const scratch = createMasslineReleaseArcPlan();
  const input = releaseInput();
  const before = structuredClone(input);

  const plan = resolveMasslineReleaseArcPlan(scratch, input);

  assert.equal(plan, scratch, 'the hot-path resolver must reuse its caller-owned plan');
  assert.equal(plan.visible, true);
  assert.equal(plan.stage, 'approaching');
  assert.equal(plan.quality, null, 'a predictor window is anticipation, not a fabricated release rating');
  assert.equal(plan.targetKind, 'entity');
  assert.equal(plan.targetId, 77);
  assert.equal(plan.centerX, 840, 'entity targets use the live world position');
  assert.equal(plan.centerZ, -315);
  assert.equal(plan.radius, 23, 'the marker clears the live target hull by the authored padding');
  assert.equal(plan.windowOpen, false);
  assert.ok(plan.proximity > 0 && plan.proximity < 1);
  assert.deepEqual(input, before, 'presentation planning must not mutate predictor or live state');
});

test('released marker freezes to the captured release frame while the live target moves on (NXI-197)', () => {
  const scratch = createMasslineReleaseArcPlan();
  // The capture site stamps where the target entity stood at the release moment; the
  // live entity then keeps flying. Post-release the marker is history, not tracking.
  const liveTarget = { id: 77, alive: true, pos: { x: 900, z: -100 }, radius: 19 };
  const released = releaseInput({
    classification: 'clean',
    predictor: null,
    releaseTarget: {
      kind: 'entity', source: 'release-target', targetId: 77,
      pos: { x: 500, z: 200 }, radius: 19,
    },
    liveTarget,
  });
  const plan = resolveMasslineReleaseArcPlan(scratch, released);
  assert.equal(plan.visible, true);
  assert.equal(plan.stage, 'released');
  assert.equal(plan.centerX, 500, 'the frozen release point owns the post-release center');
  assert.equal(plan.centerZ, 200);

  liveTarget.pos.x = -40;
  liveTarget.pos.z = 1110;
  const later = resolveMasslineReleaseArcPlan(scratch, released);
  assert.equal(later.centerX, 500, 'a still-moving entity must not drag the recorded cue');
  assert.equal(later.centerZ, 200);

  // Neighbouring success: pre-release still tracks the live target, and a released
  // record with no frozen point still falls back to the live entity.
  const approaching = resolveMasslineReleaseArcPlan(scratch, releaseInput({
    liveTarget: { id: 77, alive: true, pos: { x: -40, z: 1110 }, radius: 19 },
  }));
  assert.equal(approaching.stage, 'approaching');
  assert.equal(approaching.centerX, -40);
  assert.equal(approaching.centerZ, 1110);

  const noFrozenPoint = resolveMasslineReleaseArcPlan(scratch, releaseInput({
    classification: 'good',
    predictor: null,
    releaseTarget: { kind: 'entity', targetId: 77, pos: null, radius: 0 },
    liveTarget: { id: 77, alive: true, pos: { x: 33, z: 66 }, radius: 19 },
  }));
  assert.equal(noFrozenPoint.centerX, 33);
  assert.equal(noFrozenPoint.centerZ, 66);
});

test('invalid predictor/target/rating fails closed and hides the previous marker', () => {
  const scratch = createMasslineReleaseArcPlan();
  const valid = releaseInput({ classification: 'good' });
  assert.equal(resolveMasslineReleaseArcPlan(scratch, valid).visible, true);

  resolveMasslineReleaseArcPlan(scratch, releaseInput({ classification: 'legendary' }));
  assert.equal(scratch.visible, false);
  assert.equal(scratch.reason, 'unsupported-quality');

  resolveMasslineReleaseArcPlan(scratch, releaseInput({
    classification: null,
    predictor: { valid: false },
  }));
  assert.equal(scratch.visible, false);
  assert.equal(scratch.reason, 'no-live-predictor');

  resolveMasslineReleaseArcPlan(scratch, releaseInput({ liveTarget: null }));
  assert.equal(scratch.visible, false);
  assert.equal(scratch.reason, 'no-world-target');
});

function releaseInput(overrides = {}) {
  const base = {
    active: true,
    releaseTarget: {
      kind: 'entity', source: 'selection', targetId: 77, pos: null, radius: 0,
    },
    liveTarget: {
      id: 77, alive: true, pos: { x: 840, z: -315 }, radius: 19,
    },
    predictor: {
      valid: true,
      onSolution: false,
      errorRad: 0.08,
      tolRad: 0.02,
      timeToSolution: 0.32,
      predicted: { x: 842, z: -314 },
    },
    classification: null,
    radiusPadding: 4,
    y: 1.5,
    timeS: 2,
    reducedMotion: false,
    reducedFlash: false,
    startAngle: 0,
  };
  return { ...base, ...overrides };
}


test('the live receiver keeps its aiming ticks moving under flash reduction alone', () => {
  const target = { id: 77, alive: true, pos: { x: 42, z: 19 }, radius: 12 };
  const matter = new MasslineReleaseMatter(new THREE.Scene());
  try {
    const plan = resolveMasslineReleaseArcPlan(createMasslineReleaseArcPlan(),
      releaseInput({ liveTarget: target, reducedFlash: true }));
    matter.receiver(plan, target, 1);
    const u = matter.batch.material.uniforms;
    assert.deepEqual([matter.mesh.count, u.uMotion.value, u.uFlash.value], [2, 1, .56]);
  } finally { matter.dispose(); }
});
