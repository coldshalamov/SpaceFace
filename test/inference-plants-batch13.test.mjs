// Batch 13 plants: PL-71..82 outpost & waystation street-life — every outcome branch.
import test from 'node:test';
import assert from 'node:assert/strict';

import { pl71StalledCadet, PL71_COUNT_EVENT, PL71_SAVED_EVENT, PL71_FAILED_EVENT, PL71_TUNING as T71 } from '../src/systems/plants/pl71StalledCadet.js';
import { pl72RangeDrone, PL72_RETURNED_EVENT, PL72_TUNING as T72 } from '../src/systems/plants/pl72RangeDrone.js';
import { pl73RibStreetBall, PL73_RETURNED_EVENT, PL73_TUNING as T73 } from '../src/systems/plants/pl73RibStreetBall.js';
import { pl74PaintPod, PL74_STRIPED_EVENT, PL74_TUNING as T74 } from '../src/systems/plants/pl74PaintPod.js';
import { pl75SnaggedTender, PL75_GENTLE_EVENT, PL75_TORN_EVENT, PL75_TUNING as T75 } from '../src/systems/plants/pl75SnaggedTender.js';
import { pl76LighthouseBeam, PL76_FLASHED_EVENT, PL76_TUNING as T76 } from '../src/systems/plants/pl76LighthouseBeam.js';
import { pl77ScarKite, PL77_UNDER_EVENT, PL77_SNAGGED_EVENT, PL77_TUNING as T77 } from '../src/systems/plants/pl77ScarKite.js';
import { pl78FoldingStall, PL78_HELD_EVENT, PL78_FOLDED_EVENT, PL78_TUNING as T78 } from '../src/systems/plants/pl78FoldingStall.js';
import { pl79SwingingLoad, PL79_TIMED_EVENT, PL79_CAUGHT_EVENT, PL79_TUNING as T79 } from '../src/systems/plants/pl79SwingingLoad.js';
import { pl80ScaleCheater, PL80_CLEARED_EVENT, PL80_TUNING as T80 } from '../src/systems/plants/pl80ScaleCheater.js';
import { pl81WarmBuoy, PL81_SHOOED_EVENT, PL81_SPARE_EVENT, PL81_TUNING as T81 } from '../src/systems/plants/pl81WarmBuoy.js';
import { pl82VigilLight, PL82_BLOWN_EVENT, PL82_RELIT_EVENT, PL82_TUNING as T82 } from '../src/systems/plants/pl82VigilLight.js';
import { plantsRuntime } from '../src/systems/plants/plantsRuntime.js';
import { plantLogBus as makeBus } from './helpers/eventBuses.mjs';
import { carryBodies } from './helpers/plantPhysics.mjs';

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
    state.simTime += 1 / 60; carryBodies(state, 1 / 60);
    inst.update(1 / 60, state);
  }
}

function latch(state, targetId) {
  state.combat.attachments.byId.att1 = { targetId, ownerId: state.playerId };
}

test('each waystation encounter is registered exactly once', () => {
  for (const plant of [pl71StalledCadet, pl72RangeDrone, pl73RibStreetBall, pl74PaintPod,
    pl75SnaggedTender, pl76LighthouseBeam, pl77ScarKite, pl78FoldingStall, pl79SwingingLoad,
    pl80ScaleCheater, pl81WarmBuoy, pl82VigilLight]) {
    const owners = plantsRuntime.children.filter(p => p.name === plant.name);
    assert.ok(owners.length === 1 && owners[0] === plant, plant.name);
  }
});

test('PL-71: nudge the cadet back before four — saved; idle and Baig fails them', () => {
  const h = boot(pl71StalledCadet, 'sector_dione_lane');
  h.player.pos.x = T71.anchor.x + 100; h.player.pos.z = T71.anchor.z;
  tick(h.inst, h.state, 0.2);
  const cadet = h.state.entityList.find((e) => e.data.pl71Cadet);
  assert.ok(cadet, 'stalled cadet');
  assert.equal(h.bus.find(PL71_COUNT_EVENT)[0].payload.count, 1, 'Baig is counting');
  // Shove them back into the slot.
  h.bus.emit('physics:impact', { aId: 1, bId: cadet.id, closingSpeed: 12 });
  cadet.pos.x = T71.anchor.x; cadet.pos.z = T71.anchor.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL71_SAVED_EVENT).length, 1, 'saved');
  assert.ok(h.bus.find('economy:grantCredits').some((e) => e.payload.amount === 350));
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Cadet back in line on three. Baig squints, lets it go.'));
  h.inst.destroy();

  // Idle: four comes.
  const h2 = boot(pl71StalledCadet, 'sector_dione_lane');
  h2.player.pos.x = T71.anchor.x + 100; h2.player.pos.z = T71.anchor.z;
  tick(h2.inst, h2.state, 8.5);
  assert.equal(h2.bus.find(PL71_FAILED_EVENT).length, 1, 'Baig hits four');
  assert.ok(h2.bus.find('toast').some((e) => e.payload.text === 'Four. Lap again, cadet.'));
  assert.equal(h2.bus.find(PL71_SAVED_EVENT).length, 0);
  h2.inst.destroy();
});

test('PL-72: catch the slipped drone back to the rail — Sorrel has one word', () => {
  const h = boot(pl72RangeDrone, 'sector_dione_lane');
  h.player.pos.x = T72.anchor.x + 100; h.player.pos.z = T72.anchor.z;
  tick(h.inst, h.state, 0.2);
  const drone = h.state.entityList.find((e) => e.data.pl72Drone);
  assert.ok(drone, 'the slipped drone');
  assert.equal(drone.data.tetherable, true);
  // It drifts away untended.
  tick(h.inst, h.state, 2);
  assert.equal(h.bus.find(PL72_RETURNED_EVENT).length, 0);
  // Player catches and returns it.
  latch(h.state, drone.id);
  drone.pos.x = T72.anchor.x + 30; drone.pos.z = T72.anchor.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL72_RETURNED_EVENT).length, 1);
  assert.ok(h.bus.find('economy:grantCredits').some((e) => e.payload.amount === 400));
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === "Sorrel: 'Tidy.'"));
  h.inst.destroy();
});

test('PL-72: delayed impacts do not mark or pay for a new ship in the drone slot', () => {
  const { inst, state, player, bus } = boot(pl72RangeDrone, 'sector_dione_lane');
  Object.assign(player.pos, T72.anchor);
  tick(inst, state, 1 / 60);
  const drone = state.entityList.find(e => e.data.pl72Drone);
  const stranger = { ...drone, type: 'ship', data: {}, pos: { ...T72.anchor }, vel: { x: 0, z: 0 } };
  state.entities.set(drone.id, stranger);
  bus.emit('physics:impact', { aId: stranger.id, bId: player.id, preSolveClosingSpeed: 20 });
  tick(inst, state, 0.2);
  assert.equal(stranger.data.playerTouched, undefined);
  assert.deepEqual(stranger.pos, T72.anchor);
  assert.equal(bus.find('economy:grantCredits').length, 0);
  inst.destroy();
});

test('PL-73: player-touched ball back through the window', () => {
  const h = boot(pl73RibStreetBall, 'sector_pallas_drift');
  h.player.pos.x = T73.anchor.x + 100; h.player.pos.z = T73.anchor.z;
  tick(h.inst, h.state, 0.2);
  const ball = h.state.entityList.find((e) => e.data.pl73Ball);
  assert.ok(ball, "the child's ball");
  assert.equal(ball.data.tetherable, true);
  // Without player contact it never goes back.
  ball.pos.x = T73.anchor.x; ball.pos.z = T73.anchor.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL73_RETURNED_EVENT).length, 0, 'no credit for drift');
  // Bumped by the player.
  h.bus.emit('physics:impact', { aId: 1, bId: ball.id, closingSpeed: 15 });
  ball.pos.x = T73.anchor.x; ball.pos.z = T73.anchor.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL73_RETURNED_EVENT).length, 1);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'The ball bounces straight back through the Rib Street window.'));
  h.inst.destroy();

  // Towed there on the Rope, never bumped and never let go.
  const h2 = boot(pl73RibStreetBall, 'sector_pallas_drift');
  h2.player.pos.x = T73.anchor.x + 100; h2.player.pos.z = T73.anchor.z;
  tick(h2.inst, h2.state, 0.2);
  const towed = h2.state.entityList.find((e) => e.data.pl73Ball);
  latch(h2.state, towed.id);
  towed.pos.x = T73.anchor.x; towed.pos.z = T73.anchor.z;
  tick(h2.inst, h2.state, 0.2);
  assert.equal(h2.bus.find(PL73_RETURNED_EVENT).length, 1, 'the Rope brings it home');
  h2.inst.destroy();
});

test('PL-74: paint pod on the Plate splashes the third colour', () => {
  const h = boot(pl74PaintPod, 'sector_io_reach');
  h.player.pos.x = T74.anchor.x + 100; h.player.pos.z = T74.anchor.z;
  tick(h.inst, h.state, 0.2);
  const pod = h.state.entityList.find((e) => e.data.pl74PaintPod);
  assert.ok(pod, 'loose paint pod');
  h.bus.emit('physics:impact', { aId: 1, bId: pod.id, closingSpeed: 18 });
  pod.pos.x = T74.anchor.x + 20; pod.pos.z = T74.anchor.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL74_STRIPED_EVENT).length, 1);
  assert.equal(h.state.world.pl74ThirdColourStripe, true);
  assert.equal(h.bus.find('presentation:vfxCue').length, 0, 'no paint patch: the splatter look was rejected');
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'A third-colour stripe splashes across the Plate until next repaint.'));
  h.inst.destroy();

  const h2 = boot(pl74PaintPod, 'sector_io_reach');
  h2.player.pos.x = T74.anchor.x + 100; h2.player.pos.z = T74.anchor.z;
  tick(h2.inst, h2.state, 0.2);
  const towed = h2.state.entityList.find((e) => e.data.pl74PaintPod);
  latch(h2.state, towed.id);
  towed.pos.x = T74.anchor.x + 20; towed.pos.z = T74.anchor.z;
  tick(h2.inst, h2.state, 0.2);
  assert.equal(h2.bus.find(PL74_STRIPED_EVENT).length, 1, 'towed onto the Plate on the Rope');
  h2.inst.destroy();
});

test('PL-75: gentle pull frees intact and pays; hard yank tears the growth', () => {
  const h = boot(pl75SnaggedTender, 'sector_charon_expanse');
  h.player.pos.x = T75.anchor.x + 100; h.player.pos.z = T75.anchor.z;
  tick(h.inst, h.state, 0.2);
  const tender = h.state.entityList.find((e) => e.data.pl75Tender);
  assert.ok(tender, 'snagged tender');
  // Gentle: player slow, latched, ease it out.
  latch(h.state, tender.id);
  h.player.vel.x = 30; h.player.vel.z = 0;
  for (let i = 0; i < 9 * 60; i++) {
    h.state.simTime += 1 / 60; carryBodies(h.state, 1 / 60);
    h.player.pos.x += 30 / 60; // a slow, steady pull — well under the gentle cap
    h.inst.update(1 / 60, h.state);
    if (h.bus.find(PL75_GENTLE_EVENT).length) break;
  }
  assert.equal(h.bus.find(PL75_GENTLE_EVENT).length, 1, 'freed gently');
  assert.ok(h.bus.find('economy:grantCredits').some((e) => e.payload.amount === 650));
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Tender slips free clean — the growth stays intact.'));
  h.inst.destroy();

  // Hard yank.
  const h2 = boot(pl75SnaggedTender, 'sector_charon_expanse');
  h2.player.pos.x = T75.anchor.x + 100; h2.player.pos.z = T75.anchor.z;
  tick(h2.inst, h2.state, 0.2);
  const tender2 = h2.state.entityList.find((e) => e.data.pl75Tender);
  latch(h2.state, tender2.id);
  // Live release receipt shape: sourceId + playerSpeed, no ownerId/speed.
  h2.bus.emit('tether:releaseRated', { targetId: tender2.id, sourceId: h2.state.playerId, playerSpeed: 90, classification: 'clean', deliberate: true });
  tender2.vel.x = 80;
  h2.player.vel.x = 90;
  tender2.pos.x = T75.anchor.x + 90;
  tick(h2.inst, h2.state, 0.2);
  assert.equal(h2.bus.find(PL75_TORN_EVENT).length, 1, 'torn free the ugly way');
  assert.ok(h2.bus.find('toast').some((e) => e.payload.text === "Tender's loose, along with half of what it was pruning."));
  h2.inst.destroy();

  // Razor release classification tears the growth even at modest player speed.
  const h3 = boot(pl75SnaggedTender, 'sector_charon_expanse');
  h3.player.pos.x = T75.anchor.x + 100; h3.player.pos.z = T75.anchor.z;
  tick(h3.inst, h3.state, 0.2);
  const tender3 = h3.state.entityList.find((e) => e.data.pl75Tender);
  latch(h3.state, tender3.id);
  h3.bus.emit('tether:releaseRated', { targetId: tender3.id, sourceId: h3.state.playerId, playerSpeed: 20, classification: 'razor', deliberate: true });
  tender3.pos.x = T75.anchor.x + 90;
  tick(h3.inst, h3.state, 0.2);
  assert.equal(h3.bus.find(PL75_TORN_EVENT).length, 1, 'razor classification counts as hard yank');
  h3.inst.destroy();
});

test('PL-76: riding one full beam turn flashes twice; falling out resets', () => {
  const h = boot(pl76LighthouseBeam, 'sector_veil_nebula');
  h.player.pos.x = T76.anchor.x + 200; h.player.pos.z = T76.anchor.z;
  tick(h.inst, h.state, 0.2);
  assert.ok(h.state.entityList.find((e) => e.data.pl76Lighthouse), 'the lighthouse');
  // Ride the beam: keep the player at the beam angle each tick for a full period.
  for (let i = 0; i < 25 * 60; i++) {
    h.state.simTime += 1 / 60; carryBodies(h.state, 1 / 60);
    const now = h.state.simTime;
    const beamAngle = ((now / T76.beamPeriodS) * Math.PI * 2) % (Math.PI * 2);
    h.player.pos.x = T76.anchor.x + Math.cos(beamAngle) * 200;
    h.player.pos.z = T76.anchor.z + Math.sin(beamAngle) * 200;
    h.inst.update(1 / 60, h.state);
    if (h.bus.find(PL76_FLASHED_EVENT).length) break;
  }
  assert.equal(h.bus.find(PL76_FLASHED_EVENT).length, 1, 'flashed twice');
  assert.equal(h.state.world.pl76KeeperNod, true);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Veil lighthouse flashes twice for you.'));
  h.inst.destroy();

  // Sit outside the beam: nothing.
  const h2 = boot(pl76LighthouseBeam, 'sector_veil_nebula');
  h2.player.pos.x = T76.anchor.x + 200; h2.player.pos.z = T76.anchor.z;
  tick(h2.inst, h2.state, 0.2);
  tick(h2.inst, h2.state, 26);
  assert.equal(h2.bus.find(PL76_FLASHED_EVENT).length, 0, 'fixed position rides less than a full turn');
  h2.inst.destroy();
});

test('PL-77: gentle pass under the kite; boosting through snags it dark', () => {
  const h = boot(pl77ScarKite, 'sector_ashfall_reach');
  h.player.pos.x = T77.anchor.x + 100; h.player.pos.z = T77.anchor.z;
  tick(h.inst, h.state, 0.2);
  const kite = h.state.entityList.find((e) => e.data.pl77Kite);
  assert.ok(kite, 'the scar kite');
  // Gentle pass at the midpoint.
  const midX = (T77.anchor.x + kite.pos.x) / 2;
  const midZ = (T77.anchor.z + kite.pos.z) / 2;
  h.player.pos.x = midX; h.player.pos.z = midZ;
  h.player.vel.x = 20;
  tick(h.inst, h.state, 0.1);
  assert.equal(h.bus.find(PL77_UNDER_EVENT).length, 1);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Clean under the scar kite.'));
  h.inst.destroy();

  // Boost into it.
  const h2 = boot(pl77ScarKite, 'sector_ashfall_reach');
  h2.player.pos.x = T77.anchor.x + 100; h2.player.pos.z = T77.anchor.z;
  tick(h2.inst, h2.state, 0.2);
  const kite2 = h2.state.entityList.find((e) => e.data.pl77Kite);
  const midX2 = (T77.anchor.x + kite2.pos.x) / 2;
  const midZ2 = (T77.anchor.z + kite2.pos.z) / 2;
  h2.player.pos.x = midX2; h2.player.pos.z = midZ2;
  h2.player.vel.x = 75;
  tick(h2.inst, h2.state, 0.1);
  assert.equal(h2.bus.find(PL77_SNAGGED_EVENT).length, 1);
  assert.ok(h2.state.world.pl77DarkWindowUntil > 0, 'a window goes dark');
  assert.ok(h2.bus.find('toast').some((e) => e.payload.text === 'Kite snagged — a scar window goes dark for a while.'));
  h2.inst.destroy();
});

test('PL-78: hold the stall open 4 s and the customer backs clear; idle it folds', () => {
  const h = boot(pl78FoldingStall, 'sector_kepler_scar');
  h.player.pos.x = T78.anchor.x + 100; h.player.pos.z = T78.anchor.z;
  tick(h.inst, h.state, 0.2);
  const stall = h.state.entityList.find((e) => e.data.pl78Stall);
  const customer = h.state.entityList.find((e) => e.data.pl78Customer);
  assert.ok(stall && customer, 'stall with customer inside');
  // Wedge in the doorway.
  h.player.pos.x = stall.pos.x + 30; h.player.pos.z = stall.pos.z;
  tick(h.inst, h.state, 4.5);
  assert.equal(h.bus.find(PL78_HELD_EVENT).length, 1);
  assert.ok(h.bus.find('economy:grantCredits').some((e) => e.payload.amount === 550));
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Customer backs clear. Stallholder waves thanks.'));
  assert.equal(customer.data.backedClear, true);
  h.inst.destroy();

  // Leave it.
  const h2 = boot(pl78FoldingStall, 'sector_kepler_scar');
  h2.player.pos.x = T78.anchor.x + 300; h2.player.pos.z = T78.anchor.z + 300;
  tick(h2.inst, h2.state, 0.2);
  h2.player.pos.x += 500;
  tick(h2.inst, h2.state, 10.5);
  assert.equal(h2.bus.find(PL78_FOLDED_EVENT).length, 1, 'folds shut unaided');
  h2.inst.destroy();
});

test('PL-79: time the pass, or latch the swing out of the load', () => {
  const h = boot(pl79SwingingLoad, 'sector_hyperion_cut');
  h.player.pos.x = T79.anchor.x + 100; h.player.pos.z = T79.anchor.z;
  tick(h.inst, h.state, 0.2);
  const load = h.state.entityList.find((e) => e.data.pl79Load);
  assert.ok(load, 'the swinging load');
  assert.equal(load.mass, 130);
  // Load is deterministic: crosses center at sin=0, extremes at |sin|=1.
  // Wait for an extreme, then walk the player through the center band.
  for (let i = 0; i < 20 * 60; i++) {
    h.state.simTime += 1 / 60; carryBodies(h.state, 1 / 60);
    const swingX = Math.sin(h.state.simTime * T79.swingRate) * T79.swingAmplitudeWu;
    if (Math.abs(swingX) >= 90) {
      h.player.pos.x = T79.anchor.x;
      h.player.pos.z = T79.anchor.z;
    }
    h.inst.update(1 / 60, h.state);
    if (h.bus.find(PL79_TIMED_EVENT).length) break;
  }
  assert.equal(h.bus.find(PL79_TIMED_EVENT).length, 1, 'timed pass');
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Clean timing under the Cut load.'));
  h.inst.destroy();

  // Catch and steady.
  const h2 = boot(pl79SwingingLoad, 'sector_hyperion_cut');
  h2.player.pos.x = T79.anchor.x + 100; h2.player.pos.z = T79.anchor.z;
  tick(h2.inst, h2.state, 0.2);
  const load2 = h2.state.entityList.find((e) => e.data.pl79Load);
  latch(h2.state, load2.id);
  tick(h2.inst, h2.state, 6);
  assert.equal(h2.bus.find(PL79_CAUGHT_EVENT).length, 1, 'caught and steadied');
  assert.ok(h2.bus.find('economy:grantCredits').some((e) => e.payload.amount === 600));
  assert.ok(h2.bus.find('toast').some((e) => e.payload.text === 'Load caught and steadied on the Cut anchor.'));
  h2.inst.destroy();
});

test('PL-80: move the cheater off the Scale and Tobias says the exact two words', () => {
  const h = boot(pl80ScaleCheater, 'sector_nereid_shoal');
  h.player.pos.x = T80.scalePos.x + 100; h.player.pos.z = T80.scalePos.z;
  tick(h.inst, h.state, 0.2);
  const cheater = h.state.entityList.find((e) => e.data.pl80Cheater);
  const scale = h.state.entityList.find((e) => e.data.pl80Scale);
  assert.ok(cheater && scale, 'cheater on the scale');
  assert.equal(scale.data.readingTipped, true, 'reading tipped');
  // Undisturbed: stays tipped.
  tick(h.inst, h.state, 2);
  assert.equal(h.bus.find(PL80_CLEARED_EVENT).length, 0);
  // Bump them off.
  h.bus.emit('physics:impact', { aId: 1, bId: cheater.id, closingSpeed: 16 });
  cheater.pos.x = T80.scalePos.x + 120;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL80_CLEARED_EVENT).length, 1);
  assert.equal(scale.data.readingTipped, false, 'board flips back true');
  assert.ok(h.bus.find('economy:grantCredits').some((e) => e.payload.amount === 450));
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === "Fair Tobias: 'Thank you.'"));
  h.inst.destroy();
});

test('PL-81: shoo the scavenger to relight; or tow the spare and share the warmth', () => {
  const h = boot(pl81WarmBuoy, 'sector_sedna_dark');
  h.player.pos.x = T81.anchor.x + 300; h.player.pos.z = T81.anchor.z + 200;
  tick(h.inst, h.state, 0.2);
  const buoy = h.state.entityList.find((e) => e.data.pl81Buoy);
  const scavenger = h.state.entityList.find((e) => e.data.pl81Scavenger);
  const spare = h.state.entityList.find((e) => e.data.pl81SpareBuoy);
  assert.ok(buoy && scavenger && spare, 'buoy, scavenger, spare');
  assert.equal(buoy.data.lit, false, 'dark while perched');
  // Shoo.
  h.player.pos.x = scavenger.pos.x + 30; h.player.pos.z = scavenger.pos.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL81_SHOOED_EVENT).length, 1);
  assert.equal(buoy.data.lit, true, 'buoy warms back up');
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Scavenger hops off — the buoy lamp warms back up.'));
  h.inst.destroy();

  // Tow the spare instead — keeping well clear of the scavenger's perch.
  const h2 = boot(pl81WarmBuoy, 'sector_sedna_dark');
  h2.player.pos.x = T81.anchor.x + 220; h2.player.pos.z = T81.anchor.z + 100;
  tick(h2.inst, h2.state, 0.2);
  const spare2 = h2.state.entityList.find((e) => e.data.pl81SpareBuoy);
  const scavenger2 = h2.state.entityList.find((e) => e.data.pl81Scavenger);
  spare2.pos.x = T81.anchor.x + 60; spare2.pos.z = T81.anchor.z;
  tick(h2.inst, h2.state, 0.2);
  assert.equal(h2.bus.find(PL81_SPARE_EVENT).length, 1);
  assert.ok(h2.bus.find('economy:grantCredits').some((e) => e.payload.amount === 700));
  assert.ok(h2.bus.find('toast').some((e) => e.payload.text === 'Spare buoy lit beside the dark one — scavenger keeps the warmth.'));
  assert.notEqual(scavenger2.data.shooed, true, 'scavenger undisturbed');
  h2.inst.destroy();
});

test('PL-82: boost blows the vigil out; the spare lamp relights it for Oda', () => {
  const h = boot(pl82VigilLight, 'sector_eunomia_gulf');
  h.player.pos.x = T82.anchor.x + 100; h.player.pos.z = T82.anchor.z;
  tick(h.inst, h.state, 0.2);
  const vigil = h.state.entityList.find((e) => e.data.pl82Vigil);
  assert.ok(vigil, 'the vigil light');
  assert.equal(vigil.data.lit, true);
  assert.ok(h.state.entityList.find((e) => e.data.pl82Oda), 'Little Oda watches');
  // Drift by slow: stays lit.
  h.player.vel.x = 20;
  tick(h.inst, h.state, 1);
  assert.equal(h.bus.find(PL82_BLOWN_EVENT).length, 0);
  // Boost past.
  h.player.vel.x = 80;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL82_BLOWN_EVENT).length, 1);
  assert.equal(vigil.data.lit, false);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Your wash blows out a vigil light. Little Oda watches.'));
  // Tow the spare in.
  const spare = h.state.entityList.find((e) => e.data.pl82SpareLamp);
  spare.pos.x = vigil.pos.x + 30; spare.pos.z = vigil.pos.z;
  tick(h.inst, h.state, 0.2);
  assert.equal(h.bus.find(PL82_RELIT_EVENT).length, 1);
  assert.equal(vigil.data.lit, true);
  assert.equal(h.state.world.pl82OdaApproved, true);
  assert.ok(h.bus.find('toast').some((e) => e.payload.text === 'Vigil light relit. Little Oda gives one quiet nod.'));
  h.inst.destroy();
});
