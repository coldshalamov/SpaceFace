// One throw guide, continuous from the moment a body is held until it is thrown: no handover and
// no blink. The dashed arc-preview ribbon is the only in-world guide; the "if cut now" segment
// is gone and no release annulus is built (owner, 2026-11-23: no rings on the Line's bodies).
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { vfx } from '../src/render/vfx.js';

function harness(preview) {
  const scene = new THREE.Scene();
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 30, z: 0 }, radius: 6 };
  const state = {
    playerId: 1,
    player: { tether: { active: true, targetId: 22 }, masslineTelemetry: { arcPreview: preview, payloadReleaseGhost: null } },
    massline2: { throw: { armed: false } },
    entities: new Map([[1, player]]),
    world: { frameOrigin: { x: 0, z: 0 } },
    settings: { video: {}, accessibility: {} },
  };
  const system = Object.create(vfx);
  system.state = state;
  system.helpers = { player: () => player };
  system._scene = scene;
  system._spawnLocalXZ = { x: 0, z: 0 };
  system._toLocalXZ = (x, z, out) => { out.x = x; out.z = z; return out; };
  system._initArcPreview();
  return { system, state };
}

function run(system, frames) {
  for (let i = 0; i < frames; i++) {
    if (system._arcPreviewActive()) system._updateArcPreview(1 / 60);
  }
}

test('while a body is held the one guide stays visible: viable or not, armed or not', () => {
  const preview = { peakSpeed: 80, exitAngle: 0, exitSpeed: 30, timeToWhip: null, viable: false };
  const { system, state } = harness(preview);
  const states = [
    () => { preview.viable = false; state.massline2.throw.armed = false; },
    () => { preview.viable = true; },
    () => { state.massline2.throw = { armed: true, solution: { valid: true, predicted: { x: 100, z: 0 } } }; },
    () => { preview.viable = false; },
  ];
  for (const apply of states) {
    apply();
    run(system, 20);
    assert.equal(system._arcPreview.mesh.visible, true, 'the guide never blinks out during the hold');
  }
});

test('only one guide object exists: no payload segment, no release annulus', () => {
  const { system } = harness({ peakSpeed: 80, exitAngle: 0, exitSpeed: 30, timeToWhip: null, viable: true });
  run(system, 10);
  assert.equal(typeof system._updatePayloadReleaseGhost, 'undefined', 'the if-cut-now segment is deleted');
  assert.equal(system._payloadGhost, undefined);
  assert.equal(system._masslineReleaseArc, null, 'the release annulus is not built');
  assert.equal(system._arcPreview.mesh.visible, true);
});

test('released: the guide fades out', () => {
  const { system, state } = harness({ peakSpeed: 80, exitAngle: 0, exitSpeed: 30, timeToWhip: null, viable: true });
  run(system, 10);
  state.player.tether.active = false;
  run(system, 60);
  assert.equal(system._arcPreview.mesh.visible, false);
});
