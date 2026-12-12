// fh2-sector-alien-predator-site-set-once: the D07 predator-silence lookup rides the
// versioned fauna cast built once (predatorSiteIds set), not a per-tick predatorsOn
// rescan plus a per-site some() scan. Behaviour must be identical: a live heat-hunter
// (furnace_maw) on the site silences the needle swarm to its idle drive at range;
// once the maw is gone the same swarm reacts to the same hull at the same range.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32, hash32 } from '../src/core/rng.js';
import { ensureAlienEcologyState } from '../src/data/alienEcologyState.js';
import { materializeAlienEcology, tickAlienEcology } from '../src/systems/alienEcology.js';

function makeWorld(state) {
  return {
    state,
    helpers: {
      mulberry32,
      hash32,
      spawnEntity: (spec) => {
        const e = { ...spec, alive: true, pos: { x: spec.pos.x, z: spec.pos.z } };
        e.id = state.entities.size + 100;
        state.entities.set(e.id, e);
        state.entityList.push(e);
        return e;
      },
      removeEntity: (id) => {
        const e = state.entities.get(id);
        if (e) e.alive = false;
      },
    },
    _toGlobal: (local) => ({ x: local.x, z: local.z }),
    _toLocal: (pos) => ({ x: pos.x, z: pos.z }),
    active: { dressing: [], pois: [] },
    bus: { emit: () => {} },
  };
}

test('predator site set: live maw silences the swarm, gone maw lets it react', () => {
  const state = {
    meta: { seed: 47 },
    simTime: 0,
    playerId: 1,
    entities: new Map(),
    entityList: [],
    player: { cargo: { items: {}, usedVolume: 0, usedMass: 0, capVolume: 50, capMass: 50 } },
    world: { currentSectorId: 'sector_sker_haven', sectors: {} },
  };
  const world = makeWorld(state);
  materializeAlienEcology(world, { id: 'sector_sker_haven' }, { dressing: [], pois: [] });
  const ae = ensureAlienEcologyState(state);
  const rec = ae.sites.harvest_deep;
  assert.ok(rec, 'harvest_deep site record materialized');
  rec.state = 'awake';

  const faunaAtSite = (speciesId) => state.entityList.find((e) => e.type === 'fauna'
    && e.data.ecology.siteId === 'harvest_deep' && e.data.ecology.speciesId === speciesId);
  const maw = faunaAtSite('furnace_maw');
  const needle = faunaAtSite('needle_swarm');
  assert.ok(maw && needle, 'harvest_deep cast carries both maw and needle swarm');

  const player = { id: 1, type: 'player', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
  state.entities.set(1, player);
  state.entityList.push(player);
  const parkPlayerOffSwarm = () => {
    // 200 units out: inside needle alertR (420), outside its threatenR (150).
    player.pos.x = needle.pos.x + 200;
    player.pos.z = needle.pos.z;
  };

  // Live maw: the swarm is silenced to idle ('drift') despite the mid-band beat
  // and the hull inside its notice ring.
  parkPlayerOffSwarm();
  state.simTime += 1 / 60;
  tickAlienEcology(world, 1 / 60);
  const cache = ae._faunaScanCache;
  assert.ok(cache.predatorSiteIds instanceof Set, 'predator set rides the fauna cache');
  assert.equal(cache.predatorSiteIds.has('harvest_deep'), true, 'maw site is in the set');
  assert.equal(needle.data.ecology.driveState, 'drift', 'silenced swarm holds its idle drive');

  // Maw gone (alive=false + sweep removal, the core lifetime path): the same
  // swarm at the same range now reacts — tense drive 'defend' on an awake site.
  maw.alive = false;
  state.entities.delete(maw.id);
  state.entityList.splice(state.entityList.indexOf(maw), 1);
  needle.data.ecology.driveState = 'investigate';
  needle.data.ecology.fleeFrom = null;
  parkPlayerOffSwarm();
  state.simTime += 1 / 60;
  tickAlienEcology(world, 1 / 60);
  assert.equal(cache.predatorSiteIds.has('harvest_deep'), false, 'dead maw leaves the set');
  assert.equal(needle.data.ecology.driveState, 'defend', 'unsilenced swarm reacts to the hull');
});
