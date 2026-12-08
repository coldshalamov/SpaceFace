// R1-2: the selection circle sits under the hull as DRAWN this frame (state.render.frameRecord.presented)
// and drops the moment that body is not drawn, dead, removed or no longer the picked target.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { createTargetReticle } from '../src/render/targetReticle.js';
import { resolveSelectionSigil, sigilLayerHeights } from '../src/render/selectionSigil.js';

globalThis.window = globalThis.window || { innerWidth: 1000, innerHeight: 800, devicePixelRatio: 1 };
globalThis.document = { body: { classList: { contains: () => false } } }; // no mouse pointer: circle only
const localize = (x, z, out) => { out.x = x; out.z = z; return out; };
const STEP = 1 / 60;

function rig() {
  const enemy = { id: 9, alive: true, radius: 10, team: 'raiders', type: 'fighter', pos: { x: 100, z: 50 } };
  const drawn = { x: 103, z: 47, rot: 0, on: true };
  const state = {
    player: { id: 1, team: 'player', targetId: 9, targetKind: 'hostile' },
    entities: new Map([[9, enemy]]),
    settings: { video: {}, accessibility: {} },
    render: {
      frameRecord: {
        frame: 5, alpha: 1,
        presented: (id, out) => (id === 9 && drawn.on ? Object.assign(out, { x: drawn.x, z: drawn.z, rot: 0 }) : null),
      },
    },
  };
  const reticle = createTargetReticle({
    scene: new THREE.Scene(), eventTarget: new EventTarget(), resolve: (s) => {
      const r = resolveSelectionSigil(s);
      return r;
    },
  });
  let wallT = 0;
  const run = (n = 1) => { for (let i = 0; i < n; i++) { wallT += STEP; reticle.update(state, localize, { wallDt: STEP, wallT, reduced: false }); } };
  return { enemy, drawn, state, reticle, run };
}

test('the circle sits at the drawn pose, not the sim position', () => {
  const { reticle, run, drawn } = rig();
  run(3);
  const at = reticle.sigil.inspect();
  assert.ok(at.visible, 'circle is up');
  assert.equal(at.x, 103); assert.equal(at.z, 47);
  drawn.x = 110; drawn.z = 40; // the hull is drawn elsewhere next frame
  run(1);
  assert.equal(reticle.sigil.inspect().x, 110);
  assert.equal(reticle.sigil.inspect().z, 40);
  reticle.dispose();
});

test('the circle drops this frame when the body is no longer drawn', () => {
  const { reticle, run, drawn } = rig();
  run(3);
  assert.ok(reticle.sigil.inspect().visible);
  drawn.on = false;
  run(1);
  assert.equal(reticle.sigil.inspect().visible, false, 'no fold, no linger');
  reticle.dispose();
});

test('the circle drops this frame when the target is removed or dies', () => {
  for (const kill of [(e, s) => s.entities.delete(9), (e) => { e.alive = false; }]) {
    const { reticle, run, state, enemy } = rig();
    run(3);
    assert.ok(reticle.sigil.inspect().visible);
    kill(enemy, state);
    run(1);
    assert.equal(reticle.sigil.inspect().visible, false);
    reticle.dispose();
  }
});

test('a lock the player lets go of still folds away over a few frames', () => {
  const { reticle, run, state } = rig();
  run(3);
  state.player.targetId = null;
  state.player.targetKind = null;
  run(1);
  assert.equal(reticle.sigil.inspect().visible, true, 'folds, not a pop');
  run(40);
  assert.equal(reticle.sigil.inspect().visible, false);
  reticle.dispose();
});

test('the circle lies under the hull: rune ring 0.4 to 1.2 WU below the hull base, deck layer lower still', () => {
  for (const body of [2, 6, 10, 44, 200]) {
    const h = sigilLayerHeights(body);
    const base = -0.24 * body;
    assert.ok(h.rune <= base - 0.4 + 1e-9 && h.rune >= base - 1.2 - 1e-9, `rune ring hangs 0.4..1.2 below the base of a ${body} hull`);
    assert.ok(h.deck < h.rune, 'the hexagram deck lies under the rune ring');
  }
  const { reticle, run } = rig();
  run(3);
  assert.ok(reticle.sigil.mesh.position.y < -0.24 * 10, 'the drawn deck layer is below a radius-10 hull base');
  reticle.dispose();
});
