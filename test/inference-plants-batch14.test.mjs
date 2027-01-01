// Batch 14 plants: PL-84..92 world-reacts-2 + PL-93/95..100 secrets-2 — every outcome branch.
import { bindPlants } from '../src/runtime/plantRuntime.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRunState } from '../src/core/runState.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { SWARM_FLOOR_PLANS } from '../src/data/swarmFloor.js';
import { core } from '../src/core/coreSystem.js';
import { world } from '../src/systems/world.js';
import { SECTORS } from '../src/data/sectors.js';

import { pl84GoodTurn, PL84_PUSHED_EVENT, PL84_TUNING as T84 } from '../src/systems/plants/pl84GoodTurn.js';
import { pl85Known, PL85_VANE_EVENT, PL85_VENN_EVENT } from '../src/systems/plants/pl85Known.js';
import { pl86Itemised, PL86_ARRIVED_EVENT, PL86_PAID_EVENT, PL86_LOST_EVENT } from '../src/systems/plants/pl86Itemised.js';
import { pl87Copycat, PL87_TRIED_EVENT, PL87_LANDED_EVENT, PL87_APPLAUD_EVENT } from '../src/systems/plants/pl87Copycat.js';
import { pl88Crowd, PL88_GATHERED_EVENT, PL88_WIN_EVENT, PL88_LOSE_EVENT } from '../src/systems/plants/pl88Crowd.js';
import { pl90WrongTurn, PL90_CLEARED_EVENT, PL90_TUNING as T90 } from '../src/systems/plants/pl90WrongTurn.js';
import { pl92Clean, PL92_WAVED_EVENT } from '../src/systems/plants/pl92Clean.js';
import { pl93KilnSeven, PL93_SILENCED_EVENT, PL93_TUNING as T93 } from '../src/systems/plants/pl93KilnSeven.js';
import { pl95LostProperty, PL95_HAT_EVENT, PL95_TUNING as T95 } from '../src/systems/plants/pl95LostProperty.js';
import { pl96SomethingBig, PL96_CLOSE_EVENT } from '../src/systems/plants/pl96SomethingBig.js';
import { pl97HonestScale, PL97_READ_EVENT, PL97_TUNING as T97 } from '../src/systems/plants/pl97HonestScale.js';
import { pl98MirrorRock, PL98_UNLOCK_EVENT, PL98_TUNING as T98 } from '../src/systems/plants/pl98MirrorRock.js';
import { pl99BackInFive, PL99_SEEN_EVENT, PL99_FISHING_EVENT, PL99_TUNING as T99 } from '../src/systems/plants/pl99BackInFive.js';
import { pl100TheSeedling, PL100_PLANTED_EVENT, PL100_TUNING as T100 } from '../src/systems/plants/pl100TheSeedling.js';
import { plantsRuntime, PLANT_COUNT } from '../src/systems/plants/plantsRuntime.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { pl106PartsSled, PARTS_SLED_TUNING } from '../src/systems/plants/pl106PartsSled.js';
import { pl107EmptySlot, EMPTY_SLOT_TUNING } from '../src/systems/plants/pl107EmptySlot.js';
import { pl128TheSurge, SURGE_TUNING } from '../src/systems/plants/pl128TheSurge.js';
import { pl130TheStamp, THE_STAMP_TUNING } from '../src/systems/plants/pl130TheStamp.js';
import { pl171Rattle, RATTLE_IN_B_TUNING } from '../src/systems/plants/pl171RattleInB.js';
import { pl172ShadeMarket, SHADE_MARKET_TUNING } from '../src/systems/plants/pl172ShadeMarket.js';
import { pl178SlingshotHour, SLINGSHOT_TUNING } from '../src/systems/plants/pl178SlingshotHour.js';
import { pl180ChalkThief, CHALK_THIEF_TUNING } from '../src/systems/plants/pl180ChalkThief.js';
import { pl181HotCargo, HOT_CARGO_TUNING } from '../src/systems/plants/pl181HotCargo.js';
import { pl182FlagTruce, FLAG_TRUCE_TUNING } from '../src/systems/plants/pl182FlagTruce.js';
import { pl183TheWeather, WEATHER_TUNING } from '../src/systems/plants/pl183TheWeather.js';
import { pl199TheJug, THE_JUG_TUNING } from '../src/systems/plants/pl199TheJug.js';
import { pl214PyrrhaBox, PYRRHA_BOX_TUNING, PL_214_READ_EVENT, padPosition } from '../src/systems/plants/pl214PyrrhaBox.js';
import { pl235CleanWeld, CLEAN_WELD_TUNING } from '../src/systems/plants/pl235CleanWeld.js';
import { pl247TheScandal, SCANDAL_TUNING } from '../src/systems/plants/pl247TheScandal.js';
import { checkpointFlight } from './helpers/checkpoint-flight.mjs';
import { pl80ScaleCheater, PL80_CLEARED_EVENT, PL80_TUNING } from '../src/systems/plants/pl80ScaleCheater.js';
import { plantLogBus as makeBus } from './helpers/eventBuses.mjs';

// The newest impulse a plant queued for a body on the live seam (physicsAuthority). The live
// game has no helpers.queuePhysicsImpulse: a stub for it passes tests and never moves a hull.
const lastImpulse = (entity) => consumePhysicsCommand(entity)?.impulses.at(-1);

function boot(plant, sectorId) {
  const state = {
    simTime: 0, mode: 'flight', playerId: 1,
    meta: { seed: 4242 }, player: {},
    world: { currentSectorId: sectorId },
    entities: new Map(), entityList: [], run: null, ui: {},
    combat: { attachments: { byId: {} } }, input: {},
  };
  let nextId = 100;
  const bus = makeBus();
  const helpers = {
    spawnEntity(spec) {
      const e = {
        ...spec, id: spec.id ?? nextId++, alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
        vel: spec.vel ? { x: spec.vel.x, z: spec.vel.z } : { x: 0, z: 0 },
        data: spec.data ? { ...spec.data } : {},
      };
      state.entities.set(e.id, e);
      state.entityList.push(e);
      return e;
    },
  };
  const inst = Object.assign(Object.create(Object.getPrototypeOf(plant)), plant);
  inst.init({ state, bus, helpers, registry: { get: () => null } });
  const player = helpers.spawnEntity({ id: 1, type: 'ship', team: 1, mass: 60, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } });
  state.entities.set(1, player);
  return { state, bus, helpers, inst, player };
}

function tick(inst, state, seconds) {
  const steps = Math.ceil(seconds * 60);
  for (let i = 0; i < steps; i++) {
    state.simTime += 1 / 60;
    inst.update(1 / 60, state);
  }
}

function latch(state, targetId) {
  state.combat.attachments.byId.att1 = { targetId, ownerId: state.playerId };
}

test('census 295 and all 16 batch-14 modules wired', () => {
  assert.ok(PLANT_COUNT >= 295, `census ${PLANT_COUNT}`);
  for (const plant of [pl84GoodTurn, pl85Known, pl86Itemised, pl87Copycat, pl88Crowd,
    pl90WrongTurn, pl92Clean, pl93KilnSeven, pl95LostProperty,
    pl96SomethingBig, pl97HonestScale, pl98MirrorRock, pl99BackInFive, pl100TheSeedling]) {
    assert.ok(plantsRuntime.children.includes(plant), `${plant.name} wired into plantsRuntime`);
  }
});

test('PL-84: three strangers helped and the tug comes when you are disabled', () => {
  const h = boot(pl84GoodTurn, 'sector_tethys_junction');
  // The live station list world.js keeps: { id, stationId, pos } in world coordinates.
  h.state.world.activeSector = { stations: [{ id: 900, stationId: 'station_test', pos: { x: 500, z: 500 } }] };
  // Two strangers is not enough.
  h.bus.emit('plants:pl36:rescued', {});
  h.bus.emit('plants:pl71:saved', {});
  h.player.hull = 5; h.player.hullMax = 100;
  tick(h.inst, h.state, 0.5);
  assert.equal(h.bus.find(PL84_PUSHED_EVENT).length, 0, 'two good turns earn nothing yet');
  // The third earns it: the tug comes from out of sight and pushes on arrival.
  h.bus.emit('plants:pl43:helpedAndSplit', {});
  tick(h.inst, h.state, 0.5);
  assert.equal(h.bus.find(PL84_PUSHED_EVENT).length, 0, 'no push while the tug is still out of sight');
  const tug84 = h.state.entityList.find((e) => e.data.pl84GoodTurnTug);
  assert.ok(tug84, 'passing tug spawned');
  assert.ok(Math.hypot(tug84.pos.x - h.player.pos.x, tug84.pos.z - h.player.pos.z) > 480, 'the tug comes from out of sight');
  assert.equal(tug84.data.transitCritical, true, 'the tug stays awake flying in');
  tug84.pos = { x: 40, z: 0 };
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL84_PUSHED_EVENT).length, 1, 'the tug pushes you dockward on arrival');
  assert.ok(h.state.entityList.find((e) => e.data.pl84GoodTurnTug), 'passing tug arrived');
  const push = lastImpulse(h.player);
  assert.ok(push, 'bounded impulse on the player');
  assert.ok(push.x > 0 && push.z > 0, 'impulse points at the dock');
  assert.ok(Math.abs(Math.hypot(push.x, push.z) - T84.pushImpulse) < 1e-6, 'the tug push magnitude');
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Passing tug nudges you toward the dock — you earned it.'));
  // Once per disable.
  tick(h.inst, h.state, 0.5);
  assert.equal(h.bus.find(PL84_PUSHED_EVENT).length, 1, 'not twice for the same breakdown');
  h.inst.destroy();
});

test('PL-85: Vane’s mark makes room; a Venn lamp yields Helios traffic', () => {
  const h = boot(pl85Known, 'sector_ceres_belt');
  h.state.player.marks = { vane: true };
  const civ = h.helpers.spawnEntity({ type: 'ship', team: 0, mass: 40, pos: { x: 100, z: 0 }, vel: { x: 10, z: 0 } });
  h.player.pos.x = 0; h.player.pos.z = 0;
  tick(h.inst, h.state, 0.2);
  assert.equal(civ.data.pl85GaveRoom, true, 'civilian gives room');
  const room = lastImpulse(civ);
  assert.ok(room, 'gentle lateral impulse');
  // Sideways to the player-to-civilian line (+x): a lateral step along z.
  assert.ok(Math.abs(room.x) < 1e-6 && Math.abs(Math.abs(room.z) - 60) < 1e-6, 'sideways, never toward the player');
  assert.equal(h.bus.find(PL85_VANE_EVENT).length, 1);
  // No mark: no room.
  const h2 = boot(pl85Known, 'sector_ceres_belt');
  const civ2 = h2.helpers.spawnEntity({ type: 'ship', team: 0, mass: 40, pos: { x: 100, z: 0 }, vel: { x: 10, z: 0 } });
  tick(h2.inst, h2.state, 0.2);
  assert.notEqual(civ2.data.pl85GaveRoom, true);
  h2.inst.destroy();
  // Venn lamp in Helios.
  const h3 = boot(pl85Known, 'sector_helios_prime');
  h3.state.world.vennLampLit = true;
  const traffic = h3.helpers.spawnEntity({ type: 'ship', team: 0, mass: 40, pos: { x: 120, z: 0 }, vel: { x: 40, z: 0 } });
  h3.player.pos.x = 0; h3.player.pos.z = 0;
  tick(h3.inst, h3.state, 0.2);
  assert.equal(traffic.data.pl85Yielded, true);
  assert.ok(traffic.vel.x < 40, 'traffic slows to yield');
  assert.equal(h3.bus.find(PL85_VENN_EVENT).length, 1);
  h3.inst.destroy();

  // Live Lantern Ward completion (venn-family-lamp:01) yields team-2 Helios traffic only when the player helped.
  const h4 = boot(pl85Known, 'sector_helios_prime');
  h4.player.team = 0;
  h4.state.npcJobs = {
    lanternWard: {
      version: 1, phase: 'installed',
      history: { playerCleared: false, playerCarried: false, repaired: false },
      firstCompletionReceipt: { committed: true, playerHelped: false },
    },
  };
  const traffic4 = h4.helpers.spawnEntity({ type: 'ship', team: 2, mass: 40, pos: { x: 120, z: 0 }, vel: { x: 40, z: 0 } });
  tick(h4.inst, h4.state, 0.2);
  assert.equal(h4.bus.find(PL85_VENN_EVENT).length, 0, 'unhelped lamp installation earns no yield');
  h4.state.npcJobs.lanternWard.history.playerCleared = true;
  h4.state.npcJobs.lanternWard.firstCompletionReceipt.playerHelped = true;
  tick(h4.inst, h4.state, 0.2);
  assert.equal(traffic4.data.pl85Yielded, true, 'live team-2 Helios traffic yields when player helped light the Venn lamp');
  assert.equal(h4.bus.find(PL85_VENN_EVENT).length, 1);
  h4.inst.destroy();

  // Settled Lantern Ward reward journal also counts (post-load / away from ward).
  const h5 = boot(pl85Known, 'sector_helios_prime');
  h5.player.team = 0;
  h5.state.missions = { lanternWardReward: { status: 'settled' } };
  h5.helpers.spawnEntity({ type: 'ship', team: 2, mass: 40, pos: { x: 120, z: 0 }, vel: { x: 40, z: 0 } });
  tick(h5.inst, h5.state, 0.2);
  assert.equal(h5.bus.find(PL85_VENN_EVENT).length, 1, 'settled lanternWardReward triggers Helios yield');
  h5.inst.destroy();
  h.inst.destroy();
});

test('PL-86: three parked wrecks bring Tolliver; the dock settles it or you lose him', () => {
  const h = boot(pl86Itemised, 'sector_ceres_belt');
  for (let i = 0; i < 3; i++) {
    const parked = h.helpers.spawnEntity({ type: 'ship', team: 0, mass: 40, pos: { x: i * 50, z: 300 }, data: { parked: true } });
    h.bus.emit('entity:killed', { killerId: 1, targetId: parked.id });
  }
  assert.equal(h.state.world.pl86ParkedWrecked, 3);
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL86_ARRIVED_EVENT).length, 0, 'no arrival while Tolliver is still out of sight');
  const tol86 = h.state.entityList.find((e) => e.data.pl86Tolliver);
  assert.ok(tol86 && Math.hypot(tol86.pos.x - h.player.pos.x, tol86.pos.z - h.player.pos.z) > 480, 'Tolliver comes from out of sight');
  assert.equal(tol86.data.transitCritical, true, 'Tolliver stays awake flying in');
  tol86.pos = { x: 100, z: 0 };
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL86_ARRIVED_EVENT).length, 1, 'Tolliver arrives');
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Tolliver falls in behind you with a clipboard, reading the list.'));
  // Settle at a dock.
  h.bus.emit('dock:docked', { entityId: 1 });
  assert.equal(h.bus.find(PL86_PAID_EVENT).length, 1);
  assert.ok(h.bus.find('economy:chargeCredits').some((e) => e.payload.amount === 900));
  h.inst.destroy();

  // Or lose him out in the black.
  const h2 = boot(pl86Itemised, 'sector_ceres_belt');
  for (let i = 0; i < 3; i++) {
    const parked = h2.helpers.spawnEntity({ type: 'ship', team: 0, mass: 40, pos: { x: i * 50, z: 300 }, data: { parked: true } });
    h2.bus.emit('entity:killed', { killerId: 1, targetId: parked.id });
  }
  tick(h2.inst, h2.state, 0.2);
  h2.player.pos.x = 5000; h2.player.pos.z = 5000;
  tick(h2.inst, h2.state, 0.2);
  assert.equal(h2.bus.find(PL86_LOST_EVENT).length, 1, 'lost him');
  // Non-parked wrecks never count.
  const h3 = boot(pl86Itemised, 'sector_ceres_belt');
  const flying = h3.helpers.spawnEntity({ type: 'ship', team: 2, mass: 40, pos: { x: 0, z: 300 } });
  h3.bus.emit('entity:killed', { killerId: 1, targetId: flying.id });
  assert.equal(h3.state.world.pl86ParkedWrecked | 0, 0, 'a hostile in flight is not a parked ship');
  h2.inst.destroy();
  h3.inst.destroy();

  // Live entity:killed (id, not targetId) for stationary ships moored near a station and live dock:docked (shipId).
  const h4 = boot(pl86Itemised, 'sector_ceres_belt');
  h4.player.team = 0;
  h4.helpers.spawnEntity({ type: 'station', team: 0, mass: 999, pos: { x: 0, z: 300 }, data: { stationId: 'station_ceres' } });
  const hostileNearStation = h4.helpers.spawnEntity({ type: 'ship', team: 1, mass: 40, pos: { x: 40, z: 300 }, vel: { x: 0, z: 0 } });
  h4.bus.emit('entity:killed', { id: hostileNearStation.id, killerId: 1, targetHostileToPlayer: true, pos: hostileNearStation.pos });
  assert.equal(h4.state.world.pl86ParkedWrecked | 0, 0, 'a hostile near a station never counts');
  for (let i = 0; i < 3; i++) {
    const moored = h4.helpers.spawnEntity({ type: 'ship', team: 2, mass: 40, pos: { x: 100 + i * 20, z: 300 }, vel: { x: 0, z: 0 } });
    h4.bus.emit('entity:killed', { id: moored.id, killerId: 1, targetHostileToPlayer: false, pos: moored.pos });
  }
  assert.equal(h4.state.world.pl86ParkedWrecked, 3, 'live id kills of stationary ships near a station count');
  tick(h4.inst, h4.state, 0.2);
  const tol86b = h4.state.entityList.find((e) => e.data.pl86Tolliver);
  assert.ok(tol86b, 'Tolliver spawned');
  tol86b.pos = { x: 100, z: 0 };
  tick(h4.inst, h4.state, 0.2);
  assert.equal(h4.bus.find(PL86_ARRIVED_EVENT).length, 1);
  h4.bus.emit('dock:docked', { shipId: 1, stationId: 'station_ceres' });
  assert.equal(h4.bus.find(PL86_PAID_EVENT).length, 1, 'live dock:docked shipId settles Tolliver');
  h4.inst.destroy();
});

test('PL-87: the kid copies your slingshot, spins out, later lands it — applauded', () => {
  const h = boot(pl87Copycat, 'sector_ceres_belt');
  h.state.simTime = 25; // past the replay guard
  h.bus.emit('entity:killed', { killerId: 1, targetId: 999, thrownByPlayer: true });
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL87_TRIED_EVENT).length, 0, 'no try while the kid is still out of sight');
  const kid87 = h.state.entityList.find((e) => e.data.pl87CopycatKid);
  assert.ok(kid87 && Math.hypot(kid87.pos.x - h.player.pos.x, kid87.pos.z - h.player.pos.z) > 480, 'the kid comes from out of sight');
  assert.equal(kid87.data.transitCritical, true, 'the kid stays awake flying in');
  kid87.pos = { x: 100, z: 0 };
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL87_TRIED_EVENT).length, 1, 'tries and spins out on arrival');
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'A kid in a skiff tries your slingshot — spins right out.'));
  assert.equal(h.state.world.pl87SawTrick, true);
  // Too soon in the same sector: no landing yet.
  tick(h.inst, h.state, 5);
  assert.equal(h.bus.find(PL87_LANDED_EVENT).length, 0);
  // A different sector: they try again and land it.
  h.state.world.currentSectorId = 'sector_vesta_forge';
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL87_LANDED_EVENT).length, 1, 'lands it later');
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'That kid from earlier just landed a clean slingshot.'));
  // Applaud with the lamps.
  h.bus.emit('plants:pl87:applaud', {});
  assert.equal(h.bus.find(PL87_APPLAUD_EVENT).length, 1, 'applauded');
  h.inst.destroy();

  // Replay guard: an early thrown kill gathers no kid.
  const h2 = boot(pl87Copycat, 'sector_helios_prime');
  h2.bus.emit('entity:killed', { killerId: 1, targetId: 999, thrownByPlayer: true });
  tick(h2.inst, h2.state, 0.2);
  assert.equal(h2.bus.find(PL87_TRIED_EVENT).length, 0, 'nothing inside the first 20 s');
  h2.inst.destroy();
});

test('PL-88: the crowd gathers, cheers the win, or eyes the wreck', () => {
  const h = boot(pl88Crowd, 'sector_ceres_belt');
  h.player.team = 0;
  h.state.simTime = 25;
  h.helpers.spawnEntity({ type: 'station', team: 0, mass: 999, pos: { x: 0, z: 0 }, data: { station: true } });
  const hostile = h.helpers.spawnEntity({ type: 'ship', team: 1, mass: 60, pos: { x: 200, z: 0 }, vel: { x: 0, z: 0 }, data: { ai: { huntPlayer: true } } });
  h.player.pos.x = 100; h.player.pos.z = 0;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL88_GATHERED_EVENT).length, 1, 'spectators gather');
  assert.equal(h.state.entityList.filter((e) => e.data.pl88Spectator).length, 3, 'three hulls in the ring');
  // Win: the hostile is gone.
  hostile.alive = false;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL88_WIN_EVENT).length, 1);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Spectators cheer — dock lamps flash.'));
  h.inst.destroy();

  // Lose: they are already eyeing your wreck.
  const h2 = boot(pl88Crowd, 'sector_ceres_belt');
  h2.player.team = 0;
  h2.state.simTime = 25;
  h2.helpers.spawnEntity({ type: 'station', team: 0, mass: 999, pos: { x: 0, z: 0 }, data: { station: true } });
  h2.helpers.spawnEntity({ type: 'ship', team: 1, mass: 60, pos: { x: 200, z: 0 }, vel: { x: 0, z: 0 }, data: { ai: { huntPlayer: true } } });
  h2.player.pos.x = 100; h2.player.pos.z = 0;
  tick(h2.inst, h2.state, 0.2);
  h2.bus.emit('player:death', {});
  assert.equal(h2.bus.find(PL88_LOSE_EVENT).length, 1);
  assert.ok(h2.bus.find('toast').some((e) => e.payload.text === 'The spectators are already eyeing your wreck.'));
  h2.inst.destroy();
});

test('PL-88: the crowd judges only the fight it can see', () => {
  const h = boot(pl88Crowd, 'sector_ceres_belt');
  h.player.team = 0;
  h.state.simTime = 25;
  const raider = (x) => h.helpers.spawnEntity({ type: 'ship', team: 1, mass: 60, pos: { x, z: 0 }, vel: { x: 0, z: 0 }, data: { ai: { huntPlayer: true } } });
  h.helpers.spawnEntity({ type: 'station', team: 0, mass: 999, pos: { x: 0, z: 0 }, data: { station: true } });
  const near = raider(200);
  raider(6000);
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL88_GATHERED_EVENT).length, 1);
  // Running away is not a win, and dying far off is not the crowd's business.
  h.player.pos.x = 5000;
  near.alive = false;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL88_WIN_EVENT).length, 0, 'no cheer for a pilot who left');
  h.bus.emit('player:death', {});
  assert.equal(h.bus.find(PL88_LOSE_EVENT).length, 0, 'nobody at the town saw that wreck');
  // Back at the town with its raider gone, a hostile far away does not hold the cheer.
  h.player.pos.x = 100;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL88_WIN_EVENT).length, 1);
  h.inst.destroy();
});

test('PL-88: a neutral worker beside a town draws no crowd', () => {
  const h = boot(pl88Crowd, 'sector_ceres_belt');
  h.player.team = 0;
  h.state.simTime = 25;
  h.helpers.spawnEntity({ type: 'station', team: 0, mass: 999, pos: { x: 0, z: 0 }, data: { station: true } });
  h.helpers.spawnEntity({ type: 'ship', team: 2, mass: 60, pos: { x: 200, z: 0 }, vel: { x: 0, z: 0 } });
  h.player.pos.x = 100; h.player.pos.z = 0;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL88_GATHERED_EVENT).length, 0);
  h.inst.destroy();
});

test('PL-90: the wedged hauler swings free on the Line; idle it stays wedged', () => {
  const h = boot(pl90WrongTurn, 'sector_ceres_belt');
  h.player.pos.x = T90.anchor.x + 100; h.player.pos.z = T90.anchor.z;
  tick(h.inst, h.state, 0.2);
  const hauler = h.state.entityList.find((e) => e.data.pl90WedgedHauler);
  assert.ok(hauler, 'wedged hauler');
  assert.equal(hauler.data.wedged, true);
  assert.equal(hauler.mass, 420);
  // Player Line on the hull swings the tail round.
  latch(h.state, hauler.id);
  tick(h.inst, h.state, 6);
  assert.equal(h.bus.find(PL90_CLEARED_EVENT).length, 1, 'lane clears');
  assert.equal(hauler.data.wedged, false);
  assert.ok(h.bus.find('economy:grantCredits').some((e) => e.payload.amount === 700));
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Hauler swings free of the gap — lane clears.'));
  h.inst.destroy();

  // Nobody helps: still wedged.
  const h2 = boot(pl90WrongTurn, 'sector_ceres_belt');
  h2.player.pos.x = T90.anchor.x + 100; h2.player.pos.z = T90.anchor.z;
  tick(h2.inst, h2.state, 0.2);
  tick(h2.inst, h2.state, 5);
  assert.equal(h2.bus.find(PL90_CLEARED_EVENT).length, 0, 'no free lunch');
  h2.inst.destroy();
});

// The sector's own authored gates, hung by the world system that hangs them in play.
function parkAtARealGate(h) {
  h.state.world.sectors = {};
  const active = { stations: [], gates: [] };
  const native = Object.assign(Object.create(world), { state: h.state, bus: h.bus, helpers: h.helpers });
  native._spawnGates(SECTORS.find((s) => s.id === 'sector_ceres_belt'), active, () => 0.5);
  const gate = h.state.entities.get(active.gates[0].id);
  h.player.pos.x = gate.pos.x; h.player.pos.z = gate.pos.z + 30;
}

test('PL-92: a clean sim-hour waves you past the gate — a crime resets it', () => {
  const h = boot(pl92Clean, 'sector_ceres_belt');
  parkAtARealGate(h);
  h.state.world.pl92CleanSeconds = 3599;
  tick(h.inst, h.state, 2);
  assert.equal(h.bus.find(PL92_WAVED_EVENT).length, 1, 'waved straight past');
  assert.equal(h.state.world.pl92CleanPass, true);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Clean hour — patrols wave you straight past the gate queue.'));
  h.inst.destroy();

  // A crime wipes the slate.
  const h2 = boot(pl92Clean, 'sector_ceres_belt');
  parkAtARealGate(h2);
  h2.state.world.pl92CleanSeconds = 3599;
  h2.bus.emit('heat:changed', { value: 0.2, previousValue: 0 });
  tick(h2.inst, h2.state, 2);
  assert.equal(h2.bus.find(PL92_WAVED_EVENT).length, 0, 'no wave after a crime');
  assert.ok(h2.state.world.pl92CleanSeconds < 3, 'the clock restarted');
  h2.inst.destroy();
});

test('PL-92: the next game gets its own clean hour and its own wave', () => {
  for (const door of ['New Game', 'a load']) {
    const h = boot(pl92Clean, 'sector_ceres_belt');
    const hub = bindPlants({ 1: h.inst });
    hub.init({ state: h.state, bus: h.bus, helpers: h.helpers });
    parkAtARealGate(h);
    h.state.world.pl92CleanSeconds = 3599;
    tick(h.inst, h.state, 2);
    assert.equal(h.bus.find(PL92_WAVED_EVENT).length, 1);
    if (door === 'New Game') hub.newGame(); // the moment host, as New Game and a load drive it
    else h.bus.emit('save:restoring', {});
    tick(h.inst, h.state, 2);
    assert.equal(h.bus.find(PL92_WAVED_EVENT).length, 1, `${door}: the hour does not carry over`);
    h.state.world.pl92CleanSeconds = 3599;
    tick(h.inst, h.state, 2);
    assert.equal(h.bus.find(PL92_WAVED_EVENT).length, 2, `${door}: a fresh clean hour waves again`);
    hub.destroy();
  }
});

test('PL-93: KILN 7 towed to the Forge silences Kiln for a round', () => {
  const h = boot(pl93KilnSeven, 'swarm');
  h.state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4242 });
  Object.assign(h.state.run, { arenaId: 'helios_core', wave: 2, phase: 'active' });
  const { at } = ensureFoundryHall(h.state);
  tick(h.inst, h.state, 0.2);
  const wreck = h.state.entityList.find((e) => e.data.pl93KilnSeven);
  assert.ok(wreck, 'the weathered wreck');
  assert.equal(wreck.data.scanLabel, 'KILN 7');
  assert.ok(wreck.hull > 100 && wreck.hullMax === wreck.hull, 'it outlasts the stray fire on the way to the Forge');
  assert.equal(wreck.pos.x, at.x + T93.wreckOffset.x, 'rests at the yard offset');
  assert.equal(wreck.pos.z, at.z + T93.wreckOffset.z);
  // Left alone: Kiln talks as usual.
  tick(h.inst, h.state, 2);
  assert.equal(h.bus.find(PL93_SILENCED_EVENT).length, 0);
  // Towed to the pad.
  const forge = SWARM_FLOOR_PLANS.helios_core.forge;
  wreck.pos.x = at.x + forge.dx;
  wreck.pos.z = at.z + forge.dz;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL93_SILENCED_EVENT).length, 1);
  assert.equal(h.state.run.telemetry.kilnSilentUntilWave, 3, 'one whole round of silence');
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'KILN 7 reaches the Forge. Kiln goes completely quiet for a round.'));
  h.inst.destroy();
});

test('PL-95: the box comes off Benny’s roof at speed — and it is a hat', () => {
  const h = boot(pl95LostProperty, 'sector_tethys_junction');
  h.player.pos.x = T95.busRoutePos.x + 100; h.player.pos.z = T95.busRoutePos.z;
  tick(h.inst, h.state, 0.3);
  const bus = h.state.entityList.find((e) => e.data.benny);
  assert.ok(bus, 'Benny’s bus on the route');
  tick(h.inst, h.state, 0.3);
  const box = h.state.entityList.find((e) => e.data.pl95RoofBox);
  assert.ok(box, 'strapped box on the roof');
  // Slow and latched: nothing.
  latch(h.state, box.id);
  h.player.vel.x = 10;
  tick(h.inst, h.state, 0.5);
  assert.equal(h.bus.find(PL95_HAT_EVENT).length, 0, 'too slow to pop the straps');
  // At speed: the hat.
  h.player.vel.x = 60;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL95_HAT_EVENT).length, 1);
  assert.equal(h.state.player.cosmetics.busHat, true, 'the hat is yours');
  assert.equal(h.state.player.wearingHat, true);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === "Box pops open: it's a hat. Your ship wears it now."));
  h.inst.destroy();
});

test('PL-95: a rated release off the roof box pops it open (live sourceId receipt)', () => {
  const h = boot(pl95LostProperty, 'sector_tethys_junction');
  h.player.pos.x = T95.busRoutePos.x + 100; h.player.pos.z = T95.busRoutePos.z;
  tick(h.inst, h.state, 0.3);
  tick(h.inst, h.state, 0.3);
  const box = h.state.entityList.find((e) => e.data.pl95RoofBox);
  assert.ok(box, 'strapped box on the roof');
  h.bus.emit('tether:releaseRated', { targetId: box.id, sourceId: h.state.playerId });
  assert.equal(h.bus.find(PL95_HAT_EVENT).length, 1);
  assert.equal(h.state.player.wearingHat, true);
  h.inst.destroy();
});

test('PL-95: an absent bus search sleeps until a ship joins the indexed world', (t) => {
  const h = boot(pl95LostProperty, 'sector_triton_wake');
  t.after(() => h.inst.destroy());
  let shipReads = 0;
  let rockReads = 0;
  const traffic = h.helpers.spawnEntity({ type: 'ship' });
  const rock = h.helpers.spawnEntity({ type: 'asteroid' });
  Object.defineProperty(traffic, 'data', { get() { shipReads++; return {}; } });
  Object.defineProperty(rock, 'data', { get() { rockReads++; return {}; } });
  const coreOwner = Object.create(core);
  const helpers = {};
  coreOwner.init({ state: h.state, bus: h.bus, helpers });
  t.after(() => coreOwner.destroy?.());
  helpers.spawnEntity({ id: 120, type: 'projectile', collides: false });
  shipReads = 0;
  rockReads = 0;

  tick(h.inst, h.state, 0.2);
  assert.equal(shipReads, 1, 'a stable ship lane proves absence once');
  assert.equal(rockReads, 0, 'the bus search never visits indexed non-ships');

  const bus = helpers.spawnEntity({ id: 121, type: 'ship', collides: false, pos: { x: 500, z: 610 }, vel: { x: 50, z: 0 },
    data: { pl18BennyBus: true } });
  h.inst.update(1 / 60, h.state);

  const box = h.state.entities.get(h.inst._boxId);
  assert.equal(h.inst._busId, bus.id);
  assert.deepEqual(box?.pos, { x: 500, z: 602 }, 'the box appears on the authored roof on that tick');
  assert.deepEqual(box?.vel, { x: 50, z: 0 });

  const unrelated = { ...bus, pos: { x: 800, z: 900 }, data: {} };
  h.state.entities.set(bus.id, unrelated);
  h.inst.update(1 / 60, h.state);
  assert.equal(h.inst._busId, null, 'a recycled ID does not make another ship the bus');
  assert.deepEqual(box?.pos, { x: 500, z: 602 });
});

test('PL-95: an unusable ship index still discovers a bus on the same tick', (t) => {
  const h = boot(pl95LostProperty, 'sector_triton_wake');
  t.after(() => h.inst.destroy());
  h.state.entityIndex = { __spacefaceEntityIndexV1: true, ready: false, ships: [], laneVersions: { shipLike: 1 } };
  h.inst.update(1 / 60, h.state);
  const bus = h.helpers.spawnEntity({ type: 'ship', vel: { x: 50, z: 0 }, data: { transitBus: true } });
  h.inst.update(1 / 60, h.state);
  assert.equal(h.inst._busId, bus.id);
  assert.equal(h.state.entities.get(h.inst._boxId)?.data.pl95RoofBox, true);
});

test('PL-96: quiet drift in the window and something enormous passes beneath', () => {
  const h = boot(pl96SomethingBig, 'sector_triton_wake');
  h.state.world.pl96ForceWindow = true;
  h.player.vel.x = 5; // quiet drift
  tick(h.inst, h.state, 0.2);
  const leviathan = h.state.entityList.find((e) => e.data.pl96Leviathan);
  assert.ok(leviathan, 'the shadow glides beneath Triton');
  assert.equal(leviathan.data.scanLabel, 'UNKNOWN MASS');
  assert.equal(leviathan.radius, 160, 'enormous');
  // It drifts toward the quiet player and passes close.
  for (let i = 0; i < 90 * 60; i++) {
    h.state.simTime += 1 / 60;
    h.inst.update(1 / 60, h.state);
    if (h.bus.find(PL96_CLOSE_EVENT).length) break;
  }
  assert.equal(h.bus.find(PL96_CLOSE_EVENT).length, 1, 'passed close beneath the keel');
  assert.ok(h.bus.find('audio:sfx').some((e) => e.payload.name === 'deep_hum'));
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Something enormous glides right beneath your keel.'));
  h.inst.destroy();
});

test('PL-97: story cargo reads exactly 12.4 over and Tobias says nothing', () => {
  const h = boot(pl97HonestScale, 'sector_nereid_shoal');
  const cargo = h.helpers.spawnEntity({ type: 'prop', mass: 40, pos: { x: T97.scalePos.x + 30, z: T97.scalePos.z }, data: { storyCargo: true } });
  h.player.pos.x = T97.scalePos.x + 200; h.player.pos.z = T97.scalePos.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL97_READ_EVENT).length, 1);
  const reading = h.bus.find(PL97_READ_EVENT)[0].payload;
  assert.equal(reading.over, 12.4, 'exactly 12.4 over');
  assert.equal(reading.measuredMass, 40 + 12.4);
  assert.equal(cargo.data.measuredMass, 52.4);
  assert.equal(h.state.world.pl97TobiasSilentCheck, true);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'The Scale reads 12.4 over. Fair Tobias checks it twice and says nothing.'));
  h.inst.destroy();

  // Ordinary cargo reads true — nothing.
  const h2 = boot(pl97HonestScale, 'sector_nereid_shoal');
  h2.helpers.spawnEntity({ type: 'prop', mass: 40, pos: { x: T97.scalePos.x + 30, z: T97.scalePos.z } });
  h2.player.pos.x = T97.scalePos.x + 200; h2.player.pos.z = T97.scalePos.z;
  tick(h2.inst, h2.state, 0.5);
  assert.equal(h2.bus.find(PL97_READ_EVENT).length, 0, 'honest cargo, honest scale');
  h2.inst.destroy();

  // Live cargo hold object ({ slots, items }) carrying persistent story cargo triggers while hovering over the Scale.
  const h3 = boot(pl97HonestScale, 'sector_nereid_shoal');
  h3.state.player.cargo = { slots: [{ commodityId: 'cmdty_ore_iron', qty: 5 }], slotCount: 4, items: { cmdty_ore_iron: 5 } };
  h3.player.pos.x = T97.scalePos.x + 20; h3.player.pos.z = T97.scalePos.z;
  tick(h3.inst, h3.state, 0.2);
  assert.equal(h3.bus.find(PL97_READ_EVENT).length, 0, 'ordinary hold cargo reads true');
  h3.state.story = { persistentCargo: ['cmdty_unclassified_composite'] };
  h3.state.player.cargo.items.cmdty_unclassified_composite = 1;
  tick(h3.inst, h3.state, 0.2);
  assert.equal(h3.bus.find(PL97_READ_EVENT).length, 1, 'live object hold carrying persistent story cargo reads 12.4 over');
  h3.inst.destroy();

  // Physical persistent story payload on the Scale (flags.persistent + commodityId).
  const h4 = boot(pl97HonestScale, 'sector_nereid_shoal');
  h4.helpers.spawnEntity({
    type: 'payload', mass: 10, pos: { x: T97.scalePos.x + 15, z: T97.scalePos.z },
    flags: { persistent: true }, data: { commodityId: 'cmdty_47a_assay_sample' },
  });
  h4.player.pos.x = T97.scalePos.x + 300; h4.player.pos.z = T97.scalePos.z;
  tick(h4.inst, h4.state, 0.2);
  assert.equal(h4.bus.find(PL97_READ_EVENT).length, 1, 'physical persistent story payload reads 12.4 over');
  h4.inst.destroy();
});

test('PL-98: the Haumea mirror rock unlocks the reflection paint', () => {
  const h = boot(pl98MirrorRock, 'sector_haumea_rift');
  h.player.pos.x = T98.anchor.x + 300; h.player.pos.z = T98.anchor.z;
  tick(h.inst, h.state, 0.2);
  assert.ok(h.state.entityList.find((e) => e.data.pl98MirrorRock), 'mirror rock gleams');
  // At range: nothing yet.
  tick(h.inst, h.state, 1);
  assert.equal(h.bus.find(PL98_UNLOCK_EVENT).length, 0);
  // Close in.
  h.player.pos.x = T98.anchor.x + 60; h.player.pos.z = T98.anchor.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL98_UNLOCK_EVENT).length, 1);
  assert.ok(h.state.player.unlockedPaints.includes('haumea_mirror'));
  assert.equal(h.state.world.pl98MirrorSeen, true);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Your reflection in the Haumea rock wears different paint — unlocked.'));
  h.inst.destroy();
});

test('PL-99: Back in 5 all game, Gone fishing after an ending — and 47-A safe', () => {
  // 47-A guard: far from the berth nothing spawns.
  const h0 = boot(pl99BackInFive, 'sector_helios_prime');
  h0.player.pos.x = 0; h0.player.pos.z = 0;
  tick(h0.inst, h0.state, 12.5);
  assert.equal(h0.state.entityList.filter((e) => e.data.pl99Sign).length, 0, 'no sign anywhere near the 47-A corridor');
  h0.inst.destroy();

  const h = boot(pl99BackInFive, 'sector_helios_prime');
  h.player.pos.x = T99.anchor.x + 80; h.player.pos.z = T99.anchor.z;
  tick(h.inst, h.state, 0.2);
  const sign = h.state.entityList.find((e) => e.data.pl99Sign);
  assert.ok(sign, 'the berth window');
  assert.equal(sign.data.scanLabel, 'Back in 5');
  assert.equal(h.bus.find(PL99_SEEN_EVENT).length, 1);
  assert.equal(h.bus.find(PL99_FISHING_EVENT).length, 0, 'still just back in 5');
  h.inst.destroy();

  // After an ending.
  const h2 = boot(pl99BackInFive, 'sector_helios_prime');
  h2.state.world.endingCompleted = true;
  h2.player.pos.x = T99.anchor.x + 80; h2.player.pos.z = T99.anchor.z;
  tick(h2.inst, h2.state, 0.3);
  const sign2 = h2.state.entityList.find((e) => e.data.pl99Sign);
  assert.equal(sign2.data.scanLabel, 'Gone fishing');
  assert.equal(h2.bus.find(PL99_FISHING_EVENT).length, 1);
  assert.ok(h2.bus.find('toast').some((e) => e.payload.text === 'The berth sign no longer says Back in 5. It reads: Gone fishing.'));
  h2.inst.destroy();
});

test('PL-100: seedling 100 towed home takes root on your rock', () => {
  const h = boot(pl100TheSeedling, 'sector_charon_expanse');
  h.player.pos.x = T100.anchor.x + 100; h.player.pos.z = T100.anchor.z;
  tick(h.inst, h.state, 0.2);
  const pod = h.state.entityList.find((e) => e.data.pl100Seedling);
  assert.ok(pod, 'the stencilled pod');
  assert.equal(pod.data.scanLabel, '100');
  // Never leaves Charon: nothing plants.
  tick(h.inst, h.state, 1);
  assert.equal(h.bus.find(PL100_PLANTED_EVENT).length, 0);
  // Haul it across the line and home to the yard.
  h.state.world.currentSectorId = 'sector_eunomia_gulf';
  pod.pos.x = h.player.pos.x + 60; pod.pos.z = h.player.pos.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL100_PLANTED_EVENT).length, 0, 'crossed but not home yet');
  const claim = { id: 'claim_1', sectorId: 'sector_vesta', x: h.player.pos.x + 100, z: h.player.pos.z };
  h.state.claims = { bodies: [claim] };
  pod.pos.x = h.player.pos.x + 120; pod.pos.z = h.player.pos.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL100_PLANTED_EVENT).length, 0, 'a rock claimed in another sector is not here');
  claim.sectorId = 'sector_eunomia_gulf';
  // Another body on the pod's recycled id is left alone.
  h.state.entities.set(pod.id, { id: pod.id, type: 'ship', alive: true, pos: { ...pod.pos }, data: {} });
  tick(h.inst, h.state, 0.2);
  assert.equal(h.state.entities.get(pod.id).alive, true);
  assert.equal(h.bus.find(PL100_PLANTED_EVENT).length, 0);
  h.state.entities.set(pod.id, pod);
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL100_PLANTED_EVENT).length, 1, 'takes root');
  assert.equal(h.state.world.pl100SeedlingPlanted, true);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Seedling 100 takes root on your rock. Harmless, and yours.'));
  h.inst.destroy();
});

// ─── indexed station and challenge lookups (SIM-29b producer/consumer check) ───
test('station challenges anchor to the live station by key, follow a new life and keep array-only fixtures', () => {
  const anchors = [
    [pl106PartsSled, PARTS_SLED_TUNING.anchorStationId],
    [pl107EmptySlot, EMPTY_SLOT_TUNING.anchorStationId],
    [pl128TheSurge, SURGE_TUNING.anchorStationId],
    [pl130TheStamp, THE_STAMP_TUNING.anchorStationId],
    [pl171Rattle, RATTLE_IN_B_TUNING.stationId],
    [pl172ShadeMarket, SHADE_MARKET_TUNING.stationId],
    [pl178SlingshotHour, SLINGSHOT_TUNING.anchorStationId],
    [pl180ChalkThief, CHALK_THIEF_TUNING.anchorStationId],
    [pl181HotCargo, HOT_CARGO_TUNING.anchorStationId],
    [pl182FlagTruce, FLAG_TRUCE_TUNING.sideStationIds[0]],
    [pl183TheWeather, WEATHER_TUNING.anchorStationId],
    [pl199TheJug, THE_JUG_TUNING.anchorStationId],
    [pl214PyrrhaBox, PYRRHA_BOX_TUNING.stationId],
    [pl235CleanWeld, CLEAN_WELD_TUNING.stationId],
    [pl247TheScandal, SCANDAL_TUNING.stationId],
  ];
  const stationOf = (plant, state) => (plant._station ? plant._station(state) : plant._scarCenter(state));
  for (const [plant, stationId] of anchors) {
    const player = { id: 1, alive: true, type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: {} };
    const dead = { id: 'st_dead', alive: false, type: 'station', pos: { x: 1, z: 1 }, data: { stationId } };
    const gate = { id: 'st_gate', alive: true, type: 'station', pos: { x: 2, z: 2 }, data: { stationId, isGate: true } };
    const worm = { id: 'st_worm', alive: true, type: 'station', pos: { x: 3, z: 3 }, data: { stationId, isWormhole: true } };
    const live = { id: 'st_live', alive: true, type: 'station', pos: { x: 40, z: 50 }, data: { stationId } };
    const state = {
      mode: 'flight', playerId: 1, world: { currentSectorId: 'sector_test' },
      entities: new Map([[1, player], [dead.id, dead], [gate.id, gate], [worm.id, worm], [live.id, live]]),
    };
    const got = stationOf(plant, state);
    assert.ok(got === live || got === live.pos, `${plant.name} anchors the live station by key`);

    // Replace a station with its new life: the dead row stops answering and the fresh row wins.
    live.alive = false;
    const next = { ...live, id: 'st_next', alive: true, pos: { x: 80, z: 90 } };
    state.entities.set(next.id, next);
    const gotNext = stationOf(plant, state);
    assert.ok(gotNext === next || gotNext === next.pos, `${plant.name} follows the station's new life`);

    const blocked = {
      mode: 'flight', playerId: 1, entities: new Map([[1, player], [dead.id, dead], [gate.id, gate], [worm.id, worm]]),
    };
    assert.equal(stationOf(plant, blocked), null, `${plant.name} excludes gates, wormholes and dead rows`);

    // Array-only legacy fixtures keep working.
    const rows = [dead, gate, worm, next];
    rows.get = (id) => (id === 1 ? player : undefined);
    const gotArray = stationOf(plant, { mode: 'flight', playerId: 1, entities: rows });
    assert.ok(gotArray === next || gotArray === next.pos,
      `${plant.name} keeps array-only fixtures working`);
  }
});

test('Pyrrha reads the first tow in insertion order and moves her bench to the replacement port', t => {
  const { sim, state } = checkpointFlight(t, [pl214PyrrhaBox]);
  state.world.currentSectorId = PYRRHA_BOX_TUNING.sectorId;
  const plant = sim.registry.get(pl214PyrrhaBox.name);
  const port = x => sim.spawn({
    type: 'station', pos: { x, z: 0 }, mass: 1000, radius: 10,
    data: { stationId: PYRRHA_BOX_TUNING.stationId },
  });
  const original = port(0);
  const bench = padPosition(original.pos);
  const first = sim.spawn({ type: 'mine', id: 91, pos: bench, data: { masslineTetherable: true } });
  const second = sim.spawn({ type: 'payload', id: 50, pos: bench });
  assert.ok(first.id > second.id);
  const readings = [];
  sim.bus.on(PL_214_READ_EVENT, event => readings.push(event.boxId));
  plant.update(1, state);
  assert.deepEqual(readings, [first.id]);
  original.alive = false;
  const next = port(1500);
  plant.update(1, state);
  const posts = state.entityList.filter(e => e.alive && e.data?.pl214BenchPost);
  assert.equal(posts.length, 1);
  const at = padPosition(next.pos);
  assert.equal(posts[0].pos.x, at.x);
  assert.equal(posts[0].pos.z, at.z);
});

test('PL-80: Continue keeps the displaced Scale hull and pays only once', t => {
  const { sim, state, save } = checkpointFlight(t, [pl80ScaleCheater]);
  state.world.currentSectorId = 'sector_nereid_shoal';
  const plant = sim.registry.get(pl80ScaleCheater.name);
  const pad = PL80_TUNING.scalePos;
  const rewards = [], cleared = [];
  sim.bus.on('economy:grantCredits', event => rewards.push(event.amount));
  sim.bus.on(PL80_CLEARED_EVENT, event => cleared.push(event.cheaterId));
  Object.assign(state.entities.get(state.playerId).pos, { x: pad.x + 100, z: pad.z });
  const findOne = tag => {
    const rows = state.entityList.filter(e => e.alive && e.data?.[tag]);
    assert.equal(rows.length, 1, tag);
    return rows[0];
  };
  const reload = () => {
    save._restore(JSON.parse(JSON.stringify(save.serializeData())), 'scale');
    plant.update(0.2, state);
    return findOne('pl80Cheater');
  };

  const beforeChallenge = JSON.parse(JSON.stringify(save.serializeData()));
  plant.update(0.2, state);
  const hull = findOne('pl80Cheater');
  sim.bus.emit('physics:impact', { aId: state.playerId, bId: hull.id, preSolveClosingSpeed: 16 });
  hull.pos.x = pad.x + 120;
  const restored = reload();
  assert.equal(restored.pos.x, pad.x + 120);
  assert.deepEqual(cleared, [restored.id]);
  assert.equal(findOne('pl80Scale').data.readingTipped, false);
  assert.equal(reload().pos.x, pad.x + 120);
  assert.equal(findOne('pl80Scale').data.readingTipped, false);
  assert.equal(cleared.length, 1);
  assert.deepEqual(rewards, [PL80_TUNING.rewardCr]);

  save._restore(beforeChallenge, 'pre-challenge');
  plant.update(0.2, state);
  assert.equal(findOne('pl80Scale').data.readingTipped, true, 'an older save can still start the challenge');
  assert.equal(findOne('pl80Cheater').pos.x, pad.x + 20);
});
