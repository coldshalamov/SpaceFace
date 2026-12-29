import assert from 'node:assert/strict';
import test from 'node:test';
import os from 'node:os';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { makeShipEntitySpec, fittingsFromDefaultModules } from '../src/systems/ships.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';

// VISION: the shift runs without an accepted mission or a pilot steering the workers.
// What a player sees: the first cut drops ore, the barge scoops it, hauls it at its designed
// speed and lands it at Helios, and the cutter goes on working. The first landing is near 116 s
// and the next round trip is another two minutes or more, so two cannot fit 180 s. In this seed
// a blast near 148 s also sends the barge fleeing far off its run, so only one is asked for.
test('production seed 8008: the first cut drops ore, the barge lands it and the cutter works on',
  { timeout: 420_000 }, async () => {
    os.setPriority(os.constants.priority.PRIORITY_LOW);
    const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 8008 });
    try {
      const { state, bus } = runtime;
      state.mode = 'flight';
      state.settings.gameplay.tutorialHints = false;
      runtime.getSystem('ships').newGame();
      state.playerId = runtime.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
        team: 0, factionId: 'faction_free', isPlayer: true, player: state.player,
        fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules),
        pos: { x: 0, z: 0 }, rot: 0,
      })).id;
      runtime.getSystem('world').newGame();
      runtime.getSystem('economy').newGame();
      runtime.getSystem('world').enterSector(NEW_GAME.startingSectorId, {});
      bus.emit('game:started', {});
      await runtime.getSystem('physics').prepareBackend(state, { reset: true });
      const collected = new Map(), delivered = [], rocks = new Set();
      // A traffic-staged starter cutter keeps the shift; without one the claim's seam miner does.
      const shiftCutter = () => ['helios_starter_cutter', 'helios_seam_miner']
        .map((slot) => state.entityList.find((e) => e.data?.activityActorSlotId === slot)).find(Boolean);
      const completedShifts = () => state.npcJobs.byId[shiftCutter()?.data.jobId]?.job.loopCount || 0;
      let cruisingS = 0;
      bus.on('traffic:oreCollected', (p) => collected.set(p.manifestId, { ...p, t: state.simTime }));
      bus.on('freight:arrival', (p) => {
        if (collected.has(p.manifestId)) delivered.push({ t: state.simTime, ...p });
      });
      for (let second = 0; second < 300; second++) {
        runtime.runTicks(60, 1 / 60);
        const rockId = shiftCutter()?.data.minerShiftRockId;
        if (rockId != null) rocks.add(rockId);
        for (const row of state.traffic.freighters) {
          const e = row.role === 'ore_carrier' && row.manifest?.totalQty > 0 && state.entities.get(row.id);
          const speed = e ? Math.hypot(e.vel.x, e.vel.z) : 0;
          if (speed > 21 && speed < 23) cruisingS++;
        }
        if (delivered.length >= 1 && completedShifts() >= 2) break;
      }
      const workers = state.traffic.freighters.filter((r) => ['miner', 'ore_carrier'].includes(r.role))
        .map((r) => {
          const e = state.entities.get(r.id);
          return { role: r.role, pos: e?.pos, beam: e?.data?.minerShiftBeamS,
            phase: state.npcJobs.byId[e?.data?.jobId]?.job?.phase, cargo: r.manifest?.totalQty };
        });
      const firstOre = [...collected.values()][0]?.t;
      assert.ok(firstOre < 60, `the first cut drops ore the barge can scoop; first collected at ${firstOre}`);
      assert.ok(cruisingS > 30, `the loaded barge holds its designed 22 a second; did for ${cruisingS}s`);
      assert.ok(delivered.length >= 1,
        `the real flight route must deliver; got ${delivered.length}: ${JSON.stringify(workers)}`);
      const cycles = completedShifts();
      let reason = 'the cutter must physically finish repeated work and return cycles';
      if (cycles < 2) {
        // CI keeps three short lines. Distinguish a missing job from a hull stuck short of its berth.
        const cutter = shiftCutter(), entry = state.npcJobs.byId[cutter?.data.jobId];
        const owner = runtime.getSystem('npcJobsRuntime')._heliosStarterMinerRecordId;
        const rock = state.entities.get(cutter?.data.minerShiftRockId);
        const xy = p => p ? `${Math.round(p.x)},${Math.round(p.z)}` : '-';
        reason += `\n${cutter?.data.activityActorSlotId ?? 'missing'} #${cutter?.id ?? '-'} owner=#${state.npcJobs.byId['job:' + owner]?.entityId ?? '-'}`
          + ` cycles=${cycles} phase=${entry?.job?.phase ?? '-'} threat=${entry?.threatId ?? '-'}`;
        reason += `\npos=${xy(cutter?.pos)} vel=${xy(cutter?.vel)} home=${xy(entry?.job?.route?.[0]?.pos)}`
          + ` face=${xy(rock?.pos ?? entry?.job?.route?.[1]?.pos)} rock=#${cutter?.data.minerShiftRockId ?? '-'}`;
      }
      assert.ok(cycles >= 2, reason);
      assert.equal(new Set(delivered.map((p) => p.manifestId)).size, delivered.length);
      for (const arrival of delivered) {
        const pickup = collected.get(arrival.manifestId);
        assert.equal(arrival.totalQty, pickup.qty, 'the delivery is the physical collected load');
        assert.equal(arrival.stationId, 'station_helios');
        assert.equal(arrival.trades[0].commodityId, pickup.commodityId);
      }
      console.log(`LIVING_SHIFT seed=8008 ore=${firstOre.toFixed(2)}s deliveries=${delivered.length} first=${delivered[0].t.toFixed(2)}s cycles=${completedShifts()} cruise=${cruisingS}s through=${state.simTime.toFixed(0)}s faces=${rocks.size}`);
    } finally {
      runtime.dispose();
    }
  });
