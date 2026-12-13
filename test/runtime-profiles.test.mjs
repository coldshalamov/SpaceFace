import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getRuntimeProfile, RUNTIME_PROFILES } from '../src/runtime/runtimeProfiles.js';
import { resolveRuntimeManifest } from '../src/runtime/resolveRuntimeManifest.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { fingerprintPayload } from '../src/runtime/runtimeFingerprint.js';
import { createSimulation } from '../src/core/sim.js';

test('production has one profile across Node and presentation hosts', () => {
  const node = resolveRuntimeManifest({ nodeSafeOnly: true });
  const browser = resolveRuntimeManifest({ nodeSafeOnly: false });
  assert.equal(node.profileHash, browser.profileHash);
  assert.equal(node.systemSet, 'production');
  assert.deepEqual(Object.keys(RUNTIME_PROFILES), ['production']);
  assert.throws(() => getRuntimeProfile('unknown'), /Unknown runtime profile/);
});

test('legacy47a binds production metadata to a running simulation', () => {
  const production = resolveRuntimeManifest();
  const retired = resolveRuntimeManifest({ profileId: 'legacy47a' });
  assert.equal(retired.manifestHash, production.manifestHash);
  let observed;
  const runtime = createAuthoritativeRuntime({
    profileId: 'legacy47a',
    systems: [{ name: 'probe', update(_dt, state) { observed = state.runtime; } }],
  });
  try {
    runtime.step(1 / 60);
    assert.equal(observed.profileId, 'production');
    assert.equal(observed.profileHash, production.profileHash);
    assert.ok(Object.isFrozen(observed));
    assert.ok(Object.isFrozen(runtime.config));
    assert.equal('features' in observed, false);
    assert.equal('features' in runtime.config, false);
  } finally {
    runtime.dispose();
  }
});

test('createAuthoritativeRuntime steps systems in authoritativeUpdateOrder, not init order', () => {
  // Init order starts with voiceArbiter before input; update order starts with input.
  // Capture the sequence of update() calls and compare to the resolved update-order IDs.
  const stepOrder = [];
  const makeSys = (name) => ({
    name,
    init() {},
    update() { stepOrder.push(name); },
  });

  // Use a mini explicit list first? No — need materialised production update order.
  // Build a lookup of stub systems for a small slice that still differs init vs update.
  // Simpler: materialize full node-safe production via createAuthoritativeRuntime with systemLookup.
  // That's heavy. Instead resolve IDs and pass stubs for every update-order id, plus a decoy
  // that only appears in init order (would step first under the old bug).

  const resolved = resolveRuntimeManifest({ profileId: 'production', nodeSafeOnly: true });
  const updateIds = [...resolved.authoritativeUpdateOrderIds];
  const initIds = [...resolved.authoritativeSystemIds].filter((id) => id !== 'core');

  // Build stubs; slot IDs materialize to named stubs. Core is in the init list but
  // createSimulation always prepends its own core definition — provide a placeholder for resolve.
  const lookup = new Map();
  lookup.set('core', makeSys('core'));
  for (const id of new Set([...initIds, ...updateIds])) {
    if (id === 'aiSlot' || id === 'flightSlot' || id === 'core') continue;
    lookup.set(id, makeSys(id));
  }
  const aiStub = makeSys('ai');
  const flightStub = makeSys('flight');
  lookup.set('aiSlot', aiStub);
  lookup.set('flightSlot', flightStub);
  lookup.set('ai', aiStub);
  lookup.set('flight', flightStub);

  const runtime = createAuthoritativeRuntime({
    profileId: 'production',
    seed: 99,
    systemLookup: lookup,
    slots: {
      aiSlot: aiStub,
      flightSlot: flightStub,
      aiBackend: 'legacy',
    },
    nodeSafeOnly: true,
  });

  stepOrder.length = 0;
  runtime.step(1 / 60);

  // Map stepped system names back to manifest slot IDs for comparison.
  const steppedAsIds = stepOrder.map((n) => {
    if (n === 'ai' || n === 'tacticalAI') return 'aiSlot';
    if (n === 'flight') return 'flightSlot';
    return n;
  });

  assert.deepEqual(
    steppedAsIds,
    updateIds,
    'runtime must step exactly authoritativeUpdateOrder (not init/registration order)',
  );
  // Guard against the old bug: init order starts with voiceArbiter, update with input.
  assert.equal(updateIds[0], 'input');
  assert.notEqual(initIds[0], 'input');
  assert.equal(steppedAsIds[0], 'input', 'first stepped system must be input (update order)');
  assert.ok(!stepOrder.includes('core'), 'core is not an update-order system');

  runtime.dispose();
});

test('manifestHash includes selected flight/AI backends (different backends → different hash)', () => {
  const base = {
    profileId: 'production',
    nodeSafeOnly: true,
  };
  const v3 = resolveRuntimeManifest({
    ...base,
    slots: {
      aiSlot: { name: 'tacticalAI' },
      flightSlot: { name: 'flight' },
      aiBackend: 'sg06-tactical',
    },
  });
  const legacyAi = resolveRuntimeManifest({
    ...base,
    slots: {
      aiSlot: { name: 'ai' },
      flightSlot: { name: 'flight' },
      aiBackend: 'legacy',
    },
  });

  assert.notEqual(v3.manifestHash, legacyAi.manifestHash,
    'AI backend alone must change manifestHash');
  // Same backends → same hash
  const v3Again = resolveRuntimeManifest({
    ...base,
    slots: {
      aiSlot: { name: 'tacticalAI' },
      flightSlot: { name: 'flight' },
      aiBackend: 'sg06-tactical',
    },
  });
  assert.equal(v3.manifestHash, v3Again.manifestHash);
});

test('a supplied system lookup fingerprints the actual AI and flight slot when slots are omitted', () => {
  const production = resolveRuntimeManifest({ profileId: 'production', nodeSafeOnly: true });
  const lookupFor = (aiSlot, flightSlot) => {
    const lookup = new Map(production.authoritativeSystemIds.map((id) => [id, { name: id }]));
    lookup.set('aiSlot', aiSlot);
    lookup.set('flightSlot', flightSlot);
    return lookup;
  };
  const tacticalV3 = resolveRuntimeManifest({
    profileId: 'production',
    nodeSafeOnly: true,
    systemLookup: lookupFor({ name: 'tacticalAI' }, { name: 'flight', _stepCraft() {} }),
  });
  const legacy = resolveRuntimeManifest({
    profileId: 'production',
    nodeSafeOnly: true,
    systemLookup: lookupFor({ name: 'ai' }, { name: 'flight', applyPlayerIntent() {} }),
  });

  assert.deepEqual(tacticalV3.selectedSlots, {
    aiSlot: 'tacticalAI', flightSlot: 'flight', aiBackend: 'sg06-tactical',
  });
  assert.deepEqual(legacy.selectedSlots, {
    aiSlot: 'ai', flightSlot: 'flight', aiBackend: 'legacy',
  });
  assert.notEqual(tacticalV3.manifestHash, legacy.manifestHash,
    'materialized backends must not share a hash when the caller supplies no separate slot metadata');
});

test('authoritative runtime does not expose raw sim.step', () => {
  const runtime = createAuthoritativeRuntime({
    profileId: 'production',
    seed: 7,
    systems: [{ name: 'probe', update() {} }],
  });

  // No path to unwrapped sim.step / sim.runTicks on the returned object.
  assert.equal(runtime.sim, undefined, 'raw sim must not be exposed');
  assert.equal(typeof runtime.sim?.step, 'undefined');
  assert.equal(typeof runtime.sim?.runTicks, 'undefined');
  // Wrapped entry points remain the only stepping API.
  assert.equal(typeof runtime.step, 'function');
  assert.equal(typeof runtime.runTicks, 'function');
  assert.ok(runtime.state, 'state remains exposed');
  assert.ok(runtime.bus, 'bus remains exposed');

  // Own keys must not surface a raw sim host.
  assert.ok(!Object.prototype.hasOwnProperty.call(runtime, 'sim'));
  assert.ok(!('sim' in runtime));

  runtime.dispose();
});

test('explicit empty updateOrder steps zero systems; omitted steps all init systems', () => {
  let updates = 0;
  const sysA = { name: 'sysA', update() { updates += 1; } };
  const sysB = { name: 'sysB', update() { updates += 1; } };

  // Explicit []: init systems for handlers, but step nothing.
  const zeroStep = createSimulation({
    seed: 3,
    systems: [sysA, sysB],
    updateOrder: [],
  });
  updates = 0;
  zeroStep.step(1 / 60);
  assert.equal(updates, 0, 'updateOrder: [] must invoke zero system updates');

  // Omitted updateOrder: default to all non-core init systems.
  const allStep = createSimulation({
    seed: 4,
    systems: [sysA, sysB],
  });
  updates = 0;
  allStep.step(1 / 60);
  assert.equal(updates, 2, 'omitted updateOrder must step every registered non-core system');
});

test('profile resolution is immutable after init', () => {
  const resolved = resolveRuntimeManifest({ profileId: 'production' });
  assert.ok(Object.isFrozen(resolved));
  assert.ok(Object.isFrozen(resolved.authoritativeSystemIds));

  assert.throws(() => {
    // @ts-expect-error intentional mutation
    resolved.profileId = 'mutated';
  });

  const profile = getRuntimeProfile('production');
  assert.ok(Object.isFrozen(profile));
  assert.ok(Object.isFrozen(RUNTIME_PROFILES));
});

test('profile fingerprints are stable across repeated resolves', () => {
  const a = resolveRuntimeManifest({ profileId: 'production' });
  const b = resolveRuntimeManifest({ profileId: 'production' });
  assert.equal(a.profileHash, b.profileHash);
  assert.equal(a.manifestHash, b.manifestHash);
  assert.match(a.profileHash, /^[a-f0-9]{64}$/);
  assert.match(a.manifestHash, /^[a-f0-9]{64}$/);

  const again = fingerprintPayload({
    schema: 'spaceface.runtimeProfile.v1',
    profileId: 'production',
    systemSet: 'production',
  });
  assert.equal(again, a.profileHash);
});
