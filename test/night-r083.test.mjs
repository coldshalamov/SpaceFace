import assert from 'node:assert/strict';
import test from 'node:test';

import { createSG03ActionPort, toTacticalActionDef } from '../src/ai/sg03ActionPort.js';
import { ACTION_DEFS } from '../src/data/combatDefs.js';

// R083 pins. Sites: sg03ActionPort.js L64 tags sort, L71 targetKinds sort,
// L75 requiresCapabilities sort, L94 catalog sort, L123 capability lookup,
// L419 signature sorts. Each pin names the mutant it guards against.

const SORTED_IDS = [
  'action_attach', 'action_burst', 'action_cut', 'action_dash',
  'action_drop_bomb', 'action_reel', 'action_sling',
];

function customDef(overrides = {}) {
  return {
    id: 'custom_x', version: 2,
    tags: [], phases: { startupTicks: 1, activeTicks: 2, recoveryTicks: 3 },
    costs: { capacitor: 0, heat: 0 },
    target: { kind: 'entity', maxRange: 100 },
    requiresCapabilities: [],
    ...overrides,
  };
}

// Minimal state mirrors test/ai-sg03ActionPort.review.test.mjs (known-good
// kernel bootstrap). The combat runtime row is seeded AFTER port creation in
// the exact shape the producer writes (src/combat/subsystems.js):
// state.combat.entities[id] = { capabilities, blockedActionTags }.
function makePort() {
  const actor = {
    id: 42, type: 'ship', team: 1, alive: true,
    cap: 100, capMax: 100, pos: { x: 0, z: 0 }, data: {},
  };
  const state = {
    tick: 1,
    playerId: 1,
    player: { heat: 0 },
    entityList: [actor],
    entities: new Map([[actor.id, actor]]),
  };
  const port = createSG03ActionPort({ state, bus: null, helpers: {} });
  const seedRuntime = (capabilities, blockedActionTags) => {
    state.combat ??= {};
    state.combat.entities ??= {};
    state.combat.entities[String(actor.id)] = { capabilities, blockedActionTags };
  };
  return { port, state, actor, seedRuntime };
}

test('R083 L64/L71/L75: real defs convert to fully sorted frozen views', () => {
  // Mutants guarded: dropping any of the three sorts (output order changes,
  // e.g. burst requiresCapabilities ['weapon','sensor'] must flip to sorted),
  // and sorting in place (throws on frozen TACTICAL_PROFILE arrays).
  const expected = {
    action_dash: {
      tags: ['counter_tether_overload', 'dash', 'energy', 'evade', 'heat', 'movement', 'retreat'],
      targetKinds: [], requiresCapabilities: ['drive'],
    },
    action_attach: {
      tags: ['attach', 'energy', 'heat', 'steal', 'tether', 'tug'],
      targetKinds: ['objective', 'ship'], requiresCapabilities: ['tether'],
    },
    action_reel: {
      tags: ['energy', 'heat', 'reel', 'tether', 'tug'],
      targetKinds: ['tether'], requiresCapabilities: ['tether'],
    },
    action_sling: {
      tags: ['attack', 'energy', 'heat', 'movement', 'sling', 'tether'],
      targetKinds: ['tether'], requiresCapabilities: ['drive', 'tether'],
    },
    action_cut: {
      tags: ['counter_tether_cut', 'cut', 'tether'],
      targetKinds: ['tether'], requiresCapabilities: [],
    },
    action_burst: {
      tags: ['attack', 'burst', 'energy', 'heat', 'ranged', 'weapon'],
      targetKinds: ['objective', 'ship'], requiresCapabilities: ['sensor', 'weapon'],
    },
    action_drop_bomb: {
      tags: ['attack', 'deploy', 'energy', 'heat', 'weapon'],
      targetKinds: ['ship'], requiresCapabilities: [],
    },
  };
  for (const def of ACTION_DEFS) {
    const view = toTacticalActionDef(def);
    assert.deepEqual(
      {
        tags: [...view.tags],
        targetKinds: [...view.targetKinds],
        requiresCapabilities: [...view.metadata.requiresCapabilities],
      },
      expected[def.id],
      def.id,
    );
    assert.ok(Object.isFrozen(view), `${def.id} view frozen`);
    assert.ok(Object.isFrozen(view.tags), `${def.id} tags frozen`);
    assert.ok(Object.isFrozen(view.targetKinds), `${def.id} targetKinds frozen`);
    assert.ok(Object.isFrozen(view.metadata.requiresCapabilities), `${def.id} requires frozen`);
  }
});

test('R083 L75/L64: slice sorts never mutate caller arrays; duplicates dedupe', () => {
  // Mutant guarded: .sort() without .slice() reorders the caller's arrays.
  const requires = ['weapon', 'sensor'];
  const tags = ['tug', 'tug'];
  const view = toTacticalActionDef(customDef({
    id: 'action_attach', tags, requiresCapabilities: requires,
  }));
  assert.deepEqual([...view.metadata.requiresCapabilities], ['sensor', 'weapon']);
  assert.deepEqual(requires, ['weapon', 'sensor'], 'caller requiresCapabilities order retained');
  assert.deepEqual(tags, ['tug', 'tug'], 'caller tags order retained');
  // Set union (def tags + profile tags) dedupes: tug appears once, sorted.
  assert.deepEqual([...view.tags], ['steal', 'tug']);

  // Reverse-order input yields the identical view order as forward input.
  const forward = toTacticalActionDef(customDef({ requiresCapabilities: ['drive', 'tether'] }));
  const reversed = toTacticalActionDef(customDef({ requiresCapabilities: ['tether', 'drive'] }));
  assert.deepEqual(forward.metadata.requiresCapabilities, reversed.metadata.requiresCapabilities);
});

test('R083 L71: unknown ids infer target kinds, sorted; degenerate defs are safe', () => {
  // Mutant guarded: dropping the sort leaves infer order ['ship','objective'].
  const entity = toTacticalActionDef(customDef());
  assert.deepEqual([...entity.targetKinds], ['objective', 'ship']);
  const attachment = toTacticalActionDef(customDef({ target: { kind: 'attachment' } }));
  assert.deepEqual([...attachment.targetKinds], ['tether']);
  const point = toTacticalActionDef(customDef({ target: { kind: 'point' } }));
  assert.deepEqual([...point.targetKinds], ['waypoint']);
  const bare = toTacticalActionDef({ id: 'custom_bare' });
  assert.deepEqual([...bare.tags], []);
  assert.deepEqual([...bare.targetKinds], []);
  assert.equal(bare.minCommitTicks, 1);
  assert.equal(toTacticalActionDef(null), null);
  assert.equal(toTacticalActionDef({}), null);
  assert.equal(toTacticalActionDef({ id: 7 }), null);
});

test('R083 L94: list order is catalog-id sorted, not insertion order', () => {
  // Mutant guarded: removing the L94 sort returns ACTION_DEFS insertion
  // order (action_dash first) instead of ascending id order.
  const { port, seedRuntime } = makePort();
  seedRuntime({}, []);
  const list = port.list(42);
  assert.deepEqual(list.map((view) => view.id), SORTED_IDS);
  assert.ok(Object.isFrozen(list), 'list array frozen');
  assert.notDeepEqual(SORTED_IDS, ACTION_DEFS.map((def) => def.id),
    'fixture assumption: sorted order differs from insertion order');
});

test('R083 L123: capability lookup equivalence (empty, ties, all-ineligible)', () => {
  // Mutants guarded: inverting the ===false check, treating missing keys as
  // disabled, or any reversed-iteration rewrite that drops/duplicates rows.
  const { port, seedRuntime } = makePort();

  seedRuntime({}, []);
  assert.deepEqual(port.list(42).map((v) => v.id), SORTED_IDS, 'empty caps: all eligible');

  seedRuntime({ weapon: false }, []);
  assert.deepEqual(
    port.list(42).map((v) => v.id),
    SORTED_IDS.filter((id) => id !== 'action_burst'),
    'weapon:false excludes only action_burst',
  );

  // Tie: action_sling requires both drive and tether; both false still
  // excludes it exactly once and leaves the rest in sorted order.
  seedRuntime({ drive: false, tether: false }, []);
  assert.deepEqual(
    port.list(42).map((v) => v.id),
    ['action_burst', 'action_cut', 'action_drop_bomb'],
  );

  seedRuntime({ drive: false, tether: false, weapon: false, sensor: false }, []);
  assert.deepEqual(
    port.list(42).map((v) => v.id),
    ['action_cut', 'action_drop_bomb'],
    'all capabilities false: only requirement-free actions remain',
  );

  // Blocked tags exclude by def tag through the same loop.
  seedRuntime({}, ['weapon']);
  assert.deepEqual(
    port.list(42).map((v) => v.id),
    SORTED_IDS.filter((id) => id !== 'action_burst' && id !== 'action_drop_bomb'),
  );
});

test('R083 L419: signature canonicalizes key order (same list reference)', () => {
  // Mutants guarded: dropping either sort in actionListSignature makes the
  // signature insertion-order-sensitive, so the second call rebuilds a new
  // (equal-content) list instead of returning the cached frozen reference.
  const { port, state, seedRuntime } = makePort();

  seedRuntime({ weapon: false, sensor: false }, ['weapon', 'burst']);
  const first = port.list(42);

  state.tick += 1;
  seedRuntime({ sensor: false, weapon: false }, ['burst', 'weapon']);
  const second = port.list(42);
  assert.strictEqual(second, first, 'reversed caps/blocked order hits the same signature');
});

test('R083 L419: in-place capability mutation is seen on the next tick', () => {
  // Mutant guarded: an identity-only signature cache (tick dropped from the
  // key) returns the stale list after the producer mutates the live
  // capabilities object in place (src/combat/subsystems.js applyEffects).
  const { port, state, seedRuntime } = makePort();
  const capabilities = {};
  seedRuntime(capabilities, []);
  assert.ok(port.list(42).some((v) => v.id === 'action_burst'));

  capabilities.weapon = false;
  state.tick += 1;
  const after = port.list(42);
  assert.ok(!after.some((v) => v.id === 'action_burst'),
    'same-object mutation plus tick advance excludes action_burst');
});

test('R083: real catalog defs are not mutated by conversion or listing', () => {
  // Mutant guarded: in-place sorts anywhere on the conversion/listing path
  // reorder shared ACTION_DEFS arrays owned by the catalog.
  const before = ACTION_DEFS.map((def) => [
    def.id, [...(def.tags || [])], [...(def.requiresCapabilities || [])],
  ]);
  const { port, seedRuntime } = makePort();
  seedRuntime({}, []);
  port.list(42);
  for (const def of ACTION_DEFS) toTacticalActionDef(def);
  assert.deepEqual(
    ACTION_DEFS.map((def) => [def.id, [...(def.tags || [])], [...(def.requiresCapabilities || [])]]),
    before,
  );
});
