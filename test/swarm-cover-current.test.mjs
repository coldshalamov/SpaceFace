// PB-SWARM-C — SF-067 breaking cover.
//
// SF-067: a tagged cover rock wears under real impacts, fractures into two smaller remnant rocks
// that stay physical (colliding, census-owned, massline-throwable), and a remnant that breaks
// again dies without recursing — the room deforms, it never silently deletes.
// SF-071's sluice window left with the Cinder Sluice (fh2-x-swarm-rooms-cut); the same
// warning/surge/calm window lives on in the Foundry's Powered Conveyor trial, pinned by
// m20-room-with-a-different-law.test.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import {
  SWARM_DEBRIS_TAG,
  swarmArena,
} from '../src/systems/swarmArena.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';

const SEED = 4242;
const HELIOS = 'helios_core';

// ---- SF-067 harness --------------------------------------------------------

function bootSwarmArena() {
  const state = createGameState(SEED);
  const bus = createBus();
  const heard = [];
  const rawEmit = bus.emit.bind(bus);
  bus.emit = (event, payload) => {
    heard.push({ event, payload });
    return rawEmit(event, payload);
  };
  const helpers = {
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = {
        ...spec,
        id,
        alive: true,
        pos: { x: spec.pos.x, z: spec.pos.z },
        vel: spec.vel ? { ...spec.vel } : { x: 0, z: 0 },
        data: { ...(spec.data || {}) },
      };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const player = {
    id: state.nextEntityId++, alive: true, type: 'ship',
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
  };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;

  const ctx = { state, bus, helpers };
  runSession.init(ctx);
  survivalRun.init(ctx);
  swarmArena.init(ctx);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed: SEED, arenaId: HELIOS });
  state.run.phase = 'active';
  return { state, bus, heard, player, system: swarmArena };
}

function wavePlan(wave) {
  return planWave({ seed: SEED, arenaId: HELIOS, wave, ruleset: SWARM_RULESET });
}

function debrisRocks(h) {
  return h.state.entityList.filter(
    (e) => e.type === 'asteroid' && e.alive !== false && e.data && e.data[SWARM_DEBRIS_TAG] === true,
  );
}

function impact(h, rockId, { speed = 40, dp = 330, tick = 0 } = {}) {
  h.bus.emit('physics:impact', {
    aId: rockId,
    bId: h.player.id,
    preSolveClosingSpeed: speed,
    dp,
    tick,
  });
}

// ---- SF-067 ---------------------------------------------------------------

test('cover wears only under real hits during a live fight — brushes and paused phases do not chip', () => {
  const h = bootSwarmArena();
  h.bus.emit('run:wavePlanned', { wave: 1, plan: wavePlan(1) });
  const rock = debrisRocks(h)[0];
  assert.ok(rock, 'wave 1 installs tagged cover');

  const hull0 = rock.hull;
  // A brush below the closing-speed floor is a nudge, not damage.
  impact(h, rock.id, { speed: 5, dp: 9999, tick: 0 });
  assert.equal(rock.hull, hull0, 'sub-floor brush must not chip');
  // A real hit chips: hull drops by dp / WEAR_DIV and the render seam mirrors it.
  impact(h, rock.id, { speed: 60, dp: 550, tick: 0 });
  assert.equal(rock.hull, hull0 - 5, 'a real hit wears hull');
  assert.equal(rock.data.oreHP, Math.max(0, Math.round(rock.hull)), 'oreHP mirrors hull');
  assert.ok(rock.data.miningWear > 0, 'wear is visible before the rock lets go');
  // The tick gap: a second impact inside the window does not double-chip the same rock.
  impact(h, rock.id, { speed: 60, dp: 550, tick: 5 });
  assert.equal(rock.hull, hull0 - 5, 'tick gap refuses a same-window second chip');
  impact(h, rock.id, { speed: 60, dp: 550, tick: 11 });
  assert.equal(rock.hull, hull0 - 10, 'the next window chips again');

  // Paused phases leave cover alone entirely.
  const saved = rock.hull;
  h.state.run.phase = 'draft';
  impact(h, rock.id, { speed: 60, dp: 9999, tick: 30 });
  assert.equal(rock.hull, saved, 'a non-active phase never wears cover');
  h.state.run.phase = 'active';
});

test('a worn-through rock fractures into two smaller throwable remnants, owned by the same census', () => {
  const h = bootSwarmArena();
  h.bus.emit('run:wavePlanned', { wave: 1, plan: wavePlan(1) });
  const rock = debrisRocks(h)[0];
  const parentDespawn = rock.data.despawnAt;
  const censusBefore = h.system._ids.length;

  rock.hull = 5;
  h.state.simTime = 100;
  impact(h, rock.id, { speed: 40, dp: 5500, tick: 0 });

  assert.equal(rock.alive, false, 'the parent lets go');
  const fractured = h.heard.find((e) => e.event === 'swarmArena:debrisFractured');
  assert.ok(fractured, 'fracture event emitted');
  assert.equal(fractured.payload.id, rock.id);
  assert.equal(fractured.payload.remnantIds.length, 2, 'two remnants');
  const chunked = h.heard.filter((e) => e.event === 'asteroid:chunked' && e.payload.parentId === rock.id);
  assert.equal(chunked.length, 2, 'one chunk receipt per remnant');
  assert.ok(
    h.heard.some((e) => e.event === 'asteroid:destroyed' && e.payload.id === rock.id),
    'the parent goes through the ordinary destroyed route',
  );

  let censusDelta = 0;
  for (const id of fractured.payload.remnantIds) {
    const rem = h.state.entities.get(id);
    assert.ok(rem && rem.alive !== false, `remnant ${id} is live`);
    assert.ok(rem.collides === true, 'remnant still collides');
    assert.ok(rem.radius < rock.radius, 'remnant is smaller than the parent');
    assert.equal(rem.data[SWARM_DEBRIS_TAG], true, 'remnant stays census-owned');
    assert.equal(rem.data.isChunk, true, 'remnant is marked so physics promotes it dynamic');
    assert.equal(rem.data.tetherPayload, true, 'the massline can pick it up');
    assert.equal(rem.data.terrainAnchor, true, 'remnant still anchors the room');
    assert.ok(
      Number.isFinite(rem.data.despawnAt) && rem.data.despawnAt <= parentDespawn,
      'remnant inherits the parent clock, never outlives it',
    );
    assert.ok(h.system._ids.includes(id), 'remnant joins the debris census');
    censusDelta++;
  }
  assert.equal(h.system._ids.length, censusBefore + censusDelta - 0,
    'census gains the remnants (the dead parent stays listed until the sweep counts it out)');

  // The room deforms, it does not vanish: next-wave setup keeps the remnants alive.
  h.bus.emit('run:wavePlanned', { wave: 2, plan: wavePlan(2) });
  for (const id of fractured.payload.remnantIds) {
    const rem = h.state.entities.get(id);
    assert.ok(rem && rem.alive !== false, 'remnant survives next-wave setup');
  }
});

test('a remnant that breaks again just dies — leftovers never recurse', () => {
  const h = bootSwarmArena();
  h.bus.emit('run:wavePlanned', { wave: 1, plan: wavePlan(1) });
  const rock = debrisRocks(h)[0];
  rock.hull = 5;
  impact(h, rock.id, { speed: 40, dp: 5500, tick: 0 });
  const fractured = h.heard.find((e) => e.event === 'swarmArena:debrisFractured');
  const remnantId = fractured.payload.remnantIds[0];
  const remnant = h.state.entities.get(remnantId);
  const chunksBefore = h.heard.filter((e) => e.event === 'asteroid:chunked').length;

  remnant.hull = 5;
  impact(h, remnantId, { speed: 40, dp: 5500, tick: 20 });

  assert.equal(remnant.alive, false, 'the remnant dies');
  assert.equal(
    h.heard.filter((e) => e.event === 'asteroid:chunked').length,
    chunksBefore,
    'a chunk breaking spawns no further chunks',
  );
  const lastFracture = h.heard.filter((e) => e.event === 'swarmArena:debrisFractured').pop();
  assert.deepEqual(
    lastFracture.payload.remnantIds,
    [],
    'a terminal break reports an empty remnant set — leftovers never recurse',
  );
});

test('run release hands debris to the engine sweep — a mid-fight rock is never yanked', () => {
  const h = bootSwarmArena();
  h.bus.emit('run:wavePlanned', { wave: 1, plan: wavePlan(1) });
  const rocks = debrisRocks(h);
  assert.ok(rocks.length > 0);
  h.system._release('test');
  for (const rock of rocks) {
    assert.ok(rock.alive !== false, 'release does not delete');
    assert.ok(Number.isFinite(rock.data.despawnAt), 'release sets the ordinary despawn clock');
  }
});
