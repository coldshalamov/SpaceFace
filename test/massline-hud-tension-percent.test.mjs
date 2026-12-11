// fh2-content-47a-tension-readout — while towing, the rope pill prints the landed
// rope-tension fraction as a plain percentage beside its word.
// The producer is the live one: tetherGameplay writes player.tether.tensionEstimate
// (the display-smoothed load-vs-break fraction) and masslineHud._updateMeters is the
// HUD model that paints it. No mass system is built or read here.
import test from 'node:test';
import assert from 'node:assert/strict';

import { masslineHud } from '../src/ui/masslineHud.js';

function body(id, mass) {
  const entity = { id, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
  if (mass != null) entity.mass = mass;
  return entity;
}

function meters({ playerMass, targetMass, tensionEstimate, strain }) {
  const strainText = {
    textContent: 'ROPE',
    style: {},
    attrs: {},
    classList: { toggle() {} },
    setAttribute(name, value) { this.attrs[name] = value; },
  };
  const strainPill = {
    style: {},
    attrs: {},
    classList: { toggle() {} },
    setAttribute(name, value) { this.attrs[name] = value; },
  };
  const dom = {
    ckPill: { style: {}, classList: { toggle() {} } },
    ckFill: { style: {} },
    strainPill,
    strainFill: { style: {} },
    strainText,
  };
  const player = body(1, playerMass);
  const target = body(2, targetMass);
  const tether = { active: true, targetId: target.id, strain };
  if (tensionEstimate != null) tether.tensionEstimate = tensionEstimate;
  const state = {
    simTime: 2,
    playerId: player.id,
    entities: new Map([[player.id, player], [target.id, target]]),
    player: { tether, masslineTelemetry: { strain } },
  };
  masslineHud._updateMeters.call({ _lineLoad: null }, dom, {}, state);
  return { strainText, strainPill };
}

test('a tow under load paints the tension fraction as a plain percentage on the rope pill', () => {
  // No coupling masses: the plain ROPE label carries the percent.
  const plain = meters({ tensionEstimate: 0.42, strain: 0.1 });
  assert.equal(plain.strainText.textContent, 'ROPE 42%');
  assert.equal(plain.strainPill.style.display, 'flex');
  assert.match(plain.strainPill.attrs['aria-label'], /42 percent/);

  // The 47-A tow: a light ship towing a heavy sample reads ANCHOR with the same percent.
  const tow = meters({ playerMass: 400, targetMass: 2000, tensionEstimate: 0.42, strain: 0.1 });
  assert.equal(tow.strainText.textContent, 'ANCHOR 42%');
});

test('without the estimate field the pill falls back to the solver strain, clamped to 100%', () => {
  const fallback = meters({ strain: 0.63 });
  assert.equal(fallback.strainText.textContent, 'ROPE 63%');

  // tetherGameplay clamps the estimate at 2; the printed percent never exceeds 100.
  const saturated = meters({ tensionEstimate: 1.7, strain: 0.9 });
  assert.equal(saturated.strainText.textContent, 'ROPE 100%');
});
