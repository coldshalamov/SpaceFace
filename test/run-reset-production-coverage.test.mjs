// Check the scheduled reset pass as well as the independent lifecycle events.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resetFreshRunSystems } from '../src/core/runReset.js';
import { getNodeSystemFactoryTable } from '../src/runtime/nodeSystemFactoryTable.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { PRODUCTION_INIT_ORDER } from '../src/runtime/authoritativeSystemManifest.js';

const EVENT_OWNED = Object.freeze({
  survivalAnnounce: { event: 'run:started', method: '_reset', reason: 'Per-run announcement state resets on the accepted run start; boss-defeat deduplication intentionally remains session-scoped.' },
  survivalRun: { event: 'run:started', method: '_resetMachine', reason: 'The accepted run start owns phase-clock and launch setup.' },
  swarmArena: { event: 'run:ended', method: '_release', reason: 'The terminal receipt releases arena objects/capacity; wave one resets pressure before materialization.' },
  swarmSupply: { event: 'run:ended', method: '_reset', reason: 'The terminal receipt resets supply cadence and drop ownership.' },
  swarmDrops: { event: 'run:ended', method: '_reset', reason: 'The terminal receipt restores the guns, closes every timed effect and retires the Loose Cannon.' },
  swarmChain: { event: 'run:ended', method: '_reset', reason: 'The terminal receipt publishes the best chain, then clears it.' },
  swarmJuice: { event: 'run:started', method: '_reset', reason: 'The production arcade detector resets its run-local receipts and hit-stop lease on both accepted run start and terminal run end.' },
  swarmElites: { event: 'run:started', method: '_reset', reason: 'The elite affix stamper resets its per-run scan cursor, ordinals and chains on both accepted run start and terminal run end.' },
  aftermathWrecks: { event: 'game:newGame', method: 'newGame', reason: 'Existing post-state-reset lifecycle subscription owns its marker/identity stores.' },
  fields: { event: 'game:new', method: '_clearAll', reason: 'The public New Game request releases field instances before scene teardown.' },
  environmentalMachinery: { event: 'game:new', method: '_clear', reason: 'The public New Game request releases machinery/field ownership before scene teardown.' },
  encounterDirector: { event: 'game:new', method: 'newGame', reason: 'The existing public New Game subscription clears encounters and custody.' },
});

test('production swarmJuice resets through both retained run-boundary subscriptions', () => {
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 4242 });
  try {
    const owner = runtime.getSystem('swarmJuice');
    const subscriptions = owner._unsubs.slice();
    const original = owner._reset;
    let resets = 0;
    owner._reset = function (...args) {
      resets++;
      return original.apply(this, args);
    };
    for (const event of ['run:started', 'run:ended']) {
      owner._recent.push({ t: 1, cause: 'old-run' });
      owner._bestChain = 17;
      const before = resets;
      runtime.bus.emit(event, { seed: 4242 });
      runtime.bus.flush();
      assert.ok(resets > before, `swarmJuice did not receive ${event}`);
      assert.deepEqual(owner._recent, [], `${event} must clear old run receipts`);
      assert.equal(owner._bestChain, 0, `${event} must clear the prior chain high-water mark`);
      assert.deepEqual(owner._unsubs, subscriptions, `${event} must retain the existing subscriptions`);
    }
  } finally {
    runtime.dispose();
  }
});

test('New Game calls each scheduled production reset once, except the two separate boot steps', () => {
  const table = getNodeSystemFactoryTable();
  const called = [];
  // Feed the actual factory table through the same registry seam as the worker. Browser-only
  // adapters can also be checked here without initializing a DOM or mutating singleton owners.
  resetFreshRunSystems({ get(id) {
    const owner = table.get(id);
    if (typeof owner?.newGame === 'function') return { newGame() { called.push(id); } };
    return null;
  } });
  assert.equal(new Set(called).size, called.length, 'a factory alias must never reset an owner twice');
  for (const id of PRODUCTION_INIT_ORDER) {
    if (typeof table.get(id)?.newGame !== 'function') continue;
    assert.equal(called.includes(id), id !== 'ships' && id !== 'aftermathWrecks', id);
  }
  for (const id of [...Object.keys(EVENT_OWNED), 'ships']) {
    assert.equal(typeof table.get(id)?.newGame, 'function', id);
  }
});

test('run and game boundary events are actually wired on the retained production runtime', () => {
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 4242 });
  try {
    const seen = new Map();
    for (const [id, policy] of Object.entries(EVENT_OWNED)) {
      const owner = runtime.getSystem(id);
      assert.equal(typeof owner?.[policy.method], 'function', `${id}: ${policy.reason}`);
      const original = owner[policy.method];
      owner[policy.method] = function (...args) {
        seen.set(id, (seen.get(id) || 0) + 1);
        return original.apply(this, args);
      };
    }
    const announce = runtime.getSystem('survivalAnnounce');
    announce._bossDefeatedKeys.add('session-owned-boss-receipt');
    for (const event of new Set(Object.values(EVENT_OWNED).map(p => p.event))) {
      runtime.bus.emit(event, { seed: 4242 });
      runtime.bus.flush();
    }
    for (const [id, policy] of Object.entries(EVENT_OWNED)) {
      assert.ok(seen.get(id) > 0, `${id} did not receive ${policy.event}: ${policy.reason}`);
    }
    assert.ok(announce._bossDefeatedKeys.has('session-owned-boss-receipt'),
      'intentional session-scoped boss deduplication must not be reset with per-run announcements');
  } finally {
    runtime.dispose();
  }
});
