// Ordinary Nest latch admission through the real 705 harness composition:
// production tetherGameplay acquisition (nearest command / scored preview receipt),
// the actual combat attachment service, and a simulated constraint port (no native
// rope-solve claim). Line-rating coverage uses the real lineRating rule.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { getCombatKernel } from '../src/combat/kernel.js';
import { runtime } from '../src/data/encounters/705-the-nest.js';
import { LINE_RATING_THRESHOLDS_T, lineCanThrow, lineThrowTierForBody, lineTierForRating } from '../src/data/lineRating.js';
import { lineClassForIndex } from '../src/data/lineProgression.js';

export function ordinaryNestLatch(h, w, mode) {
  h.state.rockCore = { tier: 0, rating: 0 };
  h.state.player.lineProgression = { classIndex: 1 };
  const nearest = mode === 'nearest';
  h.state.input = { ...h.state.input, tetherMode: nearest ? 'nearest' : null,
    actions: { ...(h.state.input?.actions || {}), tetherFire: false } };
  const events = [];
  h.bus.on('tether:attached', (p) => { events.push(p); runtime.event(h.d, h.live, h.state, 'tetherAttached', p); });
  h.bus.on('tether:latchDenied', (p) => events.push({ denial: p.reason }));
  const host = h.sim.registry.get('tetherGameplay');
  assert(host, 'harness sim must register tetherGameplay');
  const physicsPort = { createAttachment: () => ({ id: 'bounded-constraint' }), cutAttachment: () => true };
  h.sim.helpers.combatPhysics = physicsPort;
  const kernel = h.sim.registry.get('combat')?.kernel || getCombatKernel({ state: h.state, bus: h.bus, helpers: h.sim.helpers });
  const step = () => host.update(1 / 60, h.state);
  if (!nearest) {
    host._clearAcquisitionPreview(h.state);
    step(); // production preview refresh publishes the standing receipt
    h.state.tick = (h.state.tick || 0) + 1; // next tick: the press consumes that rendered receipt
  }
  h.state.input.actions.tetherFire = true;
  step();
  h.state.input.actions.tetherFire = false;
  return { events, host, kernel };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { harness } = await import('./test-nest-combat.mjs');
  for (const mode of ['nearest', 'preview']) for (const radius of [12, 9]) {
    const h = harness({ authored: radius === 9 });
    h.state.simTime = h.live.data.nest.nextLaunchS + .1;
    runtime.tick(h.d, h.live, h.state, h.state.simTime);
    const w = h.state.entities.get(h.live.data.nest.waspIds[0]);
    assert.equal(w.radius, radius);
    w.pos = { x: h.player.pos.x + 80, z: h.player.pos.z };
    const requiredTier = lineThrowTierForBody(w);
    assert.equal(requiredTier, radius === 12 ? 1 : 0, 'real line-rating rule');
    assert.equal(lineCanThrow(0, w), radius === 9, 'live Tier0 admits only the compact body by radius');
    const { events, host, kernel } = ordinaryNestLatch(h, w, mode);
    const attached = events.filter((e) => e.attachmentId);
    // Radius sets the throw rating. Both 16 t Wasps can be latched.
    assert.equal(attached.length, 1);
    assert.equal(w.data.thrownBy, 'player');
    assert.equal(kernel.attachments.get(host._active.attachmentId).targetId, w.id);
    h.sim.dispose();
    assert.equal(w.mass, 16);
    assert.equal(h.state.rockCore.tier, 0);
    assert.equal(h.state.player.lineProgression.classIndex, 1);
    console.log(JSON.stringify({ mode, radius, mass: w.mass, requiredTier, liveTier: lineTierForRating(h.state.rockCore.rating), events, accepted: !!host._active }));
  }
  assert.equal(lineClassForIndex(1).fullControlMassT, 20);
  assert.equal(lineClassForIndex(3).fullControlMassT, 400);
  const baffle = { id: 99, type: 'beacon', alive: true, hull: 1, mass: 400, radius: 12, pos: { x: 0, z: 0 }, data: {} };
  assert.equal(lineThrowTierForBody(baffle), 1, 'baffle radius needs Tier1 even though Class III fits its mass');
  assert.equal(lineCanThrow(LINE_RATING_THRESHOLDS_T[1] - 1, baffle), false);
  assert.equal(lineCanThrow(LINE_RATING_THRESHOLDS_T[1], baffle), true);
  console.log('PASS both latch modes, both Wasp sizes and the separate baffle rating');
}
