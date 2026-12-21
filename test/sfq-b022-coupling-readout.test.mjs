// SFQ-B022 — the live line names throw, mutual swing, or self-sling from the two
// masses the constraint couples. Seed 4242. The pre-latch CAN mark stays a shape.
import test from 'node:test';
import assert from 'node:assert/strict';

import { masslineHud } from '../src/ui/masslineHud.js';

const SEED = 4242;

function body(id, mass, physicsMass) {
  const entity = { id, type: 'ship', alive: true, mass, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
  if (physicsMass != null) entity.physicsBody = { mass: physicsMass };
  return entity;
}

function meters(player, target) {
  const strainText = {
    textContent: 'LINE',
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
    btPill: { style: {}, classList: { toggle() {} } },
    btFill: { style: {} },
    ckPill: { style: {}, classList: { toggle() {} } },
    ckFill: { style: {} },
    strainPill,
    strainFill: { style: {} },
    strainText,
  };
  const state = {
    seed: SEED,
    simTime: 1,
    playerId: player.id,
    entities: new Map([[player.id, player], [target.id, target]]),
    player: {
      tether: { active: true, targetId: target.id, strain: 0, tensionEstimate: 0 },
      masslineTelemetry: { strain: 0 },
    },
  };
  masslineHud._updateMeters.call({ _lineLoad: null }, dom, {}, state);
  return { strainText, strainPill };
}

test('seed 4242: an attached line paints the coupling word and the tension percent on the load pill', () => {
  // fh2-content-47a-tension-readout: the pill now prints the landed tension fraction as a
  // plain percentage beside the coupling word, so the exact label carries " 0%" at no load.
  const player = body(1, 400);
  const target = body(2, 2000);
  const painted = meters(player, target);
  // FX-HUD-FIGHT-TIER: the pill speaks the aim tag's one weight scale (TOW / TUG / ANCHOR).
  assert.equal(painted.strainText.textContent, 'ANCHOR 0%');
  assert.equal(painted.strainPill.style.display, 'flex');
  assert.match(painted.strainPill.attrs['aria-label'], /outweighs you/);

  const toss = meters(body(1, 3200), body(2, 800));
  assert.equal(toss.strainText.textContent, 'TOW 0%');
  const mutual = meters(body(1, 900), body(2, 1500));
  assert.equal(mutual.strainText.textContent, 'TUG 0%');
});
