// night-r392.test.mjs — R392: the bonded tow watch in breakwaterSpur/runtime.js
// resolved the Belt Outpost receiver by spreading the full entity roster every
// tick. It now queries the stations lane in Map order. Pins, all through the
// real producer (runtime update with a bonded in_transit consignment towed to
// the receiver):
//   1. Lane result equals the original roster-find result: no beltout, one
//      beltout, beltout not yet spawned, beltout dead, and multiple stations
//      with beltout not first in the roster.
//   2. With the index ready, the result stays correct after unrelated roster
//      churn (spawn/remove between ticks) — no stale-cache answer.
//   3. Index-absent (not ready) falls back to the original roster semantics.
//   Plus the >1-beltout order pin: with two beltouts the roster's first match
//   wins, exactly as the original find behaved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { combat } from '../src/systems/combat.js';
import { economy } from '../src/systems/economy.js';
import { ships, makeShipEntitySpec } from '../src/systems/ships.js';
import { stationServices } from '../src/systems/stationServices.js';
import { npcJobsRuntime } from '../src/systems/npcJobsRuntime.js';
import { traffic } from '../src/systems/traffic.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { cargo } from '../src/systems/cargo.js';
import { createBreakwaterSpurSystem } from '../src/features/breakwaterSpur/runtime.js';
import {
  BREAKWATER_SITE_LOCAL, BREAKWATER_SECTOR_ID,
} from '../src/features/breakwaterSpur/definition.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { entityIndexFresh } from '../src/core/entityQuery.js';

const DT = 1 / 60;

// Mirrors the fixture in test/breakwater-spur.test.mjs: real ships/cargo/
// economy/combat/physics owners, breakwater system driven by owner.update.
async function fixture() {
  const breakwaterSpur = createBreakwaterSpurSystem();
  const sim = createSimulation({
    seed: 42,
    systems: [ships, cargo, economy, stationServices, npcJobsRuntime, traffic, flightV3, combat, physics, breakwaterSpur],
  });
  const s = sim.state;
  s.mode = 'flight';
  s.world.currentSectorId = BREAKWATER_SECTOR_ID;
  s.settings.gameplay.physicsBackend = 'rapier-dynamic';
  s.ui.docked = false;
  sim.registry.get('ships').newGame();
  const site = sectorLocalToGlobalForSector({ x: BREAKWATER_SITE_LOCAL.x, z: BREAKWATER_SITE_LOCAL.z + 40 }, BREAKWATER_SECTOR_ID);
  const player = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, player: s.player, pos: site, fittings: [] }));
  s.playerId = player.id;
  sim.registry.get('economy').grantCredits(5000, 'night-r392-fixture');
  const owner = sim.registry.get('breakwaterSpur');
  const native = sim.registry.get('physics');
  const offers = [];
  sim.bus.on('breakwaterSpur:offer', p => offers.push(p));
  function tick(n = 1) {
    for (let i = 0; i < n; i++) {
      s.tick++; s.simTime = s.tick * DT;
      owner.update(DT, s);
      native.update(DT, s);
    }
  }
  const admitted = await native.prepareBackend(s);
  return { sim, s, owner, native, player, offers, tick };
}

test('night-r392: bonded tow receiver resolves via the stations lane, roster-equivalent in every pin state', async () => {
  const { sim, s, owner, native, player, offers, tick } = await fixture();
  try {
    tick(4);
    const row = s.world.breakwaterSpur;
    row.phase = 'operating'; row.charter = 'bonded'; row.commission.status = 'paid';
    const p0 = { x: player.pos.x, z: player.pos.z };
    const spawnStation = (stationId, x, z) => sim.spawn({ type: 'station', hull: 1000000, hullMax: 1000000, radius: 26, mass: 1000000,
      pos: { x, z }, vel: { x: 0, z: 0 },
      physicsBody: { schemaVersion: 1, dynamic: false, radius: 26, mass: 1000000, shape: 'ball', revision: 0 },
      data: { stationId, dockRadius: 60 } });
    // Roster order: two other stations first, beltout only third. All far
    // enough apart (>700 WU) that the 170 WU handoff watch never overlaps.
    const alpha = spawnStation('station_alpha', p0.x + 2000, p0.z);
    const beta = spawnStation('station_beta', p0.x + 2000, p0.z + 900);
    const beltout = spawnStation('station_beltout', p0.x + 2900, p0.z);
    sim.registry.get('economy').ensureMarket('station_beltout');
    const admission = owner.services.postBond(row, () => owner.freight.stageConsignment(row));
    assert.equal(admission.ok, true, admission.reason);
    const load = admission.admission.entity;
    tick(3);

    // Fixture-only placement isolates receiver resolution, not player flight.
    function place(e, x, z) {
      e.pos.x = x; e.pos.z = z; e.vel.x = 0; e.vel.z = 0;
      const record = native._sg02.records.get(e.id);
      const origin = native._sg02._frameOrigin || { x: 0, z: 0 };
      assert.ok(record, `native record for entity ${e.id}`);
      record.body.setTranslation({ x: x - origin.x, y: 0, z: z - origin.z }, true);
      record.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
    place(load, beltout.pos.x + 31, beltout.pos.z);
    place(player, beltout.pos.x + 35, beltout.pos.z);
    const attach = sim.registry.get('combat').kernel.attachments.create({ defId: 'tether_standard', ownerId: player.id, targetId: load.id });
    assert.equal(attach.ok, true, attach.reason);
    owner.freight.update(row);
    assert.equal(row.looseLoad.status, 'in_transit');

    const rosterBeltout = () => [...s.entities.values()].find(e => e.alive !== false && e.type === 'station' && e.data?.stationId === 'station_beltout');
    const resetOffers = () => { owner._closeOffer(); owner._destinationOffer = false; offers.length = 0; };
    const destinationOffers = () => offers.filter(o => typeof o.revision === 'string' && o.revision.startsWith('destination:'));
    assert.equal(entityIndexFresh(s), true, 'index must be ready before the lane pins');

    // Pin 1 (multiple stations, beltout not first): near alpha, no receiver
    // offer — the first roster station is not mistaken for beltout.
    resetOffers();
    place(player, alpha.pos.x + 35, alpha.pos.z);
    tick(1);
    assert.equal(destinationOffers().length, 0, 'near station_alpha must not raise the beltout destination offer');
    assert.equal(owner._destinationOffer, false);

    // Pin 1 (one beltout): near beltout, destination offer fires and the
    // roster oracle names the same station the lane found.
    resetOffers();
    place(player, beltout.pos.x + 35, beltout.pos.z);
    tick(1);
    assert.equal(destinationOffers().length, 1, 'near beltout must raise the destination offer');
    assert.equal(rosterBeltout(), beltout, 'roster oracle must name the third station, beltout');

    // Pin 1 (not yet spawned / absent): remove beltout; near its old berth
    // there is no receiver and no offer.
    sim.helpers.removeEntity(beltout.id, { reason: 'night-r392' });
    resetOffers();
    place(player, beltout.pos.x + 35, beltout.pos.z);
    tick(1);
    assert.equal(rosterBeltout(), undefined);
    assert.equal(destinationOffers().length, 0, 'absent beltout must not raise the destination offer');
    assert.equal(owner._destinationOffer, false);

    // Pin 1 (spawned after absence): a fresh beltout resolves again — no
    // stale negative is latched.
    const beltout2 = spawnStation('station_beltout', p0.x + 2900, p0.z + 1600);
    resetOffers();
    place(player, beltout2.pos.x + 35, beltout2.pos.z);
    tick(1);
    assert.equal(destinationOffers().length, 1, 'respawned beltout must raise the destination offer');
    assert.equal(rosterBeltout(), beltout2);

    // Pin 1 (dead): a dead beltout is no receiver, via owner.update alone.
    beltout2.alive = false;
    resetOffers();
    place(player, beltout2.pos.x + 35, beltout2.pos.z);
    owner.update(DT, s);
    assert.equal(rosterBeltout(), undefined, 'roster oracle skips the dead beltout');
    assert.equal(destinationOffers().length, 0, 'dead beltout must not raise the destination offer');
    beltout2.alive = true;

    // Pin 2 (churn): unrelated spawn/remove of ships and a station between
    // ticks must not stale the receiver — the lane is re-queried live.
    tick(1);
    resetOffers();
    place(player, beltout2.pos.x + 35, beltout2.pos.z);
    tick(1);
    assert.equal(destinationOffers().length, 1, 'revived beltout must resolve again');
    const churnShipA = sim.spawn(makeShipEntitySpec('ship_kestrel', { pos: { x: p0.x + 400, z: p0.z + 2600 }, fittings: [] }));
    const churnShipB = sim.spawn(makeShipEntitySpec('ship_kestrel', { pos: { x: p0.x + 600, z: p0.z + 2600 }, fittings: [] }));
    const gamma = spawnStation('station_gamma', p0.x + 500, p0.z - 2200);
    tick(2);
    sim.helpers.removeEntity(churnShipA.id, { reason: 'night-r392-churn' });
    sim.helpers.removeEntity(gamma.id, { reason: 'night-r392-churn' });
    tick(1);
    assert.equal(entityIndexFresh(s), true, 'index must stay ready across churn');
    resetOffers();
    place(player, beltout2.pos.x + 35, beltout2.pos.z);
    tick(1);
    assert.equal(destinationOffers().length, 1, 'beltout must still resolve after unrelated churn');
    assert.equal(rosterBeltout(), beltout2);
    assert.equal(s.entities.get(churnShipB.id)?.alive, true, 'unchurned ship stays live');

    // Order pin (>1 beltout): the roster's first match wins. Near the second
    // beltout only, no offer — picking the lane's candidate instead would
    // raise one and diverge from the original find.
    const beltoutSecond = spawnStation('station_beltout', beltout2.pos.x, beltout2.pos.z + 1500);
    tick(1);
    assert.equal(rosterBeltout(), beltout2, 'roster oracle names the first-spawned beltout');
    resetOffers();
    place(player, beltoutSecond.pos.x + 35, beltoutSecond.pos.z);
    tick(1);
    assert.equal(destinationOffers().length, 0, 'near the second beltout only must not raise the offer (first match is elsewhere)');
    resetOffers();
    place(player, beltout2.pos.x + 35, beltout2.pos.z);
    tick(1);
    assert.equal(destinationOffers().length, 1, 'near the first beltout must raise the offer');
    sim.helpers.removeEntity(beltoutSecond.id, { reason: 'night-r392' });
    tick(1);

    // Pin 3 (index absent): mark the index unready exactly as core's stale
    // path does; the destination must still resolve by the roster semantics.
    resetOffers();
    place(player, beltout2.pos.x + 35, beltout2.pos.z);
    const index = s.entityIndex;
    const prevReady = index.ready, prevSourceLength = index._sourceLength;
    index.ready = false; index._sourceLength = -1;
    try {
      assert.equal(entityIndexFresh(s), false, 'index must read unready for this pin');
      owner.update(DT, s);
      assert.equal(destinationOffers().length, 1, 'index-absent fallback must still resolve beltout');
      assert.equal(rosterBeltout(), beltout2);
    } finally {
      index.ready = prevReady;
      index._sourceLength = Array.isArray(s.entityList) ? s.entityList.length : prevSourceLength;
    }
    tick(1);
    assert.equal(entityIndexFresh(s), true, 'restored index must read fresh again');
  } finally {
    sim.dispose();
  }
});
