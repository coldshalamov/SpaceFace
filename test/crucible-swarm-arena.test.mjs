// PQ-135 — the swarm debris field. The Crucible's weapons are physical; this is what they need.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { ensureCombatState } from '../src/combat/runtime.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { mulberry32 } from '../src/core/rng.js';
import { createRunState } from '../src/core/runState.js';
import { createSimulation } from '../src/core/sim.js';
import { ATTACHMENT_DEFS } from '../src/data/combatDefs.js';
import { planFoundryRockStockpiles } from '../src/data/foundryArenaPlan.js';
import { foundryHallFieldSpot, foundryHallRoute } from '../src/data/foundryHall.js';
import { spaceDebrisCap, spaceDebrisPocketAt } from '../src/data/swarmSpaceLevels.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { isThrowableRock } from '../src/systems/masslineThrow.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { clearanceFootprint } from '../src/systems/swarmSafety.js';
import { activeSwarmSpaceLevel } from '../src/systems/swarmSpaceLevelRuntime.js';
import {
  SWARM_DEBRIS_KEEP_RADIUS,
  SWARM_DEBRIS_MAX,
  SWARM_DEBRIS_SAFE_RADIUS,
  SWARM_DEBRIS_SEPARATION,
  SWARM_DEBRIS_TAG,
  SWARM_DEBRIS_TARGET,
  SWARM_WRECK_KEEP,
  planSwarmDebris,
  SWARM_OPTIC_TAG,
  swarmArena,
} from '../src/systems/swarmArena.js';
import { compileSwarmOptic } from '../src/data/opticStructures.js';
import { PRODUCTION_INIT_ORDER, PRODUCTION_UPDATE_ORDER } from '../src/runtime/authoritativeSystemManifest.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { SWARM_MAW_OFFCUT_TAG } from '../src/data/swarmMawOffcut.js';

const SEED = 4242;
const ARENA = 'helios_core';
const REACH = ATTACHMENT_DEFS.find(def => def.id === 'tether_standard').maxLength;

function boot({ ruleset = SWARM_RULESET, playerAt = { x: 0, z: 0 }, arenaId = ARENA } = {}) {
  const state = createGameState(SEED);
  const bus = createBus();
  const spawned = [];
  const helpers = {
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = { ...spec, id, alive: true, pos: { x: spec.pos.x, z: spec.pos.z } };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      spawned.push(entity);
      return entity;
    },
  };
  const player = { id: state.nextEntityId++, alive: true, pos: { ...playerAt }, type: 'ship' };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;

  const ctx = { state, bus, helpers };
  runSession.init(ctx);
  survivalRun.init(ctx);
  swarmArena.init(ctx);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset, seed: SEED, arenaId });
  return { state, bus, helpers, spawned, player, ctx };
}

function planFor(wave, arenaId = ARENA) {
  return planWave({ seed: SEED, arenaId, wave, ruleset: SWARM_RULESET });
}

// survivalArena fixes the room and installs its physical walls before swarmArena stocks it.
function openRoom(t, arenaId = ARENA) {
  const sim = createSimulation({ seed: SEED, systems: [survivalArena, swarmArena] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  state.run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: SEED });
  Object.assign(state.run, { arenaId, phase: 'active' });
  const player = sim.spawn({ type: 'ship', isPlayer: true, radius: 12, pos: { x: 980, z: -410 } });
  state.playerId = player.id;
  function plan(wave) {
    state.run.wave = wave;
    bus.emit('run:wavePlanned', { wave, plan: planFor(wave, arenaId), tick: state.tick });
  }
  plan(1);
  function refresh() {
    state.simTime += 3;
    state.tick += 180;
    sim.registry.get('swarmArena').update();
  }
  return { state, player, plan, refresh, helpers: sim.helpers,
    room: activeFoundryHall(state) || activeSwarmSpaceLevel(state) };
}

function inReach(h) {
  return rocks(h).filter(rock => isThrowableRock(rock) && rock.physicsBody.mass <= 20
    && Math.hypot(rock.pos.x - h.player.pos.x, rock.pos.z - h.player.pos.z) <= REACH);
}

function rocks(h) {
  return h.state.entityList.filter(
    (e) => e.alive !== false && e.data && e.data[SWARM_DEBRIS_TAG],
  );
}

test('swarmArena initializes and refreshes terrain on the production route', () => {
  assert.ok(PRODUCTION_INIT_ORDER.includes('swarmArena'));
  assert.ok(PRODUCTION_UPDATE_ORDER.includes('swarmArena'));
  assert.equal(typeof swarmArena.update, 'function');
});

// FOUNDRY-HALL-1: an open-space arena still lays fresh cover around a pilot who leaves the field;
// the Foundry is a closed hall whose mass stays in the hall (next test).
test('boosting out of an open arena field replenishes bounded cover during the round', () => {
  const arenaId = 'ceres_belt';
  const h = boot({ arenaId });
  h.bus.emit('run:wavePlanned', { wave: 1, plan: planFor(1, arenaId) });
  h.state.mode = 'flight';
  h.state.run.phase = 'active';
  h.state.run.wave = 1;
  h.player.pos.x += 1500;
  h.state.simTime = 3;
  const before = h.spawned.length;
  swarmArena.update();
  assert.ok(h.spawned.length > before, 'the pursuit has fresh physical obstacles');
  assert.ok(rocks(h).length <= SWARM_DEBRIS_MAX * 2, 'old and new cover remain bounded');
  const stationary = h.spawned.length;
  h.state.simTime = 6;
  swarmArena.update();
  assert.equal(h.spawned.length, stationary, 'remaining in the pocket does not grow terrain');
});

test('the Foundry field follows the fight but never lands outside the level', (t) => {
  const h = openRoom(t);
  const hall = h.room;
  assert.ok(hall, 'a Foundry Swarm run builds its level');
  // Fly to a corner of the level: the field re-forms around the fight, on the level's floor only.
  h.player.pos.x = hall.at.x + 2400;
  h.player.pos.z = hall.at.z - 1800;
  h.plan(4);
  assert.ok(inReach(h).length > 0, 'the fight has mass within reach of the starting line');
  assert.ok(rocks(h).length <= SWARM_DEBRIS_MAX);
  for (const rock of rocks(h)) {
    assert.ok(foundryHallFieldSpot(hall, rock.pos.x, rock.pos.z, clearanceFootprint(rock)),
      'the whole collider clears the walls, doors and freight lane');
  }
});

test('a rock within range across the Foundry partition does not count as accessible', t => {
  const h = openRoom(t);
  const { room, player } = h;
  player.pos.x = room.at.x + 1210;
  player.pos.z = room.at.z + 300;
  const blocked = ({ pos }) => foundryHallRoute(room, player.pos.x, player.pos.z, pos.x, pos.z, {});
  assert.ok(inReach(h).length && inReach(h).every(blocked), 'the east aisle is behind steel');
  h.refresh();
  assert.ok(inReach(h).some(rock => !blocked(rock)), 'the pilot can rope a rock on the wing floor');
});

for (const arenaId of [ARENA, 'cryo_drift', 'lagrange_crucible']) {
  test(`${arenaId} keeps a throwable in reach during a pursuit, even with full piles`, t => {
    const h = openRoom(t, arenaId);
    const { room, player } = h;
    const cap = room.isSpaceLevel ? spaceDebrisCap(room) : SWARM_DEBRIS_MAX;
    const opening = rocks(h);
    assert.ok(inReach(h).length, 'the launch has ammunition');
    for (const [x, z] of [[-1250, -500], [950, -950], [-800, 1150]]) {
      player.pos.x = room.at.x + x;
      player.pos.z = room.at.z + z;
      h.refresh();
      const near = inReach(h);
      assert.ok(near.length, `a light rock is in reach at ${x}, ${z}`);
      for (const rock of near) {
        assert.ok(Math.hypot(rock.pos.x - player.pos.x, rock.pos.z - player.pos.z) >= SWARM_DEBRIS_SAFE_RADIUS);
      }
      const field = rocks(h);
      assert.ok(field.length <= cap);
      assert.ok(opening.every(rock => field.includes(rock)), 'the opening bodies survive');
      h.refresh();
      assert.deepEqual(rocks(h).map(r => r.id), field.map(r => r.id), 'holding position adds nothing');
    }
  });
}

test('live throws stay in flight and leave space for the next full launch pile', t => {
  const h = openRoom(t, 'cryo_drift');
  const { room, player, state } = h;
  const launch = room.debrisPockets.find(pocket => pocket.spots);
  const atLaunch = rock => spaceDebrisPocketAt(room, rock.pos.x, rock.pos.z, clearanceFootprint(rock)) === launch;
  for (const rock of rocks(h).filter(atLaunch)) h.helpers.removeEntity(rock.id);
  player.pos.x = launch.x + 600;
  player.pos.z = launch.z;
  const throws = rocks(h).map(rock => {
    recordImpulseProvenance(rock, {
      actorId: player.id, tag: 'massline_throw', appliedTick: state.tick, magnitude: 90,
    });
    return { rock, x: rock.pos.x, z: rock.pos.z };
  });
  h.refresh();
  assert.equal(rocks(h).length, throws.length, 'the launch slots are reserved');
  for (const { rock, x, z } of throws) assert.deepEqual([rock.pos.x, rock.pos.z], [x, z]);
  player.pos.x++;
  h.refresh();
  assert.equal(rocks(h).filter(atLaunch).length, launch.spots.length);
});

test('a swarm wave installs a real debris field, not three landmarks', () => {
  const h = boot();
  h.bus.emit('run:wavePlanned', { wave: 1, plan: planFor(1) });
  const field = rocks(h);
  assert.ok(field.length >= SWARM_DEBRIS_TARGET, `field is dense (${field.length})`);
  assert.ok(field.length <= SWARM_DEBRIS_MAX);
  // terrainAnchors caps at three rocks and refuses to add any when two are present. This is the
  // whole reason this system exists, so assert the difference outright.
  assert.ok(field.length > 3, 'more than terrainAnchors would ever give the fight');
  for (const rock of field) {
    assert.ok(['asteroid', 'wreck'].includes(rock.type), 'physical terrain includes conductive wreckage');
    assert.equal(rock.collides, true);
    assert.ok(rock.mass > 0, 'a monolith has mass — it is a wall, not a decal');
    assert.ok(rock.hull > 0);
    assert.equal(rock.data.terrainAnchor, true, 'the massline can latch it like any other anchor');
  }
});

// e1e436893b3 replaced the pilot's ring and numbered opening banks with four fixed stockpiles.
test('Foundry stockpiles occupy their room spots, clear of the pilot and one another', (t) => {
  const h = openRoom(t);
  const field = rocks(h);
  const piles = planFoundryRockStockpiles(h.room);
  for (const pile of piles) {
    const placed = field.filter(rock => rock.data.stockpileId === pile.id);
    assert.equal(placed.length, pile.spots.length, pile.id);
    for (const spot of pile.spots) {
      assert.ok(placed.some(rock => rock.pos.x === spot.x && rock.pos.z === spot.z), pile.id);
    }
  }
  for (const rock of field) {
    const d = Math.hypot(rock.pos.x - h.player.pos.x, rock.pos.z - h.player.pos.z);
    assert.ok(d >= clearanceFootprint(h.player) + clearanceFootprint(rock) + 8);
  }
  for (let i = 0; i < field.length; i++) {
    for (let j = i + 1; j < field.length; j++) {
      const a = field[i];
      const b = field[j];
      const gap = Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) - clearanceFootprint(a) - clearanceFootprint(b);
      assert.ok(gap >= 8, `rocks ${i}/${j} keep a gap (${gap.toFixed(0)})`);
    }
  }
});

test('the opening field extends across waves, keeping surviving rocks and avoiding repeat top-ups', (t) => {
  const h = openRoom(t);
  const stock = () => rocks(h).filter(rock => rock.data.stockpileId);
  const opening = stock();
  assert.ok(opening.length >= SWARM_DEBRIS_TARGET);
  let previous = rocks(h);
  for (const wave of [2, 3]) {
    h.plan(wave);
    const field = rocks(h);
    assert.deepEqual(stock().map(rock => rock.id), opening.map(rock => rock.id), 'no pile refills over survivors');
    for (const rock of previous) assert.ok(field.includes(rock), 'surviving terrain keeps its identity');
    assert.ok(field.length <= SWARM_DEBRIS_MAX);
    h.plan(wave);
    assert.deepEqual(rocks(h).map((rock) => rock.id), field.map((rock) => rock.id));
    previous = field;
  }
});

test('a destroyed rock is replaced on the next wave', () => {
  const h = boot();
  h.bus.emit('run:wavePlanned', { wave: 1, plan: planFor(1) });
  const field = rocks(h);
  for (const rock of field.filter(r => r.data.stockpileId === 'west_aisle')) {
    rock.alive = false;
    h.state.entities.delete(rock.id);
  }
  const thinned = rocks(h).length;
  h.bus.emit('run:wavePlanned', { wave: 2, plan: planFor(2) });
  assert.ok(rocks(h).length > thinned, 'the field came back toward strength');
  assert.equal(rocks(h).length, field.length);
});



// FOUNDRY-HALL-1: the field-follows-the-fight rules (re-anchor on drift, release what was left
// behind, cancel the release on return) belong to open-space arenas now; the Foundry's hall keeps
// its court where it was built (test above), so these are proved on an open arena.
test('an open arena field follows the fight and releases what it left behind', () => {
  const arenaId = 'ceres_belt';
  const h = boot({ arenaId });
  h.state.simTime = 100;
  h.bus.emit('run:wavePlanned', { wave: 1, plan: planFor(1, arenaId) });
  const before = rocks(h);
  assert.ok(before.length > 3);
  const deadlines = new Map(before.map((rock) => [rock.id, rock.data.despawnAt]));
  h.player.pos.x += SWARM_DEBRIS_KEEP_RADIUS * 3;
  h.bus.emit('run:wavePlanned', { wave: 2, plan: planFor(2, arenaId) });
  const near = rocks(h).filter((r) => Math.hypot(r.pos.x - h.player.pos.x, r.pos.z - h.player.pos.z) <= SWARM_DEBRIS_KEEP_RADIUS);
  assert.ok(near.length > 3, 'the field re-forms around the fight');
  for (const rock of before) {
    assert.ok(rock.data.despawnAt < deadlines.get(rock.id), 'the abandoned rock gets a shorter release deadline');
    assert.equal(rock.alive, true, 'the sweep still owns the rock');
  }
  const rock = before[0];
  const releasedAt = rock.data.despawnAt;
  h.player.pos.x -= SWARM_DEBRIS_KEEP_RADIUS * 3;
  h.bus.emit('run:wavePlanned', { wave: 3, plan: planFor(3, arenaId) });
  assert.ok(rock.data.despawnAt > releasedAt, 'and the release was cancelled when the fight returned');
});

test('the battlefield is let go of — wrecks do not pile up forever in an endless mode', () => {
  // A walk to wave 13 finished with 414 wrecks and 798 live entities, climbing ~35 a wave with
  // nothing removing them. Nobody salvages in a swarm run — there is no beam time in a room holding
  // thirty hostiles — so a wreck is scenery that costs memory, and the curve has no top.
  const h = boot();
  h.state.simTime = 500;
  // Scatter far more wrecks than the arena keeps, at increasing distance.
  const made = [];
  for (let i = 0; i < SWARM_WRECK_KEEP * 3; i++) {
    const id = h.state.nextEntityId++;
    const entity = {
      id, alive: true, type: 'wreck',
      pos: { x: h.player.pos.x + (i + 1) * 25, z: h.player.pos.z },
      data: {},
    };
    h.state.entities.set(id, entity);
    h.state.entityList.push(entity);
    made.push(entity);
  }
  h.bus.emit('run:wavePlanned', { wave: 1, plan: planFor(1) });

  const doomed = made.filter((w) => Number.isFinite(w.data.despawnAt));
  const spared = made.filter((w) => !Number.isFinite(w.data.despawnAt));
  assert.equal(spared.length, SWARM_WRECK_KEEP, 'a recent battlefield is kept');
  assert.equal(doomed.length, made.length - SWARM_WRECK_KEEP);
  for (const w of doomed) assert.ok(w.alive !== false, 'released to the sweep, never deleted by hand');

  // The FURTHEST go: what is released is always off-camera.
  const near = (w) => Math.hypot(w.pos.x - h.player.pos.x, w.pos.z - h.player.pos.z);
  const furthestSpared = Math.max(...spared.map(near));
  const nearestDoomed = Math.min(...doomed.map(near));
  assert.ok(nearestDoomed > furthestSpared, 'everything kept is closer than everything released');
});

test('a second cull releases the NEW excess, not a re-count of what is already going', () => {
  // Under-cull found live: the excess was computed over every wreck including ones already on a
  // release clock, so each pass marked far fewer than it meant to and a run held at ~145 instead
  // of forty.
  const h = boot();
  h.state.simTime = 500;
  const add = (n, from) => {
    for (let i = 0; i < n; i++) {
      const id = h.state.nextEntityId++;
      const e = {
        id, alive: true, type: 'wreck',
        pos: { x: h.player.pos.x + (from + i) * 20, z: h.player.pos.z }, data: {},
      };
      h.state.entities.set(id, e);
      h.state.entityList.push(e);
    }
  };
  const standing = () => h.state.entityList.filter(
    (e) => e.alive !== false && e.type === 'wreck' && !e.data?.[SWARM_DEBRIS_TAG]
      && !(e.data && Number.isFinite(e.data.despawnAt) && e.data.despawnAt <= h.state.simTime + 6),
  ).length;

  add(SWARM_WRECK_KEEP * 2, 0);
  h.bus.emit('run:wavePlanned', { wave: 1, plan: planFor(1) });
  assert.equal(standing(), SWARM_WRECK_KEEP, 'first pass trims to the keep count');

  // A wave's worth of new wreckage arrives; the marked ones have not been swept yet.
  h.state.simTime += 2;
  add(30, 500);
  h.bus.emit('run:wavePlanned', { wave: 2, plan: planFor(2) });
  assert.equal(standing(), SWARM_WRECK_KEEP, 'and the second pass trims the NEW excess too');
});

test('surplus wrecks retire while players stay with their cover and can still claim a released hull', () => {
  const sim = createSimulation({ seed: SEED, systems: [] });
  const { state, bus, helpers, registry } = sim;
  const arena = Object.create(swarmArena);
  try {
    state.mode = 'flight';
    state.simTime = 10;
    state.run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: SEED });
    Object.assign(state.run, { arenaId: ARENA, phase: 'cleanup' });
    const player = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 } });
    state.playerId = player.id;
    arena.init({ state, bus, helpers, registry });
    arena._nextTerrainCheck = Infinity;
    const core = registry.get('core');
    const removals = [];
    bus.on('entity:destroyed', receipt => {
      if (receipt.type === 'wreck') removals.push(receipt);
    });
    const wreck = (x, z, data = {}, vel = { x: 0, z: 0 }) => sim.spawn({
      type: 'wreck', pos: { x, z }, vel, radius: 12, ttl: Infinity, data,
    });
    const latch = body => {
      const attachment = {
        id: 'test-line', ownerId: player.id, targetId: body.id, targetGeneration: body.occupantGeneration,
        defId: 'tether_standard', state: 'active',
      };
      ensureCombatState(state).attachments.byId[attachment.id] = attachment;
      state.player.tether = { active: true, targetId: body.id, attachmentId: attachment.id };
      bus.emit('tether:latched', { sourceId: player.id, targetId: body.id });
    };
    const near = wreck(60, 25);
    const cover = wreck(105, 10, { [SWARM_DEBRIS_TAG]: true });
    const offcut = wreck(590, 0, { [SWARM_MAW_OFFCUT_TAG]: true });
    const foreign = wreck(900, 0, { despawnAt: state.simTime + 1 });
    const releasedTerrain = sim.spawn({
      type: 'asteroid', pos: { x: 100, z: -40 }, radius: 14,
      data: { [SWARM_OPTIC_TAG]: true, despawnAt: state.simTime + 1 },
    });
    let held, lateHeld, thrown;

    for (let wave = 1; wave <= 5; wave++) {
      state.run.wave = wave;
      for (let i = 0; i < 22; i++) {
        const angle = i * 0.29 + wave * 0.12;
        const radius = 175 + i * 8;
        wreck(Math.cos(angle) * radius, Math.sin(angle) * radius);
      }
      if (wave === 5) {
        held = wreck(570, 0);
        latch(held);
        lateHeld = wreck(690, 0);
        thrown = wreck(610, 0, {}, { x: 90, z: 0 });
        recordImpulseProvenance(thrown, {
          actorId: player.id, tag: 'massline_throw', appliedTick: state.tick, magnitude: 90,
        });
      }
      bus.emit('run:wavePlanned', { wave, plan: planFor(wave) });
      for (let step = 0; step < 720; step++) {
        state.tick++;
        state.simTime += 1 / 60;
        arena.update();
        if (wave === 5 && step === 359) latch(lateHeld);
        core.lifetimeSweep(1 / 60, state);
        bus.flush();
      }
    }

    const ordinary = state.entityList.filter(entity => entity.alive && entity.type === 'wreck'
      && entity !== held && entity !== lateHeld && entity !== thrown && !entity.data?.[SWARM_DEBRIS_TAG]
      && !entity.data?.[SWARM_MAW_OFFCUT_TAG]);
    assert.equal(ordinary.length, SWARM_WRECK_KEEP, 'the pilot stays put while surplus hulks leave');
    for (const body of [near, held, lateHeld, thrown, cover, offcut, releasedTerrain]) {
      assert.equal(state.entities.get(body.id), body, `the retained body ${body.id} survives`);
    }
    assert.equal(state.player.tether.targetId, lateHeld.id);
    assert.equal(removals.find(({ entity }) => entity === foreign)?.reason, undefined,
      'an unrelated deadline keeps its ordinary destruction receipt');
    const retirements = removals.filter(({ reason }) => reason === 'swarm-wreck-surplus');
    assert.equal(retirements.length, 111 - SWARM_WRECK_KEEP);
    for (const receipt of retirements) {
      assert.equal(receipt.occupantGeneration, receipt.entity.occupantGeneration);
      assert.equal(receipt.entity.alive, false, 'the presentation handoff follows physical expiry');
    }
  } finally {
    arena.destroy();
    sim.dispose();
  }
});

test('a wreck someone else already put a shorter clock on keeps its own deadline', () => {
  const h = boot();
  h.state.simTime = 500;
  const id = h.state.nextEntityId++;
  const owned = {
    id, alive: true, type: 'wreck',
    pos: { x: h.player.pos.x + 9000, z: h.player.pos.z },
    data: { despawnAt: 501 },
  };
  h.state.entities.set(id, owned);
  h.state.entityList.push(owned);
  for (let i = 0; i < SWARM_WRECK_KEEP + 5; i++) {
    const wid = h.state.nextEntityId++;
    const e = { id: wid, alive: true, type: 'wreck', pos: { x: h.player.pos.x + i, z: 0 }, data: {} };
    h.state.entities.set(wid, e);
    h.state.entityList.push(e);
  }
  h.bus.emit('run:wavePlanned', { wave: 1, plan: planFor(1) });
  assert.equal(owned.data.despawnAt, 501, 'another owner’s sooner deadline is left alone');
});

test('the Gauntlet is untouched — no debris, exactly as it shipped', () => {
  const h = boot({ ruleset: 'scored' });
  h.bus.emit('run:wavePlanned', { wave: 1, plan: planWave({ seed: SEED, arenaId: ARENA, wave: 1 }) });
  assert.equal(rocks(h).length, 0);
});

test('the field never grows into terrain that is already there', () => {
  // A station or a sector asteroid in the bubble must not get a monolith poured on top of it.
  const existing = [{ x: 200, z: 0, radius: 90 }, { x: -260, z: 120, radius: 60 }];
  const spots = planSwarmDebris({
    anchor: { x: 0, z: 0 },
    existing,
    want: SWARM_DEBRIS_TARGET,
    rng: mulberry32(99),
  });
  assert.ok(spots.length > 0);
  for (const spot of spots) {
    for (const other of existing) {
      const gap = Math.hypot(spot.x - other.x, spot.z - other.z) - spot.radius - other.radius;
      assert.ok(gap >= SWARM_DEBRIS_SEPARATION - 1, `kept clear of existing terrain (${gap.toFixed(0)})`);
    }
  }
});

test('placement is deterministic and takes no RNG but the one it is handed', () => {
  const args = { anchor: { x: 40, z: -80 }, existing: [], want: 10 };
  const a = planSwarmDebris({ ...args, rng: mulberry32(7) });
  const b = planSwarmDebris({ ...args, rng: mulberry32(7) });
  assert.deepEqual(a, b);
  const c = planSwarmDebris({ ...args, rng: mulberry32(8) });
  assert.notDeepEqual(c, a);
});

test('wave 1 stamps the Helios fuse once, and ending the run releases it', () => {
  const h = boot();
  h.bus.emit('run:wavePlanned', { wave: 1, plan: planFor(1) });
  const optic = h.state.entityList.filter((entity) => entity.data && entity.data[SWARM_OPTIC_TAG]);
  const layout = compileSwarmOptic(ARENA);
  assert.equal(optic.length, layout.bodies.length);
  assert.ok(optic.some((entity) => entity.data.opticMaterial === 'diamond'));
  assert.ok(optic.some((entity) => entity.data.opticMaterial === 'stone'));
  for (const entity of optic) {
    const d = Math.hypot(entity.pos.x - h.player.pos.x, entity.pos.z - h.player.pos.z);
    assert.ok(d >= SWARM_DEBRIS_SAFE_RADIUS, `optic rock at ${d.toFixed(0)}`);
    assert.equal(entity.data.swarmArenaDebris, undefined);
  }
  h.bus.emit('run:wavePlanned', { wave: 2, plan: planFor(2) });
  const again = h.state.entityList.filter((entity) => entity.data && entity.data[SWARM_OPTIC_TAG] && !Number.isFinite(entity.data.despawnAt));
  assert.equal(again.length, layout.bodies.length);
  h.bus.emit('run:ended', { outcome: 'defeat' });
  for (const entity of optic) {
    assert.ok(Number.isFinite(entity.data.despawnAt));
  }
});

test('the run ending hands the whole field back to the engine sweep', () => {
  const h = boot();
  h.bus.emit('run:wavePlanned', { wave: 1, plan: planFor(1) });
  const field = rocks(h);
  assert.ok(field.length > 0);
  h.bus.emit('run:ended', { outcome: 'defeat' });
  for (const rock of field) {
    assert.ok(Number.isFinite(rock.data.despawnAt), 'every rock has a despawn time');
    assert.ok(rock.alive !== false, 'and none was deleted by hand — the sweep owns that');
  }
});
