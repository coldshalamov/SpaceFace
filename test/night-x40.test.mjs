// X40 screening pins: a fragment can leave and a replacement can enter during
// dispatch, and numeric ids recycle. Each pin drives a live mining producer
// (parked-ore flush, bulk-haul unload, pickup collection) with the occupant
// swapped mid-dispatch or after the rock leaves, plus the crew-spill lane
// gather count. Identity is object + generation/life, never the number alone.
//
//   parked ore   — flush delivered the REPLACEMENT rock's lots and stranded
//                  the departed rock's units (now: the parking rock's object).
//   bulk unload  — a recycled id paid out and consumed a chunk never hauled
//                  (now: the attachment's recorded life must match).
//   chip receipt — a stamped receipt borrowed the replacement body's wallet
//                  and credit flag (now: generation-guarded resolution).
//   payload scoop— emitting continued against the new occupant's number after
//                  a mid-dispatch swap, and a refused remainder re-emitted
//                  every tick (now: occupant guard + shared retry stamp).
//   crew spill   — merge scan + spill-cap count gathered the pickup lane
//                  twice per spawn (now: one pass, entityListWalkCount == 1).

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { mulberry32 } from '../src/core/rng.js';
import { entityListWalkCount } from '../src/core/entityQuery.js';
import { CREDIT_CHIP_KIND } from '../src/data/killRewards.js';
import { cargo as cargoBase } from '../src/systems/cargo.js';
import { mining as miningBase, bulkHaulPayoutForChunk } from '../src/systems/mining.js';

const IRON = 'cmdty_ore_iron';
const COPPER = 'cmdty_ore_copper';

function entity(partial) {
  return {
    alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 6,
    ...partial, data: partial.data || {},
  };
}

function register(state, e) {
  state.entities.set(e.id, e);
  state.entityList.push(e);
  return e;
}

// Fake-host boot in the mining-direct-cargo-overflow style: real cargo and
// mining owners on a hand-built state, spawnEntity registering live bodies.
// `registerReplacer` hooks pickup:collected between cargo's subscription and
// mining's, so a test can swap the occupant during real dispatch.
function boot({ cargoExtra = {}, registerReplacer = null } = {}) {
  let nextId = 100;
  let lifeSeq = 0;
  const player = entity({ id: 1, type: 'ship', team: 0, mass: 24, data: {} });
  const state = {
    mode: 'flight',
    playerId: player.id,
    simTime: 10,
    tick: 600,
    meta: { seed: 1 },
    rng: mulberry32(7),
    player: {
      credits: 0,
      cargo: {
        items: {}, capVolume: 500, capMass: 1000, usedVolume: 0, usedMass: 0,
        ...cargoExtra,
      },
    },
    entities: new Map([[player.id, player]]),
    entityList: [player],
    world: { currentSectorId: 'sector_test' },
    input: { fireGroup: 0, actions: {} },
  };
  const bus = createBus();
  const spawned = [];
  const helpers = {
    spawnEntity(spec) {
      const e = {
        ...spec,
        alive: true,
        id: spec.id != null ? spec.id : nextId++,
        occupantGeneration: ++lifeSeq,
        data: spec.data || {},
      };
      register(state, e);
      spawned.push(e);
      return e;
    },
  };
  const cargo = { ...cargoBase };
  cargo.init({ state, bus, helpers: { spawnEntity() {} } });
  if (registerReplacer) registerReplacer(bus, state);
  const mining = { ...miningBase };
  mining.init({
    state, bus, helpers,
    registry: { get: (name) => (name === 'cargo' ? cargo : null) },
  });
  const grants = [];
  bus.on('economy:grantCredits', (p) => grants.push(p));
  return { state, bus, mining, cargo, player, spawned, grants };
}

test('x40 parked ore flushes from the rock that parked it after its id recycles', () => {
  const { state, mining, spawned } = boot();
  const rock = register(state, entity({
    id: 9, type: 'asteroid', occupantGeneration: 3, pos: { x: 50, z: 0 },
    data: { typeId: 'ast_common_rock', commodityId: IRON },
  }));
  mining._parkUnreleasedOre(rock.data, IRON, 4, rock, false, null);

  // The rock leaves; a replacement occupant takes the same number, carrying
  // parked lots of its own.
  state.entities.delete(9);
  state.entityList.splice(state.entityList.indexOf(rock), 1);
  const replacement = register(state, entity({
    id: 9, type: 'asteroid', occupantGeneration: 4, pos: { x: 80, z: 0 },
    data: {
      typeId: 'ast_common_rock',
      parkedOre: [{ commodityId: COPPER, qty: 7, toCargo: false }],
    },
  }));

  state.simTime += 1; // past the parking retry cadence
  mining._flushParkedOre();

  assert.equal(rock.data.parkedOre.length, 0,
    "the departed rock's lots were delivered, not stranded");
  assert.deepEqual(replacement.data.parkedOre,
    [{ commodityId: COPPER, qty: 7, toCargo: false }],
    'the replacement\u2019s own lots stay parked for their own flush');
  const spills = spawned.filter((e) => e.type === 'pickup');
  assert.equal(spills.length, 1);
  assert.equal(spills[0].data.commodityId, IRON);
  assert.equal(spills[0].data.amount, 4);
});

test('x40 bulk haul pays only the life the line actually delivered', () => {
  const { state, mining, grants } = boot();
  register(state, entity({
    id: 99, type: 'station',
    data: { stationId: 'station_refinery', stationTypeId: 'refinery' },
  }));
  const chunk = register(state, entity({
    id: 20, type: 'asteroid', occupantGeneration: 5,
    data: { isChunk: true, bulkMassU: 40, yieldU: 40, commodityId: IRON, basePrice: 10 },
  }));
  // The attachment names the hauled chunk's life 4; the live occupant is life 5.
  state.combat = {
    attachments: { byId: { a1: { ownerId: 1, targetId: 20, targetGeneration: 4 } } },
  };

  mining._onDocked({ stationId: 'station_refinery' });
  assert.equal(chunk.alive, true,
    'a recycled id must not pay out — or be consumed — as the hauled chunk');
  assert.equal(grants.length, 0);

  state.combat.attachments.byId.a1.targetGeneration = 5;
  const expected = bulkHaulPayoutForChunk(chunk).credits;
  mining._onDocked({ stationId: 'station_refinery' });
  assert.equal(chunk.alive, false, 'the delivered life still pays and is consumed');
  assert.equal(grants.length, 1);
  assert.equal(grants[0].amount, expected);
});

test('x40 a chip receipt stamped for one life never borrows a replacement\u2019s wallet or flag', () => {
  const holder = {};
  const { state, mining, player, grants } = boot({
    registerReplacer(bus, st) {
      bus.on('pickup:collected', () => {
        if (holder.done) return;
        holder.done = true;
        holder.swap(st);
      });
    },
  });
  const chip1 = register(state, entity({
    id: 7, type: 'pickup', occupantGeneration: 3, pos: { x: 4, z: 0 }, radius: 2.2,
    data: {
      kind: CREDIT_CHIP_KIND, amount: 50, credits: 50,
      grantReason: 'kill:credit_chip:x40:0',
    },
  }));
  const chip2 = entity({
    id: 7, type: 'pickup', occupantGeneration: 4, pos: { x: 4, z: 0 }, radius: 2.2,
    data: {
      kind: CREDIT_CHIP_KIND, amount: 999, credits: 999,
      grantReason: 'kill:credit_chip:x40:9', wallet: 'run',
    },
  });
  holder.swap = (st) => {
    st.entities.set(7, chip2);
    const i = st.entityList.indexOf(chip1);
    if (i >= 0) st.entityList[i] = chip2;
  };

  const acceptance = mining._collectPickupViaEvent(chip1, player);

  assert.equal(acceptance.accepted, 50);
  assert.equal(grants.length, 1,
    'the original chip pays campaign credits, not the replacement\u2019s run wallet');
  assert.equal(grants[0].amount, 50);
  assert.equal(grants[0].reason, 'kill:credit_chip:x40:0');
  assert.equal(chip1.alive, false, 'the collected body is consumed');
  assert.notEqual(chip2.data.creditGranted, true,
    'the replacement body is never stamped by the vanished chip\u2019s receipt');
  assert.equal(chip2.alive, true, 'the replacement body is untouched');
});

test('x40 a partially refused payload scoop keeps the remainder and stamps its retry', () => {
  const { state, mining, player } = boot({
    cargoExtra: {
      capVolume: 0, slotCount: 1,
      slots: [{ commodityId: IRON, qty: 18 }],
      items: { [IRON]: 18 }, usedVolume: 18,
    },
  });
  const pod = register(state, entity({
    id: 30, type: 'payload', occupantGeneration: 2, pos: { x: 3, z: 0 },
    data: { kind: 'cargo', commodityId: IRON, amount: 5, salvagePool: { [IRON]: 5 } },
  }));

  assert.equal(mining._collectPayload(pod, player), true);
  assert.equal(state.player.cargo.items[IRON], 20, 'the fitting share is banked');
  assert.equal(pod.data.salvagePool[IRON], 3, 'the refused share stays on the pod');
  assert.equal(pod.data.amount, 3, 'the amount mirror follows the pool');
  assert.equal(pod.alive, true);
  assert.ok(pod.data.pickupAcceptanceRetryAt > state.simTime,
    'the refused remainder waits out the retry cadence instead of re-emitting every tick');
});

test('x40 a payload scoop stops emitting its manifest when the occupant is replaced mid-dispatch', () => {
  const seen = [];
  const holder = {};
  const { state, mining, player } = boot({
    registerReplacer(bus, st) {
      bus.on('pickup:collected', (p) => {
        seen.push(p.commodityId);
        if (holder.done) return;
        holder.done = true;
        st.entities.set(31, holder.replacement);
        const i = st.entityList.indexOf(holder.pod);
        if (i >= 0) st.entityList[i] = holder.replacement;
      });
    },
  });
  holder.pod = register(state, entity({
    id: 31, type: 'payload', occupantGeneration: 2,
    data: { kind: 'cargo', salvagePool: { [IRON]: 2, [COPPER]: 3 } },
  }));
  holder.replacement = entity({
    id: 31, type: 'payload', occupantGeneration: 3,
    data: { kind: 'cargo', salvagePool: { [IRON]: 9, [COPPER]: 9 } },
  });

  mining._collectPayload(holder.pod, player);

  assert.deepEqual(seen, [IRON],
    'only the first manifest line emits before the occupant changes');
  assert.equal(state.player.cargo.items[IRON], 2);
  assert.equal(state.player.cargo.items[COPPER] ?? 0, 0,
    'the vanished pod\u2019s second line is not credited against the new body');
});

test('x40 a crew spill gathers the pickup lane once, not once per gate', () => {
  const { state, mining, spawned } = boot();
  const rock = register(state, entity({
    id: 9, type: 'asteroid', pos: { x: 10, z: 0 },
    data: { typeId: 'ast_common_rock' },
  }));
  const src = { minerWorldRecordId: 'wr:x40', fieldId: 'f_helios_starter' };

  const before = entityListWalkCount();
  assert.equal(mining._spawnPickup(rock, IRON, 3, null, { npcMiningSource: src }), 3);
  assert.equal(entityListWalkCount() - before, 1,
    'merge scan and spill-cap count share one lane gather');

  const beforeMerge = entityListWalkCount();
  assert.equal(mining._spawnPickup(rock, IRON, 4, null, { npcMiningSource: src }), 4);
  assert.equal(entityListWalkCount() - beforeMerge, 1);
  const chips = spawned.filter((e) => e.type === 'pickup');
  assert.equal(chips.length, 1, 'the second spill merges into the same heap');
  assert.equal(chips[0].data.amount, 7, 'heap amounts survive the one-pass scan');
});

test('x40 parked ore on a restored rock survives sector:enter + save:loaded and flushes once', () => {
  const { state, bus, mining, spawned } = boot();
  const src = { minerWorldRecordId: 'wr:x40', fieldId: 'f_helios_starter' };
  const rock = register(state, entity({
    id: 9, type: 'asteroid', occupantGeneration: 3, pos: { x: 50, z: 0 },
    data: { typeId: 'ast_common_rock', commodityId: IRON },
  }));
  mining._parkUnreleasedOre(rock.data, IRON, 4, rock, false, src);

  // A genuine sector hop drops the queue: nothing flushes at stale coordinates.
  bus.emit('sector:enter', { sectorId: 'sector_test' });
  state.simTime += 1;
  mining._flushParkedOre();
  assert.equal(spawned.filter((e) => e.type === 'pickup').length, 0,
    'the hop alone flushes nothing');

  // Save -> reload in the real order: sector:enter already fired above, the
  // restored rock is a fresh body carrying the serialized lots, then
  // save:loaded rebinds the queue from entity data.
  state.entities.delete(9);
  state.entityList.splice(state.entityList.indexOf(rock), 1);
  const restored = register(state, entity({
    id: 9, type: 'asteroid', occupantGeneration: 3, pos: { x: 50, z: 0 },
    data: {
      typeId: 'ast_common_rock', commodityId: IRON,
      parkedOre: JSON.parse(JSON.stringify(rock.data.parkedOre)),
    },
  }));
  bus.emit('save:loaded', {});
  state.simTime += 1; // past the rebind retry cadence
  mining._flushParkedOre();

  assert.equal(restored.data.parkedOre.length, 0,
    'the restored lots were delivered, not stranded on the rock');
  const spills = spawned.filter((e) => e.type === 'pickup');
  assert.equal(spills.length, 1);
  assert.equal(spills[0].data.commodityId, IRON);
  assert.equal(spills[0].data.amount, 4, 'the parked amount survives the reload intact');
  assert.deepEqual(spills[0].data.npcMiningSource, src,
    'the parked provenance survives the reload intact');

  // A repeated save:loaded emit must not re-queue or re-deliver anything.
  bus.emit('save:loaded', {});
  state.simTime += 1;
  mining._flushParkedOre();
  assert.equal(spawned.filter((e) => e.type === 'pickup').length, 1,
    'the second load emit delivers no duplicate');
});

test('x40 a jump retains earned ore but a new captain cannot inherit it', () => {
  const { state, bus, mining } = boot();
  mining._parkUnreleasedOre(null, IRON, 3, null, true);
  bus.emit('sector:enter', {});
  state.simTime += 1;
  mining._flushParkedOre();
  assert.equal(state.player.cargo.items[IRON], 3);
  mining._parkUnreleasedOre(null, COPPER, 2, null, true);
  bus.emit('game:newGame', {});
  state.simTime += 1;
  mining._flushParkedOre();
  assert.equal(state.player.cargo.items[COPPER] ?? 0, 0);
});

test('x40 quickload pays the saved bonus once and drops cuts made after saving', async t => {
  const { campaignFlight } = await import('./helpers/campaignStore.mjs');
  const { sim, state, save } = await campaignFlight(t, [miningBase]);
  const mine = sim.registry.get('mining');
  mine._parkUnreleasedOre(null, IRON, 3, null, true);
  const written = new Promise((resolve, reject) => {
    sim.bus.on('save:completed', resolve);
    sim.bus.on('save:error', reject);
  });
  sim.bus.emit('game:save', { slot: 'quick' });
  assert.equal((await written).ok, true);
  mine._parkUnreleasedOre(null, IRON, 7, null, true);
  assert.equal(await save.load('quick'), true);
  const before = state.player.cargo.items[IRON] ?? 0;
  state.simTime += 1;
  mine._flushParkedOre();
  state.simTime += 1;
  mine._flushParkedOre();
  assert.equal(state.player.cargo.items[IRON], before + 3);
  mine._parkUnreleasedOre(null, IRON, 2, null, true);
  const { readFileSync } = await import('node:fs');
  const old = JSON.parse(readFileSync(new URL('./fixtures/saves/continue-v32-free.json', import.meta.url)));
  assert.equal(save.loadEnvelope(old, 'old'), true);
  assert.equal(state.player.mining?.pendingOre, undefined);
});

test('x40 a payload scoop stops when the pod is removed from the entity map mid-dispatch', () => {
  const seen = [];
  const holder = {};
  const { state, mining, player } = boot({
    registerReplacer(bus, st) {
      bus.on('pickup:collected', (p) => {
        seen.push(p.commodityId);
        if (holder.done) return;
        holder.done = true;
        st.entities.delete(31);
        const i = st.entityList.indexOf(holder.pod);
        if (i >= 0) st.entityList.splice(i, 1);
      });
    },
  });
  holder.pod = register(state, entity({
    id: 31, type: 'payload', occupantGeneration: 2,
    data: { kind: 'cargo', salvagePool: { [IRON]: 2, [COPPER]: 3 } },
  }));

  mining._collectPayload(holder.pod, player);

  assert.deepEqual(seen, [IRON],
    'only the first manifest line emits before the pod leaves the map');
  assert.equal(state.player.cargo.items[IRON], 2);
  assert.equal(state.player.cargo.items[COPPER] ?? 0, 0,
    'the removed pod\u2019s remaining lines are never emitted');
});

test('x40 a partially refused scoop on a frozen pod record completes without stamping', () => {
  const { state, mining, player } = boot({
    cargoExtra: {
      capVolume: 0, slotCount: 1,
      slots: [{ commodityId: IRON, qty: 18 }],
      items: { [IRON]: 18 }, usedVolume: 18,
    },
  });
  const pod = register(state, entity({
    id: 30, type: 'payload', occupantGeneration: 2, pos: { x: 3, z: 0 },
    data: { kind: 'cargo', commodityId: IRON, amount: 5, salvagePool: { [IRON]: 5 } },
  }));
  Object.freeze(pod.data);

  assert.equal(mining._collectPayload(pod, player), true,
    'the scoop completes instead of throwing on the frozen record');
  assert.equal(state.player.cargo.items[IRON], 20, 'the fitting share is banked');
  assert.equal(pod.data.salvagePool[IRON], 3, 'the refused share stays on the pod');
  assert.equal(pod.data.amount, 5, 'the frozen amount mirror is untouched');
  assert.equal(pod.data.pickupAcceptanceRetryAt, undefined,
    'no retry stamp is written onto the frozen record');
  assert.equal(pod.alive, true);
});
