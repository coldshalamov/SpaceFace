// CONTENT-HULL-VERBS-BURN — the Shiv's boost is a 1.5 s afterburner on a 6 s
// cooldown. The hull signature already IS the burner (src/data/ships.js ship_wasp:
// burnDurS 1.5 / burnCdS 6 / burnTopSpeedPct 0.4, verb 'Burn'); computeDerivedStats
// seeds derived.boost from it and a fitted afterburner module may only raise it
// (max wins) — one burner envelope, never two. Built like
// test/fb-module-dead-fields.test.mjs's afterburner cases.
import assert from 'node:assert/strict';
import test from 'node:test';

import { SHIP_BY_ID } from '../src/data/ships.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { fittingsFromDefaultModules, getDerivedStats } from '../src/systems/ships.js';

const DT = 1 / 60;

test('the Shiv signature is the one burner: no second afterburner field beside it', () => {
  const sig = SHIP_BY_ID.get('ship_wasp')?.signature;
  assert.ok(sig, 'the Shiv carries a signature');
  assert.equal(sig.verb, 'Burn');
  assert.equal(sig.burnDurS, 1.5);
  assert.equal(sig.burnCdS, 6);
  assert.equal(sig.burnTopSpeedPct, 0.4);
  assert.equal(sig.afterburnS, undefined, 'no rival afterburner field joins it');
});

test('a module-less Shiv derives the authored burner envelope; the Hitch derives none', () => {
  const wasp = getDerivedStats('ship_wasp', fittingsFromDefaultModules('ship_wasp', [])).boost;
  assert.equal(wasp.burnDurS, 1.5, 'one held boost lights for 1.5 s');
  assert.equal(wasp.burnCdS, 6, 'then it cools for 6 s');
  assert.ok(Math.abs(wasp.topSpeedPct - 0.40) < 1e-9, '40 percent over the boost cap');

  const kestrel = getDerivedStats('ship_kestrel', fittingsFromDefaultModules('ship_kestrel', [])).boost;
  assert.equal(kestrel.burnDurS, 0, 'the Hitch has no burner');
});

function boostHost() {
  const host = Object.create(flightV3);
  host.state = { simTime: 0, ui: { screenStack: [] }, input: {} };
  host.bus = { emit() {} };
  host._prevBoost = false;
  host._suppressBoostUntilRelease = false;
  return host;
}

test('a module-less Shiv burner lights for 1.5 s and again 6 s later, and the hold between is an ordinary boost', () => {
  const derived = getDerivedStats('ship_wasp', fittingsFromDefaultModules('ship_wasp', [])).boost;
  const host = boostHost();
  const e = {
    id: 7, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    boost: {
      energy: 100, max: 100, drainRate: 10, regenRate: 0,
      dashImpulse: 0,
      topSpeedPct: derived.topSpeedPct, burnDurS: derived.burnDurS, burnCdS: derived.burnCdS,
    },
    data: { derived: { signature: { lockThrust: true } } }, flags: {}, // the Shiv's own: one locked burn
  };
  const step = (held) => host._stepPlayerBoost(e, held, DT, host.state);

  let firstFalse = -1;
  for (let i = 0; i < 200; i += 1) {
    assert.equal(step(true), true, 'Shift is never dead while the tank has charge');
    if (!e.boost._burnActive) { firstFalse = i; break; }
  }
  assert.ok(firstFalse >= 89 && firstFalse <= 92,
    `one lit window lasts the authored 1.5 s; died at tick ${firstFalse}`);
  assert.ok(e.boost._burnCdT > 5.9 && e.boost._burnCdT <= 6,
    `the 6 s cooldown is armed on exhaustion, got ${e.boost._burnCdT}`);

  for (let i = 0; i < 356; i += 1) {
    assert.equal(step(true), true, `cooldown tick ${i}: an ordinary boost`);
    assert.equal(e.boost._burnActive, false, `cooldown tick ${i}: the burner is out`);
  }
  let relit = false;
  for (let i = 0; i < 8 && !relit; i += 1) { step(true); relit = e.boost._burnActive; }
  assert.ok(relit, 'the burner relights once the 6 s cooldown has elapsed');
});
