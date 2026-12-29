import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import {
  encounterDirector, planEncounters, ENCOUNTER_FIRE_READY, FIRE_READY_HOLD_S,
} from '../src/systems/encounterDirector.js';
import { zonesForSector } from '../src/data/sectorZones.js';
import { PASSAGE_ZONES } from '../src/data/flightPassages.js';
import * as openingRaidModule from '../src/data/encounters/344-opening-hauler-raid.js';
import { TENSION_POLICY_SCHEMA } from '../src/ai/tensionPolicy.js';

const SEED = 4242;
const RAID = 'opening_hauler_raid';

function harness() {
  const sim = createSimulation({ seed: SEED, systems: [spawnBudget, encounterDirector] });
  const { state } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_helios_prime';
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 180, z: 330 }, vel: { x: 0, z: 0 }, hull: 200, hullMax: 200, radius: 6 });
  state.playerId = player.id;
  state.player = state.player || { flags: {}, credits: 0, cargo: { items: {} } };
  const raidPlan = planEncounters(SEED, 'sector_helios_prime', 0, zonesForSector('sector_helios_prime'))
    .find((it) => it.shapeId === RAID);
  assert.ok(raidPlan, `seed ${SEED}: the opening raid is planned on day 0`);
  const dir = state.encounterDirector;
  const item = { ...raidPlan, sectorId: 'sector_helios_prime', dueAt: 0, defers: 0 };
  dir.pending = [item];
  dir.pressure.combat = 30;
  const liveRaid = () => Object.values(dir.live).find((l) => l && l.shapeId === RAID) || null;
  return { sim, state, dir, item, liveRaid };
}

function withReadiness(fn, body) {
  const had = ENCOUNTER_FIRE_READY.has(RAID);
  const prev = ENCOUNTER_FIRE_READY.get(RAID);
  ENCOUNTER_FIRE_READY.set(RAID, fn);
  try { return body(); } finally {
    if (had) ENCOUNTER_FIRE_READY.set(RAID, prev); else ENCOUNTER_FIRE_READY.delete(RAID);
  }
}

test('the director consumes the opening raid module readiness seam when it is published', () => {
  const published = typeof openingRaidModule.fireReady === 'function'
    || typeof openingRaidModule.openingRaidCarrierReady === 'function';
  assert.equal(ENCOUNTER_FIRE_READY.has(RAID), published);
});

function tallyCrossing(t) {
  const h = harness();
  const { sim, state, item, dir } = h;
  t.after(() => sim.dispose());
  const sectorId = state.world.currentSectorId;
  const pilot = state.entities.get(state.playerId);
  const tally = {
    simTime: 90, destinationId: 'station_helios', disposition: 'counted', sectorId,
    manifestId: 'working-lot', carrierWorldRecordId: 'working-hull', commodityId: 'cmdty_ore_copper', totalQty: 2,
  };
  const carrier = sim.spawn({
    type: 'ship', team: 2, factionId: 'faction_scn', radius: 20, hull: 300, hullMax: 300,
    pos: { x: 163, z: 180 }, vel: { x: 0, z: 0 },
    data: {
      activityActorSlotId: 'helios_starter_ore_carrier', worldRecordId: tally.carrierWorldRecordId,
      cargoManifest: { manifestId: tally.manifestId, lines: [{ commodityId: tally.commodityId, qty: 2 }], totalQty: 2 },
    },
  });
  state.traffic = { heliosFreightTallies: [tally] };
  state.simTime = 90;
  dir.lastPlanned = { sectorId, dayIndex: 0 };
  item.dueAt = 124;
  item.zoneCenter = { ...pilot.pos };
  return { ...h, pilot, tally, carrier };
}

test('a pilot beside the weigh-point can intercept the same departing hold before the fallback time', t => {
  const { sim, liveRaid, carrier, tally, dir } = tallyCrossing(t);
  sim.runTicks(120);
  const live = liveRaid();
  assert.equal(live?.data.adoptedCarrier?.entityId, carrier.id);
  assert.equal(live.causality.manifestId, tally.manifestId);
  assert.equal(live.causality.commodityId, tally.commodityId);
  assert.ok(!dir.pending.some(item => item.shapeId === RAID));
});

test('passing through, heading for a passage or losing a counted hold leaves the appointment intact', t => {
  const { sim, state, item, carrier, pilot, tally, dir, liveRaid } = tallyCrossing(t);
  const pump = () => {
    sim.registry.get('encounterDirector')._pump(dir, state, state.simTime);
    assert.equal(liveRaid(), null);
    assert.ok(dir.pending.includes(item));
    assert.equal(item.dueAt, 124);
    assert.equal(item.defers, 0);
    assert.equal(item.fireReadyHoldSince, undefined);
    assert.equal(carrier.data.ai?.encounterRole, undefined);
  };
  const passage = PASSAGE_ZONES.sector_helios_prime[0];
  state.nav = { waypoint: { kind: 'zone', id: passage.id, pos: passage.center } };
  pump();
  state.nav = { waypoint: { kind: 'route', sectorId: 'sector_ceres_belt' }, executor: { engaged: true } };
  pump();
  state.nav = {};
  pilot.vel.z = 195;
  pump();
  pilot.vel.z = 0;
  state.world.currentSectorId = 'sector_ceres_belt';
  pump();
  state.world.currentSectorId = 'sector_helios_prime';
  state.simTime = 94;
  pump();
  state.simTime = 90;
  for (const [key, value] of Object.entries({ carrierWorldRecordId: 'other', manifestId: 'other', totalQty: 5, disposition: 'lost' })) {
    const original = tally[key];
    tally[key] = value;
    pump();
    tally[key] = original;
  }
  withReadiness(() => false, pump);
  sim.registry.get('encounterDirector')._pump(dir, state, state.simTime);
  assert.ok(liveRaid());
});

test(`seed ${SEED}: a due opening raid waits for the laden carrier, then fires on it`, () => {
  let laden = false;
  withReadiness(() => laden, () => {
    const { sim, dir, item, liveRaid } = harness();
    sim.runTicks(60 * 30);
    assert.equal(liveRaid(), null, 'no raid while the barge is empty');
    assert.ok(dir.pending.includes(item), 'the raid stays queued, not fizzled');
    assert.ok(Number.isFinite(item.fireReadyHoldSince), 'the hold is on the readiness seam');
    laden = true;
    sim.runTicks(90);
    assert.ok(liveRaid(), 'the raid fires within a pump of the barge loading');
    assert.equal(dir.stats.fireReadyExpired | 0, 0);
  });
});

test(`seed ${SEED}: the hold is bounded; an empty barge cannot cancel the opening fight`, () => {
  withReadiness(() => false, () => {
    const { sim, dir, liveRaid } = harness();
    sim.runTicks(60 * (FIRE_READY_HOLD_S - 5));
    assert.equal(liveRaid(), null);
    sim.runTicks(60 * 10);
    assert.ok(liveRaid(), `the raid fires anyway once ${FIRE_READY_HOLD_S} s of hold elapse`);
    assert.equal(dir.stats.fireReadyExpired, 1);
  });
});

test(`seed ${SEED}: tension recovery keeps the opening raid on its readiness hold`, () => {
  withReadiness(() => false, () => {
    const { sim, state, item, liveRaid } = harness();
    const now = state.simTime || 0;
    state.tensionDirector = {
      policy: {
        schema: TENSION_POLICY_SCHEMA,
        enabled: true,
        issuedAt: now,
        validUntil: now + 2,
        phase: 'recovery',
        rhythmPhase: 'aftermath',
        allowCombat: false,
        allowMajor: false,
        combatRate: 0.15,
        civilianRate: 1,
        minGapS: 60,
        preference: 0,
        recentShapes: [],
      },
    };
    sim.runTicks(60);
    assert.equal(liveRaid(), null, 'an empty corridor still waits');
    assert.equal(item.defers || 0, 0, 'recovery must not spend a gate defer on the teach-day raid');
    assert.equal(Number.isFinite(item.fireReadyHoldSince), true);
    assert.ok(item.dueAt < 21, 'the beat rechecks in a second, not after the 21 s defer');
  });
});

test(`seed ${SEED}: a seam that throws is treated as not ready, never as a crash`, () => {
  withReadiness(() => { throw new Error('boom'); }, () => {
    const { sim, liveRaid } = harness();
    sim.runTicks(60 * 10);
    assert.equal(liveRaid(), null);
  });
});

// The two holds that walked the raid off a barge that was a few seconds late: the session rhythm's
// quiet, then the policy's spacing after another beat. Each steps 21 s; the barge is in reach for about 20.
for (const [name, rhythmPhase] of [['rhythm quiet', 'quiet'], ['policy spacing', 'curiosity']]) {
  test(`seed ${SEED}: ${name} does not step the opening raid past a late barge`, () => {
    let laden = false;
    withReadiness(() => laden, () => {
      const { sim, state, dir, item, liveRaid } = harness();
      const second = () => {
        const now = state.simTime || 0;
        dir.lastMeaningfulAt = now - 1;
        state.tensionDirector = { policy: {
          schema: TENSION_POLICY_SCHEMA, enabled: true, issuedAt: now, validUntil: now + 2,
          phase: 'quiet', rhythmPhase, allowCombat: true, allowMajor: true,
          combatRate: 1, civilianRate: 1, minGapS: 60, preference: 0, recentShapes: [],
        } };
        sim.runTicks(60);
      };
      for (let k = 0; k < 6; k++) second();
      assert.equal(liveRaid(), null, 'the barge is late');
      assert.ok(item.dueAt <= (state.simTime || 0) + 1, 'the beat stays on the one-second barge check');
      laden = true;
      second();
      second();
      assert.ok(liveRaid(), 'the raid takes the barge when it arrives');
      assert.equal(dir.stats.fireReadyExpired | 0, 0);
    });
  });
}
