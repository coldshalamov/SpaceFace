// Camera-shake check for the `camera:shake` seam, under the CX-019 zero-shake law.
//
// HISTORY. This probe used to pin an audience contract: a `camera:shake` payload without a position
// was player-scoped, a positioned payload was a world event, and only an admitted hero beat could
// spend the player's shake budget (attenuated by distance). That contract existed to stop a ship
// dying 920 WU away from kicking the player's camera at full force.
//
// CX-019 (Director's review, 2026-12-02) makes zero camera shake a hard law: trauma is recorded for
// the OVH-06a gate ledger but never moves the picture. R10 then deleted the shake helper itself, so
// the audience contract and its distance curve are gone with the consumer they served. What still
// has to be true: the renderer's `camera:shake` handler routes the cause to the gate and never adds
// trauma.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const failures = [];
function check(name, fn) {
  try { fn(); console.log(`ok   ${name}`); } catch (err) { failures.push(name); console.error(`FAIL ${name}\n     ${err.message}`); }
}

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

if (failures.length) {
  console.error(`\nFAIL check:camera-shake-scope — ${failures.length} failing group(s)`);
  process.exit(1);
}
console.log('\nPASS check:camera-shake-scope');
