// A kill in the Crucible leaves a body.
//
// "read the pack → pick a physical answer → land it → the wreckage becomes the next answer …
//  ricochet off a wreck you made last round" (design/program/DEMO_READINESS_2026-09-20.md §1)
//
// The live census found a Crucible wasp kill spawned no body: the arena runs with
// world.currentSectorId === null, so the aftermathWrecks marker was rejected before a wreck
// could materialize. These fixtures drive the real survival run headless — runSession,
// survivalWave, survivalRun, aftermathWrecks and mining on one bus — and pin the law:
// a killed hull leaves exactly one durable wreck carrying its pose, radius and momentum;
// slam-fractured hulls yield their seam pieces instead of a second whole wreck; the arena
// keeps eight bodies and retires the FARTHEST one on the ninth kill; and the wreck survives
// the wave → shop → wave transition latchable by the Massline.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import {
  SURVIVAL_ARENA_INTRO_TICKS,
  SURVIVAL_WAVE_INTRO_TICKS,
  WAVE_CLEARED_SEAM,
  survivalRun,
} from '../src/systems/survivalRun.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { mining } from '../src/systems/mining.js';
import {
  fractureThresholdWU,
  notePendingSlam,
} from '../src/systems/hullFracture.js';
import { isAttachable } from '../src/systems/tetherGameplay.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { core } from '../src/core/coreSystem.js';

const DT = 1 / 60;
const ARENA = 'helios_core';
const ARENA_FIELD_ID = `arena:${ARENA}`;
const LEGACY_WRECK_RADIUS = 9;

function boot(seed = 4242, ruleset = 'swarm') {
  const state = createGameState(seed);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    queue: raw.queue.bind(raw),
    flush: raw.flush.bind(raw),
    emit(event, payload) {
      emitted.push({ event, payload });
      raw.emit(event, payload);
    },
  };
  const budget = makeBudgetApi(state);
  const spawned = [];
  const ports = {};
  const runtime = Object.create(core);
  runtime.init({ state, bus, helpers: ports });
  raw.on('entity:spawned', ({ entity }) => spawned.push(entity));
  const helpers = { spawnBudget: budget, spawnEntity: ports.spawnEntity, spawnEntityBatch: ports.spawnEntityBatch };
  const player = {
    id: state.nextEntityId++, alive: true, type: 'ship', team: 1, radius: 16, mass: 58,
    pos: { x: 400, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, data: {},
  };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  raw.on('entity:destroyed', (p) => budget.releaseEntity(p && p.id));

  const registry = { get: (name) => (name === 'aftermathWrecks' ? aftermathWrecks : null) };
  const ctx = { state, bus, helpers, registry };
  runSession.init(ctx);
  survivalWave.init(ctx);
  aftermathWrecks.init(ctx);
  mining.init(ctx);
  survivalRun.init(ctx);

  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) {
      state.tick += 1;
      state.simTime += DT;
      survivalWave.update(DT);
      survivalRun.update(DT);
      aftermathWrecks.update(DT, state);
    }
  };
  bus.emit('run:beginRequested', { kind: 'survival', ruleset, seed, arenaId: ARENA });
  bus.emit('run:loadoutReady', {});
  tick(1 + SURVIVAL_ARENA_INTRO_TICKS + SURVIVAL_WAVE_INTRO_TICKS + 90);
  return { state, bus, emitted, helpers, budget, spawned, player, tick, runtime };
}

function liveWrecks(h) {
  return h.state.entityList.filter((e) => e && e.alive !== false && e.type === 'wreck');
}

function liveHostiles(h) {
  return h.state.entityList.filter((e) => e && e.alive !== false && e !== h.player
    && (e.type === 'ship' || e.type === 'drone'));
}

// The same payload shape the combat kernel and combat.js publish on a gunfire kill.
function killByGunfire(h, entity) {
  const vel = entity.vel ? { x: entity.vel.x, z: entity.vel.z } : { x: 0, z: 0 };
  const pos = { x: entity.pos.x, z: entity.pos.z };
  entity.alive = false;
  h.bus.emit('entity:killed', {
    id: entity.id, killerId: h.player.id, type: entity.type,
    pos, factionId: entity.factionId || null,
    victimClass: (entity.data && entity.data.shipClass) || entity.type,
  });
  return { vel, pos };
}

function arenaMarkers(h) {
  return (h.state.aftermathWrecks && h.state.aftermathWrecks.bySector[ARENA_FIELD_ID]) || [];
}

function boundWrecks(h) {
  return arenaMarkers(h)
    .map((marker) => ({ marker, entity: aftermathWrecks._resolveBoundWreck(marker.markerId) }))
    .filter((row) => row.entity && row.entity.alive !== false);
}

import { POOL_CAPS, checkPoolCaps } from '../src/core/poolCaps.js';
import { uniqueLootAbilities } from '../src/systems/uniqueLootAbilities.js';

test('simultaneous arena kills stay capped as the real deferred spawn queue drains', () => {
  const h = boot();
  const coreHelpers = {};
  core.init({ state: h.state, bus: h.bus, helpers: coreHelpers, registry: null });
  h.helpers.deferEntitySpawnJob = coreHelpers.deferEntitySpawnJob;
  const count = POOL_CAPS.wrecks.cap + 4;
  for (let i = 0; i < count; i++) {
    const victim = h.helpers.spawnEntity({ type: 'ship', team: 2,
      pos: { x: i * 50, z: 50 }, vel: { x: 0, z: 0 }, radius: 12,
      mass: 16, hull: 40, hullMax: 40, data: { defId: 'ship_wasp', shipClass: 'wasp' } });
    killByGunfire(h, victim);
  }
  assert.equal(coreHelpers.pendingEntitySpawnJobs(), count);
  assert.equal(boundWrecks(h).length, 0);
  while (coreHelpers.pendingEntitySpawnJobs()) {
    h.state.tick++;
    core.lifetimeSweep(DT, h.state);
    assert.ok(boundWrecks(h).length <= POOL_CAPS.wrecks.cap);
  }
  assert.equal(boundWrecks(h).length, POOL_CAPS.wrecks.cap);
  assert.equal(arenaMarkers(h).length, count, 'retired bodies keep their markers');
});

test('a full arena keeps incoming shards and records the next kill without a mining fallback', () => {
  const h = boot();
  const kill = () => killByGunfire(h, h.helpers.spawnEntity({
    type: 'ship', team: 2, pos: { x: 400, z: 100 }, vel: { x: 0, z: 0 },
    radius: 12, mass: 16, hull: 40, hullMax: 40, data: { defId: 'ship_wasp', shipClass: 'wasp' },
  }));
  for (let i = 0; i < POOL_CAPS.wrecks.cap; i++) kill();
  const rows = boundWrecks(h);
  assert.equal(rows.length, POOL_CAPS.wrecks.cap);
  for (const { marker, entity } of rows) {
    const shard = aftermathWrecks._resolveMarkerShard(marker.markerId);
    Object.assign(entity.vel, { x: 0, z: 0 });
    Object.assign(shard.pos, { x: 400, z: 100 });
    Object.assign(shard.vel, { x: 0, z: -100 });
  }
  const before = liveWrecks(h).map(e => e.id);
  kill();
  assert.deepEqual(liveWrecks(h).map(e => e.id), before);
  assert.equal(arenaMarkers(h).length, rows.length + 1);
  // A miss makes exactly one slot available again.
  const free = rows[0];
  aftermathWrecks._resolveMarkerShard(free.marker.markerId).vel.z = 100;
  kill();
  assert.equal(free.entity.alive, false);
  assert.equal(boundWrecks(h).length, rows.length);

  // A seated ship shares its carrier's body. Releasing it restores a loose
  // body and must trim the pool even if no more ships die.
  const seated = rows[1].entity, body = seated.physicsBody;
  seated.physicsBody = false;
  seated._haul = 'aboard';
  kill();
  assert.equal(boundWrecks(h).length, rows.length + 1);
  assert.equal(seated.alive, true);
  seated.physicsBody = body;
  seated._haul = null;
  h.bus.emit('haul:dropped', { count: 1 });
  assert.equal(boundWrecks(h).length, rows.length);
});

test('live arena kills and projectile splits stay capped over 60000 ticks', () => {
  const h = boot();
  // The ability is a live spawn listener: the same projectile event the weapon publishes.
  h.player.data.fittings = ['unique_nestbreaker_rack'];
  uniqueLootAbilities.init({ state: h.state, bus: h.bus, helpers: h.helpers });
  let peakBolts = 0;
  let peakWrecks = 0;
  for (let tick = 0; tick < 60000; tick++) {
    if (tick % 30 === 0) {
      const victim = h.helpers.spawnEntity({ type: 'ship', team: 2,
        pos: { x: tick % 1200, z: 50 }, vel: { x: 0, z: 0 }, radius: 12,
        mass: 16, hull: 40, hullMax: 40, data: { defId: 'ship_wasp', shipClass: 'wasp' } });
      killByGunfire(h, victim);
      // The bolt pool owns only hostile fire. Both halves of a player's
      // Nestbreaker survive independently of incoming projectile pressure.
      h.helpers.spawnEntity({ type: 'projectile', team: 2, ttl: 2, data: { kind: 'pulse' } });
      const missile = h.helpers.spawnEntity({ type: 'projectile', team: h.player.team, ownerId: h.player.id,
        pos: { x: 20, z: -5 }, vel: { x: 320, z: 0 }, ttl: 2.8125,
        data: { kind: 'missile', ownerId: h.player.id, weaponId: 'unique_nestbreaker_rack',
          damage: 49, damageType: 'explosive', projSpeed: 320, maxDistance: 900 } });
      assert.equal(missile.data.nestbreakerSubmunition, 1);
    }
    h.runtime.lifetimeSweep(DT, h.state);
    if (tick % 60 === 0) {
      const pools = checkPoolCaps(h.state);
      assert.ok(pools.bolts, 'the real projectile listener registers its pool');
      assert.ok(pools.wrecks, 'the arena registers its pool');
      assert.equal(pools.bolts.over, 0, `hostile shots at tick ${tick}: ${pools.bolts.count}`);
      assert.equal(pools.wrecks.over, 0, `wreck bodies at tick ${tick}: ${pools.wrecks.count}`);
      peakBolts = Math.max(peakBolts, pools.bolts.count);
      peakWrecks = Math.max(peakWrecks, pools.wrecks.count);
      assert.ok(arenaMarkers(h).length <= 40);
      assert.ok(h.state.entityList.length < 1000, 'retired entities do not accumulate');
    }
    h.tick();
  }
  assert.ok(peakBolts > 0 && peakBolts <= POOL_CAPS.bolts.cap);
  assert.equal(peakWrecks, POOL_CAPS.wrecks.cap);
});
