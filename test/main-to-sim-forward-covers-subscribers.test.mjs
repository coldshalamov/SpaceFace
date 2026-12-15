import assert from 'node:assert/strict';
import test from 'node:test';
import { computeForwardSet, rows, workerSubscriptions } from '../scripts/lib/eventSurfaceCensus.mjs';
import { MAIN_TO_SIM_BUS_EVENTS, KNOWN_UNFORWARDED_BUS_EVENTS } from '../src/core/mainToSimEventSurface.js';

test('page events with live worker listeners cross the lane except for reviewed receipts', t => {
  assert.ok(workerSubscriptions?.size, 'The production worker must initialize. Source fallback cannot prove coverage.');
  const { excluded, censusTypes, legacy, dynamic, all, knownUnforwarded } = computeForwardSet();
  // Join the emitter scan directly to the booted bus, independently of needsForward.
  const heard = rows.filter(r => r.mainEmitters.length && workerSubscriptions.has(r.type));
  const missing = [];
  const echoes = [];
  for (const { type, mainEmitters, simEmitters } of heard) {
    const source = `${type} from ${mainEmitters.join(', ')}`;
    if (excluded.has(type) && simEmitters.length) {
      if (MAIN_TO_SIM_BUS_EVENTS.has(type)) echoes.push(source);
    } else if (!MAIN_TO_SIM_BUS_EVENTS.has(type) || KNOWN_UNFORWARDED_BUS_EVENTS.has(type)) {
      missing.push(source);
    }
  }
  t.diagnostic(`Page events heard by the worker (${heard.length}): ${heard.map(r => r.type).join(', ')}`);
  assert.deepEqual(missing, [], 'Missing page → worker intents. Run node scripts/lib/eventSurfaceCensus.mjs --forward-set');
  assert.deepEqual(echoes, [], 'Worker receipts must not be forwarded back');
  assert.deepEqual(MAIN_TO_SIM_BUS_EVENTS, all, 'Forward exactly the current worker intent set');
  assert.deepEqual(KNOWN_UNFORWARDED_BUS_EVENTS, knownUnforwarded, 'Keep reviewed local events out of the bridge');

  // These reach bus.on through local wrappers. A hand-added exception would
  // mask a regression in either emitter detection or subscription discovery.
  for (const type of ['warrant:acceptPayment', 'ui:transferParkedCargo']) {
    assert.ok(censusTypes.has(type), `${type} must be discovered on both sides`);
    assert.ok(!legacy.has(type) && !dynamic.has(type), `${type} needs no manual forwarding entry`);
  }
});
