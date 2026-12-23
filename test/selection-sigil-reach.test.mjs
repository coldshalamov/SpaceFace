import test from 'node:test';
import assert from 'node:assert/strict';
import { selectionReach, REACH_IN, REACH_OUT } from '../src/render/selectionSigil.js';
import * as THREE from 'three';
import { createTargetReticle } from '../src/render/targetReticle.js';
import { lineReachForEntity } from '../src/ui/line/model.js';

function world(kind, dist) {
  const player = { id: 1, pos: { x: 0, z: 0 }, data: {}, targetId: 7, targetKind: kind };
  const rock = { id: 7, pos: { x: dist, z: 0 }, radius: 10 };
  return { player, entities: new Map([[1, player], [7, rock]]) };
}

test('an object pick past the Line reach reads out-of-reach, inside it in-reach', () => {
  const reach = lineReachForEntity({}, { data: {} });
  assert.equal(selectionReach(world('object', reach * 4), 7), REACH_OUT);
  assert.equal(selectionReach(world('object', 5200), 7), REACH_OUT);
  assert.equal(selectionReach(world('object', reach * 0.5), 7), REACH_IN);
});

test('a hostile pick has no reach state: the sim never ropes the aim', () => {
  assert.equal(selectionReach(world('hostile', 5000), 7), null);
});

test('a mark that is not the pick, or no pick, has no reach state', () => {
  assert.equal(selectionReach(world('object', 5000), 99), null);
  assert.equal(selectionReach(world('focus', 5000), 7), null);
  assert.equal(selectionReach(null, 7), null);
});

// The live route: createTargetReticle resolves the selection and carries the F across to the mark.
globalThis.window = globalThis.window || { innerWidth: 1000, innerHeight: 800, devicePixelRatio: 1 };
globalThis.document = globalThis.document || { body: { classList: { contains: () => false } } };
function liveRope(kind, dist, settings = { video: {}, accessibility: {} }, promptDevice) {
  const player = { id: 1, team: 'player', pos: { x: 0, z: 0 }, data: {}, targetId: 7, targetKind: kind };
  const rock = { id: 7, alive: true, radius: 10, type: kind === 'hostile' ? 'fighter' : 'asteroid', team: kind === 'hostile' ? 'raiders' : null, pos: { x: dist, z: 0 } };
  const state = {
    player, entities: new Map([[1, player], [7, rock]]), settings,
    input: promptDevice ? { promptDevice } : undefined,
    render: { frameRecord: { frame: 1, alpha: 1, presented: (id, out) => (id === 7 ? Object.assign(out, { x: dist, z: 0, rot: 0 }) : null) } },
  };
  const reticle = createTargetReticle({ scene: new THREE.Scene(), eventTarget: new EventTarget() });
  const localize = (x, z, out) => { out.x = x; out.z = z; return out; };
  let wallT = 0;
  for (let i = 0; i < 4; i++) { wallT += 1 / 60; reticle.update(state, localize, { wallDt: 1 / 60, wallT, reduced: false }); }
  const rope = reticle.mark.inspect().rope;
  reticle.dispose();
  return rope;
}

test('live route: an in-reach object pick lights the F through createTargetReticle', () => {
  const reach = lineReachForEntity({}, { data: {} });
  assert.equal(liveRope('object', reach * 0.5), 'lit', 'F is lit when F is the key and the pick is in reach');
  assert.equal(liveRope('object', reach * 4), 'out', 'past reach the mark goes faint and broken, with no F');
});

test('live route: a hostile (Tab) lock never lights or dashes the F', () => {
  const reach = lineReachForEntity({}, { data: {} });
  assert.equal(liveRope('hostile', reach * 0.5), null);
  assert.equal(liveRope('hostile', 5000), null);
});

test('no F is drawn when F is not the key the player can press', () => {
  const reach = lineReachForEntity({}, { data: {} });
  assert.equal(liveRope('object', reach * 0.5, undefined, 'gamepad'), null);
});
