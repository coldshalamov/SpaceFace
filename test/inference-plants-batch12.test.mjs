// Batch 12 plants: PL-36..50 chance lane encounters — deterministic bus-seam tests.
import test from 'node:test';
import assert from 'node:assert/strict';

import { stampPlayerThrow } from '../src/systems/collisionConsequences.js';
import { pl36EscapePod, PL36_RESCUED_EVENT, PL36_TAKEN_EVENT, PL36_LOST_EVENT, PL36_TUNING as T36 } from '../src/systems/plants/pl36EscapePod.js';
import { pl37SlippingLoad, PL37_HAILED_EVENT, PL37_HELPED_EVENT, PL37_TUNING as T37 } from '../src/systems/plants/pl37SlippingLoad.js';
import { pl38TugOfWar, PL38_ROPE_CUT_EVENT, PL38_THIRD_ROPE_EVENT, PL38_TUNING as T38 } from '../src/systems/plants/pl38TugOfWar.js';
import { pl39HoldThis, PL39_TOSSED_EVENT, PL39_KEPT_EVENT, PL39_HANDED_EVENT, PL39_THROWN_BACK_EVENT, PL39_TUNING as T39 } from '../src/systems/plants/pl39HoldThis.js';
import { pl40TailInRock, PL40_FREED_EVENT, PL40_TUNING as T40 } from '../src/systems/plants/pl40TailInRock.js';
import { pl41GateRacer, PL41_CHALLENGED_EVENT, PL41_PLAYER_WON_EVENT, PL41_SLUNG_EVENT, PL41_TUNING as T41 } from '../src/systems/plants/pl41GateRacer.js';
import { pl42TolliverTow, PL42_TOLLIVER_EVENT, PL42_PILOT_EVENT, PL42_TUNING as T42 } from '../src/systems/plants/pl42TolliverTow.js';
import { pl43JunoHeavyLoad, PL43_SPLIT_EVENT, PL43_SOLO_EVENT, PL43_TUNING as T43 } from '../src/systems/plants/pl43JunoHeavyLoad.js';
import { pl44HeavyTrapPod, PL44_REVERSED_EVENT, PL44_SPRUNG_EVENT, PL44_TUNING as T44 } from '../src/systems/plants/pl44HeavyTrapPod.js';
import { pl45LooseWasps, PL45_SPILL_EVENT, PL45_CLEARED_EVENT, PL45_TUNING as T45 } from '../src/systems/plants/pl45LooseWasps.js';
import { pl46WreckArgument, PL46_ARGUING_EVENT, PL46_SALVOR_EVENT, PL46_TOWED_EVENT } from '../src/systems/plants/pl46WreckArgument.js';
import { pl47HotContainer, PL47_DISTURBED_EVENT, PL47_TUNING as T47 } from '../src/systems/plants/pl47HotContainer.js';
import { pl48RockShower, PL48_SHELTERED_EVENT, PL48_SENT_BACK_EVENT, PL48_TUNING as T48 } from '../src/systems/plants/pl48RockShower.js';
import { pl49WeddingConvoy, PL49_UNDER_EVENT, PL49_BROKEN_EVENT, PL49_TUNING as T49 } from '../src/systems/plants/pl49WeddingConvoy.js';
import { pl50LostDrone, PL50_FOLLOWING_EVENT, PL50_HOME_EVENT, PL50_TUNING as T50 } from '../src/systems/plants/pl50LostDrone.js';
import { plantsRuntime } from '../src/systems/plants/plantsRuntime.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { stampOccupantGeneration } from '../src/core/entity.js';
import { sectorMembershipAtGlobal } from '../src/data/sectorCoordinates.js';
import { plantLogBus as makeBus } from './helpers/eventBuses.mjs';
import { carryBodies, pullRopes } from './helpers/plantPhysics.mjs';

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
      stampOccupantGeneration(state, e);
      state.entities.set(e.id, e);
      state.entityList.push(e);
      return e;
    },
  };
  const inst = Object.assign(Object.create(Object.getPrototypeOf(plant)), plant);
  inst.init({ state, bus, helpers, registry: { get: () => null } });
  const player = helpers.spawnEntity({ id: 1, type: 'ship', team: 1, mass: 60, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } });
  player.hull = 100;
  player.hullMax = 100;
  state.entities.set(1, player);
  return { state, bus, helpers, inst, player };
}

function tick(inst, state, seconds) {
  const steps = Math.ceil(seconds * 60);
  for (let i = 0; i < steps; i++) {
    state.simTime += 1 / 60; carryBodies(state, 1 / 60);
    inst.update(1 / 60, state);
  }
}

function latch(state, targetId) {
  state.combat.attachments.byId.att1 = { targetId, ownerId: state.playerId };
}

test('each chance encounter has one owner in the game', () => {
  for (const plant of [pl36EscapePod, pl37SlippingLoad, pl38TugOfWar, pl39HoldThis, pl40TailInRock,
    pl41GateRacer, pl42TolliverTow, pl43JunoHeavyLoad, pl44HeavyTrapPod, pl45LooseWasps,
    pl46WreckArgument, pl47HotContainer, pl48RockShower, pl49WeddingConvoy, pl50LostDrone]) {
    const owners = plantsRuntime.children.filter(p => p.name === plant.name);
    assert.ok(owners.length === 1 && owners[0] === plant, plant.name);
  }
});

test('each lane spawns its actors once, starting exactly at the approach radius', () => {
  for (const [plant, site, count] of [
    [pl36EscapePod, T36, 2], [pl37SlippingLoad, T37, 2], [pl38TugOfWar, T38, 3],
    [pl39HoldThis, T39, 2], [pl40TailInRock, T40, 2], [pl42TolliverTow, T42, 2],
    [pl41GateRacer, T41, 1], [pl43JunoHeavyLoad, T43, 2], [pl44HeavyTrapPod, T44, 3],
    [pl45LooseWasps, T45, 8], [pl47HotContainer, T47, 3], [pl48RockShower, T48, 6],
    [pl49WeddingConvoy, T49, 3],
    [pl50LostDrone, T50, 1],
  ]) {
    const { inst, player, state } = boot(plant, site.sectorId);
    player.pos.z = site.anchor.z;
    player.pos.x = site.anchor.x + site.activationRadiusWu + 1;
    tick(inst, state, 1 / 60);
    assert.equal(state.entityList.length, 1, plant.name);
    player.pos.x--;
    tick(inst, state, 1 / 60);
    assert.equal(state.entityList.length, count + 1, plant.name);
    tick(inst, state, 1 / 60);
    assert.equal(state.entityList.length, count + 1, plant.name);
    inst.destroy();
  }
});

// ─── PL-36 ───
test('PL-36: rescue, thing, both — and untouched it is lost', () => {
  const h = boot(pl36EscapePod, 'sector_vesta_forge');
  h.player.pos.x = T36.anchor.x + 100; h.player.pos.z = T36.anchor.z;
  tick(h.inst, h.state, 0.2);
  const pod = h.state.entityList.find((e) => e.data.pl36Pod);
  const thing = h.state.entityList.find((e) => e.data.pl36Thing);
  assert.ok(pod && thing, 'pod and case');
  assert.equal(pod.data.tetherable, true);
  // Take the case.
  h.player.pos.x = thing.pos.x; h.player.pos.z = thing.pos.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL36_TAKEN_EVENT).length, 1);
  assert.ok(h.bus.find('economy:grantCredits').some((e) => e.payload.amount === 650));
  // Tow the pod clear while latched.
  latch(h.state, pod.id);
  pod.pos.x = T36.hazardPos.x - 260; pod.pos.z = T36.hazardPos.z;
  h.player.pos.x = pod.pos.x + 40; h.player.pos.z = pod.pos.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL36_RESCUED_EVENT).length, 1, 'rescued independently of the case');
  assert.ok(h.bus.find('economy:grantCredits').some((e) => e.payload.amount === 900), 'both pay');
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Pod clear — pilot flashes thanks.'));
  assert.equal(h.bus.find(PL36_LOST_EVENT).length, 0);
  h.inst.destroy();

  // Untouched: drifts into the hazard.
  const h2 = boot(pl36EscapePod, 'sector_vesta_forge');
  h2.player.pos.x = T36.anchor.x + 100; h2.player.pos.z = T36.anchor.z;
  tick(h2.inst, h2.state, 0.2);
  h2.player.pos.x += 2000; h2.player.pos.z += 2000; // leave it
  tick(h2.inst, h2.state, 20);
  assert.equal(h2.bus.find(PL36_LOST_EVENT).length, 1, 'lost to the hazard');
  h2.inst.destroy();
});

// ─── PL-37 ───
test('PL-37: the hail, then hold the load through the turn for the tip', () => {
  const h = boot(pl37SlippingLoad, 'sector_tethys_junction');
  h.player.pos.x = T37.anchor.x + 100; h.player.pos.z = T37.anchor.z;
  tick(h.inst, h.state, 0.2);
  const load = h.state.entityList.find((e) => e.data.pl37Load);
  assert.ok(load, 'the slipping load');
  assert.equal(h.bus.find(PL37_HAILED_EVENT).length, 1);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Hold the back end, would you?'));
  // Shadow it within 120 for 5+ seconds.
  for (let i = 0; i < 5.5 * 60; i++) {
    h.state.simTime += 1 / 60; carryBodies(h.state, 1 / 60);
    h.player.pos.x = load.pos.x + 40;
    h.player.pos.z = load.pos.z;
    h.inst.update(1 / 60, h.state);
  }
  assert.equal(h.bus.find(PL37_HELPED_EVENT).length, 1);
  assert.ok(h.bus.find('economy:grantCredits').some((e) => e.payload.amount === 750));
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Load held through the turn. Hauler tips what fell off.'));
  h.inst.destroy();
});

// ─── PL-38 ───
test('PL-38: cut the rope free; or third rope hauled 200 WU pays custody', () => {
  const h = boot(pl38TugOfWar, 'sector_io_reach');
  h.player.pos.x = T38.anchor.x + 100; h.player.pos.z = T38.anchor.z;
  tick(h.inst, h.state, 0.2);
  const crate = h.state.entityList.find((e) => e.data.pl38Crate);
  assert.ok(crate, 'the contested crate');
  assert.equal(h.state.entityList.filter((e) => e.data.pl38Pirate).length, 2);
  assert.equal(h.state.entityList.filter((e) => e.data.pl38Pirate)[0].team, 2);
  // Unrelated tether cuts/breaks elsewhere in the sector must not snap the pirates' rope.
  h.bus.emit('tether:cut', { targetId: 9999, ownerId: 1 });
  h.bus.emit('tether:broken', { targetId: 9999, ownerId: 8888, actorId: 8888 });
  assert.equal(h.bus.find(PL38_ROPE_CUT_EVENT).length, 0, 'unrelated tether cuts ignored');
  h.bus.emit('tether:cut', { targetId: crate.id, ownerId: 1 });
  assert.equal(h.bus.find(PL38_ROPE_CUT_EVENT).length, 1);
  h.inst.destroy();

  const h2 = boot(pl38TugOfWar, 'sector_io_reach');
  h2.player.pos.x = T38.anchor.x + 100; h2.player.pos.z = T38.anchor.z;
  tick(h2.inst, h2.state, 0.2);
  const crate2 = h2.state.entityList.find((e) => e.data.pl38Crate);
  latch(h2.state, crate2.id);
  tick(h2.inst, h2.state, 0.2);
  assert.equal(h2.bus.find(PL38_THIRD_ROPE_EVENT).length, 1, 'third rope on');
  // Haul it 200+ WU on the Rope. The scene adds no pull of its own.
  const held = { ...crate2.vel };
  tick(h2.inst, h2.state, 1);
  assert.deepEqual(crate2.vel, held, 'the Rope alone moves the crate');
  h2.player.pos.x = crate2.pos.x + 300;
  for (let i = 0; i < 6 * 60; i++) {
    pullRopes(h2.state);
    tick(h2.inst, h2.state, 1 / 60);
  }
  assert.ok(Math.hypot(crate2.pos.x - T38.anchor.x, crate2.pos.z - T38.anchor.z) >= 200, 'hauled clear');
  assert.ok(h2.bus.find('economy:grantCredits').some((e) => e.payload.amount === 800));
  h2.inst.destroy();
});

test('PL-38: after a jump a recycled id is not the contested crate', () => {
  const h = boot(pl38TugOfWar, 'sector_io_reach');
  h.player.pos.x = T38.anchor.x + 100; h.player.pos.z = T38.anchor.z;
  tick(h.inst, h.state, 0.2);
  const crate = h.state.entityList.find((e) => e.data.pl38Crate);
  const pirate = h.state.entityList.find((e) => e.data.pl38Pirate);
  // The scene's bodies went with the sector; other bodies now hold their numbers.
  crate.data = {};
  pirate.data = {};
  crate.vel = { x: 40, z: 0 };
  latch(h.state, crate.id);
  tick(h.inst, h.state, 0.2);
  h.player.pos.x = crate.pos.x + 300;
  tick(h.inst, h.state, 3);
  h.bus.emit('tether:cut', { targetId: pirate.id, ownerId: 1 });
  assert.deepEqual(crate.vel, { x: 40, z: 0 }, 'a stranger is not dragged');
  assert.equal(h.bus.find(PL38_THIRD_ROPE_EVENT).length, 0);
  assert.equal(h.bus.find('economy:grantCredits').length, 0, 'no payout for roping a stranger');
  assert.equal(h.bus.find(PL38_ROPE_CUT_EVENT).length, 0);
  h.inst.destroy();
});

// ─── PL-39 ───
test('PL-39: the toss, then keep / hand over / return to sender', () => {
  // Return to sender.
  const h = boot(pl39HoldThis, 'sector_ceres_belt');
  h.player.pos.x = T39.anchor.x + 100; h.player.pos.z = T39.anchor.z;
  tick(h.inst, h.state, 0.2);
  tick(h.inst, h.state, 0.5);
  assert.equal(h.bus.find(PL39_TOSSED_EVENT).length, 1);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Hold this.'));
  const pod = h.state.entityList.find((e) => e.data.pl39Pod);
  const smuggler = h.state.entityList.find((e) => e.data.pl39Smuggler);
  pod.data.thrownByPlayerUntil = h.state.simTime + 4;
  pod.data.lastThrowerId = 1;
  pod.pos.x = smuggler.pos.x - 30; pod.pos.z = smuggler.pos.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL39_THROWN_BACK_EVENT).length, 1);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Returned to sender.'));
  h.inst.destroy();

  // Hand over to the patrol.
  const h2 = boot(pl39HoldThis, 'sector_ceres_belt');
  h2.player.pos.x = T39.anchor.x + 100; h2.player.pos.z = T39.anchor.z;
  tick(h2.inst, h2.state, 0.5);
  const pod2 = h2.state.entityList.find((e) => e.data.pl39Pod);
  const patrol = h2.state.entityList.find((e) => e.data.pl39Patrol);
  pod2.pos.x = patrol.pos.x + 40; pod2.pos.z = patrol.pos.z;
  tick(h2.inst, h2.state, 0.2);
  assert.equal(h2.bus.find(PL39_HANDED_EVENT).length, 1);
  assert.ok(h2.bus.find('economy:grantCredits').some((e) => e.payload.amount === 600));
  assert.ok(h2.bus.find('toast').some((e) => e.payload.text === 'Patrol logs the pod — clean slate.'));
  h2.inst.destroy();

  // Keep it: haul far from patrol.
  const h3 = boot(pl39HoldThis, 'sector_ceres_belt');
  h3.player.pos.x = T39.anchor.x + 100; h3.player.pos.z = T39.anchor.z;
  tick(h3.inst, h3.state, 0.5);
  const pod3 = h3.state.entityList.find((e) => e.data.pl39Pod);
  const patrol3 = h3.state.entityList.find((e) => e.data.pl39Patrol);
  pod3.pos.x = patrol3.pos.x + 500; pod3.pos.z = patrol3.pos.z;
  pod3.vel.x = 0; pod3.vel.z = 0;
  h3.player.pos.x = pod3.pos.x + 40; h3.player.pos.z = pod3.pos.z;
  tick(h3.inst, h3.state, 0.2);
  assert.equal(h3.bus.find(PL39_KEPT_EVENT).length, 1);
  assert.ok(h3.bus.find('economy:grantCredits').some((e) => e.payload.amount === 700));
  h3.inst.destroy();
});

// ─── PL-40 ───
test('PL-40: rated yank cracks the wedge, haul separation frees the heavy tail', () => {
  const h = boot(pl40TailInRock, 'sector_pallas_drift');
  h.player.pos.x = T40.anchor.x + 100; h.player.pos.z = T40.anchor.z;
  tick(h.inst, h.state, 0.2);
  const tail = h.state.entityList.find((e) => e.data.pl40Tail);
  const rock = h.state.entityList.find((e) => e.data.pl40Rock);
  assert.ok(tail && rock, 'tail wedged in rock');
  assert.equal(tail.mass, 140, 'heavier than expected');
  assert.equal(tail.data.wedged, true);
  // Unrelated actor's sourceId does not crack the wedge; player's live sourceId does.
  h.bus.emit('tether:releaseRated', { targetId: tail.id, sourceId: 999, playerSpeed: 60 });
  assert.equal(tail.data.wedged, true, 'non-player sourceId ignored');
  h.bus.emit('tether:releaseRated', { targetId: tail.id, sourceId: 1, playerSpeed: 60 });
  assert.equal(tail.data.wedged, false);
  // Haul separation.
  tail.pos.x = rock.pos.x + 100;
  latch(h.state, tail.id);
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL40_FREED_EVENT).length, 1);
  assert.ok(h.bus.find('economy:grantCredits').some((e) => e.payload.amount === 1100));
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === "Tail pulls free. Ship's log says it weighed twice what it should."));
  h.inst.destroy();
});

// ─── PL-41 ───
test('PL-41: race to the beacon — win, lose, or sling them in on a technicality', () => {
  const h = boot(pl41GateRacer, 'sector_dione_lane');
  h.player.pos.x = T41.anchor.x + 100; h.player.pos.z = T41.anchor.z;
  tick(h.inst, h.state, 0.2);
  const racer = h.state.entityList.find((e) => e.data.pl41Racer);
  h.player.pos.x = racer.pos.x + 40; h.player.pos.z = racer.pos.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL41_CHALLENGED_EVENT).length, 1);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'First to the next beacon. Ropes allowed.'));
  // Player crosses first.
  const beaconX = T41.anchor.x + T41.legLengthWu;
  h.player.pos.x = beaconX; h.player.pos.z = T41.anchor.z;
  tick(h.inst, h.state, 0.1);
  assert.equal(h.bus.find(PL41_PLAYER_WON_EVENT).length, 1);
  assert.ok(h.bus.find('economy:grantCredits').some((e) => e.payload.amount === 600));
  h.inst.destroy();

  // Slung into the beacon on the Line.
  const h2 = boot(pl41GateRacer, 'sector_dione_lane');
  h2.player.pos.x = T41.anchor.x + 100; h2.player.pos.z = T41.anchor.z;
  tick(h2.inst, h2.state, 0.2);
  const racer2 = h2.state.entityList.find((e) => e.data.pl41Racer);
  h2.player.pos.x = racer2.pos.x + 40; h2.player.pos.z = racer2.pos.z;
  tick(h2.inst, h2.state, 0.2);
  racer2.data.thrownByPlayerUntil = h2.state.simTime + 4;
  racer2.data.lastThrowerId = 1;
  racer2.pos.x = beaconX - 40; racer2.pos.z = T41.anchor.z;
  racer2.vel.x = 30;
  tick(h2.inst, h2.state, 0.2);
  assert.equal(h2.bus.find(PL41_SLUNG_EVENT).length, 1);
  assert.ok(h2.bus.find('toast').some((e) => e.payload.text === 'Technically they hit the beacon first.'));
  h2.inst.destroy();

  // Roped and let go: the racer coasts while the throw lasts, then flies on.
  const h3 = boot(pl41GateRacer, 'sector_dione_lane');
  h3.player.pos.x = T41.anchor.x + 100; h3.player.pos.z = T41.anchor.z;
  tick(h3.inst, h3.state, 0.4);
  const racer3 = h3.state.entityList.find((e) => e.data.pl41Racer);
  stampPlayerThrow(h3.state, racer3);
  racer3.vel.x = 0;
  tick(h3.inst, h3.state, 1);
  assert.equal(racer3.vel.x, 0, 'the throw has it');
  tick(h3.inst, h3.state, 4);
  assert.ok(racer3.vel.x > 0, 'back in the race');
  h3.inst.destroy();
});

// ─── PL-42 ───
test('PL-42: complaining pilot; help the pilot free or push for Tolliver', () => {
  const h = boot(pl42TolliverTow, 'sector_charon_expanse');
  h.player.pos.x = T42.anchor.x + 100; h.player.pos.z = T42.anchor.z;
  tick(h.inst, h.state, 0.2);
  assert.ok(h.state.entityList.find((e) => e.data.pl42Tolliver), 'Tolliver');
  const towed = h.state.entityList.find((e) => e.data.pl42TowedShip);
  assert.ok(towed, 'towed ship');
  // Unrelated tether cuts/breaks elsewhere in Charon must not part Tolliver's tow line.
  h.bus.emit('tether:cut', { targetId: 9999, ownerId: 1 });
  h.bus.emit('tether:broken', { targetId: 9999, ownerId: 8888, actorId: 8888 });
  assert.equal(towed.data.towLineIntact, true, 'unrelated tether cuts leave tow intact');
  h.bus.emit('tether:cut', { targetId: towed.id });
  assert.equal(towed.data.towLineIntact, false, 'cutting the towed ship line parts the tow');
  tick(h.inst, h.state, 4);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Still in the seat here, Tolliver!'), 'pilot complains on open radio');
  // Pull the pilot free laterally.
  towed.pos.z += 200;
  h.player.pos.x = towed.pos.x + 40; h.player.pos.z = towed.pos.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL42_PILOT_EVENT).length, 1);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === "Pilot breaks free: 'Owe you one!'"));
  h.inst.destroy();

  // Push dockward for Tolliver.
  const h2 = boot(pl42TolliverTow, 'sector_charon_expanse');
  h2.player.pos.x = T42.anchor.x + 100; h2.player.pos.z = T42.anchor.z;
  tick(h2.inst, h2.state, 0.2);
  const towed2 = h2.state.entityList.find((e) => e.data.pl42TowedShip);
  towed2.pos.x += 220;
  h2.player.pos.x = towed2.pos.x + 40; h2.player.pos.z = towed2.pos.z;
  tick(h2.inst, h2.state, 0.2);
  assert.equal(h2.bus.find(PL42_TOLLIVER_EVENT).length, 1);
  h2.inst.destroy();
});

// ─── PL-43 ───
test('PL-43: haul with Juno — split pays AND sets world.junoJobTogether for PL-20; walk away and she tells the dock', () => {
  const h = boot(pl43JunoHeavyLoad, 'sector_ceres_belt');
  h.player.pos.x = T43.anchor.x + 100; h.player.pos.z = T43.anchor.z;
  tick(h.inst, h.state, 0.2);
  const load = h.state.entityList.find((e) => e.data.pl43Load);
  const juno = h.state.entityList.find((e) => e.data.pl43Juno);
  assert.ok(load && juno, 'Juno and the overloaded haul');
  assert.equal(load.mass, 260);
  latch(h.state, load.id);
  tick(h.inst, h.state, 0.2);
  // Haul 220+ WU with her.
  load.pos.x += 240;
  h.player.pos.x = load.pos.x + 40; h.player.pos.z = load.pos.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL43_SPLIT_EVENT).length, 1);
  assert.equal(h.state.world.junoJobTogether, true, 'PL-20 synergy stamp');
  assert.ok(h.bus.find('economy:grantCredits').some((e) => e.payload.amount === 1000));
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Juno splits the haul with you.'));
  h.inst.destroy();

  // See her, then leave.
  const h2 = boot(pl43JunoHeavyLoad, 'sector_ceres_belt');
  h2.player.pos.x = T43.anchor.x + 100; h2.player.pos.z = T43.anchor.z;
  tick(h2.inst, h2.state, 0.5);
  const load2 = h2.state.entityList.find((e) => e.data.pl43Load);
  h2.player.pos.x = load2.pos.x + 800; h2.player.pos.z = load2.pos.z;
  tick(h2.inst, h2.state, 0.2);
  assert.equal(h2.bus.find(PL43_SOLO_EVENT).length, 1);
  assert.ok(h2.bus.find('toast').some((e) => e.payload.text === 'Juno managed it herself — and told the whole dock.'));
  assert.equal(h2.state.world.junoJobTogether, undefined, 'no stamp for walking away');
  h2.inst.destroy();
});

// ─── PL-44 ───
test('PL-44: the pod is way too heavy — throw it back and crush the ambush; walk up and it springs', () => {
  const h = boot(pl44HeavyTrapPod, 'sector_sker_haven');
  h.player.pos.x = T44.anchor.x + 100; h.player.pos.z = T44.anchor.z;
  tick(h.inst, h.state, 0.2);
  const pod = h.state.entityList.find((e) => e.data.pl44TrapPod);
  assert.ok(pod, 'the trap pod');
  assert.equal(pod.mass, 320, 'way too heavy for an escape pod');
  assert.equal(pod.data.latchNote, 'Way too heavy for an escape pod.');
  assert.equal(h.state.entityList.filter((e) => e.data.pl44Ambush).length, 2, 'two raiders lurking');
  // Reverse it.
  const raider = h.state.entityList.find((e) => e.data.pl44Ambush);
  pod.data.thrownByPlayerUntil = h.state.simTime + 4;
  pod.data.lastThrowerId = 1;
  pod.pos.x = raider.pos.x - 30; pod.pos.z = raider.pos.z;
  pod.vel.x = -40;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL44_REVERSED_EVENT).length, 1);
  assert.equal(raider.alive, false, 'crushed');
  assert.ok(h.bus.find('economy:grantCredits').some((e) => e.payload.amount === 950));
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Turned their own decoy into a wrecking ball.'));
  h.inst.destroy();

  // Rope it from out of range: it trails the hull inside the spring range without springing.
  const h3 = boot(pl44HeavyTrapPod, 'sector_sker_haven');
  h3.player.pos.x = T44.anchor.x + 100; h3.player.pos.z = T44.anchor.z;
  tick(h3.inst, h3.state, 0.2);
  const pod3 = h3.state.entityList.find((e) => e.data.pl44TrapPod);
  latch(h3.state, pod3.id);
  h3.player.pos.x = pod3.pos.x + 70; h3.player.pos.z = pod3.pos.z;
  tick(h3.inst, h3.state, 1);
  assert.equal(h3.bus.find(PL44_SPRUNG_EVENT).length, 0, 'still a decoy on a Rope, ready to be swung back');
  // Letting go stamps the pilot's throw on it, as every F release does.
  h3.state.combat.attachments.byId = {};
  stampPlayerThrow(h3.state, pod3);
  tick(h3.inst, h3.state, 0.2);
  assert.equal(h3.bus.find(PL44_SPRUNG_EVENT).length, 0, 'the throw still carries it');
  tick(h3.inst, h3.state, 4.2);
  assert.equal(h3.bus.find(PL44_SPRUNG_EVENT).length, 1, 'set down beside the hull, it springs');
  h3.inst.destroy();

  // Spring it.
  const h2 = boot(pl44HeavyTrapPod, 'sector_sker_haven');
  h2.player.pos.x = T44.anchor.x + 100; h2.player.pos.z = T44.anchor.z;
  tick(h2.inst, h2.state, 0.2);
  const pod2 = h2.state.entityList.find((e) => e.data.pl44TrapPod);
  h2.player.pos.x = pod2.pos.x + 40; h2.player.pos.z = pod2.pos.z;
  tick(h2.inst, h2.state, 0.2);
  assert.equal(h2.bus.find(PL44_SPRUNG_EVENT).length, 1);
  const raiders = h2.state.entityList.filter((e) => e.data.pl44Ambush);
  assert.ok(raiders.every((r) => r.data.ambushActive === true), 'raiders spring');
  h2.inst.destroy();
});

// ─── PL-45 ───
test('PL-45: six Wasps spill with the exact Static line; clearing all six pays', () => {
  const h = boot(pl45LooseWasps, 'sector_tethys_junction');
  h.player.pos.x = T45.anchor.x + 100; h.player.pos.z = T45.anchor.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.state.entityList.filter((e) => e.data.pl45Wasp).length, 6, 'six loose Wasps');
  assert.equal(h.state.entityList.filter((e) => e.data.pl45Wasp)[0].mass, 22, 'small hulls');
  assert.equal(h.bus.find(PL45_SPILL_EVENT).length, 1);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Somebody left the Pit door open.'));
  // Clear five: nothing.
  const wasps = h.state.entityList.filter((e) => e.data.pl45Wasp);
  for (let i = 0; i < 5; i++) wasps[i].alive = false;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL45_CLEARED_EVENT).length, 0);
  // Clear the last.
  wasps[5].alive = false;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL45_CLEARED_EVENT).length, 1);
  assert.ok(h.bus.find('economy:grantCredits').some((e) => e.payload.amount === 1200));
  h.inst.destroy();
});

// ─── PL-46 ───
test('PL-46: player wrecks draw the argument — salvor/scavenger/tow-away; Helios never dispatches', () => {
  const h = boot(pl46WreckArgument, 'sector_ceres_belt');
  h.state.simTime = 40; // past the earliest gate
  h.bus.emit('entity:killed', { id: 500, killerId: 1, pos: { x: 300, z: 300 } });
  assert.equal(h.bus.find(PL46_ARGUING_EVENT).length, 1, 'they arrive arguing');
  const salvor = h.state.entityList.find((e) => e.data.pl46Salvor);
  const scavenger = h.state.entityList.find((e) => e.data.pl46Scavenger);
  const wreck = h.state.entityList.find((e) => e.data.pl46Wreck);
  assert.ok(salvor && scavenger && wreck, 'the argument cast');
  // Push the wreck to the salvor.
  wreck.pos.x = salvor.pos.x - 40; wreck.pos.z = salvor.pos.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL46_SALVOR_EVENT).length, 1);
  assert.ok(h.bus.find('economy:grantCredits').some((e) => e.payload.amount === 450));
  h.inst.destroy();

  // Tow away from both.
  const h2 = boot(pl46WreckArgument, 'sector_ceres_belt');
  h2.state.simTime = 40;
  h2.bus.emit('entity:killed', { id: 500, killerId: 1, pos: { x: 300, z: 300 } });
  const wreck2 = h2.state.entityList.find((e) => e.data.pl46Wreck);
  wreck2.pos.x += 800;
  tick(h2.inst, h2.state, 0.2);
  assert.equal(h2.bus.find(PL46_TOWED_EVENT).length, 1);
  assert.ok(h2.bus.find('toast').some((e) => e.payload.text === 'Both of them watch your wreck disappear down the lane.'));
  h2.inst.destroy();

  // 47-A safety: Helios never dispatches; not-player kills never dispatch; cooldown binds.
  const h3 = boot(pl46WreckArgument, 'sector_helios_prime');
  h3.state.simTime = 40;
  h3.bus.emit('entity:killed', { id: 500, killerId: 1, pos: { x: 300, z: 300 } });
  assert.equal(h3.bus.find(PL46_ARGUING_EVENT).length, 0, 'silent in the 47-A sector');
  h3.inst.destroy();
  const h4 = boot(pl46WreckArgument, 'sector_ceres_belt');
  h4.state.simTime = 40;
  h4.bus.emit('entity:killed', { id: 500, killerId: 999, pos: { x: 300, z: 300 } });
  assert.equal(h4.bus.find(PL46_ARGUING_EVENT).length, 0, 'only player-made wrecks count');
  h4.bus.emit('entity:killed', { id: 500, killerId: 1, pos: { x: 300, z: 300 } });
  h4.bus.emit('entity:killed', { id: 501, killerId: 1, pos: { x: 400, z: 400 } });
  assert.equal(h4.bus.find(PL46_ARGUING_EVENT).length, 1, 'one active argument at a time');
  h4.inst.destroy();
});

// ─── PL-47 ───
test('PL-47: the convoy keeps its berth; disturb the hot one and find out why', () => {
  const lane = T47.anchor;
  const h = boot(pl47HotContainer, 'sector_vesta_forge');
  h.player.pos.x = lane.x + 100; h.player.pos.z = lane.z;
  tick(h.inst, h.state, 0.2);
  const hot = h.state.entityList.find((e) => e.data.pl47HotContainer);
  assert.ok(hot, 'the hot container');
  assert.equal(sectorMembershipAtGlobal(hot.pos), 'sector_vesta_forge', 'the convoy runs through Vesta');
  assert.equal(hot.data.heatStress, true);
  const convoy = h.state.entityList.filter((e) => e.data.pl47ConvoyShip);
  assert.equal(convoy.length, 2);
  assert.ok(convoy.every((c) => Math.abs(c.pos.z - hot.pos.z) >= 180), 'the wide berth is real');
  // Left alone: nothing.
  tick(h.inst, h.state, 3);
  assert.equal(h.bus.find(PL47_DISTURBED_EVENT).length, 0, 'passes safely untouched');
  // Bump it hard, in the live receipt shape (no closingSpeed field).
  h.player.pos.x = hot.pos.x + 30; h.player.pos.z = hot.pos.z;
  h.bus.emit('physics:impact', { aId: 1, bId: hot.id, impulse: 900, preSolveClosingSpeed: 26 });
  assert.equal(h.bus.find(PL47_DISTURBED_EVENT).length, 1);
  assert.ok(h.bus.find('presentation:vfxCue').some((e) => e.payload.id === 'thermal.mark' && e.payload.pos), 'the vent cloud');
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Now you know why the convoy kept back.'));
  const vent = lastImpulse(h.player);
  assert.ok(vent, 'the vent shoves you too');
  assert.ok(Math.abs(Math.hypot(vent.x, vent.z) - 90) < 1e-6, 'a 90 shove away from the container');
  // Once only.
  h.bus.emit('physics:impact', { aId: 1, bId: hot.id, impulse: 1400, preSolveClosingSpeed: 40 });
  assert.equal(h.bus.find(PL47_DISTURBED_EVENT).length, 1);
  h.inst.destroy();
});

test('PL-47: latching the line to the hot container disturbs it (live actorId receipt)', () => {
  const lane = T47.anchor;
  const h = boot(pl47HotContainer, 'sector_vesta_forge');
  h.player.pos.x = lane.x + 100; h.player.pos.z = lane.z;
  tick(h.inst, h.state, 0.2);
  const hot = h.state.entityList.find((e) => e.data.pl47HotContainer);
  assert.ok(hot);
  // Another hull's line: nothing.
  h.bus.emit('tether:attached', { actorId: 999, targetId: hot.id });
  assert.equal(h.bus.find(PL47_DISTURBED_EVENT).length, 0);
  // The player's line, live payload shape (actorId, never ownerId).
  h.bus.emit('tether:attached', { actorId: h.state.playerId, targetId: hot.id });
  assert.equal(h.bus.find(PL47_DISTURBED_EVENT).length, 1);
  h.inst.destroy();
});

// ─── PL-48 ───
test('PL-48: ride the lee or send the shower home', () => {
  const h = boot(pl48RockShower, 'sector_pallas_drift');
  h.player.pos.x = T48.anchor.x + 100; h.player.pos.z = T48.anchor.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.state.entityList.filter((e) => e.data.pl48ShowerRock).length, 5, 'five shower rocks');
  const hauler = h.state.entityList.find((e) => e.data.pl48Hauler);
  assert.ok(hauler, 'the hauler');
  // Ride the lee: downstream (shower moves -x, so lee is +x of hauler), shower sweeping in.
  for (let i = 0; i < 4 * 60; i++) {
    h.state.simTime += 1 / 60; carryBodies(h.state, 1 / 60);
    h.player.pos.x = hauler.pos.x + 60;
    h.player.pos.z = hauler.pos.z + 10;
    h.inst.update(1 / 60, h.state);
  }
  assert.equal(h.bus.find(PL48_SHELTERED_EVENT).length, 1, 'sheltered in the lee');
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Hauler takes the gravel while you ride its lee.'));
  h.inst.destroy();

  // Send one back upstream.
  const h2 = boot(pl48RockShower, 'sector_pallas_drift');
  h2.player.pos.x = T48.anchor.x + 100; h2.player.pos.z = T48.anchor.z;
  tick(h2.inst, h2.state, 0.2);
  const rock = h2.state.entityList.find((e) => e.data.pl48ShowerRock);
  rock.data.thrownByPlayerUntil = h2.state.simTime + 4;
  rock.data.lastThrowerId = 1;
  rock.vel.x = 60; // upstream (+x against the -x shower)
  tick(h2.inst, h2.state, 0.2);
  assert.equal(h2.bus.find(PL48_SENT_BACK_EVENT).length, 1);
  assert.ok(h2.bus.find('toast').some((e) => e.payload.text === 'Sent the shower right back where it came from.'));
  h2.inst.destroy();
});

test('PL-48: a recycled rock id cannot steer, score or expire its new occupant', () => {
  const h = boot(pl48RockShower, 'sector_pallas_drift');
  Object.assign(h.player.pos, T48.anchor);
  tick(h.inst, h.state, 1 / 60);
  const rock = h.state.entityList.find((e) => e.data.pl48ShowerRock);
  // A new body can occupy both the same id and the same pooled object.
  stampOccupantGeneration(h.state, rock);
  rock.data = { lastThrowerId: h.player.id };
  rock.vel.x = 100;
  tick(h.inst, h.state, 1 / 60);
  assert.equal(rock.vel.x, 100, 'it keeps its own way');
  assert.equal(h.bus.find(PL48_SENT_BACK_EVENT).length, 0);
  h.state.simTime += T48.rockMaxAge;
  tick(h.inst, h.state, 1 / 60);
  assert.equal(rock.alive, true);
  h.inst.destroy();
});

// ─── PL-49 ───
test('PL-49: Helios lazy-spawn guard; slow pass flashes gold, boosting through snaps the ribbon', () => {
  const h = boot(pl49WeddingConvoy, 'sector_helios_prime');
  // Far away (47-A corridor): nothing.
  h.player.pos.x = 0; h.player.pos.z = 0;
  tick(h.inst, h.state, 1);
  assert.equal(h.state.entityList.filter((e) => e.data.pl49WeddingShip).length, 0, 'no spawn off-route');
  // Close in.
  h.player.pos.x = T49.anchor.x + 100; h.player.pos.z = T49.anchor.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.state.entityList.filter((e) => e.data.pl49WeddingShip).length, 3, 'three-ship convoy');
  // Slip under slow.
  const ships = h.state.entityList.filter((e) => e.data.pl49WeddingShip);
  const lineX = (ships[0].pos.x + ships[1].pos.x + ships[2].pos.x) / 3;
  const midZ = (ships[0].pos.z + ships[2].pos.z) / 2;
  h.player.pos.x = lineX; h.player.pos.z = midZ;
  h.player.vel.x = 10; h.player.vel.z = 0;
  tick(h.inst, h.state, 0.1);
  assert.equal(h.bus.find(PL49_UNDER_EVENT).length, 1, 'clean pass');
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Wedding convoy flashes gold — clean pass under the ribbons.'));
  h.inst.destroy();

  // Boost through.
  const h2 = boot(pl49WeddingConvoy, 'sector_helios_prime');
  h2.player.pos.x = T49.anchor.x + 100; h2.player.pos.z = T49.anchor.z;
  tick(h2.inst, h2.state, 0.2);
  const ships2 = h2.state.entityList.filter((e) => e.data.pl49WeddingShip);
  const lineX2 = (ships2[0].pos.x + ships2[1].pos.x + ships2[2].pos.x) / 3;
  const midZ2 = (ships2[0].pos.z + ships2[2].pos.z) / 2;
  h2.player.pos.x = lineX2; h2.player.pos.z = midZ2;
  h2.player.vel.x = 80;
  tick(h2.inst, h2.state, 0.1);
  assert.equal(h2.bus.find(PL49_BROKEN_EVENT).length, 1, 'ribbon snapped');
  assert.ok(h2.bus.find('toast').some((e) => e.payload.text === 'You snapped the wedding ribbon. Every horn in the convoy blares.'));
  assert.ok(ships2.every((s) => s.data.ribbonIntact === false));
  h2.inst.destroy();
});

// ─── PL-50 ───
test('PL-50: Vesta can finish a trip but never starts one or pays for a missing drone', () => {
  const { inst, state, player, bus } = boot(pl50LostDrone, 'sector_vesta_forge');
  Object.assign(player.pos, T50.anchor);
  tick(inst, state, 0.2);
  assert.equal(state.entities.size, 1);

  state.world.currentSectorId = 'sector_ceres_belt';
  tick(inst, state, 1 / 60);
  const drone = state.entityList.find(e => e.data.pl50LostDrone);
  assert.ok(drone);
  const data = drone.data;
  drone.data = null;
  tick(inst, state, 0.2);
  assert.equal(bus.find(PL50_FOLLOWING_EVENT).length, 0);
  drone.data = data;
  tick(inst, state, 0.2);
  assert.equal(bus.find(PL50_FOLLOWING_EVENT).length, 1);
  state.entities.delete(drone.id);
  state.world.currentSectorId = 'sector_vesta_forge';
  Object.assign(player.pos, T50.ownerDockPos);
  tick(inst, state, 0.2);
  assert.equal(bus.find(PL50_HOME_EVENT).length, 0);
  assert.equal(bus.find('economy:grantCredits').length, 0);
  inst.destroy();
});

test('PL-50: the drone mirrors you; the Vesta handoff brings it home', () => {
  const h = boot(pl50LostDrone, 'sector_ceres_belt');
  h.player.pos.x = T50.anchor.x + 400; h.player.pos.z = T50.anchor.z;
  tick(h.inst, h.state, 0.2);
  const drone = h.state.entityList.find((e) => e.data.pl50LostDrone);
  assert.ok(drone, 'the lost drone');
  assert.equal(drone.data.scanLabel, 'LOST DRONE');
  // Still far: not following.
  tick(h.inst, h.state, 0.5);
  assert.equal(h.bus.find(PL50_FOLLOWING_EVENT).length, 0);
  // Close in.
  h.player.pos.x = drone.pos.x + 100; h.player.pos.z = drone.pos.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL50_FOLLOWING_EVENT).length, 1, 'following');
  // It mirrors velocity when close.
  h.player.pos.x = drone.pos.x + 40; h.player.pos.z = drone.pos.z;
  h.player.vel.x = 70; h.player.vel.z = 0;
  tick(h.inst, h.state, 0.2);
  assert.ok(Math.abs(drone.vel.x - 70) < 20, 'mirrors your velocity');
  // The gate handoff to Vesta and the owner dock.
  h.state.world.currentSectorId = 'sector_vesta_forge';
  drone.pos.x = T50.ownerDockPos.x + 100;
  drone.pos.z = T50.ownerDockPos.z;
  h.player.pos.x = drone.pos.x + 30; h.player.pos.z = drone.pos.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL50_HOME_EVENT).length, 1, 'reunited');
  assert.ok(h.bus.find('economy:grantCredits').some((e) => e.payload.amount === 1400));
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Lost drone zips into its Vesta bay — owner waves thanks.'));
  h.inst.destroy();
});
