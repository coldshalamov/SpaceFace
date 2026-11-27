// SEED-PC-04 — an ordinary populated sector with no alien sites still meets one unmoored
// drifter: kinematic scenery (never a combatant), dead-set persisted, posture/flee ticking.
import test from 'node:test';
import assert from 'node:assert/strict';
import { materializeAlienEcology, tickAlienEcology, handleAlienEcologyEvent } from '../src/systems/alienEcology.js';
import { alienSitesForSector } from '../src/data/alienEcology.js';
import { faunaSpeciesById } from '../src/data/alienFauna.js';
import { ensureAlienEcologyState } from '../src/data/alienEcologyState.js';
import { mulberry32, hash32 } from '../src/core/rng.js';

const SECTOR_ID = 'sector_test_ordinary';
// A sector definition with stations but no alien sites (alienSitesForSector must agree).
function makeSector() {
  return {
    id: SECTOR_ID,
    stations: [
      { id: 'st_a', x: 200, z: 150 },
      { id: 'st_b', x: -600, z: 400 },
    ],
  };
}

function makeState() {
  return {
    meta: { seed: 47 },
    simTime: 10,
    tick: 1,
    playerId: 1,
    entities: new Map(),
    entityList: [],
    world: { currentSectorId: SECTOR_ID, sectors: {}, activeSector: null },
  };
}

function makeWorld(state) {
  return {
    state,
    helpers: {
      mulberry32,
      hash32,
      spawnEntity: (spec) => {
        const e = { ...spec, alive: true, pos: { x: spec.pos.x, z: spec.pos.z }, vel: { x: 0, z: 0 } };
        e.id = state.entities.size + 1;
        state.entities.set(e.id, e);
        state.entityList.push(e);
        return e;
      },
    },
    _toGlobal: (local) => ({ x: local.x, z: local.z }),
    _toLocal: (pos) => ({ x: pos.x, z: pos.z }),
    bus: { emit: () => {}, on: () => {} },
  };
}

test('the test sector is ordinary: no alien sites anchor there', () => {
  assert.equal(alienSitesForSector(SECTOR_ID).length, 0);
});

test('an ordinary populated sector materializes one unmoored drifter', () => {
  const state = makeState();
  const world = makeWorld(state);
  const active = { dressing: [], pois: [] };
  materializeAlienEcology(world, makeSector(), active);
  const fauna = state.entityList.filter((e) => e.type === 'fauna');
  assert.equal(fauna.length, 1, 'exactly one ambient drifter');
  const drifter = fauna[0];
  const species = faunaSpeciesById(drifter.data.ecology.speciesId);
  assert.equal(species.role, 'drifter');
  assert.equal(drifter.collides, false, 'never a collision body');
  assert.equal(drifter.physicsBody, false, 'never a physics combatant');
  assert.equal(drifter.data.ecology.faunaKey, `ambient_drifter:${SECTOR_ID}`);
  assert.equal(drifter.data.ecology.migration, null, 'unmoored — no site route');
  assert.equal(active.dressing.length, 1, 'the drifter joins the active dressing set');
  // Away from stations: the open pocket keeps its distance.
  for (const st of makeSector().stations) {
    assert.ok(Math.hypot(drifter.pos.x - st.x, drifter.pos.z - st.z) > 400, 'open pocket, not a dockside pet');
  }
});

test('no drifter in a survival arena or a stationless void', () => {
  const surv = makeState();
  surv.run = { kind: 'survival' };
  materializeAlienEcology(makeWorld(surv), makeSector(), { dressing: [], pois: [] });
  assert.equal(surv.entityList.filter((e) => e.type === 'fauna').length, 0);
  const empty = makeState();
  materializeAlienEcology(makeWorld(empty), { id: 'sector_void', stations: [] }, { dressing: [], pois: [] });
  assert.equal(empty.entityList.filter((e) => e.type === 'fauna').length, 0);
});

test('a second materialization does not double-spawn, and a kill never respawns', () => {
  const state = makeState();
  const world = makeWorld(state);
  const active = { dressing: [], pois: [] };
  materializeAlienEcology(world, makeSector(), active);
  materializeAlienEcology(world, makeSector(), active);
  assert.equal(state.entityList.filter((e) => e.type === 'fauna').length, 1, 'no twins');
  const drifter = state.entityList.find((e) => e.type === 'fauna');
  handleAlienEcologyEvent(world, 'entity:killed', { id: drifter.id });
  const rec = ensureAlienEcologyState(state).sites[`ambient_drifter:${SECTOR_ID}`];
  assert.equal(rec.deadFauna[`ambient_drifter:${SECTOR_ID}`], true, 'the kill enters the dead set');
  drifter.alive = false;
  state.entities.delete(drifter.id);
  state.entityList.splice(state.entityList.indexOf(drifter), 1);
  materializeAlienEcology(world, makeSector(), active);
  assert.equal(state.entityList.filter((e) => e.type === 'fauna').length, 0, 'dead drifters stay dead');
});

test('the drifter posture/flee engine ticks in a site-less sector', () => {
  const state = makeState();
  const world = makeWorld(state);
  materializeAlienEcology(world, makeSector(), { dressing: [], pois: [] });
  const drifter = state.entityList.find((e) => e.type === 'fauna');
  const x0 = drifter.pos.x, z0 = drifter.pos.z;
  for (let i = 0; i < 120; i += 1) {
    state.simTime += 1 / 60;
    state.tick += 1;
    tickAlienEcology(world, 1 / 60);
  }
  const moved = Math.hypot(drifter.pos.x - x0, drifter.pos.z - z0);
  assert.ok(moved > 0.5, `the drifter walks its drift posture (moved ${moved.toFixed(2)})`);
});
