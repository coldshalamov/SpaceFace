import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { feel } from '../src/render/feel.js';
import {
  applyBodyImpactCompression,
  BODY_IMPACT_COMPRESSION_TIERS,
  createBodyImpactCompressionBook,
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

test('SQUASH-2: the mid-tier contact squash records its authored compression instead of falling to glance', () => {
  // resolveContactSquashTier has three live answers; 'contact' is the mid tier a moderate
  // shove earns (impulse in [0.42, 1.0)). The book must record the contact row's 12 percent
  // peak — before the ownership fix every rating but 'solid'/'crushing' fell through to the
  // zero-compression glance row, so the mid tier never rendered.
  assert.equal(resolveContactSquashTier(21, 280), 'contact',
    'a moderate shove on a reference-mass hull earns the mid tier');
  assert.ok(BODY_IMPACT_COMPRESSION_TIERS.contact.comp > BODY_IMPACT_COMPRESSION_TIERS.solid.comp,
    'the contact row hits harder than solid');

  const book = createBodyImpactCompressionBook();
  assert.equal(book.record(5, 'contact', { x: 1, z: 0 }, null, false, { x: 20, z: 0 }), true,
    'the contact rating is accepted instead of recording nothing');
  const direct = book.get(5);
  assert.equal(direct.tierName, 'contact');
  assert.equal(direct.tier, BODY_IMPACT_COMPRESSION_TIERS.contact);
  assert.ok(direct.comp > 0, `frame-zero compression is live: ${direct.comp}`);
  assert.equal(book.record(6, 'glance', { x: 1, z: 0 }, null, false, null), false,
    'a zero-compression glance still records nothing');
  assert.equal(book.record(7, 'nonsense', { x: 1, z: 0 }, null, false, null), false,
    'an unknown rating still records nothing');

  // End-to-end through the feel listener: the emitted severity classifies to the mid tier
  // and the struck body actually compresses along the contact normal.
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
    bus.emit('ship:contactSquash', { entityId: 5, dv: 21, mass: 280, normal: { x: 1, z: 0 }, pos: { x: 20, z: 0 } });
    const rec = state.render.bodyImpactCompression.get(5);
    assert.ok(rec, 'the mid-tier squash reaches the compression book');
    assert.equal(rec.tierName, 'contact', 'the live receipt classifies to the contact row');
    assert.equal(rec.tier.comp, BODY_IMPACT_COMPRESSION_TIERS.contact.comp);

    host.frame(0.03, state, 0.03);
    const mesh = makeMesh();
    applyBodyImpactCompression(5, mesh, state.render.bodyImpactCompression);
    const worst = Math.min(mesh.scale.x / 2, mesh.scale.z / 2);
    assert.ok(worst < 0.99, `the mid-tier impact visibly compresses the hull: ${worst}`);
    assert.ok(worst >= 0.88 - 1e-9, `the mid tier stays inside its authored 12 percent cap: ${worst}`);
  } finally {
    host.destroy();
  }
});
