import test from 'node:test';
import assert from 'node:assert/strict';
import { anvilReceiverFixture, receiverContactDepth, relocateAnvilObserver } from './fixtures/anvil-receiver-native.mjs';
import { ANVIL_WORK, anvilBuyerIngress } from '../src/systems/anvilWork.js';
import { PLANET_SITE } from '../src/data/planets.js';

// The full delivery takes twenty minutes here. This is its last failure alone: 504 s in, the loaded tender had been
// knocked 140 west of its stop and drifted back at (8.7, 13.3) into the loading truss at (13188, 8752).
// Measured arrivals from these knocks were 34 s, 26 s and 13 s.
const ARRIVAL_LIMIT_S = 60;
const KNOCKS = ['recorded', 'other side', 'faster'];
for (const knock of KNOCKS)
  test(`a loaded tender knocked past its stop at Tethys gets back to it without touching the yard (${knock})`, async t => {
    const f = await anvilReceiverFixture();
    try {
      const r = f.actor('receiver'), native = f.physics._sg02;
      f.owner._setTrafficManifest(r, f.state.traffic.freighters.find(x => x.id === r.id),
        f.owner._buildMinerManifest(r, 0, PLANET_SITE.harvest.commodityShallow, 12));
      Object.assign(r.data.itinerary, { phase: 'delivery', destinationStationId: ANVIL_WORK.buyerId, buyerIngressReached: false });
      const buyer = f.state.entityList.find(e => e.data?.stationId === ANVIL_WORK.buyerId);
      const stop = anvilBuyerIngress(r, buyer);
      const recorded = { x: 13179.7 - 8.7 * 3, z: 8734.3 - 13.3 * 3 };
      const drift = knock === 'faster' ? { x: 17.4, z: 26.6 }
        : knock === 'other side' ? { x: -8.7, z: -13.3 } : { x: 8.7, z: 13.3 };
      const pos = knock === 'other side'
        ? { x: 2 * stop.x - recorded.x, z: 2 * stop.z - recorded.z } : recorded;
      const put = () => {
        const body = native.records.get(r.id).body, origin = native._frameOrigin;
        Object.assign(r.pos, pos); Object.assign(r.vel, drift); r.rot = -0.07;
        body.setTranslation({ x: pos.x - origin.x, y: 0, z: pos.z - origin.z }, true);
        body.setLinvel({ x: drift.x, y: 0, z: drift.z }, true);
        body.setRotation({ x: 0, y: Math.sin(0.035), z: 0, w: Math.cos(0.035) }, true);
      };
      // The yard's own pieces arrive with the observer. Hold the tender at the start until the truss is solid.
      const truss = () => [...native.records.values()].find(rec => rec.body?.isFixed() && rec.entity?.type === 'fx'
        && Math.hypot(rec.entity.pos.x - 13188, rec.entity.pos.z - 8752) < 2);
      put(); relocateAnvilObserver(f, r, 'yard');
      for (let i = 0; i < 90 && !truss(); i++) { f.step(); put(); }
      assert.ok(truss(), 'the loading truss stands where it was hit');
      let seconds = 0, closest = Infinity;
      for (let i = 0; i < 60 * ARRIVAL_LIMIT_S && !r.data.itinerary.buyerIngressReached; i++) {
        if (i % 120 === 0) relocateAnvilObserver(f, r, 'yard');
        f.step(); seconds = i / 60;
        for (const row of receiverContactDepth(f.physics, r).contacts || []) {
          if (row.dynamic) continue;
          closest = Math.min(closest, row.distance);
          assert.ok(row.distance >= -0.05, `pressed ${(-row.distance).toFixed(3)} into ${row.targetId} at ${seconds.toFixed(1)} s at (${r.pos.x.toFixed(1)},${r.pos.z.toFixed(1)}) vel (${r.vel.x.toFixed(1)},${r.vel.z.toFixed(1)})`);
        }
      }
      const left = Math.hypot(r.pos.x - stop.x, r.pos.z - stop.z);
      t.diagnostic(`at its stop ${r.data.itinerary.buyerIngressReached} after ${seconds.toFixed(1)} s, ${left.toFixed(0)} away, closest fixed contact ${closest}`);
      assert.ok(left < 60, `it is back at its stop; ${left.toFixed(0)} away`);
    } finally { f.close(); }
  });
