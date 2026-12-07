import test from 'node:test';
import { getLoadSession } from '../src/render/loadSession.js';
import assert from 'node:assert/strict';
import { createVeilReadiness } from '../src/render/pipelineReadiness.js';

// A render whose LoadSession already carries the staged veil hold and first-playable stamp.
function stagedRender(veil, firstPlayableFrameAt) {
  const render = {};
  const session = getLoadSession(render);
  Object.assign(session.veil, veil);
  session.paint.firstPlayableFrameAt = firstPlayableFrameAt;
  return render;
}

function harness() {
  let t = 0; const cbs = [];
  const host = { requestIdleCallback: (cb) => { cbs.push(cb); return cbs.length; } };
  const idle = (ms) => { const q = cbs.splice(0); for (const cb of q) cb({ didTimeout: false, timeRemaining: () => ms }); };
  return { host, idle, now: () => t, advance: (ms) => { t += ms; } };
}

test('veil readiness is 0 before the first picture and when the veil is not held', () => {
  const h = harness(); const render = stagedRender({ holdsSim: false }, 5);
  const p = createVeilReadiness(render, { host: h.host, now: h.now });
  assert.equal(p(), 0);
  getLoadSession(render).veil.holdsSim = true; getLoadSession(render).paint.firstPlayableFrameAt = null;
  assert.equal(p(), 0);
});

test('veil readiness holds one unit until min time and idle periods, then releases', () => {
  const h = harness(); const render = stagedRender({ holdsSim: true }, 1);
  const p = createVeilReadiness(render, { host: h.host, now: h.now });
  assert.equal(p(), 1);
  h.idle(40); h.idle(40); h.idle(40);
  assert.equal(p(), 1, 'minimum veiled time not reached');
  h.advance(1300);
  assert.equal(p(), 0);
  assert.equal(getLoadSession(render).veil.readiness.byFrames, false);
});

// No wall ceiling: a saturated main thread that never idles still finishes, by a count of frames
// presented behind the veil (VEIL_IDLE_FRAMES), never by a clock.
test('veil readiness ends on a frame count when the main thread never idles, and never on a clock', () => {
  const h = harness(); const render = stagedRender({ holdsSim: true }, 1);
  const p = createVeilReadiness(render, { host: h.host, now: h.now, idleFrames: 5 });
  assert.equal(p(), 1); h.idle(2); h.advance(600000);
  assert.equal(p(), 1, 'ten minutes of wall time with a busy thread and too few frames is still not done');
  p(); p(); p();
  assert.equal(p(), 0); assert.equal(getLoadSession(render).veil.readiness.byFrames, true);
});

test('veil readiness re-arms for the next veil', () => {
  const h = harness(); const render = stagedRender({ holdsSim: true }, 1);
  const p = createVeilReadiness(render, { host: h.host, now: h.now });
  p(); h.idle(40); h.idle(40); h.idle(40); h.advance(3000); assert.equal(p(), 0);
  getLoadSession(render).veil.holdsSim = false; assert.equal(p(), 0);
  getLoadSession(render).veil.holdsSim = true; assert.equal(p(), 1);
});

test('a replaced veil does not inherit queued idle periods from the previous launch', () => {
  const h = harness(); const render = stagedRender({ holdsSim: true }, 1);
  const p = createVeilReadiness(render, { host: h.host, now: h.now });
  assert.equal(p(), 1);
  getLoadSession(render).veil.holdsSim = false;
  assert.equal(p(), 0);
  getLoadSession(render).veil.holdsSim = true;
  getLoadSession(render).paint.firstPlayableFrameAt = 2;
  assert.equal(p(), 1);
  h.advance(1300);
  h.idle(40); h.idle(40);
  assert.equal(p(), 1, 'only two idle periods belong to the new launch');
  h.idle(40);
  assert.equal(p(), 0, 'the new launch releases after its own third idle period');
});

test('veil drains unused programs one per frame behind the veil, even after settling (oc1v7)', () => {
  const h = harness(); const render = stagedRender({ holdsSim: true }, 1);
  let unused = 2; const pool = { get size() { return unused; }, drain: (n) => { unused = Math.max(0, unused - n); return unused; } };
  const p = createVeilReadiness(render, { host: h.host, now: h.now, unusedPrograms: () => pool });
  assert.equal(p(), 1); assert.equal(unused, 1);
  h.idle(40); h.idle(40); h.idle(40); h.advance(1300);
  assert.equal(p(), 0, 'last unused program drained, settle reached'); assert.equal(unused, 0);
  unused = 1; h.advance(10);
  assert.equal(p(), 0); assert.equal(unused, 0, 'late program drained while veil holds');
  assert.equal(getLoadSession(render).veil.drain.drained, 3);
});

test('a drain that makes no progress ends by its no-progress rule, recorded, not failed', () => {
  const h = harness(); const render = stagedRender({ holdsSim: true }, 1);
  const pool = { size: 5, drain: () => 5 };
  const p = createVeilReadiness(render, { host: h.host, now: h.now, unusedPrograms: () => pool, drainStuckSteps: 4, idleFrames: 1 });
  let term = p();
  for (let i = 0; i < 4; i += 1) { h.advance(10); term = p(); }
  h.advance(1300); h.idle(40); h.idle(40); h.idle(40);
  term = p();
  assert.equal(term, 0, 'the pool never emptied, yet the veil does not hang on it');
  assert.equal(getLoadSession(render).veil.drain.stuck, true);
});

test('a drain that keeps moving is never cut off by time', () => {
  const h = harness(); const render = stagedRender({ holdsSim: true }, 1);
  let left = 40; const pool = { get size() { return left; }, drain: () => { left -= 1; return left; } };
  const p = createVeilReadiness(render, { host: h.host, now: h.now, unusedPrograms: () => pool, drainStuckSteps: 4 });
  for (let i = 0; i < 20; i += 1) { h.advance(5000); assert.equal(p(), 1, 'still draining after 100 s of wall time'); }
});

// LAUNCH-4: a resident lift (the presenter set getLoadSession(render).veil.residentLift at first draw) skips the
// 1200 ms floor but still waits its idle periods, and the cap still bounds it.
test('a resident lift skips the minimum veiled time but still waits three idle periods', () => {
  const h = harness(); const render = stagedRender({ holdsSim: true, residentLift: true }, 1);
  const p = createVeilReadiness(render, { host: h.host, now: h.now });
  assert.equal(p(), 1); assert.equal(getLoadSession(render).veil.readinessTerm, 1, 'the term is published for the presenter');
  h.advance(17); h.idle(40); h.advance(17); h.idle(40);
  assert.equal(p(), 1, 'two idle periods are not enough');
  h.advance(17); h.idle(40);
  assert.equal(p(), 0, 'third idle period releases with no 1200 ms floor');
  assert.equal(getLoadSession(render).veil.readinessTerm, 0);
  assert.equal(getLoadSession(render).veil.readiness.resident, true);
  assert.ok(getLoadSession(render).veil.readiness.ms <= 60, `resident settle took ${getLoadSession(render).veil.readiness.ms} ms`);
});

test('a resident lift reads the flag on every call, so the first call can decide it', () => {
  const h = harness(); const render = stagedRender({ holdsSim: true }, 1);
  const p = createVeilReadiness(render, { host: h.host, now: h.now });
  assert.equal(p(), 1);
  getLoadSession(render).veil.residentLift = true;
  h.idle(40); h.idle(40); h.idle(40); h.advance(50);
  assert.equal(p(), 0);
});

test('a resident lift with no idle callback releases at once; a resident host that never idles ends on frames', () => {
  const t = { v: 0 }; const render = stagedRender({ holdsSim: true, residentLift: true }, 1);
  const p = createVeilReadiness(render, { host: {}, now: () => t.v });
  assert.equal(p(), 0);
  const h = harness(); const busy = stagedRender({ holdsSim: true, residentLift: true }, 1);
  const q = createVeilReadiness(busy, { host: h.host, now: h.now, idleFrames: 3 });
  assert.equal(q(), 1); h.idle(2); h.advance(2000); assert.equal(q(), 1);
  q(); assert.equal(q(), 0); assert.equal(getLoadSession(busy).veil.readiness.byFrames, true);
});

test('without the resident flag the 1200 ms floor holds exactly as before', () => {
  const h = harness(); const render = stagedRender({ holdsSim: true, residentLift: false }, 1);
  const p = createVeilReadiness(render, { host: h.host, now: h.now });
  assert.equal(p(), 1); h.idle(40); h.idle(40); h.idle(40);
  h.advance(1199); assert.equal(p(), 1);
  h.advance(1); assert.equal(p(), 0); assert.equal(getLoadSession(render).veil.readiness.resident, false);
});
