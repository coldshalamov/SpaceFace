// NXB-019 — the arena carries useful physical history across preparation intervals: a supply the
// player already spent is never regenerated (NXI-073), and disabled survivors are counted by the
// current round's rule from live entity state (NXI-074). Swarm's three rooms are closed levels whose
// walls and hulks are the cover, so no loose cover rocks exist there to carry over.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import { mines } from '../src/systems/mines.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { terrainAnchors } from '../src/systems/terrainAnchors.js';
import { swarmSupply, SWARM_REPAIR_KIND } from '../src/systems/swarmSupply.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';

const SEED = 4242;
const ARENA = 'helios_core';

function makeFakeFields() {
  const live = new Map();
  return {
    name: 'fields',
    live,
    registerEnvironmental(spec) {
      const id = String(spec && spec.id != null ? spec.id : 'field');
      const record = { ...spec, id };
      live.set(id, record);
      return record;
    },
    unregisterExternal(id) { return live.delete(String(id)); },
    updateExternal(id, patch) {
      const record = live.get(String(id));
      if (record && patch) Object.assign(record, patch);
      return record || null;
    },
    hasExternal(id) { return live.has(String(id)); },
  };
}

function boot({ ruleset = SWARM_RULESET, simTime = 100 } = {}) {
  const state = createGameState(SEED);
  state.simTime = simTime;
  state.entityList = [];
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) {
      emitted.push({ event, payload });
      raw.emit(event, payload);
    },
  };
  let nextId = 1000;
  const helpers = {
    hash32,
    mulberry32,
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = { ...spec, id, alive: true, pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 } };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const player = { id: nextId++, alive: true, type: 'ship', pos: { x: 0, z: 0 }, hull: 50, hullMax: 100 };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  state.player = { cargo: { items: {} } };

  const run = createRunState({ kind: 'survival', ruleset, seed: SEED });
  run.arenaId = ARENA;
  run.phase = 'active';
  run.wave = 1;
  state.run = run;

  const fakeFields = makeFakeFields();
  const registry = { get: (name) => (name === 'fields' ? fakeFields : null) };
  const ctx = { state, bus, helpers, registry };
  mines.init(ctx);
  survivalArena.init(ctx);
  const anchors = Object.create(terrainAnchors);
  anchors.init({ state, bus, helpers });
  return { state, bus, emitted, helpers, fakeFields, anchors, run, player };
}

function liveAnchors(state) {
  return state.entityList.filter((e) => e && e.alive !== false && e.data && e.data.terrainAnchor === true);
}

test('a scored-ruleset wave clear sweeps its loose cover', () => {
  const h = boot({ ruleset: 'scored' });
  {
    // loose_plate is the authored cover phase — it produces cover under any ruleset.
    const plan = { ok: undefined, arenaPhase: 'loose_plate', packages: [{ gateGroup: 'nw' }] };
    h.bus.emit('run:wavePlanned', { wave: 1, plan, tick: 0 });
    const rocks = liveAnchors(h.state);
    assert.ok(rocks.length >= 1, 'scored loose_plate installs cover');
    h.bus.emit('run:waveCleared', { wave: 1 });
    const resolved = h.emitted.filter((e) => e.event === 'encounter:resolved').pop();
    assert.equal(resolved.payload.retainAnchors, false);
    assert.ok(rocks[0].data.despawnAt <= h.state.simTime + 45,
      'outside the swarm interval contract the 45 s aftermath sweep still owns released cover');
  }
});

test('NXI-073 — a collected supply stays spent through the refit interval', () => {
  const h = boot();
  const supply = Object.create(swarmSupply);
  supply.init({ state: h.state, bus: h.bus, helpers: h.helpers });
  try {
    // Cohort kills drop a cell; the player scoops it — index 0 enters the spent ledger.
    // One authoritative death per body (INF-034), so each kill needs its own hull.
    for (let i = 0; i < 14; i++) {
      const victim = h.helpers.spawnEntity({
        type: 'ship', pos: { x: 30 + i, z: 10 }, data: { runCohort: 'survival' },
      });
      victim.alive = false;
      h.bus.emit('entity:killed', { id: victim.id, pos: victim.pos });
    }
    const cell = h.state.entityList.find((e) => e && e.type === 'pickup' && e.data && e.data.kind === SWARM_REPAIR_KIND);
    assert.ok(cell, 'a run-owned kill while hurt drops a repair cell');
    const dropIndex = cell.data.swarmDropIndex;
    h.bus.emit('pickup:collected', { pickupId: cell.id, collectorId: h.player.id });
    assert.ok(!supply._live.has(cell.id));
    assert.ok(supply._spent.has(dropIndex), 'the spent ledger owns the collected cell');

    // The refit interval passes — the ledger must not forget.
    h.bus.emit('run:transitioned', { phase: 'draft' });
    h.bus.emit('run:transitioned', { phase: 'active' });
    assert.ok(supply._spent.has(dropIndex), 'a collected supply stays spent through refit');

    // And a receipt path that re-materializes the same index cannot re-arm it.
    const ghost = h.helpers.spawnEntity({
      type: 'pickup', pos: { x: 0, z: 0 },
      data: { kind: SWARM_REPAIR_KIND, swarmRepair: true, swarmDropIndex: dropIndex, despawnAt: 999 },
    });
    h.bus.emit('entity:spawned', { entity: ghost });
    assert.ok(!supply._live.has(ghost.id), 'a spent index can never pay twice, even re-spawned');
  } finally {
    supply.destroy?.();
  }
});

test('NXI-074 — disabled survivors are counted by live state under the cohort rule', () => {
  const wave = Object.create(survivalWave);
  const state = createGameState(SEED);
  const entities = new Map();
  const live1 = { id: 11, alive: true };
  const dead = { id: 12, alive: false };
  const disabled = { id: 13, alive: true, data: { disabled: true } };
  entities.set(11, live1); entities.set(12, dead); entities.set(13, disabled);
  state.entities = entities;
  wave.state = state;
  wave._cohort = new Map([[11, {}], [12, {}], [13, {}]]);
  // The current round rule resolves at clear-check time: the dead body is disabled history,
  // the disabled survivor counts once — from the entity's live state, not a stale member flag.
  assert.equal(wave._disabledCohortCount(), 2);
  disabled.data.disabled = false;
  assert.equal(wave._disabledCohortCount(), 1, 'the count tracks live state — a re-enabled hull stops counting');
});
