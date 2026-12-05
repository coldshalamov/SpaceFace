// CX-010 gap 2 — Easy widens the two release-help windows; Standard and above keep the shipped
// pair. One table owns both numbers so a later tuning pass cannot split them.
// R13-3: inside Swarm the stake picks the row (Exhibition is Easy), and an
// Easy press is a promise held up to 1.2 s for the next release window.

import test from 'node:test';
import assert from 'node:assert/strict';

import { THROW_ASSIST_BY_DIFFICULTY, throwAssistFor } from '../src/systems/masslineThrow.js';
import { isolate, fixture, featureStub, tick } from './massline-cadence/support.mjs';
import { forecastCadenceWindow, solveCadenceRelease } from '../src/combat/masslineReleaseGeometry.js';

const settings = (difficulty) => ({ settings: { gameplay: { difficulty } } });
const swarm = (swarmStake, difficulty) => ({ ...settings(difficulty), run: { telemetry: { swarmStake } } });

test('Easy is the plan pair with a 1.2 s press promise; Standard, Veteran and Ironman keep the shipped pair and 0.35 s', () => {
  assert.deepEqual({ ...THROW_ASSIST_BY_DIFFICULTY.casual }, { snapWindowMs: 140, aimTargetGraceWu: 72, pressPromiseS: 1.2 });
  for (const id of ['standard', 'veteran', 'ironman']) {
    assert.deepEqual({ ...THROW_ASSIST_BY_DIFFICULTY[id] },
      { snapWindowMs: 90, aimTargetGraceWu: 48, pressPromiseS: 0.35 }, id);
  }
});

test('the runtime lookup accepts Easy and Casual, and fails closed to Standard', () => {
  assert.equal(throwAssistFor(settings('casual')).aimTargetGraceWu, 72);
  assert.equal(throwAssistFor(settings('easy')).snapWindowMs, 140);
  assert.equal(throwAssistFor(settings('standard')).aimTargetGraceWu, 48);
  assert.equal(throwAssistFor(settings('veteran')).snapWindowMs, 90);
  assert.equal(throwAssistFor(settings('ironman')).aimTargetGraceWu, 48);
  assert.equal(throwAssistFor(settings(undefined)).snapWindowMs, 90);
  assert.equal(throwAssistFor({}).aimTargetGraceWu, 48);
  assert.equal(throwAssistFor(null).snapWindowMs, 90);
});

test('inside Swarm the stake picks the row, not Settings: Exhibition is Easy and every other stake is Standard', () => {
  assert.equal(throwAssistFor(swarm('exhibition', 'standard')), THROW_ASSIST_BY_DIFFICULTY.casual);
  assert.equal(throwAssistFor(swarm('exhibition')), THROW_ASSIST_BY_DIFFICULTY.casual);
  for (const stake of ['contender', 'veteran', 'ironbound']) {
    assert.equal(throwAssistFor(swarm(stake, 'casual')), THROW_ASSIST_BY_DIFFICULTY.standard, stake);
  }
  // Outside Swarm (no stake) the setting is read as before.
  assert.equal(throwAssistFor(settings('casual')), THROW_ASSIST_BY_DIFFICULTY.casual);
  assert.equal(throwAssistFor({ ...settings('standard'), run: { telemetry: {} } }), THROW_ASSIST_BY_DIFFICULTY.standard);
  assert.equal(throwAssistFor(null), THROW_ASSIST_BY_DIFFICULTY.standard);
});

// --- The press promise, on the real release geometry (same isolation the cadence tests use). ---
const { masslineThrow } = await isolate('src/systems/masslineThrow.js', {
  '../data/featureFlags.js': featureStub,
  '../core/spatialQuery.js': { queryNearbyEntities: (_s, _p, _r, _scratch, entities) => entities },
});
function setup(stake) {
  const f = fixture(); f.state.settings.gameplay.masslineReleaseAssist = 'snap';
  if (stake) f.state.run = { telemetry: { swarmStake: stake } };
  const host = { ...masslineThrow }; host.init(f);
  return Object.assign(f, { host, step() { host.update(1 / 60, f.state); } });
}
function windowAheadTicks(f, lo, hi) {
  for (let x = 40; x > -120; x -= 0.1) {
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
function tap(f) { f.state.input.actions.throwTap = true; f.step(); f.state.input.actions.throwTap = false; }

test('Swarm Exhibition: a press 0.5-1.1 s before the window is held (no longer thrown at once) and fires when it opens', () => {
  const f = setup('exhibition');
  const ticks = windowAheadTicks(f, 30, 66);
  assert.ok(ticks != null, 'a real window 30-66 ticks ahead exists');
  tap(f);
  assert.equal(f.bus.count('massline:throw'), 0, 'the early press does not throw along the current tangent');
  assert.ok(f.host._pendingSnap, 'it is held as a promise');
  assert.equal(f.state.massline2.throw.armed, true, 'the queued press drives the gold path');
  for (let i = 1; i <= ticks - 1; i++) { tick(f); f.step(); assert.equal(f.bus.count('massline:throw'), 0, `still waiting (tick ${i})`); }
  for (let i = 0; i < 4; i++) { tick(f); f.step(); }
  assert.equal(f.bus.count('massline:throw'), 1, 'it fires when the window opens');
});

test('a second press while the promise waits cuts the line at once', () => {
  const f = setup('exhibition');
  assert.ok(windowAheadTicks(f, 30, 66) != null);
  tap(f);
  assert.ok(f.host._pendingSnap);
  tick(f); f.step(); tick(f); f.step();
  assert.equal(f.bus.count('massline:throw'), 0);
  tick(f); tap(f);
  assert.equal(f.bus.count('massline:throw'), 1, 'the second press throws now');
  assert.equal(f.state.massline2.throw.lastThrow.mode, 'snap-manual');
  assert.equal(f.host._pendingSnap, null);
  for (let i = 0; i < 70; i++) { tick(f); f.step(); }
  assert.equal(f.bus.count('massline:throw'), 1, 'exactly one throw');
});

test('Swarm Contender: the same early press keeps the Standard 0.35 s promise and throws at once', () => {
  const f = setup('contender');
  f.state.settings.gameplay.difficulty = 'casual'; // the stake wins inside Swarm
  assert.ok(windowAheadTicks(f, 30, 66) != null);
  tap(f);
  assert.equal(f.host._pendingSnap, null);
  assert.equal(f.bus.count('massline:throw'), 1);
  assert.equal(f.state.massline2.throw.lastThrow.mode, 'snap-manual');
});
