// X19 — boss encounter spikes (absorbs R123, R214, R533).
//
// Consolidated within one unchanged encounter phase, with base-derivable pins:
//   swarmBossTricks: wing membership moves on spawn/kill receipts instead of a
//     full entity-list sweep per receipt; a discovery sweep that found nobody
//     is not repeated while the entity list is unchanged (the post-death scan).
//   capitalBossEncounters: one sorted fight-id snapshot drives both update
//     loops; the act-1 screen wing is resolved once per encounter (static
//     data) while fight liveness is still read live on every call.
//   capitalBossRuntime: NO_CHANGE — seatSwarmBreak builds its obstacle field
//     once per death and reuses it across seating attempts; tickBosses and the
//     swarm-rites kill listener each enumerate the <=16 fight records once per
//     tick/event, never per boss or per item.
//
// Every expectation below is hand-derived from the pre-change lines cited in
// each test; attack timing and completion are pinned at the same tick/clock
// the base rules produce.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { swarmBossTricks, activeSwarmBossBody } from '../src/systems/swarmBossTricks.js';
import {
  createCapitalBossEncounters,
  observeCapitalBody,
} from '../src/systems/capitalBossEncounters.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import {
  CORSAIR_WING_BREAK_TICKS,
  YARDMASTER_STAGGER_TICKS,
} from '../src/data/swarmBossTricks.js';
import { requireCapitalBossEncounter } from '../src/data/encounters/capital-boss.js';

const DT = 1 / 60;

// ---------------------------------------------------------------------------
// swarmBossTricks hand-state harness (same seams as swarm-boss-tricks.test.mjs:
// run:wavePlanned arms the trick, save:loaded re-arms from the live bodies).
// ---------------------------------------------------------------------------

function tricksFixture(t, wave) {
  const raw = createBus();
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit: raw.emit.bind(raw),
  };
  const events = [];
  for (const ev of ['swarmBoss:formationBroken', 'swarmBoss:formationReformed',
    'swarmBoss:trickArmed', 'swarmBoss:stagger', 'swarmBoss:chunks']) {
    bus.on(ev, (p) => events.push({ ev, p }));
  }
  const state = {
    tick: 0,
    simTime: 0,
    playerId: 42,
    entities: new Map(),
    entityList: [],
    combat: { attachments: { byId: {} } },
    run: { kind: 'survival', phase: 'active', ruleset: SWARM_RULESET, wave },
    rng: () => 0.5,
  };
  const player = {
    id: 42, alive: true, type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    hull: 200, hullMax: 200, radius: 10, data: {},
  };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  let nextChunkId = 5000;
  const helpers = {
    spawnEntity(spec) {
      const entity = {
        ...spec, id: nextChunkId++, alive: true,
        pos: { ...spec.pos }, vel: spec.vel ? { ...spec.vel } : { x: 0, z: 0 },
      };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const tricks = Object.create(swarmBossTricks);
  tricks.init({ state, bus, helpers });
  t.after(() => tricks.destroy());
  const step = (n = 1) => {
    for (let i = 0; i < n; i += 1) {
      state.tick += 1;
      state.simTime += DT;
      tricks.update(DT, state);
    }
  };
  const named = (ev) => events.filter((e) => e.ev === ev);
  return { state, bus, tricks, events, named, step, player };
}

const raider = (id, data = {}) => ({
  id, alive: true, type: 'ship', team: 2, pos: { x: id * 10, z: 0 }, vel: { x: 0, z: 0 },
  hull: 100, hullMax: 100, radius: 8,
  data: { runCohort: 'survival', lootTableId: 'corsair_raider', runWave: 10, ...data },
});

function countingList(items, counter) {
  const list = [...items];
  const iterate = list[Symbol.iterator].bind(list);
  list[Symbol.iterator] = () => { counter.passes += 1; return iterate(); };
  return list;
}

test('(a) screen collapse: wing collection keeps exact membership and id order', (t) => {
  const fx = tricksFixture(t, 10);
  const { state } = fx;
  // Scrambled list order [9, decoys..., 2, 5]. Base derivation:
  // _refreshWing stamps matching bodies in list order (slot = _wingNextSlot++),
  // then _collectWing keeps cohort + wing-stamp + wave matches and sorts by id.
  const nine = raider(9);
  const wrongLoot = raider(7, { lootTableId: 'other_ship' });
  const two = raider(2);
  // Rejected here by the runWave sweep gate; the spawn-receipt stale-wave
  // shape (runWave current, wave stamp stale) is pinned in (h) below.
  const wrongWave = raider(3, {
    runWave: 9, swarmBossWing: 'corsair_wing', swarmBossWingWave: 9, swarmBossWingSlot: 7,
  });
  const five = raider(5);
  const dead = raider(4, { swarmBossWing: 'corsair_wing', swarmBossWingWave: 10, swarmBossWingSlot: 8 });
  dead.alive = false;
  const noCohort = raider(6, { runCohort: undefined });
  for (const m of [nine, wrongLoot, two, wrongWave, five, dead, noCohort]) {
    state.entities.set(m.id, m);
    state.entityList.push(m);
  }
  fx.bus.emit('run:wavePlanned', { wave: 10 });
  fx.bus.emit('save:loaded'); // re-arm from live bodies: _refreshWing + _collectWing
  assert.deepEqual(fx.tricks._wing.map((e) => e.id), [2, 5, 9],
    'wing membership is exactly the live matching raiders, in id order');
  assert.deepEqual(fx.tricks._wing.map((e) => e.data.swarmBossWingSlot), [1, 2, 0],
    'slots were stamped in list order (9,2,5 -> 0,1,2) before the id sort');
  assert.equal(wrongWave.data.swarmBossWingSlot, 7, 'runWave-gated decoy untouched (receipt shape: (h))');
  assert.equal(wrongLoot.data.swarmBossWing, undefined, 'wrong-loot decoy never stamped');
  assert.equal(noCohort.data.swarmBossWing, undefined, 'non-cohort decoy never stamped');
});

function armedWing(t) {
  const fx = tricksFixture(t, 10);
  const members = [raider(11), raider(12), raider(13)];
  for (const m of members) {
    fx.state.entities.set(m.id, m);
    fx.state.entityList.push(m);
  }
  fx.bus.emit('run:wavePlanned', { wave: 10 });
  fx.bus.emit('save:loaded');
  assert.deepEqual(fx.tricks._wing.map((e) => e.id), [11, 12, 13]);
  return fx;
}

test('(b) broken ties: deterministic tie-break outcomes match the base rules', (t) => {
  // Base _scanWingTies: skip non-active attachments; a wing target tied by a
  // wing owner breaks; a second distinct wing target breaks; a self-tie only
  // records the first target.
  { // self-tie plus an inactive wing-to-wing tie: no break
    const fx = armedWing(t);
    fx.state.combat.attachments.byId = {
      self: { state: 'active', ownerId: 11, targetId: 11 },
      stale: { state: 'broken', ownerId: 11, targetId: 12 },
    };
    fx.step(1);
    assert.equal(fx.named('swarmBoss:formationBroken').length, 0, 'self-tie never breaks the wing');
    assert.equal(fx.tricks._wingBroken, false);
  }
  { // two distinct wing targets on the same tick: break on the latched receipt
    const fx = armedWing(t);
    fx.state.combat.attachments.byId = {
      first: { state: 'active', ownerId: 42, targetId: 11 },
      second: { state: 'active', ownerId: 42, targetId: 12 },
    };
    const tickAtLatch = fx.state.tick;
    fx.bus.emit('tether:latched', { targetId: 11 });
    const broken = fx.named('swarmBoss:formationBroken');
    assert.equal(fx.state.tick, tickAtLatch, 'break lands on the latch tick, not a later step');
    assert.equal(broken.length, 1);
    assert.equal(broken[0].p.reason, 'tied');
    assert.deepEqual(broken[0].p.memberIds, [11, 12, 13], 'every member leaves formation');
    assert.equal(broken[0].p.breakUntilTick, tickAtLatch + CORSAIR_WING_BREAK_TICKS);
  }
  { // wing-to-wing tie found by the per-tick scan, same tick as the step
    const fx = armedWing(t);
    fx.state.combat.attachments.byId = {
      tie: { state: 'active', ownerId: 12, targetId: 13 },
      self: { state: 'active', ownerId: 11, targetId: 11 },
    };
    fx.step(1);
    const broken = fx.named('swarmBoss:formationBroken');
    assert.equal(broken.length, 1, 'wing-to-wing tie breaks on the scan tick');
    assert.equal(broken[0].p.breakUntilTick, fx.state.tick + CORSAIR_WING_BREAK_TICKS);
  }
});

test('(d)+(g) summoned raider joins from its spawn tick with zero list scans', (t) => {
  const fx = tricksFixture(t, 10);
  const { state } = fx;
  const counter = { passes: 0 };
  state.entityList = countingList(state.entityList, counter);
  fx.bus.emit('run:wavePlanned', { wave: 10 });
  fx.step(3);
  // One discovery = _refreshWing's stamp sweep + _collectWing's collect sweep.
  assert.equal(counter.passes, 2, 'empty-wing discovery sweeps once, not once per tick');

  // Bodies pushed with no receipt (the wave-stub producer): the length change
  // invalidates the miss memo, so the next tick stamps and collects them.
  const members = [raider(21), raider(22), raider(23)];
  for (const m of members) {
    state.entities.set(m.id, m);
    state.entityList.push(m);
  }
  fx.step(1);
  assert.equal(counter.passes, 4, 'one rescan after the list grew');
  assert.deepEqual(fx.tricks._wing.map((e) => e.id), [21, 22, 23]);
  assert.deepEqual(fx.tricks._wing.map((e) => e.data.swarmBossWingSlot), [0, 1, 2]);

  // Reinforcement on its spawn receipt: admitted synchronously, no sweep.
  const summoned = raider(24);
  state.entities.set(24, summoned);
  state.entityList.push(summoned);
  fx.bus.emit('entity:spawned', { id: 24, entity: summoned });
  assert.deepEqual(fx.tricks._wing.map((e) => e.id), [21, 22, 23, 24],
    'summoned raider is wing from the summon tick');
  assert.equal(summoned.data.swarmBossWingSlot, 3);
  assert.equal(counter.passes, 4, 'admission performs no entity-list sweep');

  // Its death drops it on the kill receipt (chunks still spawn), also sweep-free.
  summoned.alive = false;
  fx.bus.emit('entity:killed', { id: 24 });
  assert.deepEqual(fx.tricks._wing.map((e) => e.id), [21, 22, 23]);
  assert.equal(fx.named('swarmBoss:chunks').length, 1, 'downed raider still leaves its chunks');
  assert.equal(counter.passes, 4, 'removal performs no entity-list sweep');

  // A recycled id admits the new occupant in place, slot from the same counter
  // the base collect maintained.
  const recycled = raider(24, { swarmBossWing: 'corsair_wing', swarmBossWingWave: 10 });
  state.entities.set(24, recycled);
  fx.bus.emit('entity:spawned', { id: 24, entity: recycled });
  assert.equal(fx.tricks._wing[3], recycled, 'recycled id replaces the dead occupant');
  assert.equal(recycled.data.swarmBossWingSlot, 4);
  assert.equal(counter.passes, 4);
});

test('(e)+(g) boss death: one post-death scan, no resurrection, replacement adopted', (t) => {
  const fx = tricksFixture(t, 25);
  const { state } = fx;
  const counter = { passes: 0 };
  state.entityList = countingList(state.entityList, counter);
  fx.bus.emit('run:wavePlanned', { wave: 25 });
  fx.step(10);
  assert.equal(counter.passes, 1, 'bossless discovery sweeps once while the list is unchanged');
  assert.equal(fx.tricks._boss, null);

  const bossBody = (id) => ({
    id, alive: true, type: 'ship', team: 2, pos: { x: id * 10, z: 0 }, vel: { x: 0, z: 0 },
    hull: 1200, hullMax: 1200, radius: 30,
    data: { runCohort: 'survival', missionTag: 'capital_boss', lootTableId: 'the_anvil' },
  });
  const boss = bossBody(31);
  state.entities.set(31, boss);
  state.entityList.push(boss);
  fx.step(1);
  assert.equal(counter.passes, 2, 'list growth re-runs discovery exactly once');
  assert.equal(activeSwarmBossBody(fx.tricks)?.id, 31);
  assert.equal(boss.data.swarmBossTrick, 'the_anvil');
  assert.equal(fx.named('swarmBoss:trickArmed').length, 1);

  boss.alive = false;
  fx.step(5);
  assert.equal(counter.passes, 3, 'death costs one discovery sweep, then the memo holds');
  assert.equal(activeSwarmBossBody(fx.tricks), null, 'dead boss is not kept as the trick body');
  assert.equal(fx.named('swarmBoss:trickArmed').length, 1, 'dead boss is never re-stamped');

  const replacement = bossBody(32);
  state.entities.set(32, replacement);
  state.entityList.push(replacement);
  fx.step(1);
  assert.equal(activeSwarmBossBody(fx.tricks)?.id, 32, 'replacement hull adopted on list growth');
  assert.equal(counter.passes, 4);
});

test('(f) attack timing: fast container staggers the crane on the impact tick', (t) => {
  const fx = tricksFixture(t, 20);
  const { state } = fx;
  const boss = {
    id: 41, alive: true, type: 'ship', team: 2, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    hull: 900, hullMax: 900, radius: 30,
    data: { runCohort: 'survival', missionTag: 'capital_boss', lootTableId: 'yardmaster' },
  };
  state.entities.set(41, boss);
  state.entityList.push(boss);
  fx.bus.emit('run:wavePlanned', { wave: 20 });
  fx.step(1);
  assert.equal(activeSwarmBossBody(fx.tricks)?.id, 41);
  // The container id must differ from the fixture player id (42): _onPhysicsImpact
  // drops any body with body.id === state.playerId before the crane gate (base
  // swarmBossTricks.js:875, gate :881-884), so id 42 never reached the stagger.
  // At 140 >= 90 (swarmBossTricks data :53, :238-240) _staggerCrane (base :586)
  // emits swarmBoss:stagger synchronously inside this emit — no step, no tick.
  const container = {
    id: 43, alive: true, type: 'container', team: 2, pos: { x: 30, z: 0 }, vel: { x: -140, z: 0 },
    hull: 100, hullMax: 100, radius: 18, mass: 400,
    data: { roomOwner: 'survival-freight', freightString: 'string-1' },
  };
  state.entities.set(43, container);
  state.entityList.push(container);
  fx.bus.emit('physics:impact', {
    aId: 41, bId: 43, causalActorId: 43, preSolveClosingSpeed: 40,
  });
  assert.equal(fx.named('swarmBoss:stagger').length, 0, 'under the authored speed: no stagger');
  const tickAtHit = state.tick;
  fx.bus.emit('physics:impact', {
    aId: 41, bId: 43, causalActorId: 43, preSolveClosingSpeed: 140,
  });
  const stagger = fx.named('swarmBoss:stagger');
  assert.equal(stagger.length, 1, 'stagger fires inside the impact emit');
  assert.equal(state.tick, tickAtHit, 'no tick is consumed by the decision');
  assert.equal(stagger[0].p.durationTicks, YARDMASTER_STAGGER_TICKS);
});

// ---------------------------------------------------------------------------
// capitalBossEncounters harness: bare factory over a real sim, fake observe /
// spawnWing ports at the exact seams update() drives (mirrors the frozen-clock
// fixture's direct update stepping).
// ---------------------------------------------------------------------------

const FOREMAN = 'capital_boss_foreman';
const REGENT = 'capital_boss_regent';

function encountersFixture(t, { two = true, secondEncounterId = FOREMAN } = {}) {
  const observeOrder = [];
  const routed = [];
  const spawnCalls = [];
  let capturedHelpers = null;
  const system = createCapitalBossEncounters({
    observe(record, state, helpers) {
      capturedHelpers = helpers;
      observeOrder.push(record.fightId);
      const boss = observeCapitalBody(state.entities.get(record.bossId));
      const target = observeCapitalBody(state.entities.get(record.targetId));
      return {
        boss, target,
        active: Boolean(boss && target && boss.alive && target.alive),
        targets: target ? [target] : [],
      };
    },
    spawnWing(command, record, ctx, onReserved) {
      capturedHelpers = ctx.helpers;
      spawnCalls.push({ fightId: record.fightId, wingId: command.wing?.id, tick: ctx.state.tick });
      onReserved?.(2, record.bossId);
      return [9101, 9102];
    },
  }, {});
  const sim = createSimulation({
    seed: 777,
    systems: [system],
    helpers: {
      routeCombatDamage(p) { routed.push(p); return { hullDamage: 0, totalApplied: 0 }; },
    },
  });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.run = { kind: 'survival', phase: 'active', ruleset: SWARM_RULESET, wave: 7 };
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 120, z: 0 }, vel: { x: 0, z: 0 },
    hull: 260, hullMax: 260, radius: 16,
  });
  state.playerId = player.id;
  const spawnBoss = (x) => sim.spawn({
    type: 'ship', team: 2, pos: { x, z: 0 }, vel: { x: 0, z: 0 },
    hull: 1000, hullMax: 1000, radius: 28,
  });
  const bossA = spawnBoss(0);
  const bossB = spawnBoss(900);
  const owner = sim.registry.get('capitalBossEncounters');
  const attacks = [];
  sim.bus.on('capitalBoss:attack', (p) => {
    attacks.push({
      fightId: p.fightId ?? String(p.castId ?? '').replace(/:\d+$/, ''),
      clock: p.clock,
    });
  });
  // Reverse-sorted starts: sorted stepping must not depend on insertion order.
  if (two) {
    owner.start({ encounterId: secondEncounterId, fightId: 'swarm:w7:bbb', bossId: bossB.id, targetId: player.id, mode: 'swarm', wave: 7 });
  }
  owner.start({ encounterId: FOREMAN, fightId: 'swarm:w7:aaa', bossId: bossA.id, targetId: player.id, mode: 'swarm', wave: 7 });
  const record = (id) => state.capitalBossEncounters.fights[id];
  const stepTicks = (n) => {
    const orders = [];
    for (let i = 0; i < n; i += 1) {
      state.tick += 1;
      state.simTime += DT;
      observeOrder.length = 0;
      owner.update(DT, state);
      orders.push([...observeOrder]);
    }
    return orders;
  };
  const helpers = () => capturedHelpers || sim.helpers;
  return { sim, state, owner, player, bossA, bossB, record, stepTicks, attacks, spawnCalls, routed, helpers };
}

test('(c)+(f) two bosses: sorted independent stepping, identical twin attack clocks', (t) => {
  const fx = encountersFixture(t, { two: true });
  const firstOrders = fx.stepTicks(1);
  assert.deepEqual(firstOrders[0], ['swarm:w7:aaa', 'swarm:w7:bbb'],
    'fights step in sorted fight-id order, not start order');

  // Score clock increments once per active step (capitalBossScore step tail),
  // so after 120 ticks both records sit at exactly 120 — no dropped step for
  // either boss, no cross-boss contamination.
  fx.stepTicks(119);
  assert.equal(fx.record('swarm:w7:aaa').clock, 120);
  assert.equal(fx.record('swarm:w7:bbb').clock, 120);

  // Identical twins on the same authored score fire their first attack at the
  // same fight clock and tick; counts stay equal at every shared tick.
  let guard = 0;
  while (guard < 6000 && !(fx.attacks.some((a) => a.fightId === 'swarm:w7:aaa')
    && fx.attacks.some((a) => a.fightId === 'swarm:w7:bbb'))) {
    fx.stepTicks(1);
    guard += 1;
  }
  const firstA = fx.attacks.find((a) => a.fightId === 'swarm:w7:aaa');
  const firstB = fx.attacks.find((a) => a.fightId === 'swarm:w7:bbb');
  assert.ok(firstA && firstB, 'both bosses eventually fire their authored attack');
  assert.equal(firstA.clock, firstB.clock, 'first attacks land on the same fight clock');
  assert.equal(
    fx.attacks.filter((a) => a.fightId === 'swarm:w7:aaa').length,
    fx.attacks.filter((a) => a.fightId === 'swarm:w7:bbb').length,
    'twin attack counts never diverge');
  assert.equal(fx.record('swarm:w7:aaa').clock, fx.record('swarm:w7:bbb').clock);
});

test('(e) boss death: completion on the death tick, no post-death attacks', (t) => {
  const fx = encountersFixture(t, { two: true });
  fx.stepTicks(30);
  assert.equal(fx.record('swarm:w7:bbb').clock, 30);

  fx.bossB.alive = false;
  fx.sim.bus.emit('entity:killed', { id: fx.bossB.id });
  const attacksBAtDeath = fx.attacks.filter((a) => a.fightId === 'swarm:w7:bbb').length;
  fx.stepTicks(1);
  // Score finish('victory') returns before the clock increment: the record
  // completes at the death tick's clock and never steps again.
  assert.equal(fx.record('swarm:w7:bbb').terminal, 'victory');
  assert.equal(fx.record('swarm:w7:bbb').clock, 30);
  fx.stepTicks(60);
  assert.equal(fx.record('swarm:w7:bbb').clock, 30, 'dead boss fight clock stays frozen');
  assert.equal(fx.attacks.filter((a) => a.fightId === 'swarm:w7:bbb').length, attacksBAtDeath,
    'no attacks from the dead boss after its death tick');
  assert.equal(fx.record('swarm:w7:aaa').clock, 91, 'surviving boss steps every tick');
  assert.equal(fx.record('swarm:w7:aaa').terminal, null);

  // The screen follows liveness, not the cached wing definition.
  const screen = fx.helpers().capitalScreen();
  assert.equal(screen.bossId, fx.bossA.id, 'screen names the surviving boss');
  assert.equal(screen.packageId, 'foreman_screen');
  fx.bossA.alive = false;
  fx.sim.bus.emit('entity:killed', { id: fx.bossA.id });
  fx.stepTicks(1);
  assert.equal(fx.helpers().capitalScreen(), null, 'no screen survives the last boss');
});

test('(d) summoned screen: bound on the summon call, never summoned twice', (t) => {
  const fx = encountersFixture(t, { two: false });
  let guard = 0;
  while (guard < 3000 && fx.record('swarm:w7:aaa').actIndex < 0) {
    fx.stepTicks(1);
    guard += 1;
  }
  assert.ok(fx.record('swarm:w7:aaa').actIndex >= 0, 'fight reaches act 0 (screen gate)');

  const wingId = requireCapitalBossEncounter(FOREMAN).score.wings.find((w) => w.atAct === 1).id;
  const before = fx.helpers().capitalScreen();
  assert.equal(before.bossId, fx.bossA.id);
  assert.equal(before.packageId, wingId);
  assert.equal(before.available, true, 'screen is admissible before the summon');

  const reserved = [];
  const tickAtCall = fx.state.tick;
  const ids = fx.helpers().callCapitalScreen(wingId, (count, callerId) => reserved.push([count, callerId]));
  assert.equal(fx.state.tick, tickAtCall, 'summon resolves inside the call tick');
  assert.deepEqual(ids, [9101, 9102]);
  assert.deepEqual(reserved, [[2, fx.bossA.id]]);
  assert.deepEqual(fx.record('swarm:w7:aaa').wings[wingId].ids, [9101, 9102],
    'reinforcements are bound to the fight from the summon tick');
  assert.equal(fx.spawnCalls.length, 1);
  assert.equal(fx.helpers().capitalScreen().available, false,
    'bound slot closes availability in the same tick (no stale snapshot)');

  assert.equal(fx.helpers().callCapitalScreen(wingId, () => {}), null,
    'second summon is refused by the score wing slot');
  assert.equal(fx.spawnCalls.length, 1, 'the wing is summoned exactly once');
});

test('(screen) two swarm fights: each resolves its own act-1 screen wing', (t) => {
  // Production can start two swarm fights in one wave (survivalWave capital +
  // character/kraken starts), so the per-encounter screen-wing cache must not
  // cross-wire them: a single-global cache would hand the first fight's wing
  // to the second. Fixture: bbb is the Regent (started first, so liveScreen's
  // fight walk reaches it first), aaa is the Foreman.
  const fx = encountersFixture(t, { two: true, secondEncounterId: REGENT });
  const foremanWingId = requireCapitalBossEncounter(FOREMAN).score.wings.find((w) => w.atAct === 1).id;
  const regentWingId = requireCapitalBossEncounter(REGENT).score.wings.find((w) => w.atAct === 1).id;
  assert.notEqual(regentWingId, foremanWingId, 'the two encounters carry distinct screen wings');
  let guard = 0;
  while (guard < 3000 && (fx.record('swarm:w7:aaa').actIndex < 0
    || fx.record('swarm:w7:bbb').actIndex < 0)) {
    fx.stepTicks(1);
    guard += 1;
  }
  assert.ok(fx.record('swarm:w7:aaa').actIndex >= 0 && fx.record('swarm:w7:bbb').actIndex >= 0,
    'both fights reach act 0 (screen gate)');

  const first = fx.helpers().capitalScreen();
  assert.equal(first.bossId, fx.bossB.id, 'first live fight is the Regent');
  assert.equal(first.packageId, regentWingId, 'Regent fight resolves the Regent screen wing');
  const reservedRegent = [];
  assert.deepEqual(
    fx.helpers().callCapitalScreen(regentWingId, (count, callerId) => reservedRegent.push([count, callerId])),
    [9101, 9102]);
  assert.deepEqual(reservedRegent, [[2, fx.bossB.id]]);
  assert.deepEqual(fx.record('swarm:w7:bbb').wings[regentWingId].ids, [9101, 9102],
    'Regent screen is bound to the Regent fight');
  assert.equal(fx.record('swarm:w7:aaa').wings[foremanWingId], undefined,
    'Regent summon binds nothing on the Foreman fight');

  fx.bossB.alive = false;
  fx.sim.bus.emit('entity:killed', { id: fx.bossB.id });
  fx.stepTicks(1);
  assert.equal(fx.record('swarm:w7:bbb').terminal, 'victory');

  const second = fx.helpers().capitalScreen();
  assert.equal(second.bossId, fx.bossA.id, 'surviving fight is the Foreman');
  assert.equal(second.packageId, foremanWingId,
    'Foreman fight resolves its OWN screen wing, not the cached Regent wing');
  const reservedForeman = [];
  assert.deepEqual(
    fx.helpers().callCapitalScreen(foremanWingId, (count, callerId) => reservedForeman.push([count, callerId])),
    [9101, 9102]);
  assert.deepEqual(reservedForeman, [[2, fx.bossA.id]]);
  assert.deepEqual(fx.record('swarm:w7:aaa').wings[foremanWingId].ids, [9101, 9102],
    'Foreman screen is bound to the Foreman fight');
  assert.equal(fx.spawnCalls.filter((c) => c.fightId === 'swarm:w7:bbb').length, 1);
  assert.equal(fx.spawnCalls.filter((c) => c.fightId === 'swarm:w7:aaa').length, 1);
});

test('(h) stale-wave receipt: wave stamp gates admission, ejection, and tie scans', (t) => {
  // Base derivation: _refreshWing stamps only on trick-id mismatch and
  // _collectWing then keeps swarmBossWingWave === _wave bodies only, so a
  // receipt carrying the trick id with a stale wave stamp (runWave current,
  // so it passes the handler's own cohort/loot/runWave gates) is excluded
  // forever — never re-stamped, never admitted. The receipt path must match.
  {
    const fx = tricksFixture(t, 10);
    const { state } = fx;
    const members = [raider(11), raider(12)];
    for (const m of members) {
      state.entities.set(m.id, m);
      state.entityList.push(m);
    }
    fx.bus.emit('run:wavePlanned', { wave: 10 });
    fx.bus.emit('save:loaded');
    assert.deepEqual(fx.tricks._wing.map((e) => e.id), [11, 12]);

    // Positive control on the same receipt drive: matching id + wave stamp.
    const admitted = raider(14, { swarmBossWing: 'corsair_wing', swarmBossWingWave: 10 });
    state.entities.set(14, admitted);
    state.entityList.push(admitted);
    fx.bus.emit('entity:spawned', { id: 14, entity: admitted });
    assert.deepEqual(fx.tricks._wing.map((e) => e.id), [11, 12, 14],
      'correct-wave member is admitted on its receipt');
    assert.equal(fx.tricks._wingIds.has(14), true);
    assert.equal(admitted.data.swarmBossWingSlot, 2);

    // The decoy shape the (a) fixture missed: runWave is current and the
    // trick id matches; only the wave stamp is stale.
    const decoy = raider(15, {
      swarmBossWing: 'corsair_wing', swarmBossWingWave: 9, swarmBossWingSlot: 99,
    });
    state.entities.set(15, decoy);
    state.entityList.push(decoy);
    fx.bus.emit('entity:spawned', { id: 15, entity: decoy });
    assert.deepEqual(fx.tricks._wing.map((e) => e.id), [11, 12, 14],
      'stale-wave receipt is not admitted');
    assert.equal(fx.tricks._wingIds.has(15), false, 'stale-wave receipt never enters the id set');
    assert.equal(decoy.data.swarmBossWingWave, 9, 'stale stamp is not re-stamped to the current wave');
    assert.equal(decoy.data.swarmBossWingSlot, 99, 'refused body consumes no wing slot');
    assert.equal(fx.tricks._wingNextSlot, 3, 'refusal leaves the slot counter untouched');

    // _scanWingTies excludes it too: a wing owner tied to the decoy breaks nothing.
    state.combat.attachments.byId = {
      tie: { state: 'active', ownerId: 11, targetId: 15 },
    };
    fx.step(1);
    assert.equal(fx.named('swarmBoss:formationBroken').length, 0,
      'tie to the stale-wave decoy never breaks the wing');
    assert.equal(fx.tricks._wingBroken, false);

    // And a real break names only admitted members.
    state.combat.attachments.byId = {
      first: { state: 'active', ownerId: 42, targetId: 11 },
      second: { state: 'active', ownerId: 42, targetId: 12 },
    };
    fx.bus.emit('tether:latched', { targetId: 11 });
    const broken = fx.named('swarmBoss:formationBroken');
    assert.equal(broken.length, 1);
    assert.deepEqual(broken[0].p.memberIds, [11, 12, 14],
      'formationBroken excludes the stale-wave decoy');
  }
  { // Held member whose wave stamp flips: the next receipt ejects it, exactly
    // as the base collect would exclude it; restoring the stamp re-admits it.
    const fx = tricksFixture(t, 10);
    const { state } = fx;
    const members = [raider(21), raider(22)];
    for (const m of members) {
      state.entities.set(m.id, m);
      state.entityList.push(m);
    }
    fx.bus.emit('run:wavePlanned', { wave: 10 });
    fx.bus.emit('save:loaded');
    assert.deepEqual(fx.tricks._wing.map((e) => e.id), [21, 22]);

    members[0].data.swarmBossWingWave = 9;
    fx.bus.emit('entity:spawned', { id: 21, entity: members[0] });
    assert.deepEqual(fx.tricks._wing.map((e) => e.id), [22],
      'held member with a flipped wave stamp is ejected on its receipt');
    assert.equal(fx.tricks._wingIds.has(21), false);
    assert.equal(members[0].data.swarmBossWingWave, 9, 'flip is not silently re-stamped');
    assert.equal(members[0].data.swarmBossWingSlot, 0, 'ejected member keeps its swept slot');

    members[0].data.swarmBossWingWave = 10;
    fx.bus.emit('entity:spawned', { id: 21, entity: members[0] });
    assert.deepEqual(fx.tricks._wing.map((e) => e.id), [21, 22],
      'restoring the wave stamp re-admits on the next receipt');
    assert.equal(members[0].data.swarmBossWingSlot, 0);
  }
});

test('(i) out-of-order admission: recycled smaller id inserts in id order, not append order', (t) => {
  // Production admits smaller ids late: allocateEntityId pops freeIds (LIFO),
  // so a spawn receipt can carry an id below every held member. Admission must
  // binary-insert by id (the order _collectWing's sort produces), because that
  // order feeds formationBroken/formationReformed memberIds. An append mutant
  // passes every increasing-id pin above (24, 14) and fails here.
  const fx = tricksFixture(t, 10);
  const { state } = fx;
  const members = [raider(21), raider(22), raider(23)];
  for (const m of members) {
    state.entities.set(m.id, m);
    state.entityList.push(m);
  }
  fx.bus.emit('run:wavePlanned', { wave: 10 });
  fx.bus.emit('save:loaded');
  assert.deepEqual(fx.tricks._wing.map((e) => e.id), [21, 22, 23]);

  const thirty = raider(30);
  state.entities.set(30, thirty);
  state.entityList.push(thirty);
  fx.bus.emit('entity:spawned', { id: 30, entity: thirty });
  const twelve = raider(12);
  state.entities.set(12, twelve);
  state.entityList.push(twelve);
  fx.bus.emit('entity:spawned', { id: 12, entity: twelve });
  assert.deepEqual(fx.tricks._wing.map((e) => e.id), [12, 21, 22, 23, 30],
    'smaller recycled id inserts ahead of held members, not appended last');
  assert.equal(thirty.data.swarmBossWingSlot, 3);
  assert.equal(twelve.data.swarmBossWingSlot, 4,
    'slot follows admission order even though id order puts twelve first');

  state.combat.attachments.byId = {
    first: { state: 'active', ownerId: 42, targetId: 12 },
    second: { state: 'active', ownerId: 42, targetId: 21 },
  };
  fx.bus.emit('tether:latched', { targetId: 12 });
  const broken = fx.named('swarmBoss:formationBroken');
  assert.equal(broken.length, 1);
  assert.deepEqual(broken[0].p.memberIds, [12, 21, 22, 23, 30],
    'formationBroken memberIds are in sorted-insertion order');

  state.combat.attachments.byId = {};
  fx.step(CORSAIR_WING_BREAK_TICKS);
  const reformed = fx.named('swarmBoss:formationReformed');
  assert.equal(reformed.length, 1);
  assert.deepEqual(reformed[0].p.memberIds, [12, 21, 22, 23, 30],
    'formationReformed memberIds are in sorted-insertion order');
});

test('(j) budget rollback: entity:destroyed drops wing membership, no kill chunks', (t) => {
  // waveMaterialization rolls a failed budget.bindEntity spawn back through
  // helpers.removeEntity; the core sets alive=false and _removeEntityAtIndex
  // queues entity:destroyed — never entity:killed. The corpse must leave the
  // wing on that receipt (membership only: no chunks), before any next
  // receipt or sweep, or the _wing.length<2 gates miscount against the base
  // _collectWing, which re-swept live bodies only.
  const fx = tricksFixture(t, 10);
  const { state } = fx;
  const members = [raider(11), raider(12)];
  for (const m of members) {
    state.entities.set(m.id, m);
    state.entityList.push(m);
  }
  fx.bus.emit('run:wavePlanned', { wave: 10 });
  fx.bus.emit('save:loaded');
  assert.deepEqual(fx.tricks._wing.map((e) => e.id), [11, 12]);

  const rolledBack = raider(14);
  state.entities.set(14, rolledBack);
  state.entityList.push(rolledBack);
  fx.bus.emit('entity:spawned', { id: 14, entity: rolledBack });
  assert.deepEqual(fx.tricks._wing.map((e) => e.id), [11, 12, 14],
    'wing raider is admitted on its spawn receipt');

  // The core removal shape: alive=false, map delete, list splice-pop, then the
  // queued receipt {id,type,pos,radius,entity} flushes (coreSystem destroy path).
  const removedLikeCore = (body) => {
    body.alive = false;
    state.entities.delete(body.id);
    const at = state.entityList.indexOf(body);
    if (at >= 0) state.entityList.splice(at, 1);
    return { id: body.id, type: body.type, pos: { ...body.pos }, radius: body.radius, entity: body };
  };
  const receipt = removedLikeCore(rolledBack);
  const listLengthAfterRemoval = state.entityList.length;
  fx.bus.emit('entity:destroyed', receipt);
  assert.deepEqual(fx.tricks._wing.map((e) => e.id), [11, 12],
    'rollback corpse drops on the destroyed receipt, before any next receipt or step');
  assert.equal(fx.tricks._wingIds.has(14), false);
  assert.equal(fx.tricks._wing.length, 2, 'wing count reflects live members only');
  assert.equal(fx.named('swarmBoss:chunks').length, 0, 'destroyed is not a kill: no chunks');
  assert.equal(state.entityList.length, listLengthAfterRemoval,
    'destroyed path spawns no chunk bodies');

  // Gate reflects live only: with one live member left, the length<2 physics
  // gate must refuse the break a retained corpse would have enabled.
  const twelve = members[1];
  fx.bus.emit('entity:destroyed', removedLikeCore(twelve));
  assert.deepEqual(fx.tricks._wing.map((e) => e.id), [11]);
  assert.equal(fx.tricks._wing.length, 1);
  fx.bus.emit('physics:impact', { aId: 11, bId: 42, causalActorId: 42, preSolveClosingSpeed: 999 });
  assert.equal(fx.named('swarmBoss:formationBroken').length, 0,
    'length<2 gate sees the live count only');
  assert.equal(fx.tricks._wingBroken, false);

  // The receipt queues and ids recycle before it flushes: a stale destroyed
  // receipt for the dead occupant must not eject its live replacement.
  const replacement = raider(12);
  state.entities.set(12, replacement);
  state.entityList.push(replacement);
  fx.bus.emit('entity:spawned', { id: 12, entity: replacement });
  assert.equal(fx.tricks._wing[1], replacement, 'recycled id admits the new occupant');
  fx.bus.emit('entity:destroyed', { id: 12, type: 'ship', entity: twelve });
  assert.deepEqual(fx.tricks._wing.map((e) => e.id), [11, 12],
    'stale destroyed receipt does not eject the replacement');
  assert.equal(fx.tricks._wing[1], replacement);
  fx.bus.emit('entity:destroyed', removedLikeCore(replacement));
  assert.deepEqual(fx.tricks._wing.map((e) => e.id), [11],
    'the occupant\'s own destroyed receipt drops it');
});

test('(k) scan-miss memo cleared on restore re-arm: same-list same-length swap adopts', (t) => {
  // Mutant under pin: delete the two _scanMissList/_scanMissLength clears in
  // _reset (swarmBossTricks.js:207-208). Every other pin re-arms before any
  // miss is marked ((a)/(h)/(i)/(j) save:loaded with bodies already live) or
  // invalidates the memo by list growth ((d)/(e) push), so the mutant
  // survives there. Here the miss memo is marked FIRST, then the list is
  // swapped in place at equal length (same array identity, same length —
  // the restore shape), so _scanMissCurrent can only go false via _reset.
  // Mutant trace: memo stays (list, n) across save:loaded -> _refreshBodies
  // short-circuits on _scanMissCurrent -> boss never adopted / wing never
  // stamped, even though _reset still clears _boss/_wing/_wingNextSlot.
  { // boss path (wave 25, the_anvil): memo armed bossless, boss swapped in.
    const fx = tricksFixture(t, 25);
    const { state } = fx;
    const list = state.entityList;
    const decoy = {
      id: 90, alive: true, type: 'ship', team: 2, pos: { x: 900, z: 0 }, vel: { x: 0, z: 0 },
      hull: 100, hullMax: 100, radius: 8, data: { runCohort: 'survival' },
    };
    state.entities.set(90, decoy);
    list.push(decoy);
    fx.bus.emit('run:wavePlanned', { wave: 25 });
    fx.step(2);
    assert.equal(fx.tricks._boss, null, 'bossless scan finds nobody');
    assert.equal(fx.tricks._scanMissList, list, 'miss memo armed on the live list');
    assert.equal(fx.tricks._scanMissLength, list.length, 'miss memo armed at length n');

    const boss = {
      id: 36, alive: true, type: 'ship', team: 2, pos: { x: 360, z: 0 }, vel: { x: 0, z: 0 },
      hull: 1200, hullMax: 1200, radius: 30,
      data: { runCohort: 'survival', missionTag: 'capital_boss', lootTableId: 'the_anvil' },
    };
    list[1] = boss;
    state.entities.delete(90);
    state.entities.set(36, boss);
    assert.equal(state.entityList, list, 'restore reuses the same array');
    assert.equal(list.length, fx.tricks._scanMissLength, 'swap keeps length equal to the memo');
    fx.step(1);
    assert.equal(activeSwarmBossBody(fx.tricks), null,
      'equal-length swap alone is invisible to the memo (why the (d)/(e) push pins cannot see the mutant)');

    fx.bus.emit('save:loaded'); // _rearmFromRun: _reset clears the memo, then rescans
    assert.equal(activeSwarmBossBody(fx.tricks)?.id, 36, 'boss adopted on restore re-arm');
    assert.equal(boss.data.swarmBossTrick, 'the_anvil', 'adopted boss is stamped');
    assert.equal(fx.named('swarmBoss:trickArmed').length, 1, 'trick arms exactly once');
    assert.equal(fx.named('swarmBoss:trickArmed')[0].p.entityId, 36);
  }
  { // wing path (wave 10, corsair_wing): same shape, adoption is the stamp sweep.
    const fx = tricksFixture(t, 10);
    const { state } = fx;
    const list = state.entityList;
    for (const id of [91, 92, 93]) {
      const decoy = raider(id, { lootTableId: 'other_ship' });
      state.entities.set(id, decoy);
      list.push(decoy);
    }
    fx.bus.emit('run:wavePlanned', { wave: 10 });
    fx.step(2);
    assert.deepEqual(fx.tricks._wing, [], 'wingless scan finds nobody');
    assert.equal(fx.tricks._scanMissList, list);
    assert.equal(fx.tricks._scanMissLength, list.length);

    const members = [raider(21), raider(22), raider(23)];
    members.forEach((m, i) => {
      list[i + 1] = m;
      state.entities.delete(91 + i);
      state.entities.set(m.id, m);
    });
    assert.equal(state.entityList, list);
    assert.equal(list.length, fx.tricks._scanMissLength, 'swap keeps length equal to the memo');
    fx.step(1);
    assert.deepEqual(fx.tricks._wing, [], 'equal-length swap alone stays invisible');

    fx.bus.emit('save:loaded');
    assert.deepEqual(fx.tricks._wing.map((e) => e.id), [21, 22, 23],
      'wing adopted on restore re-arm');
    assert.deepEqual(fx.tricks._wing.map((e) => e.data.swarmBossWingSlot), [0, 1, 2],
      'members stamped in list order by the re-armed sweep');
    assert.equal(members[0].data.swarmBossWing, 'corsair_wing');
  }
});
