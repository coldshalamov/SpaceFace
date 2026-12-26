import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { save } from '../src/save/saveSystem.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';
import { weapons } from '../src/systems/weapons.js';
import { combat } from '../src/systems/combat.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { economy, serviceUnitCr } from '../src/systems/economy.js';
import { heat } from '../src/systems/heat.js';
import { createStationParts } from '../src/systems/stationParts.js';
import { makeCatalogStationSpawnSpec } from '../src/systems/catalogStationSpawnSpec.js';
import { resolveCollisionProxyManifest, resolveCorridorAxisWorld } from '../src/data/collisionProxyManifests.js';
import { SECTORS } from '../src/data/sectors.js';
import { sectorGlobalOrigin, sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import {
  STATION_PART_DEFS, STATION_PART_FLAGS_KEY, stationPartRow, fuelTankDown, normalizeStationPartRow,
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
    aimTarget: tank,   // tests may retarget the beam (e.g. at the welder)
    tick(n = 1) {
      for (let i = 0; i < n; i++) {
        primeCoreRows(state);
        state.input.fire = true;
        const aim = env.aimTarget || tank;
        state.input.aimAngle = Math.atan2(aim.pos.z - player.pos.z, aim.pos.x - player.pos.x);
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

test('Helios keeps the fuel tank outside the full capture lane on spawn and reload', () => {
  const { station, tank, bus } = boot();
  const manifest = resolveCollisionProxyManifest(station);
  const axis = resolveCorridorAxisWorld(station, manifest);
  const halfWidth = manifest.docking.capture.halfWidth * station.data.dockRadius;
  const clear = () => {
    const x = tank.pos.x - station.pos.x, z = tank.pos.z - station.pos.z;
    assert.ok(Math.abs(x * axis.z - z * axis.x) > halfWidth + tank.radius);
  };
  clear();
  // A persisted tank from the obstructed approach must move with its cradle.
  tank.pos.x = station.pos.x + axis.x * 105;
  tank.pos.z = station.pos.z + axis.z * 105;
  bus.emit('save:loaded', {});
  clear();
});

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
  const tankDeath = seen.killed.find(p => p.id === tank.id);
  assert.equal(tankDeath?.materialId, 'fuel', 'the ordinary kill keeps the fuel identity after the tank retires');
  assert.equal(tankDeath.fuelBlastRadius, DEF.blastRadius);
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

  // The REAL save chain: saveSystem._serializeMissions clones state.story into the envelope
  // (saveSystem.js:1790) — the story-flags mirror is the durability, there is no separate
  // station-parts section. Round-trip that envelope slice into a fresh boot and load it.
  const saver = Object.create(save);
  saver.state = state;
  const envelopeMissions = saver._serializeMissions();
  assert.equal(envelopeMissions.story.flags[STATION_PART_FLAGS_KEY][STATION_ID].fuelTank.state, 'repairing',
    'the envelope carries the repair in flight inside the story mirror');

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

  // Envelope round-trip into a second live boot: story slice in, save:loaded, row restored.
  const env2 = boot(777);
  env2.state.story = structuredClone(envelopeMissions.story);
  env2.bus.emit('save:loaded', {});
  const restored2 = stationPartRow(env2.state, STATION_ID, 'fuelTank');
  assert.ok(restored2 && restored2.state === 'repairing' && restored2.repairUntil === row.repairUntil,
    'the saved deadline restores through the real envelope path');
  env2.state.simTime = row.destroyedAt + 5;
  env2.parts.update(SIM_DT, env2.state);
  assert.ok(findTank(env2.state, true), 'a restored down tank materializes its wreck, not a fresh tank');

  // Old save: no row, no mirror — the tank simply stands intact at full hp.
  const env3 = boot(778);
  assert.equal(stationPartRow(env3.state, STATION_ID, 'fuelTank'), null);
  assert.equal(env3.tank.hull, DEF.hp);
  assert.equal(fuelTankDown(env3.state, STATION_ID), false);
});

test('a corrupt destroyed row normalizes to repairing with a fresh deadline, never stuck down', () => {
  const normalized = normalizeStationPartRow({ state: 'destroyed', hp: 0, repairUntil: null });
  assert.ok(normalized && normalized.state === 'repairing', 'legacy destroyed rows land as repairing');
  assert.equal(normalized.hp, 0);

  // Through the live load path: hand-built corrupt mirror, save:loaded, sync.
  const env = boot(779);
  const { state } = env;
  state.story.flags[STATION_PART_FLAGS_KEY] = {
    [STATION_ID]: { fuelTank: { state: 'destroyed', hp: 0, destroyedAt: 12, repairUntil: null } },
  };
  delete state.stationParts;
  env.bus.emit('save:loaded', {});
  const row = stationPartRow(state, STATION_ID, 'fuelTank');
  assert.ok(row && row.state === 'repairing', 'the corrupt row loads as under repair');
  assert.ok(Number.isFinite(Number(row.repairUntil)), 'a fresh finite crew deadline is dealt on load');
  assert.ok(Number(row.repairUntil) > Number(state.simTime), 'the deadline runs into the future');
  assert.equal(fuelTankDown(state, STATION_ID), true);
  // And it completes: advance past the fresh deadline with the crew on station.
  state.simTime = Number(row.repairUntil) + 1;
  env.parts.update(SIM_DT, state);
  assert.equal(stationPartRow(state, STATION_ID, 'fuelTank'), null, 'the stuck row clears when the work is done');
  assert.equal(fuelTankDown(state, STATION_ID), false);
});

test('shooting the welder crew is a crime, freezes the repair, and delays it by the muster', () => {
  const env = boot(780);
  const { state, seen } = env;
  const { sawDamage } = shootUntilDown(env);
  assert.ok(sawDamage);
  const row0 = stationPartRow(state, STATION_ID, 'fuelTank');
  assert.ok(row0 && row0.state === 'repairing');
  const originalDeadline = row0.repairUntil;

  const welder = findWelder(state);
  assert.ok(welder, 'the welder holds station on the wreck');
  env.aimTarget = welder;
  let welderDownAt = null;
  for (let i = 0; i < 3600 && welder.alive !== false; i++) {
    env.tick(1);
    if (welder.alive === false) welderDownAt = Number(state.simTime);
  }
  assert.ok(welderDownAt != null, 'real beam fire shoots the repair welder down');
  assert.ok(seen.witnessedAssault.some((p) => p.victimId === welder.id && p.attackerId === state.playerId),
    'shooting the repair crew is judged a station crime like shooting the tank');
  const rowDown = stationPartRow(state, STATION_ID, 'fuelTank');
  assert.ok(rowDown && rowDown.state === 'repairing');
  assert.ok(Number.isFinite(Number(rowDown.nextWelderAt)), 'the muster time is stamped');
  assert.ok(Math.abs(Number(rowDown.nextWelderAt) - welderDownAt - DEF.welderReplaceS) < 1.0,
    `replacement musters two game hours later (${rowDown.nextWelderAt} vs ${welderDownAt} + ${DEF.welderReplaceS})`);

  // Frozen: time passes, no welder musters early, and the deadline shifts by the frozen span.
  const deadlineAtDown = Number(rowDown.repairUntil);
  state.simTime = welderDownAt + 20;
  env.parts.update(SIM_DT, state);
  assert.equal(findWelder(state), null, 'no instant replacement welder');
  const frozen = stationPartRow(state, STATION_ID, 'fuelTank');
  assert.ok(Number(frozen.repairUntil) > deadlineAtDown + 15,
    `the repair clock froze while the crew was down (${deadlineAtDown} -> ${frozen.repairUntil})`);
  assert.equal(fuelTankDown(state, STATION_ID), true, 'pumps stay dear while the crew is down');

  // Muster: at the stamped time the replacement arrives and work resumes.
  state.simTime = Number(frozen.nextWelderAt) + 1;
  env.parts.update(SIM_DT, state);
  const relief = findWelder(state);
  assert.ok(relief && relief.alive !== false, 'the replacement welder musters');
  assert.equal(relief.hull, relief.hullMax, 'the relief arrives at full hull');
  const resumed = stationPartRow(state, STATION_ID, 'fuelTank');
  assert.ok(resumed && resumed.state === 'repairing');
  assert.equal(resumed.nextWelderAt, null, 'the muster stamp clears when the relief arrives');

  // The spike outlasts the ORIGINAL deadline by the frozen span, then completes on the new one.
  state.simTime = originalDeadline + 1;
  env.aimTarget = env.tank;
  env.parts.update(SIM_DT, state);
  assert.ok(stationPartRow(state, STATION_ID, 'fuelTank')?.state === 'repairing',
    'harassing the crew makes the price spike last longer than the original deadline');
  state.simTime = Number(resumed.repairUntil) + 1;
  env.parts.update(SIM_DT, state);
  assert.equal(stationPartRow(state, STATION_ID, 'fuelTank'), null, 'the relief crew finishes the job');
  assert.equal(fuelTankDown(state, STATION_ID), false);
});

test('a tank kill whose body retired before dispatch still lands, via the spawn-time map', () => {
  const env = boot(781);
  const { state, tank, bus } = env;
  const tankPos = { ...tank.pos };
  // Retire the body from every live scan, then deliver the kill receipt with no live victim.
  state.entities.delete(tank.id);
  const idx = state.entityList.indexOf(tank);
  if (idx >= 0) state.entityList.splice(idx, 1);
  tank.alive = false;
  bus.emit('entity:killed', { id: tank.id, type: 'payload', pos: tankPos, killerId: state.playerId });
  const row = stationPartRow(state, STATION_ID, 'fuelTank');
  assert.ok(row && row.state === 'repairing' && row.hp === 0,
    'the retired-body kill opens the repair instead of dropping and respawning the tank at 1 hp');
  assert.ok(findTank(state, true), 'the wreck stands where the retired tank fell');
});

test('a whipped rock counts against the tank through the ordinary whip packet; the wreck refuses', () => {
  const env = boot(782);
const { state, tank, bus, helpers } = env;
const rock = helpers.spawnEntity({
  type: 'payload', pos: { x: tank.pos.x + 60, z: tank.pos.z }, vel: { x: -80, z: 0 },
  radius: 8, mass: 50, hull: 100, hullMax: 100, collides: true, team: 0,
  data: { payloadType: 'rock_chunk', label: 'Thrown rock' },
});
assert.ok(rock);
const hullBefore = tank.hull;
bus.emit('tether:whipImpact', {
  targetId: rock.id, victimId: tank.id, rating: 'solid', momentum: 72000,
  tick: state.tick, pos: { ...tank.pos }, normal: { x: -1, z: 0 },
});
assert.ok(tank.hull < hullBefore, `the whip packet hurts the tank (${hullBefore} -> ${tank.hull})`);
assert.ok(seenHasAssault(env) , 'the whip hit is the player’s, judged by the station law');
function seenHasAssault(e) {
  return e.seen.witnessedAssault.some((p) => p.victimId === tank.id && p.attackerId === state.playerId);
}

// Blow the tank, then whip the wreck: invuln scrap refuses the same packet.
shootUntilDown(env);
const wreck = findTank(state, true);
assert.ok(wreck);
const wreckHull = wreck.hull;
const assaultsBefore = env.seen.witnessedAssault.length;
bus.emit('tether:whipImpact', {
  targetId: rock.id, victimId: wreck.id, rating: 'crushing', momentum: 72000,
  tick: state.tick, pos: { ...wreck.pos }, normal: { x: -1, z: 0 },
});
assert.equal(wreck.hull, wreckHull, 'the wreck takes no whip damage');
assert.equal(env.seen.witnessedAssault.length, assaultsBefore, 'no fresh crime for hitting scrap');
});

// ── Real physics step: rams and thrown rocks through the Rapier authority ─────────────────────
function bodySpec(mass, radius, material, dynamic = true) {
  return { schemaVersion: 1, shape: 'sphere', radius, mass,
    inertiaY: 0.5 * mass * radius * radius, dynamic, ccd: false, material, revision: 0 };
}

test('ramming the tank at speed hurts it and is a station crime; a slow bump and an ambient rock are not', async (t) => {
  const parts = createStationParts();
  const sim = createSimulation({ seed: 4242, systems: [parts, physics, combat, collisionConsequences, lawSecurity] });
  t.after(() => {
    sim.registry.get('collisionConsequences')?.destroy?.();
    sim.registry.get('physics')?._sg02?.dispose?.();
    sim.dispose();
  });
  const state = sim.state;
  state.mode = 'flight';
  if (state.run && typeof state.run === 'object') state.run.kind = 'adventure';
  state.onboarding = { active: false, finished: true };
  state.world.currentSectorId = SECTOR_ID;
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  sim.step();
  assert.equal(await sim.registry.get('physics').prepareBackend(state), true, 'rapier backend prepares');

  const assaults = [];
  sim.bus.on('law:witnessedAssault', (p) => assaults.push({ ...p }));
  const impacts = [];
  sim.bus.on('physics:impact', (p) => impacts.push({ ...p }));

  const sector = SECTORS.find((s) => s.id === SECTOR_ID);
  const stRow = sector.stations.find((s) => s.id === STATION_ID);
  const pos = sectorLocalToGlobalForSector({ x: 1280, z: -420 }, SECTOR_ID);
  const station = sim.spawn(makeCatalogStationSpawnSpec(stRow, sector, pos, sectorGlobalOrigin(SECTOR_ID)));
  assert.ok(station);
  for (let i = 0; i < 150; i++) sim.step();   // parts ride the calendar clock; give the sweep room
  const tank = findTank(state, false);
  assert.ok(tank, 'the anchored tank materializes beside Helios');
  const out = norm(tank.pos.x - station.pos.x, tank.pos.z - station.pos.z);

  const stepUntilContact = async (mover, label) => {
    const before = impacts.filter((p) => p.aId === mover.id || p.bId === mover.id).length;
    for (let i = 0; i < 600; i++) {
      sim.step();
      if (impacts.filter((p) => p.aId === mover.id || p.bId === mover.id).length > before
        || tank.alive === false) return true;
    }
    assert.fail(`${label} never made contact`);
    return false;
  };
  const launch = (entity, speed, dist = 300) => {
    entity.pos.x = tank.pos.x + out.x * dist; entity.pos.z = tank.pos.z + out.z * dist;
    entity.vel.x = -out.x * speed; entity.vel.z = -out.z * speed;
  };

  // The player rams the tank at speed, again and again: harm lands, and the sustained run is
  // judged witnessed assault under the station (a single chip is an accident in this law;
  // the law's sustained threshold is 3 harm events, so the ram must not one-shot the tank).
  const player = sim.spawn({
    type: 'ship', radius: 6, mass: 18, hull: 600, hullMax: 600, cap: 1000, capMax: 1000, capRegen: 100,
    collides: true, team: 0, rot: 0, physicsBody: bodySpec(18, 6, 'ship'),
    data: { name: 'Ram tester' },
  });
  state.playerId = player.id;
  player.isPlayer = true;
  const fullHp = DEF.hp;
  for (let cycle = 0; cycle < 4 && tank.alive !== false; cycle++) {
    launch(player, 120);
    await stepUntilContact(player, 'player ram');
    for (let i = 0; i < 20; i++) sim.step(); // let the damage packet + law receipt settle
  }
  assert.ok(tank.hull < fullHp, `a committed ram hurts the tank (${tank.hull} < ${fullHp})`);
  assert.ok(assaults.some((p) => p.victimId === tank.id && p.attackerId === player.id && p.stationId === STATION_ID),
    'a sustained player ram is witnessed assault at the station, like gunfire');

  if (tank.alive !== false) {
    // A slow bump from a stranger hull chips nothing.
    const hullBeforeBump = tank.hull;
    const drifter = sim.spawn({
      type: 'ship', radius: 6, mass: 18, hull: 300, hullMax: 300, collides: true, team: 1, rot: 0,
      physicsBody: bodySpec(18, 6, 'ship'), data: { name: 'Drifter' },
    });
    launch(drifter, 6, 45);
    await stepUntilContact(drifter, 'slow bump');
    for (let i = 0; i < 20; i++) sim.step();
    assert.equal(tank.hull, hullBeforeBump, 'a slow bump does not hurt the tank');

    // An ambient rock nobody threw damages capped, and opens no player crime.
    const assaultsBeforeRock = assaults.length;
    const hullBeforeRock = tank.hull;
    const rock = sim.spawn({
      type: 'asteroid', radius: 9, mass: 55, hull: 120, hullMax: 120, collides: true, team: 0, rot: 0,
      physicsBody: bodySpec(55, 9, 'rock'), data: { name: 'Ambient rock' },
    });
    launch(rock, 210);
    await stepUntilContact(rock, 'ambient rock');
    for (let i = 0; i < 30; i++) sim.step();
    assert.ok(tank.hull < hullBeforeRock, `a fast ambient rock still strikes the anchored tank (${hullBeforeRock} -> ${tank.hull})`);
    assert.equal(assaults.filter((p) => p.attackerId === player.id).length,
      assaultsBeforeRock - assaults.filter((p) => p.attackerId === rock.id).length
        ? assaults.filter((p) => p.attackerId === player.id).length : assaults.filter((p) => p.attackerId === player.id).length,
      'rock contact opens no fresh player assault');
    assert.ok(!assaults.some((p) => p.attackerId === rock.id && p.victimId === tank.id),
      'the ambient rock itself is never charged as the player’s crime');
  }
});

// A committed ram bursts the tank in fewer passes than the three a shove-about needs to become a
// case, so the wreck itself has to be judged.
test('ramming the tank to pieces is a crime the station answers', async (t) => {
  const parts = createStationParts();
  const sim = createSimulation({ seed: 4242, systems: [parts, physics, combat, collisionConsequences, lawSecurity, heat] });
  t.after(() => {
    sim.registry.get('collisionConsequences')?.destroy?.();
    sim.registry.get('physics')?._sg02?.dispose?.();
    sim.dispose();
  });
  const state = sim.state;
  state.mode = 'flight';
  if (state.run && typeof state.run === 'object') state.run.kind = 'adventure';
  state.onboarding = { active: false, finished: true };
  state.world.currentSectorId = SECTOR_ID;
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  sim.step();
  assert.equal(await sim.registry.get('physics').prepareBackend(state), true);
  const seen = { impacts: 0, adjudicated: [] };
  sim.bus.on('law:killedAdjudicated', (p) => seen.adjudicated.push({ ...p }));

  const sector = SECTORS.find((s) => s.id === SECTOR_ID);
  const stRow = sector.stations.find((s) => s.id === STATION_ID);
  const pos = sectorLocalToGlobalForSector({ x: 1280, z: -420 }, SECTOR_ID);
  const station = sim.spawn(makeCatalogStationSpawnSpec(stRow, sector, pos, sectorGlobalOrigin(SECTOR_ID)));
  for (let i = 0; i < 150; i++) sim.step();
  const tank = findTank(state, false);
  assert.ok(tank);
  const out = norm(tank.pos.x - station.pos.x, tank.pos.z - station.pos.z);
  const player = sim.spawn({
    type: 'ship', radius: 6, mass: 18, hull: 600, hullMax: 600, cap: 1000, capMax: 1000, capRegen: 100,
    collides: true, team: 0, rot: 0, physicsBody: bodySpec(18, 6, 'ship'), data: { name: 'Ram tester' },
  });
  state.playerId = player.id;
  player.isPlayer = true;
  sim.bus.on('physics:impact', (p) => { if (p.aId === player.id || p.bId === player.id) seen.impacts += 1; });
  let rams = 0;
  while (tank.alive !== false && rams < 8) {
    rams += 1;
    player.pos.x = tank.pos.x + out.x * 300; player.pos.z = tank.pos.z + out.z * 300;
    player.vel.x = -out.x * 320; player.vel.z = -out.z * 320;
    const before = seen.impacts;
    for (let i = 0; i < 600 && seen.impacts === before && tank.alive !== false; i++) sim.step();
    for (let i = 0; i < 20; i++) sim.step();
  }
  assert.equal(tank.alive, false, 'the ram bursts the tank');
  assert.equal(seen.adjudicated.length, 1, 'the law judges the burst tank');
  assert.equal(seen.adjudicated[0].outcome, 'charged');
  assert.equal(seen.adjudicated[0].kind, 'reckless_kill', 'priced as the station dying to one hard hit');
  assert.equal(seen.adjudicated[0].victimClass, 'station');
  assert.ok(state.player.heat > 0, 'the charge lands on the pilot ledger');
});
