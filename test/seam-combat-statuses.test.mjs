import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createCombatCatalog, ensureCombatant, ensureCombatState, entityWeaponBlocked } from '../src/combat/runtime.js';
import { recomputeCombatantModifiers } from '../src/combat/subsystems.js';
import { createStatusService } from '../src/combat/statuses.js';

function bootTarget(catalog = createCombatCatalog()) {
  const state = { tick: 0, combat: {}, meta: { seed: 4242 } };
  ensureCombatState(state);
  const entity = {
    id: 2, type: 'ship', alive: true, team: 1,
    pos: { x: 10, z: 0 }, vel: { x: 0, z: 0 },
    hull: 80, hullMax: 80,
  };
  const runtime = ensureCombatant(state, entity, catalog);
  const bus = createBus();
  const applied = [];
  bus.on('combat:statusApplied', (p) => applied.push(p));
  const statuses = createStatusService({ state, catalog, bus });
  return { state, entity, runtime, statuses, applied, bus, catalog };
}

test('scheduling ionized status applies on the next tick and emits the combat receipt', () => {
  const { state, entity, runtime, statuses, applied, bus } = bootTarget();
  try {
    const scheduled = statuses.schedule(entity, runtime, { id: 'status_ionized', stacks: 2 }, { attackerId: 1 });
    assert.equal(scheduled.ok, true);
    assert.equal(runtime.pendingStatuses.length, 1);

    state.tick = 1;
    statuses.advance(entity, runtime, () => {});
    const active = runtime.statuses.status_ionized;
    assert.ok(active, 'pending status must become live');
    assert.equal(active.stacks, 2);
    assert.ok(active.expiresTick > state.tick);
    assert.equal(applied.length, 1);
    assert.equal(applied[0].statusId, 'status_ionized');
  } finally {
    bus.clear();
  }
});

test('an unknown status id is refused and an immune tag blocks application', () => {
  const { entity, runtime, statuses, bus, applied } = bootTarget();
  try {
    const unknown = statuses.schedule(entity, runtime, { id: 'status_does_not_exist' }, {});
    assert.equal(unknown.ok, false);
    assert.equal(unknown.reason, 'unknown_status');

    runtime.immunityTags = ['ion_immune'];
    const immune = statuses.schedule(entity, runtime, { id: 'status_ionized' }, { attackerId: 1 });
    assert.equal(immune.ok, false);
    assert.equal(immune.reason, 'immune');
    assert.equal(applied.length, 0, 'an immune refusal must not publish a status cue');
  } finally {
    bus.clear();
  }
});

test('seed 4242: a destroyed or newly immune body does not publish a rupture cue', () => {
  const { state, entity, runtime, statuses, bus, applied } = bootTarget();
  try {
    assert.equal(state.meta.seed, 4242);

    entity.alive = false;
    const dead = statuses.schedule(entity, runtime, { id: 'status_burning', stacks: 1, applyTick: 0 }, { attackerId: 4 });
    assert.equal(dead.ok, false);
    assert.equal(dead.reason, 'destroyed');
    entity.alive = true;
    entity.destroyed = true;
    const flagged = statuses.schedule(entity, runtime, { id: 'status_burning', stacks: 1, applyTick: 0 }, { attackerId: 4 });
    assert.equal(flagged.ok, false);
    assert.equal(flagged.reason, 'destroyed');
    assert.equal(runtime.pendingStatuses.length, 0);
    assert.equal(applied.length, 0);

    entity.alive = true;
    entity.destroyed = false;
    const queued = statuses.schedule(entity, runtime, { id: 'status_ionized', stacks: 1, applyTick: 0 }, { attackerId: 4 });
    assert.equal(queued.ok, true);
    runtime.immunityTags = ['ion_immune'];
    state.tick = 1;
    statuses.advance(entity, runtime, () => {
      throw new Error('a rejected status must not route a damage packet');
    });
    assert.equal(runtime.statuses.status_ionized, undefined);
    assert.equal(applied.length, 0, 'immunity gained before apply publishes no cue');

    runtime.immunityTags = [];
    entity.alive = false;
    const late = statuses.schedule(entity, runtime, { id: 'status_burning', stacks: 1, applyTick: state.tick }, { attackerId: 4 });
    assert.equal(late.ok, false);
    assert.equal(late.reason, 'destroyed');
    statuses.advance(entity, runtime, () => {
      throw new Error('a destroyed body must not route status damage');
    });
    assert.equal(applied.length, 0, 'a destroyed body publishes no rupture cue');

    entity.alive = true;
    const live = statuses.schedule(entity, runtime, { id: 'status_ionized', stacks: 1 }, { attackerId: 4 });
    assert.equal(live.ok, true);
    state.tick += 1;
    statuses.advance(entity, runtime, () => {});
    assert.equal(runtime.statuses.status_ionized.stacks, 1);
    assert.equal(applied.length, 1, 'a living vulnerable hull still gets the one acceptance cue');
    assert.equal(applied[0].statusId, 'status_ionized');
    assert.equal(applied[0].cueId, 'combat.status.ionized');
  } finally {
    bus.clear();
  }
});

test('seed 4242: a rejected burn and time spent destroyed do not pile up hits', () => {
  const { state, entity, runtime, statuses, bus } = bootTarget();
  try {
    runtime.statuses.status_burning = {
      id: 'status_burning',
      stacks: 1,
      expiresTick: 1000,
      nextPeriodicTick: 31,
      attackerId: 4,
    };
    state.tick = 31;
    let calls = 0;
    statuses.advance(entity, runtime, () => {
      calls += 1;
      return { ok: false };
    });
    const periodic = ((state.combat.trace && state.combat.trace.events) || [])
      .filter((event) => event.kind === 'status.periodic');
    assert.equal(calls, 1, 'the due tick is attempted once');
    assert.equal(periodic.length, 0, 'a rejected packet publishes no periodic hit');
    assert.equal(runtime.statuses.status_burning.nextPeriodicTick, 61);

    entity.alive = false;
    state.tick = 121;
    statuses.advance(entity, runtime, () => {
      calls += 1;
      return { ok: true };
    });
    assert.equal(calls, 1, 'a destroyed body does not route the missed intervals');
    assert.ok(runtime.statuses.status_burning.nextPeriodicTick >= 121);

    entity.alive = true;
    state.tick = 122;
    statuses.advance(entity, runtime, () => {
      calls += 1;
      entity.alive = false;
      return { ok: true };
    });
    assert.equal(calls, 2, 'coming back publishes the one accepted hit, not the backlog');
    const hits = ((state.combat.trace && state.combat.trace.events) || [])
      .filter((event) => event.kind === 'status.periodic');
    assert.equal(hits.length, 1);
  } finally {
    bus.clear();
  }
});

test('weapon-blocking catalog statuses block bursts only after runtime recompute', () => {
  for (const statusId of ['status_tumbling', 'status_overheated', 'status_scrambled']) {
    const { state, entity, runtime, bus, catalog } = bootTarget();
    try {
      assert.equal(entityWeaponBlocked(state, entity), false, `${statusId} starts unblocked`);
      runtime.statuses[statusId] = { id: statusId, expiresTick: state.tick + 2, stacks: 1 };
      recomputeCombatantModifiers({ state, catalog, bus }, entity, runtime, null, false);
      assert.equal(entityWeaponBlocked(state, entity), true, `${statusId} active blocks burst`);
      state.tick = 2;
      recomputeCombatantModifiers({ state, catalog, bus }, entity, runtime, null, false);
      assert.equal(entityWeaponBlocked(state, entity), false, `${statusId} expired key is ignored before sweep`);
      state.tick = 0;
      runtime.statuses = {
        [statusId]: { id: statusId, expiresTick: state.tick + 2, stacks: 1, pending: true },
      };
      recomputeCombatantModifiers({ state, catalog, bus }, entity, runtime, null, false);
      assert.equal(entityWeaponBlocked(state, entity), false, `${statusId} pending key is ignored`);
    } finally {
      bus.clear();
    }
  }
});

test('custom runtime blockedActionTags participate in burst blocking', () => {
  const base = createCombatCatalog();
  const catalog = createCombatCatalog({
    statuses: [
      ...base.statusDefs,
      {
        id: 'status_test_burst_block', version: 1, tags: ['test'], durationTicks: 10,
        stacking: { mode: 'refresh', maxStacks: 1 }, immunityTags: [],
        effects: { blockedActionTags: ['burst'] },
        interactions: [], periodic: null, cueId: null,
      },
    ],
  });
  const { state, entity, runtime, bus } = bootTarget(catalog);
  try {
    runtime.statuses.status_test_burst_block = {
      id: 'status_test_burst_block',
      expiresTick: state.tick + 2,
      stacks: 1,
    };
    recomputeCombatantModifiers({ state, catalog, bus }, entity, runtime, null, false);
    assert.equal(entityWeaponBlocked(state, entity), true,
      'custom status blocks action_burst by derived runtime tag');
  } finally {
    bus.clear();
  }
});

function pendingIds(runtime) {
  return runtime.pendingStatuses.map((row) => row.id);
}

function pendingSeqs(runtime) {
  return runtime.pendingStatuses.map((row) => row.seq);
}

test('simultaneous cryo and burning apply cryo-first in both schedule orders', () => {
  for (const order of [
    ['status_burning', 'status_cryo_lock'],
    ['status_cryo_lock', 'status_burning'],
  ]) {
    const { state, entity, runtime, statuses, applied, bus } = bootTarget();
    try {
      const attackers = { status_burning: 21, status_cryo_lock: 22 };
      for (const id of order) {
        const result = statuses.schedule(entity, runtime,
          { id, stacks: id === 'status_burning' ? 2 : 1 }, { attackerId: attackers[id] });
        assert.equal(result.ok, true, `${id} admitted first-pass`);
      }
      assert.deepEqual(pendingIds(runtime), order);
      const seqs = pendingSeqs(runtime);
      assert.ok(seqs[0] < seqs[1], 'same-tick rows keep admission sequence order');

      state.tick = 1;
      let damageCalls = 0;
      statuses.advance(entity, runtime, () => {
        damageCalls += 1;
        return { ok: true };
      });
      assert.deepEqual(applied.map((cue) => cue.statusId), ['status_cryo_lock']);
      assert.equal(applied[0].cueId, 'combat.status.cryo_lock');
      assert.equal(applied[0].attackerId, 22);
      const cryo = runtime.statuses.status_cryo_lock;
      assert.equal(cryo.stacks, 1);
      assert.equal(cryo.attackerId, 22);
      assert.equal(cryo.expiresTick, 91);
      assert.equal(runtime.statuses.status_burning, undefined, 'cryo refuses the simultaneous burn');
      assert.equal(damageCalls, 0);
      assert.equal(runtime.pendingStatuses.length, 0);
    } finally {
      bus.clear();
    }
  }
});

test('mixed due and future entries drain only the due prefix and keep the suffix intact', () => {
  const { state, entity, runtime, statuses, applied, bus } = bootTarget();
  try {
    assert.equal(statuses.schedule(entity, runtime,
      { id: 'status_ionized', stacks: 1, applyTick: 1 }, { attackerId: 11 }).ok, true);
    assert.equal(statuses.schedule(entity, runtime,
      { id: 'status_burning', stacks: 2, applyTick: 5 }, { attackerId: 22 }).ok, true);
    assert.equal(statuses.schedule(entity, runtime,
      { id: 'status_scrambled', stacks: 1, applyTick: 1 }, { attackerId: 33 }).ok, true);
    const pendingRef = runtime.pendingStatuses;
    const seqById = new Map(runtime.pendingStatuses.map((row) => [row.id, row.seq]));
    assert.deepEqual(pendingIds(runtime), ['status_ionized', 'status_scrambled', 'status_burning']);

    state.tick = 1;
    statuses.advance(entity, runtime, () => ({ ok: true }));
    assert.deepEqual(applied.map((cue) => cue.statusId), ['status_ionized', 'status_scrambled']);
    assert.deepEqual(applied.map((cue) => cue.cueId),
      ['combat.status.ionized', 'combat.status.scrambled']);
    assert.equal(runtime.pendingStatuses, pendingRef, 'the suffix stays on the same pending array');
    assert.deepEqual(pendingIds(runtime), ['status_burning']);
    assert.equal(runtime.pendingStatuses[0].seq, seqById.get('status_burning'));
    assert.equal(runtime.pendingStatuses[0].applyTick, 5);
    assert.equal(runtime.pendingStatuses[0].attackerId, 22);
    assert.equal(runtime.statuses.status_ionized.stacks, 1);
    assert.equal(runtime.statuses.status_ionized.attackerId, 11);
    assert.equal(runtime.statuses.status_ionized.expiresTick, 25);
    assert.equal(runtime.statuses.status_scrambled.attackerId, 33);
    assert.equal(runtime.statuses.status_scrambled.expiresTick, 76);
    assert.equal(runtime.statuses.status_burning, undefined);

    state.tick = 5;
    statuses.advance(entity, runtime, () => ({ ok: true }));
    assert.deepEqual(applied.map((cue) => cue.statusId),
      ['status_ionized', 'status_scrambled', 'status_burning']);
    assert.equal(runtime.pendingStatuses, pendingRef);
    assert.equal(runtime.pendingStatuses.length, 0);
    assert.equal(runtime.statuses.status_burning.stacks, 2);
    assert.equal(runtime.statuses.status_burning.attackerId, 22);
    assert.equal(runtime.statuses.status_burning.expiresTick, 125);

    state.tick = 35;
    const packets = [];
    statuses.advance(entity, runtime, (routed) => {
      packets.push(routed);
      return { ok: true };
    });
    assert.equal(packets.length, 1, 'one periodic burn packet is due at tick 35');
    assert.equal(packets[0].attackerId, 22);
    assert.equal(packets[0].packet.channels.thermal, 8);
    assert.equal(packets[0].packet.flags.statusPeriodic, true);
    assert.equal(packets[0].origin.id, 'status_burning');
    assert.equal(runtime.statuses.status_ionized, undefined, 'ionized expired on its own clock');
  } finally {
    bus.clear();
  }
});

test('an earlier-due admission after future entries reorders the queue before advance', () => {
  const { state, entity, runtime, statuses, applied, bus } = bootTarget();
  try {
    statuses.schedule(entity, runtime, { id: 'status_burning', stacks: 1, applyTick: 10 }, { attackerId: 51 });
    statuses.schedule(entity, runtime, { id: 'status_ionized', stacks: 1, applyTick: 1 }, { attackerId: 52 });
    statuses.schedule(entity, runtime, { id: 'status_scrambled', stacks: 1, applyTick: 5 }, { attackerId: 53 });
    const pendingRef = runtime.pendingStatuses;
    const seqById = new Map(runtime.pendingStatuses.map((row) => [row.id, row.seq]));
    assert.deepEqual(pendingIds(runtime), ['status_ionized', 'status_scrambled', 'status_burning']);
    assert.deepEqual(pendingSeqs(runtime), [
      seqById.get('status_ionized'), seqById.get('status_scrambled'), seqById.get('status_burning'),
    ]);
    assert.ok(seqById.get('status_burning') < seqById.get('status_ionized'),
      'the future row was admitted first but applies last');

    state.tick = 1;
    statuses.advance(entity, runtime, () => ({ ok: true }));
    assert.deepEqual(applied.map((cue) => cue.statusId), ['status_ionized']);
    assert.equal(runtime.pendingStatuses, pendingRef);
    assert.deepEqual(pendingIds(runtime), ['status_scrambled', 'status_burning']);

    state.tick = 5;
    statuses.advance(entity, runtime, () => ({ ok: true }));
    assert.deepEqual(applied.map((cue) => cue.statusId), ['status_ionized', 'status_scrambled']);
    assert.deepEqual(pendingIds(runtime), ['status_burning']);
    assert.equal(runtime.statuses.status_scrambled.attackerId, 53);
    assert.equal(runtime.statuses.status_scrambled.expiresTick, 80);
  } finally {
    bus.clear();
  }
});

test('a restored unsorted pending queue is fully ordered by the next admission', () => {
  const { state, entity, runtime, statuses, applied, bus } = bootTarget();
  try {
    // A save restore clones pendingStatuses verbatim with no order pass, so a
    // loaded queue can arrive unsorted; seed it exactly that way.
    runtime.pendingStatuses = [
      { seq: 7, id: 'status_burning', stacks: 1, durationTicks: 120, applyTick: 10, attackerId: 77, actionId: 'burn7' },
      { seq: 3, id: 'status_ionized', stacks: 2, durationTicks: 24, applyTick: 10, attackerId: 78, actionId: 'ion3' },
      { seq: 5, id: 'status_cryo_lock', stacks: 1, durationTicks: 90, applyTick: 2, attackerId: 79, actionId: 'cryo5' },
    ];
    state.combat.statusNextPendingSeq = 8;
    const pendingRef = runtime.pendingStatuses;
    const result = statuses.schedule(entity, runtime,
      { id: 'status_scrambled', stacks: 1, applyTick: 2 }, { attackerId: 88 });
    assert.equal(result.ok, true);
    assert.equal(runtime.pendingStatuses, pendingRef);
    assert.deepEqual(pendingIds(runtime),
      ['status_cryo_lock', 'status_scrambled', 'status_ionized', 'status_burning']);
    assert.deepEqual(pendingSeqs(runtime), [5, 8, 3, 7]);

    state.tick = 10;
    statuses.advance(entity, runtime, () => ({ ok: true }));
    assert.deepEqual(applied.map((cue) => cue.statusId),
      ['status_cryo_lock', 'status_scrambled', 'status_ionized']);
    assert.deepEqual(applied.map((cue) => cue.attackerId), [79, 88, 78]);
    assert.equal(runtime.statuses.status_cryo_lock.expiresTick, 100);
    assert.equal(runtime.statuses.status_scrambled.expiresTick, 85);
    assert.equal(runtime.statuses.status_ionized.stacks, 2);
    assert.equal(runtime.statuses.status_ionized.attackerId, 78);
    assert.equal(runtime.statuses.status_ionized.expiresTick, 34);
    assert.equal(runtime.statuses.status_burning, undefined, 'cryo still refuses the restored burn');
    assert.equal(runtime.pendingStatuses.length, 0);
  } finally {
    bus.clear();
  }
});

test('a future first entry leaves pending untouched until it is due', () => {
  const { state, entity, runtime, statuses, applied, bus } = bootTarget();
  try {
    assert.equal(statuses.schedule(entity, runtime,
      { id: 'status_burning', stacks: 1, applyTick: 9 }, { attackerId: 61 }).ok, true);
    const pendingRef = runtime.pendingStatuses;
    const row = runtime.pendingStatuses[0];

    state.tick = 1;
    let damageCalls = 0;
    const changed = statuses.advance(entity, runtime, () => {
      damageCalls += 1;
      return { ok: true };
    });
    assert.equal(changed, false);
    assert.equal(applied.length, 0);
    assert.equal(damageCalls, 0);
    assert.equal(runtime.pendingStatuses, pendingRef);
    assert.equal(runtime.pendingStatuses.length, 1);
    assert.equal(runtime.pendingStatuses[0], row, 'the future row object is not disturbed');

    state.tick = 9;
    statuses.advance(entity, runtime, () => ({ ok: true }));
    assert.deepEqual(applied.map((cue) => cue.statusId), ['status_burning']);
    assert.equal(runtime.statuses.status_burning.attackerId, 61);
    assert.equal(runtime.statuses.status_burning.expiresTick, 129);
    assert.equal(runtime.pendingStatuses.length, 0);
  } finally {
    bus.clear();
  }
});

test('a statusApplied listener that schedules sees the drained queue and applies next advance', () => {
  const { state, entity, runtime, statuses, applied, bus } = bootTarget();
  try {
    statuses.schedule(entity, runtime, { id: 'status_ionized', stacks: 1, applyTick: 1 }, { attackerId: 71 });
    statuses.schedule(entity, runtime, { id: 'status_burning', stacks: 1, applyTick: 9 }, { attackerId: 72 });
    const pendingRef = runtime.pendingStatuses;
    const burnSeq = runtime.pendingStatuses.find((row) => row.id === 'status_burning').seq;
    let fired = false;
    let seenIds = null;
    let seenSeqs = null;
    let seenSameRef = false;
    let scheduleResult = null;
    bus.on('combat:statusApplied', (payload) => {
      if (fired || payload.statusId !== 'status_ionized') return;
      fired = true;
      seenIds = pendingIds(runtime);
      seenSeqs = pendingSeqs(runtime);
      seenSameRef = runtime.pendingStatuses === pendingRef;
      scheduleResult = statuses.schedule(entity, runtime,
        { id: 'status_scrambled', stacks: 1, applyTick: state.tick }, { attackerId: 73 });
    });

    state.tick = 1;
    statuses.advance(entity, runtime, () => ({ ok: true }));
    assert.equal(fired, true);
    assert.deepEqual(seenIds, ['status_burning'], 'the due row is already detached at cue time');
    assert.deepEqual(seenSeqs, [burnSeq]);
    assert.equal(seenSameRef, true);
    assert.equal(scheduleResult.ok, true);
    assert.deepEqual(applied.map((cue) => cue.statusId), ['status_ionized'],
      'the listener row does not apply in the advance that scheduled it');
    assert.equal(runtime.pendingStatuses, pendingRef,
      'scheduling during apply appends to the truncated pending array');
    assert.deepEqual(pendingIds(runtime), ['status_scrambled', 'status_burning']);
    assert.equal(runtime.pendingStatuses[0].applyTick, 1);
    assert.equal(runtime.pendingStatuses[0].attackerId, 73);
    assert.ok(runtime.pendingStatuses[0].seq > burnSeq);
    assert.equal(runtime.pendingStatuses[1].seq, burnSeq);

    statuses.advance(entity, runtime, () => ({ ok: true }));
    assert.deepEqual(applied.map((cue) => cue.statusId), ['status_ionized', 'status_scrambled']);
    assert.equal(runtime.statuses.status_scrambled.attackerId, 73);
    assert.equal(runtime.statuses.status_scrambled.expiresTick, 76);
    assert.deepEqual(pendingIds(runtime), ['status_burning']);

    state.tick = 9;
    statuses.advance(entity, runtime, () => ({ ok: true }));
    assert.deepEqual(applied.map((cue) => cue.statusId),
      ['status_ionized', 'status_scrambled', 'status_burning']);
    assert.equal(runtime.statuses.status_burning.attackerId, 72);
    assert.equal(runtime.statuses.status_burning.expiresTick, 129);
    assert.equal(runtime.pendingStatuses.length, 0);
  } finally {
    bus.clear();
  }
});

test('simultaneous stack-mode applications keep queue order for stacks and attribution', () => {
  const { state, entity, runtime, statuses, applied, bus } = bootTarget();
  try {
    statuses.schedule(entity, runtime, { id: 'status_burning', stacks: 1, applyTick: 1 }, { attackerId: 81 });
    statuses.schedule(entity, runtime, { id: 'status_burning', stacks: 2, applyTick: 1 }, { attackerId: 82 });
    assert.deepEqual(pendingIds(runtime), ['status_burning', 'status_burning']);
    const seqs = pendingSeqs(runtime);
    assert.ok(seqs[0] < seqs[1]);

    state.tick = 1;
    statuses.advance(entity, runtime, () => ({ ok: true }));
    assert.deepEqual(applied.map((cue) => cue.attackerId), [81, 82]);
    assert.deepEqual(applied.map((cue) => cue.stacks), [1, 3]);
    const burning = runtime.statuses.status_burning;
    assert.equal(burning.stacks, 3);
    assert.equal(burning.attackerId, 81, 'stack mode keeps the first attribution');
    assert.equal(burning.expiresTick, 121);
    assert.equal(runtime.pendingStatuses.length, 0);
  } finally {
    bus.clear();
  }
});

function tracesOf(state, kind) {
  return ((state.combat.trace && state.combat.trace.events) || [])
    .filter((event) => event.kind === kind);
}

function traceTrail(state, kinds, tick) {
  const wanted = new Set(kinds);
  return ((state.combat.trace && state.combat.trace.events) || [])
    .filter((event) => wanted.has(event.kind) && (tick == null || event.tick === tick))
    .map((event) => [event.kind, event.statusId, event.tick]);
}

test('PH07 quiet periodic beats keep lexical order and exact due ticks, with no-due ticks between', () => {
  const { state, entity, runtime, statuses, applied, bus } = bootTarget();
  try {
    const packets = [];
    const route = (routed) => {
      packets.push(routed);
      return { ok: true };
    };
    assert.equal(statuses.advance(entity, runtime, route), false, 'the empty quiet path changes nothing');
    assert.equal(packets.length, 0);

    assert.equal(statuses.schedule(entity, runtime,
      { id: 'status_burning', stacks: 2, applyTick: 1 }, { attackerId: 41 }).ok, true);
    assert.equal(statuses.schedule(entity, runtime,
      { id: 'status_goo', stacks: 1, applyTick: 1 }, { attackerId: 42 }).ok, true);

    state.tick = 1;
    assert.equal(statuses.advance(entity, runtime, route), true);
    assert.deepEqual(applied.map((cue) => cue.statusId), ['status_burning', 'status_goo']);
    assert.deepEqual(applied.map((cue) => cue.cueId), ['combat.status.burning', 'combat.status.goo']);
    assert.deepEqual(applied.map((cue) => cue.stacks), [2, 1]);
    assert.equal(packets.length, 0);
    assert.equal(runtime.statuses.status_burning.expiresTick, 121);
    assert.equal(runtime.statuses.status_burning.nextPeriodicTick, 31);
    assert.equal(runtime.statuses.status_goo.expiresTick, 241);
    assert.equal(runtime.statuses.status_goo.nextPeriodicTick, 31);

    state.tick = 30;
    assert.equal(statuses.advance(entity, runtime, route), false, 'a tick with no due work changes nothing');
    assert.equal(packets.length, 0);
    assert.equal(tracesOf(state, 'status.periodic').length, 0);

    state.tick = 31;
    assert.equal(statuses.advance(entity, runtime, route), false, 'a periodic packet alone does not set changed');
    assert.deepEqual(packets.map((packet) => packet.origin.id), ['status_burning', 'status_goo']);
    assert.deepEqual(packets.map((packet) => packet.attackerId), [41, 42]);
    assert.equal(packets[0].packet.channels.thermal, 8);
    assert.equal(packets[0].packet.flags.statusPeriodic, true);
    assert.equal(packets[1].packet.channels.kinetic, 3);
    assert.equal(packets[1].packet.flags.statusPeriodic, true);
    assert.deepEqual(tracesOf(state, 'status.periodic').map((event) => [event.statusId, event.tick]),
      [['status_burning', 31], ['status_goo', 31]]);
    assert.equal(runtime.statuses.status_burning.nextPeriodicTick, 61);
    assert.equal(runtime.statuses.status_goo.nextPeriodicTick, 61);
    packets.length = 0;

    state.tick = 61;
    assert.equal(statuses.advance(entity, runtime, route), false);
    assert.deepEqual(packets.map((packet) => packet.origin.id), ['status_burning', 'status_goo']);
    assert.deepEqual(tracesOf(state, 'status.periodic').map((event) => [event.statusId, event.tick]),
      [['status_burning', 31], ['status_goo', 31], ['status_burning', 61], ['status_goo', 61]]);
    packets.length = 0;

    state.tick = 62;
    assert.equal(statuses.advance(entity, runtime, route), false, 'the tick after a beat is quiet again');
    assert.equal(packets.length, 0);

    state.tick = 91;
    assert.equal(statuses.advance(entity, runtime, route), false);
    assert.deepEqual(packets.map((packet) => packet.origin.id), ['status_burning', 'status_goo']);
    assert.deepEqual(tracesOf(state, 'status.periodic').map((event) => [event.statusId, event.tick]),
      [['status_burning', 31], ['status_goo', 31], ['status_burning', 61], ['status_goo', 61],
        ['status_burning', 91], ['status_goo', 91]]);
    packets.length = 0;

    state.tick = 121;
    assert.equal(statuses.advance(entity, runtime, route), true, 'burning expires on this tick');
    assert.deepEqual(packets.map((packet) => packet.origin.id), ['status_goo'],
      'the expired burn publishes no periodic packet at its expiry tick');
    assert.deepEqual(traceTrail(state, ['status.expired', 'status.periodic'], 121),
      [['status.expired', 'status_burning', 121], ['status.periodic', 'status_goo', 121]]);
    assert.equal(runtime.statuses.status_burning, undefined);
    assert.equal(runtime.statuses.status_goo.nextPeriodicTick, 151);
    assert.equal(applied.length, 2, 'no new application cue was published after tick 1');
  } finally {
    bus.clear();
  }
});

test('PH07 coincident expiry and a new application run expiry, applied, then periodic', () => {
  const { state, entity, runtime, statuses, applied, bus } = bootTarget();
  try {
    const packets = [];
    const route = (routed) => {
      packets.push(routed);
      return { ok: true };
    };
    statuses.schedule(entity, runtime, { id: 'status_burning', stacks: 1, applyTick: 1 }, { attackerId: 51 });
    statuses.schedule(entity, runtime, { id: 'status_ionized', stacks: 1, applyTick: 7 }, { attackerId: 52 });
    statuses.schedule(entity, runtime, { id: 'status_scrambled', stacks: 1, applyTick: 31 }, { attackerId: 53 });

    state.tick = 1;
    assert.equal(statuses.advance(entity, runtime, route), true);
    state.tick = 7;
    assert.equal(statuses.advance(entity, runtime, route), true);
    assert.deepEqual(applied.map((cue) => cue.statusId), ['status_burning', 'status_ionized']);
    assert.equal(runtime.statuses.status_ionized.expiresTick, 31);

    state.tick = 30;
    assert.equal(statuses.advance(entity, runtime, route), false, 'nothing is due before the coincident tick');
    assert.equal(packets.length, 0);
    assert.deepEqual(pendingIds(runtime), ['status_scrambled']);

    state.tick = 31;
    assert.equal(statuses.advance(entity, runtime, route), true);
    assert.deepEqual(applied.map((cue) => cue.statusId),
      ['status_burning', 'status_ionized', 'status_scrambled']);
    assert.equal(applied[2].attackerId, 53);
    assert.equal(applied[2].cueId, 'combat.status.scrambled');
    assert.equal(applied[2].expiresTick, 106);
    assert.deepEqual(packets.map((packet) => packet.origin.id), ['status_burning']);
    assert.equal(packets[0].packet.channels.thermal, 4);
    assert.deepEqual(
      traceTrail(state, ['status.expired', 'status.applied', 'status.periodic'], 31),
      [['status.expired', 'status_ionized', 31],
        ['status.applied', 'status_scrambled', 31],
        ['status.periodic', 'status_burning', 31]]);
    assert.equal(runtime.statuses.status_ionized, undefined);
    assert.equal(runtime.statuses.status_scrambled.expiresTick, 106);
    assert.equal(runtime.statuses.status_burning.nextPeriodicTick, 61);
    assert.equal(runtime.pendingStatuses.length, 0);
  } finally {
    bus.clear();
  }
});

test('PH07 cryo due application clears the active burn and refuses the simultaneous pending burn', () => {
  const { state, entity, runtime, statuses, applied, bus } = bootTarget();
  try {
    const packets = [];
    const route = (routed) => {
      packets.push(routed);
      return { ok: true };
    };
    statuses.schedule(entity, runtime, { id: 'status_burning', stacks: 1, applyTick: 1 }, { attackerId: 61 });
    state.tick = 1;
    assert.equal(statuses.advance(entity, runtime, route), true);
    assert.equal(runtime.statuses.status_burning.nextPeriodicTick, 31);

    state.tick = 2;
    assert.equal(statuses.schedule(entity, runtime,
      { id: 'status_cryo_lock', stacks: 1, applyTick: 10 }, { attackerId: 62 }).ok, true);
    assert.equal(statuses.schedule(entity, runtime,
      { id: 'status_burning', stacks: 1, applyTick: 10 }, { attackerId: 63 }).ok, true,
      'the burn is admitted while the cryo application is still in the future');
    assert.deepEqual(pendingIds(runtime), ['status_cryo_lock', 'status_burning']);

    state.tick = 10;
    assert.equal(statuses.advance(entity, runtime, route), true);
    assert.deepEqual(applied.map((cue) => cue.statusId), ['status_burning', 'status_cryo_lock']);
    assert.equal(applied[1].attackerId, 62);
    assert.equal(applied[1].cueId, 'combat.status.cryo_lock');
    assert.equal(runtime.statuses.status_burning, undefined, 'cryo cleared the active burn');
    assert.equal(runtime.statuses.status_cryo_lock.expiresTick, 100);
    assert.equal(runtime.pendingStatuses.length, 0);
    assert.equal(packets.length, 0);
    assert.deepEqual(traceTrail(state, ['status.cleared', 'status.applied', 'status.periodic'], 10),
      [['status.cleared', 'status_burning', 10], ['status.applied', 'status_cryo_lock', 10]]);

    state.tick = 31;
    assert.equal(statuses.advance(entity, runtime, route), true,
      'the clear left statusModifiersDirty for this advance to consume');
    assert.equal(packets.length, 0, 'the cleared burn has no periodic packet at tick 31');
    assert.equal(tracesOf(state, 'status.periodic').length, 0);

    state.tick = 32;
    assert.equal(statuses.advance(entity, runtime, route), false);
    assert.equal(packets.length, 0);
  } finally {
    bus.clear();
  }
});

test('PH07 an expiry listener clearing an already-scanned active status is seen by the periodic phase', () => {
  const { state, entity, runtime, statuses, applied, bus } = bootTarget();
  try {
    const packets = [];
    const route = (routed) => {
      packets.push(routed);
      return { ok: true };
    };
    statuses.schedule(entity, runtime, { id: 'status_burning', stacks: 1, applyTick: 1 }, { attackerId: 71 });
    statuses.schedule(entity, runtime, { id: 'status_goo', stacks: 1, applyTick: 1 }, { attackerId: 72 });
    statuses.schedule(entity, runtime, { id: 'status_scrambled', stacks: 1, applyTick: 1 }, { attackerId: 73 });
    statuses.schedule(entity, runtime, { id: 'status_ionized', stacks: 1, applyTick: 7 }, { attackerId: 74 });

    const expiredSeen = [];
    bus.on('combat:statusExpired', (payload) => {
      if (payload.statusId !== 'status_ionized') return;
      expiredSeen.push(payload.statusId);
      // Lexical expiry order has already passed status_goo, so clearing it here
      // cannot disturb the expiry sweep; the rebuilt periodic view must drop it.
      statuses.clear(entity, runtime, 'status_goo', 'ph07_listener');
    });

    state.tick = 1;
    assert.equal(statuses.advance(entity, runtime, route), true);
    state.tick = 7;
    assert.equal(statuses.advance(entity, runtime, route), true);
    assert.deepEqual(applied.map((cue) => cue.statusId),
      ['status_burning', 'status_goo', 'status_scrambled', 'status_ionized']);

    state.tick = 31;
    assert.equal(statuses.advance(entity, runtime, route), true);
    assert.deepEqual(expiredSeen, ['status_ionized']);
    assert.deepEqual(packets.map((packet) => packet.origin.id), ['status_burning'],
      'the listener-cleared goo publishes no periodic packet at tick 31');
    assert.equal(packets[0].packet.channels.thermal, 4);
    assert.deepEqual(
      traceTrail(state, ['status.expired', 'status.cleared', 'status.periodic'], 31),
      [['status.expired', 'status_ionized', 31],
        ['status.cleared', 'status_goo', 31],
        ['status.periodic', 'status_burning', 31]]);
    assert.equal(runtime.statuses.status_goo, undefined);
    assert.equal(runtime.statuses.status_ionized, undefined);
    assert.equal(runtime.statuses.status_burning.nextPeriodicTick, 61);
    assert.equal(runtime.statuses.status_scrambled.expiresTick, 76);

    state.tick = 32;
    assert.equal(statuses.advance(entity, runtime, route), true,
      'the listener clear left statusModifiersDirty for the next advance');
    assert.equal(packets.length, 1);
  } finally {
    bus.clear();
  }
});

test('PH07 a refused due application still reaches the periodic phase and sets no changed flag', () => {
  const { state, entity, runtime, statuses, applied, bus } = bootTarget();
  try {
    const packets = [];
    const route = (routed) => {
      packets.push(routed);
      return { ok: true };
    };
    statuses.schedule(entity, runtime, { id: 'status_burning', stacks: 1, applyTick: 1 }, { attackerId: 81 });
    state.tick = 1;
    assert.equal(statuses.advance(entity, runtime, route), true);
    assert.equal(statuses.schedule(entity, runtime,
      { id: 'status_ionized', stacks: 1, applyTick: 31 }, { attackerId: 82 }).ok, true);

    runtime.immunityTags = ['ion_immune'];
    state.tick = 31;
    assert.equal(statuses.advance(entity, runtime, route), false,
      'a refused application and a periodic packet neither expire nor apply anything');
    assert.deepEqual(applied.map((cue) => cue.statusId), ['status_burning'],
      'the immune refusal publishes no cue');
    assert.deepEqual(packets.map((packet) => packet.origin.id), ['status_burning']);
    assert.equal(packets[0].packet.channels.thermal, 4);
    assert.deepEqual(traceTrail(state, ['status.immune', 'status.periodic'], 31),
      [['status.immune', 'status_ionized', 31], ['status.periodic', 'status_burning', 31]]);
    assert.equal(runtime.statuses.status_ionized, undefined);
    assert.equal(runtime.statuses.status_burning.nextPeriodicTick, 61);
    assert.equal(runtime.pendingStatuses.length, 0);
  } finally {
    bus.clear();
  }
});
