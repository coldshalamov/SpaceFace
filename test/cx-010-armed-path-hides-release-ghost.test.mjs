// CX-010 gap 4 — one prediction at a time. While a throw is armed and the HUD is drawing the
// dashed path to the predicted meeting, the payload's "if cut now" segment must stand down.
// The two are different questions, but on screen together they read as two destinations for one
// mass. This pins the ghost's half of that contract.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { vfx } from '../src/render/vfx.js';

const GHOST = Object.freeze({
  active: true,
  payloadId: 22,
  x0: 10, z0: 0, x1: 40, z1: 0,
  dirX: 1, dirZ: 0, speed: 30, addsSpeed: false,
});

function harness({ throwState = null, ghost = GHOST } = {}) {
  const scene = new THREE.Scene();
  const state = {
    playerId: 1,
    player: {
      tether: { active: true, targetId: 22 },
      masslineTelemetry: { payloadReleaseGhost: ghost },
    },
    massline2: throwState == null ? undefined : { throw: throwState },
  };
  const system = Object.create(vfx);
  system.state = state;
  system._scene = scene;
  system._spawnLocalXZ = { x: 0, z: 0 };
  return { system, state };
}

const ARMED = Object.freeze({
  armed: true,
  payloadId: 22,
  solution: { valid: true, predicted: { x: 100, z: 0 } },
});

test('the if-cut-now segment draws while no throw path is armed', () => {
  const { system } = harness();
  system._updatePayloadReleaseGhost();
  assert.ok(system._payloadGhost, 'the segment mesh was created');
  assert.equal(system._payloadGhost.mesh.visible, true);
});

test('the if-cut-now segment hides while the armed throw path is drawn', () => {
  const { system, state } = harness();
  system._updatePayloadReleaseGhost();
  assert.equal(system._payloadGhost.mesh.visible, true);
  state.massline2 = { throw: ARMED };
  system._updatePayloadReleaseGhost();
  assert.equal(system._payloadGhost.mesh.visible, false,
    'the armed path is the one prediction on screen');
});

test('an invalid, degraded or stale armed solution does not hide the segment', () => {
  for (const solution of [
    { valid: false, predicted: { x: 100, z: 0 } },
    { valid: true, degraded: true, predicted: { x: 100, z: 0 } },
    { valid: true, decisionStale: true, predicted: { x: 100, z: 0 } },
    { valid: true, predicted: null },
  ]) {
    const { system } = harness({ throwState: { armed: true, payloadId: 22, solution } });
    system._updatePayloadReleaseGhost();
    assert.equal(system._payloadGhost.mesh.visible, true,
      `no armed path is drawn for ${JSON.stringify(solution)}`);
  }
});

test('disarming the throw brings the segment back on the next frame', () => {
  const { system, state } = harness();
  system._updatePayloadReleaseGhost();
  assert.equal(system._payloadGhost.mesh.visible, true);
  state.massline2 = { throw: ARMED };
  system._updatePayloadReleaseGhost();
  assert.equal(system._payloadGhost.mesh.visible, false);
  state.massline2.throw = { armed: false, payloadId: 22, solution: ARMED.solution };
  system._updatePayloadReleaseGhost();
  assert.equal(system._payloadGhost.mesh.visible, true);
});
