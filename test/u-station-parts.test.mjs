import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';
import { weapons } from '../src/systems/weapons.js';
import { combat } from '../src/systems/combat.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { economy, serviceUnitCr } from '../src/systems/economy.js';
import { createStationParts } from '../src/systems/stationParts.js';
import { makeCatalogStationSpawnSpec } from '../src/systems/catalogStationSpawnSpec.js';
import { SECTORS } from '../src/data/sectors.js';
import { sectorGlobalOrigin, sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import {
  STATION_PART_DEFS, STATION_PART_FLAGS_KEY, stationPartRow, fuelTankDown,
} from '../src/data/stationLife.js';
import { liveStationConditions, fuelTankBuyMult, stationConditionChips } from '../src/economy/stationConditions.js';
import { SIM_DT } from '../src/core/sim.js';

// fh2-u-station-parts through the live producers: a real catalog Helios station (trade_hub, the
// ordinary new-game sector), the parts system spawning the anchored tank body, a real player
// beam weapon fired through weapons+combat, the real lawSecurity crime listener on the real
// combat:damage receipt, and the real economy quote/service price reads.

const SECTOR_ID = 'sector_helios_prime';
const STATION_ID = 'station_helios';
const DEF = STATION_PART_DEFS.fuelTank;

function boot(seed = 4242) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.meta.seed = seed;
  if (state.run && typeof state.run === 'object') state.run.kind = 'adventure';
  state.world.currentSectorId = SECTOR_ID;
  const bus = createBus();
  const helpers = {};
  const ctx = { state, bus, helpers, registry: { get() { return null; } } };
  core.init(ctx);

  const seen = { witnessedAssault: [], killed: [], toasts: [], comms: [], vfxCues: [] };
  bus.on('law:witnessedAssault', (p) => seen.witnessedAssault.push({ ...p }));
  bus.on('entity:killed', (p) => seen.killed.push({ ...p }));
  bus.on('toast', (p) => seen.toasts.push({ ...p }));
  bus.on('comms:popup', (p) => seen.comms.push({ ...p }));
  bus.on('presentation:vfxCue', (p) => seen.vfxCues.push({ ...p }));

  const parts = createStationParts();
  parts.init(ctx);
  const weaponsHost = Object.create(weapons);
  weaponsHost.init(ctx);
  const combatHost = Object.create(combat);
  combatHost.init(ctx);
  const lawHost = Object.create(lawSecurity);
  lawHost.init(ctx);
  const economyHost = Object.create(economy);
  economyHost.state = state;
  economyHost.bus = bus;

  const sector = SECTORS.find((s) => s.id === SECTOR_ID);
  const stRow = sector.stations.find((s) => s.id === STATION_ID);
  const pos = sectorLocalToGlobalForSector({ x: 1280, z: -420 }, SECTOR_ID);
  const station = helpers.spawnEntity(
    makeCatalogStationSpawnSpec(stRow, sector, pos, sectorGlobalOrigin(SECTOR_ID)));
  assert.ok(station, 'catalog Helios station spawns through the real spawn spec');

  parts.update(0, state);
  const tank = findTank(state, false);
  assert.ok(tank, 'stationParts materializes the fuel tank body on the trade hub');
  assert.equal(tank.hull, DEF.hp, 'the tank starts at full hp');

  // The pilot sits off the tank's outboard side, beam weapon held on it (real weapons path).
  const out = norm(tank.pos.x - station.pos.x, tank.pos.z - station.pos.z);
  const player = helpers.spawnEntity({
    type: 'ship', pos: { x: tank.pos.x + out.x * 140, z: tank.pos.z + out.z * 140 },
    radius: 6, mass: 12, hull: 400, hullMax: 400, cap: 4000, capMax: 4000, capRegen: 500,
    collides: true, team: 0, rot: 0,
    data: { weapons: [{ defId: 'wpn_beam_laser_m', slotIndex: 0, heatPerSec: 0 }] },
  });
  state.playerId = player.id;
  player.isPlayer = true;

  // A bystander hull parked just off the tank's shoulder, inside the blast ring.
  const victim = helpers.spawnEntity({
    type: 'ship',
    pos: { x: tank.pos.x - out.z * 30, z: tank.pos.z + out.x * 30 },
    radius: 6, mass: 12, hull: 400, hullMax: 400, cap: 1000, capMax: 1000, capRegen: 100,
    collides: true, team: 1, rot: 0, data: {},
  });

  const env = {
    state, bus, helpers, tank, station, player, victim, seen,
    parts, weaponsHost, combatHost, lawHost, economyHost,
    tick(n = 1) {
      for (let i = 0; i < n; i++) {
        primeCoreRows(state);
        state.input.fire = true;
        state.input.aimAngle = Math.atan2(tank.pos.z - player.pos.z, tank.pos.x - player.pos.x);
        weaponsHost.update(SIM_DT, state);
        combatHost.update(SIM_DT, state);
        parts.update(SIM_DT, state);
        state.simTime += SIM_DT;
        state.tick += 1;
      }
    },
    prices() {
      state.ui.dockedStationId = STATION_ID;
      const refuel = serviceUnitCr(state, 6, 'refuel');
      const quote = economyHost.quote(STATION_ID, 'cmdty_fuel_cells', 'buy', 1);
      state.ui.dockedStationId = null;
      return { refuel, quote };
    },
  };
  return env;
}

function norm(x, z) {
  const d = Math.hypot(x, z) || 1;
  return { x: x / d, z: z / d };
}

function findTank(state, wreck) {
  return (state.entityList || []).find((e) => e && e.alive !== false && e.data
    && e.data.stationPartId === 'fuelTank' && e.data.stationId === STATION_ID
    && (wreck ? e.data.stationPartWreck === true : e.data.stationPartWreck !== true)) || null;
}
function findWelder(state) {
  return (state.entityList || []).find((e) => e && e.alive !== false
    && e.data?.stationPartWelder === true && e.data?.welderForStationId === STATION_ID) || null;
}

function shootUntilDown(env, maxTicks = 3600) {
  let sawDamage = false;
  for (let i = 0; i < maxTicks; i++) {
    env.tick(1);
    if (env.tank.hull < DEF.hp) sawDamage = true;
    const row = stationPartRow(env.state, STATION_ID, 'fuelTank');
    if (row && row.state === 'repairing') return { sawDamage, ticks: i + 1 };
  }
  return { sawDamage, ticks: maxTicks };
}

test('the Helios fuel tank blows under real beam fire: crime fires, fuel prices climb, the crew rebuilds it', () => {
  const env = boot();
  const { state, tank, victim, seen } = env;

  assert.equal(stationPartRow(state, STATION_ID, 'fuelTank'), null, 'an intact tank carries no row');
  assert.equal(fuelTankDown(state, STATION_ID), false);
  const before = env.prices();
  assert.equal(before.quote.ok, true, `fuel-cell buy quote prices before (reason: ${before.quote.reason})`);
  assert.equal(fuelTankBuyMult(state, STATION_ID, 'cmdty_fuel_cells'), 1);

  const { sawDamage } = shootUntilDown(env);
  assert.ok(sawDamage, 'real beam fire brings the tank hp down from full');
  const row = stationPartRow(state, STATION_ID, 'fuelTank');
  assert.ok(row && row.state === 'repairing', 'the tank blows at zero and the crew clock starts');
  assert.equal(row.hp, 0);
  assert.ok(Math.abs(row.repairUntil - row.destroyedAt - DEF.repairS) < 1e-9,
    'repair runs over game hours (150 sim-seconds on the 600 s day)');
  assert.ok(seen.killed.some((p) => p.id === tank.id), 'the kill rides the ordinary entity:killed receipt');
  assert.ok(seen.witnessedAssault.some((p) => p.stationId === STATION_ID && p.attackerId === state.playerId),
    'shooting the tank is judged by the existing station crime rules');
  assert.ok(seen.toasts.some((p) => /fuel tank is burning/.test(p.text || '')), 'the player is told, in words');

  const wreck = findTank(state, true);
  assert.ok(wreck, 'a scorched wreck body persists where the tank stood');
  assert.ok(findWelder(state), 'the repair crew welder holds station on the wreck');
  assert.ok(victim.hull < victim.hullMax, `the blow itself hurts (bystander hull ${victim.hull} < ${victim.hullMax})`);

  // Mid-repair: still down, prices up through the existing paths.
  state.simTime = row.destroyedAt + 20;
  env.parts.update(SIM_DT, state);
  assert.equal(fuelTankDown(state, STATION_ID), true);
  assert.ok(findWelder(state), 'the welder is still on the job mid-repair');
  assert.ok(seen.vfxCues.some((p) => p.id === 'stationPart.weld'
    && p.position && Math.abs(p.position.x - tank.pos.x) < 1), 'welder arcs play at the wreck');
  const live = liveStationConditions(state, STATION_ID);
  assert.ok(live && live.fuelTank, 'the berth condition reads the down tank');
  assert.ok(stationConditionChips(live, 'refuel').chips.some((c) => c.text === 'fuel tank down'));
  assert.equal(fuelTankBuyMult(state, STATION_ID, 'cmdty_fuel_cells'), DEF.fuelBuyMult);
  assert.equal(fuelTankBuyMult(state, STATION_ID, 'cmdty_ore_iron'), 1, 'only fuel runs dear');
  const during = env.prices();
  assert.ok(during.refuel > before.refuel * 1.7, `refuel unit price climbs (${before.refuel} -> ${during.refuel})`);
  assert.equal(during.quote.ok, true);
  assert.ok(during.quote.unitAvg > before.quote.unitAvg * 1.4,
    `fuel-cell buy price climbs (${before.quote.unitAvg} -> ${during.quote.unitAvg})`);

  // The crew finishes: wreck and welder leave, a full tank stands, prices fall back.
  state.simTime = row.repairUntil + 1;
  env.parts.update(SIM_DT, state);
  assert.equal(stationPartRow(state, STATION_ID, 'fuelTank'), null, 'the row clears when the work is done');
  assert.equal(fuelTankDown(state, STATION_ID), false);
  assert.equal(findTank(state, true), null, 'the wreck is struck off the spar');
  assert.equal(findWelder(state), null, 'the welder stands down');
  const rebuilt = findTank(state, false);
  assert.ok(rebuilt && rebuilt.alive !== false, 'a rebuilt tank body stands in its place');
  assert.equal(rebuilt.hull, DEF.hp, 'the rebuilt tank is at full hp');
  assert.ok(seen.toasts.some((p) => /fuel tank rebuilt/.test(p.text || '')), 'the player is told the tank stands again');
  const after = env.prices();
  assert.equal(after.refuel, before.refuel, 'refuel price falls back to list');
  assert.equal(fuelTankBuyMult(state, STATION_ID, 'cmdty_fuel_cells'), 1);
  assert.equal(after.quote.ok, true);
  // The market book itself drifts over the 150 s repair (shelf regrowth, dent healing), so the
  // fall-back claim is directional against the spiked quote plus the exact mechanism reads:
  // the multiplier is off and the (drift-free) refuel unit price is back at list above.
  assert.ok(after.quote.unitAvg < during.quote.unitAvg,
    `fuel-cell buy price falls back when the crew finishes (${during.quote.unitAvg} -> ${after.quote.unitAvg})`);
});

test('a save carried mid-repair restores the down tank; an old save with no record loads intact', () => {
  const env = boot();
  const { state } = env;
  const { sawDamage } = shootUntilDown(env);
  assert.ok(sawDamage);
  const row = stationPartRow(state, STATION_ID, 'fuelTank');
  assert.ok(row && row.state === 'repairing');
  state.simTime = row.destroyedAt + 20;

  const snapshot = env.parts.serialize();
  assert.equal(snapshot.parts[STATION_ID].fuelTank.state, 'repairing');
  assert.equal(state.story.flags[STATION_PART_FLAGS_KEY][STATION_ID].fuelTank.state, 'repairing',
    'the durable mirror rides story flags with the repair in flight');

  // Load seam: the live bag is gone (fresh session state), the flags mirror is what the
  // envelope carried back. save:loaded re-derives the row from it.
  delete state.stationParts;
  env.bus.emit('save:loaded', {});
  const restored = stationPartRow(state, STATION_ID, 'fuelTank');
  assert.ok(restored && restored.state === 'repairing', 'mid-repair state survives the load');
  assert.equal(restored.repairUntil, row.repairUntil, 'the crew deadline is the saved deadline');
  assert.equal(fuelTankDown(state, STATION_ID), true);
  assert.ok(findTank(state, true), 'the wreck body is back on the spar after load');
  assert.ok(findWelder(state), 'the welder crew is back on the job after load');

  // deserialize() round-trip into a second live boot (the section-table seam, if wired).
  const env2 = boot(777);
  env2.parts.deserialize(snapshot);
  const restored2 = stationPartRow(env2.state, STATION_ID, 'fuelTank');
  assert.ok(restored2 && restored2.state === 'repairing' && restored2.repairUntil === row.repairUntil);
  env2.state.simTime = row.destroyedAt + 5;
  env2.parts.update(SIM_DT, env2.state);
  assert.ok(findTank(env2.state, true), 'a restored down tank materializes its wreck, not a fresh tank');

  // Old save: no row, no mirror — the tank simply stands intact at full hp.
  const env3 = boot(778);
  assert.equal(stationPartRow(env3.state, STATION_ID, 'fuelTank'), null);
  assert.equal(env3.tank.hull, DEF.hp);
  assert.equal(fuelTankDown(env3.state, STATION_ID), false);
});
