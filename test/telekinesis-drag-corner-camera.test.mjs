// A telekinesis box is the rectangle the player drags on screen. The camera moves under a held drag
// (the entry zoom kiss, the chase follow), so the press corner has to be projected again at the
// release; a world point frozen at the press skews the box and drops rocks that sit inside the
// drawn rectangle (cloud Swarm round 1: rock 331 inside the drag, 3 wu outside the sim's box).
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { input } from '../src/systems/input.js';
import { createFlightPlaneProjection } from '../src/render/flightPlaneProjection.js';
import { flightMouseDownDescriptor } from '../src/core/inputCapture.js';
import { telekinesisBox, telekinesisBoxCatches } from '../src/data/telekinesis.js';
import { createGameState } from '../src/core/gameState.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';

const W = 1280; const H = 720;
const project = createFlightPlaneProjection();

function camera(dist, panZ = 0) {
  const cam = new THREE.PerspectiveCamera(50, W / H, 1, 14000);
  cam.position.set(-1960, dist * 0.9, -2000 + panZ + dist * 0.45);
  cam.lookAt(-1960, 0, -2000 + panZ);
  cam.updateMatrixWorld(true);
  return cam;
}
const ndcOf = (sx, sy) => ({ x: sx / W * 2 - 1, y: 1 - sy / H * 2 });
const ground = (cam, sx, sy) => project(cam, ndcOf(sx, sy), null, {});
const screenOf = (cam, x, z) => {
  const v = new THREE.Vector3(x, 0, z).project(cam);
  return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H };
};

function makeState() {
  const state = createGameState(7);
  state.mode = 'flight'; state.playerId = 1; state.ui = { screenStack: [] };
  state.player = { id: 1, alive: true };
  state.entities = new Map([[1, { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 }]]);
  state.run = { kind: 'survival', phase: 'active', ruleset: SWARM_RULESET, wave: 1 };
  return state;
}

test('the press corner is projected with the camera at the release, so a rock inside the drawn rectangle is caught', () => {
  const before = camera(900); // the camera when the button went down
  const after = camera(1000, -40); // after the entry zoom kiss and the chase follow have moved it
  const press = { x: 547.28, y: 143.95 }; const release = { x: 842.72, y: 196.05 };

  // A rock on the floor whose screen point is inside the rectangle under the camera that is drawn at release.
  const rockScreen = { x: 695, y: 170 };
  const rock = { ...ground(after, rockScreen.x, rockScreen.y), radius: 12 };
  rock.pos = { x: rock.x, z: rock.z };
  const s = screenOf(after, rock.pos.x, rock.pos.z);
  assert.ok(s.x > press.x && s.x < release.x && s.y > press.y && s.y < release.y, 'the rock is inside the drawn rectangle');

  // The old rule: the press corner frozen from the earlier camera.
  const stale = telekinesisBox(ground(before, press.x, press.y), ground(after, release.x, release.y));
  assert.equal(telekinesisBoxCatches(stale, rock), false, 'a stale press corner misses the rock (the reported bug)');

  // The fixed rule, through the real input host: the release carries the press point projected now.
  const state = makeState();
  const host = Object.create(input);
  host.init({ state, bus: { emit() {} }, helpers: {} });
  try {
    host.ingestLaneDomEvent({ type: 'cursorProjection', ...ground(before, press.x, press.y) });
    host.ingestLaneDomEvent(flightMouseDownDescriptor({ button: 2, timeStamp: 1000 }, null,
      { clientX: press.x, clientY: press.y }, state));
    const rel = ground(after, release.x, release.y);
    host.ingestLaneDomEvent({ type: 'cursorProjection', ...rel });
    host.ingestLaneDomEvent({ type: 'mouseup', button: 2, timeStamp: 1100, pressWorld: ground(after, press.x, press.y) });
    host.update(1 / 60, state);
    const edges = state.input.telekinesisEdges.filter((e) => e.kind === 'right');
    const last = edges[edges.length - 1];
    assert.equal(last.pressed, false);
    const pressEdge = edges[edges.length - 2];
    assert.equal(pressEdge.pressed, true);
    const box = telekinesisBox(pressEdge, last);
    assert.ok(box && telekinesisBoxCatches(box, rock), 'the box built from the last press corner catches the rock');
  } finally { host.destroy(); }
});
