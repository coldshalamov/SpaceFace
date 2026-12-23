// frameMarks.js + its one draw path (targetReticle -> selectionSigil / freePointer):
// the red circle, the free pointer instrument and the hard lead glyph clear out of the way when the
// hand of 3 opens (run draft phase) or the player dies (not alive), fading over 0.2 s, and come back
// clean at the next round start. Driven through the live update, never a hand-set field.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { marksVisibility, createMarksFade, MARKS_FADE_SECONDS } from '../src/render/frameMarks.js';
import { createTargetReticle } from '../src/render/targetReticle.js';
import { SIGIL_CLASS } from '../src/render/selectionSigil.js';

let flight = true;
globalThis.window = globalThis.window || { innerWidth: 1000, innerHeight: 800, devicePixelRatio: 1 };
globalThis.document = { body: { classList: { contains: (c) => flight && c === 'sf-flight-pointer' } } };

const raycast = (ndc, out) => { out.x = ndc.x * 100; out.z = -ndc.y * 80; return out; };
const localize = (x, z, out) => { out.x = x; out.z = z; return out; };
const STEP = 1 / 60;

function rig() {
  const scene = new THREE.Scene();
  const target = new EventTarget();
  let sel = null;
  const reticle = createTargetReticle({ scene, eventTarget: target, raycast, resolve: () => sel });
  const state = {
    run: { phase: 'combat' },
    player: { targetId: null, alive: true },
    settings: { video: {}, accessibility: {} },
    render: {},
    entities: new Map(),
  };
  const move = (x, y) => { const e = new Event('mousemove'); e.clientX = x; e.clientY = y; target.dispatchEvent(e); };
  let wallT = 0;
  const run = (seconds) => {
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
      wallT += STEP;
      reticle.update(state, localize, { wallDt: STEP, wallT });
    }
  };
  const lock = (s) => { sel = s; state.player.targetId = s ? s.id : null; };
  const fade = () => reticle.sigil._u.uFade.value;
  return { reticle, state, move, run, lock, fade, target };
}
const hostile = (id = 7, x = 40, z = -20) => ({ id, x, z, radius: 10, klass: SIGIL_CLASS.HOSTILE });

test('pure predicate: draft and a dead player hide the marks, live play keeps them', () => {
  assert.equal(marksVisibility(null), 1);
  assert.equal(marksVisibility({ run: { phase: 'combat' }, player: { alive: true } }), 1);
  assert.equal(marksVisibility({ run: { phase: 'draft' }, player: { alive: true } }), 0);
  assert.equal(marksVisibility({ run: { phase: 'combat' }, player: { alive: false } }), 0);
  // The cards are taken and the pilot is flying the cleared floor, waiting to call the next round.
  assert.equal(marksVisibility({ run: { ruleset: 'swarm', phase: 'draft', wave: 3, pilot: { offer: null } },
    player: { alive: true } }), 1);
});

test('fade scalar steps 1 -> 0 over exactly 0.2 s and snaps back clean', () => {
  const fade = createMarksFade();
  const draft = { run: { phase: 'draft' }, player: { alive: true } };
  const live = { run: { phase: 'combat' }, player: { alive: true } };
  assert.equal(fade.update(draft, 0), 1);
  assert.ok(Math.abs(fade.update(draft, 0.1) - 0.5) < 1e-9, 'half gone after 100 ms');
  assert.equal(fade.update(draft, MARKS_FADE_SECONDS), 0, 'gone after 200 ms, never negative');
  assert.equal(fade.update(live, 0.016), 1, 'a live round snaps back to fully visible, no fade-in');
});

test('hand open (draft phase) fades the circle and lead glyph out through the live update', () => {
  flight = false; // a card screen carries no flight pointer; the lock still renders its circle
  const { reticle, state, lock, run, fade } = rig();
  lock(hostile());
  state.run = { phase: 'combat' };
  run(0.1);
  assert.ok(reticle.sigil.mesh.visible, 'the circle is on in live play');
  const full = reticle._debug.glyph.alpha;
  assert.ok(full > 0.5, 'the lead glyph is drawn while locked');

  state.run = { phase: 'draft' };
  run(STEP);
  assert.ok(fade() > 0.9, 'the first draft frame has only just started to fade');
  run(0.09);
  assert.ok(fade() < 0.65 && fade() > 0.35, 'about half faded at 100 ms');
  assert.ok(reticle._debug.glyph.alpha < full * 0.7, 'the lead glyph fades with the circle');
  run(0.12);
  assert.ok(fade() <= 1e-9, 'fully gone after 200 ms');
  assert.ok(reticle._debug.glyph.alpha <= 1e-6, 'no lead glyph over the cards');
  flight = true;
  reticle.dispose();
});

test('death (player not alive) fades the marks out too', () => {
  flight = false;
  const { reticle, state, lock, run, fade } = rig();
  lock(hostile());
  run(0.05);
  assert.equal(fade(), 1);
  state.player.alive = false;
  run(0.25);
  assert.ok(fade() <= 1e-9, 'death clears the circle');
  assert.ok(reticle._debug.glyph.alpha <= 1e-6, 'and the lead glyph');
  flight = true;
  reticle.dispose();
});

test('the next round start returns the marks clean (no carried lock, fully on)', () => {
  flight = false;
  const { reticle, state, lock, run, fade } = rig();
  lock(hostile());
  state.run = { phase: 'draft' };
  run(0.3);
  assert.ok(fade() <= 1e-9, 'gone during the hand');
  // round start: fresh phase, ship alive
  state.run = { phase: 'combat' };
  state.player.alive = true;
  run(STEP);
  assert.equal(fade(), 1, 'marks back to full on the first live frame');
  assert.ok(reticle._debug.glyph.alpha > 0.5, 'the lead glyph is clean again, not half-faded');
  flight = true;
  reticle.dispose();
});

test('in-flight locked state keeps the marks fully visible and unchanged', () => {
  flight = true;
  const { reticle, state, lock, run, fade } = rig();
  lock(hostile());
  run(0.2);
  assert.equal(reticle._debug.mode, 'locked');
  assert.equal(fade(), 1, 'no fade in ordinary flight');
  assert.ok(reticle.sigil.mesh.visible, 'the circle stays');
  assert.ok(reticle._debug.glyph.alpha > 0.5, 'the lead glyph stays');
  run(1.0);
  assert.equal(fade(), 1, 'still fully on after a second of flight');
  reticle.dispose();
});

test('the free pointer leaves the screen on the hand and comes back clean next round', () => {
  flight = true;
  const { reticle, state, move, run } = rig();
  const ptr = reticle._debug;
  move(800, 400);
  run(0.2);
  assert.equal(ptr.pointerVisible, true, 'the pointer draws in free flight');
  state.run = { phase: 'draft' };
  run(0.25);
  assert.equal(ptr.pointerVisible, false, 'no pointer glyph over the hand of 3');
  state.run = { phase: 'combat' };
  run(STEP);
  assert.equal(ptr.pointerVisible, true, 'back clean at the next round start');
  reticle.dispose();
});
