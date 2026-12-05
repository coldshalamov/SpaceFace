import test from 'node:test';
import assert from 'node:assert/strict';
import { createVeilSettle } from '../src/render/veilSettle.js';

function harness() {
  let t = 0; const cbs = [];
  const host = { requestIdleCallback: (cb) => { cbs.push(cb); return cbs.length; } };
  const idle = (ms) => { const q = cbs.splice(0); for (const cb of q) cb({ didTimeout: false, timeRemaining: () => ms }); };
  return { host, idle, now: () => t, advance: (ms) => { t += ms; } };
}

test('veil settle is 0 before the first picture and when the veil is not held', () => {
  const h = harness(); const render = { flightVeilHoldsSim: false, firstPlayableFrameAt: 5 };
  const p = createVeilSettle(render, { host: h.host, now: h.now });
  assert.equal(p(), 0);
  render.flightVeilHoldsSim = true; render.firstPlayableFrameAt = null;
  assert.equal(p(), 0);
});

test('veil settle holds one unit until min time and idle periods, then releases', () => {
  const h = harness(); const render = { flightVeilHoldsSim: true, firstPlayableFrameAt: 1 };
  const p = createVeilSettle(render, { host: h.host, now: h.now });
  assert.equal(p(), 1);
  h.idle(40); h.idle(40); h.idle(40);
  assert.equal(p(), 1, 'minimum veiled time not reached');
  h.advance(1300);
  assert.equal(p(), 0);
  assert.equal(render.veilSettle.capped, false);
});

test('veil settle is bounded by its cap even when the main thread never idles', () => {
  const h = harness(); const render = { flightVeilHoldsSim: true, firstPlayableFrameAt: 1 };
  const p = createVeilSettle(render, { host: h.host, now: h.now });
  assert.equal(p(), 1); h.idle(2); h.advance(2000); assert.equal(p(), 1);
  h.advance(700); assert.equal(p(), 0); assert.equal(render.veilSettle.capped, true);
});

test('veil settle re-arms for the next veil', () => {
  const h = harness(); const render = { flightVeilHoldsSim: true, firstPlayableFrameAt: 1 };
  const p = createVeilSettle(render, { host: h.host, now: h.now });
  p(); h.advance(3000); assert.equal(p(), 0);
  render.flightVeilHoldsSim = false; assert.equal(p(), 0);
  render.flightVeilHoldsSim = true; assert.equal(p(), 1);
});

test('a replaced veil does not inherit queued idle periods from the previous launch', () => {
  const h = harness(); const render = { flightVeilHoldsSim: true, firstPlayableFrameAt: 1 };
  const p = createVeilSettle(render, { host: h.host, now: h.now });
  assert.equal(p(), 1);
  render.flightVeilHoldsSim = false;
  assert.equal(p(), 0);
  render.flightVeilHoldsSim = true;
  render.firstPlayableFrameAt = 2;
  assert.equal(p(), 1);
  h.advance(1300);
  h.idle(40); h.idle(40);
  assert.equal(p(), 1, 'only two idle periods belong to the new launch');
  h.idle(40);
  assert.equal(p(), 0, 'the new launch releases after its own third idle period');
});

test('veil drains unused programs one per frame behind the veil, even after settling (oc1v7)', () => {
  const h = harness(); const render = { flightVeilHoldsSim: true, firstPlayableFrameAt: 1 };
  let unused = 2; const pool = { get size() { return unused; }, drain: (n) => { unused = Math.max(0, unused - n); return unused; } };
  const p = createVeilSettle(render, { host: h.host, now: h.now, unusedPrograms: () => pool });
  assert.equal(p(), 1); assert.equal(unused, 1);
  h.idle(40); h.idle(40); h.idle(40); h.advance(1300);
  assert.equal(p(), 0, 'last unused program drained, settle reached'); assert.equal(unused, 0);
  unused = 1; h.advance(10);
  assert.equal(p(), 0); assert.equal(unused, 0, 'late program drained while veil holds');
  assert.equal(render.veilDrain.drained, 3);
});

test('veil drain is bounded by its cap', () => {
  const h = harness(); const render = { flightVeilHoldsSim: true, firstPlayableFrameAt: 1 };
  const pool = { size: 5, drain: () => 5 };
  const p = createVeilSettle(render, { host: h.host, now: h.now, unusedPrograms: () => pool, drainCapMs: 100 });
  assert.equal(p(), 1); h.advance(3000); assert.equal(p(), 0);
});

// LAUNCH-4: a resident lift (the presenter set render.veilResidentLift at first draw) skips the
// 1200 ms floor but still waits its idle periods, and the cap still bounds it.
test('a resident lift skips the minimum veiled time but still waits three idle periods', () => {
  const h = harness(); const render = { flightVeilHoldsSim: true, firstPlayableFrameAt: 1, veilResidentLift: true };
  const p = createVeilSettle(render, { host: h.host, now: h.now });
  assert.equal(p(), 1); assert.equal(render.veilSettleTerm, 1, 'the term is published for the presenter');
  h.advance(17); h.idle(40); h.advance(17); h.idle(40);
  assert.equal(p(), 1, 'two idle periods are not enough');
  h.advance(17); h.idle(40);
  assert.equal(p(), 0, 'third idle period releases with no 1200 ms floor');
  assert.equal(render.veilSettleTerm, 0);
  assert.equal(render.veilSettle.resident, true);
  assert.ok(render.veilSettle.ms <= 60, `resident settle took ${render.veilSettle.ms} ms`);
});

test('a resident lift reads the flag on every call, so the first call can decide it', () => {
  const h = harness(); const render = { flightVeilHoldsSim: true, firstPlayableFrameAt: 1 };
  const p = createVeilSettle(render, { host: h.host, now: h.now });
  assert.equal(p(), 1);
  render.veilResidentLift = true;
  h.idle(40); h.idle(40); h.idle(40); h.advance(50);
  assert.equal(p(), 0);
});

test('a resident lift with no idle callback releases at once; a resident host that never idles is still capped', () => {
  const t = { v: 0 }; const render = { flightVeilHoldsSim: true, firstPlayableFrameAt: 1, veilResidentLift: true };
  const p = createVeilSettle(render, { host: {}, now: () => t.v });
  assert.equal(p(), 0);
  const h = harness(); const busy = { flightVeilHoldsSim: true, firstPlayableFrameAt: 1, veilResidentLift: true };
  const q = createVeilSettle(busy, { host: h.host, now: h.now });
  assert.equal(q(), 1); h.idle(2); h.advance(2000); assert.equal(q(), 1);
  h.advance(700); assert.equal(q(), 0); assert.equal(busy.veilSettle.capped, true);
});

test('without the resident flag the 1200 ms floor holds exactly as before', () => {
  const h = harness(); const render = { flightVeilHoldsSim: true, firstPlayableFrameAt: 1, veilResidentLift: false };
  const p = createVeilSettle(render, { host: h.host, now: h.now });
  assert.equal(p(), 1); h.idle(40); h.idle(40); h.idle(40);
  h.advance(1199); assert.equal(p(), 1);
  h.advance(1); assert.equal(p(), 0); assert.equal(render.veilSettle.resident, false);
});
