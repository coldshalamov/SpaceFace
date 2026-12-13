import test from 'node:test';
import assert from 'node:assert/strict';
import { selectionReach, REACH_IN, REACH_OUT, SelectionSigil, SIGIL_CLASS } from '../src/render/selectionSigil.js';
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

test('the F lights only when the taught key is F; the rim dashes past reach regardless; hostiles never dash', () => {
  const sigil = new SelectionSigil(null);
  const u = sigil._u;
  sigil.setSubject({ id: 7, radius: 10, klass: SIGIL_CLASS.CARGO, reach: REACH_IN, fKey: true }, 0, 0, 1 / 60, null);
  assert.equal(u.uRope.value, 1);
  sigil.setSubject({ id: 7, radius: 10, klass: SIGIL_CLASS.CARGO, reach: REACH_IN, fKey: false }, 0, 0, 1 / 60, null);
  assert.equal(u.uRope.value, 0, 'no F drawn when the player cannot press F (rebound, pad, touch)');
  sigil.setSubject({ id: 7, radius: 10, klass: SIGIL_CLASS.CARGO, reach: REACH_OUT, fKey: false }, 0, 0, 1 / 60, null);
  assert.equal(u.uRope.value, 2);
  assert.equal(u.uOut.value, 1);
  sigil.setSubject({ id: 7, radius: 10, klass: SIGIL_CLASS.HOSTILE, reach: null, fKey: true }, 0, 0, 1 / 60, null);
  assert.equal(u.uRope.value, 0);
  sigil.setSubject({ id: 7, radius: 10, klass: SIGIL_CLASS.FRIENDLY }, 0, 0, 1 / 60, null);
  assert.equal(u.uRope.value, 0);
  sigil.dispose();
});

test('the F stands upright at screen-bottom through the chase camera (camera.js offset)', () => {
  // Chase camera: position (0, D sin t, -D cos t) looking at the origin, up = +y. Screen right = world -x,
  // screen up on the deck = world +z. The shader maps glyph (gx, gy) -> deck (x, z) = (-gx, gy - 1.17).
  const t = (60 * Math.PI) / 180;
  const fwd = [0, -Math.sin(t), Math.cos(t)];
  const right = [fwd[1] * 0 - fwd[2] * 1, fwd[2] * 0 - fwd[0] * 0, fwd[0] * 1 - fwd[1] * 0]; // fwd x worldUp(0,1,0)
  const up = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]];
  const toDeck = (gx, gy) => [-gx, gy - 1.17];
  const screen = ([x, z]) => [x * right[0] + z * right[2], x * up[0] + z * up[2]];
  const o = screen(toDeck(0, 0)), gr = screen(toDeck(1, 0)), gu = screen(toDeck(0, 1));
  assert.ok(gr[0] - o[0] > 0 && Math.abs(gr[1] - o[1]) < 1e-9, 'glyph right points screen right');
  assert.ok(gu[1] - o[1] > 0 && Math.abs(gu[0] - o[0]) < 1e-9, 'glyph up points screen up');
  assert.ok(o[1] < 0, 'the glyph stands below the circle centre (six o-clock)');
});

// The live route: createTargetReticle resolves the selection and hands the sigil its subject. The
// F only ever drew if the reticle carried fKey across; calling setSubject by hand hid that gap.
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
  const rope = reticle.sigil._u.uRope.value;
  reticle.dispose();
  return rope;
}

test('live route: an in-reach object pick lights the F through createTargetReticle', () => {
  const reach = lineReachForEntity({}, { data: {} });
  assert.equal(liveRope('object', reach * 0.5), 1, 'F is lit when F is the key and the pick is in reach');
  assert.equal(liveRope('object', reach * 4), 2, 'past reach the F shows as refused (dash)');
});

test('live route: a hostile (Tab) lock never lights or dashes the F', () => {
  const reach = lineReachForEntity({}, { data: {} });
  assert.equal(liveRope('hostile', reach * 0.5), 0);
  assert.equal(liveRope('hostile', 5000), 0);
});
