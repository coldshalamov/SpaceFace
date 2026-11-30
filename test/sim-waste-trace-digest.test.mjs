// SIM-WASTE-1: the combat trace keeps the gameplay ring, but the eager JSON-encode + FNV digest
// only runs when a golden/differential arm asks for it. `readCombatTrace` still returns a valid
// 8-hex digest over the retained ring for diagnostics and the sim read model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { appendCombatTrace, readCombatTrace } from '../src/combat/trace.js';
import { resetSimCoreFlags, setSimCoreFlags } from '../src/core/simCoreFlags.js';

function withFlags(flags, fn) {
  const previous = globalThis.__SF_SIM_CORE_FLAGS__;
  setSimCoreFlags({ ...(previous || {}), ...flags });
  try {
    return fn();
  } finally {
    if (previous === undefined) delete globalThis.__SF_SIM_CORE_FLAGS__;
    else globalThis.__SF_SIM_CORE_FLAGS__ = previous;
    resetSimCoreFlags();
  }
}

function appendThree(combat) {
  appendCombatTrace(combat, 4, 'damage.routed', { targetId: 2, amount: 12.5 });
  appendCombatTrace(combat, 5, 'action.started', { actionId: 'action_burst' });
  appendCombatTrace(combat, 6, 'physics.impulse', { targetId: 2, impulse: { x: 1.5, z: -2 } });
}

test('the lean path keeps every canonical event and no per-event digest', () => {
  withFlags({ combatTraceDigest: false }, () => {
    const combat = {};
    appendThree(combat);
    assert.equal(combat.trace.events.length, 3);
    assert.equal(combat.trace.nextSeq, 4);
    assert.equal(combat.trace.digest, '811c9dc5');
    for (const event of combat.trace.events) {
      assert.equal(event.digest, undefined);
      assert.equal(event.tick >= 4, true);
      assert.ok(Object.isExtensible(event), 'canonical records stay plain mutable event objects');
    }
    const read = readCombatTrace(combat);
    assert.match(read.digest, /^[0-9a-f]{8}$/);
    assert.equal(read.events.length, 3);
    assert.equal(read.events[0].kind, 'damage.routed');
    assert.equal(read.events[0].amount, 12.5);
  });
});

test('the on-demand ring digest is deterministic and changes with an event', () => {
  withFlags({ combatTraceDigest: false }, () => {
    const a = {};
    const b = {};
    appendThree(a);
    appendThree(b);
    assert.equal(readCombatTrace(a).digest, readCombatTrace(b).digest);
    appendCombatTrace(b, 7, 'action.completed', { actionId: 'action_burst' });
    assert.notEqual(readCombatTrace(a).digest, readCombatTrace(b).digest);
  });
});

test('the eager arm still produces the cumulative digest and event receipts', () => {
  withFlags({ combatTraceDigest: true }, () => {
    const combat = {};
    appendThree(combat);
    assert.match(combat.trace.digest, /^[0-9a-f]{8}$/);
    assert.notEqual(combat.trace.digest, '811c9dc5');
    assert.equal(combat.trace.events[2].digest, combat.trace.digest);
    assert.equal(readCombatTrace(combat).digest, combat.trace.digest);
  });
});
