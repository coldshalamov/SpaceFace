// A live convoy's physical run IS the encounter — arrival is endpoint geometry in convoyTick,
// and the route spans dormant space (the fired lane sits ~14km of shelved space from the
// player). The transit cast (haulers + escorts) carries data.transitCritical from spawn, so
// the classification pin holds them S0_EXACT for the whole run: their bodies stay in the
// native dynamic set instead of freezing at partition 0. These cases boot the real
// rapier-dynamic authority (the only backend flightV3 flies on) so the haulers are actually
// flown and the end-to-end run proves physical arrival, not just the endpoint arithmetic
// (check-living-universe-events §J).

import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import { CONVOY_CARGO, ENCOUNTERS } from '../src/data/encounters.js';
import { zonesForSector } from '../src/data/sectorZones.js';
import { PIN_REASON, SIM_TIER } from '../src/world/activityClassification.js';
import {
  ensureActivityClassified,
  entityNeedsPhysics,
  physicsReachWuFromState,
} from '../src/world/activityRuntime.js';
import { physics } from '../src/core/physics.js';
import { cargo } from '../src/systems/cargo.js';
import { economy } from '../src/systems/economy.js';
import { encounterDirector, planEncounterShape } from '../src/systems/encounterDirector.js';
import { factions } from '../src/systems/factions.js';
import { flightV3 as flight } from '../src/systems/flightV3.js';
import { heat } from '../src/systems/heat.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';

const SECTOR_ID = 'sector_tethys_junction';
const STATION_ID = 'st_tethys_hub';
const LANE_POS = Object.freeze({ x: 500, z: 1500 });      // Junction Trade Lane center
const STATION_POS = Object.freeze({ x: 1050, z: 380 });   // Meridian Exchange
// Same real stack as check-living-universe-events §J — native rapier-dynamic authority, headless.
const SYSTEMS = [spawnBudget, cargo, economy, factions, heat, flight, physics, encounterDirector];

async function boot(seed) {
  const sim = createSimulation({ seed, systems: SYSTEMS });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = SECTOR_ID;
  const player = sim.spawn({
    type: 'ship', team: 0,
    pos: { ...LANE_POS }, vel: { x: 0, z: 0 },
    hull: 200, hullMax: 200, radius: 6,
  });
  state.playerId = player.id;
  state.world.activeSector = {
    stations: [{ id: STATION_ID, pos: { ...STATION_POS }, name: 'Meridian Exchange' }],
  };
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  assert.equal(
    await sim.registry.get('physics').prepareBackend(state), true,
    'native physics authority comes up headless',
  );
  const log = { pressure: [], receipts: [], resolved: [] };
  bus.on('economy:applyTradePressure', (p) => log.pressure.push(p));
  bus.on('encounter:receipt', (p) => log.receipts.push(p));
  bus.on('encounter:resolved', (p) => log.resolved.push(p));
  bus.emit('sector:enter', { sectorId: SECTOR_ID });
  return { sim, state, bus, player, log };
}

function fireConvoy(h) {
  const { state } = h;
  const director = h.sim.registry.get('encounterDirector');
  const dir = state.encounterDirector;
  const shape = ENCOUNTERS.convoy_departure;
  const zone = zonesForSector(SECTOR_ID).find((z) => shape.zoneTypes.includes(z.type));
  assert.ok(zone, 'Tethys exposes a convoy-compatible zone');
  const item = planEncounterShape(
    shape, zone, SECTOR_ID, 0, 50,
    mulberry32(hash32(state.meta.seed, shape.id, 'force')),
  );
  item.sectorId = SECTOR_ID;
  dir.pressure[shape.deck] = 140;
  director._fire(dir, state, item, shape, state.simTime || 0);
  const live = dir.live[item.encounterId];
  assert.ok(live, 'convoy materializes');
  return { live, id: item.encounterId };
}

function members(h, live, role) {
  return live.ids
    .filter((eid) => live.roles[eid] === role)
    .map((eid) => h.state.entities.get(eid))
    .filter((e) => e && e.alive !== false);
}

test('transit cast carries data.transitCritical and pins S0_EXACT far from the player', async () => {
  const h = await boot(41);
  const { live } = fireConvoy(h);
  const start = new Map();
  for (const e of [...members(h, live, 'hauler'), ...members(h, live, 'escort')]) {
    start.set(e.id, { x: e.pos.x, z: e.pos.z });
  }
  h.sim.runTicks(60);
  ensureActivityClassified(h.state);
  const haulers = members(h, live, 'hauler');
  const escorts = members(h, live, 'escort');
  assert.ok(haulers.length >= 2 && escorts.length >= 1, 'convoy = haulers + escort');
  // Counterfactual: the run starts outside even the exact rim — reach is the S0 distance
  // bound, so past it only the pin keeps a hull exact; without it the cast shelves.
  const reach = physicsReachWuFromState(h.state, h.player);
  for (const e of [...haulers, ...escorts]) {
    const dist = Math.hypot(e.pos.x - h.player.pos.x, e.pos.z - h.player.pos.z);
    assert.ok(dist > reach, `route exits the near band (${Math.round(dist)} > ${Math.round(reach)})`);
    assert.equal(e.data.transitCritical, true, 'marker lands on entity data at spawn');
    assert.ok(
      e.activity && e.activity.pinnedExact && e.activity.pins.includes(PIN_REASON.MISSION_CRITICAL),
      `${live.roles[e.id]} pins mission-critical`,
    );
    assert.equal(e.activity.simTier, SIM_TIER.S0_EXACT, 'cast stays exact beyond the physics rim');
    assert.equal(entityNeedsPhysics(e), true, 'cast keeps its physics body');
  }
  // Mid-route (61 s in, still kilometres out) — deep inside what was dormant space — the cast
  // is still flying under native authority and still cannot shelf.
  h.sim.runTicks(60 * 60);
  ensureActivityClassified(h.state);
  const mid = [...members(h, live, 'hauler'), ...members(h, live, 'escort')];
  assert.ok(mid.length >= 3, 'the transit cast is still flying mid-route');
  for (const e of mid) {
    const dist = Math.hypot(e.pos.x - h.player.pos.x, e.pos.z - h.player.pos.z);
    assert.ok(dist > reach, `mid-transit still outside the exact rim (${Math.round(dist)})`);
    assert.equal(
      e.activity.simTier, SIM_TIER.S0_EXACT,
      `mid-transit ${live.roles[e.id]} is pinned exact, never shelved`,
    );
    const origin = start.get(e.id);
    assert.ok(
      Math.hypot(e.pos.x - origin.x, e.pos.z - origin.z) > 100,
      `mid-transit ${live.roles[e.id]} physically flies under native authority`,
    );
  }
});

test('end to end: the convoy physically arrives and presses the market once', async () => {
  const h = await boot(41);
  const { live, id } = fireConvoy(h);
  const lead = members(h, live, 'hauler')[0];
  assert.ok(lead, 'convoy spawns a lead hauler');
  const startX = lead.pos.x, startZ = lead.pos.z;
  h.sim.runTicks(30 * 60);                      // under native authority the haulers really fly
  const flown = Math.hypot(lead.pos.x - startX, lead.pos.z - startZ);
  assert.ok(flown > 500, `the lead hauler physically moves under native authority (got ${Math.round(flown)} wu)`);
  h.sim.runTicks(370 * 60);                     // rest of transit + arrival (physical run ≈95s)
  const { cargoId } = live.data;
  assert.ok(CONVOY_CARGO.some((c) => c.commodityId === cargoId), 'convoy carries planned cargo');
  // Other scheduled freighters can deliver different cargo to the same station during transit.
  const tp = h.log.pressure.filter((p) => p.stationId === STATION_ID && p.good === cargoId);
  assert.equal(tp.length, 1, 'convoy cargo applies market pressure exactly once');
  assert.ok(tp[0].vol > 0 && tp[0].vol <= 12, `arrival pressure bounded (got ${tp[0].vol})`);
  const receipts = h.log.receipts.filter((r) => r.encounterId === id && /CONVOY ARRIVED/.test(r.text));
  assert.equal(receipts.length, 1, 'convoy emits one arrival receipt');
  const outcomes = h.log.resolved.filter((r) => r.encounterId === id).map((r) => r.outcome);
  assert.deepEqual(outcomes, ['arrived'], 'convoy resolves arrived exactly once');
});
