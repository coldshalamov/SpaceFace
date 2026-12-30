// The world keeps three sectors at a time and lets the rest go. Roadside scenes go with them: flown
// through the real world system and the real door, sector by sector.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { bindPlants } from '../src/runtime/plantRuntime.js';
import flightPlants from '../src/runtime/flightPlants.js';
import { asteroidSites } from '../src/systems/asteroidSites.js';
import { world } from '../src/systems/world.js';
import { RESIDENCY_TIER, sectorGlobalOrigin, sectorMembershipAtGlobal } from '../src/data/sectorCoordinates.js';

const HELIOS = 'sector_helios_prime';
const CERES = 'sector_ceres_belt';
const AWAY = ['sector_tethys_junction', 'sector_sedna_dark', 'sector_vesta_forge', 'sector_io_reach'];

function flight(t, plants) {
  const hub = bindPlants(plants);
  const sim = createSimulation({ seed: 4242, systems: [asteroidSites, world, hub] });
  t.after(() => { sim.registry.get('plants').destroy(); sim.dispose(); });
  const { state } = sim;
  state.mode = 'flight';
  state.simTime = 300;
  const pilot = sim.spawn({
    type: 'ship', isPlayer: true, radius: 8, mass: 12, hull: 1e6, hullMax: 1e6, pos: { x: 0, z: 0 }, data: {},
  });
  state.playerId = pilot.id;
  const run = (seconds) => { for (let i = 0; i < seconds * 60; i += 1) sim.step(1 / 60); };
  const jump = (sectorId) => { sim.registry.get('world').enterSector(sectorId); run(2); };
  const letGo = (pos) => state.world.residentSectors[sectorMembershipAtGlobal(pos)]?.tier === RESIDENCY_TIER.RECORD_ONLY;
  return { sim, state, pilot, run, jump, letGo };
}

// One hull standing off the pilot's arrival, set out once. Like most scenes, it names no home sector.
function parkedHull(offset) {
  return {
    name: 'testParkedHull',
    init({ state, helpers }) { Object.assign(this, { state, helpers, hullId: null }); },
    destroy() { if (this.hullId) this.helpers.removeEntity(this.hullId); },
    update() {
      if (this.hullId || this.state.world.currentSectorId !== CERES) return;
      const at = this.state.entities.get(this.state.playerId).pos;
      this.hullId = this.helpers.spawnEntity({
        type: 'ship', radius: 8, mass: 20, hull: 50, hullMax: 50,
        pos: { x: at.x + offset, z: at.z }, data: { defId: 'ship_mule', parked: true },
      }).id;
    },
  };
}
const hulls = (state) => state.entityList.filter((e) => e.alive !== false && e.data?.parked);

test('no scene leaves a body, live or shelved, in a sector the world has let go', (t) => {
  const f = flight(t, flightPlants);
  const known = new Set();
  let met = 0;
  for (const sector of [CERES, ...AWAY, CERES]) {
    f.jump(sector);
    for (const e of f.state.entityList) if (e.data?.sceneBody) { if (!known.has(e)) met += 1; known.add(e); }
    const behind = [...known].filter((e) => f.state.entities.get(e.id) === e && f.letGo(e.pos));
    assert.deepEqual(behind.map((e) => `${e.type} ${Object.keys(e.data).join()}`), [], `left behind on reaching ${sector}`);
    const shelved = (f.state.world.farActors?.rows || []).filter((row) => !row.homeSectorId);
    assert.equal(shelved.length, 0, `ships of no sector on the far shelf in ${sector}`);
  }
  assert.ok(met > 30, `the trip met scenes: ${met}`);
});

test('a scene left behind is met again, once, on the way back', (t) => {
  const f = flight(t, { 0: parkedHull(4000) });
  f.jump(CERES);
  assert.equal(hulls(f.state).length, 1);
  const [first] = hulls(f.state);
  for (const sector of AWAY) f.jump(sector);
  assert.equal(hulls(f.state).length, 0, 'gone with its sector');
  f.jump(CERES);
  assert.equal(hulls(f.state).length, 1);
  assert.notEqual(hulls(f.state)[0], first);
});

test('a scene keeps the body it means to keep when the rest of it leaves', (t) => {
  const f = flight(t, { 0: {
    name: 'testMixedCast',
    init({ state, helpers }) { Object.assign(this, { state, helpers, ids: null }); },
    destroy() { for (const id of this.ids || []) this.helpers.removeEntity(id); },
    update() {
      if (this.ids || this.state.world.currentSectorId !== CERES) return;
      const at = this.state.entities.get(this.state.playerId).pos;
      this.ids = [{}, { persistent: true }].map((flags) => this.helpers.spawnEntity({
        type: 'ship', radius: 4, mass: 8, hull: 20, hullMax: 20, flags,
        pos: { x: at.x + 3000, z: at.z + (flags.persistent ? 80 : 0) }, data: { defId: 'ship_mule', mixedCast: true },
      }).id);
    },
  } });
  f.jump(CERES);
  const cast = () => f.state.entityList.filter((e) => e.alive !== false && e.data?.mixedCast);
  const kept = cast().find((e) => e.flags.persistent);
  assert.equal(cast().length, 2);
  for (const sector of AWAY) f.jump(sector);
  assert.deepEqual(cast(), [kept]);
  f.jump(CERES);
  assert.deepEqual(cast(), [kept], 'and the scene does not set out a second one beside it');
});

test('a scene started over never removes the stranger who now wears a number of its old cast', (t) => {
  const f = flight(t, { 0: {
    name: 'testLostHand',
    init({ state, helpers }) { Object.assign(this, { state, helpers, ids: null }); },
    destroy() { for (const id of this.ids || []) this.helpers.removeEntity(id); },
    update() {
      if (this.ids || this.state.world.currentSectorId !== CERES) return;
      const at = this.state.entities.get(this.state.playerId).pos;
      this.ids = [0, 80].map((z) => this.helpers.spawnEntity({
        type: 'ship', radius: 4, mass: 8, hull: 20, hullMax: 20,
        pos: { x: at.x + 3000, z: at.z + z }, data: { defId: 'ship_mule', crew: true },
      }).id);
    },
  } });
  f.jump(CERES);
  const [lost] = f.state.entityList.filter((e) => e.data?.crew);
  f.sim.registry.get('world').helpers.removeEntity(lost.id);
  f.run(1);
  const strangers = [];
  while (strangers.length < 200 && strangers.at(-1)?.id !== lost.id) {
    strangers.push(f.sim.spawn({ type: 'ship', radius: 4, mass: 8, hull: 20, hullMax: 20, flags: { persistent: true },
      pos: { x: f.pilot.pos.x + 500, z: f.pilot.pos.z }, data: { defId: 'ship_mule' } }));
  }
  const stranger = strangers.at(-1);
  assert.equal(stranger.id, lost.id, 'the number is worn again');
  for (const sector of AWAY) f.jump(sector);
  assert.equal(f.state.entityList.filter((e) => e.data?.crew).length, 0, 'the rest of the cast left with its sector');
  assert.equal(f.state.entities.get(stranger.id), stranger, 'and the stranger is still flying');
});

test('a scene body beside the pilot stays, even when it is just over the line into a sector let go', (t) => {
  const f = flight(t, { 0: parkedHull(4000) });
  f.jump(CERES);
  const [hull] = hulls(f.state);
  const helios = sectorGlobalOrigin(HELIOS);
  const ceres = sectorGlobalOrigin(CERES);
  const along = (share) => ({ x: helios.x + (ceres.x - helios.x) * share, z: helios.z + (ceres.z - helios.z) * share });
  Object.assign(f.pilot.pos, along(0.51));
  Object.assign(hull.pos, along(0.49));
  f.sim.registry.get('world')._setSectorTier(HELIOS, RESIDENCY_TIER.RECORD_ONLY);
  assert.ok(f.letGo(hull.pos), 'the hull stands in the sector that went');
  f.run(1);
  assert.deepEqual(hulls(f.state), [hull]);

  Object.assign(hull.pos, along(0.1));
  f.sim.registry.get('world')._setSectorTier(HELIOS, RESIDENCY_TIER.RECORD_ONLY);
  f.sim.step(1 / 60);
  assert.ok(!hulls(f.state).includes(hull), 'and goes once he has flown on without it');
});
