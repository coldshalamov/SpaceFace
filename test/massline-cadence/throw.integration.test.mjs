import test from 'node:test';
import assert from 'node:assert/strict';
import { isolate, fixture, featureStub, body, tick } from './support.mjs';
import { forecastCadenceWindow, solveCadenceRelease } from '../../src/combat/masslineReleaseGeometry.js';
const { masslineThrow, selfSlingBonusDv } = await isolate('src/systems/masslineThrow.js', {
  '../data/featureFlags.js': featureStub,
  '../core/spatialQuery.js': { queryNearbyEntities: (_s, _p, _r, _scratch, entities) => entities },
});
function setup(mode = 'snap') {
  const f = fixture(); f.state.settings.gameplay.masslineReleaseAssist = mode;
  const host = { ...masslineThrow }; host.init(f);
  return Object.assign(f, { host, step() { host.update(1 / 60, f.state); }, press() { f.state.input.actions.throwArm = true; } });
}
function nextWindow(f) {
  // Search real geometry, not a mocked solver. Find an aperture 1..5 fixed ticks ahead.
  for (let x = 24; x > -40; x -= 0.25) {
    f.victim.pos.x = x;
    const now = solveCadenceRelease(f.payload, f.victim);
    const win = forecastCadenceWindow(f.player, f.payload, f.victim, { restLength: 100 });
    if (!now.onSolution && win.reliable && win.enterS > 0 && win.enterS <= 5 / 60) return;
  }
  throw new Error('No real next-window fixture found');
}
test('preview is readable before commitment; no preview-driven cut', () => {
  const f = setup(); f.step();
  assert.equal(f.state.massline2.throw.solution.onSolution, true);
  assert.equal(f.attachments.calls.length, 0);
  assert.equal(f.bus.count('massline:releaseWindow'), 1);
  tick(f); f.step(); assert.equal(f.bus.count('massline:releaseWindow'), 1);
});

test('a selected-target snap reports the physical exit heading separately from its intercept bearing', () => {
  const f = setup();
  // Tick 3213's Easy Wasp-to-Wasp throw, translated to the fixture's origin.
  f.state.settings.gameplay.difficulty = 'casual';
  f.player.pos = { x: 0, z: -100 };
  f.payload.type = 'ship';
  f.payload.pos = { x: 0, z: 0 };
  f.payload.vel = { x: 117.39572143554688, z: -5.855076789855957 };
  f.payload.radius = 12;
  f.victim.pos = { x: 45.398193359375, z: 41.612060546875 };
  f.victim.vel = { x: 84.00202178955078, z: -35.237918853759766 };
  const releaseVelocity = { ...f.payload.vel };
  f.press(); f.step();

  const receipt = f.bus.events.find(({ name }) => name === 'massline:throw')?.payload;
  assert.equal(receipt?.mode, 'snap');
  assert.equal(receipt.prediction.onSolution, true);
  assert.ok(receipt.prediction.interceptAngle > 0.1, 'aim bearing stays on the far side of the physical tangent');
  assert.equal(receipt.exitAngle, Math.atan2(releaseVelocity.z, releaseVelocity.x));
  assert.deepEqual(f.payload.vel, releaseVelocity);
});

test('pointing at a small wreck keeps the preview and throw on it inside another body’s footprint', () => {
  const f = setup();
  f.victim.type = 'wreck';
  const nearbyRock = body('asteroid', 100, 140, 0, 0, 900, 60);
  nearbyRock.type = 'asteroid';
  f.state.entities.set(nearbyRock.id, nearbyRock);
  f.state.entityList.push(nearbyRock);
  f.state.input.aimIntentActive = true;
  f.state.input.aimWorld = { ...f.victim.pos };

  f.step();
  const runtime = f.state.massline2.throw;
  assert.equal(runtime.aimTargetId, f.victim.id);
  assert.equal(runtime.solution.windowOpen, true);
  tick(f); f.press(); f.step();
  assert.equal(runtime.lastThrow.aimTargetId, f.victim.id);
  assert.equal(runtime.lastThrow.mode, 'snap');
});
test('moving aim to a different body immediately withdraws the previous body’s lit throw cue', () => {
  const f = setup();
  const other = body('other', -100, 140, 0, 0, 100, 10);
  f.state.entities.set(other.id, other);
  f.state.entityList.push(other);
  f.state.input.aimIntentActive = true;
  f.state.input.aimWorld = { ...f.victim.pos };

  f.step();
  const runtime = f.state.massline2.throw;
  assert.equal(runtime.solution.windowOpen, true);

  tick(f);
  f.state.input.aimWorld = { ...other.pos };
  f.step();
  assert.equal(runtime.aimTargetId, other.id);
  assert.equal(runtime.solution.onSolution, false);
  assert.equal(runtime.solution.windowOpen, false);
});
test('reusing the aimed ID withdraws its previous occupant’s lit throw cue', () => {
  const f = setup();
  f.victim.occupantGeneration = 1;
  f.state.input.aimIntentActive = true;
  f.state.input.aimWorld = { ...f.victim.pos };
  f.step();
  const runtime = f.state.massline2.throw;
  assert.equal(runtime.solution.windowOpen, true);

  const replacement = body(f.victim.id, -100, 140, 0, 0, 100, 12);
  replacement.occupantGeneration = 2;
  f.state.entities.set(replacement.id, replacement);
  f.state.entityList[2] = replacement;
  f.state.input.aimWorld = { ...replacement.pos };
  tick(f); f.step();
  assert.equal(runtime.aimTargetId, replacement.id);
  assert.equal(runtime.solution.onSolution, false);
  assert.equal(runtime.solution.windowOpen, false);
});
test('an Easy tap at a new empty-space aim waits for that point’s own release window', () => {
  const f = setup();
  f.state.settings.gameplay.difficulty = 'casual';
  f.state.entities.delete(f.victim.id);
  f.state.entityList.pop();
  f.state.input.aimIntentActive = true;
  f.state.input.aimWorld = { x: 50, z: 200 };
  f.step();
  const runtime = f.state.massline2.throw;
  assert.equal(runtime.aimSynthetic, true);
  assert.equal(runtime.solution.windowOpen, true);

  // The pair coasts around its common centre at 1 rad/s. Aim at the tangent
  // the rock will have at 0.25 s and press while the previous point's cue is lit.
  const angle = 0.25;
  f.state.input.aimWorld = {
    x: 50 * Math.cos(angle) - 200 * Math.sin(angle),
    z: 50 * Math.sin(angle) + 200 * Math.cos(angle),
  };
  const coastOneTick = () => {
    tick(f);
    const phase = (f.state.tick - 100) / 60;
    f.payload.pos = { x: 50 * Math.cos(phase), z: 50 * Math.sin(phase) };
    f.payload.vel = { x: -50 * Math.sin(phase), z: 50 * Math.cos(phase) };
    f.player.pos = { x: -f.payload.pos.x, z: -f.payload.pos.z };
    f.player.vel = { x: -f.payload.vel.x, z: -f.payload.vel.z };
    f.step();
  };
  f.state.input.actions.throwTap = true;
  coastOneTick();
  assert.equal(f.attachments.calls.length, 0, 'the old cue must not cut early');
  assert.equal(runtime.solution.windowOpen, false);
  assert.equal(runtime.solution.onSolution, false);
  const enterTicks = Math.round(runtime.solution.window.enterS * 60);
  assert.ok(enterTicks > 0 && enterTicks < 15);

  f.state.input.actions.throwTap = false;
  for (let i = 0; i < enterTicks; i++) coastOneTick();
  assert.equal(f.bus.count('massline:throw'), 1);
  assert.equal(runtime.lastThrow.prediction.onSolution, true);
});
test('an Easy point inside the held hull does not claim a hit but still accepts a manual release', () => {
  const f = setup();
  f.state.settings.gameplay.difficulty = 'casual';
  f.state.input.aimIntentActive = true;
  f.state.input.aimWorld = { x: f.payload.pos.x, z: f.payload.pos.z - 2 };
  f.step();
  const runtime = f.state.massline2.throw;
  assert.notEqual(runtime.solution?.windowOpen, true);
  assert.equal(f.bus.count('massline:releaseWindow'), 0, 'a point already inside the hull cannot open a gold cue');

  tick(f);
  f.press();
  f.step();
  assert.equal(f.bus.count('massline:throw'), 1);
  assert.equal(runtime.lastThrow.mode, 'snap-manual');
  assert.equal(runtime.lastThrow.prediction.onSolution, false);
  assert.equal(runtime.lastThrow.exitSpeed, 50);
});
test('overlap with a real hostile still counts as current contact', () => {
  const f = setup();
  f.victim.pos = { x: f.payload.pos.x, z: f.payload.pos.z + 2 };
  f.state.input.aimIntentActive = true;
  f.state.input.aimWorld = { ...f.victim.pos };
  f.step();
  const runtime = f.state.massline2.throw;
  assert.equal(runtime.aimTargetId, f.victim.id);
  assert.equal(runtime.solution.onSolution, true);
});
test('an Easy throw departing an existing station contact cannot open the ready window', () => {
  const f = setup();
  // Easy seed 73311, tick 2612, translated to the payload origin. The native
  // station manifolds already existed while the Wasp was moving past its rim.
  f.state.settings.gameplay.difficulty = 'casual';
  f.payload.type = 'ship';
  f.payload.pos = { x: 0, z: 0 };
  f.payload.vel = { x: -0.00002510278682166245, z: -38.08522033691406 };
  f.payload.radius = 12;
  f.victim.type = 'station';
  f.victim.pos = { x: 10.6279296875, z: 1.53076171875 };
  f.victim.radius = 80.15609770940699;

  f.step();
  const runtime = f.state.massline2.throw;
  assert.equal(runtime.aimTargetId, f.victim.id);
  assert.equal(runtime.solution.windowOpen, false);
  assert.equal(runtime.solution.impactTime, null);
  assert.equal(f.bus.count('massline:releaseWindow'), 0);

  tick(f); f.press(); f.step();
  assert.equal(f.bus.count('massline:throw'), 1);
  assert.equal(runtime.lastThrow.mode, 'snap-manual');
  assert.equal(runtime.lastThrow.prediction.onSolution, false);
  assert.deepEqual(f.payload.vel, { x: -0.00002510278682166245, z: -38.08522033691406 });
});
test('arm requires a fresh explicit edge and current contact', () => {
  const f = setup('arm'); f.victim.pos.x = -100; f.press(); f.step();
  assert.equal(f.attachments.calls.length, 0);
  f.victim.pos.x = 50; tick(f); f.step();
  assert.equal(f.bus.count('massline:throw'), 1);
  assert.equal(f.state.massline2.throw.lastThrow.mode, 'arm');
});
test('arm waits for payload motion even when an incoming target would make contact', () => {
  const f = setup('arm');
  f.payload.vel.z = 0;
  f.victim.vel.z = -100;
  f.press();
  f.step();
  assert.equal(f.attachments.calls.length, 0, 'the approaching target does not launch the parked payload');
  const parked = f.state.massline2.throw.solution;
  assert.equal(parked.valid, true, 'the contact preview remains valid');
  assert.ok(parked.impactTime > 0, 'the preview still predicts the approaching target meeting the payload');
  assert.equal(parked.onSolution, false, 'the rope and diamond do not show a ready release');
  assert.equal(parked.windowOpen, false, 'the release window stays closed');
  assert.equal(f.bus.count('massline:releaseWindow'), 0, 'the ready cue stays quiet');

  f.payload.vel.z = 25;
  tick(f);
  f.step();
  assert.equal(f.bus.count('massline:throw'), 1, 'the authorized hold releases when the payload moves');
  assert.equal(f.bus.count('massline:releaseWindow'), 1, 'the same speed gate opens the cue');
  assert.equal(f.state.massline2.throw.lastThrow.exitSpeed, 25);
  assert.equal(f.state.massline2.throw.lastThrow.mode, 'arm');
  assert.equal(f.state.massline2.throw.lastThrow.windowOpen, true);
});
test('off permits a deliberately bad shot, preserves both real velocities', () => {
  const f = setup('off'); f.victim.pos.x = -100;
  const before = [structuredClone(f.player.vel), structuredClone(f.payload.vel)];
  f.press(); f.step();
  assert.equal(f.bus.count('massline:throw'), 1);
  assert.equal(f.state.massline2.throw.lastThrow.prediction.onSolution, false);
  assert.deepEqual([f.player.vel, f.payload.vel], before);
  assert.deepEqual(f.state.massline2.throw.lastThrow.impulses, []);
});
test('no target never swallows manual cut', () => {
  const f = setup(); f.state.player.targetId = null; f.press(); f.step();
  assert.equal(f.bus.count('massline:throw'), 1);
  assert.equal(f.state.massline2.throw.lastThrow.prediction.valid, false);
});
test('rejected cut emits no successful throw or VFX, remains attached', () => {
  const f = setup(); f.attachments.rejectCut(true); f.press(); f.step();
  assert.equal(f.attachment.state, 'active');
  assert.equal(f.bus.count('massline:throw'), 0);
  assert.equal(f.bus.count('presentation:vfxCue'), 0);
});
test('snap queue deadline is the forecast entry plus one slack tick (<= 6), does not manufacture a hit', () => {
  const f = setup(); nextWindow(f); f.press(); f.step();
  assert.ok(f.host._pendingSnap, 'real near-future geometry queued');
  const pressTick = f.state.tick;
  const enterTicks = Math.round(f.state.massline2.throw.solution.window.enterS * 60);
  assert.ok(enterTicks >= 1 && enterTicks <= 5, `queued only inside the 90 ms ceiling, got ${enterTicks}`);
  for (let i = 1; i <= enterTicks; i++) { tick(f); f.step(); assert.equal(f.bus.count('massline:throw'), 0); }
  tick(f); f.step();
  assert.equal(f.bus.count('massline:throw'), 1);
  const receipt = f.state.massline2.throw.lastThrow;
  assert.equal(receipt.tick - pressTick, enterTicks + 1);
  assert.ok(receipt.tick - pressTick <= 6);
  assert.equal(receipt.mode, 'snap-manual'); // Bodies deliberately didn't move; the forecast isn't permission.
  assert.equal(receipt.prediction.onSolution, false);
});
test('a near-taut radial exit miss does not erase the next coast window', () => {
  const f = setup();
  f.player.vel.x = -10;
  f.payload.vel.x = 10;
  f.victim.pos.z = 150;
  f.victim.radius = 5;
  const forecast = forecastCadenceWindow(f.player, f.payload, f.victim, { restLength: 100 });
  assert.equal(solveCadenceRelease(f.payload, f.victim).onSolution, false);
  assert.equal(forecast.reliable, true);
  assert.equal(forecast.enterS, 1 / 60, 'only future ticks use the tangent-only coast velocity');

  f.state.input.actions.throwTap = true;
  f.step();
  assert.ok(f.host._pendingSnap, 'a genuine early tap waits for the live gate');
  assert.equal(f.bus.count('massline:throw'), 0);

  f.state.input.actions.throwTap = false;
  const phase = 1 / 60;
  f.payload.pos = { x: 50 * Math.cos(phase), z: 50 * Math.sin(phase) };
  f.payload.vel = { x: -50 * Math.sin(phase), z: 50 * Math.cos(phase) };
  f.player.pos = { x: -f.payload.pos.x, z: -f.payload.pos.z };
  f.player.vel = { x: -f.payload.vel.x, z: -f.payload.vel.z };
  tick(f);
  f.step();
  assert.equal(f.bus.count('massline:throw'), 1);
  assert.equal(f.state.massline2.throw.lastThrow.mode, 'snap');
  assert.equal(f.state.massline2.throw.lastThrow.prediction.onSolution, true);
});
test('a queued press whose window arrives one tick after the forecast still releases on solution', () => {
  // SF-2b (#5): the coast forecast runs up to one tick early under a thrusting spin. With the
  // deadline at exactly the forecast tick the accepted press was cut off solution (a near miss).
  const f = setup();
  let x = null;
  for (let probe = 24; probe > -40; probe -= 0.05) {
    f.victim.pos.x = probe;
    const now = solveCadenceRelease(f.payload, f.victim);
    const win = forecastCadenceWindow(f.player, f.payload, f.victim, { restLength: 100 });
    if (!now.onSolution && win.reliable && win.enterS != null && Math.round(win.enterS * 60) === 5) { x = probe; break; }
  }
  assert.ok(x != null, 'a real window exactly five ticks ahead exists');
  f.press(); f.step();
  assert.ok(f.host._pendingSnap, 'the press is accepted into the queue');
  const pressTick = f.state.tick;
  for (let i = 1; i <= 5; i++) { tick(f); f.step(); assert.equal(f.bus.count('massline:throw'), 0, `no cut before the window (tick ${i})`); }
  f.victim.pos.x = 50; // the window opens one tick late (on-solution geometry)
  tick(f); f.step();
  assert.equal(f.bus.count('massline:throw'), 1);
  const receipt = f.state.massline2.throw.lastThrow;
  assert.equal(receipt.tick - pressTick, 6);
  assert.equal(receipt.mode, 'snap', 'the accepted press releases on the solution it was promised');
  assert.equal(receipt.prediction.onSolution, true);
});
test('a queued click whose pointer target changes throws now, un-redirected', () => {
  const f = setup(); nextWindow(f); f.press(); f.step(); assert.ok(f.host._pendingSnap);
  const other = body('other', 50, 250, 0, 0, 100, 10);
  f.state.entities.set(other.id, other); f.state.entityList.push(other);
  f.state.input.aimIntentActive = true; f.state.input.aimWorld = { ...other.pos };
  tick(f); f.step();
  assert.equal(f.host._pendingSnap, null);
  assert.equal(f.bus.count('massline:releaseCancelled'), 0);
  assert.equal(f.bus.count('massline:throw'), 1, 'the click is not dropped');
  assert.equal(f.state.massline2.throw.lastThrow.mode, 'snap-manual');
  for (let i = 0; i < 8; i++) { tick(f); f.step(); }
  assert.equal(f.bus.count('massline:throw'), 1, 'exactly one throw');
});
test('a queued click cannot snap onto a replacement that reuses the aimed ID', () => {
  const f = setup();
  nextWindow(f);
  f.victim.occupantGeneration = 1;
  f.state.input.aimIntentActive = true;
  f.state.input.aimWorld = { ...f.victim.pos };
  f.press(); f.step();
  assert.ok(f.host._pendingSnap);

  const replacement = body(f.victim.id, 50, 140, 0, 0, 100, 12);
  replacement.occupantGeneration = 2;
  f.state.entities.set(replacement.id, replacement);
  f.state.entityList[2] = replacement;
  f.state.input.aimWorld = { ...replacement.pos };
  assert.equal(solveCadenceRelease(f.payload, replacement).onSolution, true);

  const oldVelocity = { ...f.payload.vel };
  tick(f); f.step();
  assert.equal(f.state.massline2.throw.lastThrow.mode, 'snap-manual');
  assert.equal(f.state.massline2.throw.lastThrow.prediction.onSolution, false);
  assert.deepEqual(f.payload.vel, oldVelocity);
  assert.equal(f.bus.count('massline:releaseCancelled'), 0);
  tick(f); f.step();
  assert.equal(f.bus.count('massline:throw'), 1);
});
test('held input through a menu/latch boundary is not fresh authorization', () => {
  const f = setup('arm'); f.state.mode = 'station'; f.press(); f.step();
  f.state.mode = 'flight'; tick(f); f.step();
  assert.equal(f.bus.count('massline:throw'), 0);
  f.state.input.actions.throwArm = false; tick(f); f.step();
  f.press(); tick(f); f.step(); assert.equal(f.bus.count('massline:throw'), 1);
});
test('same-tick repeated update cannot duplicate accepted release', () => {
  const f = setup('arm'); f.press(); f.step(); f.step();
  assert.equal(f.bus.count('massline:throw'), 1);
  assert.equal(f.attachments.calls.filter(x => x.type === 'cut').length, 1);
});
test('manual self-sling is a physical receipt, no free impulse', () => {
  const f = setup(); f.step(); const before = { ...f.player.vel };
  f.host._onManualCut();
  assert.equal(f.bus.count('massline:selfSling'), 1);
  assert.deepEqual(f.player.vel, before);
  assert.equal(f.state.massline2.throw.lastSelfSling.bonusDv, 0);
  assert.equal(selfSlingBonusDv(200, 1, true), 0);
  assert.equal(f.attachments.calls.length, 0);
});
test('boundaries clear pending intent; reinit/destroy unsubscribe all listeners', () => {
  const f = setup(); f.host.init(f); f.step();
  f.bus.emit('tether:cut', {}); assert.equal(f.bus.count('massline:selfSling'), 1);
  f.bus.emit('save:loaded', {});
  assert.equal(f.host._pendingSnap, null); assert.equal(f.state.massline2.throw.solution, null);
  f.host.destroy(); f.bus.emit('tether:cut', {});
  assert.equal(f.bus.count('massline:selfSling'), 1);
});
test('next-tick validation records actual unmodified flight, not an aim correction', () => {
  const f = setup('off'); f.press(); f.step();
  f.payload.pos.z += f.payload.vel.z / 60; tick(f); f.state.player.tether.active = false; f.step();
  assert.equal(f.bus.count('massline:releaseValidated'), 1);
  const receipt = f.state.massline2.throw.lastReleaseValidation;
  assert.deepEqual(receipt.actual.velocity, f.payload.vel);
  assert.deepEqual(receipt.impulses, []);
});
test('stopping the winch refreshes the coast forecast immediately, not four ticks later', () => {
  const f=setup();f.state.player.tether.cadence={reelVelocity:-20};f.step();
  assert.equal(f.state.massline2.throw.solution.window.reason,'coast_required');
  tick(f);f.state.player.tether.cadence.reelVelocity=0;f.step();
  assert.equal(f.host._windowForecast.tick,f.state.tick);
  assert.equal(f.state.massline2.throw.solution.window.reliable,true);
});

// THROW-01 input buffer: a tap shortly BEFORE the release window opens is held and fires when it opens.
function windowAheadTicks(f, lo, hi) {
  for (let x = 40; x > -80; x -= 0.1) {
    f.victim.pos.x = x;
    const now = solveCadenceRelease(f.payload, f.victim);
    const win = forecastCadenceWindow(f.player, f.payload, f.victim, { restLength: 100 });
    if (!now.onSolution && win.reliable && win.enterS > 0) {
      const t = Math.round(win.enterS * 60);
      if (t >= lo && t <= hi) return t;
    }
  }
  return null;
}
test('THROW-01: a tap 0.2-0.33 s before the window opens is buffered and throws when it opens', () => {
  const f = setup();
  const ticks = windowAheadTicks(f, 12, 20);
  assert.ok(ticks != null, 'a real window 12-20 ticks ahead exists');
  f.press(); f.step();
  assert.equal(f.bus.count('massline:throw'), 0, 'the early tap does not throw (or cut) at once');
  assert.ok(f.host._pendingSnap, 'it is held');
  for (let i = 1; i <= ticks - 1; i++) { tick(f); f.step(); assert.equal(f.bus.count('massline:throw'), 0, `still waiting (tick ${i})`); }
  for (let i = 0; i < 4; i++) { tick(f); f.step(); }
  assert.equal(f.bus.count('massline:throw'), 1, 'it fires when the window opens');
});
test('THROW-01: with the training wheels on, a tap any time after latching waits for the window', () => {
  const f = setup();
  f.state.onboarding = { finished: false, firstThrowSeen: false, beatDoneAt: {} };
  f.payload.data = { ...(f.payload.data || {}), rescueRole: 'rock' };
  const ticks = windowAheadTicks(f, 30, 60);
  assert.ok(ticks != null, 'a real window 30-60 ticks ahead exists');
  f.press(); f.step();
  assert.equal(f.bus.count('massline:throw'), 0);
  assert.ok(f.host._pendingSnap, 'the whole wait is covered');
});
