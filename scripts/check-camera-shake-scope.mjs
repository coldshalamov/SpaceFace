// Camera-shake check for the `camera:shake` seam, under the CX-019 zero-shake law.
//
// HISTORY. This probe used to pin an audience contract: a `camera:shake` payload without a position
// was player-scoped, a positioned payload was a world event, and only an admitted hero beat could
// spend the player's shake budget (attenuated by distance). That contract existed to stop a ship
// dying 920 WU away from kicking the player's camera at full force.
//
// CX-019 (Director's review, 2026-12-02) makes zero camera shake a hard law: trauma is recorded for
// the OVH-06a gate ledger but never moves the picture. The audience contract is therefore retired
// with the shake it governed. What still has to be true:
//   1. THE CURVE IS SANE — the shared attenuation helper still behaves (kept for any future
//      non-zero-shake consumer and for callers that reason about distance).
//   2. THE CONSUMER REFUSES EVERY CAUSE — the renderer's `camera:shake` handler must route the
//      cause to the gate and must never add trauma.
//   3. NO EMITTER CAN MOVE THE CAMERA — a positioned payload cannot spend a budget that does not
//      exist, so emitter position tags are no longer a contract. The consumer refusal is the pin.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  cameraShakeAmountForPlayer,
  SHAKE_CUTOFF_RADIUS_WU,
  SHAKE_FULL_RADIUS_WU,
  shakeDistanceAttenuation,
} from '../src/render/camera.js';

const failures = [];
function check(name, fn) {
  try { fn(); console.log(`ok   ${name}`); } catch (err) { failures.push(name); console.error(`FAIL ${name}\n     ${err.message}`); }
}

// ---- 1. the curve -----------------------------------------------------------------------------
check('attenuation is full strength inside the full-strength radius', () => {
  for (const d of [0, 1, SHAKE_FULL_RADIUS_WU * 0.5, SHAKE_FULL_RADIUS_WU]) {
    assert.equal(shakeDistanceAttenuation(d), 1, `distance ${d} should be unattenuated`);
  }
});

check('attenuation is exactly zero at and beyond the cutoff radius', () => {
  assert.equal(shakeDistanceAttenuation(SHAKE_CUTOFF_RADIUS_WU), 0, 'cutoff must reach exactly zero, not merely small');
  assert.equal(shakeDistanceAttenuation(SHAKE_CUTOFF_RADIUS_WU * 4), 0, 'beyond cutoff stays zero');
});

check('attenuation decreases monotonically across the falloff band', () => {
  let prev = Infinity;
  for (let d = SHAKE_FULL_RADIUS_WU; d <= SHAKE_CUTOFF_RADIUS_WU; d += 10) {
    const a = shakeDistanceAttenuation(d);
    assert(a <= prev + 1e-12, `attenuation rose between ${d - 10} and ${d} WU (${prev} -> ${a})`);
    assert(a >= 0 && a <= 1, `attenuation out of range at ${d} WU: ${a}`);
    prev = a;
  }
});

check('a mid-range destruction is strongly damped, not merely nudged', () => {
  // The measured historical regression: a small hull popping ~920 WU away used to land its full 0.16.
  const att = shakeDistanceAttenuation(920);
  assert(0.16 * att < 0.01, `0.16 trauma at 920 WU should fall under 0.01 (got ${(0.16 * att).toFixed(4)})`);
  assert(shakeDistanceAttenuation(60) === 1, 'a kill inside the full-strength radius must not be damped');
});

check('non-finite and negative distances degrade to full strength rather than NaN', () => {
  for (const bad of [NaN, undefined, null, -50, Infinity]) {
    const a = shakeDistanceAttenuation(bad);
    assert(Number.isFinite(a) && a >= 0 && a <= 1, `attenuation for ${String(bad)} must stay in [0,1], got ${a}`);
  }
});

// ---- 2. the consumer --------------------------------------------------------------------------
const rendererSrc = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');

check('renderer refuses every camera:shake through the gate (zero-shake law)', () => {
  const handlerStart = rendererSrc.indexOf("onBus('camera:shake'");
  assert(handlerStart >= 0, 'renderer must keep the camera:shake subscription for the gate ledger');
  // Slice to the next subscription so we inspect only this handler.
  const nextSub = rendererSrc.indexOf("\n    onBus('", handlerStart + 1);
  const handler = rendererSrc.slice(handlerStart, nextSub > handlerStart ? nextSub : undefined);
  assert(handler.includes('gate.refuse'),
    'the camera:shake handler must record the refused cause in the OVH-06a gate');
  assert(!handler.includes('addTrauma'),
    'CX-019 forbids camera shake; the handler must not add trauma');
});

check('the routing helper still describes the audience contract for any future shake', () => {
  // Kept behaviorally, not as handler source text. Even with shake off today, the pure helper must
  // remain honest for any future consumer: no position reaches the camera whole, a positioned world
  // event needs hero admission, and distance attenuates it.
  assert.equal(cameraShakeAmountForPlayer({ amount: 0.3 }, null), 0.3,
    'an un-positioned cue reaches the camera whole');
  assert.equal(cameraShakeAmountForPlayer({ amount: 0.3 }, undefined), 0.3,
    'an un-positioned cue stays whole with no player position to measure against');
  assert.equal(cameraShakeAmountForPlayer({ amount: 0.16, position: { x: 0, z: 0 } }, { x: 0, z: 0 }), 0,
    'a positioned world event without hero admission spends none of the shake budget');
  assert.equal(cameraShakeAmountForPlayer({ amount: 0.5, position: { x: 60, z: 0 }, audience: 'hero' }, { x: 0, z: 0 }), 0.5,
    'a hero beat inside the full-strength radius is unattenuated');
  const far = cameraShakeAmountForPlayer({ amount: 0.16, position: { x: 920, z: 0 }, audience: 'hero' }, { x: 0, z: 0 });
  assert(far < 0.01, `a hero beat ~920 WU out must stay a rounding error (got ${far.toFixed(4)})`);
});

// ---- 3. no emitter can move the camera --------------------------------------------------------
// CX-019 makes the consumer refusal above the whole contract. A positioned payload cannot spend a
// budget that does not exist, so emitters may keep or drop their position tags without changing
// what a player sees. Do not add per-file position pins here again unless shake is deliberately
// re-enabled with a new owner ruling.

if (failures.length) {
  console.error(`\nFAIL check:camera-shake-scope — ${failures.length} failing group(s)`);
  process.exit(1);
}
console.log('\nPASS check:camera-shake-scope');
