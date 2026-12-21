import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createCombatCatalog, ensureCombatant, ensureCombatState, entityWeaponBlocked } from '../src/combat/runtime.js';
import {
  actionBlockedByCombatant,
  applyPendingSubsystemTransitions,
  recomputeCombatantModifiers,
  scheduleSubsystemTransition,
} from '../src/combat/subsystems.js';
import { createStatusService } from '../src/combat/statuses.js';

function bootShip() {
  const catalog = createCombatCatalog();
  const state = { tick: 4, combat: {} };
  ensureCombatState(state);
  const entity = {
    id: 7, type: 'ship', alive: true, team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    hull: 100, hullMax: 100,
  };
  const runtime = ensureCombatant(state, entity, catalog);
  const bus = createBus();
  const disabled = [];
  const enabled = [];
  bus.on('combat:subsystemDisabled', (p) => disabled.push(p));
  bus.on('combat:subsystemEnabled', (p) => enabled.push(p));
  const context = { state, catalog, bus, attachments: null };
  return { state, entity, runtime, context, disabled, enabled, bus };
}

function subsystemTrace(state, kind) {
  return ((state.combat.trace && state.combat.trace.events) || []).filter((event) => event.kind === kind);
}

// The fixed-point search and the effectiveDisabled loop both resolve a row def
// through catalog.subsystems.get. A healthy recompute therefore costs exactly
// one lookup per subsystem (the effective loop) when the search is skipped,
// and strictly more whenever the search runs.
function countSubsystemDefLookups(catalog, fn) {
  const map = catalog.subsystems;
  const original = map.get.bind(map);
  let calls = 0;
  map.get = (id) => { calls += 1; return original(id); };
  try {
    fn();
  } finally {
    delete map.get;
  }
  return calls;
}

function breakSpy() {
  const calls = [];
  return {
    calls,
    attachments: {
      breakOwnedBy(ownerId, reason) { calls.push([ownerId, reason]); },
    },
  };
}

test('destroying power disables dependent drive and weapons', () => {
  const { entity, runtime, context, disabled, bus } = bootShip();
  try {
    assert.equal(runtime.capabilities.drive, true);
    assert.equal(runtime.capabilities.weapon, true);
    assert.equal(entityWeaponBlocked(context.state, entity), false);
    scheduleSubsystemTransition(runtime.subsystems.subsystem_power, context.state.tick, true, 'core_hit', 1, runtime);
    const changed = applyPendingSubsystemTransitions(context, entity, runtime);
    assert.equal(changed, true);
    assert.equal(runtime.subsystems.subsystem_power.destroyed, true);
    assert.equal(runtime.subsystems.subsystem_drive.effectiveDisabled, true);
    assert.equal(runtime.subsystems.subsystem_weapon.effectiveDisabled, true);
    assert.equal(runtime.capabilities.drive, false);
    assert.equal(runtime.capabilities.weapon, false);
    assert.equal(entityWeaponBlocked(context.state, entity), true);
    assert.ok(disabled.some((p) => p.subsystemId === 'subsystem_power'));
    assert.ok(disabled.some((p) => p.subsystemId === 'subsystem_drive' && p.dependencyDisabled === true));
  } finally {
    bus.clear();
  }
});

test('a lone weapon kill does not take the drive offline', () => {
  const { entity, runtime, context, bus } = bootShip();
  try {
    assert.equal(entityWeaponBlocked(context.state, entity), false);
    scheduleSubsystemTransition(runtime.subsystems.subsystem_weapon, context.state.tick, true, 'gun_hit', 1, runtime);
    applyPendingSubsystemTransitions(context, entity, runtime);
    assert.equal(runtime.subsystems.subsystem_weapon.destroyed, true);
    assert.equal(runtime.capabilities.weapon, false);
    assert.equal(entityWeaponBlocked(context.state, entity), true);
    assert.equal(runtime.capabilities.drive, true);
    assert.equal(runtime.subsystems.subsystem_drive.effectiveDisabled, false);
  } finally {
    bus.clear();
  }
});

test('sensor destruction blocks weapon bursts through derived runtime capabilities', () => {
  const { entity, runtime, context, bus } = bootShip();
  try {
    assert.equal(entityWeaponBlocked(context.state, entity), false);
    scheduleSubsystemTransition(runtime.subsystems.subsystem_sensor, context.state.tick, true, 'sensor_hit', 1, runtime);
    applyPendingSubsystemTransitions(context, entity, runtime);
    assert.equal(runtime.subsystems.subsystem_sensor.destroyed, true);
    assert.equal(runtime.capabilities.sensor, false);
    assert.equal(runtime.capabilities.weapon, true);
    assert.equal(entityWeaponBlocked(context.state, entity), true);
  } finally {
    bus.clear();
  }
});

test('restored runtime without the pending count still applies transitions', () => {
  const { entity, runtime, context, bus } = bootShip();
  try {
    scheduleSubsystemTransition(runtime.subsystems.subsystem_power, context.state.tick, true, 'core_hit', 1, runtime);
    // A save written before the count field existed restores the runtime verbatim —
    // the pending transition is present but the count is absent.
    const restored = JSON.parse(JSON.stringify(runtime));
    delete restored.pendingSubsystemTransitionCount;
    const changed = applyPendingSubsystemTransitions(context, entity, restored);
    assert.equal(changed, true);
    assert.equal(restored.subsystems.subsystem_power.destroyed, true);
    assert.equal(restored.pendingSubsystemTransitionCount, 0);
    assert.equal(restored.capabilities.drive, false);
  } finally {
    bus.clear();
  }
});

test('missing runtime does not block weapons or mutate combat tables', () => {
  const { state, entity } = bootShip();
  const before = JSON.stringify(state.combat.entities);
  delete state.combat.entities[String(entity.id)];
  assert.equal(entityWeaponBlocked(state, entity), false);
  assert.equal(JSON.stringify(state.combat.entities), '{}');
  state.combat.entities[String(entity.id)] = JSON.parse(before)[String(entity.id)];
});

test('PH08 healthy recompute skips dependency search but still derives status effects and revision', () => {
  const { state, entity, runtime, context, disabled, enabled, bus } = bootShip();
  try {
    const statuses = createStatusService({ state, catalog: context.catalog, bus });
    assert.equal(statuses.schedule(entity, runtime, { id: 'status_overheated', stacks: 1 }, { attackerId: 1 }).ok, true);
    state.tick += 1;
    assert.equal(statuses.advance(entity, runtime, () => ({ ok: true })), true);
    assert.ok(runtime.statuses.status_overheated, 'status became live through the status owner');

    const revisionBefore = runtime.revision;
    const lookups = countSubsystemDefLookups(context.catalog, () => {
      recomputeCombatantModifiers(context, entity, runtime, null);
    });
    assert.equal(lookups, Object.keys(runtime.subsystems).length,
      'empty destroyed set: only the effectiveDisabled loop resolves defs, no fixed-point pass');
    assert.equal(runtime.revision, revisionBefore + 1);
    for (const subsystem of Object.values(runtime.subsystems)) {
      assert.equal(subsystem.destroyed, false);
      assert.equal(subsystem.effectiveDisabled, false);
    }
    assert.equal(runtime.capabilities.drive, true);
    assert.equal(runtime.capabilities.weapon, true);
    assert.equal(runtime.capabilities.sensor, true);
    assert.deepEqual(runtime.multipliers, { movement: 1, capRegen: 1, heatDissipation: 0.35 });
    assert.deepEqual(runtime.blockedActionTags, ['burst', 'weapon']);
    assert.equal(
      actionBlockedByCombatant(runtime, { requiresCapabilities: [], tags: ['weapon'] }),
      'tag:weapon:status_overheated');
    assert.deepEqual(disabled, []);
    assert.deepEqual(enabled, []);
    assert.equal(subsystemTrace(state, 'subsystem.disabled').length, 0);
    assert.equal(subsystemTrace(state, 'subsystem.enabled').length, 0);
  } finally {
    bus.clear();
  }
});

test('PH08 power loss disables dependents in sorted order and repairing the final root re-enables them in order', () => {
  const { state, entity, runtime, context, disabled, enabled, bus } = bootShip();
  try {
    const spy = breakSpy();
    context.attachments = spy.attachments;
    const sortedIds = Object.keys(runtime.subsystems).sort();
    const revisionBefore = runtime.revision;

    scheduleSubsystemTransition(runtime.subsystems.subsystem_power, state.tick, true, 'core_hit', 9, runtime);
    assert.equal(applyPendingSubsystemTransitions(context, entity, runtime), true);
    assert.equal(runtime.revision, revisionBefore + 1);
    assert.deepEqual(disabled.map((p) => p.subsystemId), sortedIds);
    assert.deepEqual(disabled.map((p) => p.dependencyDisabled),
      sortedIds.map((id) => id !== 'subsystem_power'));
    assert.ok(disabled.every((p) => p.attackerId === 9), 'destroy attribution reaches every newly disabled id');
    assert.deepEqual(subsystemTrace(state, 'subsystem.disabled').map((e) => e.subsystemId), sortedIds);
    assert.deepEqual(subsystemTrace(state, 'subsystem.disabled').map((e) => e.dependencyDisabled),
      sortedIds.map((id) => id !== 'subsystem_power'));
    assert.ok(sortedIds.every((id) => runtime.subsystems[id].effectiveDisabled));
    assert.equal(runtime.capabilities.drive, false);
    assert.equal(runtime.capabilities.weapon, false);
    assert.equal(runtime.capabilities.sensor, false);
    assert.equal(runtime.capabilities.tether, false);
    assert.equal(runtime.capabilities.power, false);
    assert.deepEqual(runtime.multipliers, { movement: 0, capRegen: 0.2, heatDissipation: 1 });
    assert.deepEqual(runtime.blockedActionTags,
      ['attach', 'burst', 'dash', 'lock', 'reel', 'sensor', 'sling', 'weapon']);
    assert.equal(
      actionBlockedByCombatant(runtime, { requiresCapabilities: [], tags: ['weapon'] }),
      'tag:weapon:subsystem_weapon');
    assert.equal(
      actionBlockedByCombatant(runtime, { requiresCapabilities: [], tags: ['dash'] }),
      'tag:dash:subsystem_drive');
    assert.deepEqual(spy.calls, [[entity.id, 'subsystem_disabled']],
      'only the tether spool breaks owned attachments');

    disabled.length = 0;
    enabled.length = 0;
    spy.calls.length = 0;
    const repairRevision = runtime.revision;
    scheduleSubsystemTransition(runtime.subsystems.subsystem_power, state.tick, false, 'field_repair', null, runtime);
    const lookups = countSubsystemDefLookups(context.catalog, () => {
      assert.equal(applyPendingSubsystemTransitions(context, entity, runtime), true);
    });
    assert.equal(lookups, sortedIds.length,
      'post-repair destroyed set is empty, so the dependency search is skipped again');
    assert.equal(runtime.revision, repairRevision + 1,
      'downstream derivation still runs when the last destroyed part is repaired');
    assert.deepEqual(enabled.map((p) => p.subsystemId), sortedIds);
    assert.ok(enabled.every((p) => p.dependencyDisabled === false && p.attackerId === null));
    assert.deepEqual(disabled, []);
    assert.deepEqual(spy.calls, []);
    assert.deepEqual(subsystemTrace(state, 'subsystem.enabled').map((e) => e.subsystemId), sortedIds);
    assert.ok(sortedIds.every((id) => !runtime.subsystems[id].effectiveDisabled));
    assert.equal(runtime.subsystems.subsystem_power.destroyed, false);
    assert.equal(runtime.capabilities.drive, true);
    assert.equal(runtime.capabilities.weapon, true);
    assert.deepEqual(runtime.multipliers, { movement: 1, capRegen: 1, heatDissipation: 1 });
    assert.deepEqual(runtime.blockedActionTags, []);
    assert.equal(actionBlockedByCombatant(runtime, { requiresCapabilities: [], tags: ['weapon'] }), null);
  } finally {
    bus.clear();
  }
});

test('PH08 independent weapon loss still runs the dependency search and leaves the rest live', () => {
  const { state, entity, runtime, context, disabled, enabled, bus } = bootShip();
  try {
    const spy = breakSpy();
    context.attachments = spy.attachments;
    const revisionBefore = runtime.revision;
    scheduleSubsystemTransition(runtime.subsystems.subsystem_weapon, state.tick, true, 'gun_hit', 3, runtime);
    const lookups = countSubsystemDefLookups(context.catalog, () => {
      assert.equal(applyPendingSubsystemTransitions(context, entity, runtime), true);
    });
    assert.ok(lookups > Object.keys(runtime.subsystems).length,
      'non-empty destroyed set keeps the fixed-point search');
    assert.equal(runtime.revision, revisionBefore + 1);
    assert.deepEqual(disabled.map((p) => p.subsystemId), ['subsystem_weapon']);
    assert.equal(disabled[0].dependencyDisabled, false);
    assert.equal(disabled[0].attackerId, 3);
    assert.deepEqual(enabled, []);
    assert.deepEqual(spy.calls, []);
    for (const id of Object.keys(runtime.subsystems)) {
      assert.equal(runtime.subsystems[id].effectiveDisabled, id === 'subsystem_weapon', id);
    }
    assert.equal(runtime.capabilities.drive, true);
    assert.equal(runtime.capabilities.weapon, false);
    assert.deepEqual(runtime.multipliers, { movement: 1, capRegen: 1, heatDissipation: 1 });
    assert.deepEqual(runtime.blockedActionTags, ['burst', 'weapon']);
    assert.equal(
      actionBlockedByCombatant(runtime, { requiresCapabilities: ['weapon'], tags: [] }),
      'capability:weapon');
    assert.equal(
      actionBlockedByCombatant(runtime, { requiresCapabilities: [], tags: ['weapon'] }),
      'tag:weapon:subsystem_weapon');
  } finally {
    bus.clear();
  }
});

test('PH08 transitive chain through a per-mount turret def resolves beyond one pass', () => {
  const catalog = createCombatCatalog();
  const state = { tick: 4, combat: {} };
  ensureCombatState(state);
  const entity = {
    id: 11, type: 'ship', alive: true, team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    hull: 100, hullMax: 100,
    data: {
      subsystems: { turretHp: 30 },
      weapons: [{ subsystemId: 'subsystem_turret_0' }],
    },
  };
  const runtime = ensureCombatant(state, entity, catalog);
  assert.ok(runtime.subsystems.subsystem_turret_0, 'turret mount registered as a subsystem row');
  const bus = createBus();
  const disabled = [];
  bus.on('combat:subsystemDisabled', (p) => disabled.push(p));
  const context = { state, catalog, bus, attachments: null };
  try {
    scheduleSubsystemTransition(runtime.subsystems.subsystem_power, state.tick, true, 'core_hit', 5, runtime);
    assert.equal(applyPendingSubsystemTransitions(context, entity, runtime), true);
    assert.equal(runtime.subsystems.subsystem_weapon.effectiveDisabled, true);
    assert.equal(runtime.subsystems.subsystem_turret_0.effectiveDisabled, true,
      'mount depends on the weapon row, which depends on power: two transitive passes');
    const turretReceipt = disabled.find((p) => p.subsystemId === 'subsystem_turret_0');
    assert.ok(turretReceipt);
    assert.equal(turretReceipt.dependencyDisabled, true);
    assert.equal(turretReceipt.attackerId, 5);
    assert.deepEqual(disabled.map((p) => p.subsystemId), Object.keys(runtime.subsystems).sort());
  } finally {
    bus.clear();
  }
});

test('PH08 emitTransitions=false updates derived state silently in both directions', () => {
  const { state, entity, runtime, context, disabled, enabled, bus } = bootShip();
  try {
    const spy = breakSpy();
    context.attachments = spy.attachments;

    // Destroyed flags are the recompute input contract (applyPending flips them
    // and recomputes atomically, so the silent producer exercised here is
    // recompute itself, as on kernel restore and cleared-status paths).
    runtime.subsystems.subsystem_power.destroyed = true;
    let revisionBefore = runtime.revision;
    recomputeCombatantModifiers(context, entity, runtime, spy.attachments, false);
    assert.equal(runtime.revision, revisionBefore + 1);
    assert.ok(Object.values(runtime.subsystems).every((s) => s.effectiveDisabled));
    assert.equal(runtime.capabilities.drive, false);
    assert.equal(runtime.capabilities.weapon, false);
    assert.deepEqual(runtime.multipliers, { movement: 0, capRegen: 0.2, heatDissipation: 1 });
    assert.deepEqual(runtime.blockedActionTags,
      ['attach', 'burst', 'dash', 'lock', 'reel', 'sensor', 'sling', 'weapon']);
    assert.equal(
      actionBlockedByCombatant(runtime, { requiresCapabilities: [], tags: ['weapon'] }),
      'tag:weapon:subsystem_weapon');
    assert.deepEqual(disabled, []);
    assert.deepEqual(enabled, []);
    assert.deepEqual(spy.calls, [], 'attachment breaks stay gated behind emitting transitions');
    assert.equal(subsystemTrace(state, 'subsystem.disabled').length, 0);

    runtime.subsystems.subsystem_power.destroyed = false;
    revisionBefore = runtime.revision;
    recomputeCombatantModifiers(context, entity, runtime, spy.attachments, false);
    assert.equal(runtime.revision, revisionBefore + 1);
    assert.ok(Object.values(runtime.subsystems).every((s) => !s.effectiveDisabled));
    assert.equal(runtime.capabilities.drive, true);
    assert.equal(runtime.capabilities.weapon, true);
    assert.deepEqual(runtime.multipliers, { movement: 1, capRegen: 1, heatDissipation: 1 });
    assert.deepEqual(runtime.blockedActionTags, []);
    assert.deepEqual(disabled, []);
    assert.deepEqual(enabled, []);
    assert.deepEqual(spy.calls, []);
    assert.equal(subsystemTrace(state, 'subsystem.enabled').length, 0);

    // The applyPending dirty-status caller is the other silent producer.
    const statuses = createStatusService({ state, catalog: context.catalog, bus });
    assert.equal(statuses.schedule(entity, runtime, { id: 'status_scrambled', stacks: 1 }, { attackerId: 2 }).ok, true);
    state.tick += 1;
    assert.equal(statuses.advance(entity, runtime, () => ({ ok: true })), true);
    recomputeCombatantModifiers(context, entity, runtime, null);
    assert.equal(runtime.capabilities.sensor, false);
    disabled.length = 0;
    enabled.length = 0;
    spy.calls.length = 0;
    assert.equal(statuses.clear(entity, runtime, 'status_scrambled', 'test'), true);
    assert.equal(runtime.statusModifiersDirty, true);
    revisionBefore = runtime.revision;
    assert.equal(applyPendingSubsystemTransitions(context, entity, runtime), false);
    assert.equal(runtime.revision, revisionBefore + 1);
    assert.equal(runtime.capabilities.sensor, true);
    assert.deepEqual(runtime.blockedActionTags, []);
    assert.deepEqual(disabled, []);
    assert.deepEqual(enabled, []);
    assert.deepEqual(spy.calls, []);
  } finally {
    bus.clear();
  }
});

test('PH08 emitting recompute snapshots history before any listener runs', () => {
  const { state, entity, runtime, context, disabled, bus } = bootShip();
  try {
    let mutated = false;
    bus.on('combat:subsystemDisabled', (payload) => {
      if (!mutated && payload.subsystemId === 'subsystem_drive') {
        mutated = true;
        // A listener rewriting a later row must not rewrite the history that
        // row is compared against when its turn comes.
        runtime.subsystems.subsystem_weapon.effectiveDisabled = true;
      }
    });
    scheduleSubsystemTransition(runtime.subsystems.subsystem_power, state.tick, true, 'core_hit', 7, runtime);
    assert.equal(applyPendingSubsystemTransitions(context, entity, runtime), true);
    assert.equal(mutated, true);
    assert.deepEqual(disabled.map((p) => p.subsystemId), Object.keys(runtime.subsystems).sort());
    assert.ok(disabled.some((p) => p.subsystemId === 'subsystem_weapon'));
  } finally {
    bus.clear();
  }
});
