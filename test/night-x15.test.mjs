// X15 — salvage and pickup storms (absorbs R079, R320, R322, R325, R328).
//
// Trace (mass kill -> loot / pods / shard fuses / custody), derived from the live code:
// - Hostile player kills pay through lootShards._onKilled: one stateless victim-local RNG
//   stream per victim (createVictimRewardRng over seed + durable identity + salt), so a
//   burst's items depend only on the victim, never on kill order or shared state.rng.
// - Civilian manifest kills mint exactly one payload per hull (manifestPayloadDropped
//   stamp at enqueue/mint), capped oldest-first by enforceCivilianManifestPayloadCap.
// - The loot magnet and thrown-explosive fuse enumerate a snapshot scratch lane and
//   re-check `alive` live per row, so a body destroyed mid-pass (collection, slam
//   listener) is skipped once and never double-processed; no row is skipped by splice.
// - Escort-down sweep dispatch claims pods sequentially through the WeakMap errand book
//   (byPod), so the claimant of each pod is the first eligible hunter in live order.
// - Causal survivor pods resolve in _tickCausal in ascending entity-id order: expiry is
//   checked before rescue-hull boarding, and a hull already carrying an in_transit
//   survivor refuses a second board in the same pass.
// - Custody contact gating is field-ordered: player > claimant > outlaw > spill-noticed
//   block > owner (pickupCustodyAllowsCollector), plus the pallet-jack runtime receipt.
import assert from 'node:assert/strict';
import test from 'node:test';

import { COMMODITY_BY_ID } from '../src/data/commodities.js';
import { createBus } from '../src/core/eventBus.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import {
  CIVILIAN_MANIFEST_PAYLOAD_TYPE,
  JETTISONED_CARGO_PAYLOAD_TYPE,
  lootShards,
} from '../src/systems/lootShards.js';
import {
  lootSweepOnEscortDown,
  lootSweepPickupCollected,
  sweepStaleLootSweeps,
  tickLootSweeps,
} from '../src/ai/lootSweep.js';
import {
  CAUSAL_SURVIVOR_PAYLOAD_TYPE,
  enforceCausalSurvivorPodCap,
  survivorPod,
} from '../src/systems/survivorPod.js';
import {
  isPalletJackClampedPickup,
  pickupCustodyAllowsCollector,
  registerPalletJackClamp,
} from '../src/core/pickupCustody.js';
import { salvage } from '../src/systems/salvage.js';
import { zonesForSector } from '../src/data/sectorZones.js';
import { SECTORS } from '../src/data/sectors.js';

// ---------------------------------------------------------------------------
// lootShards boot (hand state, real bus + real system listeners)
// ---------------------------------------------------------------------------

function lootBoot() {
  const bus = createBus();
  const impulses = [];
  const drops = [];
  const manifests = [];
  const state = {
    mode: 'flight',
    tick: 100,
    simTime: 100,
    playerId: 1,
    meta: { seed: 4242 },
    nextEntityId: 1000,
    entities: new Map(),
    entityList: [],
    world: { currentSectorId: 'sector_tethys_junction' },
    player: {},
  };
  function add(entity) {
    state.entities.set(entity.id, entity);
    state.entityList.push(entity);
    return entity;
  }
  const player = add({
    id: 1, type: 'ship', team: 0, alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 12, mass: 100,
    hull: 200, hullMax: 200, data: {}, flags: {},
  });
  const helpers = {
    combatPhysics: {
      applyImpulse(req) { impulses.push(req); return true; },
    },
  };
  lootShards.init({ state, bus, helpers, registry: null });
  bus.emit('game:newGame'); // reset magnet/fuse transient latches on the singleton
  bus.on('economy:grantCredits', (p) => drops.push(p));
  bus.on('loot:manifestPayload', (p) => manifests.push(p));

  function hostileVictim(id, defId, mass, pos, vel, extraData = {}) {
    return add({
      id, type: 'ship', team: 1, factionId: 'faction_reach', alive: true,
      pos: { ...pos }, vel: { ...vel }, radius: 10, mass,
      hull: 50, hullMax: 50,
      data: { defId, combat: { targetId: 1 }, ...extraData },
      flags: {},
    });
  }
  function killHostile(victim, { killerId = 1 } = {}) {
    victim.alive = false;
    bus.emit('entity:killed', {
      id: victim.id, killerId, type: 'ship',
      pos: { ...victim.pos }, vel: { ...victim.vel },
      targetHostileToPlayer: true,
    });
  }
  return { state, bus, player, helpers, impulses, drops, manifests, add, hostileVictim, killHostile };
}

// Seeded literals derived from base code at seed 4242 (stateless per-victim stream:
// hash32(seed, 'loot_shards_reward_v3', 'ship:entity:<id>') -> rollKillRewardItems).
// Victim 101 light (wasp_fighter), 102 medium (corvette_brawler), 103 heavy (gunship),
// 104 ace (named_ace + named), 105 light — see killRewards recipes.
const EXPECTED_101 = [
  { commodityId: 'cmdty_scrap_metal', qty: 18 }, { commodityId: 'cmdty_scrap_metal', qty: 17 },
  { commodityId: 'cmdty_scrap_metal', qty: 17 }, { commodityId: 'cmdty_scrap_metal', qty: 18 },
  { commodityId: 'cmdty_salvage_electronics', qty: 5 }, { commodityId: 'cmdty_alloys', qty: 3 },
  { kind: 'credit_chip', credits: 40, amount: 40, grantReason: 'kill:credit_chip:ent:101:0' },
];
const EXPECTED_102 = [
  { commodityId: 'cmdty_scrap_metal', qty: 16 }, { commodityId: 'cmdty_scrap_metal', qty: 15 },
  { commodityId: 'cmdty_scrap_metal', qty: 15 }, { commodityId: 'cmdty_salvage_electronics', qty: 4 },
  { commodityId: 'cmdty_salvage_electronics', qty: 5 }, { commodityId: 'cmdty_alloys', qty: 3 },
  { commodityId: 'cmdty_alloys', qty: 5 }, { commodityId: 'cmdty_munitions', qty: 4 },
  { kind: 'credit_chip', credits: 82, amount: 82, grantReason: 'kill:credit_chip:ent:102:0' },
  { kind: 'credit_chip', credits: 74, amount: 74, grantReason: 'kill:credit_chip:ent:102:1' },
];
const EXPECTED_103 = [
  { commodityId: 'cmdty_scrap_metal', qty: 19 }, { commodityId: 'cmdty_scrap_metal', qty: 22 },
  { commodityId: 'cmdty_scrap_metal', qty: 21 }, { commodityId: 'cmdty_salvage_electronics', qty: 5 },
  { commodityId: 'cmdty_salvage_electronics', qty: 8 }, { commodityId: 'cmdty_alloys', qty: 5 },
  { commodityId: 'cmdty_alloys', qty: 4 }, { commodityId: 'cmdty_munitions', qty: 3 },
  { commodityId: 'cmdty_munitions', qty: 5 }, { commodityId: 'cmdty_comp_hullplate', qty: 2 },
  { kind: 'credit_chip', credits: 113, amount: 113, grantReason: 'kill:credit_chip:ent:103:0' },
  { kind: 'credit_chip', credits: 137, amount: 137, grantReason: 'kill:credit_chip:ent:103:1' },
  { kind: 'credit_chip', credits: 115, amount: 115, grantReason: 'kill:credit_chip:ent:103:2' },
];
const EXPECTED_104 = [
  { commodityId: 'cmdty_scrap_metal', qty: 23 }, { commodityId: 'cmdty_scrap_metal', qty: 19 },
  { commodityId: 'cmdty_salvage_electronics', qty: 6 }, { commodityId: 'cmdty_salvage_electronics', qty: 8 },
  { commodityId: 'cmdty_alloys', qty: 7 }, { commodityId: 'cmdty_alloys', qty: 7 },
  { commodityId: 'cmdty_munitions', qty: 6 }, { commodityId: 'cmdty_classified_salvage', qty: 2 },
  { commodityId: 'cmdty_quantum_cores', qty: 1 },
  { kind: 'credit_chip', credits: 307, amount: 307, grantReason: 'kill:credit_chip:ent:104:0' },
  { kind: 'credit_chip', credits: 384, amount: 384, grantReason: 'kill:credit_chip:ent:104:1' },
  { kind: 'credit_chip', credits: 227, amount: 227, grantReason: 'kill:credit_chip:ent:104:2' },
];
const EXPECTED_105 = [
  { commodityId: 'cmdty_scrap_metal', qty: 13 }, { commodityId: 'cmdty_scrap_metal', qty: 13 },
  { commodityId: 'cmdty_scrap_metal', qty: 15 }, { commodityId: 'cmdty_scrap_metal', qty: 18 },
  { commodityId: 'cmdty_salvage_electronics', qty: 5 }, { commodityId: 'cmdty_alloys', qty: 3 },
  { kind: 'credit_chip', credits: 82, amount: 82, grantReason: 'kill:credit_chip:ent:105:0' },
];

// Price the historical fixtures independently. The new fee preserves the old full-hold
// cash value without exposing the player to a roll for gear or commodities.
function fullHoldValue(items) {
  return items.reduce((sum, item) => sum + (item.credits ??
    Math.max(1, Math.floor(item.qty * COMMODITY_BY_ID.get(item.commodityId).basePrice * 0.08))), 0);
}

test('mass-kill storm: exact seeded recovery pay per victim, order-independent (R079/F)', () => {
  const specs = [
    [101, 'wasp_fighter', 12, EXPECTED_101, {}],
    [102, 'corvette_brawler', 40, EXPECTED_102, {}],
    [103, 'gunship', 80, EXPECTED_103, {}],
    [104, 'named_ace', 80, EXPECTED_104, { named: true }],
    [105, 'wasp_fighter', 12, EXPECTED_105, {}],
  ];
  for (const reverse of [false, true]) {
    const t = lootBoot();
    const victims = specs.map(([id, defId, mass], i) => t.hostileVictim(
      id, defId, mass, { x: 1000 + i * 100, z: -50 * i }, { x: i + 1, z: -(i + 1) },
      specs[i][4],
    ));
    const ordered = reverse ? [...victims].reverse() : victims;
    for (const v of ordered) t.killHostile(v);
    assert.equal(t.drops.length, 5, 'one burst per player kill, no dup or loss in the storm');
    assert.deepEqual(
      t.drops.map((d) => d.amount),
      ordered.map((v) => fullHoldValue(specs.find((s) => s[0] === v.id)[3])),
      reverse ? 'reversed kill order emits the same per-victim literals reversed' : 'kill order emits the seeded literals in order',
    );
    for (let i = 0; i < t.drops.length; i++) {
      const v = ordered[i];
      assert.deepEqual(t.drops[i].killReward.pos, { ...v.pos, y: 0 });
      assert.deepEqual(t.drops[i].killReward.vel, v.vel);
      assert.equal(t.drops[i].killReward.victimId, v.id);
      assert.equal(t.drops[i].reason, 'kill:recovery');
    }
    // Claimant gate: a non-player killer and a mission hull pay no burst.
    const npcKill = t.hostileVictim(106, 'wasp_fighter', 12, { x: 0, z: 900 }, { x: 0, z: 0 });
    t.killHostile(npcKill, { killerId: 999 });
    const missionHull = t.hostileVictim(107, 'gunship', 80, { x: 0, z: 950 }, { x: 0, z: 0 }, { missionId: 'm_x15' });
    t.killHostile(missionHull);
    assert.equal(t.drops.length, 5, 'NPC kill and mission hull emit no shard burst');
  }
});

test('civilian manifest storm: one payload per hull, cap evicts oldest, replay pays no second pod', () => {
  const t = lootBoot();
  const victims = [];
  for (let n = 1; n <= 8; n++) {
    const id = 200 + n;
    victims.push(t.add({
      id, type: 'ship', team: 1, factionId: 'faction_free', alive: true,
      pos: { x: n * 300, z: 400 }, vel: { x: 0, z: 0 }, radius: 14, mass: 160,
      hull: 60, hullMax: 60,
      data: {
        cargoManifest: {
          manifestId: `mf_${id}`, ownerId: 'wr_owner_1',
          lines: [
            { commodityId: 'cmdty_scrap_metal', qty: n },
            { commodityId: 'cmdty_alloys', qty: 2 },
          ],
        },
      },
      flags: {},
    }));
  }
  for (const v of victims) {
    v.alive = false;
    t.bus.emit('entity:killed', {
      id: v.id, killerId: 77, type: 'ship',
      pos: { ...v.pos }, vel: { ...v.vel }, targetHostileToPlayer: false,
    });
  }
  assert.equal(t.manifests.length, 8, 'one manifest payload minted per hull death');
  assert.ok(victims.every((v) => v.data.manifestPayloadDropped === true), 'every hull carries the one-pod stamp');
  const live = t.state.entityList.filter((e) => e.alive !== false
    && e.type === 'payload' && e.data && e.data.payloadType === CIVILIAN_MANIFEST_PAYLOAD_TYPE);
  // Cap 6, same-tick peers evict by id before the just-spawned body: victims 201/202 go.
  assert.deepEqual(live.map((e) => e.data.sourceVictimId).sort((a, b) => a - b),
    [203, 204, 205, 206, 207, 208], 'cap keeps the six newest manifest bodies');
  for (const pod of live) {
    const n = pod.data.sourceVictimId - 200;
    assert.deepEqual(pod.data.salvagePool,
      { cmdty_scrap_metal: n, cmdty_alloys: 2 }, `pod for victim ${pod.data.sourceVictimId} carries its manifest pool`);
  }
  // Replayed kill for the newest hull: the stamp refuses a second mint.
  const last = victims[7];
  t.bus.emit('entity:killed', {
    id: last.id, killerId: 77, type: 'ship',
    pos: { ...last.pos }, vel: { ...last.vel }, targetHostileToPlayer: false,
  });
  assert.equal(t.manifests.length, 8, 'replayed entity:killed mints no second payload');
});

// ---------------------------------------------------------------------------
// Magnet + fuse enumeration passes: destruction mid-pass (B/C) + fuse latch (G)
// ---------------------------------------------------------------------------

function jettisonPod(t, id, pos, commodityId = 'cmdty_scrap_metal', amount = 5) {
  return t.add({
    id, type: 'payload', alive: true, pos: { ...pos }, vel: { x: 0, z: 0 },
    radius: 3, mass: 20, hull: 100, hullMax: 100,
    physicsBody: { mass: 20 },
    data: {
      payloadType: JETTISONED_CARGO_PAYLOAD_TYPE, kind: 'cargo',
      commodityId, amount, jettisonedCargo: true,
    },
    flags: { persistent: true },
  });
}

test('magnet pass: a pod collected mid-enumeration is skipped once, neighbours still pulled once each', () => {
  const t = lootBoot();
  t.player.data.derived = { lootMagnetRange: 500 };
  const captured = [];
  t.bus.on('loot:magnetCaptured', (p) => captured.push(p));
  const p1 = jettisonPod(t, 301, { x: 100, z: 0 });
  const p2 = jettisonPod(t, 302, { x: 200, z: 0 });
  const p3 = jettisonPod(t, 303, { x: 300, z: 0 });
  // Collection retires p2 synchronously during p1's impulse — the enumeration hazard.
  let retired = false;
  t.helpers.combatPhysics.applyImpulse = (req) => {
    t.impulses.push(req);
    if (req.entityId === p1.id && !retired) {
      retired = true;
      p2.alive = false;
      t.state.entities.delete(p2.id);
      t.state.entityList.splice(t.state.entityList.indexOf(p2), 1);
    }
    return true;
  };
  lootShards._pullLootWithMagnet(1 / 60, t.state);
  assert.deepEqual(t.impulses.map((r) => r.entityId), [301, 303],
    'destroyed pod gets no impulse; the following pod is not skipped by the splice');
  assert.deepEqual(captured.map((p) => p.podId), [301, 303], 'one capture beat per live pod');
  // Next tick: p1/p3 pulled again (gravity continues), capture beats stay exactly-once.
  lootShards._pullLootWithMagnet(1 / 60, t.state);
  assert.deepEqual(t.impulses.map((r) => r.entityId), [301, 303, 301, 303]);
  assert.deepEqual(captured.map((p) => p.podId), [301, 303], 'magnet capture dedupe holds across ticks');
});

test('thrown-fuse storm: slam listener destroying the next fuse pod mid-pass prevents its detonation', () => {
  const t = lootBoot();
  const enemy = t.add({
    id: 50, type: 'ship', team: 1, alive: true,
    pos: { x: 20, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, mass: 80,
    hull: 100, hullMax: 100, data: {}, flags: {},
  });
  t.player.pos = { x: -500, z: 0 };
  const fuseA = jettisonPod(t, 311, { x: 0, z: 0 }, 'cmdty_munitions', 4);
  const fuseB = jettisonPod(t, 312, { x: 10, z: 0 }, 'cmdty_munitions', 4);
  const slams = [];
  t.bus.on('cargo:volatileSlam', (p) => {
    slams.push(p);
    if (p.podId === fuseA.id) {
      fuseB.alive = false;
      t.state.entities.delete(fuseB.id);
      t.state.entityList.splice(t.state.entityList.indexOf(fuseB), 1);
    }
  });
  t.bus.emit('massline:throw', { payloadId: fuseA.id });
  t.bus.emit('massline:throw', { payloadId: fuseB.id });
  lootShards._tickThrownExplosiveFuse(t.state);
  assert.equal(fuseA.data.volatileDetonated, true, 'first fuse pod detonates on the adjacent enemy');
  assert.notEqual(fuseB.data.volatileDetonated, true, 'pod destroyed mid-pass never detonates');
  assert.deepEqual(slams.map((s) => s.podId), [311], 'exactly one slam from the storm pass');
  assert.ok(t.impulses.some((r) => r.entityId === enemy.id), 'blast impulse reaches the enemy hull');
  // A second pass cannot re-detonate the spent pod.
  lootShards._tickThrownExplosiveFuse(t.state);
  assert.deepEqual(slams.map((s) => s.podId), [311], 'spent fuse stays spent');
});

test('fuse quiet latch: empty payload fields stop the per-tick walk until a throw wakes it (G)', () => {
  const t = lootBoot();
  for (let n = 0; n < 40; n++) jettisonPod(t, 400 + n, { x: 5000 + n * 100, z: 5000 });
  t.state.tick = 200;
  lootShards._tickThrownExplosiveFuse(t.state);
  assert.equal(t.state.lootShardsRuntime?.fuseQuietLatched, true,
    'first empty pass arms the latch (fails on the pre-latch shape, which never publishes it)');
  t.state.tick = 210;
  lootShards._tickThrownExplosiveFuse(t.state);
  assert.equal(t.state.lootShardsRuntime?.fuseQuietLatched, true, 'latched passes skip the payload walk');
  // A throw is the sole fuse-stamp writer and must wake the latch at once.
  const pod = jettisonPod(t, 390, { x: 0, z: 0 }, 'cmdty_munitions', 2);
  t.bus.emit('massline:throw', { payloadId: pod.id });
  t.state.tick = 211;
  lootShards._tickThrownExplosiveFuse(t.state);
  assert.equal(t.state.lootShardsRuntime?.fuseQuietLatched, false,
    'an eligible fuse pod disarms the latch on the very next pass');
  assert.notEqual(pod.data.volatileDetonated, true, 'no victim in proximity: fuse waits, unspent');
});

// ---------------------------------------------------------------------------
// Loot sweep storm: sequential claims, exact-once collection, mid-pass loss
// ---------------------------------------------------------------------------

function sweepBoot(hunterCount = 7) {
  const bus = createBus();
  const state = {
    mode: 'flight',
    tick: 6000,
    simTime: 100,
    playerId: 1,
    meta: { seed: 4242 },
    entities: new Map(),
    entityList: [],
    world: { currentSectorId: 'sector_tethys_junction' },
    player: { tether: { active: false, targetId: null } },
  };
  function add(entity) {
    state.entities.set(entity.id, entity);
    state.entityList.push(entity);
    return entity;
  }
  add({
    id: 1, type: 'ship', team: 0, alive: true,
    pos: { x: -1000, z: 0 }, vel: { x: 0, z: 0 }, radius: 12, mass: 100,
    hull: 200, hullMax: 200, data: {}, flags: {},
  });
  const ctx = { state, bus, helpers: { voice: { say() { return true; } } } };
  const hunters = [];
  for (let i = 0; i < hunterCount; i++) {
    hunters.push(add({
      id: 11 + i, type: 'ship', team: 1, factionId: 'faction_reach', alive: true,
      pos: { x: i * 100, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, mass: 80,
      hull: 100, hullMax: 100,
      data: {
        ai: { archetype: 'pirate_raider', fsm: 'attack', roe: 'weapons_free' },
        combat: { targetId: null, lockTarget: null },
      },
      flags: {},
    }));
  }
  function loosePod(id, pos, amount) {
    return add({
      id, type: 'payload', alive: true, pos: { ...pos }, vel: { x: 0, z: 0 },
      radius: 6, mass: 30, hull: 50, hullMax: 50,
      data: {
        kind: 'cargo', commodityId: 'cmdty_alloys', amount,
        jettisonedCargo: true, ownerId: 'civilian_hauler_1',
      },
      flags: {},
    });
  }
  const live = {
    id: 'live_x15',
    ids: hunters.map((h) => h.id),
    roles: Object.fromEntries(hunters.map((h) => [h.id, 'raider'])),
  };
  return { state, bus, ctx, add, hunters, live, loosePod };
}

test('escort-down storm: first eligible hunter in order claims each pod exactly once, cap stops the seventh', () => {
  const t = sweepBoot(7);
  const podA = t.loosePod(21, { x: 10, z: 0 }, 7);
  const podB = t.loosePod(22, { x: 190, z: 0 }, 5);
  const dispatched = lootSweepOnEscortDown(t.ctx, t.live, 'faction_reach');
  // Derived by hand from nearestSweepPod order (live.ids order, byPod claim-once):
  // h11 (x0) -> podA (d10); h12 (x100) -> podB (podA claimed, d90); h13..h16 scan; maxErrands=6 stops h17.
  assert.equal(dispatched, 6, 'maxErrands caps the burst at six sweeps');
  const [h1, h2, h3, , , , h7] = t.hunters;
  assert.equal(h1.data.ai.lootSweep.podId, podA.id, 'first hunter claims the nearest pod');
  assert.equal(h1.data.ai.activity.reason, 'loot_sweep:seek');
  assert.equal(h1.data.ai.activity.targetId, podA.id);
  assert.equal(h2.data.ai.lootSweep.podId, podB.id, 'second hunter takes the next unclaimed pod, never the claimed one');
  assert.equal(h2.data.ai.activity.targetId, podB.id);
  assert.equal(h3.data.ai.lootSweep.phase, 'scan', 'later hunters hold scan once every pod is claimed');
  assert.equal(h3.data.ai.lootSweep.podId, null);
  assert.equal(h7.data.ai.lootSweep, undefined, 'seventh hunter never dispatched past the cap');

  // Collection receipt: booked exactly once; a replayed receipt is refused in leave phase.
  const receipt = { pickupId: podA.id, collectorId: h1.id, kind: 'cargo', commodityId: 'cmdty_alloys', amount: 7 };
  assert.equal(lootSweepPickupCollected(t.ctx, receipt), true);
  assert.equal(receipt.acceptedAmount, 7);
  assert.deepEqual(h1.data.ai.stolenLoot.lines, [{ commodityId: 'cmdty_alloys', qty: 7 }]);
  assert.equal(h1.data.ai.lootSweep.phase, 'leave', 'a loaded sweeper runs the leave leg');
  const replay = { ...receipt };
  assert.equal(lootSweepPickupCollected(t.ctx, replay), false, 'replayed collection writes no second receipt');
  assert.deepEqual(h1.data.ai.stolenLoot.lines, [{ commodityId: 'cmdty_alloys', qty: 7 }], 'hold unchanged after replay');
});

test('sweep tick: pod destroyed mid-pass drops the claim and rescans without touching claimed freight', () => {
  const t = sweepBoot(3);
  const podA = t.loosePod(21, { x: 10, z: 0 }, 7);
  const podB = t.loosePod(22, { x: 190, z: 0 }, 5);
  lootSweepOnEscortDown(t.ctx, t.live, 'faction_reach');
  const h2 = t.hunters[1];
  assert.equal(h2.data.ai.lootSweep.podId, podB.id);
  podB.alive = false;
  t.state.entities.delete(podB.id);
  t.state.entityList.splice(t.state.entityList.indexOf(podB), 1);
  t.state.simTime += 1;
  tickLootSweeps(t.ctx);
  assert.equal(h2.data.ai.lootSweep.podId, null, 'destroyed claim is released on the next sweep tick');
  assert.equal(h2.data.ai.activity.reason, 'loot_sweep:scan', 'hunter rescans the remaining (claimed) field');
  assert.equal(t.hunters[0].data.ai.lootSweep.podId, podA.id, 'the surviving claim is untouched by the rescan');
  // save:loaded orphan sweep releases every stamp and restores posture.
  assert.equal(sweepStaleLootSweeps(t.state), 3, 'all three stamps swept');
  assert.ok(t.hunters.every((h) => !h.data.ai.lootSweep), 'no phantom doctrine survives the sweep');
});

// ---------------------------------------------------------------------------
// Survivor pods: rescue-hull boarding storm + expiry adjacency + cap custody
// ---------------------------------------------------------------------------

function podBoot() {
  const bus = createBus();
  const state = {
    mode: 'flight',
    tick: 1800,
    simTime: 30,
    playerId: 1,
    meta: { seed: 9001 },
    nextEntityId: 500,
    entities: new Map(),
    entityList: [],
    world: { currentSectorId: 'sector_tethys_junction' },
    player: { tether: { active: false, targetId: null } },
    traffic: { freighters: [] },
    factions: {},
    story: { flags: {} },
    ui: {},
  };
  function add(entity) {
    state.entities.set(entity.id, entity);
    state.entityList.push(entity);
    return entity;
  }
  const player = add({
    id: 1, type: 'ship', team: 0, alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 12, mass: 100,
    hull: 200, hullMax: 200, data: {}, flags: {},
  });
  survivorPod.init({ state, bus, helpers: {}, registry: null });
  function addCausalPod(id, pos, expireAt, memoryId) {
    return add({
      id, type: 'payload', alive: true, pos: { ...pos }, vel: { x: 0, z: 0 },
      radius: 5, mass: 24, hull: 40, hullMax: 40,
      data: {
        payloadType: CAUSAL_SURVIVOR_PAYLOAD_TYPE,
        tetherRole: 'survivor_pod',
        survivorPodCausal: {
          entityId: id, victimId: 900 + id, sectorId: 'sector_tethys_junction',
          factionId: 'faction_mts', memoryId, phase: 'adrift',
          ejectedAt: 20, expireAt, resolved: false,
        },
      },
      flags: { persistent: true },
    });
  }
  function addRescueHull(id, pos, worldRecordId) {
    const hull = add({
      id, type: 'ship', team: 2, factionId: 'faction_scn', alive: true,
      pos: { ...pos }, vel: { x: 0, z: 0 }, radius: 14, mass: 160,
      hull: 100, hullMax: 100,
      data: { trafficRole: 'rescue', worldRecordId },
      flags: {},
    });
    state.traffic.freighters.push({ id, role: 'rescue', carryingSurvivor: false });
    return hull;
  }
  return { state, bus, player, add, addCausalPod, addRescueHull };
}

test('rescue-hull storm: first pod boards the sole ambulance, second stays adrift (no double claim)', () => {
  const t = podBoot();
  const hull = t.addRescueHull(61, { x: 1005, z: 0 }, 'wr_rescue_1');
  const p1 = t.addCausalPod(71, { x: 1000, z: 0 }, 130, 'mem_p1');
  const p2 = t.addCausalPod(72, { x: 1010, z: 0 }, 130, 'mem_p2');
  survivorPod.update(0, t.state);
  const receipts = t.state.survivorPod.causal.receipts;
  assert.equal(receipts.length, 1, 'one custody receipt for the whole storm pass');
  assert.equal(receipts[0].outcome, 'in_transit');
  assert.equal(receipts[0].entityId, p1.id, 'lowest entity id boards first (keys order is ascending)');
  assert.equal(receipts[0].carrierWorldRecordId, hull.data.worldRecordId);
  assert.equal(t.state.entities.get(p1.id), undefined, 'boarded pod retired from the world');
  assert.equal(t.state.entities.get(p2.id), p2, 'second pod stays adrift: hull berth already taken');
  // Adjacent tick: still exactly one receipt, pod still adrift (exact-once boarding).
  survivorPod.update(0, t.state);
  assert.equal(t.state.survivorPod.causal.receipts.length, 1);
  assert.equal(t.state.entities.get(p2.id), p2);
});

test('pod expiry adjacency: claimable before expireAt, abandoned at expireAt even with a rescuer alongside', () => {
  // t = expireAt - 1 with a rescuer in claim radius: boards (expiry branch not yet taken).
  const early = podBoot();
  early.addRescueHull(61, { x: 1005, z: 0 }, 'wr_rescue_1');
  early.addCausalPod(71, { x: 1000, z: 0 }, 130, 'mem_early');
  early.state.simTime = 129;
  survivorPod.update(0, early.state);
  assert.equal(early.state.survivorPod.causal.receipts[0]?.outcome, 'in_transit',
    'one second before expiry the rescue claim wins');

  // t = expireAt exactly: _tickCausal resolves abandoned before the rescue check.
  const late = podBoot();
  late.addRescueHull(61, { x: 1005, z: 0 }, 'wr_rescue_1');
  const pod = late.addCausalPod(71, { x: 1000, z: 0 }, 130, 'mem_late');
  late.state.simTime = 130;
  survivorPod.update(0, late.state);
  const receipts = late.state.survivorPod.causal.receipts;
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].outcome, 'abandoned', 'at expireAt the pod is abandoned, never boarded');
  assert.equal(receipts[0].reason, 'ttl_expired');
  assert.equal(late.state.entities.get(pod.id), undefined, 'expired pod retired');
});

test('pod cap storm: adrift-custody pod is protected, next oldest is evicted instead', () => {
  const t = podBoot();
  for (let n = 0; n < 5; n++) t.addCausalPod(81 + n, { x: n * 100, z: 0 }, 9999, `mem_cap_${81 + n}`);
  t.state.survivorPod.causal.receipts.push({ id: 'mem_cap_81', outcome: 'adrift', entityId: 81 });
  const removed = enforceCausalSurvivorPodCap(t.state, t.bus, 4, null);
  assert.equal(removed, 1, 'exactly the over-cap excess is removed');
  const liveIds = t.state.entityList
    .filter((e) => e.alive !== false && e.data?.payloadType === CAUSAL_SURVIVOR_PAYLOAD_TYPE)
    .map((e) => e.id)
    .sort((a, b) => a - b);
  assert.deepEqual(liveIds, [81, 83, 84, 85],
    'protected adrift pod 81 survives; pod 82 (next oldest) pays the cap');
});

// ---------------------------------------------------------------------------
// Pickup custody gate: claimant/owner/outlaw order + pallet receipt
// ---------------------------------------------------------------------------

test('custody gate: field order player > claimant > outlaw > spill block > owner; pallet clamp vetoes all', () => {
  const lawful = (id, extra = {}) => ({
    id, type: 'ship', data: { trafficRole: 'hauler', ...extra },
  });
  const owned = { data: { ownerId: 'wr_owner' } };
  assert.equal(pickupCustodyAllowsCollector({ data: {} }, lawful(9), 1), true, 'free loot: legacy any-hull contract');
  assert.equal(pickupCustodyAllowsCollector(owned, lawful(9, { worldRecordId: 'wr_owner' }), 1), true, 'titled owner collects');
  assert.equal(pickupCustodyAllowsCollector(owned, lawful(9), 1), false, 'stranger lawful hull bounces off');
  assert.equal(pickupCustodyAllowsCollector(
    { data: { salvorClaimedBy: 'salvor_1' } }, lawful(9, { salvorClaimId: 'salvor_1' }), 1,
  ), true, 'salvor claimant collects');
  assert.equal(pickupCustodyAllowsCollector(owned, lawful(9, { trafficRole: 'pirate_runner' }), 1), true,
    'outlaw-role hull takes custody freight (raider_secured path)');
  const spilled = { data: { ownerId: 'wr_owner', spillNoticed: true } };
  assert.equal(pickupCustodyAllowsCollector(spilled, lawful(9, { worldRecordId: 'wr_owner' }), 1), false,
    'carrier that lost spilled freight cannot vacuum it back');
  assert.equal(pickupCustodyAllowsCollector(spilled, lawful(9, { trafficRole: 'raider' }), 1), true,
    'outlaw check precedes the spill block');
  assert.equal(pickupCustodyAllowsCollector(spilled, lawful(1), 1), true, 'player is never gated here');
  assert.equal(pickupCustodyAllowsCollector(
    owned, { id: 20, type: 'drone', ownerId: 'wr_owner', data: {} }, 1,
  ), true, 'drone inherits its owner hull title');

  const pickup = { id: 30, alive: true, occupantGeneration: 3, data: { ownerId: 'wr_owner' } };
  const carrier = { id: 31, alive: true, occupantGeneration: 7, data: {} };
  const release = registerPalletJackClamp(pickup, carrier, () => true);
  assert.equal(isPalletJackClampedPickup(pickup), true);
  assert.equal(pickupCustodyAllowsCollector(pickup, lawful(9, { worldRecordId: 'wr_owner' }), 1), false,
    'live pallet clamp vetoes even the owner');
  release();
  assert.equal(isPalletJackClampedPickup(pickup), false);
  assert.equal(pickupCustodyAllowsCollector(pickup, lawful(9, { worldRecordId: 'wr_owner' }), 1), true,
    'released clamp restores the custody answer');
});

// ---------------------------------------------------------------------------
// Salvage plan storm: recovery claimant wins first-row; field source uses first point
// ---------------------------------------------------------------------------

test('salvage plan: recovery row claims its point offered, duplicate rows lose, field source names first point', () => {
  // Pick the first sector/zone whose seeded scatter rolls at least one point at seed 1234,
  // deriving the count with the same draws _planForSectorSteps makes (rng call 1 per zone).
  const seed = 1234;
  let chosen = null;
  for (const sec of SECTORS) {
    const zones = zonesForSector(sec.id).filter((z) => z && z.type === 'derelict_field' && z.center);
    for (const zone of zones) {
      const rng = mulberry32(hash32(seed, sec.id, zone.id, 'salvage'));
      const count = Math.min(2, Math.round(rng() * (2 + 0.4)));
      if (count >= 1 && !zone.salvageCutterSource) { chosen = { sectorId: sec.id, zone }; break; }
    }
    if (chosen) break;
  }
  assert.ok(chosen, 'a derelict zone rolls a point at the test seed');

  const bus = createBus();
  const state = {
    mode: 'flight', tick: 10, simTime: 10, playerId: 1, meta: { seed },
    entities: new Map(), entityList: [], factions: {},
    world: { currentSectorId: chosen.sectorId },
    player: {},
    recoveryEncounters: {
      records: {
        rec_first: { id: 'rec_first', salvagePointId: `${chosen.zone.id}:sal0` },
        rec_second: { id: 'rec_second', salvagePointId: `${chosen.zone.id}:sal0` },
      },
    },
  };
  let nextId = 5000;
  const fieldSources = [];
  bus.on('wreckField:source', (p) => fieldSources.push(p));
  const helpers = {
    hash32,
    mulberry32,
    spawnEntity(spec) {
      const entity = {
        id: nextId++, type: spec.type, alive: true,
        pos: { ...spec.pos }, vel: spec.vel ? { ...spec.vel } : { x: 0, z: 0 },
        radius: spec.radius, mass: spec.mass, hull: spec.hull,
        data: { ...(spec.data || {}) }, flags: spec.flags || {},
      };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  salvage.init({ state, bus, helpers, registry: null });
  salvage._planForSector(chosen.sectorId);

  const point = state.salvage.points.find((p) => p.id === `${chosen.zone.id}:sal0`);
  assert.ok(point, 'planned point exists');
  assert.equal(point.offered, true, 'recovery-owned point is reserved offered at placement');
  assert.equal(point.recoveryEncounterId, 'rec_first', 'first recovery row in record order is the claimant');
  const src = fieldSources.find((p) => p.zoneId === chosen.zone.id);
  assert.ok(src, 'wreck field source published for the zone');
  assert.deepEqual(src.pos, point.pos, 'field source names the first planned point of the zone');
  assert.equal(state.salvage.plannedSectorId, chosen.sectorId);
});

test('a primed pod entering an idle sector wakes fuse detection on its first tick', () => {
  const t = lootBoot();
  t.player.pos = { x: -500, z: 0 };
  t.add({ id: 50, type: 'ship', team: 1, alive: true, pos: { x: 20, z: 0 },
    vel: { x: 0, z: 0 }, radius: 10, mass: 80, hull: 100, hullMax: 100, data: {}, flags: {} });
  lootShards._tickThrownExplosiveFuse(t.state);
  const pod = jettisonPod(t, 311, { x: 0, z: 0 }, 'cmdty_munitions', 4);
  pod.data.playerThrownFuse = true;
  t.bus.emit('entity:spawned', { entity: pod });
  lootShards._tickThrownExplosiveFuse(t.state);
  assert.equal(pod.data.volatileDetonated, true);
});
