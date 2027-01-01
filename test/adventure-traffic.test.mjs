import assert from 'node:assert/strict';
import test from 'node:test';

import { wholeShipVisualForEntity } from '../src/render/partsLibrary.js';
import { bootHeadlessGame } from '../src/testing/bots/harness.js';
import { isHeliosStationTraffic } from '../src/systems/traffic.js';

test('a new Adventure opens with four distinct civilian hulls on both Helios station legs', async () => {
  const rt = await bootHeadlessGame({ seed: 73311, swarm: false });
  try {
    const { state } = rt;
    assert.equal(state.world.currentSectorId, 'sector_helios_prime');
    for (let tick = 0; tick < 45; tick++) rt.step(1 / 60);
    // A second game:started would add a second rescue cast to this harbour.
    assert.equal(rt.host.lane.host.gameStartedEmits, 1);
    const rocks = state.entityList.filter(e => e.alive && e.data?.typeId === 'ast_rescue_rock');
    assert.deepEqual(rocks.map(e => e.id), [state.onboarding.openingCast.rock]);
    const pilot = state.entities.get(state.playerId);
    // cee1ca75b1 moved the opening seat from (1280,-560) to (1400,-520) for an open
    // departure ("keep the working harbour in the corner of the chase frame"), so the
    // authored apron fixtures are no longer within 145 WU of the pilot. Select them by
    // their durable Helios station-traffic identity instead of pilot distance.
    const apron = state.traffic.freighters.filter(({ id }) => {
      const ship = state.entities.get(id);
      return ship?.alive && ship.team === 2 && isHeliosStationTraffic(ship);
    });
    const census = state.traffic.freighters.map(rec => [rec.role, state.entities.get(rec.id)?.pos]);
    const ships = new Map(apron.map(rec => [rec.role, { rec, ship: state.entities.get(rec.id) }]));
    const assets = new Set();
    for (const [role, destination] of [
      ['arclight', 'station_coalition'],
      ['tanker', 'station_coalition'],
      ['shuttle', 'station_helios'],
      ['courier', 'station_helios'],
    ]) {
      const row = ships.get(role);
      assert.ok(row, `live ${role} on the opening apron near ${JSON.stringify(pilot.pos)}. Traffic: ${JSON.stringify(census)}`);
      const target = state.entities.get(row.rec.targetId);
      assert.equal(target?.data.stationId, destination);
      const { pos, vel } = row.ship;
      assert.ok(vel.x * (target.pos.x - pos.x) + vel.z * (target.pos.z - pos.z) > 0,
        `${role} is moving toward its real destination`);
      if (destination === 'station_coalition') {
        // The pilot's seat moved once and left the tanker's lane running through it: it shoved an idle pilot
        // 50 units during the first Rope lesson. A departure's lane stays clear of whoever sits there.
        const far = Math.hypot(target.pos.x - pos.x, target.pos.z - pos.z);
        const aside = Math.abs((pilot.pos.x - pos.x) * (target.pos.z - pos.z)
          - (pilot.pos.z - pos.z) * (target.pos.x - pos.x)) / far;
        assert.ok(aside - pilot.radius - row.ship.radius > 50, `${role} lane passes ${aside.toFixed(0)} from the new pilot`);
      }
      const visual = wholeShipVisualForEntity(row.ship);
      assert.ok(visual?.file, `${role} resolves to a ship asset`);
      assets.add(visual.file);
    }
    assert.equal(assets.size, 4, 'haulers and shuttles use four distinct hulls');

    // The two incoming craft must reach the port and actually take the return leg. Ordinary
    // traffic flies only while it is on the pilot's screen, so watch each one come in.
    const arrivals = [ships.get('shuttle').rec, ships.get('courier').rec];
    const headsToCoalition = rec => state.entities.get(rec.targetId)?.data.stationId === 'station_coalition';
    for (const rec of arrivals) {
      const from = state.entities.get(rec.id).pos;
      rt.runtime.getSystem('world').relocatePlayerInSector({ x: from.x + 120, z: from.z }, { reason: 'watch-arrival-fixture' });
      for (let tick = 0; tick < 360 && !headsToCoalition(rec); tick++) rt.step(1 / 60);
      const ship = state.entities.get(rec.id);
      const live = state.traffic.freighters.find(row => row.id === rec.id);
      const target = state.entities.get(live?.targetId);
      const leg = { target: target?.data.stationId, position: ship?.pos, intent: ship?.data.intent,
        key: ship?.data.identityKey, id: ship?.id, same: live === rec, route: live?.worldSiteRoute,
        dockSeq: live?.dockSeq, waitT: live?.waitT, tier: ship?.activity?.simTier };
      assert.ok(headsToCoalition(rec), `${rec.role} return leg: ${JSON.stringify(leg)}`);
    }
  } finally {
    rt.dispose();
  }
});
