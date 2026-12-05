import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { feel } from '../src/render/feel.js';
import {
  applyBodyImpactCompression,
  BODY_IMPACT_COMPRESSION_TIERS,
  resolveContactSquashTier,
} from '../src/render/bodyImpactCompression.js';

function makeMesh() {
  return {
    scale: { x: 2, y: 2, z: 2, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
    rotation: { x: 0, y: 0, z: 0 },
    userData: {},
  };
}

test('SQUASH-1: stacked whip and contact triggers stay inside the authored 16 percent cap', () => {
  assert.equal(resolveContactSquashTier(34, 280), 'crushing');
  assert.equal(resolveContactSquashTier(34, 2200), 'solid');
  assert.equal(resolveContactSquashTier(9, 280), null);
  assert.ok(BODY_IMPACT_COMPRESSION_TIERS.contact.comp <= 0.16);

  const entities = new Map([
    [1, { id: 1, pos: { x: 0, z: 0 }, mass: 40 }],
    [5, { id: 5, pos: { x: 20, z: 0 }, mass: 280 }],
  ]);
  const state = {
    mode: 'flight', playerId: 1, simTime: 10,
    settings: { video: { motionReduce: false }, accessibility: {} },
    ui: { screenStack: [], docked: false }, entities, render: {},
  };
  const bus = createBus();
  const host = Object.create(feel);
  host._injectStyle = () => {};
  host._mountVignette = () => {};
  host._ensureVignette = () => null;
  host._ensureHullCrit = () => null;
  host._updateSpeedLines = () => {};
  host._ensureEdge = () => null;
  host.init({ state, bus });
  try {
    // These are the two triggers that used to activate separate deformation systems:
    // the rated whip impact and the contact-yield impulse caused by the same collision.
    bus.emit('tether:whipImpact', { victimId: 5, rating: 'crushing', normal: { x: 1, z: 0 }, pos: { x: 20, z: 0 } });
    bus.emit('ship:contactSquash', { entityId: 5, dv: 34, mass: 280, normal: { x: 1, z: 0 }, pos: { x: 20, z: 0 } });
    host.frame(0.055, state, 0.055);
    const rec = state.render.bodyImpactCompression.get(5);
    assert.equal(rec.tierName, 'crushing', 'the stronger shared tier wins instead of stacking');
    const mesh = makeMesh();
    applyBodyImpactCompression(5, mesh, state.render.bodyImpactCompression);
    const worst = Math.min(mesh.scale.x / 2, mesh.scale.y / 2, mesh.scale.z / 2);
    assert.ok(worst >= 0.84 - 1e-9, `hull-on-hull whip caps at 16 percent, got ${1 - worst}`);
    assert.ok(worst < 0.93, 'the impact still visibly compresses');
  } finally {
    host.destroy();
  }
});
