import assert from 'node:assert/strict';
import test from 'node:test';

import { createCameraFramingState, stepCameraFraming } from '../src/render/cameraFraming.js';

// The camera frames the pose the hull is DRAWN at (frame record), not the sim position, and a lock
// whose body is gone releases the pull on the same frame the sigil drops it.
function rig() {
  const player = { id: 1, type: 'ship', isPlayer: true, alive: true, team: 0, radius: 6,
    pos: { x: 0, z: 0 }, prevPos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
  const wasp = { id: 2, type: 'ship', alive: true, team: 1, radius: 6,
    pos: { x: 300, z: 0 }, prevPos: { x: 290, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
  const drawn = new Map([[1, { x: 0, z: 0 }], [2, { x: 290, z: 10 }]]);
  const state = {
    playerId: 1, simTime: 0, settings: { video: {} }, player: { targetId: 2, targetKind: 'hostile' },
    entities: new Map([[1, player], [2, wasp]]),
    render: { frameRecord: { frame: 5, alpha: 0.5,
      presented: (id, out) => { const d = drawn.get(id); if (!d) return null; out.x = d.x; out.z = d.z; return out; } } },
  };
  return { state, player, wasp, drawn };
}
const VIEW = { baseZoom: 144, fov: 50, aspect: 16 / 9, tiltDeg: 60 };

test('selection framing reads the presented pose, not the sim position', () => {
  const { state, player } = rig();
  const fs = createCameraFramingState(0, 0, 144);
  stepCameraFraming(fs, state, player, 0, 0, VIEW, 1 / 60);
  const line = fs._line;
  assert.equal(line.selection, true);
  assert.equal(line.x, 290);
  assert.equal(line.z, 10);
});

test('a dead lock releases the pull the same frame', () => {
  const { state, player, wasp, drawn } = rig();
  const fs = createCameraFramingState(0, 0, 144);
  stepCameraFraming(fs, state, player, 0, 0, VIEW, 1 / 60);
  assert.equal(fs._line.active, true);
  wasp.alive = false;
  drawn.delete(2);
  stepCameraFraming(fs, state, player, 0, 0, VIEW, 1 / 60);
  assert.equal(fs._line.selection, false);
});
